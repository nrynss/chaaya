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

/** What a source recovery restores once the fresh source loads. A seek, a
 * pause, or a play made meanwhile updates it, so the recovery ends where the
 * caller last asked and not where the failure struck. */
interface Interruption {
	/** The position a seek asked for since the failure, or null. */
	seek: number | null
	/** Whether the fresh source plays on. */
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
	#unlocking: Promise<boolean> | null = null
	#loaded: string | null = null
	#resolutions = 0
	#interruption: Interruption | null = null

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
	 * clears it, so it always names the latest refusal. */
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
		this.#write({ rate: value })
		if (this.#element) this.#element.playbackRate = value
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
		this.#loaded = source
		this.#resolutions = 0
		this.#interruption = null
		this.#write({ source, playing: false, currentTime: 0, duration: 0, buffered: [], error: null })
		element.src = source
		element.load()
	}

	/** Seek to a position in seconds. */
	seek(seconds: number): void {
		const element = this.#element
		if (!element) return
		if (this.#interruption) this.#interruption.seek = seconds
		element.currentTime = seconds
		this.#write({ currentTime: element.currentTime })
	}

	/** Pause the element. */
	pause(): void {
		if (this.#interruption) this.#interruption.resume = false
		this.#element?.pause()
	}

	/** Unlock the element for this session, then play a source. A refused
	 * unlock or play returns false and never throws. A refusal sets
	 * lastPlayError with the browser name and message, and a success
	 * clears it. */
	async play(source?: string): Promise<boolean> {
		const target = source ?? this.source
		if (!target) {
			this.#write({ lastPlayError: { name: "NoSourceError", message: "No source to play." } })
			return false
		}
		if (!(await this.unlock())) return false
		if (target !== this.#loaded) this.load(target)
		const element = this.#element
		if (!element) {
			this.#write({ lastPlayError: { name: "UnknownError", message: "No element to play." } })
			return false
		}
		if (this.#interruption) this.#interruption.resume = true
		try {
			await element.play()
			this.#write({ lastPlayError: null })
			return true
		} catch (error) {
			this.#write({ lastPlayError: toRefusal(error) })
			return false
		}
	}

	/** Spend the first gesture on the element. Later calls reuse the same
	 * promise, so the priming play runs once per session. A refused prime
	 * clears the promise, so the next gesture retries. */
	async unlock(): Promise<boolean> {
		const element = this.#ensureElement()
		if (this.#unlocked) return true
		if (!this.#unlocking) {
			this.#unlocking = this.#prime(element).then((unlocked) => {
				if (!unlocked) this.#unlocking = null
				return unlocked
			})
		}
		return this.#unlocking
	}

	/** Build or adopt the element on first use, so no import touches the
	 * DOM. A caller-supplied element keeps the settings its markup gave it,
	 * and the player only applies its own rate and listeners. */
	#ensureElement(): HTMLMediaElement {
		if (this.#element) return this.#element
		if (this.#supplied) {
			const adopted = this.#supplied
			adopted.playbackRate = this.#state.rate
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
		element.addEventListener("loadedmetadata", this.#readTimeline)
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
	 * muted in its own markup comes out of the prime as it went in. A
	 * refusal sets lastPlayError, and a success clears it. */
	async #prime(element: HTMLMediaElement): Promise<boolean> {
		this.#loaded = silentClip
		const mutedBefore = element.muted
		element.muted = true
		element.src = silentClip
		try {
			await element.play()
			element.pause()
			element.currentTime = 0
			element.muted = mutedBefore
			this.#unlocked = true
			this.#write({ lastPlayError: null })
			return true
		} catch (error) {
			element.muted = mutedBefore
			this.#write({ lastPlayError: toRefusal(error) })
			return false
		}
	}

	#readClock = (): void => {
		const element = this.#element
		if (element) this.#write({ currentTime: element.currentTime })
	}

	#readTimeline = (): void => {
		const element = this.#element
		if (!element) return
		this.#write({
			duration: Number.isFinite(element.duration) ? element.duration : 0,
			buffered: this.#spans(element)
		})
	}

	#readBuffered = (): void => {
		const element = this.#element
		if (element) this.#write({ buffered: this.#spans(element) })
	}

	/** Read the element's spans, keeping the held list when nothing moved. */
	#spans(element: HTMLMediaElement): readonly BufferedSpan[] {
		const spans = readSpans(element)
		return sameSpans(spans, this.#state.buffered) ? this.#state.buffered : spans
	}

	#onPlay = (): void => {
		this.#write({ playing: true })
	}

	#onPause = (): void => {
		this.#write({ playing: false })
	}

	#onRateChange = (): void => {
		const element = this.#element
		if (element) this.#write({ rate: element.playbackRate })
	}

	#onError = (): void => {
		const element = this.#element
		const media = element?.error
		const source = this.#loaded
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

		if (
			!element.paused &&
			element.networkState !== HTMLMediaElement.NETWORK_NO_SOURCE &&
			media.code !== 2 &&
			media.message.includes(SINK_FAULT)
		) {
			this.#write({ error: { failure: "output", message: media.message } })
			return
		}
		const interruption: Interruption = { seek: null, resume: this.#state.playing }
		this.#interruption = interruption
		this.#write({ playing: false })
		void this.#handle(media, source, interruption)
	}

	/** Classify the failure, then publish it if the source still stands. A
	 * network failure with a resolver and budget left recovers instead: an
	 * expired signature refuses the fetch while the bytes stay sound, so a
	 * fresh source heals it. A decode failure never recovers, because a new
	 * signature cannot fix bytes the browser already refused to read. A
	 * source swap during the check makes the result stale. */
	async #handle(media: MediaError, source: string, interruption: Interruption): Promise<void> {
		const failure = await this.#classify(media.code, source)
		if (this.#loaded !== source) return
		if (
			failure === "network" &&
			this.resolveSource &&
			this.#resolutions < this.resolveBudget
		) {
			await this.#recover(source, interruption)
			return
		}
		this.#interruption = null
		this.#write({ error: { failure, message: media.message } })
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
	 * publishes through the existing failure shape. A source swap meanwhile
	 * makes the answer stale, so the run stops there. */
	async #recover(source: string, interruption: Interruption): Promise<void> {
		const element = this.#element
		const resolve = this.resolveSource
		if (!element || !resolve) return
		this.#resolutions += 1
		this.#write({ recoveries: this.#state.recoveries + 1 })
		const position = element.currentTime
		let fresh: string
		try {
			fresh = await resolve()
		} catch (error) {
			if (this.#loaded !== source) return
			this.#interruption = null
			this.#write({ playing: false, error: { failure: "network", message: String(error) } })
			return
		}
		if (this.#loaded !== source) return
		this.#loaded = fresh
		this.#write({ source: fresh, error: null })
		/* Restore the position at once, and again once the fresh metadata
		 * lands. An engine that drops a seek without metadata keeps the
		 * second one, and one that honours the first repeats the same
		 * value. */
		const restore = (): void => {
			element.currentTime = interruption.seek ?? position
			this.#write({ currentTime: element.currentTime })
		}
		element.src = fresh
		element.load()
		restore()
		element.addEventListener(
			"loadedmetadata",
			() => {
				// Another load or a newer failure owns the element by now.
				if (this.#interruption !== interruption) return
				restore()
				this.#interruption = null
			},
			{ once: true }
		)
		if (interruption.resume) {
			try {
				await element.play()
				this.#write({ lastPlayError: null })
			} catch (error) {
				this.#write({ lastPlayError: toRefusal(error) })
			}
		}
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
