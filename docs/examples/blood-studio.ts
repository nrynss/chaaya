import type { AudioPlayer, RecordingSession } from "$lib/audio/index.js"
import { loadBlood, type BloodApp, type BloodModuleSource } from "$lib/blood/index.js"
import type { EventStream } from "$lib/core/index.js"

/** The module's `View`, as its JSON arrives. */
export interface View {
	events: number
	line: string
	take: string
	clip: string
}

export interface Studio {
	readonly app: BloodApp<View>
	/** Ends all three observations. */
	readonly stop: () => void
}

/** Connect the module to a stream, a recording session, and a player. */
export async function openStudio(
	source: BloodModuleSource | Promise<BloodModuleSource>,
	stream: EventStream,
	session: RecordingSession,
	player: AudioPlayer,
	onError: (error: unknown) => void
): Promise<Studio> {
	const app = await loadBlood<View>(source, {
		initial: { events: 0, line: "", take: "", clip: "" },
		onError,
		commands: {
			load: (url) => player.load(String(url)),
			play: () => player.play(),
			pause: () => player.pause(),
			record: () => session.start(),
			stop: () => session.stop()
		}
	})
	// The stream also notifies for its connection and for each heartbeat, so
	// send each event once.
	let sent: unknown
	const stops = [
		app.observe(stream, "on_event", ({ events }) => {
			const event = events.at(-1)
			if (event === undefined || event === sent) return undefined
			sent = event
			return { name: event.name, data: event.data }
		}),
		app.observe(session, "on_take", ({ phase }) => phase),
		app.observe(player, "on_clip", ({ playing, currentTime }) =>
			playing ? "playing" : currentTime > 0 ? "paused" : "silent"
		)
	]
	return { app, stop: () => stops.forEach((stop) => stop()) }
}
