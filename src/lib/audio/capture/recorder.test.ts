import { afterEach, expect, test, vi } from "vitest"
import { resampleChunks } from "./resample.js"
import { AudioRecorder } from "./recorder.js"
import type { CaptureChunk } from "./types.js"
import { encodeWav } from "./wav.js"

/** Counts how often a fake context closed. */
interface CloseCount {
	calls: number
}

/** What one grant answers with, a stream or a failure. */
type GrantOutcome = { stream: MediaStream } | { failure: unknown }

const scope = globalThis as unknown as Record<string, unknown>
const originalAudioContext = scope.AudioContext
const originalWorkletNode = scope.AudioWorkletNode

afterEach(() => {
	scope.AudioContext = originalAudioContext
	scope.AudioWorkletNode = originalWorkletNode
	vi.unstubAllGlobals()
	vi.useRealTimers()
})

/** A track that stays live, so a take keeps running while a check drives it. */
function fakeTrack(sampleRate: number): MediaStreamTrack {
	const track = {
		readyState: "live",
		addEventListener: () => undefined,
		stop: () => undefined,
		getSettings: () => ({ sampleRate })
	}
	return track as unknown as MediaStreamTrack
}

/** A stream of one live track at the given rate. */
function fakeStream(sampleRate: number): MediaStream {
	const track = fakeTrack(sampleRate)
	const stream = {
		getAudioTracks: () => [track],
		getTracks: () => [track]
	}
	return stream as unknown as MediaStream
}

/** A context that records its closes and renders no audio. */
function fakeContext(sampleRate: number, count: CloseCount): AudioContext {
	const source = { connect: () => undefined, disconnect: () => undefined }
	const mute = {
		gain: { value: 1 },
		connect: () => undefined,
		disconnect: () => undefined
	}
	const context = {
		sampleRate,
		destination: {},
		audioWorklet: { addModule: async () => undefined },
		createMediaStreamSource: () => source,
		createGain: () => mute,
		resume: async () => undefined,
		close: async () => {
			count.calls += 1
		}
	}
	return context as unknown as AudioContext
}

/** A worklet node that answers stop with one final empty block. */
class FakeWorkletNode {
	port: {
		onmessage: ((event: { data: unknown }) => void) | null
		postMessage: (message: unknown) => void
	}

	connect = () => undefined
	disconnect = () => undefined

	constructor() {
		const port: FakeWorkletNode["port"] = {
			onmessage: null,
			postMessage: (message: unknown) => {
				if (message !== "stop") return
				port.onmessage?.({
					data: { samples: new Float32Array(0), offset: 0, contextTime: 0, final: true }
				})
			}
		}
		this.port = port
	}
}

/** Answers every grant with the outcome and installs the fake worklet node. */
function installGrant(outcome: GrantOutcome): void {
	vi.stubGlobal("navigator", {
		mediaDevices: {
			getUserMedia: async () => {
				if ("failure" in outcome) throw outcome.failure
				return outcome.stream
			}
		}
	})
	vi.stubGlobal("URL", {
		createObjectURL: () => "blob:fake",
		revokeObjectURL: () => undefined
	})
	scope.AudioWorkletNode = FakeWorkletNode as unknown as typeof AudioWorkletNode
}

/** Installs a context class that counts its closes, for the self-made path. */
function installContextClass(sampleRate: number, count: CloseCount): void {
	const source = { connect: () => undefined, disconnect: () => undefined }
	const mute = {
		gain: { value: 1 },
		connect: () => undefined,
		disconnect: () => undefined
	}
	class MadeContext {
		readonly sampleRate = sampleRate
		destination = {}
		audioWorklet = { addModule: async () => undefined }
		createMediaStreamSource = () => source
		createGain = () => mute
		resume = async () => undefined
		close = async () => {
			count.calls += 1
		}
	}
	scope.AudioContext = MadeContext as unknown as typeof AudioContext
}

test("a supplied context records and stays open through stop", async () => {
	const count: CloseCount = { calls: 0 }
	installGrant({ stream: fakeStream(48000) })
	const context = fakeContext(44100, count)
	const recorder = new AudioRecorder({ mode: "pcm", context, autoStopSeconds: 0 })
	await recorder.start()
	expect(recorder.state).toBe("recording")
	expect(recorder.renderRate).toBe(44100)
	await recorder.stop()
	expect(recorder.state).toBe("stopped")
	expect(recorder.result).not.toBeNull()
	expect(count.calls).toBe(0)
})

test("the context runs before the worklet module loads", async () => {
	const steps: string[] = []
	installGrant({ stream: fakeStream(48000) })
	const context = fakeContext(48000, { calls: 0 })
	context.resume = async () => {
		steps.push("resume")
		await Promise.resolve()
		steps.push("running")
	}
	context.audioWorklet.addModule = async () => {
		steps.push("load")
	}
	const recorder = new AudioRecorder({ mode: "pcm", context, autoStopSeconds: 0 })
	await recorder.start()
	expect(recorder.state).toBe("recording")
	expect(steps.slice(0, 3)).toEqual(["resume", "running", "load"])
	await recorder.stop()
})

test("a supplied context stays open through reset", async () => {
	const count: CloseCount = { calls: 0 }
	installGrant({ stream: fakeStream(48000) })
	const context = fakeContext(48000, count)
	const recorder = new AudioRecorder({ mode: "pcm", context, autoStopSeconds: 0 })
	await recorder.start()
	expect(recorder.state).toBe("recording")
	recorder.reset()
	expect(recorder.state).toBe("idle")
	expect(count.calls).toBe(0)
})

test("a take reset while its module loads wires no nodes", async () => {
	installGrant({ stream: fakeStream(48000) })
	const context = fakeContext(48000, { calls: 0 })
	const loading = Promise.withResolvers<void>()
	const asked = Promise.withResolvers<void>()
	context.audioWorklet.addModule = () => {
		asked.resolve()
		return loading.promise
	}
	const sources = vi.spyOn(context, "createMediaStreamSource")
	const recorder = new AudioRecorder({ mode: "pcm", context, autoStopSeconds: 0 })
	const starting = recorder.start()
	await asked.promise
	recorder.reset()
	loading.resolve()
	await starting
	expect(recorder.state).toBe("idle")
	expect(sources).not.toHaveBeenCalled()
})

test("a supplied context stays open when the grant fails", async () => {
	const count: CloseCount = { calls: 0 }
	installGrant({ failure: new Error("The device is gone.") })
	const context = fakeContext(48000, count)
	const recorder = new AudioRecorder({ mode: "pcm", context, autoStopSeconds: 0 })
	await recorder.start()
	expect(recorder.state).toBe("failed")
	expect(count.calls).toBe(0)
})

test("a self-made context closes exactly once on stop", async () => {
	const count: CloseCount = { calls: 0 }
	installGrant({ stream: fakeStream(48000) })
	installContextClass(48000, count)
	const recorder = new AudioRecorder({ mode: "pcm", autoStopSeconds: 0 })
	await recorder.start()
	expect(recorder.state).toBe("recording")
	await recorder.stop()
	expect(recorder.state).toBe("stopped")
	expect(count.calls).toBe(1)
})

test("a self-made context closes exactly once on reset", async () => {
	const count: CloseCount = { calls: 0 }
	installGrant({ stream: fakeStream(48000) })
	installContextClass(48000, count)
	const recorder = new AudioRecorder({ mode: "pcm", autoStopSeconds: 0 })
	await recorder.start()
	expect(recorder.state).toBe("recording")
	recorder.reset()
	expect(recorder.state).toBe("idle")
	expect(count.calls).toBe(1)
})

test("renderRate names the rate blocks arrive at and offers no setter", async () => {
	installGrant({ stream: fakeStream(48000) })
	const context = fakeContext(44100, { calls: 0 })
	const recorder = new AudioRecorder({ mode: "pcm", context, autoStopSeconds: 0 })
	await recorder.start()
	expect(recorder.renderRate).toBe(44100)
	const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(recorder), "renderRate")
	expect(descriptor?.get).toBeTypeOf("function")
	expect(descriptor?.set).toBeUndefined()
	recorder.reset()
})

/** The frames one synthetic block carries. */
const BLOCK_FRAMES = 128

/** How many blocks one synthetic take carries. */
const BLOCK_TOTAL = 24

/** A worklet node that answers stop after posting a scripted take. */
class ScriptedWorkletNode {
	port: {
		onmessage: ((event: { data: unknown }) => void) | null
		postMessage: (message: unknown) => void
	}

	connect = () => undefined
	disconnect = () => undefined

	constructor(
		readonly frames: number,
		readonly total: number
	) {
		const port: ScriptedWorkletNode["port"] = {
			onmessage: null,
			postMessage: (message: unknown) => {
				if (message !== "stop") return
				let offset = 0
				for (let block = 0; block < this.total; block += 1) {
					const samples = new Float32Array(this.frames).fill(0.25)
					port.onmessage?.({
						data: { samples, offset, contextTime: offset / 48000, final: false }
					})
					offset += this.frames
				}
				port.onmessage?.({
					data: { samples: new Float32Array(0), offset, contextTime: offset / 48000, final: true }
				})
			}
		}
		this.port = port
	}
}

/** Installs the scripted worklet node beside the grant stub. */
function installScriptedWorklet(frames: number, total: number): void {
	class Scripted extends ScriptedWorkletNode {
		constructor() {
			super(frames, total)
		}
	}
	scope.AudioWorkletNode = Scripted as unknown as typeof AudioWorkletNode
}

test("a streaming take retains no blocks and reports every block once in order", async () => {
	installGrant({ stream: fakeStream(48000) })
	installScriptedWorklet(BLOCK_FRAMES, BLOCK_TOTAL)
	const context = fakeContext(48000, { calls: 0 })
	const seen: CaptureChunk[] = []
	const recorder = new AudioRecorder({
		mode: "pcm",
		context,
		autoStopSeconds: 0,
		retain: false,
		onChunk: (chunk) => {
			seen.push(chunk)
		}
	})
	await recorder.start()
	expect(recorder.state).toBe("recording")
	await recorder.stop()
	expect(recorder.state).toBe("stopped")
	expect(seen).toHaveLength(BLOCK_TOTAL)
	expect(recorder.chunks).toHaveLength(0)
	expect(recorder.chunkCount).toBe(BLOCK_TOTAL)
	expect(recorder.result).toBeNull()
	for (let index = 0; index < seen.length; index += 1) {
		expect(seen[index].offset).toBe(index * BLOCK_FRAMES)
		if (index > 0) {
			expect(seen[index].offset).toBe(seen[index - 1].offset + seen[index - 1].samples.length)
			expect(seen[index].contextTime).toBeGreaterThanOrEqual(seen[index - 1].contextTime)
		}
	}
	recorder.reset()
})

test("a retained take stays byte identical to the take without a listener", async () => {
	const heard: CaptureChunk[] = []
	installGrant({ stream: fakeStream(48000) })
	installScriptedWorklet(BLOCK_FRAMES, BLOCK_TOTAL)
	const firstContext = fakeContext(48000, { calls: 0 })
	const first = new AudioRecorder({
		mode: "pcm",
		context: firstContext,
		autoStopSeconds: 0,
		onChunk: (chunk) => {
			heard.push(chunk)
		}
	})
	await first.start()
	await first.stop()
	const firstBytes = new Uint8Array(await first.result!.blob.arrayBuffer())
	const firstSamples = first.chunks.map((chunk) => chunk.samples.length)

	installGrant({ stream: fakeStream(48000) })
	installScriptedWorklet(BLOCK_FRAMES, BLOCK_TOTAL)
	const secondContext = fakeContext(48000, { calls: 0 })
	const second = new AudioRecorder({ mode: "pcm", context: secondContext, autoStopSeconds: 0 })
	await second.start()
	await second.stop()
	const secondBytes = new Uint8Array(await second.result!.blob.arrayBuffer())

	expect(first.result).not.toBeNull()
	expect(heard).toHaveLength(BLOCK_TOTAL)
	expect(firstSamples).toEqual(second.chunks.map((chunk) => chunk.samples.length))
	expect(firstBytes).toEqual(secondBytes)
	const rebuilt = await encodeWav(
		resampleChunks(heard, first.renderRate, first.result!.sampleRate),
		first.result!.sampleRate
	).arrayBuffer()
	expect(new Uint8Array(rebuilt)).toEqual(firstBytes)
	first.reset()
	second.reset()
})

test("keeping a block under retain false fails the memory pin by design", async () => {
	installGrant({ stream: fakeStream(48000) })
	installScriptedWorklet(BLOCK_FRAMES, BLOCK_TOTAL)
	const context = fakeContext(48000, { calls: 0 })
	const held: CaptureChunk[] = []
	const recorder = new AudioRecorder({
		mode: "pcm",
		context,
		autoStopSeconds: 0,
		retain: false,
		onChunk: (chunk) => {
			held.push(chunk)
		}
	})
	await recorder.start()
	await recorder.stop()
	// The recorder dropped every block, so only the listener's own copies
	// remain. A listener that holds no copy holds nothing at all.
	expect(recorder.chunks).toHaveLength(0)
	expect(held).toHaveLength(BLOCK_TOTAL)
	recorder.reset()
})

/** Holds native startup acknowledgement until a test drives its lifecycle. */
class PendingMediaRecorder {
	static constructed: (native: PendingMediaRecorder) => void
	static isTypeSupported = () => true
	state = "inactive"
	mimeType = "audio/webm"
	onstart: (() => void) | null = null
	onerror: (() => void) | null = null
	onstop: (() => void) | null = null
	ondataavailable: ((event: { data: Blob }) => void) | null = null
	constructor() { PendingMediaRecorder.constructed(this) }
	start(): void { this.state = "recording" }
	stop(): void {
		this.state = "inactive"
		queueMicrotask(() => this.onstop?.())
	}
}

for (const outcome of ["ready", "error", "reset", "track-ended", "track-lost-before-start", "stopped"] as const) {
	test(`pending compressed startup settles after ${outcome}`, async () => {
		if (outcome === "track-lost-before-start") vi.useFakeTimers()
		const stream = fakeStream(48000)
		installGrant({ stream })
		vi.stubGlobal("MediaRecorder", PendingMediaRecorder)
		const constructed = Promise.withResolvers<PendingMediaRecorder>()
		PendingMediaRecorder.constructed = constructed.resolve
		const recorder = new AudioRecorder({ mode: "compressed", autoStopSeconds: 0 })
		let settled = false
		const started = recorder.start().then(() => { settled = true })
		const native = await constructed.promise
		expect(recorder.state).toBe("requesting")
		expect(settled).toBe(false)
		if (outcome === "ready") native.onstart?.()
		if (outcome === "error") native.onerror?.()
		if (outcome === "reset") recorder.reset()
		if (outcome === "stopped") native.stop()
		if (outcome === "track-ended") {
			Object.assign(stream.getAudioTracks()[0], { readyState: "ended" })
			native.onstart?.()
		}
		if (outcome === "track-lost-before-start") {
			Object.assign(stream.getAudioTracks()[0], { readyState: "ended" })
			await vi.advanceTimersByTimeAsync(250)
		}
		await started
		expect(settled).toBe(true)
		expect(recorder.state).toBe(outcome === "ready" ? "recording" : outcome === "reset" ? "idle" : "failed")
		// A late acknowledgement cannot revive a cancelled or failed take.
		if (outcome !== "ready") {
			native.onstart?.()
			await Promise.resolve()
			expect(recorder.state).toBe(outcome === "reset" ? "idle" : "failed")
		}
		recorder.reset()
	})
}

test("a take notifies once per logical change", async () => {
	installGrant({ stream: fakeStream(48000) })
	const context = fakeContext(44100, { calls: 0 })
	const recorder = new AudioRecorder({ mode: "pcm", context, autoStopSeconds: 0 })
	const states: string[] = []
	recorder.subscribe(() => states.push(recorder.state))
	await recorder.start()
	// The request, the render rate, then the grant.
	expect(states).toEqual(["requesting", "requesting", "recording"])
	await recorder.stop()
	// The result and the finished state land as one change.
	expect(states).toEqual(["requesting", "requesting", "recording", "stopped"])
	expect(recorder.result).not.toBeNull()
	recorder.reset()
	expect(states).toEqual(["requesting", "requesting", "recording", "stopped", "idle"])
	expect(recorder.result).toBeNull()
})

test("a refused grant notifies the request and the refusal, once each", async () => {
	const refusal = Object.assign(new Error("no"), { name: "NotAllowedError" })
	installGrant({ failure: refusal })
	const recorder = new AudioRecorder({ mode: "pcm", autoStopSeconds: 0 })
	const seen: [string, unknown][] = []
	recorder.subscribe(() => seen.push([recorder.state, recorder.error]))
	await recorder.start()
	expect(seen).toEqual([
		["requesting", null],
		["denied", refusal]
	])
})

test("the countdown notifies once per second", async () => {
	vi.useFakeTimers()
	installGrant({ stream: fakeStream(48000) })
	const context = fakeContext(48000, { calls: 0 })
	const recorder = new AudioRecorder({ mode: "pcm", context, autoStopSeconds: 3 })
	await recorder.start()
	expect(recorder.countdown).toBe(3)
	const heard = vi.fn()
	recorder.subscribe(heard)
	vi.advanceTimersByTime(1000)
	expect(heard).toHaveBeenCalledTimes(1)
	expect(recorder.countdown).toBe(2)
	vi.advanceTimersByTime(1000)
	expect(heard).toHaveBeenCalledTimes(2)
	recorder.reset()
})
