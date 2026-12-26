<script lang="ts">
	import { reactive } from "$lib/svelte/index.js"
	import { onMount } from "svelte"
	import { generateSamples } from "../../../../tests/playwright/support/audio/input"
	import { LiveLevel } from "$lib/audio/levels/live-level"
	import { computePeaksInWorker } from "$lib/audio/levels/peaks-client"

	type Phase = "idle" | "running" | "done" | "failed"

	let hydrated = $state(false)
	let phase = $state<Phase>("idle")
	let silenceRms = $state("")
	let silencePeak = $state("")
	let toneRms = $state("")
	let tonePeak = $state("")
	let peaksMs = $state("")
	let maxGap = $state("")
	let peakMin = $state("")
	let peakMax = $state("")
	let loopState = $state("idle")
	let failure = $state("")

	onMount(() => {
		hydrated = true
	})

	const TONE_SECONDS = 20 * 60
	/** How much of the audible tone the meter reads at most, in seconds. */
	const READ_SECONDS = 1
	const SAMPLE_RATE = 48000
	const BUCKETS = TONE_SECONDS * 20
	/** A full scale sine, so the peak meter reads zero dBFS. The generator
	 * drives its markers through the same level, so a zero marker level leaves
	 * the plain tone. */
	const TONE = {
		sampleRate: SAMPLE_RATE,
		totalSeconds: 1,
		toneHz: 440,
		toneAmplitude: 1,
		markerAmplitude: 0
	}

	const format = (value: number) => value.toFixed(3)

	/** Let the page rest so the audio graph fills its analyser buffer. */
	function wait(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms))
	}

	/** The shared generated signal as a looped source. The meter reads it in
	 * place of a device, so the check needs no microphone in any engine. */
	function buildTone(context: AudioContext): AudioBufferSourceNode {
		const samples = generateSamples(TONE)
		const buffer = context.createBuffer(1, samples.length, SAMPLE_RATE)
		buffer.getChannelData(0).set(samples)
		const source = context.createBufferSource()
		source.buffer = buffer
		source.loop = true
		return source
	}

	/** A long quiet signal with a known high and low, used for the peaks. */
	function synthesize(durationSeconds: number, rate: number): Float32Array {
		const frames = Math.floor(durationSeconds * rate)
		const samples = new Float32Array(frames)
		for (let index = 0; index < frames; index += 1) {
			samples[index] = index % 8000 < 4000 ? 0.5 : -0.9
		}
		return samples
	}

	/** Watch the gap between animation frames. The stop waits for one more
	 * frame, so a gap that spans a long block is recorded before the worst
	 * value is read. The gap is read from the clock at callback time, because
	 * a frame timestamp can carry the time before the block. A blocked main
	 * thread shows up as a long gap. */
	function frameGaps(): () => Promise<number> {
		let last = performance.now()
		let worst = 0
		let frame = requestAnimationFrame(function tick() {
			const now = performance.now()
			const gap = now - last
			if (gap > worst) worst = gap
			last = now
			frame = requestAnimationFrame(tick)
		})
		return async () => {
			await new Promise((resolve) => requestAnimationFrame(resolve))
			cancelAnimationFrame(frame)
			return worst
		}
	}

	async function run(): Promise<void> {
		phase = "running"
		failure = ""
		try {
			const context = new AudioContext()
			await context.resume()
			const analyser = context.createAnalyser()
			analyser.fftSize = 2048
			/* Two paths leave the analyser. The muted gain keeps the graph
			 * pulled wherever a device exists, which a stream sink alone
			 * does not do on every engine. The stream sink keeps the graph
			 * alive on a machine with no device at all. */
			const sink = context.createMediaStreamDestination()
			analyser.connect(sink)
			const mute = context.createGain()
			mute.gain.value = 0
			analyser.connect(mute)
			mute.connect(context.destination)
			const live = reactive(new LiveLevel(analyser))

			const silence = live.read()
			silenceRms = format(silence.rmsDb)
			silencePeak = format(silence.peakDb)

			const stopLoop = live.watch()
			const started = live.running ? "running" : "idle"
			stopLoop()
			loopState = `${started}->${live.running ? "running" : "idle"}`

			const source = buildTone(context)
			source.connect(analyser)
			source.start()
			/* A slow renderer can hand back a window that still holds a start up
			 * underrun, so the meter is read until it reports a live signal. The
			 * strongest window wins, because a gap only lowers a reading. The
			 * audio clock bounds the wait, because it carries the tone. */
			const lastReadAt = context.currentTime + READ_SECONDS
			let tone = live.read()
			while (tone.rmsDb <= -6 && context.currentTime < lastReadAt) {
				await wait(20)
				const next = live.read()
				if (next.rmsDb > tone.rmsDb) tone = next
			}
			source.stop()
			source.disconnect()
			toneRms = format(tone.rmsDb)
			tonePeak = format(tone.peakDb)

			/* Build the buffer before arming the meter, so the fixture cost stays
			 * out of the reading and the gap tracks the compute alone. */
			const samples = synthesize(TONE_SECONDS, SAMPLE_RATE)
			const stopGaps = frameGaps()
			const computed = performance.now()
			const peaks = await computePeaksInWorker([samples], BUCKETS)
			peaksMs = format(performance.now() - computed)
			maxGap = format(await stopGaps())
			peakMin = format(peaks.min.reduce((low, value) => Math.min(low, value), Infinity))
			peakMax = format(peaks.max.reduce((high, value) => Math.max(high, value), -Infinity))
			phase = "done"
		} catch (error) {
			failure = String(error)
			phase = "failed"
		}
	}
</script>

<main>
	<h1>Audio levels</h1>
	<button type="button" data-testid="run" disabled={!hydrated} onclick={run}>Measure</button>
	<p data-testid="phase">{phase}</p>
	<p data-testid="failure">{failure}</p>
	<p data-testid="silence-rms">{silenceRms}</p>
	<p data-testid="silence-peak">{silencePeak}</p>
	<p data-testid="tone-rms">{toneRms}</p>
	<p data-testid="tone-peak">{tonePeak}</p>
	<p data-testid="peaks-ms">{peaksMs}</p>
	<p data-testid="max-frame-gap">{maxGap}</p>
	<p data-testid="peak-min">{peakMin}</p>
	<p data-testid="peak-max">{peakMax}</p>
	<p data-testid="loop-state">{loopState}</p>
</main>
