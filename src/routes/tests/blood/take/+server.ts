import type { RequestHandler } from "./$types"

/** The uploaded takes, by run, so a spec measures the bytes that arrived. */
const takes = new Map<string, Uint8Array<ArrayBuffer>>()

export const POST: RequestHandler = async ({ url, request }) => {
	takes.set(url.searchParams.get("run") ?? "", new Uint8Array(await request.arrayBuffer()))
	return new Response(null, { status: 204 })
}

export const GET: RequestHandler = ({ url }) => {
	const take = takes.get(url.searchParams.get("run") ?? "")
	if (take === undefined) return new Response("no take arrived", { status: 404 })
	return new Response(take, { headers: { "content-type": "audio/wav" } })
}
