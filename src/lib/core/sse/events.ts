import { Notifier } from "../observable.js"
import type { Observable } from "../observable.js"
import type { EventFrame, NamedEvent } from "./frame.js"
import { FrameLoop, isReplayId } from "./loop.js"
import type { FrameDecision, StreamConnection } from "./loop.js"
import type { ReconnectOptions } from "./reconnect.js"

/** Where one event stream stands. Same states as the shared loop. */
export type EventConnection = StreamConnection

/** What createEventStream needs. Event names are the caller's. Nothing here reads a job frame. */
export interface EventStreamOptions {
	/** Extra headers. Accept is always text/event-stream. Merged over `requestInit` headers. */
	headers?: HeadersInit
	/** Extra fetch fields. `headers` and `credentials` carry auth. `accept` does not stick. `signal` is ignored. */
	requestInit?: RequestInit
	/** Event names to keep. Omit to keep every named event. A plain array, so `includes` does not walk the prototype. */
	events?: readonly string[]
	/** How many accepted events to keep. Omit to keep every accepted event. A positive limit keeps the last limit events in arrival order. Zero keeps none and still delivers each accepted event to `onFrame`. A negative, fractional, non finite or unsafe limit throws `RangeError` at creation. */
	maxEvents?: number
	/** Event names that end the stream. The first one closes it.
	 * A name that is absent from `events` can never stop the stream: the
	 * filter refuses the frame before the terminal check runs. */
	terminal?: readonly string[]
	/** Read events the stream may have missed. It runs once per open connection. */
	catchUp?: () => Promise<readonly NamedEvent[] | void>
	/** Run for each accepted event. A comment frame never arrives here. It calls `onComment`. */
	onFrame?: (event: NamedEvent) => void
	/** Run when a comment frame arrives, including a heartbeat. The argument is the comment text, the same string `FrameLoop` passes. */
	onComment?: (comment: string) => void
	/** Run when a dropped stream opens again. It receives the new count. */
	onReconnect?: (count: number) => void
	/** The reconnect schedule. Omit for the shared default. */
	reconnect?: ReconnectOptions
	/** Pause while the page is hidden or offline instead of spending
	 * reconnect attempts it cannot use. Defaults to true. */
	pauseWhenHidden?: boolean
}

/** A live named-event stream. It is an observable: one notify per kept
 * event, per connection change, and per comment. */
export interface EventStream extends Observable {
	readonly connection: EventConnection
	readonly reconnects: number
	/** Kept events in arrival order. The list is replaced, never mutated, so
	 * the same reference holds between notifications. A bound from
	 * `maxEvents` caps the list at that length. */
	readonly events: readonly NamedEvent[]
	readonly lastEventId: number
	/** Epoch milliseconds of the last comment frame. Undefined until one arrives. */
	readonly lastComment: number | undefined
	/** Adopt events captured before this view existed. Call it before attach().
	 * A terminal event in this list closes the stream before attach(), so
	 * attach() then connects nothing. */
	prime(events: readonly NamedEvent[]): void
	/** Follow the stream. It returns the teardown, which closes the stream. */
	attach(): () => void
	/** Stop following. A second call changes nothing. */
	close(): void
}

/** Events captured before the page that renders them exists.
 * This is not a product topic. It is a list of frames. */
export class FrameBuffer {
	readonly events: NamedEvent[] = []

	push(event: NamedEvent): void {
		this.events.push(event)
	}

	drain(): NamedEvent[] {
		const copy = this.events.slice()
		this.events.length = 0
		return copy
	}
}

/**
 * Follow one named-event stream.
 *
 * This is not a job client. It does not read a job id, a stage, or a fixed
 * set of event names. The fetch loop is `FrameLoop` in core. This function
 * only decides which names to keep.
 *
 * Transport: named SSE over `fetch`. This is not `EventSource`. The browser
 * event source hides a refused status and uses its own retry. There is no
 * WebSocket path.
 *
 * Last-Event-ID matches the job stream. The first connect does not send it,
 * even after `prime()`. A reconnect sends it when the cursor is not 0.
 *
 * Dedup assumes strictly climbing ids. A positive id less than or equal to
 * the cursor is a replay and is dropped. An empty `id:` line (`resetId`)
 * clears the cursor, so the next positive id is new. An explicit `id: 0`
 * does the same. A frame with no id line is kept and does not move the
 * cursor. Comment frames update `lastComment` and call `onComment`. They do not call `onFrame`, they are not events, and they do not move the cursor, even when the comment carries an id line.
 *
 * A terminal name that is absent from the `events` filter never arrives, so
 * it cannot stop the stream. `prime()` with a terminal event closes the
 * stream before `attach()`, and `attach()` then connects nothing.
 *
 * `maxEvents` bounds the kept list. Omit it to keep every accepted event.
 * A positive limit keeps the last limit events. Zero keeps an empty list
 * and still delivers each accepted event to `onFrame`. Acceptance, the
 * cursor, and terminal handling do not depend on storage.
 */
export function createEventStream(url: string, options: EventStreamOptions = {}): EventStream {
	return new NamedEventStream(url, options)
}

class NamedEventStream extends Notifier implements EventStream {
	#events: readonly NamedEvent[] = []
	/** True while this stream applies a prime or catch-up event, so the
	 * loop's own notify folds into the one this stream sends. */
	#applying = false
	#loopChanged = false

	readonly #options: EventStreamOptions
	readonly #allowed: readonly string[] | undefined
	readonly #maxEvents: number | undefined
	readonly #terminal: readonly string[]
	readonly #loop: FrameLoop

	constructor(url: string, options: EventStreamOptions) {
		super()
		const maxEvents = options.maxEvents
		if (maxEvents !== undefined && (!Number.isSafeInteger(maxEvents) || maxEvents < 0)) {
			throw new RangeError(`maxEvents ${maxEvents} must be a safe integer and at least zero`)
		}
		this.#maxEvents = maxEvents
		this.#options = options
		this.#allowed = options.events
		this.#terminal = options.terminal ?? []
		const given = options.requestInit
		const headers = new Headers(given?.headers)
		if (options.headers !== undefined) {
			new Headers(options.headers).forEach((value, key) => {
				headers.set(key, value)
			})
		}
		this.#loop = new FrameLoop({
			url,
			requestInit: { ...given, headers },
			reconnect: options.reconnect,
			pauseWhenHidden: options.pauseWhenHidden,
			onReconnect: options.onReconnect,
			onComment: (comment) => {
				options.onComment?.(comment)
			},
			onFrame: (frame) => this.#onWire(frame),
			catchUp: () => this.#catchUp(),
		})
		this.#loop.subscribe(() => {
			if (this.#applying) this.#loopChanged = true
			else this.notify()
		})
	}

	get events(): readonly NamedEvent[] {
		return this.#events
	}

	get connection(): EventConnection {
		return this.#loop.connection
	}

	get reconnects(): number {
		return this.#loop.reconnects
	}

	get lastEventId(): number {
		return this.#loop.lastEventId
	}

	get lastComment(): number | undefined {
		return this.#loop.lastComment
	}

	prime(events: readonly NamedEvent[]): void {
		for (const event of events) this.#applyEvent(event)
	}

	attach(): () => void {
		return this.#loop.attach()
	}

	close(): void {
		this.#loop.close()
	}

	#onWire(frame: EventFrame): FrameDecision {
		const named: NamedEvent = { id: frame.id, name: frame.name, data: frame.data }
		if (frame.idSet) named.idSet = true
		if (frame.resetId) named.resetId = true
		return this.#acceptEvent(named, true)
	}

	/** Replace the kept list with the newest events `maxEvents` allows.
	 * A zero limit stores nothing. A positive limit copies at most limit
	 * minus one earlier events before it appends the new one. */
	#store(event: NamedEvent): void {
		if (this.#maxEvents === undefined) {
			this.#events = [...this.#events, event]
			return
		}
		if (this.#maxEvents === 0) return
		const kept = this.#maxEvents - 1
		this.#events = [...(kept === 0 ? [] : this.#events.slice(-kept)), event]
	}

	/** Keep one event, or drop it.
	 * A wire frame lets the loop move Last-Event-ID from `idSet` / `resetId`, then stop.
	 * Prime and catch-up are not wire frames, so they move the cursor here. */
	#acceptEvent(event: NamedEvent, wire: boolean, markAccepted?: () => void): FrameDecision {
		if (this.#loop.stopped) return { keep: false }
		if (this.#allowed !== undefined && !this.#allowed.includes(event.name)) return { keep: false }
		if (isReplayId(this.#loop.lastEventId, event)) return { keep: false }
		this.#store(event)
		markAccepted?.()
		this.#options.onFrame?.(event)
		if (!wire) this.#loop.noteId(event)
		const stop = this.#terminal.includes(event.name)
		if (!wire && stop) this.#loop.close()
		return { keep: true, stop: wire && stop }
	}

	/** Apply one event that is not a wire frame and notify once. A wire
	 * frame notifies through the loop instead. */
	#applyEvent(event: NamedEvent): void {
		let accepted = false
		this.#applying = true
		this.#loopChanged = false
		try {
			this.#acceptEvent(event, false, () => {
				accepted = true
			})
		} finally {
			this.#applying = false
			/** Acceptance is marked before `onFrame` runs. A throwing callback still notifies once. */
			if (accepted || this.#loopChanged) this.notify()
		}
	}

	async #catchUp(): Promise<void> {
		const catchUp = this.#options.catchUp
		if (catchUp === undefined) return
		let missed: readonly NamedEvent[] | void
		try {
			missed = await catchUp()
		} catch {
			return
		}
		if (this.#loop.stopped || missed === undefined) return
		for (const event of missed) {
			this.#applyEvent(event)
			if (this.#loop.stopped) return
		}
	}
}
