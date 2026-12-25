<script lang="ts">
	import { resolve } from "$app/paths";
	import referenceCss from "$lib/tokens/reference.css?raw";
	import { onMount } from "svelte";
	import { Notifier } from "$lib/core/index.js";
	import { reactive } from "$lib/svelte/index.js";
	import { loadBlood, type BloodApp } from "$lib/blood/index.js";
	import type { View } from "../../../../docs/examples/blood-studio.js";
	import studioUrl from "../../../../tests/fixtures/blood/studio.wasm?url";
	import BareCount from "./BareCount.svelte";

	/** The smallest observable: one private count behind a getter, and one
	 * notification per change. */
	class Counter extends Notifier {
		#count = 0;

		get count(): number {
			return this.#count;
		}

		increment(): void {
			this.#count += 1;
			this.notify();
		}
	}

	/** One instance, read twice: once through the binding, once bare. */
	const plain = new Counter();
	const counter = reactive(plain);

	let hydrated = $state(false);

	/** The Blood module this page loads, once it is ready. */
	let studio = $state<BloodApp<View> | null>(null);
	let failure = $state("");
	let note = $state("hello");

	const fail = (error: unknown): void => {
		failure = error instanceof Error ? error.message : String(error);
	};

	onMount(() => {
		hydrated = true;
		loadBlood<View>(fetch(studioUrl), {
			initial: { events: 0, line: "", take: "", clip: "" },
			onError: fail,
		}).then((app) => {
			studio = reactive(app);
		}, fail);
	});

	function sendNote(): void {
		try {
			studio?.send("on_event", { name: "note", data: note });
		} catch (error) {
			fail(error);
		}
	}

	const svelteExample = [
		'import { attach, reactive } from "@nrynss/chaaya/svelte";',
		'import { JobStream } from "@nrynss/chaaya/core";',
		"",
		"const job = reactive(new JobStream({ url, frameMap }));",
		"attach(job);",
	].join("\n");

	const reactExample = [
		'import { useAttached, useObservable } from "@nrynss/chaaya/react";',
		"",
		"const [job] = useState(() => new JobStream({ url, frameMap }));",
		"useObservable(job);",
		"useAttached(job);",
	].join("\n");

	const bloodExample = [
		'import { loadBlood } from "@nrynss/chaaya/blood";',
		"",
		"const app = await loadBlood(fetch(url), { initial, commands, onError });",
		'const stop = app.observe(session, "on_take", ({ phase }) => phase);',
		'button.onclick = () => app.send("press", "record");',
	].join("\n");
</script>

<svelte:head>
	<title>bindings</title>
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html `<style>${referenceCss}</style>`}
</svelte:head>

<main data-testid="docs-bindings">
	<h1>bindings</h1>
	<p data-testid="hydrated">{hydrated ? "ready" : ""}</p>
	<p>
		Every stateful class is an observable on <code>@nrynss/chaaya/core</code>.
		It keeps its state behind getters and calls <code>subscribe</code>
		listeners once per logical change. <code>version</code> increments
		before the listeners run. Published lists are replaced, never mutated.
		A class with a lifetime starts it in <code>attach()</code>, which
		returns the teardown.
	</p>
	<p>
		A binding turns that signal into a framework's reactivity. Svelte 5
		reads a class through <code>reactive</code> and ties its lifetime to a
		component with <code>attach</code>.
	</p>
	<pre><code>{svelteExample}</code></pre>
	<p>
		React reads a class through <code>useObservable</code>, which is
		<code>useSyncExternalStore</code> over <code>version</code>, and ties its
		lifetime to a component with <code>useAttached</code>.
	</p>
	<pre><code>{reactExample}</code></pre>
	<p>
		A Blood app compiled to WebAssembly uses <code>loadBlood</code>. Each
		export takes the state and one value, and answers with the next state
		and the commands the page should run. <code>observe</code> sends an
		observable's changes to an export, and <code>send</code> sends what the
		user did.
	</p>
	<pre><code>{bloodExample}</code></pre>
	<h2>Read it through the binding</h2>
	<p>
		The counter below is one instance read twice. The first reading goes
		through <code>reactive</code> and follows every change. The second reads
		the bare instance, so it renders once and never updates. That is the
		silent failure a 0.6 migration must avoid.
	</p>
	<button type="button" data-testid="increment" onclick={() => counter.increment()}>increment</button>
	<p>Through <code>reactive</code>: <output data-testid="wrapped">{counter.count}</output></p>
	<p>Bare: <BareCount target={plain} /></p>
	<h2>Compute it in Blood</h2>
	<p>
		The line below comes from a Blood module. The button sends the note and
		the state, and the module answers with the next state.
	</p>
	<label>Note <input data-testid="note" bind:value={note} /></label>
	<button type="button" data-testid="send-note" disabled={!studio} onclick={sendNote}>send</button>
	<p>
		Events: <output data-testid="blood-events">{studio?.state.events ?? ""}</output>.
		Line: <output data-testid="blood-line">{studio?.state.line ?? ""}</output>
	</p>
	<p role="alert" data-testid="blood-failure">{failure}</p>
	<p>
		The written contract, the Blood wire, and a binding for another framework are in
		<code>docs/bindings.md</code>. The 0.6 migration guide is
		<code>docs/migrating-0.6.md</code>.
	</p>
	<nav aria-label="Pieces"><a href={resolve("/docs")}>back</a></nav>
</main>
