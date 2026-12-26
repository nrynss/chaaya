# Changelog

Changes that reach the published package. A release section names its tag.
Work merged since the last tag sits under Unreleased.

## 0.8.1 - 2026-12-26 (tag `v0.8.1`)

0.8.1 fixes capture and playback commands that overlap, PCM capture startup,
and source recovery. It also corrects the npm metadata. No declaration changes
shape. The only differences from `api/0.8.0/` are comments, on the package
root, `AudioRecorder` and `AudioPlayer`. `api/0.8.1/` is the frozen record for
this release.

### Fixed

- A PCM take on `AudioRecorder` runs its audio context before it loads the
  capture worklet. On WebKit for Linux, a context that started while the
  module loaded could hang the whole page, so the take stayed in
  `requesting` for good.
- A PCM take that ends while it starts, through `reset()` or a lost track,
  no longer wires audio nodes. Those nodes stayed connected on a supplied
  context, and they could replace the nodes of a newer take.
- `AudioPlayer` keeps a seek, a pause, or a play made while it swaps an
  expired source for a fresh one. The recovery used to put back the position
  and the play state it found at the failure.
- An old PCM take no longer ends a newer one. A `reset()` or a second `stop()`
  during a stop, then a `start()`, lost the new take its microphone within a
  second.
- A compressed take that was reset leaves no audio in the next take. A block
  that arrived after the reset used to open the next recording.
- A second `stop()` on `AudioRecorder` returns the promise of the first. Both
  resolve once the recording is ready. The first promise used to hang, and the
  second could resolve with no result.
- A compressed `stop()` waits for the recording when the device has just ended.
- `reset()` settles a pending `start()`, even while the browser still asks for
  the microphone.
- A take that `onChunk` resets no longer leaves a block behind in the count.
- A cancelled start or stop of a recording session no longer resets a newer
  take on the same capture port.
- `AudioPlayer` keeps its speed across a load, the first play, and a source
  recovery. The element used to fall back to its default speed.
- A source recovery stops when the same source is loaded again. It also yields
  to a listener that loads another source. The old recovery used to replace the
  new load.
- `play()` answers for the source that ends up playing. It used to answer false
  when a recovery then played the fresh source. So a play made during a
  recovery waits until that recovery ends. It waits for good when
  `resolveSource` never answers. A pause or another load frees it.
- A failure that no recovery repairs now pauses the element. Firefox used to
  play out what it had buffered while `playing` said false.
- A pause or another load that cuts a play short no longer sets
  `lastPlayError`. The play still answers false.
- A pause or a load right after a play wins. The play used to wait for the
  unlock and then start anyway. The first gesture still unlocks the element.
- `play()` with a new address loads it at once, before the unlock ends. So a
  `seek()` right after it holds, and a later `play()` without an address
  plays it. A refused unlock now leaves that address loaded.
- The first play keeps a seek made before it, and the unlock puts a loaded
  source back. The silent clip that unlocks the element used to drop both, and
  its events and its position used to reach the published state.
- A seek made before a source has its metadata no longer moves the source
  loaded after it.
- A clip that ended before its source needed a recovery comes back at its
  beginning, so the next play starts there.
- `play()` answers false at once on a source that failed for good. After a lost
  transfer it used to stay pending forever in Chromium and Firefox. Load the
  source again to retry it.
- A refused request for an address the caller put on its own element after
  `unlock()` reports `network` and can recover, as long as the player has no
  source yet. `AudioPlayer` used to check the silent clip in its place, so it
  reported `decode`.
- The upload client and the peaks worker client run in a browser without
  `Promise.withResolvers`, such as Safari before 17.4, Chrome before 119, and
  Firefox before 121.

### Changed

- The package description names the framework-neutral core and its Svelte 5,
  React, and Blood bindings. The manifest carries a `repository` field.
- Every README link to a file or a page in the repository is a full GitHub
  address, so it opens from the npm page. The page links went to routes that
  exist only in a running checkout.

## 0.8.0 - 2026-12-26 (tag `v0.8.0`)

0.8.0 adds a binding for apps written in Blood. The release is additive.
Every declaration in `api/0.7.0/` is unchanged. `api/0.8.0/` is the frozen
record for this release.

### Added

- `@nrynss/chaaya/blood`, a binding for an app written in Blood and compiled to
  WebAssembly. `loadBlood` loads the module and returns an observable that
  holds the state it computes. `observe` sends an observable's changes to an
  export, `send` sends what the user did, and `call` moves plain bytes. The
  answer carries the next state and named commands, which the app maps to
  handlers. Observations of one target share one attachment. `BloodError`
  carries a `code` for each failure of the module, its wire, or a command. A
  caller's own mistake is a `TypeError`. It adds no dependency.
- The wire and a compiled Blood example in `docs/bindings.md`.

## 0.7.0 - 2026-12-12 (tag `v0.7.0`)

0.7.0 adds bounded SSE event history and unit-independent timeline axis
geometry. Both changes are additive. `api/0.7.0/` is the frozen record for
this release.

### Added

- `maxEvents` on `createEventStream` options. Omit it to keep every accepted
  event. A positive limit keeps the last N accepted events. Zero keeps an
  empty list and still calls `onFrame` for each accepted event. A negative,
  fractional or unsafe limit throws `RangeError` at creation.
- Unit-independent axis geometry on `@nrynss/chaaya/timeline`. `createAxis`
  maps caller units such as document offsets to pixels under zoom and
  scroll. `unitsToPixels`, `pixelsToUnits`, `visibleAxisRange` and `zoomAxis`
  share the time scale helpers. The seconds API keeps its names, its shapes
  and its validation.

## 0.6.0 - 2026-11-04 (tag `v0.6.0`)

0.6.0 makes the core framework-neutral, with Svelte and React as bindings.
It is a breaking release. The migration guide is
[docs/migrating-0.6.md](docs/migrating-0.6.md).
`api/0.6.0/` is the frozen record for this release.

### Added

- `Notifier`, `Observable`, and `Listener` on `@nrynss/chaaya/core`. A
  stateful class keeps its fields private behind getters and calls
  `notify()` once per logical change. `subscribe(listener)` returns the
  unsubscribe, and `version` increments once per change, before listeners
  run. `subscribe` is bound to its instance, so it can be passed unbound. Notification is
  synchronous. A listener that throws does not stop the others, and its
  error is logged with `console.error`. Nothing is rethrown.
- `@nrynss/chaaya/svelte`, the Svelte 5 binding. `reactive(x)` makes the
  reads of an observable reactive in a template, an effect, or a
  `$derived`. `attach(x)` runs `x.attach()` in the calling effect and calls
  the teardown it returns when the effect is destroyed.
- `@nrynss/chaaya/react`, the React binding. `useObservable(x)` re-renders
  a component once per notification, through `useSyncExternalStore` with
  `x.version` as the snapshot, and returns `x`. `useAttached(x)` calls
  `x.attach()` after mount and runs its teardown on unmount. `react` is an
  optional peer, `^18.0.0 || ^19.0.0`. `useAttached` runs a teardown one
  microtask late, and a re-attach of the same target in that microtask
  cancels it. Strict Mode's unmount and remount in development therefore
  keep one live attachment, so a `FrameLoop`, `JobStream`,
  `createEventStream`, `JobPoller`, or `SessionGuard` survives it, and a
  guard sends no close during mount. Components that use the same target
  share one attachment, torn down after the last unmount. Core is unchanged.

- `docs/bindings.md` and the `/docs/bindings` page: the `Observable`
  contract, both bindings, and a binding for another framework in about 20
  lines. `docs/migrating-0.6.md`: every signature that changed since 0.5.

### Fixed

- `FrameLoop` and `JobPoller` (and so `JobStream`, `createEventStream`, and
  the keel job) ignore an `attach()` after they stop, and share the live
  watch on a second `attach()`. Before, a re-attach after a teardown leaked
  a visibility and network watch, and a second attach opened a second
  stream or poll. Either returned teardown closes the target.
- `EditHistory.entries` hands out frozen copies, so a kept snapshot no
  longer changes under its reader when a later undo, redo, or commit lands.

### Changed

- Only `./svelte` and `./sveltekit` carry the `svelte` export condition.
  Every other entry resolves through `default` alone, under any bundler.
  `svelte` and `bits-ui` are optional peers, as `@sveltejs/kit` already
  was, so a project that imports no binding installs no Svelte.

- `TimelineScale` on `@nrynss/chaaya/timeline` is an observable and imports
  no framework. `pixelsPerSecond` and `scrollSeconds` keep their names and
  types as getters and setters. A zoom notifies once. A write of the value
  already held does not notify. A Svelte view now wraps the scale:
  `reactive(new TimelineScale())`. Without the wrapper a read renders once
  and never updates.
- `FrameLoop`, `createEventStream`, the core and Keel `JobStream`, and
  `JobPoller` are observables and import no framework. Each notifies once
  per logical change. A kept frame notifies once, even when it also moves
  the cursor and ends the watch. A dropped frame that leaves the cursor
  alone notifies nothing. `events`, `frames`, and the Keel `events` are
  replaced, never mutated, and are typed `readonly`. Their state fields are
  read-only getters now. The wire behaviour, cursor, replay, reset, pause,
  and catch-up rules are unchanged.
- `attach()` on those classes takes no cleanup runner and returns its
  teardown. A Svelte component calls `attach(x)` from
  `@nrynss/chaaya/svelte` instead of `x.attach()`.
- The `svelte` peer range is `^5.7.0`, because the binding uses
  `createSubscriber` from `svelte/reactivity`.
- `AudioPlayer`, `AudioRecorder`, `ClipScheduler`, `PcmStreamPlayer`, and
  `LiveLevel` on `@nrynss/chaaya/audio` are observables and import no
  framework. A Svelte view wraps each one: `reactive(new AudioPlayer())`.
  Their state fields are read-only getters now; `AudioPlayer.rate` keeps
  its setter. List fields (`buffered`, `blocks`, `clips`, `skipped`,
  `chunks`) are readonly and replaced on change, never mutated.
  `AudioPlayer` notifies on the element events that already moved its
  state, and only when a value changed; it adds no timer. A load, a failed
  take, and a finished take each notify once. `LiveLevel` notifies once
  per sample. `ClipScheduler.attach()` returns its teardown. A wrapped
  object notifies for any field, so an effect that reads one re-runs on
  every notification, a recorder's per-block count and countdown included.
  An effect that must run once per state transition reads the field through
  `$derived`, which only passes on a changed value.
- `mediaClock(element)` gains `subscribe(listener)`, which hears the
  element's `timeupdate`, `seeking`, and `seeked` events. `TranscriptClock`
  gains an optional `subscribe`; `AudioPlayer` provides it.
- `ChunkUploader` on `@nrynss/chaaya/keel`, and
  `PricedAction` and `CreditWallet` on `@nrynss/chaaya/priced`, are
  observables and import no framework. A Svelte view wraps each one:
  `reactive(new PricedAction(...))`, and `reactive(wallet.action(...))` for
  an action the wallet makes. Their state fields are read-only getters now.
  Each logical change notifies once: an acknowledgement moves `stored`,
  `acknowledged`, and `pending` together, a failure lands `error` and
  `state` together, and a refresh that lands a new balance and `ready` notifies once. A run that
  settles notifies the wallet only through the refresh it starts.
- `CreditWallet.followTopUp(reference, options)` takes no cleanup runner and
  returns the teardown that stops the follow. Call it from `onMount` or an
  `$effect` and return the teardown, or call it in an event handler and
  keep the teardown. Each top-up answer notifies once. `Uploader` stays a
  plain interface.
- `EditHistory`, `TranscriptEditor`, `TranscriptFollower`, `CameraSession`,
  and `SessionGuard` are observables and import no framework. Their state
  fields are read-only getters, except `EditHistory.serverRevision` and
  `serverDoc` and `TranscriptEditor.reason`, which keep their setters. A
  Svelte view wraps each one: `reactive(new EditHistory(doc))`. Each method
  notifies once, and a no-op notifies nothing. A transaction notifies once,
  when its outermost frame closes. A flush notifies when it starts, on each
  commit answer, and when it ends.
- `EditHistory` replaces `doc`, `entries`, and `proposals` on change instead
  of mutating them, and `entries` and `proposals` are typed `readonly`. `doc`
  is read-only to the caller; change it through `execute`.
- `TranscriptClock.subscribe` is required. `mediaClock` and `AudioPlayer`
  already provide it; a custom clock adds it.
- `TranscriptFollower.follow()` is replaced by `attach()`, which subscribes
  to the clock and the editor, skips a cut the playhead enters or a cut
  made under it, and returns its teardown. Without a framework, nothing
  re-runs a follower that is not attached. The follower notifies only when
  `activeWord` changes. A Svelte component calls `attach(follower)` from
  `@nrynss/chaaya/svelte`.
- `SessionGuard.attach()` returns a teardown that closes the session, the
  same as `destroy()`. A second `attach()` returns the same teardown.
- The `theme` store on `@nrynss/chaaya/theme` is an observable with the
  same `mode`, `resolved`, and `set`. It still reads storage on first use,
  not on import. It notifies once per change of `mode` or `resolved`. A
  Svelte view reads it through `reactive(theme)`. The head script is
  unchanged.
