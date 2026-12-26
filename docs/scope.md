# What Chaaya covers

Read this before adopting the kit. Chaaya is a framework-neutral behaviour kit for media apps, with Svelte 5, React, and Blood bindings. It holds the behaviour that is hard to get right and the same in every app. Each app keeps its own look and its own backend. Chaaya is not a backend SDK, and it does not pretend to cover every transport. The list below is the contract. The rest of the docs assume it.

## Streaming

Named SSE over `fetch`. Core splits frames with `takeFrames`, parses them with `parseNamedFrame`, and writes them with `formatNamedFrame`. `FrameLoop` is the only follow loop. There is no WebSocket path. There is no native `EventSource` client. `EventSource` hides a refused status and picks its own retry. This loop does not.

`JobStream` / `createJobStream` map that loop onto a job-shaped stream through a required `frameMap`. `createEventStream` maps the same loop onto arbitrary named events. Neither one builds an HTTP response. On the server, `createJobStreamResponse` on `@nrynss/chaaya/sveltekit` builds the `text/event-stream` response. See [job-stream-response.md](job-stream-response.md).

`createEventStream` can bound the events it keeps with `maxEvents`. Omit it to keep every accepted event. A positive limit keeps the last N accepted events. Zero keeps none and still calls `onFrame` for each accepted event. A negative, fractional or unsafe limit throws `RangeError` when the stream is created.

While the page is hidden or offline the loop pauses instead of reconnecting. It aborts the open stream, waits as `paused` without spending an attempt, and connects at once on return with `Last-Event-ID` as usual. Pass `pauseWhenHidden: false` to keep retrying while hidden.

## Last-Event-ID

The client sends `Last-Event-ID` on reconnect when the last accepted id is not 0. The first connect never sends it. A server may legitimately ignore the header and start from now. That is allowed. The client still sends it so a resume-capable server can pick up.

A kept event frame that carried an id line moves the cursor. An empty `id:` line, or `id: 0`, on a kept event resets it. A comment, including one with an `id:` line, does not move it. That comment rule is a deliberate deviation from WHATWG `EventSource`.

`JobStream` does not drop a repeated id. `createEventStream` drops a positive id at or below its cursor. A backend whose ids restart without an empty `id:` (or `id: 0`) on a kept event loses those frames on the named-event path. Details live in [job-progress.md](job-progress.md).

## Polling

`JobPoller` / `createJobPoller` on `@nrynss/chaaya/core` publish the same `JobProgress` shape `JobStream` does, for a backend that serves a state read and no stream. The caller supplies the read, the map from answer to progress, and the `isTerminal` hook. The interval backs off while the reading stays unchanged and resets on any change. Consecutive failures count toward an error budget before the watch fails. An overall timeout may bound the watch. The pause rule matches the stream loop through the same watcher. No request goes out while hidden or offline, hidden time never counts toward the timeout, and the watch reads at once on return.

## Upload

Three HTTP shapes, neither one a storage SDK:

- Chunked and resumable: `Uploader` on `@nrynss/chaaya/core`. An adapter implements `start` / `append` / `finish`. Keel's chunked protocol is one implementation.
- One-shot: `uploadBlob` and `uploadBlobWithProgress` on `@nrynss/chaaya/upload`. The whole body goes in one request. They cannot resume. A short file, or a presigned PUT, belongs here.
- Direct multipart: `uploadDirectBlob` and `uploadDirectMultipart` on `@nrynss/chaaya/direct-upload`. Parts travel as raw bodies straight to caller supplied URLs, with socket progress and per part retry. A large file on foreign URLs belongs here. See [upload.md](upload.md).

## Errors and auth

One typed client failure: `ApiError`. Envelope parsing is the adapter's job through `ApiErrorParser`. Core does not parse a body format. The optional target shape for adapters is `ChaayaError` in [errors.md](errors.md). Writing `frameMap` and `parseError` for a host that is not Keel is [adapters.md](adapters.md).

`GatePasscode` on `@nrynss/chaaya/auth` sends a passcode in a header and a cookie whose names the caller picks. See [auth.md](auth.md). On the server, the form-action helpers on `@nrynss/chaaya/sveltekit` turn an `ApiError` into SvelteKit's `fail()` and `error()` values with the same code. See [form-actions.md](form-actions.md).

## Audio

`@nrynss/chaaya/audio` covers the following.

- Microphone capture in compressed and PCM modes, started from a user gesture. Rate conversion and a WAV writer sit beside it.
- A recording session that moves one take from idle through recording, pause, and upload to done. See [recording-session.md](recording-session.md).
- Playback through one element, unlocked by the first gesture, with seeking and buffered spans. The element is any media element: a caller-owned `<video>` element, or an audio element the player creates. A caller supplied `resolveSource` recovers an expired signed URL. The player swaps in a fresh signature and restores the position and the play or pause state. A retry budget stops refusal loops and reports through the existing failure shapes.
- `PcmStreamPlayer`, which schedules arriving PCM blocks gaplessly and flushes cleanly.
- `ClipScheduler`, which previews timed audio clips against a media element clock through Web Audio. Clips decode once per key into a bounded cache, failed loads land in a skipped set nothing replaces, and the preview stays an approximation beside the measured server mix.
- Live levels, and waveform peaks computed directly or in a worker.

The player, the recorder, the stream player, the clip scheduler, and the live level import no framework. Each extends `Notifier` and notifies once per change, so a Svelte view wraps it in `reactive` from `@nrynss/chaaya/svelte`. The player notifies only on the element events that move its state, and starts no timer of its own.

## Transcript

`@nrynss/chaaya/transcript` holds timed words. `TranscriptEditor` cuts and reverts ranges. A mapping converts between the source timeline and the edited one. Waveform regions come from the cuts. `TranscriptFollower` binds the words to playback through any `TranscriptClock`. A player driving a caller owned audio or video element meets that contract, and `mediaClock` adapts a bare element. The binding reads the element clock and never starts its own timer. Every `TranscriptClock` offers `subscribe`, which hears each position change, and `TranscriptFollower.attach()` subscribes to it and returns the teardown; the clock from `mediaClock` listens to `timeupdate`, `seeking`, and `seeked`. `createTranscriptBridge` folds a timed-word stream into the editor's input. See [transcript-stream.md](transcript-stream.md).

## Timeline

`@nrynss/chaaya/timeline` maps seconds to pixels under zoom and scroll, with ruler ticks for a target spacing. Edit maths moves and resizes a segment against snap targets, inside bounds, above a minimum length, and clear of neighbours. `timelineHandle` turns any element into an edge or body handle with pointer drag, Escape to cancel, and arrow keys with coarse and fine steps. It draws nothing. `TimelineScale` imports no framework. It extends `Notifier` from `@nrynss/chaaya/core` and notifies once per change, so a Svelte view wraps it in `reactive` from `@nrynss/chaaya/svelte`.

The same geometry serves caller units through `createAxis`. An axis at 4 pixels per unit with origin 10 maps offset 13 to pixel 12. Zooming that axis by 2 about 13 keeps that pixel and moves the origin to 11.5. The origin, the anchor, and the visible range are in caller units. The density is in pixels per unit and the viewport width is in pixels.

## Still image capture

`@nrynss/chaaya/capture` opens the camera through `CameraSession`, with permission phases, lens switching, and an unmirrored grab on a caller supplied video element. `prepareImage` applies EXIF orientation so the pixels stand upright, scales the long side to a cap, and re-encodes without EXIF. One capture seam covers a live session, a file picker, and a native backend. The prepared blob enters the one-shot upload path unchanged.

## Share intake

`@nrynss/chaaya/share` normalises a share target launch into one payload. `readSharedPayload` reads title, text, and url params, pulls the first link out of the text when url is missing, and trims tracking params through a caller filter. `consumeShareLaunch` reads the payload once on the share route and replaces history so a reload shares nothing. A native seam emits the same shape, so one handler serves both.

## Priced action

`@nrynss/chaaya/priced` quotes a price, then runs once on confirm. `PricedAction` moves through idle, quoting, quoted, running, done, and failed. A second confirm while a run is in flight does nothing. Every attempt sends the quote id, so the backend dedupes on it. A refusal that carries a new quote returns to quoted at the new price, recognised through the adapter error parser. Money passes as integer minor units with an opaque denomination label. Chaaya validates nothing, computes nothing, and formats nothing.

A run refused for lack of balance ends in `insufficient`, read through the adapter's `parseInsufficientFunds`, not in `failed`. It keeps the quote, so a confirm after a top-up sends the same quote id unless the quote lapsed. `initialQuote` hands a kept quote back after a page left for a checkout.

## Credit wallet

`CreditWallet` on `@nrynss/chaaya/priced` holds a prepaid balance in the same `PriceAmount` shape. The adapter supplies the balance read and its map, so the wallet names no header and no route. An action made through `wallet.action` refreshes the balance after every run attempt, including a refusal. Reads land in the order they began, so a slow read never overwrites a newer balance. A refund the backend makes after the fact reaches `onChange` as a balance change on the next read, which the app starts with `refresh` when it learns of one or on its own cadence. The app decides what to say about it. A hosted checkout returns before the backend credits the payment. `consumeTopUpReturn` reads the reference once from a caller-named param and replaces history, as `consumeShareLaunch` does, so a reload does not wait again. `followTopUp` polls the balance through `JobPoller` until the adapter's `isCredited` sees the reference or a timeout passes, with the poller's backoff, error budget, and pause rule. It returns the teardown that stops the follow, and each answer notifies once. `PricedAction`, `CreditWallet`, and `ChunkUploader` are observables, so a Svelte view wraps each in `reactive`. The checkout itself, any payment provider SDK, what an action costs, and display stay with the app and its backend.

## Session guard

`SessionGuard` on `@nrynss/chaaya/guard` closes one live session exactly once when its page goes away. `attach()` returns a teardown that closes it.

## Keyboard shortcuts

`ShortcutRegistry` on `@nrynss/chaaya/shortcuts` holds bindings with a stable id, keys, a scope, a description, and a handler. The registry is the one source a help view reads. The dispatcher skips events from editable and interactive targets unless a binding opts in. `Mod` maps to Command on Apple platforms and Control elsewhere. A key matches by `event.key` with a `code` fallback for layout independence. Scopes nest, and a dialog scope shadows the page scope while it stays open. Registering an id twice in one scope throws at registration.

## Edit history

`EditHistory` on `@nrynss/chaaya/history` holds undoable entries as apply and invert pairs over plain data. A coalescing key merges consecutive entries, such as a drag or repeated nudges. A transaction groups several commands into one entry. Proposals wait in a separate list, and accepting one becomes one undoable entry. The sync layer sends pending edits in order with the parent revision through a caller supplied commit function. A conflict refusal pauses the queue and exposes the server head. The caller rebases or discards, and the history never silently overwrites. `doc`, `entries`, and `proposals` are replaced on change, never mutated, and `doc` is read-only to the caller: every change goes through `execute`.

## Theme and tokens

`@nrynss/chaaya/tokens` fixes the token role names and checks that a theme block defines every role. Each app supplies the values. `@nrynss/chaaya/theme` is the three-state mechanism (system, forced light, forced dark) with a head script that paints the stored mode before first paint.

## Testing

`@nrynss/chaaya/testing` holds a contrast gate, an accessibility gate, and protocol asserts. A consumer points the gates at its own stylesheet and container. An adapter author points the asserts at its frames, errors, and readings.

## Framework

Two framework bindings, Svelte 5 and React, and one for Blood compiled to WebAssembly. Svelte 5.7 is the floor for the Svelte binding, because it uses `createSubscriber`, and React 18 for the React one, because it uses `useSyncExternalStore`. The core runs on a framework-neutral change signal, `Notifier` on `@nrynss/chaaya/core`, and `@nrynss/chaaya/svelte` turns it into Svelte reactivity with `reactive` and `attach`. The stateful classes are on it: `TimelineScale`, `FrameLoop`, `createEventStream`, both `JobStream` classes, `JobPoller`, the audio classes, `ChunkUploader`, `PricedAction`, `CreditWallet`, `EditHistory`, `TranscriptEditor`, `TranscriptFollower`, `CameraSession`, `SessionGuard`, and the `theme` store. Their `attach()` returns the teardown. There is no Svelte 4 build. The SvelteKit helpers sit on their own export, with `@sveltejs/kit` as an optional peer, so Kit is not pulled into every import. The gate keeps the rest neutral: outside `src/lib/svelte` and `src/lib/sveltekit`, ESLint fails a Svelte or SvelteKit import and a `.svelte.ts` module, `tools/guards/framework-neutral.mjs` fails a rune, and a Vitest project with no Svelte plugin runs every test there. Only `./svelte` and `./sveltekit` carry the `svelte` export condition, and `svelte` and `bits-ui` are optional peers. `@nrynss/chaaya/react` is the second binding, with `useObservable` and `useAttached`, and `react` as an optional peer. It imports nothing from Svelte, and ESLint keeps React out of every other directory.

## Blood

`@nrynss/chaaya/blood` lets a Blood WebAssembly module drive the page. `loadBlood` loads it, and the result is an observable that holds the state the module computes. `observe` sends an observable's changes to an export. `send` sends what the user did. The answer carries the next state and named commands, which the app maps to handlers. `BloodError` tells a refusal, a trap, and a malformed answer apart, and a trapped module takes no more calls. The binding is for behaviour data, not for raw audio samples. It draws nothing, it names no command, and it does not include Blood's own UI host. It adds no dependency, and the app compiles its own module. The wire and a worked module are in [bindings.md](bindings.md).

## Out of scope

- WebSocket, native `EventSource`, and any non-fetch stream transport
- A generic backend client that invents routes, event names, or an error envelope
- A UI kit, CSS framework, or visual identity
- Primitives Bits UI already provides, such as dialogs, tooltips, menus, and popovers
- Routing, global state, and authentication screens
- Non-Svelte frameworks

Keel is one adapter on `@nrynss/chaaya/keel`. It is not the definition of the contracts above.
