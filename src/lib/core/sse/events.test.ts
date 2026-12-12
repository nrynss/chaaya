// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from "vitest"
import type { NamedEvent } from "./frame"
import { FrameBuffer, createEventStream } from "./events.js"
import { FrameLoop } from "./loop.js"

afterEach(() => {
	vi.unstubAllGlobals()
	vi.useRealTimers()
})

function eventFrame(name: string, id: number, data: string): string {
	return [`event: ${name}`, `id: ${id}`, `data: ${data}`, "", ""].join("\n")
}

function streamOf(frames: string[], close = true): ReadableStream<Uint8Array> {
	const encoder = new TextEncoder()
	return new ReadableStream<Uint8Array>({
		start(controller) {
			for (const frame of frames) controller.enqueue(encoder.encode(frame))
			if (close) controller.close()
		},
	})
}

describe("named event stream", () => {
	test("named events land, a comment is liveness, and a filter drops other names", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(
						streamOf([
							"id: 9\n: ping\n\n",
							eventFrame("alpha", 1, '{"n":1}'),
							"id: bad\n\n",
							eventFrame("beta", 2, '{"n":2}'),
							eventFrame("ended", 3, '{"reason":"done"}'),
						]),
						{ status: 200 },
					),
			),
		)
		const seen: string[] = []
		const comments: string[] = []
		const stream = createEventStream("http://notify.test/events", {
			events: ["alpha", "ended"],
			terminal: ["ended"],
			reconnect: { baseMs: 0, maxMs: 0, attempts: 1 },
			onFrame: (event) => {
				seen.push(event.name)
			},
			onComment: (comment) => {
				comments.push(comment)
			},
		})
		stream.attach()
		await vi.waitFor(() => expect(stream.connection).toBe("closed"))
		expect(stream.events.map((event) => event.name)).toEqual(["alpha", "ended"])
		expect(seen).toEqual(["alpha", "ended"])
		expect(comments).toEqual(["ping"])
		expect(stream.lastComment).toEqual(expect.any(Number))
		expect(stream.events.some((event) => event.name === "ping")).toBe(false)
		expect(stream.lastEventId).toBe(3)
		const headers = new Headers(vi.mocked(fetch).mock.calls[0]?.[1]?.headers)
		expect(headers.get("last-event-id")).toBeNull()
	})

	test("FrameLoop onComment receives the comment text and ignores an id on it", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response(streamOf(["id: 9\n: ping\n\n"], false), { status: 200 })),
		)
		const comments: unknown[] = []
		const loop = new FrameLoop({
			url: "http://notify.test/events",
			reconnect: { baseMs: 0, maxMs: 0, attempts: 1 },
			onFrame: () => ({ keep: true }),
			onComment: (comment) => {
				comments.push(comment)
			},
		})
		loop.attach()
		await vi.waitFor(() => expect(comments).toEqual(["ping"]))
		expect(typeof comments[0]).toBe("string")
		expect(loop.lastEventId).toBe(0)
		loop.close()
	})

	test("a throwing onComment drops the comment and does not reconnect", async () => {
		const fetchMock = vi.fn(async () => new Response(streamOf([": ping\n\n"], false), { status: 200 }))
		vi.stubGlobal("fetch", fetchMock)
		const loop = new FrameLoop({
			url: "http://notify.test/events",
			reconnect: { baseMs: 0, maxMs: 0, attempts: 3 },
			onFrame: () => ({ keep: true }),
			onComment: () => {
				throw new Error("caller bug")
			},
		})
		loop.attach()
		await vi.waitFor(() => expect(loop.lastComment).toEqual(expect.any(Number)))
		await new Promise((resolve) => setTimeout(resolve, 50))
		expect(fetchMock).toHaveBeenCalledTimes(1)
		expect(loop.connection).toBe("live")
		loop.close()
	})

	test("a refused stream fails without a retry", async () => {
		const fetchMock = vi.fn(async () => new Response("no", { status: 403 }))
		vi.stubGlobal("fetch", fetchMock)
		const stream = createEventStream("http://notify.test/events")
		stream.attach()
		await vi.waitFor(() => expect(stream.connection).toBe("failed"))
		expect(fetchMock).toHaveBeenCalledTimes(1)
		expect(stream.events).toEqual([])
	})

	test("a dropped stream reconnects with the last event id", async () => {
		let opened = 0
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url: string, init?: RequestInit) => {
				opened += 1
				if (opened === 1) {
					return new Response(streamOf([eventFrame("alpha", 4, "{}")]), { status: 200 })
				}
				expect(new Headers(init?.headers).get("last-event-id")).toBe("4")
				return new Response(streamOf([eventFrame("ended", 5, "{}")]), { status: 200 })
			}),
		)
		const reconnects: number[] = []
		const stream = createEventStream("http://notify.test/events", {
			terminal: ["ended"],
			reconnect: { baseMs: 0, maxMs: 0, attempts: 2 },
			onReconnect: (count) => {
				reconnects.push(count)
			},
		})
		stream.attach()
		await vi.waitFor(() => expect(stream.connection).toBe("closed"))
		expect(stream.events.map((event) => event.id)).toEqual([4, 5])
		expect(reconnects).toEqual([1])
	})

	test("an empty id line clears Last-Event-ID before the reconnect", async () => {
		let opened = 0
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => {
				opened += 1
				if (opened === 1) {
					return new Response(
						streamOf([
							eventFrame("alpha", 4, "{}"),
							["event: alpha", "id:", 'data: {"n":0}', "", ""].join("\n"),
						]),
						{ status: 200 },
					)
				}
				return new Response(streamOf([eventFrame("alpha", 1, '{"n":1}')], false), { status: 200 })
			}),
		)
		const stream = createEventStream("http://notify.test/events", {
			reconnect: { baseMs: 0, maxMs: 0, attempts: 2 },
		})
		stream.attach()
		await vi.waitFor(() => expect(stream.reconnects).toBe(1))
		const second = new Headers(vi.mocked(fetch).mock.calls[1]?.[1]?.headers)
		expect(second.get("last-event-id")).toBeNull()
		expect(stream.events.map((event) => event.id)).toEqual([4, 0, 1])
		stream.close()
	})

	test("catch-up fills a gap and a later frame does not repeat an id", async () => {
		let push: (frame: string) => void = () => {}
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				const encoder = new TextEncoder()
				push = (frame) => controller.enqueue(encoder.encode(frame))
			},
		})
		vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 200 })))
		const release = Promise.withResolvers<NamedEvent[]>()
		const stream = createEventStream("http://notify.test/events", {
			catchUp: () => release.promise,
		})
		stream.attach()
		await vi.waitFor(() => expect(stream.connection).toBe("live"))
		release.resolve([{ id: 2, name: "note", data: '{"n":2}' }])
		await vi.waitFor(() => expect(stream.events.map((event) => event.id)).toEqual([2]))
		push(eventFrame("note", 3, '{"n":3}'))
		push(eventFrame("note", 2, '{"n":2}'))
		await vi.waitFor(() => expect(stream.events.map((event) => event.id)).toEqual([2, 3]))
		stream.close()
		expect(stream.connection).toBe("closed")
	})

	test("prime adopts a handoff and the first connect omits Last-Event-ID", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(streamOf([eventFrame("alpha", 1, "{}"), eventFrame("beta", 2, "{}")], false), {
						status: 200,
					}),
			),
		)
		const buffer = new FrameBuffer()
		buffer.push({ id: 1, name: "alpha", data: "{}" })
		const stream = createEventStream("http://notify.test/events")
		stream.prime(buffer.drain())
		expect(buffer.events).toEqual([])
		stream.attach()
		await vi.waitFor(() => expect(stream.events).toHaveLength(2))
		expect(stream.events.map((event) => event.name)).toEqual(["alpha", "beta"])
		expect(stream.lastEventId).toBe(2)
		const headers = new Headers(vi.mocked(fetch).mock.calls[0]?.[1]?.headers)
		expect(headers.get("last-event-id")).toBeNull()
		stream.close()
	})

	test("requestInit carries credentials and does not keep a caller accept", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response(streamOf([eventFrame("alpha", 1, "{}")], false), { status: 200 })),
		)
		const stream = createEventStream("http://notify.test/events", {
			headers: { authorization: "Bearer t" },
			requestInit: { credentials: "include", headers: { accept: "application/json" } },
		})
		stream.attach()
		await vi.waitFor(() => expect(stream.events).toHaveLength(1))
		const init = vi.mocked(fetch).mock.calls[0]?.[1]
		const headers = new Headers(init?.headers)
		expect(headers.get("accept")).toBe("text/event-stream")
		expect(headers.get("authorization")).toBe("Bearer t")
		expect(init?.credentials).toBe("include")
		stream.close()
	})
})

describe("bounded event history", () => {
	/** Prime IDs 1 and 2, catch up 3, then receive live 4 and terminal 5. */
	async function primeCatchUpLive(maxEvents: number): Promise<{
		stream: ReturnType<typeof createEventStream>
		seen: number[]
		primed: readonly NamedEvent[]
	}> {
		let push: (frame: string) => void = () => {}
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				const encoder = new TextEncoder()
				push = (frame) => controller.enqueue(encoder.encode(frame))
			},
		})
		vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 200 })))
		const release = Promise.withResolvers<NamedEvent[]>()
		const seen: number[] = []
		const stream = createEventStream("http://notify.test/events", {
			maxEvents,
			terminal: ["ended"],
			catchUp: () => release.promise,
			onFrame: (event) => {
				seen.push(event.id)
			},
		})
		stream.prime([
			{ id: 1, name: "note", data: "" },
			{ id: 2, name: "note", data: "" },
		])
		const primed = stream.events
		stream.attach()
		await vi.waitFor(() => expect(stream.connection).toBe("live"))
		release.resolve([{ id: 3, name: "note", data: "" }])
		await vi.waitFor(() => expect(seen).toEqual([1, 2, 3]))
		push(eventFrame("note", 4, ""))
		await vi.waitFor(() => expect(seen).toEqual([1, 2, 3, 4]))
		push(eventFrame("ended", 5, ""))
		await vi.waitFor(() => expect(stream.connection).toBe("closed"))
		return { stream, seen, primed }
	}

	test("a limit of two keeps the last two accepted events", async () => {
		const { stream, seen, primed } = await primeCatchUpLive(2)
		expect(stream.events.map((event) => event.id)).toEqual([4, 5])
		expect(seen).toEqual([1, 2, 3, 4, 5])
		expect(stream.lastEventId).toBe(5)
		expect(stream.connection).toBe("closed")
		expect(primed.map((event) => event.id)).toEqual([1, 2])
	})

	test("zero keeps no history and still delivers every accepted event", async () => {
		const { stream, seen, primed } = await primeCatchUpLive(0)
		expect(stream.events).toEqual([])
		expect(primed).toEqual([])
		expect(seen).toEqual([1, 2, 3, 4, 5])
		expect(stream.lastEventId).toBe(5)
		expect(stream.connection).toBe("closed")
	})

	test("zero notifies once for an id-less prime event and never for a filtered one", () => {
		const seen: string[] = []
		const stream = createEventStream("http://notify.test/events", {
			maxEvents: 0,
			events: ["alpha"],
			onFrame: (event) => {
				seen.push(event.name)
			},
		})
		let heard = 0
		stream.subscribe(() => {
			heard += 1
		})
		stream.prime([{ id: 0, name: "alpha", data: "" }])
		expect(heard).toBe(1)
		expect(seen).toEqual(["alpha"])
		expect(stream.events).toEqual([])
		stream.prime([{ id: 0, name: "beta", data: "" }])
		expect(heard).toBe(1)
		expect(seen).toEqual(["alpha"])
	})

	test("an id-less catch-up event notifies once at zero", async () => {
		const body = new ReadableStream<Uint8Array>({
			start() {},
		})
		vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 200 })))
		const release = Promise.withResolvers<NamedEvent[]>()
		const seen: string[] = []
		const stream = createEventStream("http://notify.test/events", {
			maxEvents: 0,
			catchUp: () => release.promise,
			onFrame: (event) => {
				seen.push(event.name)
			},
		})
		let heard = 0
		stream.subscribe(() => {
			heard += 1
		})
		stream.attach()
		await vi.waitFor(() => expect(stream.connection).toBe("live"))
		const baseline = heard
		release.resolve([{ id: 0, name: "alpha", data: "" }])
		await vi.waitFor(() => expect(heard).toBe(baseline + 1))
		expect(seen).toEqual(["alpha"])
		expect(stream.events).toEqual([])
		expect(stream.lastEventId).toBe(0)
		stream.close()
	})

	test("zero still sends Last-Event-ID on reconnect", async () => {
		let opened = 0
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url: string, init?: RequestInit) => {
				opened += 1
				if (opened === 1) {
					return new Response(streamOf([eventFrame("alpha", 4, "{}")]), { status: 200 })
				}
				expect(new Headers(init?.headers).get("last-event-id")).toBe("4")
				return new Response(streamOf([eventFrame("ended", 5, "{}")]), { status: 200 })
			}),
		)
		const seen: number[] = []
		const stream = createEventStream("http://notify.test/events", {
			maxEvents: 0,
			terminal: ["ended"],
			reconnect: { baseMs: 0, maxMs: 0, attempts: 2 },
			onFrame: (event) => {
				seen.push(event.id)
			},
		})
		stream.attach()
		await vi.waitFor(() => expect(stream.connection).toBe("closed"))
		expect(seen).toEqual([4, 5])
		expect(stream.events).toEqual([])
		expect(stream.lastEventId).toBe(5)
	})

	test("a limit of one keeps only the newest event and leaves snapshots alone", () => {
		const stream = createEventStream("http://notify.test/events", { maxEvents: 1 })
		stream.prime([{ id: 1, name: "alpha", data: "" }])
		const first = stream.events
		stream.prime([{ id: 2, name: "alpha", data: "" }])
		expect(first.map((event) => event.id)).toEqual([1])
		expect(stream.events.map((event) => event.id)).toEqual([2])
	})

	test("invalid limits throw RangeError at creation and open nothing", () => {
		const fetchMock = vi.fn(async () => new Response(streamOf([], false), { status: 200 }))
		vi.stubGlobal("fetch", fetchMock)
		for (const maxEvents of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, -Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
			expect(() => createEventStream("http://notify.test/events", { maxEvents })).toThrow(RangeError)
		}
		expect(() => createEventStream("http://notify.test/events", { maxEvents: 0 })).not.toThrow()
		expect(() => createEventStream("http://notify.test/events", { maxEvents: Number.MAX_SAFE_INTEGER })).not.toThrow()
		expect(fetchMock).not.toHaveBeenCalled()
	})

	test("duplicates and filtered names never enter a bounded list", () => {
		const seen: number[] = []
		const stream = createEventStream("http://notify.test/events", {
			maxEvents: 2,
			events: ["alpha"],
			onFrame: (event) => {
				seen.push(event.id)
			},
		})
		stream.prime([{ id: 1, name: "alpha", data: "" }])
		stream.prime([{ id: 1, name: "alpha", data: "" }])
		stream.prime([{ id: 2, name: "beta", data: "" }])
		expect(stream.events.map((event) => event.id)).toEqual([1])
		expect(seen).toEqual([1])
		expect(stream.lastEventId).toBe(1)
		stream.prime([{ id: 2, name: "alpha", data: "" }])
		expect(stream.events.map((event) => event.id)).toEqual([1, 2])
		expect(seen).toEqual([1, 2])
	})

	test("an empty id reset clears the cursor inside a bounded list", () => {
		const seen: number[] = []
		const stream = createEventStream("http://notify.test/events", {
			maxEvents: 2,
			onFrame: (event) => {
				seen.push(event.id)
			},
		})
		stream.prime([
			{ id: 4, name: "alpha", data: "" },
			{ id: 0, name: "alpha", data: "", resetId: true },
			{ id: 1, name: "alpha", data: "" },
		])
		expect(stream.events.map((event) => event.id)).toEqual([0, 1])
		expect(seen).toEqual([4, 0, 1])
		expect(stream.lastEventId).toBe(1)
	})

	test("heartbeats stay out of a bounded list and never move the cursor", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(streamOf(["id: 9\n: ping\n\n", eventFrame("alpha", 1, ""), eventFrame("alpha", 2, "")], false), {
						status: 200,
					}),
			),
		)
		const comments: string[] = []
		const seen: number[] = []
		const stream = createEventStream("http://notify.test/events", {
			maxEvents: 1,
			onComment: (comment) => {
				comments.push(comment)
			},
			onFrame: (event) => {
				seen.push(event.id)
			},
		})
		stream.attach()
		await vi.waitFor(() => expect(seen).toEqual([1, 2]))
		expect(stream.events.map((event) => event.id)).toEqual([2])
		expect(comments).toEqual(["ping"])
		expect(stream.lastEventId).toBe(2)
		stream.close()
	})

	test("thousands of frames keep a deterministic bounded count", () => {
		const frames = Array.from({ length: 5000 }, (_, index) => ({ id: index + 1, name: "alpha", data: "" }))
		let heard = 0
		const bounded = createEventStream("http://notify.test/events", {
			maxEvents: 10,
			onFrame: () => {
				heard += 1
			},
		})
		bounded.prime(frames)
		expect(bounded.events).toHaveLength(10)
		expect(bounded.events.map((event) => event.id)).toEqual([4991, 4992, 4993, 4994, 4995, 4996, 4997, 4998, 4999, 5000])
		expect(heard).toBe(5000)
		expect(bounded.lastEventId).toBe(5000)
		let delivered = 0
		const callbackOnly = createEventStream("http://notify.test/events", {
			maxEvents: 0,
			onFrame: () => {
				delivered += 1
			},
		})
		callbackOnly.prime(frames)
		expect(callbackOnly.events).toEqual([])
		expect(delivered).toBe(5000)
		expect(callbackOnly.lastEventId).toBe(5000)
	})

	test("a throwing onFrame still notifies once and keeps a bounded event", () => {
		const stream = createEventStream("http://notify.test/events", {
			maxEvents: 2,
			onFrame: () => {
				throw new Error("caller bug")
			},
		})
		let heard = 0
		stream.subscribe(() => {
			heard += 1
		})
		expect(() => stream.prime([{ id: 7, name: "alpha", data: "" }])).toThrow("caller bug")
		expect(heard).toBe(1)
		expect(stream.events.map((event) => event.id)).toEqual([7])
		expect(stream.lastEventId).toBe(0)
	})

	test("a throwing onFrame still notifies once at zero for an id-less event", () => {
		let calls = 0
		const stream = createEventStream("http://notify.test/events", {
			maxEvents: 0,
			onFrame: () => {
				calls += 1
				throw new Error("caller bug")
			},
		})
		let heard = 0
		stream.subscribe(() => {
			heard += 1
		})
		expect(() => stream.prime([{ id: 0, name: "alpha", data: "" }])).toThrow("caller bug")
		expect(calls).toBe(1)
		expect(heard).toBe(1)
		expect(stream.events).toEqual([])
	})

	test("prime notifies once per accepted event at zero and at a positive limit", () => {
		for (const maxEvents of [0, 2]) {
			const stream = createEventStream("http://notify.test/events", {
				maxEvents,
				terminal: ["ended"],
			})
			let heard = 0
			stream.subscribe(() => {
				heard += 1
			})
			stream.prime([
				{ id: 1, name: "alpha", data: "" },
				{ id: 2, name: "alpha", data: "" },
				{ id: 3, name: "ended", data: "" },
			])
			expect(heard).toBe(3)
			expect(stream.connection).toBe("closed")
			expect(stream.lastEventId).toBe(3)
			expect(stream.events.map((event) => event.id)).toEqual(maxEvents === 0 ? [] : [2, 3])
		}
	})
})
