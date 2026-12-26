import { AudioRecorder } from "$lib/audio/capture"
import { AudioPlayer } from "$lib/audio/playback/player"
import { runCommands, type CommandReport, type Engine, type Phase, type PlayerReport } from "./commands"
import { runTakes, type TakePhase } from "./takes"
import {
	installGeneratedMicrophone,
	type GeneratedMicrophone
} from "../../../../tests/playwright/support/audio/input"

/** The longest a scenario waits for one condition. It only bounds a hang, so
 * no check reads it as a measure of speed. */
const PATIENCE_MS = 15_000

/** What a scenario works with inside the page. */
export interface TakeoverKit {
	readonly AudioPlayer: typeof AudioPlayer
	readonly AudioRecorder: typeof AudioRecorder
	/** The address of a source that behaves the named way. */
	media(kind: "good" | "expired" | "held" | "flaky"): string
	/** A running context whose generated signal stands in for a microphone. */
	microphone(): AudioContext
	/** Wait until the condition holds. Throws with the label when it never does.
	 * The limit only bounds a hang. */
	until(label: string, holds: () => boolean, limitMs?: number): Promise<void>
	/** Wait until the context has rendered this many more seconds. */
	render(context: AudioContext, seconds: number): Promise<void>
	/** Run every command sequence against a player in the named phase. */
	commands(phase: Phase, engine: Engine): Promise<PlayerReport>
	/** Run every command sequence against a recorder in the named phase. */
	takes(mode: "pcm" | "compressed", phase: TakePhase): Promise<CommandReport>
}

let visits = 0

/** The installed microphones. Each one holds the devices object it patched.
 * WebKit drops the patch with an object that nothing holds. */
const microphones: GeneratedMicrophone[] = []

async function until(label: string, holds: () => boolean, limitMs = PATIENCE_MS): Promise<void> {
	const limit = performance.now() + limitMs
	while (!holds()) {
		if (performance.now() > limit) throw new Error(`Never happened: ${label}`)
		await new Promise((resolve) => setTimeout(resolve, 5))
	}
}

export const kit: TakeoverKit = {
	AudioPlayer,
	AudioRecorder,
	// Each address is fresh, so no answer comes from the browser's cache.
	media: (kind) => `${location.origin}/tests/audio-takeover/media/${kind}?visit=${++visits}`,
	microphone: () => {
		const context = new AudioContext({ sampleRate: 48000 })
		microphones.push(installGeneratedMicrophone({ context, totalSeconds: 20 }))
		return context
	},
	until,
	render: (context, seconds) => {
		const end = context.currentTime + seconds
		return until(`${seconds} rendered seconds`, () => context.currentTime >= end)
	},
	commands: (phase, engine) => runCommands(kit, phase, engine),
	takes: (mode, phase) => runTakes(kit, mode, phase)
}
