import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AudioPlayer } from "./player.js"

const FIRST = "https://media.example/first.wav"
const OTHER = "https://media.example/other.wav"
const FRESH = "https://media.example/fresh.wav"

/** A media element that follows the rules the player leans on. A new source
 * drops the speed, the position, the error, and every queued event, and it
 * cuts a pending play short. Events wait in a queue until a test delivers
 * them, the way a browser queues a task. */
class FakeElement extends EventTarget {
	defaultPlaybackRate = 1
	playbackRate = 1
	currentTime = 0
	duration = Number.NaN
	paused = true
	ended = false
	muted = false
	networkState = 1
	readonly buffered = { length: 0 }
	error: { code: number; message: string } | null = null
	/** Hold every play until the test starts or refuses it. */
	hold = false
	/** Every source that a play reached. */
	readonly played: string[] = []
	/** Every source it was given. */
	readonly given: string[] = []
	#src = ""
	#srcObject: object | null = null
	#pending: PromiseWithResolvers<void>[] = []
	#queue: string[] = []

	get src(): string {
		return this.#src
	}
	set src(value: string) {
		this.#src = value
		this.given.push(value)
		this.load()
	}
	/** A stream leaves the address in place and plays instead of it. */
	get srcObject(): object | null {
		return this.#srcObject
	}
	set srcObject(value: object | null) {
		this.#srcObject = value
		this.load()
	}
	load(): void {
		this.#queue = []
		this.#cut("AbortError")
		this.error = null
		this.paused = true
		this.ended = false
		this.currentTime = 0
		this.playbackRate = this.defaultPlaybackRate
	}
	play(): Promise<void> {
		this.played.push(this.#src)
		if (this.error?.code === 4) return Promise.reject(refusal("NotSupportedError"))
		if (this.paused) this.#queue.push("play")
		this.paused = false
		const pending = Promise.withResolvers<void>()
		this.#pending.push(pending)
		// A source that lost its transfer leaves the play pending forever.
		if (!this.hold && !this.error) this.start()
		return pending.promise
	}
	pause(): void {
		if (!this.paused) this.#queue.push("pause")
		this.paused = true
		this.#cut("AbortError")
	}
	setAttribute(): void {}
	/** Let every held play begin. */
	start(): void {
		for (const pending of this.#pending.splice(0)) pending.resolve()
	}
	/** Break the source the way an engine reports it. */
	fail(code: number): void {
		this.error = { code, message: `code ${code}` }
		if (code === 4) this.#cut("NotSupportedError")
		this.#queue.push("error")
	}
	/** Deliver the queued events. */
	deliver(): void {
		for (const type of this.#queue.splice(0)) this.fire(type)
	}
	fire(type: string): void {
		this.dispatchEvent(new Event(type))
	}
	#cut(name: string): void {
		for (const pending of this.#pending.splice(0)) pending.reject(refusal(name))
	}
}

function refusal(name: string): DOMException {
	return new DOMException(name, name)
}

/** Let every settled promise run its continuations. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

/** Read a promise without waiting on it. */
function watch<T>(promise: Promise<T>): { answer: T | "pending" } {
	const seen: { answer: T | "pending" } = { answer: "pending" }
	void promise.then((value) => {
		seen.answer = value
	})
	return seen
}

beforeEach(() => {
	vi.stubGlobal("HTMLMediaElement", { NETWORK_NO_SOURCE: 3 })
	vi.stubGlobal("fetch", async () => ({ ok: false, body: null }))
})
afterEach(() => vi.unstubAllGlobals())

/** A player on an unlocked element, with a resolver the test answers. */
async function build() {
	const element = new FakeElement()
	const answers: PromiseWithResolvers<string>[] = []
	const player = new AudioPlayer({
		element: element as unknown as HTMLMediaElement,
		resolveSource: () => {
			const answer = Promise.withResolvers<string>()
			answers.push(answer)
			return answer.promise
		}
	})
	await player.unlock()
	element.played.length = 0
	/** Load a source and break it, up to the pending resolver. */
	const breakSource = async (code = 2): Promise<void> => {
		player.load(FIRST)
		element.fail(code)
		element.deliver()
		await settle()
		expect(answers).toHaveLength(1)
	}
	return { player, element, answers, breakSource }
}

describe("the playback speed", () => {
	it("holds a speed set before the first play", async () => {
		const element = new FakeElement()
		const player = new AudioPlayer({ element: element as unknown as HTMLMediaElement })
		player.rate = 1.5
		expect(await player.play(FIRST)).toBe(true)
		expect([element.playbackRate, player.rate]).toEqual([1.5, 1.5])
		expect(element.defaultPlaybackRate).toBe(1)
	})

	it("holds a speed set during a recovery, by the player or on the element", async () => {
		const { player, element, answers, breakSource } = await build()
		await breakSource()
		player.rate = 1.5
		answers[0].resolve(FRESH)
		await settle()
		expect([element.src, element.playbackRate, player.rate]).toEqual([FRESH, 1.5, 1.5])
		element.fail(2)
		element.deliver()
		await settle()
		// The swap drops the event of this change, so the player reads the element.
		element.playbackRate = 1.25
		answers[1].resolve(OTHER)
		await settle()
		expect([element.src, element.playbackRate, player.rate]).toEqual([OTHER, 1.25, 1.25])
	})

	it("keeps the default speed a caller gave the element", async () => {
		const element = new FakeElement()
		element.defaultPlaybackRate = 1.5
		const player = new AudioPlayer({ element: element as unknown as HTMLMediaElement })
		await player.play(FIRST)
		expect([element.playbackRate, player.rate]).toEqual([1.5, 1.5])
	})

	it("lets a listener that sets another speed win", async () => {
		const { player, element } = await build()
		player.subscribe(() => {
			if (player.rate === 2) player.rate = 1.75
		})
		player.rate = 2
		expect([element.playbackRate, player.rate]).toEqual([1.75, 1.75])
	})
})

describe("a stale recovery", () => {
	it("leaves the same source alone after a new load", async () => {
		const { player, element, answers, breakSource } = await build()
		await breakSource()
		player.load(FIRST)
		player.seek(7)
		answers[0].resolve(FRESH)
		await settle()
		expect([player.source, element.src, player.currentTime]).toEqual([FIRST, FIRST, 7])
		expect(element.played).toEqual([])
	})

	it("publishes no failure on the same source loaded again", async () => {
		const { player, answers, breakSource } = await build()
		await breakSource()
		player.load(FIRST)
		answers[0].reject(new Error("too late"))
		await settle()
		expect(player.error).toBeNull()
	})

	it("starts no recovery for a source loaded again during the check", async () => {
		const reached = Promise.withResolvers<{ ok: boolean; body: null }>()
		const { player, element, answers } = await build()
		vi.stubGlobal("fetch", () => reached.promise)
		player.load(FIRST)
		element.fail(4)
		element.deliver()
		player.load(FIRST)
		reached.resolve({ ok: false, body: null })
		await settle()
		expect([answers.length, player.recoveries]).toEqual([0, 0])
	})

	it("asks for no source once a listener loaded another", async () => {
		const { player, element, answers } = await build()
		player.load(FIRST)
		player.subscribe(() => {
			if (player.recoveries === 1 && player.source === FIRST) player.load(OTHER)
		})
		element.fail(2)
		element.deliver()
		await settle()
		expect([answers.length, element.src]).toEqual([0, OTHER])
	})

	it("yields to a listener that loads another source on the swap", async () => {
		const { player, element, answers } = await build()
		player.load(FIRST)
		void player.play()
		await settle()
		element.deliver()
		element.fail(2)
		element.deliver()
		await settle()
		element.played.length = 0
		player.subscribe(() => {
			if (player.source === FRESH) player.load(OTHER)
		})
		answers[0].resolve(FRESH)
		await settle()
		expect([player.source, element.src, element.played]).toEqual([OTHER, OTHER, []])
	})

	it("yields to a listener that loads another source on a load", async () => {
		const { player, element } = await build()
		player.subscribe(() => {
			if (player.source === FIRST) player.load(OTHER)
		})
		player.load(FIRST)
		expect([player.source, element.src]).toEqual([OTHER, OTHER])
	})
})

describe("a play during a recovery", () => {
	it("answers true once the fresh source plays", async () => {
		const { player, element, answers, breakSource } = await build()
		await breakSource()
		const play = watch(player.play())
		await settle()
		expect([play.answer, player.lastPlayError]).toEqual(["pending", null])
		answers[0].resolve(FRESH)
		await settle()
		expect([play.answer, element.played]).toEqual([true, [FRESH]])
	})

	for (const order of ["event first", "refusal first"] as const) {
		it(`answers for the fresh source when the engine reports the ${order}`, async () => {
			const { player, element, answers } = await build()
			element.hold = true
			const play = watch(player.play(FIRST))
			await settle()
			element.fail(4)
			if (order === "event first") element.deliver()
			await settle()
			element.deliver()
			await settle()
			expect([play.answer, answers.length]).toEqual(["pending", 1])
			answers[0].resolve(FRESH)
			await settle()
			element.start()
			await settle()
			expect([play.answer, player.lastPlayError]).toEqual([true, null])
			expect(player.recoveries).toBe(1)
		})
	}

	it("follows a source that recovered before the cut play answered", async () => {
		const { player, element } = await build()
		element.hold = true
		player.resolveSource = () => FRESH
		const play = watch(player.play(FIRST))
		await settle()
		element.fail(2)
		element.deliver()
		await settle()
		element.start()
		await settle()
		expect([play.answer, player.source, player.lastPlayError]).toEqual([true, FRESH, null])
	})

	it("answers false with a refusal once the resolver refuses", async () => {
		const { player, answers, breakSource } = await build()
		await breakSource()
		const play = watch(player.play())
		await settle()
		answers[0].reject(new Error("no more"))
		await settle()
		expect(play.answer).toBe(false)
		expect(player.lastPlayError?.name).toBe("NotSupportedError")
		expect(player.error?.failure).toBe("network")
	})

	for (const act of ["pause", "load", "clear"] as const) {
		it(`answers false when a ${act} abandons it, with the resolver still silent`, async () => {
			const { player, answers, breakSource } = await build()
			await breakSource()
			const play = watch(player.play())
			await settle()
			if (act === "pause") player.pause()
			else player.load(act === "load" ? OTHER : "")
			await settle()
			expect([play.answer, player.lastPlayError]).toEqual([false, null])
			answers[0].resolve(FRESH)
			await settle()
			expect(player.playing).toBe(false)
		})
	}

	it("keeps a play made after a pause of the same recovery", async () => {
		const { player, element, answers } = await build()
		player.load(FIRST)
		void player.play()
		await settle()
		element.deliver()
		element.fail(2)
		element.deliver()
		await settle()
		player.pause()
		const play = watch(player.play())
		await settle()
		// The event of the pause arrives after the play that followed it.
		element.deliver()
		answers[0].resolve(FRESH)
		await settle()
		expect([play.answer, element.paused]).toEqual([true, false])
	})

	it("honours a pause made on the element itself", async () => {
		const { player, element, answers } = await build()
		player.load(FIRST)
		void player.play()
		await settle()
		element.deliver()
		element.fail(2)
		element.deliver()
		await settle()
		element.pause()
		element.deliver()
		answers[0].resolve(FRESH)
		await settle()
		expect([element.src, element.paused]).toEqual([FRESH, true])
	})

	it("honours a play made on the element itself", async () => {
		const { player, element, answers, breakSource } = await build()
		await breakSource()
		void element.play().catch(() => undefined)
		element.deliver()
		expect(player.playing).toBe(false)
		answers[0].resolve(FRESH)
		await settle()
		expect([element.src, element.paused]).toEqual([FRESH, false])
	})

	it("keeps the position when the fresh source fails before its metadata", async () => {
		const { player, element, answers, breakSource } = await build()
		await breakSource()
		player.seek(50)
		answers[0].resolve(OTHER)
		await settle()
		// An engine may drop a position that has no metadata behind it.
		element.currentTime = 0
		element.fail(2)
		element.deliver()
		await settle()
		answers[1].resolve(FRESH)
		await settle()
		element.currentTime = 0
		element.fire("loadedmetadata")
		expect([element.src, player.currentTime]).toEqual([FRESH, 50])
	})
})

describe("a source under recovery", () => {
	it("starts no second recovery for a second error", async () => {
		const { player, element, answers, breakSource } = await build()
		await breakSource()
		element.fail(3)
		element.deliver()
		await settle()
		expect([answers.length, player.recoveries, player.error]).toEqual([1, 1, null])
	})

	it("returns a later recovery to where playback was", async () => {
		const { player, element, answers, breakSource } = await build()
		await breakSource()
		player.seek(5)
		answers[0].resolve(OTHER)
		await settle()
		element.fire("loadedmetadata")
		element.currentTime = 40
		element.fire("timeupdate")
		element.fail(2)
		element.deliver()
		await settle()
		answers[1].resolve(FRESH)
		await settle()
		element.fire("loadedmetadata")
		expect([element.src, element.currentTime]).toEqual([FRESH, 40])
	})

	it("brings a clip that had ended back at its beginning", async () => {
		const { player, element, answers } = await build()
		player.load(FIRST)
		element.currentTime = 60
		element.ended = true
		element.fail(2)
		element.deliver()
		await settle()
		answers[0].resolve(FRESH)
		await settle()
		expect([element.src, player.currentTime]).toEqual([FRESH, 0])
	})
})

describe("a source that failed for good", () => {
	it("is not one whose audio sink was lost", async () => {
		const { player, element } = await build()
		player.load(FIRST)
		await player.play()
		element.deliver()
		element.error = { code: 3, message: "OnMediaSinkAudioError" }
		element.fire("error")
		expect(player.error?.failure).toBe("output")
		// The browser clears the error once a sink is back.
		element.error = null
		expect(await player.play()).toBe(true)
	})

	it("settles a play that waited on it", async () => {
		const { player, element } = await build()
		player.resolveSource = null
		element.hold = true
		const play = watch(player.play(FIRST))
		await settle()
		element.fail(2)
		element.deliver()
		await settle()
		expect(play.answer).toBe(false)
		expect(player.lastPlayError).toEqual({ name: "NotSupportedError", message: "code 2" })
	})

	it("refuses a later play at once", async () => {
		const { player, element } = await build()
		player.resolveSource = null
		player.load(FIRST)
		element.fail(2)
		element.deliver()
		await settle()
		const play = watch(player.play())
		await settle()
		expect([play.answer, player.lastPlayError?.name]).toEqual([false, "NotSupportedError"])
		player.load(FIRST)
		expect(await player.play()).toBe(true)
	})
})

describe("a play cut short", () => {
	for (const act of ["pause", "load", "element pause"] as const) {
		for (const during of ["a recovery", "a plain play"] as const) {
			it(`records no refusal after a ${act} during ${during}`, async () => {
				const { player, element, answers } = await build()
				player.load(FIRST)
				element.hold = true
				const play = watch(player.play())
				await settle()
				if (during === "a recovery") {
					element.deliver()
					element.fail(2)
					element.deliver()
					await settle()
					answers[0].resolve(FRESH)
					await settle()
				}
				if (act === "pause") player.pause()
				else if (act === "load") player.load(OTHER)
				else element.pause()
				await settle()
				expect([play.answer, player.lastPlayError]).toEqual([false, null])
				expect(element.paused).toBe(true)
			})
		}
	}

	it("records nothing against a source loaded before the refusal landed", async () => {
		const { player, element } = await build()
		element.hold = true
		const play = watch(player.play(FIRST))
		await settle()
		element.fail(4)
		player.load(OTHER)
		await settle()
		expect([play.answer, player.lastPlayError, player.error]).toEqual([false, null, null])
	})

	it("still records a refusal the browser made", async () => {
		const { player, element } = await build()
		player.load(FIRST)
		element.play = () => Promise.reject(refusal("NotAllowedError"))
		expect(await player.play()).toBe(false)
		expect(player.lastPlayError?.name).toBe("NotAllowedError")
	})
})

/** A player whose first gesture holds its silent clip. */
function locked() {
	const element = new FakeElement()
	element.hold = true
	const player = new AudioPlayer({ element: element as unknown as HTMLMediaElement })
	const open = async (): Promise<void> => {
		element.hold = false
		element.start()
		await settle()
		element.deliver()
	}
	return { element, player, open }
}

for (const gesture of ["first", "later"] as const) {
	describe(`commands around a play on the ${gesture} gesture`, () => {
		/** Issue the commands in one handler, then let everything settle. */
		async function issue(commands: (player: AudioPlayer) => Promise<boolean>[]) {
			const { player, element, open } = locked()
			if (gesture === "later") {
				const unlocked = player.unlock()
				await open()
				await unlocked
			}
			const plays = commands(player).map(watch)
			await open()
			await settle()
			return { answers: plays.map((play) => play.answer), player, element }
		}

		it("lets the newer of two plays win", async () => {
			const { answers, player, element } = await issue((player) => [player.play(FIRST), player.play(OTHER)])
			expect(answers).toEqual([false, true])
			expect([player.source, element.src, element.paused]).toEqual([OTHER, OTHER, false])
		})

		it("answers true to both plays of one address", async () => {
			const { answers, element } = await issue((player) => [player.play(FIRST), player.play(FIRST)])
			expect([answers, element.src]).toEqual([[true, true], FIRST])
		})

		it("keeps a seek made right after a play with an address", async () => {
			const { answers, player } = await issue((player) => {
				const play = player.play(FIRST)
				player.seek(30)
				return [play]
			})
			expect([answers, player.currentTime]).toEqual([[true], 30])
		})

		it("plays the address of a play that a pause cut short", async () => {
			const { answers, element } = await issue((player) => {
				player.load(OTHER)
				const first = player.play(FIRST)
				player.pause()
				return [first, player.play()]
			})
			expect([answers, element.src]).toEqual([[false, true], FIRST])
		})

		it("asks for the address of a play once", async () => {
			const { element } = await issue((player) => [player.play(FIRST)])
			expect(element.given.filter((source) => source === FIRST)).toEqual([FIRST])
		})

		it("yields to a listener that loads another source under the play", async () => {
			const { answers, player, element } = await issue((player) => {
				player.subscribe(() => {
					if (player.source === FIRST) player.load(OTHER)
				})
				return [player.play(FIRST)]
			})
			expect([answers, player.source, element.src]).toEqual([[false], OTHER, OTHER])
			expect(element.paused).toBe(true)
		})
	})
}

describe("commands while a play unlocks", () => {
	it("lets a pause right after a play win on an unlocked element", async () => {
		const { player, element } = await build()
		player.load(FIRST)
		const play = watch(player.play())
		player.pause()
		await settle()
		expect([play.answer, element.played, player.lastPlayError]).toEqual([false, [], null])
	})

	it("spends the first gesture even when a pause follows the play", async () => {
		const { element, player, open } = locked()
		const first = watch(player.play(FIRST))
		player.pause()
		const second = watch(player.play(FIRST))
		await open()
		expect([first.answer, second.answer]).toEqual([false, true])
		expect([element.src, element.paused]).toEqual([FIRST, false])
	})

	for (const next of [OTHER, ""]) {
		it(`leaves ${next === "" ? "a cleared source" : "a newer source"} alone after the unlock`, async () => {
			const { element, player, open } = locked()
			const play = watch(player.play(FIRST))
			player.load(next)
			await open()
			expect([play.answer, player.source, element.src]).toEqual([false, next, next])
			expect([element.paused, player.lastPlayError]).toEqual([true, null])
			// The gesture still counted, so a play needs no other.
			player.load(FIRST)
			expect(await player.play()).toBe(true)
		})
	}

	it("keeps the source, the position, and the speed across the silent clip", async () => {
		const { element, player, open } = locked()
		player.load(FIRST)
		player.seek(30)
		player.rate = 1.5
		const play = watch(player.play())
		await open()
		expect([play.answer, element.src, element.playbackRate]).toEqual([true, FIRST, 1.5])
		expect(player.currentTime).toBe(30)
		element.currentTime = 0
		element.fire("loadedmetadata")
		expect(element.currentTime).toBe(30)
	})

	it("keeps a seek made during the silent clip", async () => {
		const { element, player, open } = locked()
		player.load(FIRST)
		void player.play()
		player.seek(12)
		expect([element.currentTime, player.currentTime]).toEqual([0, 12])
		await open()
		expect(element.currentTime).toBe(12)
	})

	it("puts the source back after an unlock alone", async () => {
		const { element, player, open } = locked()
		player.load(FIRST)
		void player.unlock()
		await open()
		expect(element.src).toBe(FIRST)
	})

	it("publishes nothing the silent clip does", async () => {
		const { element, player } = locked()
		player.load(FIRST)
		void player.unlock()
		const heard = vi.fn()
		player.subscribe(heard)
		element.deliver()
		element.duration = 0.001
		element.fire("durationchange")
		element.fail(4)
		element.fire("error")
		expect(heard).not.toHaveBeenCalled()
	})

	it("points a recovery that ends during the silent clip at its fresh source", async () => {
		const { element, player, open } = locked()
		const answer = Promise.withResolvers<string>()
		player.resolveSource = () => answer.promise
		player.load(FIRST)
		element.fail(2)
		element.deliver()
		await settle()
		const play = watch(player.play())
		answer.resolve(FRESH)
		await settle()
		expect(play.answer).toBe("pending")
		await open()
		expect([play.answer, element.src, element.paused]).toEqual([true, FRESH, false])
	})

	it("asks for no broken source again while its recovery still runs", async () => {
		const { element, player, open } = locked()
		const answer = Promise.withResolvers<string>()
		player.resolveSource = () => answer.promise
		player.load(FIRST)
		element.fail(2)
		element.deliver()
		await settle()
		const play = watch(player.play())
		await open()
		expect([play.answer, element.src === FIRST]).toEqual(["pending", false])
		answer.resolve(FRESH)
		await settle()
		expect([play.answer, element.src, player.recoveries]).toEqual([true, FRESH, 1])
	})

	it("names the fresh source after a play with the address under recovery", async () => {
		const { element, player, open } = locked()
		const answer = Promise.withResolvers<string>()
		player.resolveSource = () => answer.promise
		player.load(FIRST)
		element.fail(2)
		element.deliver()
		await settle()
		const play = watch(player.play(FIRST))
		answer.resolve(FRESH)
		await settle()
		await open()
		expect([play.answer, player.source, element.src]).toEqual([true, FRESH, FRESH])
	})

	it("keeps the silent clip private until the recovery replaces it", async () => {
		const { element, player, open } = locked()
		const answer = Promise.withResolvers<string>()
		player.resolveSource = () => answer.promise
		player.load(FIRST)
		element.fail(2)
		element.deliver()
		await settle()
		const play = watch(player.play())
		await open()
		player.seek(30)
		expect([element.currentTime, player.currentTime]).toEqual([0, 30])
		const heard = vi.fn()
		player.subscribe(heard)
		element.duration = 0.001
		for (const type of ["timeupdate", "seeked", "durationchange", "loadedmetadata", "progress", "ended"]) {
			element.fire(type)
		}
		expect(heard).not.toHaveBeenCalled()
		answer.resolve(FRESH)
		await settle()
		expect([play.answer, element.src, element.currentTime]).toEqual([true, FRESH, 30])
	})

	it("says nothing about the clip when no source is loaded", async () => {
		const { element, player, open } = locked()
		void player.unlock()
		await open()
		const heard = vi.fn()
		player.subscribe(heard)
		element.currentTime = 0.001
		element.fire("timeupdate")
		player.seek(5)
		expect([heard.mock.calls.length, element.currentTime]).toEqual([0, 0.001])
	})

	it("keeps the start that an address names", async () => {
		const { element, player, open } = locked()
		player.load(`${FIRST}#t=10`)
		const play = watch(player.play())
		await open()
		// The engine moves to the named start once it has the metadata.
		element.currentTime = 10
		element.fire("loadedmetadata")
		expect([play.answer, element.currentTime]).toEqual([true, 10])
	})

	it("starts a clip that already ended from its beginning", async () => {
		const { element, player, open } = locked()
		player.load(FIRST)
		element.currentTime = 60
		element.fire("timeupdate")
		element.ended = true
		const play = watch(player.play())
		await open()
		expect([play.answer, element.src, element.currentTime, player.currentTime]).toEqual([true, FIRST, 0, 0])
	})

	it("leaves an element the caller unmuted during the silent clip unmuted", async () => {
		const { element, player, open } = locked()
		element.muted = true
		void player.play(FIRST)
		element.muted = false
		await open()
		expect(element.muted).toBe(false)
	})
})

describe("media the caller puts on its own element", () => {
	const media = { "an address": { src: OTHER }, "a stream": { srcObject: {} } }

	for (const [kind, given] of Object.entries(media)) {
		it(`follows and drives ${kind} set after the unlock`, async () => {
			const { player, element } = await build()
			Object.assign(element, given)
			await element.play()
			element.currentTime = 4
			element.deliver()
			element.fire("timeupdate")
			expect([player.playing, player.currentTime]).toEqual([true, 4])
			player.seek(30)
			expect([element.currentTime, player.currentTime]).toEqual([30, 30])
			player.pause()
			element.deliver()
			expect([element.paused, player.playing]).toEqual([true, false])
		})
	}

	it("goes back to the start when the caller takes its stream off", async () => {
		const { player, element } = await build()
		element.srcObject = {}
		element.currentTime = 4
		element.fire("timeupdate")
		expect(player.currentTime).toBe(4)
		element.srcObject = null
		element.fire("timeupdate")
		expect(player.currentTime).toBe(0)
	})

	it("reports a failure of an address, and plays the next source", async () => {
		const { player, element } = await build()
		player.resolveSource = null
		element.src = OTHER
		await element.play()
		element.deliver()
		element.fail(2)
		element.deliver()
		await settle()
		expect([player.playing, player.error?.failure]).toEqual([false, "network"])
		expect(await player.play(FIRST)).toBe(true)
		expect([player.error, element.src]).toEqual([null, FIRST])
	})
})

describe("a seek", () => {
	it("refuses a position that is no finite number", async () => {
		const { player, breakSource } = await build()
		await breakSource()
		expect(() => player.seek(Number.NaN)).toThrow(TypeError)
	})
})
