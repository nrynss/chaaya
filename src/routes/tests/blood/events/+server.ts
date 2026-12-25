import type { RequestHandler } from "./$types"

/** One test's open stream, so parallel projects never share an event. */
const streams = new Map<string, { controller: ReadableStreamDefaultController<Uint8Array>; id: number }>()

/** The live stream a page follows. It carries nothing until a post. */
export const GET: RequestHandler = ({ url }) => {
	const run = url.searchParams.get("run") ?? ""
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			streams.set(run, { controller, id: 0 })
			controller.enqueue(new TextEncoder().encode(": open\n\n"))
		},
		cancel() {
			streams.delete(run)
		}
	})
	return new Response(body, {
		headers: { "content-type": "text/event-stream", "cache-control": "no-cache" }
	})
}

/** Send one event down the open stream of a run, and a heartbeat behind it. */
export const POST: RequestHandler = async ({ url, request }) => {
	const stream = streams.get(url.searchParams.get("run") ?? "")
	if (stream === undefined) return new Response("no stream is open", { status: 409 })
	const { name, data } = (await request.json()) as { name: string; data: string }
	stream.id += 1
	stream.controller.enqueue(new TextEncoder().encode(`event: ${name}\nid: ${stream.id}\ndata: ${data}\n\n: beat\n\n`))
	return new Response(null, { status: 204 })
}
