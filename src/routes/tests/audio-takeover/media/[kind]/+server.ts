import type { RequestHandler } from "./$types"

const SAMPLE_RATE = 8000
const TONE_SECONDS = 60
const HEADER_BYTES = 44
/** The length the flaky source declares. A seek deep into it always asks for
 * bytes the first answer did not carry. */
const FLAKY_BYTES = HEADER_BYTES + 200_000_000

/** A WAV header for a mono 16 bit source of the given total size. */
function header(total: number): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(new ArrayBuffer(HEADER_BYTES))
	const view = new DataView(bytes.buffer)
	const write = (offset: number, text: string): void => {
		for (let index = 0; index < text.length; index += 1) bytes[offset + index] = text.charCodeAt(index)
	}
	write(0, "RIFF")
	view.setUint32(4, total - 8, true)
	write(8, "WAVEfmt ")
	view.setUint32(16, 16, true)
	view.setUint16(20, 1, true)
	view.setUint16(22, 1, true)
	view.setUint32(24, SAMPLE_RATE, true)
	view.setUint32(28, SAMPLE_RATE * 2, true)
	view.setUint16(32, 2, true)
	view.setUint16(34, 16, true)
	write(36, "data")
	view.setUint32(40, total - HEADER_BYTES, true)
	return bytes
}

/** A quiet tone behind the given header. */
function tone(total: number): Uint8Array<ArrayBuffer> {
	const frames = SAMPLE_RATE * TONE_SECONDS
	const bytes = new Uint8Array(new ArrayBuffer(HEADER_BYTES + frames * 2))
	bytes.set(header(total))
	const view = new DataView(bytes.buffer)
	for (let frame = 0; frame < frames; frame += 1) {
		view.setInt16(HEADER_BYTES + frame * 2, Math.round(3000 * Math.sin(frame / 3)), true)
	}
	return bytes
}

const good = tone(HEADER_BYTES + SAMPLE_RATE * TONE_SECONDS * 2)
const flaky = tone(FLAKY_BYTES)
const refused = (): Response => new Response("expired", { status: 403 })

/** Serve one source per behaviour. `good` plays. `expired` refuses every
 * read. `held` never answers. `flaky` answers its first read and refuses
 * every later range, the way a signature expires under a playing clip. */
export const GET: RequestHandler = ({ params, request }) => {
	const range = /bytes=(\d+)-(\d*)/.exec(request.headers.get("range") ?? "")
	const start = range ? Number(range[1]) : 0
	if (params.kind === "held") return new Promise<Response>(() => undefined)
	if (params.kind === "flaky") {
		if (start > 0) return refused()
		// The body stays open, because the rest of the declared length never comes.
		const body = new ReadableStream<Uint8Array>({ start: (stream) => stream.enqueue(flaky) })
		return new Response(body, {
			status: range ? 206 : 200,
			headers: {
				"content-type": "audio/wav",
				"accept-ranges": "bytes",
				"content-length": String(FLAKY_BYTES),
				...(range ? { "content-range": `bytes 0-${FLAKY_BYTES - 1}/${FLAKY_BYTES}` } : {})
			}
		})
	}
	if (params.kind !== "good") return refused()
	const end = range?.[2] ? Math.min(Number(range[2]), good.length - 1) : good.length - 1
	return new Response(good.subarray(start, end + 1), {
		status: range ? 206 : 200,
		headers: {
			"content-type": "audio/wav",
			"accept-ranges": "bytes",
			"content-length": String(end - start + 1),
			...(range ? { "content-range": `bytes ${start}-${end}/${good.length}` } : {})
		}
	})
}
