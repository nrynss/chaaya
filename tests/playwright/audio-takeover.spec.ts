import { expect, test, type Page } from "@playwright/test"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import type { Engine, Phase } from "../../src/routes/tests/audio-takeover/commands"
import type { TakeoverKit } from "../../src/routes/tests/audio-takeover/kit"
import type { TakePhase } from "../../src/routes/tests/audio-takeover/takes"

/* Each check here issues a second command while the first still waits on the
 * browser. A fake cannot settle what an engine does then, so every scenario
 * runs whole inside one real click. It reads the element or the recorded bytes
 * and waits on conditions, never on a fixed time. */

/** Run a scenario inside a real click and return what it read. The variant
 * reaches the page as the scenario's second argument. */
async function inClick<T>(
	page: Page,
	scenario: (kit: TakeoverKit, variant: string) => Promise<T>,
	variant = ""
): Promise<T> {
	await page.goto("/tests/audio-takeover")
	await expect(page.getByTestId("run")).toBeEnabled()
	const content = `window.__scenario = (kit) => (${scenario.toString()})(kit, ${JSON.stringify(variant)})`
	await page.addScriptTag({ content })
	await page.getByTestId("run").click()
	return page.evaluate(() => (window as unknown as { __outcome: Promise<T> }).__outcome)
}

/** How many reruns a phase may spend on clips that WebKit for Linux stalled. A
 * phase that is not here allows none. On a busy host the first phase needs up to
 * eight, and the second seldom needs one. A player that stopped the clock in one
 * play of ten would need about twenty and seven. */
const RERUNS_ALLOWED: Partial<Record<Phase, number>> = { ended: 10, "locked end": 2 }

const NO_ENCODER = "WebKitGTK headless defines no MediaRecorder."

test.describe("a take", () => {
	for (const again of ["reset", "a second stop"] as const) {
		test(`a new PCM take outlives the stop of an old one after ${again}`, async ({ page }) => {
			const out = await inClick(
				page,
				async ({ AudioRecorder, microphone, render, until }, again) => {
					const context = microphone()
					const take = new AudioRecorder({ mode: "pcm", context, autoStopSeconds: 0 })
					await take.start()
					await render(context, 0.3)
					let settled = false
					void take.stop().then(() => (settled = true))
					if (again === "reset") take.reset()
					else await take.stop()
					await take.start()
					// The old stop gives up after one second, so run well past it.
					const blocks = Math.ceil((1.5 * 48000) / 4096)
					await until("the take ran on", () => take.chunkCount >= blocks || take.state !== "recording")
					return { settled, state: take.state, result: take.result !== null }
				},
				again
			)
			expect(out).toEqual({ settled: true, state: "recording", result: false })
		})
	}

	test("a second stop of a PCM take waits for the recording", async ({ page }) => {
		const out = await inClick(page, async ({ AudioRecorder, microphone, render }) => {
			const context = microphone()
			const take = new AudioRecorder({ mode: "pcm", context, autoStopSeconds: 0 })
			await take.start()
			await render(context, 0.3)
			const first = take.stop()
			await take.stop()
			const held = (take.result?.blob.size ?? 0) > 44
			await first
			return { held, state: take.state }
		})
		expect(out).toEqual({ held: true, state: "stopped" })
	})

	test("a second stop of a compressed take waits for the recording", async ({ page, browserName }) => {
		test.skip(browserName === "webkit", NO_ENCODER)
		const out = await inClick(page, async ({ AudioRecorder, microphone, render }) => {
			const context = microphone()
			const take = new AudioRecorder({ autoStopSeconds: 0 })
			await take.start()
			await render(context, 0.3)
			const first = take.stop()
			await take.stop()
			const held = (take.result?.blob.size ?? 0) > 0
			await first
			return { held, state: take.state }
		})
		expect(out).toEqual({ held: true, state: "stopped" })
	})

	test("a reset compressed take leaves no bytes in the next one", async ({ page, browserName }, testInfo) => {
		test.skip(browserName === "webkit", NO_ENCODER)
		const out = await inClick(page, async ({ AudioRecorder, microphone, render }) => {
			const context = microphone()
			const take = new AudioRecorder({ autoStopSeconds: 0 })
			await take.start()
			// Stay under the block interval, so the reset flushes the container head.
			await render(context, 0.7)
			take.reset()
			await take.start()
			const early = take.chunkCount
			await render(context, 0.3)
			await take.stop()
			const bytes = new Uint8Array((await take.result?.blob.arrayBuffer()) ?? new ArrayBuffer(0))
			return { early, bytes: Array.from(bytes) }
		})
		expect(out.early).toBe(0)
		const bytes = Buffer.from(out.bytes)
		// One EBML magic number opens each WebM file, so two mean joined takes.
		const heads = bytes.toString("latin1").split("\x1a\x45\xdf\xa3").length - 1
		expect(heads).toBe(1)
		const file = testInfo.outputPath("take.webm")
		writeFileSync(file, bytes)
		const probe = ["-v", "error", "-show_entries", "packet=pts_time", "-of", "csv=p=0", file]
		expect(execFileSync("ffprobe", probe).toString().trim()).not.toBe("")
	})
})

test.describe("the speed", () => {
	test("a speed set before the first play reaches the element", async ({ page }) => {
		const out = await inClick(page, async ({ AudioPlayer, media, until }) => {
			const element = document.createElement("video")
			const player = new AudioPlayer({ element })
			player.rate = 1.5
			const answer = await player.play(media("good"))
			await until("the clock moves", () => element.currentTime > 0.2)
			return { answer, element: element.playbackRate, rate: player.rate, own: element.defaultPlaybackRate }
		})
		expect(out).toEqual({ answer: true, element: 1.5, rate: 1.5, own: 1 })
	})

	for (const by of ["player", "element"] as const) {
		test(`a speed set on the ${by} during a recovery reaches the fresh source`, async ({ page }) => {
			const out = await inClick(
				page,
				async ({ AudioPlayer, media, until }, by) => {
					const element = document.createElement("video")
					const answer = Promise.withResolvers<string>()
					const player = new AudioPlayer({ element, resolveSource: () => answer.promise })
					const play = player.play(media("expired"))
					await until("a recovery", () => player.recoveries === 1)
					if (by === "player") player.rate = 1.5
					else element.playbackRate = 1.5
					answer.resolve(media("good"))
					await play
					await until("the clock moves", () => element.currentTime > 0.2)
					return { element: element.playbackRate, rate: player.rate }
				},
				by
			)
			expect(out).toEqual({ element: 1.5, rate: 1.5 })
		})
	}
})

test.describe("a source recovery", () => {
	test("the same source loaded again is not replaced by the old recovery", async ({ page }) => {
		const out = await inClick(page, async ({ AudioPlayer, media, until }) => {
			const element = document.createElement("audio")
			const answer = Promise.withResolvers<string>()
			const player = new AudioPlayer({ element, resolveSource: () => answer.promise })
			const expired = media("expired")
			void player.play(expired)
			await until("a recovery", () => player.recoveries === 1)
			player.load(expired)
			player.resolveSource = null
			answer.resolve(media("good"))
			// The new load fails by itself, which proves the element still holds it.
			await until("the new load fails", () => player.error !== null || player.source !== expired)
			return { same: player.source === expired && element.src === expired, paused: element.paused }
		})
		expect(out).toEqual({ same: true, paused: true })
	})

	test("a play of an expired source answers true once the fresh one plays", async ({ page }) => {
		const out = await inClick(page, async ({ AudioPlayer, media, until }) => {
			const element = document.createElement("audio")
			const player = new AudioPlayer({ element, resolveSource: () => media("good") })
			const answer = await player.play(media("expired"))
			await until("the clock moves", () => element.currentTime > 0.2)
			return { answer, paused: element.paused, refusal: player.lastPlayError, recoveries: player.recoveries }
		})
		expect(out).toEqual({ answer: true, paused: false, refusal: null, recoveries: 1 })
	})

	test("a play made during a recovery answers true once the fresh source plays", async ({ page }) => {
		const out = await inClick(page, async ({ AudioPlayer, media, until }) => {
			const element = document.createElement("audio")
			const answer = Promise.withResolvers<string>()
			const player = new AudioPlayer({ element, resolveSource: () => answer.promise })
			await player.unlock()
			player.load(media("expired"))
			await until("a recovery", () => player.recoveries === 1)
			let early: boolean | null = null
			const play = player.play().then((value) => (early = value))
			await new Promise((resolve) => setTimeout(resolve))
			const waited = early === null && player.lastPlayError === null
			answer.resolve(media("good"))
			const played = await play
			await until("the clock moves", () => element.currentTime > 0.2)
			return { waited, played, paused: element.paused }
		})
		expect(out).toEqual({ waited: true, played: true, paused: false })
	})

	test("a play answers false when its recovery is abandoned or refused", async ({ page }) => {
		const out = await inClick(page, async ({ AudioPlayer, media, until }) => {
			const answers: (boolean | string | null)[] = []
			for (const act of ["pause", "load", "refuse"]) {
				const answer = Promise.withResolvers<string>()
				const player = new AudioPlayer({
					element: document.createElement("audio"),
					resolveSource: () => answer.promise
				})
				const play = player.play(media("expired"))
				await until("a recovery", () => player.recoveries === 1)
				if (act === "pause") player.pause()
				else if (act === "load") player.load(media("good"))
				else answer.reject(new Error("no more"))
				answers.push(await play, player.lastPlayError?.name ?? null)
			}
			return answers
		})
		expect(out).toEqual([false, null, false, null, false, "NotSupportedError"])
	})

	for (const act of ["pause", "load", "pause on the element"] as const) {
		test(`a ${act} during the fresh play records no refusal`, async ({ page }) => {
			const out = await inClick(page, async ({ AudioPlayer, media, until }, act) => {
				const element = document.createElement("audio")
				const fresh = media("held")
				const player = new AudioPlayer({ element, resolveSource: () => fresh })
				await player.play(media("flaky"))
				player.seek(5000)
				await until("the swap", () => player.source === fresh && !element.paused)
				// The cut play settles in a task of its own, so watch it settle.
				const cut = element.play().then(
					() => "played",
					(error: DOMException) => error.name
				)
				if (act === "pause") player.pause()
				else if (act === "load") player.load(media("good"))
				else element.pause()
				const settled = await cut
				await new Promise((resolve) => setTimeout(resolve))
				return { settled, refusal: player.lastPlayError, paused: element.paused }
			}, act)
			expect(out).toEqual({ settled: "AbortError", refusal: null, paused: true })
		})
	}

	test("a play of a source that failed for good answers at once", async ({ page }) => {
		const out = await inClick(page, async ({ AudioPlayer, media, until }) => {
			const element = document.createElement("audio")
			const player = new AudioPlayer({ element })
			await player.play(media("flaky"))
			player.seek(5000)
			await until("the failure", () => player.error !== null)
			const answer = await Promise.race([
				player.play(),
				new Promise((resolve) => setTimeout(() => resolve("pending"), 3000))
			])
			return { answer, failure: player.error?.failure, refusal: player.lastPlayError?.name }
		})
		expect(out).toEqual({ answer: false, failure: "network", refusal: "NotSupportedError" })
	})
})

test.describe("a command during the unlock", () => {
	test("a pause right after a play wins", async ({ page }) => {
		const out = await inClick(page, async ({ AudioPlayer, media }) => {
			const element = document.createElement("audio")
			const player = new AudioPlayer({ element })
			await player.unlock()
			player.load(media("good"))
			const play = player.play()
			player.pause()
			return { answer: await play, paused: element.paused, refusal: player.lastPlayError }
		})
		expect(out).toEqual({ answer: false, paused: true, refusal: null })
	})

	test("the first gesture still unlocks when a pause or a load follows the play", async ({ page }) => {
		const out = await inClick(page, async ({ AudioPlayer, media, until }) => {
			const element = document.createElement("audio")
			const player = new AudioPlayer({ element })
			const first = player.play(media("good"))
			player.pause()
			const second = player.play(media("good"))
			const other = media("good")
			player.load(other)
			const third = player.play()
			const answers = [await first, await second, await third]
			await until("the clock moves", () => element.currentTime > 0.2)
			return { answers, other: element.src === other, refusal: player.lastPlayError }
		})
		expect(out).toEqual({ answers: [false, false, true], other: true, refusal: null })
	})

	test("a load during the unlock stays loaded and does not play", async ({ page }) => {
		const out = await inClick(page, async ({ AudioPlayer, media, until }) => {
			const element = document.createElement("audio")
			element.preload = "metadata"
			const player = new AudioPlayer({ element })
			const play = player.play(media("held"))
			const other = media("good")
			player.load(other)
			const answer = await play
			await until("the metadata", () => player.duration > 59)
			return { answer, other: element.src === other, paused: element.paused }
		})
		expect(out).toEqual({ answer: false, other: true, paused: true })
	})

	test("an address that names its own start plays from there", async ({ page }) => {
		const out = await inClick(page, async ({ AudioPlayer, media, until }) => {
			const element = document.createElement("audio")
			const player = new AudioPlayer({ element })
			player.load(`${media("good")}#t=10`)
			const answer = await player.play()
			await until("the clock moves", () => !element.seeking && element.currentTime % 10 > 0.2)
			return { answer, from: Math.floor(element.currentTime / 10) }
		})
		expect(out).toEqual({ answer: true, from: 1 })
	})

	test("a seek made before the first play is where it starts", async ({ page }) => {
		const out = await inClick(page, async ({ AudioPlayer, media, until }) => {
			const element = document.createElement("audio")
			element.preload = "metadata"
			const player = new AudioPlayer({ element })
			player.load(media("good"))
			await until("the metadata", () => player.duration > 59)
			player.seek(30)
			const answer = await player.play()
			await until("the clock moves", () => element.currentTime > 0.2 && element.currentTime !== 30)
			return { answer, from: Math.floor(element.currentTime / 10) }
		})
		expect(out).toEqual({ answer: true, from: 3 })
	})
})

test.describe("media the caller puts on its own element", () => {
	for (const kind of ["address", "stream"] as const) {
		test(`the player follows and drives it after the unlock: ${kind}`, async ({ page }) => {
			const out = await inClick(
				page,
				async ({ AudioPlayer, media, until }, kind) => {
					const element = document.createElement("audio")
					const player = new AudioPlayer({ element })
					await player.unlock()
					if (kind === "stream") {
						const context = new AudioContext()
						const tone = context.createOscillator()
						const sink = context.createMediaStreamDestination()
						tone.connect(sink)
						tone.start()
						element.srcObject = sink.stream
					} else {
						const answer = await fetch(media("good"))
						element.src = URL.createObjectURL(await answer.blob())
					}
					await element.play()
					await until("the player follows", () => player.playing && player.currentTime > 0)
					let sought = true
					if (kind === "address") {
						player.seek(30)
						await until("the seek", () => !element.seeking)
						sought = element.currentTime >= 30 && player.currentTime >= 30
					}
					// WebKit for Linux may start a young stream again by itself, even on
					// a bare element. So read the pause at once, and any word of it.
					let stopped = false
					player.subscribe(() => (stopped ||= !player.playing))
					player.pause()
					const paused = element.paused
					await until("the pause", () => stopped)
					return { sought, paused, source: player.source }
				},
				kind
			)
			expect(out).toEqual({ sought: true, paused: true, source: null })
		})
	}

	test("the position goes back to the start with the stream", async ({ page, browserName }) => {
		test.skip(browserName === "firefox", "Firefox fires no timeupdate when a stream goes.")
		const out = await inClick(page, async ({ AudioPlayer, until }) => {
			const element = document.createElement("audio")
			const player = new AudioPlayer({ element })
			await player.unlock()
			const context = new AudioContext()
			const tone = context.createOscillator()
			const sink = context.createMediaStreamDestination()
			tone.connect(sink)
			tone.start()
			element.srcObject = sink.stream
			await element.play()
			await until("the clock moves", () => player.currentTime > 0.2)
			player.pause()
			element.srcObject = null
			await until("the start", () => player.currentTime === 0)
			return element.currentTime
		})
		expect(out).toBe(0)
	})

	test("a broken address is reported", async ({ page }) => {
		const out = await inClick(page, async ({ AudioPlayer, media, until }) => {
			const element = document.createElement("audio")
			const player = new AudioPlayer({ element })
			await player.unlock()
			element.src = media("expired")
			element.play().catch(() => undefined)
			await until("the failure", () => player.error !== null)
			return { failure: player.error?.failure, playing: player.playing }
		})
		expect(out).toEqual({ failure: "network", playing: false })
	})
})

test.describe("the newest command wins", () => {
	const phases: Phase[] = [
		"locked",
		"unlocking",
		"unlocked",
		"playing",
		"locked recovery",
		"recovery",
		"ended",
		"locked end",
		"failed"
	]
	for (const phase of phases) {
		test(`every short sequence of player commands holds: ${phase}`, async ({ page, browserName }) => {
			test.setTimeout(240_000)
			const scenario = ({ commands }: TakeoverKit, variant: string) => {
				const [engine, phase] = variant.split(":")
				return commands(phase as Phase, engine as Engine)
			}
			const { reruns, ...out } = await inClick(page, scenario, `${browserName}:${phase}`)
			test.info().annotations.push({ type: "reruns", description: String(reruns) })
			expect(out).toEqual({ ran: 110, wrong: [] })
			expect(reruns).toBeLessThanOrEqual(RERUNS_ALLOWED[phase] ?? 0)
		})
	}

	for (const mode of ["pcm", "compressed"] as const) {
		for (const phase of ["idle", "requesting", "recording", "stopping", "stopped"] satisfies TakePhase[]) {
			test(`every short sequence of ${mode} recorder commands holds: ${phase}`, async ({ page, browserName }) => {
				test.skip(browserName === "webkit" && mode === "compressed", NO_ENCODER)
				test.setTimeout(120_000)
				const scenario =
					mode === "pcm"
						? ({ takes }: TakeoverKit, phase: string) => takes("pcm", phase as TakePhase)
						: ({ takes }: TakeoverKit, phase: string) => takes("compressed", phase as TakePhase)
				expect(await inClick(page, scenario, phase)).toEqual({ ran: 39, wrong: [] })
			})
		}
	}

	test("a seek asked of one source never moves the next", async ({ page }) => {
		const out = await inClick(page, async ({ AudioPlayer, media, until }) => {
			const element = document.createElement("audio")
			const player = new AudioPlayer({ element })
			await player.unlock()
			player.load(media("held"))
			player.seek(30)
			const answer = await player.play(media("good"))
			await until("the clock moves", () => element.currentTime > 0)
			return { answer, early: element.currentTime < 20 }
		})
		expect(out).toEqual({ answer: true, early: true })
	})

	test("a seek between the unlock and the fresh source keeps the play", async ({ page }) => {
		const out = await inClick(page, async ({ AudioPlayer, media, until }) => {
			const element = document.createElement("audio")
			let recover = (): void => undefined
			const fresh = new Promise<string>((resolve) => (recover = () => resolve(media("good"))))
			const player = new AudioPlayer({ element, resolveSource: () => fresh })
			player.load(media("expired"))
			await until("a recovery", () => player.recoveries === 1)
			const heard: string[] = []
			player.subscribe(() => heard.push(`${player.playing} ${player.currentTime} ${player.duration}`))
			const play = player.play()
			await player.unlock()
			// The element still holds the clip that unlocked it, and stays idle.
			const ended = new Promise((resolve) => element.addEventListener("ended", resolve))
			player.seek(30)
			const shown = player.currentTime
			await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, 300))])
			const kept = player.currentTime
			recover()
			const answer = await play
			await until("the clock moves", () => element.currentTime > 30)
			return { shown, kept, answer, paused: element.paused, first: heard[0] }
		})
		expect(out).toEqual({ shown: 30, kept: 30, answer: true, paused: false, first: "false 30 0" })
	})
})

test.describe("a browser without Promise.withResolvers", () => {
	test.beforeEach(async ({ page }) => {
		await page.addInitScript(() => Reflect.deleteProperty(Promise, "withResolvers"))
	})

	for (const mode of ["pcm", "compressed"] as const) {
		test(`a ${mode} take stops with its recording`, async ({ page, browserName }) => {
			test.skip(browserName === "webkit" && mode === "compressed", NO_ENCODER)
			const out = await inClick(
				page,
				async ({ AudioRecorder, microphone, render }, mode) => {
					const context = microphone()
					const take = new AudioRecorder({ mode: mode as "pcm" | "compressed", context, autoStopSeconds: 0 })
					await take.start()
					await render(context, 0.3)
					await take.stop()
					return { missing: !("withResolvers" in Promise), state: take.state, held: take.result !== null }
				},
				mode
			)
			expect(out).toEqual({ missing: true, state: "stopped", held: true })
		})
	}

	test("a play waits for a recovery", async ({ page }) => {
		const out = await inClick(page, async ({ AudioPlayer, media }) => {
			const player = new AudioPlayer({
				element: document.createElement("audio"),
				resolveSource: () => media("good")
			})
			return { missing: !("withResolvers" in Promise), answer: await player.play(media("expired")) }
		})
		expect(out).toEqual({ missing: true, answer: true })
	})
})
