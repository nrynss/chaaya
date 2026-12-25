import { expect, test, type Page, type TestInfo } from "@playwright/test"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { markerOnsetsSeconds, readMarkers } from "./support/audio"

/** A tone the server builds, long enough that no engine plays it out. */
const CLIP = "/tests/audio-playback/media/tone.wav"

/** The generated signal's marker spacing, and how far an onset may sit from
 * its slot. The reader averages over five millisecond windows. */
const MARKER_INTERVAL_SECONDS = 0.1
const MARKER_TOLERANCE_SECONDS = 0.02
const SIGNAL_SECONDS = 1.5

/** A run name no other project or attempt shares. */
function runOf(info: TestInfo): string {
	return `${info.project.name}-${info.testId}-${info.repeatEachIndex}-${info.retry}`
}

/** Errors that escaped the page, which its own list never shows. */
const escaped: string[] = []

test.afterEach(() => {
	expect(escaped.splice(0)).toEqual([])
})

async function open(page: Page, run: string): Promise<void> {
	page.on("pageerror", (error) => escaped.push(error.message))
	await page.goto(`/tests/blood?run=${run}`)
	await expect(page.getByTestId("ready")).toHaveText("ready")
}

/** Push one event down the page's open stream, once the stream is open. */
async function push(page: Page, run: string, name: string, data: string): Promise<void> {
	await expect(async () => {
		const response = await page.request.post(`/tests/blood/events?run=${run}`, { data: { name, data } })
		expect(response.status()).toBe(204)
	}).toPass()
}

test("a live event stream reaches the page through the module", async ({ page }, info) => {
	const run = runOf(info)
	const streams: string[] = []
	page.on("request", (request) => {
		if (request.url().includes("/tests/blood/events")) streams.push(request.headers().accept)
	})
	await open(page, run)
	await expect(page.getByTestId("events")).toHaveText("0")
	await push(page, run, "line", "first")
	await expect(page.getByTestId("line")).toHaveText("line: first")
	await push(page, run, "line", "second, നന്ദി")
	await expect(page.getByTestId("line")).toHaveText("line: second, നന്ദി")
	// The stream also notified for each heartbeat, and no event went in twice.
	await expect(page.getByTestId("events")).toHaveText("2")
	expect(streams).toEqual(["text/event-stream"])

	// The teardown closes the request, which the server sees as a lost stream.
	await page.getByTestId("detach").click()
	await expect
		.poll(async () =>
			(await page.request.post(`/tests/blood/events?run=${run}`, { data: { name: "line", data: "late" } })).status()
		)
		.toBe(409)
	await expect(page.getByTestId("line")).toHaveText("line: second, നന്ദി")
	await expect(page.getByTestId("errors")).toHaveText("")
})

test("a press records a generated signal, and the whole take arrives", async ({ page }, info) => {
	test.setTimeout(60_000)
	const run = runOf(info)
	await open(page, run)
	await expect(page.getByTestId("take")).toHaveText("idle")
	await page.getByTestId("record").click()
	await expect(page.getByTestId("take")).toHaveText("recording")
	await expect(page.getByTestId("within-send")).toHaveText("yes")
	await expect(page.getByTestId("signal-played")).toHaveText("yes")
	await page.getByTestId("stop").click()
	await expect(page.getByTestId("take")).toHaveText("done")
	await expect(page.getByTestId("errors")).toHaveText("")

	const response = await page.request.get(`/tests/blood/take?run=${run}`)
	expect(response.status()).toBe(200)
	const file = info.outputPath("take.wav")
	writeFileSync(file, await response.body())
	const probed = execFileSync(
		"ffprobe",
		["-v", "error", "-show_entries", "stream=codec_name,channels:format=duration", "-of", "json", file],
		{ encoding: "utf8" }
	)
	const { streams, format } = JSON.parse(probed) as {
		streams: { codec_name: string; channels: number }[]
		format: { duration: string }
	}
	expect(streams).toEqual([{ codec_name: "pcm_s16le", channels: 1 }])
	expect(Number(format.duration)).toBeGreaterThan(SIGNAL_SECONDS)

	// The first onset sets the origin, and every later marker sits on the grid.
	const { onsetsSeconds } = readMarkers(file)
	const bursts = onsetsSeconds.filter(
		(onset, index) => index === 0 || onset - onsetsSeconds[index - 1] >= MARKER_INTERVAL_SECONDS / 2
	)
	expect(bursts).toHaveLength(markerOnsetsSeconds({ totalSeconds: SIGNAL_SECONDS }).length)
	for (const [index, burst] of bursts.entries()) {
		const slot = bursts[0] + index * MARKER_INTERVAL_SECONDS
		expect(Math.abs(burst - slot), `burst ${index} at ${burst}s`).toBeLessThanOrEqual(MARKER_TOLERANCE_SECONDS)
	}
})

test("an event loads a clip, and presses play and pause it", async ({ page }, info) => {
	const run = runOf(info)
	const media: string[] = []
	page.on("request", (request) => {
		if (request.url().includes(CLIP)) media.push(new URL(request.url()).pathname)
	})
	await open(page, run)
	await expect(page.getByTestId("clip")).toHaveText("silent")
	expect(media).toEqual([])
	await push(page, run, "cue", CLIP)
	await expect(page.getByTestId("line")).toHaveText(`cue: ${CLIP}`)
	await expect.poll(() => media.length).toBeGreaterThan(0)

	// The element answers for itself, beside the text the module chose.
	const element = page.getByTestId("element")
	await page.getByTestId("play").click()
	await expect(page.getByTestId("clip")).toHaveText("playing")
	await expect
		.poll(() => element.evaluate((audio: HTMLAudioElement) => !audio.paused && audio.currentTime > 0))
		.toBe(true)
	await page.getByTestId("pause").click()
	await expect(page.getByTestId("clip")).toHaveText("paused")
	expect(await element.evaluate((audio: HTMLAudioElement) => audio.paused)).toBe(true)
	await expect(page.getByTestId("errors")).toHaveText("")
})

test("a command the page does not know is an error the page shows", async ({ page }, info) => {
	await open(page, runOf(info))
	const refused = "BloodError: press asked for erase, which has no handler."
	await page.getByTestId("erase").click()
	await expect(page.getByTestId("errors")).toHaveText(refused)
	await page.getByTestId("record").click()
	await expect(page.getByTestId("take")).toHaveText("recording")
	// The next press worked, so the list still holds that one error.
	await expect(page.getByTestId("signal-played")).toHaveText("yes")
	await expect(page.getByTestId("errors")).toHaveText(refused)
})
