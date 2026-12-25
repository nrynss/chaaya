import { Notifier, type Observable } from "../core/observable.js"
import { BloodError } from "./error.js"
import { instantiate, type BloodInstance, type BloodModuleSource } from "./instance.js"
import { decodeStep, encodeJson, type BloodCommand } from "./wire.js"

/** What `observe` follows. Every Chaaya observable fits, and so does a
 * recording session, which has no `version`. `attach` is optional, because a
 * player has no lifetime to start. */
export interface BloodTarget {
	subscribe(listener: () => void): () => void
	attach?(): () => void
}

/** Handlers by command name. The names are the app's own. A handler may be
 * async. */
export type BloodCommands = Readonly<Record<string, (data: unknown) => unknown>>

/** What `loadBlood` needs beside the module. */
export interface BloodOptions<S> {
	/** The state before the first call. It must have a JSON form. */
	readonly initial: S
	/** Handlers for the commands the module may ask for. */
	readonly commands?: BloodCommands
	/** Hears each failure that has no caller to throw to: a call an
	 * observation made, a `read` that threw, and a handler that failed. */
	readonly onError: (error: unknown) => void
	/** Functions the module imports. Omit for a module with none. */
	readonly imports?: WebAssembly.Imports
}

/**
 * A loaded Blood module and the state it computes.
 *
 * It is an observable, so a Svelte view wraps it in `reactive` and a React
 * component passes it to `useObservable`. It notifies once per call that
 * changed the state. An answer with an equal state notifies nothing.
 */
export interface BloodApp<S> extends Observable {
	/** The state the last answer gave, or `initial`. Replaced, never mutated.
	 * The binding does not check its shape against `S`. */
	readonly state: S
	/**
	 * Send `value` and the current state to an export, then apply its answer.
	 *
	 * Everything happens before `send` returns: the call, the notification,
	 * and each command handler. Call it inside a click handler and a command
	 * that opens the microphone still runs inside the user's gesture. A
	 * failed call throws a `BloodError`.
	 */
	send(exportName: string, value: unknown): void
	/**
	 * Send `read(target)` to an export once now and once per notification,
	 * and attach the target when it has an `attach`. Returns the teardown,
	 * which is safe to call twice.
	 *
	 * `read` runs at the notification. A reading of `undefined` sends
	 * nothing. Commands run in a microtask, after the notification ends.
	 */
	observe<T extends BloodTarget>(
		target: T,
		exportName: string,
		read: (target: T) => unknown
	): () => void
	/** Send bytes to an export and return the bytes it answers. State and
	 * commands play no part. A failed call throws a `BloodError`. */
	call(exportName: string, input: Uint8Array): Uint8Array<ArrayBuffer>
}

/** One `observe` call. */
interface Observation {
	readonly exportName: string
	open: boolean
	/** Set once it reported the trap, so a dead module is not reported again
	 * on every later notification. */
	trapSeen: boolean
}

/** A reading that waits for its call. */
interface Reading {
	readonly observation: Observation
	readonly text: string
}

/**
 * Load a Blood module built as a `wasm32-unknown-unknown` cdylib.
 *
 * Nothing here touches the DOM. The wire and a worked Blood module are in
 * `docs/bindings.md`.
 */
export async function loadBlood<S>(
	source: BloodModuleSource | PromiseLike<BloodModuleSource>,
	options: BloodOptions<S>
): Promise<BloodApp<S>> {
	const stateText = encodeJson("The initial state", options.initial)
	return new LoadedApp(await instantiate(source, options.imports ?? {}), options, stateText)
}

class LoadedApp<S> extends Notifier implements BloodApp<S> {
	readonly #instance: BloodInstance
	readonly #commands: BloodCommands
	readonly #onError: (error: unknown) => void
	#state: S
	/** The state as JSON, which is what the next call sends. */
	#stateText: string
	#waiting: Reading[] = []
	#draining = false

	constructor(instance: BloodInstance, options: BloodOptions<S>, stateText: string) {
		super()
		this.#instance = instance
		this.#commands = options.commands ?? {}
		this.#onError = options.onError
		this.#state = options.initial
		this.#stateText = stateText
	}

	get state(): S {
		return this.#state
	}

	call(exportName: string, input: Uint8Array): Uint8Array<ArrayBuffer> {
		try {
			return this.#instance.call(exportName, input)
		} finally {
			this.#drain()
		}
	}

	send(exportName: string, value: unknown): void {
		const text = encodeJson("The value", value)
		let commands: readonly BloodCommand[]
		try {
			commands = this.#step(exportName, text)
		} finally {
			this.#drain()
		}
		this.#run(commands)
	}

	observe<T extends BloodTarget>(
		target: T,
		exportName: string,
		read: (target: T) => unknown
	): () => void {
		this.#instance.find(exportName)
		const observation: Observation = { exportName, open: true, trapSeen: false }
		const deliver = (): void => {
			let text: string
			try {
				const value = read(target)
				if (value === undefined) return
				text = encodeJson("The reading", value)
			} catch (error) {
				this.#report(error)
				return
			}
			this.#waiting.push({ observation, text })
			this.#drain()
		}
		const unsubscribe = target.subscribe(deliver)
		let detach: (() => void) | undefined
		const teardown = (): void => {
			if (!observation.open) return
			observation.open = false
			unsubscribe()
			detach?.()
		}
		try {
			deliver()
			detach = target.attach?.()
			if (target.attach !== undefined && typeof detach !== "function") {
				detach = undefined
				throw new TypeError("attach() must return its teardown function.")
			}
		} catch (error) {
			teardown()
			throw error
		}
		return teardown
	}

	/** Deliver the waiting readings in order. A notification that arrives
	 * while a call runs, or while another reading is applied, waits here. */
	#drain(): void {
		if (this.#draining || this.#instance.running) return
		this.#draining = true
		try {
			for (let next = this.#waiting.shift(); next !== undefined; next = this.#waiting.shift()) {
				this.#apply(next)
			}
		} finally {
			this.#draining = false
		}
	}

	#apply({ observation, text }: Reading): void {
		if (!observation.open) return
		try {
			this.#step(observation.exportName, text, (commands) => {
				// The target is still notifying, and a recording session must not get
				// a command from its own listener. The microtask lets it finish. It is
				// queued before the state listeners run, so commands keep the order
				// of their calls.
				queueMicrotask(() => this.#run(commands, observation))
			})
		} catch (error) {
			if (error instanceof BloodError && (error.code === "trap" || error.code === "trapped")) {
				if (observation.trapSeen) return
				observation.trapSeen = true
			}
			this.#report(error)
		}
	}

	/** Make one call and apply its state. The whole answer is checked first,
	 * so a rejected one changes nothing. */
	#step(
		exportName: string,
		text: string,
		plan?: (commands: readonly BloodCommand[]) => void
	): readonly BloodCommand[] {
		const input = new TextEncoder().encode(`{"state":${this.#stateText},"value":${text}}`)
		const step = decodeStep(exportName, this.#instance.call(exportName, input))
		for (const { name } of step.commands) {
			if (Object.hasOwn(this.#commands, name)) continue
			throw new BloodError("unknown_command", `${exportName} asked for ${name}, which has no handler.`, {
				exportName,
				command: name
			})
		}
		if (step.commands.length > 0) plan?.(step.commands)
		if ("state" in step) {
			const stateText = JSON.stringify(step.state)
			if (stateText !== this.#stateText) {
				this.#state = step.state as S
				this.#stateText = stateText
				this.notify()
			}
		}
		return step.commands
	}

	/** Run commands in order. One that fails does not stop the next. */
	#run(commands: readonly BloodCommand[], observation?: Observation): void {
		for (const { name, data } of commands) {
			if (observation !== undefined && !observation.open) return
			const failed = (cause: unknown): void => {
				this.#report(
					new BloodError("command", `The handler for ${name} failed.`, { command: name, cause })
				)
			}
			try {
				Promise.resolve(this.#commands[name](data)).catch(failed)
			} catch (cause) {
				failed(cause)
			}
		}
	}

	/** Hand an error to the page. This often runs inside a notification, and
	 * a target may drop what its listeners throw, so nothing escapes. */
	#report(error: unknown): void {
		try {
			this.#onError(error)
		} catch (thrown) {
			console.error("A Blood onError handler threw.", thrown, error)
		}
	}
}
