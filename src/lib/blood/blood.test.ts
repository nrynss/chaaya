import { readFileSync } from "node:fs"
import { afterEach, describe, expect, test, vi } from "vitest"
import { Notifier } from "../core/observable.js"
import { createEventStream } from "../core/index.js"
import { createRecordingSession } from "../audio/session/session.js"
import {
	BloodError,
	loadBlood,
	type BloodApp,
	type BloodErrorCode,
	type BloodModuleSource,
	type BloodOptions
} from "./index.js"

function bytesOf(name: string): Uint8Array<ArrayBuffer> {
	return new Uint8Array(readFileSync(new URL(`../../../tests/fixtures/blood/${name}.wasm`, import.meta.url)))
}

const studio = bytesOf("studio")
const callback = bytesOf("callback")

interface View {
	events: number
	line: string
	take: string
	clip: string
}

const blank: View = { events: 0, line: "", take: "", clip: "" }

const encode = (text: string): Uint8Array => new TextEncoder().encode(text)
const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)

/** Errors reported to `unexpected`. The binding catches what `onError` throws,
 * so a throw there fails nothing. The check after each test does. */
const surprises: unknown[] = []

/** The `onError` of a test that expects no report. */
const unexpected = (error: unknown): void => {
	surprises.push(error)
}

function open(
	options: Partial<BloodOptions<View>> = {},
	source: BloodModuleSource = studio
): Promise<BloodApp<View>> {
	return loadBlood(source, { initial: blank, onError: unexpected, ...options })
}

/** Run an action that must fail, and return the typed error. */
function failure(action: () => unknown): BloodError {
	try {
		action()
	} catch (error) {
		expect(error).toBeInstanceOf(BloodError)
		return error as BloodError
	}
	throw new Error("Nothing was thrown.")
}

async function rejection(promise: Promise<unknown>): Promise<BloodError> {
	const error: unknown = await promise.then(
		() => undefined,
		(reason: unknown) => reason
	)
	expect(error).toBeInstanceOf(BloodError)
	return error as BloodError
}

class Dial extends Notifier {
	#value: string
	attached = 0
	detached = 0

	constructor(value: string) {
		super()
		this.#value = value
	}
	get value(): string {
		return this.#value
	}
	set(value: string): void {
		this.#value = value
		this.notify()
	}
	attach(): () => void {
		this.attached += 1
		return () => {
			this.detached += 1
			this.set("closed")
		}
	}
}

/** What the page did to the module's heap, seen at the export boundary. */
interface Heap {
	/** Buffers the page took and has not freed, by address. */
	readonly held: Map<number, number>
	/** Frees of a buffer the page took, and of answers the module made. */
	readonly freed: { at: number; size: number }[]
	/** Every allocation the page asked for, in order. */
	readonly asked: { size: number; align: number; at: number }[]
	/** Entries into any export since the instance was made. */
	entries: number
	/** The input of each call to an app's own export, read from the memory. */
	readonly sent: string[]
	memory: WebAssembly.Memory | undefined
	/** Set to make the allocator fail. */
	full: boolean
}

/** Wrap the real exports of the next instance, so a test counts what crosses
 * the boundary instead of trusting the binding's word. */
function watchHeap(): Heap {
	const heap: Heap = { held: new Map(), freed: [], asked: [], entries: 0, sent: [], memory: undefined, full: false }
	const real = WebAssembly.instantiate as unknown as (
		module: WebAssembly.Module,
		imports?: WebAssembly.Imports
	) => Promise<WebAssembly.Instance>
	const watched = async (module: WebAssembly.Module, imports?: WebAssembly.Imports) => {
		const { exports } = await real.call(WebAssembly, module, imports)
		heap.memory = exports.memory as WebAssembly.Memory
		const wrapped: Record<string, unknown> = {}
		for (const [name, value] of Object.entries(exports)) {
			wrapped[name] =
				typeof value !== "function"
					? value
					: (...args: number[]) => {
							heap.entries += 1
							if (name === "blood_alloc" && heap.full) return 0
							if (!name.startsWith("blood_") && !name.startsWith("__")) {
								heap.sent.push(decode(new Uint8Array(heap.memory!.buffer, args[0], args[1])))
							}
							const result: unknown = value(...args)
							if (name === "blood_alloc") {
								const at = Number(result) >>> 0
								heap.held.set(at, args[0])
								heap.asked.push({ size: args[0], align: args[1], at })
							}
							if (name === "blood_free") {
								heap.freed.push({ at: args[0], size: args[1] })
								heap.held.delete(args[0])
							}
							return result
						}
		}
		return { exports: wrapped }
	}
	vi.spyOn(WebAssembly, "instantiate").mockImplementation(
		watched as unknown as typeof WebAssembly.instantiate
	)
	return heap
}

afterEach(async () => {
	vi.restoreAllMocks()
	// A handler that rejects reports a few microtasks later. Let them all run.
	await new Promise((resolve) => setTimeout(resolve))
	expect(surprises.splice(0)).toEqual([])
})

describe("loading", () => {
	test("a module loads from bytes, a compiled module, and a response", async () => {
		const sources = [
			studio,
			studio.buffer,
			await WebAssembly.compile(studio),
			new Response(studio, { headers: { "content-type": "application/wasm" } }),
			new Response(studio, { headers: { "content-type": "application/octet-stream" } }),
			Promise.resolve(new Response(studio))
		]
		for (const source of sources) {
			const app = await loadBlood(source, { initial: blank, onError: unexpected })
			expect(decode(app.call("probe_echo", encode("hi")))).toBe("hi")
		}
	})

	test("only a bare wasm media type streams, and every other one still loads", async () => {
		const stream = vi.spyOn(WebAssembly, "compileStreaming")
		const types = [
			["application/wasm", 1],
			["Application/WASM", 0],
			["application/wasm; charset=utf-8", 0],
			["application/wasm;", 0],
			["application/wasm, application/wasm", 0],
			["text/plain", 0]
		] as const
		for (const [type, streamed] of types) {
			stream.mockClear()
			const app = await open({}, new Response(studio, { headers: { "content-type": type } }))
			expect(decode(app.call("probe_echo", encode("hi"))), type).toBe("hi")
			expect(stream, type).toHaveBeenCalledTimes(streamed)
		}
	})

	test("the constructors run once", async () => {
		const real = WebAssembly.instantiate
		const construct = vi.fn()
		vi.spyOn(WebAssembly, "instantiate").mockImplementation((async (module: WebAssembly.Module) => {
			const { exports } = await real.call(WebAssembly, module, {})
			return { exports: { ...exports, __wasm_call_ctors: construct } }
		}) as unknown as typeof WebAssembly.instantiate)
		const app = await open()
		app.call("probe_echo", encode("a"))
		app.call("probe_echo", encode("b"))
		expect(construct).toHaveBeenCalledTimes(1)
	})

	test("bytes that are not wasm, a refused response, and a failed fetch are load errors", async () => {
		const options = { initial: null, onError: unexpected }
		const garbage = await rejection(loadBlood(encode("nope").slice(), options))
		expect(garbage.code).toBe("load")
		expect(garbage.cause).toBeInstanceOf(WebAssembly.CompileError)
		const gone = await rejection(loadBlood(new Response("", { status: 404 }), options))
		expect(gone.code).toBe("load")
		expect(gone.message).toContain("404")
		const offline = new TypeError("offline")
		const failed = await rejection(loadBlood(Promise.reject(offline), options))
		expect(failed.code).toBe("load")
		expect(failed.cause).toBe(offline)
	})

	test("a missing import is a load error, and a module without the allocator is one too", async () => {
		const unlinked = await rejection(loadBlood(callback, { initial: null, onError: unexpected }))
		expect(unlinked.code).toBe("load")
		// The eight byte header is a whole, valid, empty module.
		const empty = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0])
		const lacking = await rejection(loadBlood(empty, { initial: null, onError: unexpected }))
		expect(lacking.code).toBe("load")
		expect(lacking.exportName).toBe("memory")
	})

	test("an initial state with no JSON form is refused", async () => {
		await expect(loadBlood(studio, { initial: undefined, onError: unexpected })).rejects.toThrow(TypeError)
	})
})

describe("calling", () => {
	test("bytes go in and come out unchanged, empty ones included", async () => {
		const app = await open()
		const every = Uint8Array.from({ length: 256 }, (_, index) => index)
		expect(app.call("probe_echo", every)).toEqual(every)
		expect(app.call("probe_echo", new Uint8Array())).toEqual(new Uint8Array())
	})

	test("an answer far larger than the starting memory arrives whole", async () => {
		const heap = watchHeap()
		const app = await open()
		const before = heap.memory!.buffer.byteLength
		const size = before * 2 + 7
		const answer = app.call("probe_fill", encode(String(size)))
		expect(heap.memory!.buffer.byteLength).toBeGreaterThan(before)
		expect(answer.byteLength).toBe(size)
		expect(answer.every((byte, index) => byte === index % 251)).toBe(true)
		expect(decode(app.call("probe_echo", encode("still here")))).toBe("still here")
	})

	test("an input that grows the memory arrives whole", async () => {
		const heap = watchHeap()
		const app = await open()
		const before = heap.memory!.buffer.byteLength
		const input = Uint8Array.from({ length: before * 2 }, (_, index) => index % 249)
		const answer = app.call("probe_echo", input)
		expect(heap.memory!.buffer.byteLength).toBeGreaterThan(before)
		expect(Buffer.compare(answer, input)).toBe(0)
	})

	test("every buffer is freed on success, refusal, and a malformed answer", async () => {
		const heap = watchHeap()
		const app = await open()
		app.call("probe_echo", encode("abc"))
		expect(heap.held.size).toBe(0)
		expect(heap.freed.map(({ size }) => size)).toEqual([3, 3])
		failure(() => app.call("probe_refuse", encode("abcd")))
		expect(heap.held.size).toBe(0)
		expect(heap.freed.map(({ size }) => size).slice(2)).toEqual([4, 4])
		failure(() => app.call("probe_narrow", encode("abcde")))
		expect(heap.held.size).toBe(0)
		failure(() => app.send("probe_reply", "not json"))
		expect(heap.held.size).toBe(0)
		expect(new Set(heap.freed.slice(-2).map(({ at }) => at)).size).toBe(2)
	})

	test("a long run of large calls does not grow the memory", async () => {
		const heap = watchHeap()
		const app = await open()
		const input = new Uint8Array(100_000).fill(7)
		const refuse = (): unknown => app.call("probe_refuse", input.fill(65))
		for (let round = 0; round < 10; round += 1) {
			app.call("probe_echo", input)
			failure(refuse)
		}
		const settled = heap.memory!.buffer.byteLength
		for (let round = 0; round < 500; round += 1) {
			app.call("probe_echo", input)
			failure(refuse)
		}
		expect(heap.memory!.buffer.byteLength).toBe(settled)
	})

	test("the input is allocated at its exact size and an alignment of 16", async () => {
		const heap = watchHeap()
		const app = await open()
		app.call("probe_echo", encode("abc"))
		expect(heap.asked.map(({ size, align }) => [size, align])).toEqual([[3, 16]])
	})

	test("an allocator that fails is a memory error, and the module lives on", async () => {
		const heap = watchHeap()
		const app = await open()
		heap.full = true
		expect(failure(() => app.call("probe_echo", encode("x"))).code).toBe("memory")
		heap.full = false
		expect(decode(app.call("probe_echo", encode("x")))).toBe("x")
	})

	test("a missing export is a typed error and does not harm the module", async () => {
		const app = await open()
		const error = failure(() => app.call("nowhere", encode("x")))
		expect([error.code, error.exportName]).toEqual(["missing_export", "nowhere"])
		// An own property of every object, and not an export.
		expect(failure(() => app.call("constructor", encode("x"))).code).toBe("missing_export")
		expect(failure(() => app.call("memory", encode("x"))).code).toBe("missing_export")
		expect(decode(app.call("probe_echo", encode("x")))).toBe("x")
	})
})

describe("failing", () => {
	test("a refusal carries the module's words, and an empty one carries none", async () => {
		const app = await open()
		const error = failure(() => app.call("probe_refuse", encode("not today, നന്ദി")))
		expect([error.code, error.reason]).toEqual(["refused", "not today, നന്ദി"])
		expect(failure(() => app.call("probe_refuse", new Uint8Array())).reason).toBe("")
		expect(decode(app.call("probe_echo", encode("x")))).toBe("x")
	})

	test("a trap ends the instance, and no later call enters it", async () => {
		const heap = watchHeap()
		const app = await open()
		const entered = heap.entries
		const error = failure(() => app.call("probe_trap", encode("x")))
		expect(error.code).toBe("trap")
		expect(error.cause).toBeInstanceOf(WebAssembly.RuntimeError)
		// The allocator and the export, and no free into the broken instance.
		expect(heap.entries - entered).toBe(2)
		expect(heap.freed).toEqual([])
		expect(failure(() => app.call("probe_echo", encode("x"))).code).toBe("trapped")
		expect(failure(() => app.send("press", "record")).code).toBe("trapped")
		expect(heap.entries - entered).toBe(2)
		expect(app.state).toBe(blank)
	})

	test("an exception a page import throws ends the instance too", async () => {
		const thrown = new Error("page")
		const app = await loadBlood(callback, {
			initial: null,
			onError: unexpected,
			imports: {
				env: {
					page_call: () => {
						throw thrown
					}
				}
			}
		})
		const error = failure(() => app.call("probe_call", encode("x")))
		expect([error.code, error.cause]).toEqual(["trap", thrown])
		expect(failure(() => app.call("probe_call", encode("x"))).code).toBe("trapped")
	})

	test("a forged answer is malformed", async () => {
		const heap = watchHeap()
		const app = await open()
		const forged = [
			(8n << 32n) | 0xfffffff0n, // past the end of the memory
			8n << 32n, // a size at the null address
			4096n, // an address with no size
			(0x7fffffffn << 32n) | 16n // longer than the memory
		]
		for (const packed of forged) {
			const error = failure(() => app.call("probe_forge", encode(String(packed))))
			expect(error.code, String(packed)).toBe("malformed")
		}
		// The input's own address. The allocator hands the freed block back,
		// so the next input of this size lands where the last one did.
		const digits = String(forged[0]).length
		const last = heap.freed.at(-1)!.at
		const inside = String((1n << 32n) | BigInt(last)).padStart(digits, "0")
		app.call("probe_echo", new Uint8Array())
		const freed = heap.freed.length
		const landed: number[] = []
		const set = heap.held.set.bind(heap.held)
		heap.held.set = (at, size) => {
			landed.push(at)
			return set(at, size)
		}
		const error = failure(() => app.call("probe_forge", encode(inside)))
		expect(landed).toEqual([last])
		expect(error.code).toBe("malformed")
		expect(heap.freed.length - freed).toBe(1)
	})

	test("an answer that starts anywhere inside the input is malformed", async () => {
		const heap = watchHeap()
		const app = await open()
		// Every input here has one length, so the allocator reuses one address.
		const forge = (packed: bigint): unknown => app.call("probe_forge", encode(String(packed).padStart(20, "0")))
		forge(0n)
		const { at } = heap.asked[0]
		for (const offset of [0, 5, 19]) {
			const error = failure(() => forge((1n << 32n) | BigInt(at + offset)))
			expect([error.code, heap.asked.at(-1)!.at], `offset ${offset}`).toEqual(["malformed", at])
		}
		// One that starts before the input and runs into it overlaps too.
		expect(failure(() => forge((2n << 32n) | BigInt(at - 1))).code).toBe("malformed")
		expect(heap.held.size).toBe(0)
		// One that ends where the input starts does not. Freeing a forged answer
		// may break the heap, so it runs last.
		let error: unknown
		try {
			forge((1n << 32n) | BigInt(at - 1))
		} catch (thrown) {
			error = thrown
		}
		expect((error as BloodError | undefined)?.code).not.toBe("malformed")
	})

	test("an answer may end at the end of the memory, and one byte more is malformed", async () => {
		const heap = watchHeap()
		const app = await open()
		const forge = (at: number): unknown => app.call("probe_forge", encode(String((8n << 32n) | BigInt(at))))
		const end = heap.memory!.buffer.byteLength
		expect(failure(() => forge(end - 7)).code).toBe("malformed")
		expect(heap.held.size).toBe(0)
		// The answer that fits is forged, so freeing it may break the heap. Run it last.
		let error: unknown
		try {
			forge(end - 8)
		} catch (thrown) {
			error = thrown
		}
		expect((error as BloodError | undefined)?.code).not.toBe("malformed")
	})

	test("an answer of the wrong type or the wrong JSON is malformed", async () => {
		const app = await open({ commands: { play: () => undefined } })
		expect(failure(() => app.call("probe_narrow", encode("x"))).code).toBe("malformed")
		const answers = [
			"",
			"{",
			"[]",
			"null",
			"3",
			'{"commands":{}}',
			'{"commands":["play"]}',
			'{"commands":[{"data":1}]}',
			'{"state":{},"commands":null}'
		]
		for (const answer of answers) {
			expect(failure(() => app.send("probe_reply", answer)).code, answer).toBe("malformed")
		}
		expect(app.state).toBe(blank)
		expect(app.version).toBe(0)
	})
})

describe("sending", () => {
	test("the state goes in, comes back, and notifies once per change", async () => {
		const app = await open()
		let heard = 0
		app.subscribe(() => {
			heard += 1
		})
		app.send("on_event", { name: "line", data: "one" })
		expect(app.state).toEqual({ ...blank, events: 1, line: "line: one" })
		app.send("on_event", { name: "line", data: "two" })
		expect(app.state).toEqual({ ...blank, events: 2, line: "line: two" })
		expect(heard).toBe(2)
		const held = app.state
		app.send("on_take", "")
		expect(app.state).toBe(held)
		expect(heard).toBe(2)
	})

	test("an answer with no state key leaves the state alone", async () => {
		const app = await open()
		app.send("probe_reply", "{}")
		expect(app.state).toBe(blank)
		app.send("probe_reply", '{"state":null}')
		expect(app.state).toBe(null)
	})

	test("a command runs before send returns, after the state moved", async () => {
		const seen: unknown[] = []
		const app = await open({
			commands: {
				record: (data) => seen.push(["record", data]),
				play: (data) => seen.push(["play", data, app.state])
			}
		})
		app.send("press", "record")
		expect(seen).toEqual([["record", ""]])
		app.send(
			"probe_reply",
			'{"state":{"n":1},"commands":[{"name":"play","data":{"at":2}},{"name":"record"}]}'
		)
		expect(seen.slice(1)).toEqual([
			["play", { at: 2 }, { n: 1 }],
			["record", undefined]
		])
	})

	test("an unknown command rejects the whole answer", async () => {
		const play = vi.fn()
		const app = await open({ commands: { play } })
		for (const name of ["erase", "toString"]) {
			const answer = JSON.stringify({ state: { n: 1 }, commands: [{ name: "play" }, { name }] })
			const error = failure(() => app.send("probe_reply", answer))
			expect([error.code, error.command]).toEqual(["unknown_command", name])
		}
		expect(play).not.toHaveBeenCalled()
		expect(app.state).toBe(blank)
	})

	test("a handler that throws or rejects reports, and the next one still runs", async () => {
		const errors: BloodError[] = []
		const thrown = new Error("thrown")
		const rejected = new Error("rejected")
		const after = vi.fn()
		const app = await open({
			onError: (error) => errors.push(error as BloodError),
			commands: {
				throws: () => {
					throw thrown
				},
				rejects: () => Promise.reject(rejected),
				after
			}
		})
		app.send("probe_reply", '{"commands":[{"name":"throws"},{"name":"rejects"},{"name":"after"}]}')
		expect(after).toHaveBeenCalledTimes(1)
		await vi.waitFor(() => expect(errors).toHaveLength(2))
		expect(errors.map(({ code, command, cause }) => [code, command, cause])).toEqual([
			["command", "throws", thrown],
			["command", "rejects", rejected]
		])
	})

	test("a caller's own mistake is a plain TypeError everywhere, never a BloodError", async () => {
		const cycle: Record<string, unknown> = {}
		cycle.self = cycle
		const mistakes = [undefined, () => 1, 1n, cycle]
		const caught: unknown[] = []
		const attempt = (action: () => unknown): void => {
			try {
				action()
			} catch (error) {
				caught.push(error)
			}
		}
		const app = await open({ onError: (error) => caught.push(error) })
		for (const mistake of mistakes) {
			attempt(() => app.send("press", mistake))
			await loadBlood(studio, { initial: mistake, onError: unexpected }).catch((error: unknown) => caught.push(error))
		}
		// An undefined reading sends nothing, so it is no mistake.
		for (const mistake of mistakes.slice(1)) app.observe(new Dial(""), "on_take", () => mistake)
		const bad = { subscribe: () => () => undefined, attach: () => undefined as unknown as () => void }
		attempt(() => app.observe(bad, "on_take", () => undefined))
		expect(caught).toHaveLength(12)
		for (const error of caught) {
			expect(error).toBeInstanceOf(TypeError)
			expect(error).not.toBeInstanceOf(BloodError)
		}
	})

	test("the same state in another key order is a change", async () => {
		const app = await open()
		app.send("probe_reply", JSON.stringify({ state: blank }))
		expect(app.version).toBe(0)
		app.send("probe_reply", '{"state":{"clip":"","take":"","line":"","events":0}}')
		expect(app.version).toBe(1)
		expect(app.state).toEqual(blank)
	})

	test("a value with no JSON form is refused before the call", async () => {
		const heap = watchHeap()
		const app = await open()
		const entered = heap.entries
		expect(() => app.send("press", undefined)).toThrow(TypeError)
		expect(heap.entries).toBe(entered)
	})
})

describe("observing", () => {
	test("the start and each notification send one reading, and teardown ends it", async () => {
		const app = await open()
		const dial = new Dial("idle")
		const takes: string[] = []
		app.subscribe(() => takes.push(app.state.take))
		const stop = app.observe(dial, "on_take", (target) => target.value)
		expect(takes).toEqual(["idle"])
		expect([dial.attached, dial.detached]).toEqual([1, 0])
		dial.set("recording")
		dial.set("done")
		expect(takes).toEqual(["idle", "recording", "done"])
		stop()
		stop()
		expect([dial.attached, dial.detached]).toEqual([1, 1])
		dial.set("late")
		// The dial notifies from its own teardown, and that is not sent either.
		expect(takes).toEqual(["idle", "recording", "done"])
	})

	test("a reading of undefined sends nothing", async () => {
		const heap = watchHeap()
		const app = await open()
		const entered = heap.entries
		const dial = new Dial("skip")
		app.observe(dial, "on_take", ({ value }) => (value === "skip" ? undefined : value))
		expect(heap.entries).toBe(entered)
		dial.set("go")
		expect(app.state.take).toBe("go")
	})

	test("a missing export or a bad attach throws and leaves nothing subscribed", async () => {
		const app = await open()
		let subscribed = 0
		const target = {
			subscribe: () => {
				subscribed += 1
				return () => {
					subscribed -= 1
				}
			},
			attach: () => undefined as unknown as () => void
		}
		expect(failure(() => app.observe(target, "nowhere", () => 1)).code).toBe("missing_export")
		expect(() => app.observe(target, "on_take", () => "x")).toThrow(TypeError)
		expect(subscribed).toBe(0)
	})

	test("observations of one target share its attachment, across apps too", async () => {
		const one = await open()
		const two = await open()
		const dial = new Dial("a")
		const read = ({ value }: Dial): string => value
		const stops = [one.observe(dial, "on_take", read), one.observe(dial, "on_clip", read)]
		stops.push(two.observe(dial, "on_take", read))
		expect(dial.attached).toBe(1)
		stops[0]()
		stops[0]()
		stops[1]()
		expect(dial.detached).toBe(0)
		dial.set("b")
		expect([one.state.take, one.state.clip, two.state.take]).toEqual(["a", "a", "b"])
		stops[2]()
		expect(dial.detached).toBe(1)
		// A target whose last observation ended is attached afresh.
		const again = one.observe(dial, "on_take", read)
		expect([dial.attached, dial.detached]).toEqual([2, 1])
		again()
		expect([dial.attached, dial.detached]).toEqual([2, 2])
	})

	test("a stream stays open until its last observation ends", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise(() => undefined))
		const app = await open()
		const stream = createEventStream("http://localhost/events", { pauseWhenHidden: false })
		const first = app.observe(stream, "on_take", ({ connection }) => connection)
		const second = app.observe(stream, "on_clip", ({ connection }) => connection)
		first()
		expect(stream.connection).not.toBe("closed")
		second()
		expect(stream.connection).toBe("closed")
	})

	test("a page that attaches the stream itself loses it, unless it hands over only subscribe", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise(() => undefined))
		const app = await open()
		const create = () => createEventStream("http://localhost/events", { pauseWhenHidden: false })
		const both = create()
		both.attach()
		app.observe(both, "on_take", ({ connection }) => connection)()
		expect(both.connection).toBe("closed")
		const owned = create()
		const end = owned.attach()
		const stop = app.observe({ subscribe: owned.subscribe }, "on_take", () => owned.connection)
		stop()
		expect(owned.connection).not.toBe("closed")
		app.observe({ subscribe: owned.subscribe }, "on_take", () => owned.connection)
		end()
		expect(app.state.take).toBe("closed")
	})

	test("an attach that fails leaves nothing behind, and the next one tries again", async () => {
		const app = await open()
		const thrown = new Error("attach")
		const answers: (() => () => void)[] = [
			() => {
				throw thrown
			},
			() => undefined as unknown as () => void
		]
		const detach = vi.fn()
		const dial = new Dial("a")
		const attach = vi.spyOn(dial, "attach").mockImplementation(() => (answers.shift() ?? (() => detach))())
		const read = ({ value }: Dial): string => value
		expect(() => app.observe(dial, "on_take", read)).toThrow(thrown)
		expect(() => app.observe(dial, "on_take", read)).toThrow(TypeError)
		dial.set("b")
		expect(app.state.take).toBe("a")
		const stop = app.observe(dial, "on_take", read)
		expect(attach).toHaveBeenCalledTimes(3)
		stop()
		expect(detach).toHaveBeenCalledTimes(1)
	})

	test("a target observed from inside its own attach shares it, even after that attach fails", async () => {
		const app = await open()
		const dial = new Dial("a")
		const read = ({ value }: Dial): string => value
		const detach = vi.fn()
		const stops: (() => void)[] = []
		let fail = true
		const attach = vi.spyOn(dial, "attach").mockImplementation(() => {
			if (!fail) return detach
			fail = false
			stops.push(app.observe(dial, "on_clip", read))
			throw new Error("attach")
		})
		expect(() => app.observe(dial, "on_take", read)).toThrow("attach")
		// The inner observation stayed. The next one attaches for both.
		expect(attach).toHaveBeenCalledTimes(1)
		stops.push(app.observe(dial, "on_take", read))
		expect(attach).toHaveBeenCalledTimes(2)
		stops[1]()
		expect(detach).not.toHaveBeenCalled()
		stops[0]()
		expect(detach).toHaveBeenCalledTimes(1)
	})

	test("a target observed or stopped from inside its attach or teardown is attached once each", async () => {
		const app = await open()
		const read = ({ value }: Dial): string => value
		const dial = new Dial("a")
		const attach = dial.attach.bind(dial)
		vi.spyOn(dial, "attach").mockImplementation(() => {
			app.observe(dial, "on_clip", read)()
			return attach()
		})
		const stop = app.observe(dial, "on_take", read)
		expect([dial.attached, dial.detached]).toEqual([1, 0])
		// The dial notifies from its teardown, and this listener observes it again.
		let again: (() => void) | undefined
		dial.subscribe(() => {
			again ??= app.observe(dial, "on_take", read)
		})
		stop()
		expect([dial.attached, dial.detached]).toEqual([2, 1])
		again?.()
		expect([dial.attached, dial.detached]).toEqual([2, 2])
	})

	test("notifications during a call wait for it, in order, and the last one lands", async () => {
		const heap = watchHeap()
		const dial = new Dial("a")
		const depth = { now: 0, most: 0 }
		let pending = ["b", "c"]
		const app = await loadBlood<unknown>(callback, {
			initial: null,
			onError: unexpected,
			imports: {
				env: {
					page_call: () => {
						depth.now += 1
						depth.most = Math.max(depth.most, depth.now)
						const values = pending
						pending = []
						for (const value of values) dial.set(value)
						depth.now -= 1
					}
				}
			}
		})
		const stop = app.observe(dial, "probe_call", ({ value }) => value)
		expect(heap.sent.map((text) => (JSON.parse(text) as { value: string }).value)).toEqual(["a", "b", "c"])
		expect(depth.most).toBe(1)
		stop()
	})

	test("a notification during a send or a plain call goes out right after it", async () => {
		const heap = watchHeap()
		const dial = new Dial("start")
		let next = ""
		const app = await loadBlood<unknown>(callback, {
			initial: null,
			onError: unexpected,
			imports: {
				env: {
					page_call: () => {
						const value = next
						next = ""
						if (value !== "") dial.set(value)
					}
				}
			}
		})
		app.observe(dial, "probe_call", ({ value }) => value)
		const values = (): unknown[] => heap.sent.map((text) => (JSON.parse(text) as { value: unknown }).value)
		next = "in send"
		app.send("probe_call", 1)
		expect(values()).toEqual(["start", 1, "in send"])
		next = "in call"
		app.call("probe_call", encode('{"value":2}'))
		expect(values()).toEqual(["start", 1, "in send", 2, "in call"])
	})

	test("a page import that calls back into the module gets a busy error", async () => {
		const seen: BloodErrorCode[] = []
		const app: BloodApp<null> = await loadBlood(callback, {
			initial: null,
			onError: unexpected,
			imports: {
				env: {
					page_call: () => {
						seen.push(failure(() => app.call("probe_call", encode("inner"))).code)
						seen.push(failure(() => app.send("probe_call", 1)).code)
					}
				}
			}
		})
		expect(decode(app.call("probe_call", encode("outer")))).toBe("outer")
		expect(seen).toEqual(["busy", "busy"])
	})

	test("a notification from a state listener is applied after the state it follows", async () => {
		const app = await open()
		const dial = new Dial("one")
		const seen: string[] = []
		let inside = ""
		app.subscribe(() => {
			seen.push(app.state.take)
			if (app.state.take !== "one") return
			dial.set("two")
			dial.set("three")
			inside = app.state.take
		})
		app.observe(dial, "on_take", ({ value }) => value)
		expect(seen).toEqual(["one", "two", "three"])
		// Neither reading was applied inside the first listener.
		expect(inside).toBe("one")
	})

	test("a reading made while send notifies waits until every listener has heard", async () => {
		const app = await open()
		const dial = new Dial("start")
		app.observe(dial, "on_take", ({ value }) => value)
		const heard: string[] = []
		let inside = ""
		app.subscribe(() => {
			if (app.state.take !== "start") return
			dial.set("two")
			inside = app.state.take
		})
		app.subscribe(() => heard.push(app.state.take))
		app.send("on_event", { name: "a", data: "b" })
		expect(inside).toBe("start")
		expect(heard).toEqual(["start", "two"])
	})

	test("a nested call that fails or succeeds does not let a waiting reading out early", async () => {
		const app = await open()
		const dial = new Dial("start")
		app.observe(dial, "on_take", ({ value }) => value)
		const heard: string[] = []
		const inside: string[] = []
		app.subscribe(() => {
			if (app.state.take !== "start") return
			dial.set("two")
			failure(() => app.send("probe_reply", "not json"))
			inside.push(app.state.take)
			app.call("probe_echo", encode("x"))
			inside.push(app.state.take)
		})
		app.subscribe(() => heard.push(app.state.take))
		app.send("on_event", { name: "a", data: "b" })
		expect(inside).toEqual(["start", "start"])
		expect(heard).toEqual(["start", "two"])
	})

	test("a reading that waited for a send that failed is not left behind", async () => {
		const errors: BloodError[] = []
		const dial = new Dial("start")
		let armed = false
		const app = await loadBlood<unknown>(callback, {
			initial: null,
			onError: (error) => errors.push(error as BloodError),
			imports: {
				env: {
					page_call: () => {
						if (!armed) return
						dial.set("during")
						throw new Error("page")
					}
				}
			}
		})
		app.observe(dial, "probe_call", ({ value }) => value)
		armed = true
		expect(failure(() => app.send("probe_call", 1)).code).toBe("trap")
		// The waiting reading was tried, and the broken module refused it.
		expect(errors.map(({ code }) => code)).toEqual(["trapped"])
	})

	test("nothing is read once a target's earlier listener has torn the observation down", async () => {
		const errors: unknown[] = []
		const reads: string[] = []
		const app = await open({ onError: (error) => errors.push(error) })
		const listeners: (() => void)[] = []
		const target = {
			// A recording session walks a copy of its listeners in the same way.
			notify: () => [...listeners].forEach((listener) => listener()),
			subscribe: (listener: () => void) => {
				listeners.push(listener)
				return () => void listeners.splice(listeners.indexOf(listener), 1)
			}
		}
		let stop = (): void => undefined
		target.subscribe(() => stop())
		stop = app.observe(target, "on_take", () => {
			reads.push("read")
			if (reads.length > 1) throw new Error("The page is gone.")
			return "one"
		})
		target.notify()
		expect(reads).toEqual(["read"])
		expect(errors).toEqual([])
	})

	test("observations run their commands in call order, and a later send overtakes them", async () => {
		const seen: unknown[] = []
		const app = await open({ commands: { note: (data) => seen.push(data) } })
		const note = (data: string): string => JSON.stringify({ commands: [{ name: "note", data }] })
		const first = new Dial(note("a0"))
		const second = new Dial(note("b0"))
		app.observe(first, "probe_reply", ({ value }) => value)
		app.observe(second, "probe_reply", ({ value }) => value)
		second.set(note("b1"))
		first.set(note("a1"))
		app.send("probe_reply", note("sent"))
		expect(seen).toEqual(["sent"])
		await Promise.resolve()
		expect(seen).toEqual(["sent", "a0", "b0", "b1", "a1"])
	})

	test("an observation's commands go ahead of a microtask a state listener queues", async () => {
		const seen: string[] = []
		const app = await open({ commands: { note: () => seen.push("command") } })
		app.subscribe(() => queueMicrotask(() => seen.push("listener")))
		app.observe(new Dial('{"state":1,"commands":[{"name":"note"}]}'), "probe_reply", ({ value }) => value)
		expect(seen).toEqual([])
		await vi.waitFor(() => expect(seen).toHaveLength(2))
		expect(seen).toEqual(["command", "listener"])
	})

	test("a send from a handler runs its commands before the rest of the outer answer's", async () => {
		const seen: unknown[] = []
		const app = await open({
			commands: {
				note: (data) => seen.push(data),
				again: () => app.send("probe_reply", '{"commands":[{"name":"note","data":"inner"}]}')
			}
		})
		app.send("probe_reply", '{"commands":[{"name":"again"},{"name":"note","data":"outer"}]}')
		expect(seen).toEqual(["inner", "outer"])
	})

	test("a send from a listener runs its commands before those of the send around it", async () => {
		const seen: unknown[] = []
		const app = await open({ commands: { note: (data) => seen.push(data) } })
		const answer = (n: number): string => JSON.stringify({ state: { n }, commands: [{ name: "note", data: n }] })
		app.subscribe(() => {
			if ((app.state as unknown as { n: number }).n === 1) app.send("probe_reply", answer(2))
		})
		app.send("probe_reply", answer(1))
		expect(seen).toEqual([2, 1])
	})

	test("commands wait for the notification to end, and a teardown drops them", async () => {
		const play = vi.fn()
		const app = await open({ commands: { load: play } })
		const cue = (data: string): string => JSON.stringify({ commands: [{ name: "load", data }] })
		const dial = new Dial(cue("a"))
		const stop = app.observe(dial, "probe_reply", ({ value }) => value)
		expect(play).not.toHaveBeenCalled()
		await Promise.resolve()
		expect(play.mock.calls).toEqual([["a"]])
		dial.set(cue("b"))
		stop()
		await Promise.resolve()
		expect(play.mock.calls).toEqual([["a"]])
	})

	test("a teardown between two commands of one answer drops the second", async () => {
		const seen: string[] = []
		let stop = (): void => undefined
		const app = await open({
			commands: {
				first: () => {
					seen.push("first")
					stop()
				},
				second: () => seen.push("second")
			}
		})
		const both = '{"commands":[{"name":"first"},{"name":"second"}]}'
		stop = app.observe(new Dial(both), "probe_reply", ({ value }) => value)
		await Promise.resolve()
		expect(seen).toEqual(["first"])
	})

	test("a reading that waits is dropped at the teardown", async () => {
		const heap = watchHeap()
		const app = await open()
		const dial = new Dial("one")
		const stop = app.observe(dial, "on_take", ({ value }) => value)
		app.subscribe(() => {
			if (app.state.take !== "two") return
			dial.set("three")
			stop()
		})
		const before = heap.sent.length
		dial.set("two")
		expect(app.state.take).toBe("two")
		expect(heap.sent).toHaveLength(before + 1)
	})

	test("a recording session takes a command an observation decided", async () => {
		const errors: unknown[] = []
		let running = false
		const session = createRecordingSession({
			capture: {
				start: async () => {
					running = true
				},
				running: () => running,
				stop: async () => {
					running = false
				},
				reset: () => {
					running = false
				},
				take: () => ({ blob: new Blob(["x"]), mimeType: "audio/wav", sampleRate: 1 }),
				captureError: () => null
			},
			upload: { send: async () => undefined }
		})
		const phases: string[] = []
		session.subscribe((phase) => phases.push(phase))
		const app = await open({
			onError: (error) => errors.push(error),
			commands: { stop: () => session.stop() }
		})
		app.observe(session, "probe_reply", ({ phase }) =>
			JSON.stringify({ commands: phase === "recording" ? [{ name: "stop" }] : [] })
		)
		await session.start()
		await vi.waitFor(() => expect(phases.at(-1)).toBe("done"))
		expect(phases[0]).toBe("recording")
		expect(errors).toEqual([])
	})

	test("a failure from a notification reaches onError, and the next one still sends", async () => {
		const errors: unknown[] = []
		const app = await open({ onError: (error) => errors.push(error) })
		const dial = new Dial("{}")
		app.observe(dial, "probe_reply", ({ value }) => {
			if (value === "throw") throw new RangeError("read")
			return value
		})
		dial.set("throw")
		dial.set("not json")
		dial.set('{"state":7}')
		expect(errors[0]).toBeInstanceOf(RangeError)
		expect((errors[1] as BloodError).code).toBe("malformed")
		expect(errors).toHaveLength(2)
		expect(app.state).toBe(7)
	})

	test("an onError that throws is logged, even when the target drops the error", async () => {
		const logged = vi.spyOn(console, "error").mockImplementation(() => undefined)
		const app = await open({
			onError: () => {
				throw new Error("handler")
			}
		})
		app.observe(new Dial("not json"), "probe_reply", ({ value }) => value)
		expect(logged).toHaveBeenCalledTimes(1)
	})

	test("each observation reports a trap once", async () => {
		const errors: BloodError[] = []
		const app = await open({ onError: (error) => errors.push(error as BloodError) })
		const calm = new Dial("calm")
		const doomed = new Dial("wait")
		app.observe(calm, "on_take", ({ value }) => value)
		app.observe(doomed, "probe_trap", ({ value }) => (value === "wait" ? undefined : value))
		doomed.set("now")
		doomed.set("again")
		calm.set("later")
		calm.set("last")
		expect(errors.map(({ code, exportName }) => [code, exportName])).toEqual([
			["trap", "probe_trap"],
			["trapped", "on_take"]
		])
		expect(app.state.take).toBe("calm")
	})
})
