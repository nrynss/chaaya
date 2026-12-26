# Chaaya

> **Chaaya** (ഛായ): likeness, shade.

A framework-neutral kit of behaviour, not looks, with Svelte 5, React, and
Blood bindings. Each app that uses it keeps its own visual identity. Chaaya supplies
the parts that are hard to get right and the same in every app.

Chaaya is a kit, not a backend SDK. A product's wire contract does not live in
the generic modules. Keel is one adapter, at `@nrynss/chaaya/keel`. An app that
is not Keel does not import it. Nothing in this package names a consumer app.

## Scope

- **Theme tokens.** A fixed set of role names and the three-state theme
  mechanism (system, forced light, forced dark). Each app supplies its own
  values.
- **Audio.** Microphone capture and playback with seeking. Live levels and
  waveform peaks.
- **Server-sent events.** A frame reader, a frame writer, and a reconnect
  schedule that keep whatever event name the server sent. `FrameLoop` is the
  only follow loop. `JobStream` maps that loop onto progress. `createEventStream`
  maps it onto named events. The writer emits a frame string. It does not
  build an HTTP response. The transport is fetch, not `EventSource`, and there
  is no WebSocket path.
- **API client.** One fetch wrapper. A failed response is a typed error. The
  caller supplies a parser when a backend has an error envelope. Timeout and
  network failures are generic.
- **Polling.** `JobPoller` publishes the same progress reading as
  `JobStream` for a backend that serves a state read and no stream.
- **Upload.** Chunked and resumable through an adapter's `Uploader`, or one
  shot with socket progress. A presigned PUT is a one-shot upload. Direct
  multipart sends parts straight to caller supplied URLs.
- **Recording and transcript.** A headless recording session, timed words
  with cuts, and a follower that binds words to playback.
- **Timeline.** Seconds to pixels under zoom and scroll, segment edits
  against snap targets, and keyboard operable handles.
- **Still capture and share intake.** A camera session, upright image
  preparation, and one payload from a share target launch.
- **Priced action and credit wallet.** Quote, confirm, and run once against
  the quote id. A wallet holds a prepaid balance, reads a refusal for lack
  of balance, and follows a top-up return until the backend credits it.
- **Shortcuts and history.** A shortcut registry a help view reads, and an
  edit history with undo, redo, and commit reconciliation.
- **SvelteKit.** Form-action mappers for typed errors, and an event-stream
  response for `+server.ts`.
- **Gates.** A contrast gate and an accessibility gate an app runs on itself.
- **No widget.** Core imports no stylesheet and no visual component. ESLint
  fails either import inside `src/lib/core`.

Accessible primitives such as dialogs and tooltips come from
[Bits UI](https://bits-ui.com), not from this package.

## Protocol scope

What the kit covers, and what it does not:

- **Streaming:** named SSE over `fetch`. Reader/writer in core. No WebSocket.
  No native `EventSource`.
- **Job loop:** `JobStream` for a job-shaped stream. `createEventStream` for
  arbitrary named events. Both sit on `FrameLoop`. `JobPoller` publishes the
  same reading by polling a state read.
- **Last-Event-ID:** sent on reconnect when the cursor is not 0. A server may
  ignore it and start from now.
- **Upload:** chunked `Uploader` (adapter), one-shot `uploadBlob`, and
  resumable direct multipart `uploadDirectMultipart` on caller supplied URLs.
- **Errors:** one typed `ApiError`. Envelope parsing is the adapter's
  (`ApiErrorParser`).
- **Framework:** none in the core. Every stateful class is an observable on
  `@nrynss/chaaya/core`. `@nrynss/chaaya/svelte` binds it to Svelte 5 and
  `@nrynss/chaaya/react` to React. `@nrynss/chaaya/blood` connects a Blood
  WebAssembly module to the same observables. See [docs/bindings.md](https://github.com/nrynss/chaaya/blob/main/docs/bindings.md).

The written page is [docs/scope.md](https://github.com/nrynss/chaaya/blob/main/docs/scope.md).

Published as `@nrynss/chaaya`.

## Exports

- `@nrynss/chaaya`: the package name.
- `@nrynss/chaaya/core`: the generic contracts. `ApiClient`, the parse
  helpers (`ok`, `fail`, `isRecord`, `decodeJson`) for adapter authors, the
  `SseFrame` reader and `formatNamedFrame` writer, `JobStream` and
  `createJobStream` with a required `frameMap`. `requestInit` carries
  auth. A reconnect sends `Last-Event-ID` when the last accepted id is
  not 0. An empty `id:` line resets that id. A frame with no id line
  leaves it. Also the `JobProgress` shape, `ChaayaError`, and the chunked
  `Uploader` interface. No backend envelope, event names, or upload
  protocol. One-shot upload is not `Uploader`. `JobPoller` and
  `createJobPoller` follow a job by polling and publish the same reading.
  `FrameLoop`, `JobStream`, `createEventStream`, and `JobPoller` are
  observables. `attach()` opens the watch and returns its teardown. A
  Svelte view uses `reactive` and `attach` from `@nrynss/chaaya/svelte`.
  `Notifier`, `Observable`, and `Listener` are the framework-neutral change
  signal: `subscribe(listener)` returns the unsubscribe, `version` counts
  changes, and a stateful class notifies once per logical change. A
  listener that throws is logged with `console.error`, and the others
  still run.
- `@nrynss/chaaya/tokens`: the fixed role names and a checker that reports a
  role a theme block leaves out.
- `@nrynss/chaaya/tokens/reference.css`: the reference stylesheet a new app
  copies.
- `@nrynss/chaaya/theme`: the three-state theme mechanism and the head
  script that paints the stored mode before first paint. The `theme`
  store is an observable; a Svelte view reads it through
  `reactive(theme)`.
- `@nrynss/chaaya/api`: the fetch client. Pass `parseError` to read a
  backend's envelope. Without a parser, a non-2xx body stays `http_error`.
  `createApi({ parseError })` sets that parser for every call.
- `@nrynss/chaaya/auth`: `GatePasscode` sends a caller-named header and cookie.
  It has no backend default names. `GateError` extends `ApiError`.
  `instanceof GateError` marks an auth refusal. `authCodes` is a plain list
  checked with `includes`, so a prototype key is not an auth code.
  `Set-Cookie` is read only where the runtime still exposes it (Node, undici).
  Browsers hide that header. The branch stays for callers that need it.
  Pass `jar: document` only in the browser. Omit it under SSR. Importing the
  module does not touch `document`. `apply({})` leaves `credentials` unset.
  Pass `credentials: "include"` to opt in. Keel's adapter is `keelGate` on
  `@nrynss/chaaya/keel`, and `src/lib/adapters/keel/gate.ts` is the reference
  shape. The adapter guide is [Writing an adapter](#writing-an-adapter).
- `@nrynss/chaaya/svelte`: the Svelte 5 binding. `reactive(x)` returns a
  proxy whose reads update a template, an effect, or a `$derived` when `x`
  notifies. `attach(x)` runs `x.attach()` in the calling component's effect
  and calls the teardown it returns when the component goes away. A read
  without `reactive` renders once and never updates. Needs Svelte `^5.7.0`.
  Every entry but the bindings imports no framework, so `svelte` is an
  optional peer that only this entry and `@nrynss/chaaya/sveltekit` need.
- `@nrynss/chaaya/react`: the React binding. `useObservable(x)` re-renders
  the component once per notification of `x` and returns `x`. It reads
  `x.version` through `useSyncExternalStore`, so nothing tears.
  `useAttached(x)` calls `x.attach()` after mount and runs the teardown a
  microtask after unmount, so Strict Mode's remount keeps one live
  attachment. Needs React 18 or later, an optional peer.
- `@nrynss/chaaya/blood`: the Blood binding. `loadBlood(source, options)`
  loads a Blood module compiled to WebAssembly and returns an observable that
  holds the state the module computes. `observe(target, name, read)` sends an
  observable's changes to an export, and one call serves a stream, a recording
  session, and a player. `send(name, value)` sends what the user did. The
  answer carries the next state and named commands, which the app maps to
  handlers. A failure of the module, its wire, or a command is a `BloodError`
  with a `code`. A caller's own mistake is a `TypeError`: a value with no JSON
  form, or an `attach()` that returns no teardown. Observations of one target
  share one attachment. A trapped module takes no more calls. It is for
  behaviour data, not raw audio samples. It adds no dependency.
- `@nrynss/chaaya/sveltekit`: form-action mappers for `ApiError`, and
  `createJobStreamResponse` for a `text/event-stream` `+server.ts`. Optional
  `@sveltejs/kit` peer.
- `@nrynss/chaaya/sse`: the shared frame splitter, named-event field parser,
  `formatNamedFrame` writer, reconnect schedule, and `FrameLoop`. Payloads are
  not interpreted. The writer emits a frame string. It does not build a
  response. `createEventStream` follows arbitrary named events on that loop.
  It is not a job client. Ids are assumed to strictly climb. A replay at or
  below the cursor is dropped. An empty `id:` line, or `id: 0`, on a kept
  event resets the cursor. A backend whose ids restart without that reset
  loses the new frames: they are dropped in silence. `Last-Event-ID` is sent
  only on reconnect, and only when that cursor is not 0. Comment frames set
  `lastComment` and do not call `onFrame`. The first connect does not send
  `Last-Event-ID`.
- `@nrynss/chaaya/upload`: `uploadBlob` (fetch, one progress call after
  settle) and `uploadBlobWithProgress` (XMLHttpRequest, socket progress).
  Neither is on `@nrynss/chaaya/core`. `credentials` is one option.
  XMLHttpRequest maps `"include"` to `withCredentials`, which only affects
  cross-origin requests. `credentials: "omit"` and `formData: false` are the
  presigned PUT. `maxBytes` applies to a blob. On `FormData` it throws unless
  you pass `size`. This is not `Uploader` and it is not audio-specific.
- `@nrynss/chaaya/direct-upload`: `uploadDirectBlob` PUTs one raw body to a
  caller supplied URL with socket progress. `uploadDirectMultipart` sends
  the parts of a large file the same way, with per part retry and resume.
- `@nrynss/chaaya/audio`: microphone capture in compressed and PCM modes,
  playback through one media element, audio or video, unlocked by the first
  gesture, the PcmStreamPlayer for arriving blocks, and live levels and
  waveform peaks. Capture adds the resampleLinear and resampleChunks rate
  conversion and the encodeWav file writer. The player, recorder, stream
  player, clip scheduler, and live level are observables; a Svelte view
  reads one through `reactive(new AudioPlayer())`.
- `@nrynss/chaaya/guard`: the SessionGuard that closes one live session
  exactly once when its page goes away. `attach()` returns a teardown that
  closes it.
- `@nrynss/chaaya/transcript`: timed words, the TranscriptEditor that cuts and
  reverts ranges over them, the mapping between the source and edited
  timelines, the waveform regions derived from the cuts, and the
  TranscriptFollower that binds the words to playback. The editor and the
  follower are observables. `follower.attach()` subscribes to the clock and
  returns its teardown.
- `@nrynss/chaaya/timeline`: seconds and caller units to pixels under zoom and scroll with
  ruler ticks, segment move and resize against snap targets, and the handle
  that turns any element into a keyboard operable edge or body control. `TimelineScale` is an observable with no framework import. A Svelte
  view reads it through `reactive(new TimelineScale())`.
- `@nrynss/chaaya/capture`: `CameraSession` with permission phases and lens
  switching, `prepareImage` that stands pixels upright and drops EXIF, and
  one capture seam over a live session, a file picker, and a native backend.
  `CameraSession` is an observable.
- `@nrynss/chaaya/share`: `readSharedPayload` and `consumeShareLaunch`, which
  read a share target launch once into one payload and clean the address bar.
- `@nrynss/chaaya/priced`: `PricedAction`, which quotes, confirms, and runs
  once against the quote id. Money is integer minor units with an opaque
  label. Chaaya formats nothing. A refusal for lack of balance ends in
  `insufficient` and keeps the quote. `CreditWallet` holds the balance and
  refreshes it after every run of an action it made. `consumeTopUpReturn`
  reads a checkout return once, and `followTopUp` polls the balance through
  `JobPoller` until the top-up is credited or a timeout passes, and returns
  its teardown. The adapter supplies every backend call, so no header and no
  route are named. Both classes are observables; a Svelte view reads them
  through `reactive`.
- `@nrynss/chaaya/shortcuts`: `ShortcutRegistry` and `ShortcutDispatcher`.
  The registry is the one source a help view reads.
- `@nrynss/chaaya/history`: `EditHistory`, with undo and redo over apply and
  invert pairs, proposals, and commit reconciliation through a caller
  supplied commit function. `EditHistory` is an observable; `doc` is
  read-only, and every change goes through `execute`.
- `@nrynss/chaaya/testing`: a contrast gate and an accessibility gate a
  consumer points at its own stylesheet and container, plus protocol asserts
  an adapter author points at its frames, errors, and readings.
- `@nrynss/chaaya/keel`: the Keel adapter, checked against Keel `v0.4.0`.
  It holds the error envelope, job event parser, `keelFrameMap`, a
  pre-wired `JobStream` wrapping core with `keelFrameMap`, and the chunked
  upload protocol. The follow loop stays in core. Its `api` is the generic
  client with Keel's envelope parser already set. It is one adapter, not the
  contract. See [Writing an adapter](#writing-an-adapter).

## Writing an adapter

Core stays backend-agnostic. An adapter supplies `JobStreamOptions.frameMap`
and an `ApiErrorParser` (`parseError` on `createApi`). Optional hooks are
`shouldAccept`, `fetchState`, `prepareState`, `isTerminal`, and `requestInit`.
`ok`, `fail`, `isRecord`, and `decodeJson` are the decoder primitives. The
worked example that does not import Keel is
[docs/adapters.md](https://github.com/nrynss/chaaya/blob/main/docs/adapters.md). `keelFrameMap` and `keelErrorParser` are
the same hooks aimed at Keel. `keelGate` in `src/lib/adapters/keel/gate.ts` is
the passcode shape. Copy that, do not import it, when the backend is not Keel.

## Docs

The routes under `/docs` show each export with a working example. Every page
is styled only by the reference stylesheet, so the behaviour shows without
suggesting a look. Run `npm run dev` in a checkout to open them. Each link
below goes to the source of a page, or to a written guide.

- [scope](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/scope/+page.svelte): what Chaaya covers (SSE over fetch, upload shapes) and what it does not.
- [bindings](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/bindings/+page.svelte): the `Observable` contract, the Svelte, React, and
  Blood bindings, and how to write one for another framework. The written page is
  [docs/bindings.md](https://github.com/nrynss/chaaya/blob/main/docs/bindings.md).
- [Migrating from 0.5 to 0.6](https://github.com/nrynss/chaaya/blob/main/docs/migrating-0.6.md): wrap every instance in
  `reactive`, take the teardown `attach()` returns, and the other 0.6 breaks.
- [tokens](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/tokens/+page.svelte): the fixed role names and a checker that reports a
  role a theme block leaves out.
- [theme](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/theme/+page.svelte): the three-state theme mechanism and the head script
  that paints the stored mode before first paint.
- [api](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/api/+page.svelte): the fetch client. The example passes the Keel error parser.
- [auth](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/auth/+page.svelte): a passcode on a caller-named header, and how `keelGate`
  is the adapter for one backend. The route matches the `@nrynss/chaaya/auth` export.
- [adapters](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/adapters/+page.svelte): how to write `frameMap` and `parseError` without
  importing Keel. The copy-pasteable example is `docs/examples/plain-adapter.ts`.
- [form-actions](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/form-actions/+page.svelte): map `ApiError` into SvelteKit `fail` /
  `error` data via the shared `readApiError` path.
- [job stream response](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/job-stream-response/+page.svelte): `createJobStreamResponse` for a
  SvelteKit `+server.ts`.
- [upload](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/upload/+page.svelte): one-shot `uploadBlob` beside the chunked `Uploader`.
- [job progress](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/job-progress/+page.svelte): how any pipeline maps stages and counters
  onto `JobProgress`, and how `JobStream` applies a frame map. The follow
  loop stays in core.
- [SSE snapshot recovery](https://github.com/nrynss/chaaya/blob/main/docs/sse-recovery.md): recover after a broker restart
  or replay gap, buffer live changes, and ignore superseded snapshot reads.
- errors: `ChaayaError` from `@nrynss/chaaya/core` is the shape adapter authors
  can aim at. It has `code`, `message`, and optional `retryable` and `detail`.
  Core does not parse an envelope.
- [wire](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/wire/+page.svelte): the Keel adapter's error envelope and job event parsers.
- [job](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/job/+page.svelte): the Keel job stream.
- [recording session](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/recording-session/+page.svelte): headless capture-to-upload session state.
- [audio capture](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/audio-capture/+page.svelte): microphone capture in compressed and
  PCM modes, recorded from a generated signal.
- [still capture](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/still-capture/+page.svelte): a camera session and upright image
  preparation.
- [share intake](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/share-intake/+page.svelte): one payload from a share target launch.
- [priced action](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/priced-action/+page.svelte): quote, confirm, and run once.
- [credit wallet](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/credit-wallet/+page.svelte): a live balance, a refusal for lack
  of balance, and a top-up return followed until the credit lands.
- [audio upload](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/audio-upload/+page.svelte): Keel's chunked upload, streamed to the
  route beside the page.
- [audio playback](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/audio-playback/+page.svelte): playback through one element
  unlocked by the first gesture, with seeking.
- [video playback](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/video-playback/+page.svelte): video through the same player,
  driven through an element the caller owns.
- [audio stream](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/audio-stream/+page.svelte): the PcmStreamPlayer that schedules
  arriving blocks gaplessly on a supplied context, with a flush that cuts
  cleanly.
- [clip preview](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/clip-preview/+page.svelte): timed clips previewed against a media
  element clock.
- [audio levels](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/audio-levels/+page.svelte): live levels read from a generated tone.
- [audio peaks](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/audio-peaks/+page.svelte): waveform peaks computed directly and in
  a worker, with agreement between the two.
- [session guard](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/session-guard/+page.svelte): the guard that closes one live
  session exactly once when its page goes away.
- [transcript](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/transcript/+page.svelte): timed words, the editor that cuts and
  reverts ranges, the regions drawn from the cuts, and the follower that
  binds the words to playback.
- [transcript video](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/transcript-video/+page.svelte): the follower bound to a video
  element's clock.
- [shortcuts](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/shortcuts/+page.svelte): the registry and the help view it feeds.
- [history](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/history/+page.svelte): undo, redo, proposals, and commit
  reconciliation.
- [transcript stream](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/transcript-stream/+page.svelte): fold timed-word SSE frames into the transcript editor list.
- [timeline](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/timeline/+page.svelte): geometry under zoom and scroll, segment edits
  against snap targets, and handles that move by pointer and by keyboard.
- [testing](https://github.com/nrynss/chaaya/blob/main/src/routes/docs/testing/+page.svelte): the contrast gate and the accessibility gate run
  against the page itself, and the protocol asserts run against sample frames.

## Migration from 0.2.4 to 0.3.0

This split was breaking in `0.3.0`. Generic paths no longer speak Keel.

| 0.2.4 | 0.3.0 |
| --- | --- |
| `@nrynss/chaaya/wire` | `@nrynss/chaaya/keel` |
| `@nrynss/chaaya/job` | `@nrynss/chaaya/keel` |
| Chunked upload helpers on `@nrynss/chaaya/audio` | `@nrynss/chaaya/keel` |
| `api()` parses `{ error: { code, message, detail } }` | Import `api` from `@nrynss/chaaya/keel`, or pass `parseError: keelErrorParser` |

`timeout` and `network` are unchanged. A body the parser does not recognise
is still `http_error`.

Progress readings merge instead of replacing. On 0.2.4 a progress frame or a
snapshot that omitted `stage`, `current`, or `total` cleared that published
field. On 0.3.0 `mergeProgress` keeps the last value when the new reading
leaves the field out. A Keel stage-only progress frame is one case. A `done`
snapshot that omits the counter and the stage is another.

## Status

Published on [npm](https://www.npmjs.com/package/@nrynss/chaaya) as
`@nrynss/chaaya`. The current release is `0.8.0`, matching the frozen
`api/0.8.0/` record and tag `v0.8.0`.

```sh
npm install @nrynss/chaaya
```

## Releases

`api/<version>/` is the frozen public declarations for a version that has
been tagged. It is history, not a copy that every pull request refreshes.
`api/0.1.0` through `api/0.8.0` stay. Nothing in those directories is
rewritten.

`api/0.8.0/` is the freeze for this release. The gate diffs `dist` against
that record. It fails if a published record changes, and it fails if
`package.json` is not strictly newer than every frozen record. The packed
tarball is still typechecked. A record that exists must match the build,
and a non-breaking bump must keep the previous record's public files and
exports. Before `1.0.0` a minor bump may remove declarations (`0.2.4` to
`0.3.0`). A patch may not. From `1.0.0` only a major bump may remove them.

The next freeze needs a package bump first. `tools/freeze-api.sh` refuses
to overwrite `api/0.8.0/`. To add public declarations after a release,
move `package.json` (and the lockfile root versions) to the next version
with no record yet. The gate then defers the byte diff until that version
is frozen.

Freeze at the tag, from a clean tree, after the gate has passed:

```sh
./tools/check.sh
./tools/freeze-api.sh
git add api/<version>
git commit -m "Freeze the <version> declarations"
git tag -a v<version> -m "<version>"
```

`tools/freeze-api.sh` copies the public `.d.ts` files out of `dist`. It
does not commit and it does not tag. Tagging before that commit would point
the tag at a tree with no snapshot.

A tag push runs CI again on the tagged commit. Confirm that run is green
before you publish.

## License

Apache-2.0. See [LICENSE](https://github.com/nrynss/chaaya/blob/main/LICENSE).
