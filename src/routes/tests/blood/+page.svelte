<script lang="ts">
	import { page } from "$app/state"
	import { AudioPlayer, AudioRecorder, captureFromRecorder, createRecordingSession } from "$lib/audio/index.js"
	import type { BloodApp } from "$lib/blood/index.js"
	import { createEventStream } from "$lib/core/index.js"
	import { reactive } from "$lib/svelte/index.js"
	import { onMount } from "svelte"
	import { openStudio, type View } from "../../../../docs/examples/blood-studio.js"
	import studioUrl from "../../../../tests/fixtures/blood/studio.wasm?url"
	import {
		installGeneratedMicrophone,
		type GeneratedMicrophone
	} from "../../../../tests/playwright/support/audio/input"

	const run = page.url.searchParams.get("run") ?? ""

	/** The signal runs this long, and the page reports when all of it played. */
	const SIGNAL_SECONDS = 1.5
	const TAIL_SECONDS = 0.2

	let app = $state<BloodApp<View> | null>(null)
	let element = $state<HTMLAudioElement | null>(null)
	let errors = $state<string[]>([])
	let signalPlayed = $state(false)
	/** Whether the microphone opened before `send` returned. */
	let withinSend = $state("")
	let sending = false
	let detach = $state<() => void>(() => undefined)

	const report = (error: unknown): void => {
		errors.push(error instanceof Error ? `${error.name}: ${error.message}` : String(error))
	}

	/** Send a press to the module. What happens next is the module's answer. */
	function press(control: string): void {
		sending = true
		try {
			app?.send("press", control)
		} catch (error) {
			report(error)
		} finally {
			sending = false
		}
	}

	onMount(() => {
		let microphone: GeneratedMicrophone | null = null
		let context: AudioContext | null = null
		let watch: ReturnType<typeof setInterval> | undefined
		let recorder: AudioRecorder | null = null
		let gone = false

		/** Record PCM on a context the signal shares, which every engine can.
		 * The signal starts once the recorder runs, and the shared clock says
		 * when all of it went by. */
		async function openMicrophone(): Promise<void> {
			withinSend = sending ? "yes" : "no"
			context = new AudioContext({ sampleRate: 48000 })
			const input = installGeneratedMicrophone({ context, deferStart: true, totalSeconds: SIGNAL_SECONDS })
			microphone = input
			recorder = new AudioRecorder({ mode: "pcm", context, autoStopSeconds: 60 })
			await recorder.start()
			if (recorder.state !== "recording") return
			input.start()
			watch = setInterval(() => {
				signalPlayed = input.elapsedSeconds() >= SIGNAL_SECONDS + TAIL_SECONDS
				if (signalPlayed) clearInterval(watch)
			}, 20)
		}

		const session = createRecordingSession({
			capture: {
				start: openMicrophone,
				stop: () => captureFromRecorder(recorder!).stop(),
				reset: () => recorder?.reset(),
				running: () => recorder?.state === "recording",
				take: () => recorder?.result ?? null,
				captureError: () => recorder?.error ?? null
			},
			upload: {
				send: async (take, signal) => {
					await fetch(`/tests/blood/take?run=${run}`, { method: "POST", body: take.blob, signal })
				}
			}
		})
		const stream = createEventStream(`/tests/blood/events?run=${run}`, { maxEvents: 1 })
		const player = new AudioPlayer({ element: element! })

		openStudio(fetch(studioUrl), stream, session, player, report).then((studio) => {
			if (gone) return studio.stop()
			detach = studio.stop
			app = reactive(studio.app)
		}, report)
		return () => {
			gone = true
			detach()
			clearInterval(watch)
			microphone?.restore()
			void context?.close()
		}
	})
</script>

<main data-testid="harness-blood">
	<h1>Blood binding harness</h1>
	<p data-testid="ready">{app ? "ready" : ""}</p>
	<p data-testid="events">{app?.state.events ?? ""}</p>
	<p data-testid="line">{app?.state.line ?? ""}</p>
	<p data-testid="take">{app?.state.take ?? ""}</p>
	<p data-testid="clip">{app?.state.clip ?? ""}</p>
	<p data-testid="signal-played">{signalPlayed ? "yes" : "no"}</p>
	<p data-testid="within-send">{withinSend}</p>
	<p data-testid="errors">{errors.join("\n")}</p>
	{#each ["record", "stop", "play", "pause", "erase"] as control (control)}
		<button type="button" data-testid={control} disabled={!app} onclick={() => press(control)}>{control}</button>
	{/each}
	<button type="button" data-testid="detach" disabled={!app} onclick={() => detach()}>detach</button>
	<audio bind:this={element} data-testid="element"></audio>
</main>
