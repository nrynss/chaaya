import { type Observable } from "../core/observable.js";
import { type BloodModuleSource } from "./instance.js";
/** What `observe` follows. Every Chaaya observable fits, and so does a
 * recording session, which has no `version`. `attach` is optional, because a
 * player has no lifetime to start. */
export interface BloodTarget {
    subscribe(listener: () => void): () => void;
    attach?(): () => void;
}
/** Handlers by command name. The names are the app's own. A handler may be
 * async. */
export type BloodCommands = Readonly<Record<string, (data: unknown) => unknown>>;
/** What `loadBlood` needs beside the module. */
export interface BloodOptions<S> {
    /** The state before the first call. It must have a JSON form, or
     * `loadBlood` rejects with a `TypeError`. */
    readonly initial: S;
    /** Handlers for the commands the module may ask for. */
    readonly commands?: BloodCommands;
    /** Hears each failure that has no caller to throw to: a call an
     * observation made, a `read` that threw or gave a value with no JSON form,
     * and a handler that failed. */
    readonly onError: (error: unknown) => void;
    /** Functions the module imports. Omit for a module with none. */
    readonly imports?: WebAssembly.Imports;
}
/**
 * A loaded Blood module and the state it computes.
 *
 * It is an observable, so a Svelte view wraps it in `reactive` and a React
 * component passes it to `useObservable`. It notifies once per call that
 * changed the state. An answer whose state has the same JSON text notifies
 * nothing. Key order is part of that text.
 */
export interface BloodApp<S> extends Observable {
    /** The state the last answer gave, or `initial`. Replaced, never mutated.
     * The binding does not check its shape against `S`. */
    readonly state: S;
    /**
     * Send `value` and the current state to an export, then apply its answer.
     *
     * Everything happens before `send` returns: the call, the notification,
     * and each command handler. Call it inside a click handler and a command
     * that opens the microphone still runs inside the user's gesture. They
     * run ahead of any command of an earlier call that still waits. A failed
     * call throws a `BloodError`, and a value with no JSON form a `TypeError`.
     */
    send(exportName: string, value: unknown): void;
    /**
     * Send `read(target)` to an export once now and once per notification,
     * and attach the target when it has an `attach`. Returns the teardown,
     * which is safe to call twice.
     *
     * Observations of one target share one attachment, across apps too. The
     * last teardown ends it. An `attach()` that returns no teardown throws a
     * `TypeError`. The binding cannot see an `attach()` the page calls itself,
     * so leave the lifetime to one side.
     *
     * `read` runs at the notification. A reading of `undefined` sends
     * nothing. Commands run in a microtask, after the notification ends.
     */
    observe<T extends BloodTarget>(target: T, exportName: string, read: (target: T) => unknown): () => void;
    /** Send bytes to an export and return the bytes it answers. State and
     * commands play no part. A failed call throws a `BloodError`. */
    call(exportName: string, input: Uint8Array): Uint8Array<ArrayBuffer>;
}
/**
 * Load a Blood module built as a `wasm32-unknown-unknown` cdylib.
 *
 * Nothing here touches the DOM. The wire and a worked Blood module are in
 * `docs/bindings.md`.
 */
export declare function loadBlood<S>(source: BloodModuleSource | PromiseLike<BloodModuleSource>, options: BloodOptions<S>): Promise<BloodApp<S>>;
