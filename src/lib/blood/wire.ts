import { BloodError } from "./error.js"

/** A packed answer, taken apart. */
export interface PackedAnswer {
	readonly refused: boolean
	readonly at: number
	readonly size: number
}

/** One request the module made of the page. */
export interface BloodCommand {
	readonly name: string
	readonly data: unknown
}

/** A decoded step. `state` is absent when the module left the state alone. */
export interface BloodStep {
	readonly state?: unknown
	readonly commands: readonly BloodCommand[]
}

function malformed(exportName: string, what: string, cause?: unknown): BloodError {
	return new BloodError("malformed", `The answer of ${exportName} is malformed. ${what}`, {
		exportName,
		...(cause === undefined ? {} : { cause })
	})
}

/**
 * Take a packed answer apart and check it against the memory it points into.
 *
 * The low 32 bits are the address and the next 31 are the size. The top bit
 * marks a refusal. The module allocated the bytes at their exact size, so
 * there is no capacity to outgrow and nothing to truncate or retry.
 */
export function unpackAnswer(
	exportName: string,
	packed: unknown,
	memorySize: number,
	input: { readonly at: number; readonly size: number }
): PackedAnswer {
	if (typeof packed !== "bigint") {
		throw malformed(exportName, "The export must return the packed u64.")
	}
	const bits = BigInt.asUintN(64, packed)
	const refused = bits >> 63n === 1n
	const size = Number((bits >> 32n) & 0x7fffffffn)
	const at = Number(bits & 0xffffffffn)
	if (size === 0) {
		if (at !== 0) throw malformed(exportName, "An empty answer has no address.")
		return { refused, at, size }
	}
	if (at === 0 || at + size > memorySize) {
		throw malformed(exportName, "It points outside the module's memory.")
	}
	// The input is the page's to free. An answer inside it would be freed twice.
	if (at < input.at + input.size && input.at < at + size) {
		throw malformed(exportName, "It points into the input, which the page frees.")
	}
	return { refused, at, size }
}

/** A value as JSON text. JSON has no form for undefined or a function. */
export function encodeJson(what: string, value: unknown): string {
	const text: string | undefined = JSON.stringify(value)
	if (text === undefined) throw new TypeError(`${what} has no JSON form.`)
	return text
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Read the bytes of an answer as `{ "state"?, "commands"? }`. */
export function decodeStep(exportName: string, bytes: Uint8Array): BloodStep {
	let answer: unknown
	try {
		answer = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
	} catch (cause) {
		throw malformed(exportName, "It is not JSON.", cause)
	}
	if (!isObject(answer)) throw malformed(exportName, "It is not an object.")
	const listed = Object.hasOwn(answer, "commands") ? answer.commands : []
	if (!Array.isArray(listed)) throw malformed(exportName, "Its commands are not a list.")
	const commands = listed.map((entry: unknown): BloodCommand => {
		if (!isObject(entry) || typeof entry.name !== "string") {
			throw malformed(exportName, "A command has no name.")
		}
		return { name: entry.name, data: entry.data }
	})
	return Object.hasOwn(answer, "state") ? { state: answer.state, commands } : { commands }
}
