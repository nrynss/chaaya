# Bindings

Chaaya's behaviour is framework-neutral. Every stateful class is an
observable: it keeps its state behind getters and reports each change.
A binding turns that report into one framework's reactivity. Chaaya ships two
framework bindings, `@nrynss/chaaya/svelte` and `@nrynss/chaaya/react`. A
third, `@nrynss/chaaya/blood`, connects an app written in Blood and compiled to
WebAssembly. Any other framework, or plain TypeScript, can read the same
classes directly.

## The `Observable` contract

`Observable` and its base class `Notifier` live on `@nrynss/chaaya/core`.

```ts
interface Observable {
  subscribe(listener: () => void): () => void
  readonly version: number
}
```

Every Chaaya class keeps these promises.

- **`subscribe(listener)`** calls `listener` after each public state change
  and returns the unsubscribe. The unsubscribe is safe to call twice. On a
  `Notifier`, `subscribe` is bound to its instance, so it can be passed
  around unbound.
- **`version`** increments once per logical change, before any listener
  runs. It is a cheap snapshot key: equal versions mean equal state.
- **One notification per logical change.** A method that moves several
  fields notifies once, after all of them have landed. A write of the value
  already held notifies nothing. Notification is synchronous.
- **State is replaced, never mutated.** An array or object a class publishes,
  such as `frames`, `entries`, or `cuts`, is a new value after a change and
  is typed `readonly`. A binding that compares references sees every change.
- **`attach()` returns its teardown.** A class with a lifetime, such as a
  stream, a poller, or a follower, starts its work in `attach()` and returns
  the function that stops it. Construction touches no browser global, so a
  class can be built during a server render; only `attach()` reaches the
  window.
- **A throwing listener is logged, not rethrown.** The other listeners still
  run, and the change has already landed.

A listener reads the new state from the instance. It gets no argument.

## Svelte

```svelte
<script lang="ts">
  import { attach, reactive } from "@nrynss/chaaya/svelte"
  import { JobStream } from "@nrynss/chaaya/core"
  import { frameMap } from "./frames" // your adapter's frame map

  const job = reactive(new JobStream({ url: "/jobs/42/events", frameMap }))
  attach(job)
</script>

<progress value={job.progress.current} max={job.progress.total}></progress>
```

`reactive(x)` returns a proxy whose reads subscribe the template, effect, or
`$derived` that made them. `attach(x)` runs `x.attach()` in the calling
effect and calls the teardown when the component goes away. A read without
`reactive` renders once and never updates.

A wrapped object notifies for any field, so an `$effect` that reads one field
re-runs on every notification. An effect that must run once per change of
one field reads it through `$derived`, which only passes on a changed value.

## React

```tsx
import { useAttached, useObservable } from "@nrynss/chaaya/react"
import { JobStream } from "@nrynss/chaaya/core"
import { useState } from "react"
import { frameMap } from "./frames" // your adapter's frame map

function Progress() {
  const [job] = useState(() => new JobStream({ url: "/jobs/42/events", frameMap }))
  useObservable(job)
  useAttached(job)
  return <progress value={job.progress.current} max={job.progress.total} />
}
```

`useObservable(x)` is `useSyncExternalStore` with `x.version` as the
snapshot, so one notification is one render and nothing tears. `useAttached(x)`
calls `x.attach()` after mount and runs the teardown on unmount.

Strict Mode in development unmounts and remounts each effect at once.
`FrameLoop`, `JobStream`, `createEventStream`, `JobPoller`, and
`SessionGuard` end for good on their teardown, so `useAttached` waits one
microtask before it runs a teardown. A re-attach of the same target in that
microtask, which is what Strict Mode does, cancels it and keeps the live
attachment. Strict Mode therefore leaves one attachment: one connection, no
state lost, and no close sent by a guard during mount. Components that use
the same target share one attachment, and the last one to unmount tears it
down a microtask later.

A closing target still cannot come back after a real teardown. A component
hidden by `<Activity mode="hidden">` and shown later, for example, finds it
closed. Build a fresh instance for each such lifetime, keyed so the hook sees
a new target.

## Blood

[Blood](https://github.com/anomalyco/blood) compiles to WebAssembly. A
WebAssembly module cannot open a stream, a microphone, or a media element by
itself. `@nrynss/chaaya/blood` lets it decide what those do.

The module is a set of exports that take the current state and one new value.
Each answers with the next state and the commands the page should run. A Blood
module keeps nothing between calls, so the page holds the state and sends it
back every time.

```ts
import { loadBlood } from "@nrynss/chaaya/blood"

const app = await loadBlood(fetch("/studio.wasm"), {
  initial: { events: 0, line: "", take: "", clip: "" },
  onError: (error) => console.error(error),
  commands: { record: () => session.start() }
})
const stop = app.observe(session, "on_take", ({ phase }) => phase)
recordButton.onclick = () => app.send("press", "record")
```

- **`loadBlood(source, options)`** takes bytes, a `Response`, a promise of
  either, or a `WebAssembly.Module`. It runs the module's constructors once. A
  module with no imports needs none here. Pass `imports` for one that has some.
- **`app.state`** is the state the last answer gave. `app` is an observable, so
  a Svelte view reads `reactive(app).state` and a React component calls
  `useObservable(app)`. One changed state is one notification. A state with
  the same JSON text as the last one notifies nothing. Key order is part of that
  text, so write `initial` in the field order of the module's struct. The
  binding does not check the state against its type.
- **`app.send(name, value)`** sends one value, such as a button press.
- **`app.observe(target, name, read)`** sends `read(target)` once now and once
  per notification. It attaches the target when the target has an `attach`. It
  returns one teardown, which is safe to call twice. The same call serves an
  event stream, a recording session, and a player.
- **`app.call(name, bytes)`** sends bytes and returns bytes. It touches neither
  the state nor the commands.

This wire carries behaviour data: phases, events, positions, presses. Each call
copies its input and its answer, and `send` and `observe` also write and parse
JSON. Do not send raw audio samples or anything else at frame rate through it.
Keep samples in the recorder, the worklet, and the level meter, and send what
they conclude.

### Lifetime

Observations of one target share one attachment, even when they belong to two
apps. The first attaches the target, and the last teardown ends it at once.
A stream closes for good then, so build a fresh one to observe again.

The binding counts only its own observations, by object. It cannot see an
`attach()` that the page, `attach` from the Svelte binding, or `useAttached`
calls on the same target. A stream closes when either side ends it. A
`reactive` proxy counts as another target than the instance it wraps, so pass
the same one each time.

Leave the lifetime to one side. When the page owns it, observe an object that
only subscribes:

```ts
app.observe({ subscribe: stream.subscribe }, "on_event", () => stream.connection)
```

### Order

Calls never overlap, and none is lost.

- `read` runs at the notification, so each call sees the value it was made for.
  A `read` that returns `undefined` sends nothing.
- A notification can arrive while a call runs, when a page function the module
  imports changes something. It can also come from a listener on `app`. Its
  reading waits until every listener has heard the current state. It then goes
  out in order with the newest state.
- `send` never waits. A `send` from a listener on `app` moves the state at once,
  so the listeners after it hear only the newer state.
- `app.state` moves and its listeners run before any command of that answer
  does.
- After the teardown an observation reads nothing and sends nothing. Its waiting
  readings are dropped, and so are its commands that have not started.

### Commands

A command is a name and some data. The page maps names to handlers in
`commands`, and Chaaya defines no name of its own. A handler may be async.

A command that `send` caused runs before `send` returns. Call `send` inside the
click handler and the microphone opens inside the user's gesture, which
browsers require. Load the module before the user can click, because an `await`
between the click and `send` can spend the gesture. The first handler that must
use the gesture does so before its own first `await`.

A command that an observation caused runs in a microtask, after the target has
finished notifying. A recording session must not get a command from inside its
own notification, so it needs that gap. Do not count on a user gesture there.

The commands of one answer run in the order the answer lists them. An async
handler is not awaited before the next one starts. Between answers, two rules
hold.

- **Observations keep the order of their calls.** The commands of an earlier
  reading run before those of a later one.
- **`send` overtakes.** Its commands run at once, ahead of any command of an
  earlier call that has not run yet. An observation's commands still wait for
  their microtask when a `send` follows on the same stack. A `send` made inside
  a listener or a handler runs its commands before the rest of the outer
  answer's.

When the order matters, let one answer carry both commands.

### Errors

A failure of the module, its wire, or a command is a `BloodError`. Branch on
`code`.

| Code | Meaning | The module afterwards |
| --- | --- | --- |
| `load` | It did not fetch, compile, or link, or it is not a Blood cdylib. | None |
| `missing_export` | It has no export of that name. | Works |
| `busy` | A page function it imports called back into it. Catch it in that function. | Works |
| `memory` | Its allocator could not hold the input. | Works |
| `refused` | The export refused. `reason` holds its words. | Works |
| `malformed` | The answer breaks the wire. | Works |
| `unknown_command` | The answer names a command with no handler. | Works |
| `command` | A handler threw or rejected. `cause` holds what it threw. | Works |
| `trap` | The call did not return. `cause` holds what stopped it. | Broken |
| `trapped` | An earlier call trapped, so this one never ran. | Broken |

A caller's own mistake is a plain `TypeError` instead. There are two: a value
with no JSON form, such as `undefined` or a cycle, and an `attach()` that
returns no teardown. An error that `read` or `attach()` throws passes through
unchanged.

A failed call changes no state and runs no command. That includes a `malformed`
answer and an `unknown_command`, because the whole answer is checked first.

`send`, `call`, and `loadBlood` throw. So does `observe` for a missing export and
a bad `attach()`. A reading has no caller to throw to, and neither does a
handler, so those failures go to `onError`. So does an error `read` throws, and
the `TypeError` for a reading with no JSON form. Handle them there. A listener
that throws is only logged by most Chaaya classes, and a recording session drops
the error.

A trap skips the cleanup of every frame it crosses, so the memory can no longer
be trusted. An exception from an imported page function does the same, an
uncaught `busy` included. The
binding frees nothing in such a module and never enters it again. Load a fresh
one, and pass the last `app.state` as `initial` to carry on. Each observation
reports a trap once and then stays quiet.

### The wire

An export takes one `[u8]` and returns a `u64`.

- **Input.** The page allocates with `blood_alloc(size, 16)`, copies the bytes
  in, and frees them after the call. Empty input is `(0, 0)`.
- **Answer.** The low 32 bits are an address, and the next 31 are a size. The
  module allocates the answer with the same `blood_alloc`, at its exact size.
  The page copies the bytes and frees them with `blood_free`.
- **Refusal.** The top bit is set, and the bytes are the reason in UTF-8.
- **Nothing.** `0` is an empty answer. The top bit alone is a refusal with no
  reason.

The module sizes the answer after it has computed it. The page therefore never
guesses a capacity, nothing is cut short, and no call runs twice to learn a
size. An answer that points outside the memory, or into the input, is
`malformed`.

`call` hands those bytes over as they are. `send` and `observe` use JSON:

| Direction | JSON |
| --- | --- |
| Input | `{ "state": …, "value": … }` |
| Answer | `{ "state": …, "commands": [{ "name": "…", "data": … }] }` |

Both answer keys may be left out. No `state` key leaves the state alone, while
`null` is a state like any other. JSON numbers are doubles in the page, so send
an integer past 2^53 as text.

### A worked module

This file is the module's half of the wire. Copy it into your package.

```blood
namespace chaaya.wire

/// The module's own allocator, and a copy into its memory. Both link inside the module.
extern service Heap {
    fn alloc(size: std.ffi.CSize, align: std.ffi.CSize) -> u32 = "blood_alloc"
    fn copy(to: u32, @ptr from: [u8], size: std.ffi.CSize) -> u32 = "memcpy"
}

/// Hands bytes to the page, which copies and frees them. An empty answer is 0.
pub fn answer(bytes: [u8]) -> u64 needs { Heap } {
    let size = bytes.len()
    if size == 0 { return 0 }
    let at = Heap.alloc(std.ffi.CSize.from_u64(size), std.ffi.CSize.from_u64(16))
    assert at != 0
    let _ = Heap.copy(at, bytes, std.ffi.CSize.from_u64(size))
    at.to_u64() | (size << 32)
}

/// Refuses the call and says why. The top bit marks a refusal.
pub fn refuse(reason: str) -> u64 needs { Heap } {
    answer(reason) | (1 << 63)
}
```

This one is an app: a stream, a recording session, and a player behind one view.

```blood
namespace studio

/// What the page shows. The page keeps it between calls and sends it back with each one.
@derive(std.Json, Eq)
pub struct View { events: u64, line: str, take: str, clip: str }

/// A request to the page, which maps `name` to a handler and passes it `data`.
@derive(std.Json, Eq)
pub struct Command { name: str, data: str }

/// The answer to a call.
@derive(std.Json, Eq)
pub struct Step { state: View, commands: Vec<Command> }

/// One server event, as the page read it from the stream.
@derive(std.Json)
pub struct Event { name: str, data: str }

@derive(std.Json)
pub struct EventCall { state: View, value: Event }

@derive(std.Json)
pub struct TextCall { state: View, value: str }

/// Shows the event. A `cue` event also asks the page to load the clip it names.
fn event_step(move call: EventCall) -> Step {
    let events = call.state.events + 1
    let line = "${call.value.name}: ${call.value.data}"
    let commands: Vec<Command> = if call.value.name == "cue" {
        [Command { name: "load", data: call.value.data.clone() }]
    } else {
        []
    }
    Step { state: View { events, line, ..call.state }, commands }
}

/// Asks the page to act. The view moves later, when the page reports what happened.
fn press_step(move call: TextCall) -> Step {
    Step { state: call.state, commands: [Command { name: call.value, data: "" }] }
}

@export("on_event")
pub fn on_event(input: [u8]) -> u64 needs { chaaya.wire.Heap } {
    match try std.json.decode<EventCall>(input.to_str() ?? "") {
        .Ok(call) => chaaya.wire.answer(std.json.encode(event_step(move call)))
        .Err(_) => chaaya.wire.refuse("on_event needs a view and an event")
    }
}

@export("on_take")
pub fn on_take(input: [u8]) -> u64 needs { chaaya.wire.Heap } {
    match try std.json.decode<TextCall>(input.to_str() ?? "") {
        .Ok(call) => {
            let state = View { take: call.value, ..call.state }
            chaaya.wire.answer(std.json.encode(Step { state, commands: [] }))
        }
        .Err(_) => chaaya.wire.refuse("on_take needs a view and a phase")
    }
}

@export("on_clip")
pub fn on_clip(input: [u8]) -> u64 needs { chaaya.wire.Heap } {
    match try std.json.decode<TextCall>(input.to_str() ?? "") {
        .Ok(call) => {
            let state = View { clip: call.value, ..call.state }
            chaaya.wire.answer(std.json.encode(Step { state, commands: [] }))
        }
        .Err(_) => chaaya.wire.refuse("on_clip needs a view and a clip state")
    }
}

@export("press")
pub fn press(input: [u8]) -> u64 needs { chaaya.wire.Heap } {
    match try std.json.decode<TextCall>(input.to_str() ?? "") {
        .Ok(call) => chaaya.wire.answer(std.json.encode(press_step(move call)))
        .Err(_) => chaaya.wire.refuse("press needs a view and a control")
    }
}

test "a cue asks for its clip" {
    let state = View { events: 1, line: "", take: "idle", clip: "" }
    let step = event_step(EventCall { state, value: Event { name: "cue", data: "/a.wav" } })
    assert step.state == View { events: 2, line: "cue: /a.wav", take: "idle", clip: "" }
    assert step.commands == [Command { name: "load", data: "/a.wav" }]
}
```

An `extern service` needs its symbols listed in `package.blood`:

```blood
Package {
    name: "studio"
    version: "0.1.0"
    ffi: Ffi { symbols: ["on_event", "on_take", "on_clip", "press", "blood_alloc", "memcpy"] }
}
```

Build it with Blood 0.0.23, the version these files were compiled with:

```sh
blood test
blood build studio --target wasm32-unknown-unknown --emit cdylib -o studio.wasm
```

The page connects it. The repository copy is
[examples/blood-studio.ts](examples/blood-studio.ts), and the browser checks run
it.

```ts
import type { AudioPlayer, RecordingSession } from "@nrynss/chaaya/audio"
import { loadBlood, type BloodApp, type BloodModuleSource } from "@nrynss/chaaya/blood"
import type { EventStream } from "@nrynss/chaaya/core"

/** The module's `View`, as its JSON arrives. */
export interface View {
	events: number
	line: string
	take: string
	clip: string
}

export interface Studio {
	readonly app: BloodApp<View>
	/** Ends all three observations. */
	readonly stop: () => void
}

/** Connect the module to a stream, a recording session, and a player. */
export async function openStudio(
	source: BloodModuleSource | Promise<BloodModuleSource>,
	stream: EventStream,
	session: RecordingSession,
	player: AudioPlayer,
	onError: (error: unknown) => void
): Promise<Studio> {
	const app = await loadBlood<View>(source, {
		initial: { events: 0, line: "", take: "", clip: "" },
		onError,
		commands: {
			load: (url) => player.load(String(url)),
			play: () => player.play(),
			pause: () => player.pause(),
			record: () => session.start(),
			stop: () => session.stop()
		}
	})
	// The stream also notifies for its connection and for each heartbeat, so
	// send each event once.
	let sent: unknown
	const stops = [
		app.observe(stream, "on_event", ({ events }) => {
			const event = events.at(-1)
			if (event === undefined || event === sent) return undefined
			sent = event
			return { name: event.name, data: event.data }
		}),
		app.observe(session, "on_take", ({ phase }) => phase),
		app.observe(player, "on_clip", ({ playing, currentTime }) =>
			playing ? "playing" : currentTime > 0 ? "paused" : "silent"
		)
	]
	return { app, stop: () => stops.forEach((stop) => stop()) }
}
```

In Svelte, tie the observations to a component with
`attach({ attach: () => app.observe(session, "on_take", ({ phase }) => phase) })`.
In React, keep that object in `useState` and pass it to `useAttached`. A page
with a content security policy needs `'wasm-unsafe-eval'` in `script-src`.

## Writing a binding

A binding needs two pieces: re-run something when `subscribe` fires, and tie
`attach()` to a lifetime. This is a Vue 3 binding in about 20 lines.

```ts
import { onMounted, onScopeDispose, onUnmounted, shallowRef, triggerRef, type ShallowRef } from "vue"
import type { Observable } from "@nrynss/chaaya/core"

/** A ref whose dependents re-run each time target notifies. */
export function useObservable<T extends Observable>(target: T): ShallowRef<T> {
  const ref = shallowRef(target)
  const stop = target.subscribe(() => triggerRef(ref))
  onScopeDispose(stop)
  return ref
}

/** Attach after mount, tear down on unmount. */
export function useAttached(target: { attach(): () => void }): void {
  let teardown: (() => void) | undefined
  onMounted(() => {
    teardown = target.attach()
  })
  onUnmounted(() => teardown?.())
}
```

Plain TypeScript needs no binding at all:

```ts
const job = new JobStream({ url: "/jobs/42/events", frameMap })
const render = () => {
  bar.value = job.progress.current ?? 0
}
const unsubscribe = job.subscribe(render)
const stop = job.attach()
render()
// Later:
stop()
unsubscribe()
```

The rules for a new binding:

- Subscribe once per reader, and unsubscribe when the reader goes away.
- Use `version` when the framework wants a snapshot. Do not copy the state.
- Call `attach()` where the framework runs side effects, never during a
  server render, and always call the teardown it returns.
- Keep framework imports inside the binding's own directory. The gate fails a
  Svelte or React import anywhere else under `src/lib`.
