<script lang="ts">
	import { onMount } from "svelte"
	import { kit, type TakeoverKit } from "./kit"

	type Scenario = (kit: TakeoverKit) => Promise<unknown>
	type Harness = Window & { __scenario?: Scenario; __outcome?: Promise<unknown> }

	let hydrated = $state(false)

	onMount(() => {
		hydrated = true
	})

	/** Run the scenario the check installed. It starts inside the click, so
	 * playback and capture hold a real gesture. */
	function run(): void {
		const harness = window as Harness
		harness.__outcome = harness.__scenario?.(kit)
	}
</script>

<main>
	<h1>Audio takeover harness</h1>
	<button type="button" data-testid="run" disabled={!hydrated} onclick={run}>Run</button>
</main>
