/**
 * Why the binding failed.
 *
 * - `load`: the module did not fetch, compile, or link, or it lacks the
 *   memory and the allocator every Blood module exports.
 * - `missing_export`: the module has no export of that name.
 * - `busy`: a page function the module imports called back into the module.
 * - `memory`: the module's allocator could not hold the input.
 * - `refused`: the export refused the call. `reason` holds its words.
 * - `trap`: the call did not return. The instance is broken from here on.
 * - `trapped`: an earlier call trapped, so this one never ran.
 * - `malformed`: the answer breaks the wire. The state did not change and no
 *   command ran.
 * - `unknown_command`: the answer names a command the page has no handler
 *   for. The state did not change and no command ran.
 * - `command`: a handler threw or rejected. `cause` holds what it threw.
 */
export type BloodErrorCode =
	| "load"
	| "missing_export"
	| "busy"
	| "memory"
	| "refused"
	| "trap"
	| "trapped"
	| "malformed"
	| "unknown_command"
	| "command"

/** What a `BloodError` knows beside its code and message. */
export interface BloodErrorDetail {
	readonly exportName?: string
	readonly command?: string
	readonly reason?: string
	readonly cause?: unknown
}

/**
 * A failure of the module, its wire, or a command. Branch on `code`.
 *
 * A caller's own mistake is a plain `TypeError` instead: a value with no JSON
 * form, or an `attach()` that returns no teardown.
 */
export class BloodError extends Error {
	readonly code: BloodErrorCode
	/** The export the failed call named, when there was one. */
	readonly exportName: string | undefined
	/** The command behind `unknown_command` and `command`. */
	readonly command: string | undefined
	/** The words a refusal gave. Empty when it gave none. */
	readonly reason: string | undefined

	constructor(code: BloodErrorCode, message: string, detail: BloodErrorDetail = {}) {
		super(message, "cause" in detail ? { cause: detail.cause } : undefined)
		this.name = "BloodError"
		this.code = code
		this.exportName = detail.exportName
		this.command = detail.command
		this.reason = detail.reason
	}
}
