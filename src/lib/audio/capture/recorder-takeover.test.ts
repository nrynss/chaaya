import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AudioRecorder } from "./recorder.js"
import type { CaptureOptions } from "./types.js"

/** One fake of everything a take touches. Each grant gets its own track, and
 * each wait stays open until a test ends it. */
function rig() {
	const tracks: { readyState: string; stopped: boolean; end: () => void }[] = []
	const loads: PromiseWithResolvers<void>[] = []
	const nodes: { port: { onmessage: ((event: { data: unknown }) => void) | null } }[] = []
	const natives: FakeMediaRecorder[] = []
	const seen = { sources: 0, resumes: 0, stops: 0 }
	const grant = { ask: null as null | (() => Promise<MediaStream>) }

	const openStream = (): MediaStream => {
		const ended: (() => void)[] = []
		const track = {
			readyState: "live",
			stopped: false,
			getSettings: () => ({ sampleRate: 48000 }),
			addEventListener: (_: string, listener: () => void) => ended.push(listener),
			stop: () => {
				track.stopped = true
			},
			end: () => {
				track.readyState = "ended"
				for (const listener of ended) listener()
			}
		}
		tracks.push(track)
		return { getAudioTracks: () => [track], getTracks: () => [track] } as unknown as MediaStream
	}

	class FakeWorkletNode {
		port = {
			onmessage: null as ((event: { data: unknown }) => void) | null,
			postMessage: () => {
				seen.stops += 1
			}
		}
		connect = () => undefined
		disconnect = () => undefined
		constructor() {
			nodes.push(this)
		}
	}

	class FakeMediaRecorder {
		static isTypeSupported = () => true
		state = "inactive"
		mimeType = "audio/webm"
		onstart: (() => void) | null = null
		onerror: (() => void) | null = null
		onstop: (() => void) | null = null
		ondataavailable: ((event: { data: Blob }) => void) | null = null
		constructor() {
			natives.push(this)
		}
		start(): void {
			this.state = "recording"
			queueMicrotask(() => this.onstart?.())
		}
		stop(): void {
			this.state = "inactive"
		}
		/** Hand over the last block and the stop, the way an engine ends. */
		end(text: string): void {
			this.ondataavailable?.({ data: new Blob([text]) })
			this.onstop?.()
		}
	}

	const node = () => ({ gain: { value: 1 }, connect: () => undefined, disconnect: () => undefined })
	const context = {
		sampleRate: 48000,
		destination: {},
		audioWorklet: {
			addModule: () => {
				const load = Promise.withResolvers<void>()
				loads.push(load)
				return load.promise
			}
		},
		createMediaStreamSource: () => {
			seen.sources += 1
			return node()
		},
		createGain: node,
		resume: async () => {
			seen.resumes += 1
		}
	}

	vi.stubGlobal("navigator", {
		mediaDevices: { getUserMedia: () => grant.ask?.() ?? Promise.resolve(openStream()) }
	})
	vi.stubGlobal("URL", { createObjectURL: () => "blob:fake", revokeObjectURL: () => undefined })
	vi.stubGlobal("AudioWorkletNode", FakeWorkletNode)
	vi.stubGlobal("MediaRecorder", FakeMediaRecorder)

	const pcm = (options: CaptureOptions = {}): AudioRecorder =>
		new AudioRecorder({
			mode: "pcm",
			context: context as unknown as AudioContext,
			autoStopSeconds: 0,
			...options
		})
	/** Start a PCM take and let its module load. */
	const run = async (take: AudioRecorder): Promise<void> => {
		const started = take.start()
		await tick()
		loads.at(-1)?.resolve()
		await started
		expect(take.state).toBe("recording")
	}
	const post = (index: number, samples: number, final = false): void =>
		nodes[index].port.onmessage?.({
			data: { samples: new Float32Array(samples).fill(0.5), offset: 0, contextTime: 0, final }
		})
	return { tracks, loads, nodes, natives, seen, grant, openStream, pcm, run, post }
}

/** Let every settled promise run its continuations. */
async function tick(): Promise<void> {
	for (let turn = 0; turn < 20; turn += 1) await Promise.resolve()
}

/** Read a promise without waiting on it. */
function watch(promise: Promise<void>): { settled: boolean } {
	const seen = { settled: false }
	void promise.then(() => {
		seen.settled = true
	})
	return seen
}

beforeEach(() => {
	vi.useFakeTimers()
})
afterEach(() => {
	vi.useRealTimers()
	vi.unstubAllGlobals()
})

describe("an old PCM take", () => {
	it("leaves a newer take alone when it was reset during its stop", async () => {
		const { tracks, run, pcm, post } = rig()
		const take = pcm()
		await run(take)
		post(0, 8)
		const stopped = watch(take.stop())
		take.reset()
		await run(take)
		await vi.advanceTimersByTimeAsync(2000)
		expect(stopped.settled).toBe(true)
		expect([take.state, take.result, tracks[1].stopped]).toEqual(["recording", null, false])
	})

	it("cannot end the newer take's own wait for its last block", async () => {
		const { run, pcm, post } = rig()
		const take = pcm()
		await run(take)
		void take.stop()
		await vi.advanceTimersByTimeAsync(500)
		take.reset()
		await run(take)
		const stopped = watch(take.stop())
		// The first stop's limit passes here, and the second still waits.
		await vi.advanceTimersByTimeAsync(600)
		expect(stopped.settled).toBe(false)
		post(1, 8, true)
		await tick()
		expect([stopped.settled, take.state, take.chunkCount]).toEqual([true, "stopped", 1])
	})

	it("counts no block a listener reset the take on", async () => {
		const { run, pcm, post } = rig()
		const take = pcm({ onChunk: () => take.reset() })
		await run(take)
		post(0, 8)
		expect([take.state, take.chunkCount, take.chunks.length]).toEqual(["idle", 0, 0])
	})

	it("wires nothing once its track is lost during startup", async () => {
		const { tracks, loads, seen, pcm } = rig()
		const take = pcm()
		const lost = take.start()
		await tick()
		tracks[0].end()
		loads[0].resolve()
		await lost
		await tick()
		expect([take.state, seen.sources]).toEqual(["failed", 0])
	})

	it("wires nothing under a newer take that still starts", async () => {
		const { loads, seen, pcm } = rig()
		const take = pcm()
		void take.start()
		await tick()
		take.reset()
		const next = take.start()
		await tick()
		loads[0].resolve()
		await tick()
		expect([take.state, seen.sources]).toEqual(["requesting", 0])
		loads[1].resolve()
		await next
		expect([take.state, seen.sources]).toEqual(["recording", 1])
	})
})

describe("a PCM startup", () => {
	it("runs the context again after the module load", async () => {
		const { loads, seen, pcm } = rig()
		const started = pcm().start()
		await tick()
		expect(seen.resumes).toBe(1)
		loads[0].resolve()
		await started
		expect(seen.resumes).toBe(2)
	})

	it("leaves no timer behind when the granted track had already ended", async () => {
		const { grant, openStream, pcm } = rig()
		grant.ask = async () => {
			const stream = openStream()
			Object.assign(stream.getAudioTracks()[0], { readyState: "ended" })
			return stream
		}
		const take = pcm()
		await take.start()
		expect([take.state, vi.getTimerCount()]).toEqual(["failed", 0])
	})

	it("settles on a reset while the grant is unanswered, and frees a late one", async () => {
		const { grant, openStream, tracks, pcm } = rig()
		const answer = Promise.withResolvers<MediaStream>()
		grant.ask = () => answer.promise
		const take = pcm()
		const started = watch(take.start())
		await tick()
		expect(started.settled).toBe(false)
		take.reset()
		await tick()
		expect(started.settled).toBe(true)
		answer.resolve(openStream())
		await tick()
		expect([take.state, tracks[0].stopped]).toEqual(["idle", true])
	})

	it("asks for no microphone once a listener reset the take", async () => {
		const { grant, openStream, pcm } = rig()
		const ask = vi.fn(async () => openStream())
		grant.ask = ask
		const take = pcm()
		take.subscribe(() => {
			if (take.state === "requesting") take.reset()
		})
		await take.start()
		expect([take.state, ask.mock.calls.length]).toEqual(["idle", 0])
	})
})

describe("a second stop", () => {
	it("shares the PCM promise and settles with the recording", async () => {
		const { seen, run, pcm, post } = rig()
		const take = pcm()
		await run(take)
		post(0, 8)
		const first = take.stop()
		expect(take.stop()).toBe(first)
		expect(seen.stops).toBe(1)
		post(0, 0, true)
		await first
		expect([take.state, take.result === null]).toEqual(["stopped", false])
		// The next take gets a stop of its own.
		await run(take)
		expect(take.stop()).not.toBe(first)
	})

	it("shares the compressed promise and settles with the recording", async () => {
		const { natives } = rig()
		const take = new AudioRecorder({ autoStopSeconds: 0 })
		await take.start()
		const first = take.stop()
		const second = take.stop()
		const seen = watch(second)
		expect(second).toBe(first)
		await tick()
		expect(seen.settled).toBe(false)
		natives[0].end("whole take")
		await second
		expect(take.result?.blob.size).toBe(10)
	})

	it("settles every caller on a reset, and a start meanwhile changes nothing", async () => {
		const { run, pcm } = rig()
		const take = pcm()
		await run(take)
		const stops = [watch(take.stop()), watch(take.stop())]
		await take.start()
		expect(take.state).toBe("recording")
		take.reset()
		await tick()
		expect(stops.map((stop) => stop.settled)).toEqual([true, true])
		await run(take)
	})

	it("settles when a listener resets the take as the stop begins", async () => {
		const { seen, loads, pcm } = rig()
		const take = pcm({ autoStopSeconds: 5 })
		const started = take.start()
		await tick()
		loads[0].resolve()
		await started
		take.subscribe(() => {
			if (take.state === "recording" && take.countdown === 0) take.reset()
		})
		await take.stop()
		await tick()
		expect([take.state, take.result, seen.stops]).toEqual(["idle", null, 0])
	})
})

describe("a compressed take", () => {
	it("keeps the last block of a reset take out of the next one", async () => {
		const { natives } = rig()
		const take = new AudioRecorder({ autoStopSeconds: 0 })
		await take.start()
		take.reset()
		natives[0].end("late")
		expect(take.chunkCount).toBe(0)
		await take.start()
		natives[0].end("late")
		expect(take.chunkCount).toBe(0)
		const stopped = take.stop()
		natives[1].end("own")
		await stopped
		expect(await take.result?.blob.text()).toBe("own")
	})

	it("waits for a recorder that already went inactive", async () => {
		const { natives } = rig()
		const take = new AudioRecorder({ autoStopSeconds: 0 })
		await take.start()
		// The device ended, and the last block and the stop event still wait.
		natives[0].state = "inactive"
		const stopped = watch(take.stop())
		await tick()
		expect(stopped.settled).toBe(false)
		natives[0].end("whole take")
		await tick()
		expect([stopped.settled, take.result?.blob.size]).toEqual([true, 10])
	})
})
