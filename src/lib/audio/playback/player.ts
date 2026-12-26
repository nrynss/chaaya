import { Notifier } from "../../core/observable.js"

/** The three ways playback fails. A network failure means the bytes never
 * arrived. A decode failure means they arrived and the browser could not
 * read them. An output failure means they read fine but the audio sink could
 * not carry them, so the element keeps playing without sound. */
export type PlaybackFailure = "network" | "decode" | "output"

/** One buffered span of the source, in seconds from its start. */
export interface BufferedSpan {
	readonly start: number
	readonly end: number
}

/** A playback failure, carrying its class and the browser's own words. */
export interface PlaybackError {
	readonly failure: PlaybackFailure
	readonly message: string
}

/** A refused play, carrying the browser refusal name and message. */
export interface PlayRefusal {
	readonly name: string
	readonly message: string
}

/** The words a browser reports when the audio sink dies under a playing
 * clip. The element raises that loss as a decode coded error, the same
 * code a fatal fault in the source carries mid play, so the error's own
 * message is the only prompt evidence that names the sink instead of the
 * decoder. */
const SINK_FAULT = "OnMediaSinkAudioError"

/** A one frame silent clip. A browser only unlocks playback that a gesture
 * started, and an element with no source never unlocks. Priming the element
 * with this clip spends the first gesture on real audio. */
const silentClip =
	"data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA=="

/** Read the buffered spans of an element into plain numbers, so a consumer
 * can render them and a test can read them back. */
function readSpans(element: HTMLMediaElement): BufferedSpan[] {
	const spans: BufferedSpan[] = []
	const ranges = element.buffered
	for (let index = 0; index < ranges.length; index += 1) {
		spans.push({ start: ranges.start(index), end: ranges.end(index) })
	}
	return spans
}

/** Read a refusal from a rejected play, so a consumer can log the cause.
 * The rejection carries a name such as NotAllowedError and its message. */
function toRefusal(error: unknown): PlayRefusal {
	if (typeof error === "object" && error !== null && "name" in error && "message" in error) {
		const { name, message } = error as { name: unknown; message: unknown }
		if (typeof name === "string" && typeof message === "string") return { name, message }
	}
	return { name: "UnknownError", message: String(error) }
}

/** The name a browser gives a play that a pause or another load cut short.
 * Nobody refused that play, so it never counts as a refusal. */
const INTERRUPTED = "AbortError"

/** The element a player drives when the caller owns it. A video element in
 * the caller's markup is the common case. Without one the player creates its
 * own audio element. */
export interface AudioPlayerOptions {
	/** The element the caller owns. The player attaches its listeners to it
	 * and drives its source through load and play, so the caller hands
	 * sources to the player and not to the element. The element stays the
	 * caller's to render and to size. */
	readonly element: HTMLMediaElement
	/** A fresh source for an expired one. The player calls it when a
	 * network failure lands and budget stays, then swaps to the answer. */
	readonly resolveSource?: () => string | Promise<string>
	/** How many recoveries one source may spend. Defaults to 3. */
	readonly resolveBudget?: number
}

/** How many recoveries one source may spend when the caller names none. */
const DEFAULT_RESOLVE_BUDGET = 3

/** The state a player publishes. One write may set several fields, and a
 * view hears it once. */
interface PlayerState {
	playing: boolean
	currentTime: number
	duration: number
	buffered: readonly BufferedSpan[]
	error: PlaybackError | null
	lastPlayError: PlayRefusal | null
	source: string | null
	recoveries: number
	rate: number
}

/** One failure under repair, from the error until the element holds a fresh
 * source or the failure publishes. The player holds at most one. Work that
 * awaits compares its own against the held one, so a stale run stops there. */
interface Recovery {
	/** Whether the fresh source plays on. A pause clears it. */
	resume: boolean
}

/** True when two span lists hold the same spans. A progress event that
 * buffered nothing new keeps the old list and notifies nothing. */
function sameSpans(a: readonly BufferedSpan[], b: readonly BufferedSpan[]): boolean {
	if (a.length !== b.length) return false
	return a.every((span, index) => span.start === b[index].start && span.end === b[index].end)
}

/** One media element per app, unlocked by the first gesture and reused for
 * every clip. A browser blocks playback that no gesture started, so the first
 * user gesture primes the element with a silent clip. Every later clip reuses
 * that element, which keeps the unlocked state alive. The element is one the
 * caller owns, such as a `<video>` element, or one the player creates.
 *
 * The player is an observable. It notifies on the element events that move
 * its state (`timeupdate`, `seeked`, `durationchange`, `loadedmetadata`,
 * `progress`, `play`, `pause`, `ended`, `ratechange`, `error`), on a load,
 * a seek, a play result, and a source recovery, and only when a published
 * value changed. It adds no timer and no frame loop. A player meets the
 * `subscribe` half of a transcript clock. */
export class AudioPlayer extends Notifier {
	#state: PlayerState = {
		playing: false,
		currentTime: 0,
		duration: 0,
		buffered: [],
		error: null,
		lastPlayError: null,
		source: null,
		recoveries: 0,
		rate: 1
	}
	/** A fresh source for an expired one. Set it to opt into recovery. */
	resolveSource: (() => string | Promise<string>) | null
	/** How many recoveries one source may spend. */
	resolveBudget: number

	#element: HTMLMediaElement | null = null
	#supplied: HTMLMediaElement | null
	#unlocked = false
	/** The prime under way. The element holds the silent clip meanwhile, so
	 * nothing else may point, pause, or read it until this clears. */
	#unlocking: Promise<boolean> | null = null
	/** Moves on every load and pause. A play that awaits compares it, so the
	 * latest command wins over one that still waits. */
	#intent = 0
	#recovery: Recovery | null = null
	#resolutions = 0
	/** The error already handled. A refused play may report it before the
	 * element's own event does. */
	#fault: MediaError | null = null
	/** The position to put back once a replaced source has its metadata, or
	 * null. A seek made meanwhile moves it. */
	#position: number | null = null
	/** Settles each play that waits for a recovery to end. */
	#waiting: (() => void)[] = []
	/** True until the event of a pause the player made arrives, so a recovery
	 * can tell it from one the caller made on the element itself. */
	#pausing = false

	/** Build a player. Pass an element the caller owns to drive it, or
	 * nothing to let the player create its own audio element. */
	constructor(options?: AudioPlayerOptions) {
		super()
		this.#supplied = options?.element ?? null
		this.resolveSource = options?.resolveSource ?? null
		this.resolveBudget = options?.resolveBudget ?? DEFAULT_RESOLVE_BUDGET
	}

	/** True while the element is playing. */
	get playing(): boolean {
		return this.#state.playing
	}

	/** The element's position, in seconds. */
	get currentTime(): number {
		return this.#state.currentTime
	}

	/** The element's length, in seconds. */
	get duration(): number {
		return this.#state.duration
	}

	/** The buffered spans of the element. The list is replaced, never
	 * mutated. */
	get buffered(): readonly BufferedSpan[] {
		return this.#state.buffered
	}

	/** The failure of the last load, or null. */
	get error(): PlaybackError | null {
		return this.#state.error
	}

	/** The refusal of the last play or unlock, or null. A successful play
	 * clears it, so it always names the latest refusal. A play that a pause
	 * or another load cut short is not a refusal. */
	get lastPlayError(): PlayRefusal | null {
		return this.#state.lastPlayError
	}

	/** The source the consumer asked for. */
	get source(): string | null {
		return this.#state.source
	}

	/** How many source recoveries ran. A test reads it without listening. */
	get recoveries(): number {
		return this.#state.recoveries
	}

	/** The playback speed. Setting it drives the element when it exists. */
	get rate(): number {
		return this.#state.rate
	}
	set rate(value: number) {
		if (this.#element) this.#element.playbackRate = value
		this.#write({ rate: value })
	}

	/** Apply one change to the published state and notify once when a value
	 * moved. Equal values notify nothing, the way a rune skipped them. */
	#write(patch: Partial<PlayerState>): void {
		let changed = false
		const next = { ...this.#state }
		for (const key of Object.keys(patch) as (keyof PlayerState)[]) {
			if (Object.is(next[key], patch[key])) continue
			;(next as Record<keyof PlayerState, unknown>)[key] = patch[key]
			changed = true
		}
		if (!changed) return
		this.#state = next
		this.notify()
	}

	/** Point the element at a source and reset the published state. The
	 * element stays unlocked, so a later play needs no new gesture. */
	load(source: string): void {
		const element = this.#ensureElement()
		this.#withdraw()
		this.#recovery = null
		this.#position = null
		this.#resolutions = 0
		this.#point(element, source)
		// Publish last, so a listener that loads another source wins.
		this.#write({
			source,
			playing: false,
			currentTime: 0,
			duration: 0,
			buffered: [],
			error: null,
			rate: element.playbackRate
		})
	}

	/** Seek to a position in seconds. */
	seek(seconds: number): void {
		const media = this.#media
		// The clip alone has no position to move and no source to hold one for.
		if (!this.#element || (!media && this.source === null)) return
		// An element throws on this too, and a held position must never do so later.
		if (!Number.isFinite(seconds)) throw new TypeError("A seek needs a finite number.")
		if (!media || this.#position !== null) this.#position = seconds
		if (media) media.currentTime = seconds
		this.#write({ currentTime: media ? media.currentTime : seconds })
	}

	/** Pause the element. */
	pause(): void {
		this.#withdraw()
		const media = this.#media
		if (!media) return
		if (this.#recovery && !media.paused) this.#pausing = true
		media.pause()
	}

	/** Unlock the element for this session, then play a source. A new
	 * address loads at once, so a seek or a pause that follows acts on it. A
	 * refused unlock or play returns false and never throws. A refusal sets
	 * lastPlayError with the browser name and message, and a success
	 * clears it. A play made during a source recovery answers once the
	 * recovery ends. A pause, another load, or a play of another address
	 * made meanwhile wins, and the play returns false with no refusal. */
	async play(source?: string): Promise<boolean> {
		if (!(source ?? this.source)) {
			this.#write({ lastPlayError: { name: "NoSourceError", message: "No source to play." } })
			return false
		}
		// The load does not wait for the unlock, so commands take effect in the
		// order they came. The unlock starts first, so the source loads once.
		const unlocked = this.unlock()
		let intent = this.#intent
		if (source !== undefined && source !== this.source) {
			this.load(source)
			// Count this load alone, so one that a listener made meanwhile wins.
			intent += 1
		}
		if (!(await unlocked) || intent !== this.#intent) return false
		return this.#start(this.#ensureElement())
	}

	/** Play the element and answer with what came of it. A source that fails
	 * under the play is not the answer while a recovery may replace it, so
	 * the play waits and tries the fresh source. */
	async #start(element: HTMLMediaElement): Promise<boolean> {
		const intent = this.#intent
		for (;;) {
			if (this.#unlocking) await this.#unlocking
			else if (this.#recovery && this.#recoverable()) {
				// This play carries on by itself, so the recovery need not.
				this.#recovery.resume = false
				await new Promise<void>((resolve) => this.#waiting.push(resolve))
			} else {
				const refusal = this.#deadSource()
				if (refusal) {
					this.#write({ lastPlayError: refusal })
					return false
				}
				const spent = this.#resolutions
				try {
					await element.play()
					if (intent !== this.#intent) return false
					this.#write({ lastPlayError: null })
					return true
				} catch (error) {
					if (intent !== this.#intent) return false
					// Firefox refuses the play before it fires the error event.
					this.#onError()
					const recovering = this.#recovery !== null && this.#recoverable()
					const recovered = this.#resolutions !== spent
					if (!recovering && !recovered) {
						this.#refuse(this.#deadSource() ?? error)
						return false
					}
				}
			}
			if (intent !== this.#intent) return false
		}
	}

	/** The refusal of a source that failed for good, or null. An element that
	 * lost its transfer leaves a play pending forever, so ask here first. A
	 * lost sink leaves the source sound. */
	#deadSource(): PlayRefusal | null {
		const error = this.#state.error
		if (!error || error.failure === "output") return null
		return { name: "NotSupportedError", message: error.message }
	}

	/** Publish a refused play, unless a pause or a load cut it short. */
	#refuse(error: unknown): void {
		const refusal = toRefusal(error)
		if (refusal.name !== INTERRUPTED) this.#write({ lastPlayError: refusal })
	}

	/** Take back every play that still waits, for a pause or a load. */
	#withdraw(): void {
		this.#intent += 1
		if (this.#recovery) this.#recovery.resume = false
		this.#wake()
	}

	/** Let the plays that wait on a recovery look again. */
	#wake(): void {
		for (const resolve of this.#waiting.splice(0)) resolve()
	}

	/** Give the element a source and put back the held position and speed. A
	 * prime under way owns the element, and it points at the published source
	 * when it ends. */
	#point(element: HTMLMediaElement, source: string): void {
		if (this.#unlocking) return
		this.#replace(element, source)
		if (this.#position !== null) element.currentTime = this.#position
	}

	/** Swap the element's source. An element falls back to its default speed
	 * on every new source, so read the speed first and set it again. A seek
	 * made before the old source had metadata would carry over to the new one,
	 * so clear it. */
	#replace(element: HTMLMediaElement, source: string): void {
		const rate = element.playbackRate
		this.#fault = null
		this.#pausing = false
		element.src = source
		element.load()
		element.currentTime = 0
		element.playbackRate = rate
	}

	/** Spend the first gesture on the element. Later calls reuse the same
	 * promise, so the priming play runs once per session. The prime clears
	 * the promise when it ends, so the next gesture retries a refused one. */
	async unlock(): Promise<boolean> {
		const element = this.#ensureElement()
		if (this.#unlocked) return true
		this.#unlocking ??= this.#prime(element)
		return this.#unlocking
	}

	/** Build or adopt the element on first use, so no import touches the
	 * DOM. A caller-supplied element keeps the settings its markup gave it,
	 * and the player only applies its own rate and listeners. */
	#ensureElement(): HTMLMediaElement {
		if (this.#element) return this.#element
		if (this.#supplied) {
			const adopted = this.#supplied
			// A caller who set no speed here may have set a default on the element.
			const rate = this.#state.rate
			adopted.playbackRate = rate === 1 ? adopted.defaultPlaybackRate : rate
			this.#listen(adopted)
			this.#element = adopted
			return adopted
		}
		const element = new Audio()
		element.setAttribute("playsinline", "")
		element.preload = "metadata"
		element.playbackRate = this.#state.rate
		this.#listen(element)
		this.#element = element
		return element
	}

	/** Read an element's clock, timeline, buffer, and failures into the
	 * published state. The same set of listeners serves an element the
	 * caller owns and one the player created. */
	#listen(element: HTMLMediaElement): void {
		element.addEventListener("timeupdate", this.#readClock)
		element.addEventListener("seeked", this.#readClock)
		element.addEventListener("durationchange", this.#readTimeline)
		element.addEventListener("loadedmetadata", this.#onMetadata)
		element.addEventListener("progress", this.#readBuffered)
		element.addEventListener("play", this.#onPlay)
		element.addEventListener("pause", this.#onPause)
		element.addEventListener("ended", this.#onPause)
		element.addEventListener("ratechange", this.#onRateChange)
		element.addEventListener("error", this.#onError)
	}

	/** Play a silent clip inside the gesture, then rewind and restore the
	 * mute state the element carried. A muted clip unlocks a mobile browser,
	 * and the rewind hides the clip from the user. An element the caller
	 * muted in its own markup comes out of the prime as it went in, and one
	 * the caller unmuted meanwhile stays so. The clip takes the place of the
	 * published source, so the end puts that source and its position back. A
	 * refusal sets lastPlayError, and a success clears it. */
	async #prime(element: HTMLMediaElement): Promise<boolean> {
		// A source at its start keeps none, so an address may name its own start.
		if (this.source !== null) this.#position ??= this.#place(element) || null
		const mutedBefore = element.muted
		element.muted = true
		this.#replace(element, silentClip)
		let refusal: unknown = null
		try {
			await element.play()
			element.pause()
			element.currentTime = 0
			this.#unlocked = true
		} catch (error) {
			refusal = error
		}
		if (element.muted) element.muted = mutedBefore
		this.#unlocking = null
		const unlocked = this.#unlocked
		// A recovery under way points the element itself.
		if (this.source !== null && !this.#recovery) {
			this.#resolutions = 0
			this.#point(element, this.source)
			this.#write({
				playing: false,
				error: null,
				currentTime: this.#position ?? element.currentTime
			})
		}
		if (unlocked) this.#write({ lastPlayError: null })
		else this.#refuse(refusal)
		return unlocked
	}

	/** The element, or null while it holds the silent clip. The clip stays
	 * until a source replaces it, which a recovery may delay past the prime.
	 * Its events and its position say nothing about the caller's source. A
	 * stream or an address the caller puts on the element replaces the clip
	 * too. A stream leaves the clip's address in place but plays instead. */
	get #media(): HTMLMediaElement | null {
		const element = this.#element
		return element?.src === silentClip && !element.srcObject ? null : element
	}

	/** Where the element would play on from. A clip that played to its end
	 * plays from its start again. */
	#place(element: HTMLMediaElement): number {
		return element.ended ? 0 : element.currentTime
	}

	#readClock = (): void => {
		const element = this.#media
		if (element) this.#write({ currentTime: element.currentTime })
		// The caller took its stream off again, so nothing holds a position.
		else if (this.source === null && !this.#unlocking && !this.#recovery) this.#write({ currentTime: 0 })
	}

	#readTimeline = (): void => {
		const element = this.#media
		if (!element) return
		this.#write({
			duration: Number.isFinite(element.duration) ? element.duration : 0,
			buffered: this.#spans(element)
		})
	}

	/** Put a held position back again. An engine that drops a seek without
	 * metadata keeps this one, and one that honoured the first repeats the
	 * same value. */
	#onMetadata = (): void => {
		const element = this.#media
		if (element && this.#position !== null) {
			element.currentTime = this.#position
			this.#position = null
			this.#write({ currentTime: element.currentTime })
		}
		this.#readTimeline()
	}

	#readBuffered = (): void => {
		const element = this.#media
		if (element) this.#write({ buffered: this.#spans(element) })
	}

	/** Read the element's spans, keeping the held list when nothing moved. */
	#spans(element: HTMLMediaElement): readonly BufferedSpan[] {
		const spans = readSpans(element)
		return sameSpans(spans, this.#state.buffered) ? this.#state.buffered : spans
	}

	#onPlay = (): void => {
		if (!this.#media) return
		// The player plays nothing during a recovery, so the caller did.
		if (this.#recovery) this.#recovery.resume = true
		else this.#write({ playing: true })
	}

	#onPause = (): void => {
		if (!this.#media) return
		// A pause the caller made on the element itself counts like a pause here.
		if (this.#recovery && !this.#pausing) this.#withdraw()
		this.#pausing = false
		this.#write({ playing: false })
	}

	#onRateChange = (): void => {
		const element = this.#element
		if (element) this.#write({ rate: element.playbackRate })
	}

	#onError = (): void => {
		const element = this.#media
		const media = element?.error
		// With no source of its own, the player answers for the address the
		// caller put on the element.
		const source = this.source ?? element?.src
		/* An error that lands on an element which still plays needs one
		 * question first: did the source die, or only the sink? The element
		 * state cannot answer it, because a fatal fault in bytes the browser
		 * is still reading also lands mid play with the element unpaused and
		 * its clock moving. Code 1 is an abort, which a source swap causes and
		 * no user sees, and code 2 names the transfer, never the sink, so both
		 * keep the classify path. For the rest the error's own words are the
		 * evidence: a sink loss carries the browser's audio sink fault name,
		 * while a source fault names the decoder or the pipeline. Only the
		 * sink name takes the output branch, where the element keeps playing
		 * and the bytes stay out of question. Every other still playing error
		 * keeps today's classify path and clears playing. */
		if (!media || !source || media.code === 1) return
		// A source under recovery is known to be broken, so it fails once.
		if (media === this.#fault || this.#recovery) return
		this.#fault = media

		if (
			!element.paused &&
			element.networkState !== HTMLMediaElement.NETWORK_NO_SOURCE &&
			media.code !== 2 &&
			media.message.includes(SINK_FAULT)
		) {
			this.#write({ error: { failure: "output", message: media.message } })
			return
		}
		const recovery: Recovery = { resume: this.#state.playing }
		this.#recovery = recovery
		this.#position ??= this.#place(element)
		this.#write({ playing: false })
		void this.#handle(media, source, recovery)
	}

	/** Classify the failure, then publish it if the source still stands. A
	 * network failure with a resolver and budget left recovers instead: an
	 * expired signature refuses the fetch while the bytes stay sound, so a
	 * fresh source heals it. A decode failure never recovers, because a new
	 * signature cannot fix bytes the browser already refused to read. A load
	 * during the check makes the result stale, even of the same source. */
	async #handle(media: MediaError, source: string, recovery: Recovery): Promise<void> {
		const failure = await this.#classify(media.code, source)
		if (this.#recovery !== recovery) return
		if (failure === "network" && this.#recoverable()) await this.#recover(recovery)
		else this.#fail({ failure, message: media.message })
	}

	/** True when a network failure may still ask for a fresh source. */
	#recoverable(): boolean {
		return Boolean(this.resolveSource) && this.#resolutions < this.resolveBudget
	}

	async #classify(code: number, source: string): Promise<PlaybackFailure> {
		if (code === 2) return "network"
		if (code === 3) return "decode"
		return (await this.#reached(source)) ? "decode" : "network"
	}

	/** Swap an expired source for a fresh one and restore the position and
	 * the play or pause state the error interrupted. A seek, a pause, or a
	 * play the caller made meanwhile wins over what the error interrupted.
	 * A resolver that keeps refusing spends the budget, and the last refusal
	 * publishes through the existing failure shape. A load meanwhile makes
	 * the answer stale, so the run stops there. */
	async #recover(recovery: Recovery): Promise<void> {
		const element = this.#element
		const resolve = this.resolveSource
		if (!element || !resolve) return
		this.#write({ recoveries: this.#state.recoveries + 1 })
		if (this.#recovery !== recovery) return
		let fresh: string
		try {
			fresh = await resolve()
		} catch (error) {
			if (this.#recovery === recovery) this.#fail({ failure: "network", message: String(error) })
			return
		}
		if (this.#recovery !== recovery) return
		this.#resolutions += 1
		this.#recovery = null
		this.#point(element, fresh)
		const intent = this.#intent
		this.#write({
			source: fresh,
			error: null,
			currentTime: this.#position ?? element.currentTime,
			rate: element.playbackRate
		})
		this.#wake()
		if (recovery.resume && intent === this.#intent) await this.#start(element)
	}

	/** End the recovery with a failure. The pause settles a play the dead
	 * source would leave pending forever. */
	#fail(error: PlaybackError): void {
		this.#recovery = null
		this.#position = null
		if (!this.#unlocking) this.#element?.pause()
		this.#write({ playing: false, error })
		this.#wake()
	}

	/** A source error covers a file the browser never fetched and bytes it
	 * could not read. A get response that answers ok means the bytes arrived,
	 * so the browser failed to decode them. A blob URL rejects every request
	 * that is not a get, so a head probe would misread a decode failure. */
	async #reached(source: string): Promise<boolean> {
		try {
			const response = await fetch(source, { cache: "no-store" })
			await response.body?.cancel()
			return response.ok
		} catch {
			return false
		}
	}
}
