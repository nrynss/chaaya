# Review: the Blood binding

Reviewed hash: `a7d4085559d63e993d7f55badbebc87429673f1c`, against `main`.
Worktree: `/home/nryn/work/chaaya-wt/issue-122-rev-r1`, detached.

This file records one agent's read of the change. It is not a maintainer approval. The reviewer did not write the change and edited no product code.

## Commands

| Command | Exit | Result |
|---|---|---|
| `git log -1` | 0 | The handed hash. |
| `npm ci` | 0 | |
| `./tools/check.sh`, first run | 1 | 680 unit tests passed. Chromium and Firefox passed 346. WebKit passed 162 and failed one, `audio-capture.spec.ts:443`. See the out of scope rows. Other probes ran on the host at the time. |
| `./tools/check.sh`, second run | 0 | 680 unit tests, 346 browser tests, and 163 WebKit tests passed. |
| Clean clone of the hash, `npm ci` | 0 | |
| Clean clone, `./tools/check.sh` with the browser leg | 0 | One run. The change edits no gate step, so the three run rule for a gate change does not apply. |
| `CHAAYA_SKIP_BROWSER=1 ./tools/check.sh` at `a02a068`, `fe02667`, `4b4ac9a` | 0, 0, 0 | Each earlier commit, in the clone, without the browser leg. |
| `tests/fixtures/blood/build.sh` in a copy, with Blood 0.0.23 | 0 | `BUILD.sha256` came out identical, both modules included. |
| `blood test` and `blood build` on the three documented Blood files alone | 0, 0 | The documented package compiles, and its test passes. |
| `tsc` over the documented page, with every exported type, against the packed tarball | 0 | Strict, `nodenext`, `skipLibCheck` off. The tarball holds no Blood fixture and no wasm file. |
| The documented Svelte and React lifetimes, run in jsdom against the real module | 0 | React ran in Strict Mode. Each sent once per change and stopped on unmount. |
| 51 mutations of `src/lib/blood`, each restored | | 35 killed, 16 survived. The survivors that break a documented promise are the last finding. |

The binding held under these attacks. Every buffer is freed on success, refusal, and a malformed answer. Nothing enters a trapped module. A real two gigabyte and a near four gigabyte input gave `memory`, and the module lived on. Growth, a forged answer, prototype command names, a lone surrogate, and a throwing `onError` all behaved as documented.

## Review questions

1. Did a Svelte 4 idiom slip in? No.
2. Does a module touch a browser global at import time? No. The server safety step passes with `./blood` in the exports map.
3. Does a component carry a visual value? No. The entry ships no component.
4. Does the change, its issue, or its pull request name a consumer? No. I read the change and the issue. I looked for no pull request.
5. Does any code, comment or test cite a planning file or a private note? No, and no reason was lost.
6. Does `docs/scope.md` still match what the change covers? Yes.
7. Was this review run on the handed hash, in a worktree of its own? Yes.

## Findings

| Severity | Where | What | Pin | Mutation |
|---|---|---|---|---|
| M | `src/lib/blood/app.ts:129-139` and `:185`, `docs/bindings.md:155-157` | A notification from a listener on `app` does not wait when `send` moved the state. `send` never marks a call as being applied, so the reading goes out inside the first listener. Later listeners never see the state that `send` produced. The docs say the reading waits. The existing test covers an observation as the outer call, not a `send`. | Pin A. The first listener reads `two` before it returns, and the second listener sees `two` twice and never `start`. | Hold `#draining` true around the `#step` in `send`, and restore it before `#drain()`. Pin A then passes with the existing tests. Removing that hold brings the defect back. |
| M | `src/lib/blood/instance.ts:159` | A response typed `application/wasm; charset=utf-8` does not load. The code strips the parameter and picks the streaming compiler, which accepts no parameter. The comment above it promises such a host still gets a module. | Pin B. Node rejects it with `unsupported MIME type`. A served page in Chromium and in Firefox rejects the same header from `compileStreaming`. | Compare the whole trimmed header instead. Putting `.split(";")[0]` back brings the defect back. |
| M | `src/lib/blood/app.ts:170`, `docs/bindings.md:136-139` | Two observations of one stream share its lifetime without saying so. Each calls `attach()`, and `FrameLoop` hands both the same teardown. Stopping one observation closes the stream for the other, for good and with no error. A stream the page attached itself ends the same way. The React binding shares one attachment for this reason. The docs give no warning. | Pin C. `connection` is `closed` while the second observation is still open. | Count users per target and run the teardown at the last one. Calling `target.attach?.()` per observation brings the defect back. If the fix is a documented limit, the pin asserts that limit. |
| M | `src/lib/blood/error.ts:38`, `src/lib/blood/app.ts:48`, `docs/bindings.md:179`, `README.md:140` | All four places promise a `BloodError` for every failure. A value, a reading, or an `initial` with no JSON form throws a plain `TypeError`, and so does a bad `attach()`. A cyclic value does too. A page that branches on `code` finds none. The tests assert the `TypeError`, so the tests and the docs disagree. | Pin D. `send("press", undefined)` throws something that is not a `BloodError`. | Throw a typed error from `encodeJson`, or name the exceptions in all four places. Restoring `throw new TypeError` in `wire.ts` `encodeJson` brings it back. |
| M | `src/lib/blood/app.ts:200-203`, `docs/bindings.md:150-175` | Commands can run out of the order of their calls, and a comment says they keep it. An observation's commands wait for a microtask, while a later `send` on the same stack runs its commands at once. A `load` then a `play` runs as `play` then `load`. A `send` from a state listener also runs its commands before those of the outer `send`. The order section mentions neither. | Pin E. The calls go out as 0, 1, 2 and the handlers run as 0, 2, 1. | Correct the comment and state both cases in the order section, or keep one queue. The claim `so commands keep the order of their calls` is the line that brings it back. |
| L | `src/lib/blood/app.ts:147` | `read` still runs after the teardown when the target is mid notification. A recording session walks a copy of its listeners, so an earlier listener that stops the observation does not stop this one. `read` runs against a torn down page, and what it throws reaches `onError`. | Pin F, on a real recording session. `read` runs for `recording` after `stop()`, and `onError` hears its error. | Return from `deliver` when `observation.open` is false. Pin F then passes. Removing that line brings it back. |
| L | `src/lib/blood/app.ts:36`, `docs/bindings.md:133-134` | An equal state can notify. The comparison is of JSON text, so the same fields in another order count as a change. An `initial` written in another order than the module's struct notifies once for nothing. | Pin G. `version` is 1 after an answer equal to `initial`. | Say that the comparison is of the JSON text, key order included, or compare the values. The bare claim is the line that brings it back. |
| L | `src/lib/blood/blood.test.ts` | Five promises in the docs have no test that holds them. A waiting reading is dropped at teardown. A teardown between two commands drops the second. The input is allocated at alignment 16. An answer past the start of the input is malformed. An answer one byte past the memory is malformed. The code is right today in all five. | Pin H. Five tests, all green on the reviewed hash. Each fails under its own mutation, and the 35 existing tests stay green under every one. | In turn: drop the `open` check in `#apply`. Move the `open` check in `#run` above its loop. Set `ALIGN` to 1. Reduce the overlap check in `wire.ts` to `at === input.at`. Reduce the bounds check to `at > memorySize`. |

## Pins

Each ran under Vitest against the tracked `studio.wasm`. `Dial` is a `Notifier` with a value `v` and a `set` that notifies. `open` is `loadBlood` on `studio.wasm` with the blank view as `initial`.

```ts
// Pin A
const app = await open(); const dial = new Dial("start")
app.observe(dial, "on_take", (d) => d.v)
const second: string[] = []; let inside = ""
app.subscribe(() => { if (app.state.take === "start") { dial.set("two"); inside = app.state.take } })
app.subscribe(() => second.push(app.state.take))
app.send("on_event", { name: "a", data: "b" })
expect(inside).toBe("start")     // "two"
expect(second[0]).toBe("start")  // "two"

// Pin B
await loadBlood(new Response(studio, { headers: { "content-type": "application/wasm; charset=utf-8" } }), options)

// Pin C, with fetch stubbed to stay pending
const s = createEventStream("http://x/e", { pauseWhenHidden: false })
const stop = app.observe(s, "on_take", () => undefined)
app.observe(s, "on_clip", () => undefined)
stop(); expect(s.connection).not.toBe("closed")

// Pin D
try { app.send("press", undefined) } catch (error) { expect(error).toBeInstanceOf(BloodError) }

// Pin E, with a handler c that pushes its data to seen
const cue = (data: string) => JSON.stringify({ commands: [{ name: "c", data }] })
const dial = new Dial(cue("0")); app.observe(dial, "probe_reply", (d) => d.v); await 0
dial.set(cue("1")); app.send("probe_reply", cue("2")); await 0
expect(seen).toEqual(["0", "1", "2"])  // 0, 2, 1

// Pin F, with a session whose capture port only flips a flag
let stop = () => {}
session.subscribe(() => stop())
stop = app.observe(session, "on_take", ({ phase }) => { reads.push(phase); if (phase !== "idle") throw new Error("gone"); return phase })
await session.start()
expect([reads, errors]).toEqual([["idle"], []])

// Pin G
const app = await open({ initial: { clip: "", take: "", line: "", events: 0 } })
app.send("on_take", ""); expect(app.version).toBe(0)

// Pin H, where spied() wraps blood_alloc, records [size, align, address], and returns the memory size
let stop = () => {}; stop = app.observe(dial, "on_take", (d) => d.v)  // dial starts at "one"
app.subscribe(() => { if (app.state.take === "two") { dial.set("three"); stop() } })
dial.set("two"); expect(app.state.take).toBe("two")

const both = '{"commands":[{"name":"a"},{"name":"b"}]}'  // the handler a calls stop
stop = app.observe(new Dial(both), "probe_reply", (d) => d.v); await 0; expect(seen).toEqual(["a"])

app.call("probe_echo", encode("x")); expect(allocs[0][1]).toBe(16)

const pad = (n: bigint) => String(n).padStart(20, "0")
app.call("probe_forge", encode(pad(0n))); const at = allocs.at(-1)![2]
expect(code(() => app.call("probe_forge", encode(pad((1n << 32n) | BigInt(at + 5)))))).toBe("malformed")

expect(code(() => app.call("probe_forge", encode(String((8n << 32n) | BigInt(size() - 7)))))).toBe("malformed")
```

## Out of scope

| Severity | Owning path | What | Pin |
|---|---|---|---|
| OUT_OF_SCOPE, M | `tests/playwright/audio-capture.spec.ts:443` | The shared context check failed once on WebKit. The state stayed empty after the click until the test timed out. The change touches neither the spec, its page, nor the audio library, and the next run passed. The host was running other probes. | The first gate run above. One failure in two runs of this worktree. |

## Judgement calls, not findings

- `app.state` starts as the caller's own `initial` object. A caller that mutates it sees the change, and the module does not. A `NaN` or a `Date` in `initial` also differs between the page and the module until the first answer.
- A `WebAssembly.Module` from another realm fails the `instanceof` check and gives a `load` error. Few pages hold one.
- `observe` on a module that already trapped still attaches the target. The error reaches `onError`, so the page can stop it.
- The documented page reads the newest event alone, so a stream primed with several events sends only the last.
- The version bump is a commit of its own ahead of the feature. It states its reason, and the commits read as coherent steps.

## Severity counts and verdict

C 0, H 0, M 5, L 3. OUT_OF_SCOPE 1.

Verdict: REMEDIATE.
