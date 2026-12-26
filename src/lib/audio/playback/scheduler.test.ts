import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { ClipScheduler } from "./scheduler.js"

/** What each source was asked to play: when, from where, and for how long. */
type Start = [startAt: number, bufferOffset: number, playLength: number]

/** A scheduler on a video clock and an audio clock that the test moves. */
async function build() {
	const starts: Start[] = []
	const stopped = vi.fn()
	const context = {
		currentTime: 10,
		decodeAudioData: async () => ({ duration: 2 }),
		createGain: () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }),
		createBufferSource: () => ({
			connect: vi.fn(),
			disconnect: vi.fn(),
			start: (...start: Start) => void starts.push(start),
			stop: stopped
		})
	}
	const element = Object.assign(new EventTarget(), { currentTime: 0, playbackRate: 1 })
	const scheduler = new ClipScheduler({
		context: context as unknown as AudioContext,
		element: element as unknown as HTMLMediaElement,
		destination: {} as AudioNode
	})
	scheduler.setClips([{ key: "one", url: "/one.wav", offset: 1, inPoint: 0, length: 2, gain: 1 }])
	await scheduler.prepare()
	scheduler.attach()
	/** Move both clocks, then fire the event the element would. */
	const at = async (video: number, audio: number, type = "timeupdate"): Promise<void> => {
		element.currentTime = video
		context.currentTime = audio
		element.dispatchEvent(new Event(type))
		await new Promise((resolve) => setTimeout(resolve))
	}
	await at(0, 10, "play")
	return { starts, stopped, at }
}

beforeEach(() => {
	vi.stubGlobal("fetch", async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }))
})
afterEach(() => vi.unstubAllGlobals())

it("keeps its schedule while the clocks stay close", async () => {
	const { starts, stopped, at } = await build()
	expect(starts).toEqual([[11, 0, 2]])
	await at(1.3, 11.5)
	expect(starts).toHaveLength(1)
	expect(stopped).not.toHaveBeenCalled()
})

it("follows the video once it slips past the tolerance", async () => {
	const { starts, stopped, at } = await build()
	await at(1.5, 12)
	expect(stopped).toHaveBeenCalledOnce()
	expect(starts).toEqual([[11, 0, 2], [12, 0.5, 1.5]])
})
