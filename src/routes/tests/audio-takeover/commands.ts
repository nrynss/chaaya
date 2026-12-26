import type { AudioPlayer } from "$lib/audio/playback/player"
import type { TakeoverKit } from "./kit"

/* Every ordered pair of player commands, and the longer sequences that go
 * wrong most easily, issued in one handler. A small model says what each
 * sequence owes the caller: the newest command wins. The element answers for
 * the player. */

const COMMANDS = ["play first", "play other", "play", "load other", "seek", "pause", "toggle", "speed", "unlock"] as const
type Command = (typeof COMMANDS)[number]

/** Longer sequences, where a third command meets what two others left. */
const LONGER: readonly Command[][] = [
	["play first", "pause", "play"],
	["play other", "pause", "play"],
	["load other", "play first", "pause", "play"],
	["play other", "play first", "play other"],
	["play first", "play other", "play first"],
	["play other", "load other", "play"],
	["play", "load other", "play"],
	["load other", "play", "pause"],
	["load other", "seek", "play"],
	["seek", "load other", "play"],
	["play other", "seek", "play first"],
	["play other", "seek", "pause"],
	["play other", "seek", "play"],
	["seek", "play other", "seek"],
	["seek", "play", "pause"],
	["seek", "pause", "play"],
	["play", "pause", "seek"],
	["pause", "play", "pause"],
	["toggle", "toggle", "play"],
	["play other", "speed", "seek"]
]

/** Where a player stands when a sequence begins. */
export type Phase = "locked" | "unlocking" | "unlocked" | "playing" | "locked recovery" | "recovery" | "ended" | "locked end" | "failed"

/** How many sequences ran, and each one the player answered wrongly. */
export interface CommandReport {
	readonly ran: number
	readonly wrong: string[]
}

/** What a run of the player commands reports. */
export interface PlayerReport extends CommandReport {
	/** How many runs were spent on a clock that stood. */
	readonly reruns: number
}

/** The browser engine that carries out the commands. */
export type Engine = "chromium" | "firefox" | "webkit"

/** The position every seek asks for. It sits far from the start, so a clip
 * that plays on for a while still tells the two apart. */
const SEEK_SECONDS = 30
const PLAYS_ON_SECONDS = 20

/** How many players run at once. */
const AT_ONCE = 6

/** A broken player fails many sequences, and each one waits. A few name it. */
const ENOUGH_WRONG = 5

/** How often a sequence runs again after the engine stalled, and how many
 * fresh elements all sequences share for that. The check that reads the report
 * allows fewer, so an engine that stalls too often fails it. */
const RUNS_AGAIN = 3
const SPARES = 12

/** How long a sequence that runs only once may take. A busy host can start a
 * clip in Firefox many seconds late, and no element is faster there. The limit
 * only bounds a hang. */
const PATIENT_MS = 60_000

/** What a report says of a clip that should play and never moves. */
const STANDS = "the clock stands"

/** What a report says when a player never reached its phase. */
const NO_PHASE = "the phase never came"

/** True where a stalled clip runs again. WebKit for Linux sometimes plays an
 * ended clip again without moving its clock, or loses its `ended` event, and a
 * bare element does both as often. No other engine or phase needs a rerun. */
function mayStall(engine: Engine, phase: Phase): boolean {
	return engine === "webkit" && (phase === "ended" || phase === "locked end")
}

/** Every sequence of one or two commands, and the longer ones. */
function sequences(): Command[][] {
	const pairs = COMMANDS.flatMap((first) => [[first], ...COMMANDS.map((second) => [first, second])])
	return [...pairs, ...LONGER]
}

/** Bring a fresh player into a phase. The first source comes back, with the
 * answer to its recovery when the phase leaves one waiting. */
async function enter(
	kit: TakeoverKit,
	phase: Phase,
	player: AudioPlayer,
	element: HTMLMediaElement,
	limitMs?: number
): Promise<{ first: string; recover?: () => void }> {
	const until = (label: string, holds: () => boolean): Promise<void> => kit.until(label, holds, limitMs)
	if (!phase.startsWith("locked") && phase !== "unlocking") await player.unlock()
	if (phase === "failed") {
		const first = kit.media("expired")
		player.load(first)
		await until("the failure", () => player.error !== null)
		return { first }
	}
	if (phase === "recovery" || phase === "locked recovery") {
		let recover = (): void => undefined
		const fresh = new Promise<string>((resolve) => {
			recover = () => resolve(kit.media("good"))
		})
		player.resolveSource = () => fresh
		const first = kit.media("expired")
		player.load(first)
		await until("the recovery", () => player.recoveries === 1)
		return { first, recover }
	}
	const first = kit.media("good")
	player.load(first)
	await until("the metadata", () => player.duration > 59)
	if (phase === "unlocking") void player.unlock()
	if (phase === "playing") {
		await player.play()
		await until("the clock moves", () => element.currentTime > 0)
	}
	if (phase === "ended" || phase === "locked end") {
		// The user may play the clip with the element's own controls.
		if (phase === "ended") await player.play()
		else await element.play()
		player.seek(59.9)
		await until("the end", () => element.ended && !player.playing)
	}
	return { first }
}

/** Run one sequence and name what went wrong, or null. */
async function run(
	kit: TakeoverKit,
	phase: Phase,
	engine: Engine,
	sequence: Command[],
	element: HTMLMediaElement
): Promise<string | null> {
	const player = new kit.AudioPlayer({ element })
	// A sequence that may run again keeps the shorter limit of the kit.
	const limitMs = mayStall(engine, phase) ? undefined : PATIENT_MS
	const entered = await enter(kit, phase, player, element, limitMs).catch(() => null)
	if (!entered) return `${sequence.join(", ")}: ${NO_PHASE}`
	const { first, recover } = entered
	const other = kit.media("good")

	/* WebKit for Linux can leave the promise of an element's own play pending
	 * after a seek, although the clip plays. The player can only wait with it.
	 * So count those promises there, and excuse no other missing answer. */
	let enginePending = 0
	const enginePlay = element.play.bind(element)
	element.play = () => {
		const played = enginePlay()
		const settle = (): void => void (enginePending -= 1)
		enginePending += 1
		played.then(settle, settle)
		return played
	}

	// What the caller asked for so far.
	const want = { other: false, playing: phase === "playing", at: 0, speed: 1, dead: phase === "failed" }
	let ended = phase === "ended" || phase === "locked end"
	const plays: { withdrawn: boolean; dead: boolean; answer: boolean | null }[] = []
	const withdraw = (): void => {
		want.playing = false
		for (const play of plays) play.withdrawn = true
	}
	const load = (toOther: boolean): void => {
		withdraw()
		Object.assign(want, { other: toOther, at: 0, dead: phase === "failed" && !toOther })
		ended = false
	}
	const play = (source?: string): void => {
		if (source !== undefined && (source === other) !== want.other) load(source === other)
		const asked = { withdrawn: false, dead: want.dead, answer: null as boolean | null }
		plays.push(asked)
		want.playing = !want.dead
		void player.play(source).then((answer) => (asked.answer = answer))
	}
	const pause = (): void => {
		withdraw()
		player.pause()
	}
	const act: Record<Command, () => void> = {
		"play first": () => play(first),
		"play other": () => play(other),
		play,
		"load other": () => {
			load(true)
			player.load(other)
		},
		seek: () => {
			want.at = SEEK_SECONDS
			ended = false
			player.seek(SEEK_SECONDS)
		},
		pause,
		toggle: () => (player.playing ? pause() : play()),
		speed: () => {
			want.speed = 1.5
			player.rate = 1.5
		},
		unlock: () => void player.unlock()
	}
	for (const command of sequence) act[command]()
	recover?.()

	const near = (seconds: number): boolean =>
		(ended && !want.playing) || (seconds >= want.at && seconds < want.at + PLAYS_ON_SECONDS)
	/** What does not match yet. */
	const wrong = (): string[] => {
		const answers = plays.map((asked) => asked.answer)
		const owed = plays.map((asked) => !asked.withdrawn && !asked.dead)
		const answered = answers.every((answer, at) =>
			answer === null ? engine === "webkit" && owed[at] && enginePending > 0 : answer === owed[at]
		)
		const checks: [string, boolean][] = [
			[`answers ${answers}, not ${owed}`, answered],
			[`speed ${element.playbackRate}`, element.playbackRate === want.speed && player.rate === want.speed],
			["the wrong source", (element.src === other) === want.other && element.src === player.source]
		]
		if (!want.dead) {
			checks.push(
				[want.playing ? "does not play" : "plays unasked", element.paused !== want.playing],
				[`playing says ${player.playing}`, player.playing === want.playing],
				[`the element at ${element.currentTime}, not ${want.at}`, near(element.currentTime)],
				[`published at ${player.currentTime}, not ${want.at}`, near(player.currentTime)],
				[STANDS, !want.playing || element.currentTime > want.at],
				[`refused with ${player.lastPlayError?.name}`, phase === "failed" || player.lastPlayError === null]
			)
		}
		return checks.filter(([, holds]) => !holds).map(([what]) => what)
	}
	let left: string[] = []
	try {
		const settled = (): boolean => (left = wrong()).length === 0
		await kit.until("the outcome", settled, limitMs)
		// Nothing that still runs may undo it. A clock can stand for a moment
		// here, while the engine carries out the seek a new source began with.
		await new Promise((resolve) => setTimeout(resolve, 50))
		await kit.until("the same outcome", settled, limitMs)
	} catch {
		// The list below names what never came right.
	}
	player.pause()
	element.removeAttribute("src")
	element.load()
	return left.length === 0 ? null : `${sequence.join(", ")}: ${left.join(". ")}`
}

/** A quiet element that the click behind this run touched. WebKit lets a
 * gesture free only the elements it reaches, and it forgets the gesture soon. */
function touched(): HTMLMediaElement {
	const element = document.createElement("audio")
	element.preload = "metadata"
	element.volume = 0.01
	element.load()
	return element
}

/** Run every sequence in one phase. Call it inside a click. */
export async function runCommands(kit: TakeoverKit, phase: Phase, engine: Engine): Promise<PlayerReport> {
	const queue = sequences().map((sequence) => ({ sequence, element: touched() }))
	const spares = mayStall(engine, phase) ? Array.from({ length: SPARES }, touched) : []
	const ran = queue.length
	let reruns = 0
	const wrong: string[] = []
	const work = async (): Promise<void> => {
		for (let next = queue.shift(); next; next = queue.shift()) {
			const { sequence, element } = next
			const stalls = [STANDS, NO_PHASE].map((what) => `${sequence.join(", ")}: ${what}`)
			let found = await run(kit, phase, engine, sequence, element)
			/* A clock that stands with all else right runs again on a fresh
			 * element, and so does a phase that never came. An intermittent fault
			 * of the player could look the same, so the report counts every
			 * rerun and the check bounds the count. */
			for (let again = 0; again < RUNS_AGAIN && found && stalls.includes(found); again += 1) {
				const spare = spares.pop()
				if (!spare) break
				reruns += 1
				found = await run(kit, phase, engine, sequence, spare)
			}
			if (found) wrong.push(found)
			if (wrong.length >= ENOUGH_WRONG) return
		}
	}
	await Promise.all(Array.from({ length: AT_ONCE }, work))
	return { ran, wrong, reruns }
}
