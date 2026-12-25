import { BloodError } from "./error.js"
import { unpackAnswer } from "./wire.js"

/** Where a module comes from. A `fetch` promise works as it is. */
export type BloodModuleSource = BufferSource | Response | WebAssembly.Module

/** The alignment every buffer is allocated at. */
const ALIGN = 16

type WasmFunction = (...args: number[]) => unknown

/** One Blood instance, and the only code that touches its memory. */
export class BloodInstance {
	readonly #exports: WebAssembly.Exports
	readonly #memory: WebAssembly.Memory
	readonly #alloc: WasmFunction
	readonly #free: WasmFunction
	#running = false
	#trapped = false

	constructor(exports: WebAssembly.Exports) {
		const { memory, blood_alloc: alloc, blood_free: free, __wasm_call_ctors: construct } = exports
		if (!(memory instanceof WebAssembly.Memory)) throw lacks("memory")
		if (typeof alloc !== "function") throw lacks("blood_alloc")
		if (typeof free !== "function") throw lacks("blood_free")
		this.#exports = exports
		this.#memory = memory
		this.#alloc = alloc as WasmFunction
		this.#free = free as WasmFunction
		if (typeof construct === "function") {
			this.#enter("__wasm_call_ctors", construct as WasmFunction)
		}
	}

	/** True while an export is on the stack. */
	get running(): boolean {
		return this.#running
	}

	/** Find an export, or throw `missing_export`. */
	find(name: string): WasmFunction {
		const found = this.#exports[name]
		if (typeof found !== "function") {
			throw new BloodError("missing_export", `The module exports no function named ${name}.`, {
				exportName: name
			})
		}
		return found as WasmFunction
	}

	/** Send bytes to an export and return a copy of the bytes it answers. */
	call(name: string, input: Uint8Array): Uint8Array<ArrayBuffer> {
		if (this.#trapped) {
			throw new BloodError("trapped", `An earlier call trapped, so ${name} did not run.`, {
				exportName: name
			})
		}
		if (this.#running) {
			throw new BloodError("busy", `The module is inside a call, so ${name} did not run.`, {
				exportName: name
			})
		}
		const target = this.find(name)
		const size = input.byteLength
		this.#running = true
		try {
			const at = size === 0 ? 0 : Number(this.#enter(name, this.#alloc, size, ALIGN)) >>> 0
			if (size > 0 && at === 0) {
				throw new BloodError("memory", `The module could not allocate ${size} bytes.`, {
					exportName: name
				})
			}
			try {
				this.#bytes().set(input, at)
				return this.#take(name, this.#enter(name, target, at, size), { at, size })
			} finally {
				this.#release(name, at, size)
			}
		} finally {
			this.#running = false
		}
	}

	/** Copy an answer out and free it. A refusal throws its reason. */
	#take(
		name: string,
		packed: unknown,
		input: { readonly at: number; readonly size: number }
	): Uint8Array<ArrayBuffer> {
		const { refused, at, size } = unpackAnswer(name, packed, this.#memory.buffer.byteLength, input)
		const bytes = new Uint8Array(size)
		bytes.set(this.#bytes().subarray(at, at + size))
		this.#release(name, at, size)
		if (!refused) return bytes
		const reason = new TextDecoder().decode(bytes)
		throw new BloodError("refused", `${name} refused the call${reason === "" ? "." : `: ${reason}`}`, {
			exportName: name,
			reason
		})
	}

	/** Free a buffer. A trapped allocator is never entered again. */
	#release(name: string, at: number, size: number): void {
		if (size > 0 && !this.#trapped) this.#enter(name, this.#free, at, size)
	}

	/** A view made fresh each time, because any call may grow the memory and
	 * detach the last one. */
	#bytes(): Uint8Array {
		return new Uint8Array(this.#memory.buffer)
	}

	/** Enter the module. Anything thrown out of it, an exception from a page
	 * import included, skipped the cleanup of the frames it crossed. The
	 * instance is done for in every such case. */
	#enter(name: string, target: WasmFunction, ...args: number[]): unknown {
		try {
			return target(...args)
		} catch (cause) {
			this.#trapped = true
			throw new BloodError("trap", `${name} trapped. The module takes no more calls.`, {
				exportName: name,
				cause
			})
		}
	}
}

function lacks(name: string): BloodError {
	return new BloodError("load", `This is not a Blood cdylib. It does not export ${name}.`, {
		exportName: name
	})
}

/** Instantiate a module and run its constructors once. */
export async function instantiate(
	source: BloodModuleSource | PromiseLike<BloodModuleSource>,
	imports: WebAssembly.Imports
): Promise<BloodInstance> {
	let exports: WebAssembly.Exports
	try {
		const module = await compile(await source)
		exports = (await WebAssembly.instantiate(module, imports)).exports
	} catch (cause) {
		if (cause instanceof BloodError) throw cause
		throw new BloodError("load", "The Blood module did not load.", { cause })
	}
	return new BloodInstance(exports)
}

async function compile(source: BloodModuleSource): Promise<WebAssembly.Module> {
	if (source instanceof WebAssembly.Module) return source
	if (!("arrayBuffer" in source)) return WebAssembly.compile(source)
	if (!source.ok) {
		throw new BloodError("load", `The Blood module answered HTTP ${source.status}.`)
	}
	// The streaming compiler insists on the media type. A host that serves
	// another one still gets a module, one buffer later.
	const type = source.headers.get("content-type")?.split(";")[0].trim().toLowerCase()
	if (type === "application/wasm") return WebAssembly.compileStreaming(source)
	return WebAssembly.compile(await source.arrayBuffer())
}
