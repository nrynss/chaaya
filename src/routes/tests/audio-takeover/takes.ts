import type { AudioRecorder } from "$lib/audio/capture"
import type { CommandReport } from "./commands"
import type { TakeoverKit } from "./kit"

/* Every sequence of one to three recorder commands, issued in one handler. The
 * newest command that applies wins, every promise settles, and the microphone
 * is open only while a take runs. */

const COMMANDS = ["start", "stop", "reset"] as const
type Command = (typeof COMMANDS)[number]

/** Where a recorder stands when a sequence begins. */
export type TakePhase = "idle" | "requesting" | "recording" | "stopping" | "stopped"

/** The bytes a WAV header takes, so a longer blob holds audio. */
const HEADER_BYTES = 44

function sequences(): Command[][] {
	const pairs = COMMANDS.flatMap((first) => [[first], ...COMMANDS.map((second) => [first, second])])
	const triples = COMMANDS.flatMap((a) => COMMANDS.flatMap((b) => COMMANDS.map((c) => [a, b, c])))
	return [...pairs, ...triples]
}

/** Run one sequence and name what went wrong, or null. */
async function run(
	kit: TakeoverKit,
	recorder: AudioRecorder,
	context: AudioContext,
	tracks: MediaStreamTrack[],
	phase: TakePhase,
	sequence: Command[]
): Promise<string | null> {
	let pending = 0
	const watch = (promise: Promise<void>): void => {
		pending += 1
		void promise.then(() => (pending -= 1))
	}
	if (phase === "requesting") watch(recorder.start())
	else if (phase !== "idle") {
		await recorder.start()
		await kit.render(context, 0.1)
		if (phase === "stopping") watch(recorder.stop())
		if (phase === "stopped") await recorder.stop()
	}
	let want = { idle: "idle", requesting: "recording", recording: "recording", stopping: "stopped", stopped: "stopped" }[phase]
	for (const command of sequence) {
		const state = recorder.state
		// A start does nothing while a take opens, runs, or still stops.
		if (command === "start" && state !== "requesting" && state !== "recording") want = "recording"
		if (command === "stop" && state === "recording") want = "stopped"
		if (command === "reset") want = "idle"
		const done = recorder[command]()
		if (done) watch(done)
	}
	const wrong: string[] = []
	const expect = (what: string, holds: boolean): void => {
		if (!holds) wrong.push(what)
	}
	const settles = async (what: string, holds: () => boolean): Promise<void> => {
		await kit.until(what, holds).catch((error: Error) => wrong.push(error.message))
	}
	const holdsAudio = (): boolean => (recorder.result?.blob.size ?? 0) > HEADER_BYTES
	await settles("every promise settles", () => pending === 0)
	await settles(`the state is ${want}`, () => recorder.state === want)
	const open = (): number => tracks.filter((track) => track.readyState === "live").length
	await settles("the right tracks are open", () => open() === (want === "recording" ? 1 : 0))
	if (want === "stopped") expect("the recording is missing", holdsAudio())
	if (want === "idle") expect("a dropped take left something", recorder.result === null && recorder.chunkCount === 0)
	if (want === "recording") {
		// The take must still work, so it records on and then ends.
		await kit.render(context, 0.1)
		await recorder.stop()
		expect("the take did not end with audio", recorder.state === "stopped" && holdsAudio())
	}
	recorder.reset()
	return wrong.length === 0 ? null : `${sequence.join(", ")}: ${wrong.join(". ")}`
}

/** Run every sequence in one phase, one take after another. */
export async function runTakes(kit: TakeoverKit, mode: "pcm" | "compressed", phase: TakePhase): Promise<CommandReport> {
	const context = kit.microphone()
	const media = navigator.mediaDevices
	const generated = media.getUserMedia.bind(media)
	const tracks: MediaStreamTrack[] = []
	media.getUserMedia = async (constraints) => {
		const stream = await generated(constraints)
		tracks.push(...stream.getTracks())
		return stream
	}
	const wrong: string[] = []
	const all = sequences()
	for (const sequence of all) {
		const recorder = new kit.AudioRecorder({ mode, context, chunkFrames: 1024, autoStopSeconds: 0 })
		const found = await run(kit, recorder, context, tracks, phase, sequence)
		if (found) wrong.push(found)
	}
	return { ran: all.length, wrong }
}
