# Review: capture startup, npm metadata and the 0.8.1 release

Reviewed hash: `be33181d79fde08ee659e7a7acefc1558a5d8dd1`, against `origin/main`.
Worktree: `/home/nryn/work/chaaya-wt/issue-124-rev-r1`, detached.
Covers issues #124 and #125 and the release files, in one pull request by owner decision.

This file records one agent's read of the change. It is not a maintainer approval. The reviewer did not write the change and committed no product code.

## Commands

| Command | Exit | Result |
|---|---|---|
| `git log -1` | 0 | The handed hash. |
| `npm ci` | 0 | |
| `./tools/check.sh` with the browser leg | 0 | 709 unit tests. 348 browser tests on Chromium and Firefox. 164 on WebKit in the pinned image. |
| Clean clone of the hash, `npm ci`, then `./tools/check.sh` with the browser leg | 0, 0 | The same counts. One run, because the change edits no gate step. |
| `CHAAYA_SKIP_BROWSER=1 ./tools/check.sh` at `83a97aa`, `135500a`, `5a22b3b`, `e4c4ae1`, `3255c85`, `7aa3ca9` | 0 each | Every earlier commit, in the clone. |
| The shared context check, 300 repeats, build of `origin/main` | 1, 1 | Two runs. 23 and 10 failures. 32 of the 33 stayed in `requesting`. |
| The same check, build of the hash | 0, 0 | Two runs. No failure in 600. |
| 15 mutations of `recorder.ts` and `player.ts` against the audio unit tests, each restored | | 7 killed, 8 survived. Four of the survivors are the test finding below. |
| `npm pack`, compared with the published 0.8.0 tarball | 0 | Only the recorder, the player, the root module, `package.json` and `README.md` differ. |
| `cmp` of every public declaration in a fresh `dist` against `api/0.8.1` | 0 | Byte identical. |

The repeat runs used the pinned WebKit image with 3 CPUs and 12 workers, one after the other.

## What held

- **The cause.** The old build stays in `requesting`, so the click was heard and hydration is not the cause. Running the context first removes the failure under the same trigger. The exact step inside WebKit stays unproven, and the pull request says so.
- **The order.** Removing the first `resume()` fails the unit test on every run. It fails the browser test on WebKit in five runs of five. Chromium and Firefox pass that browser test either way, because their context already runs. The gate runs WebKit, so the test does its work there.
- **The supplied context.** I ran the old and the new recorder on a suspended context, a closed one, a refused `resume()`, and one that settles after a reset. The end states match in Chromium, Firefox and WebKit. The new code wires no source in the last three. A `resume()` that never settles holds both versions in `requesting`, and a reset frees the microphone. I ran nothing on iOS or on desktop Safari.
- **A second refused source.** A seek made before the metadata survives it in all three engines. One source raised one error in every engine I drove, so I report no double recovery.
- **The signed expiry check.** The old order did not fail in 60 natural runs here. Forcing the failure to land before recovery is on gives the same `Received: 50`. The new order passes under the same force.
- **The release.** The version agrees in `package.json`, the lockfile, the changelog and the README. Older records are untouched. `api/0.8.1` differs from `api/0.8.0` in one comment. The exports import and typecheck from the tarball. Every README file link names a tracked file.

## Review questions

1. Did a Svelte 4 idiom slip in? No.
2. Does a module touch a browser global at import time? No. The server safety step passes.
3. Does a component carry a visual value? No.
4. Does the change, its issue, or its pull request name a consumer? No.
5. Does any code, comment or test cite a planning file or a private note, or did stripping one lose the reason it carried? No.
6. Does `docs/scope.md` still match what the change covers? Yes. Its first line now matches the README.
7. Was this review run on the handed hash, in a worktree of its own? Yes.

## Findings

Rows one to eight are defects in the two classes this change edits. All eight also show on the build of `origin/main`, so none is a regression. They are listed because the owner wants every defect found here fixed before the release.

I tried a candidate fix for rows one to eight in the worktree and then dropped it. Except where a row says otherwise, each pin passes with it, and so do the 112 existing audio unit tests. The mutation column names the line whose removal from such a fix brings the defect back.

| Severity | Where | What | Pin | Mutation |
|---|---|---|---|---|
| C | `src/lib/audio/capture/recorder.ts:446-477` | An old PCM stop ends a newer take. `#stopPcm` waits up to one second for the flush, then calls `#release()` and publishes without checking the session. `stop()`, `reset()`, `start()` leads there, because the reset drops the message handler. So does a double `stop()` followed by `start()`. The new take loses its microphone within a second and ends as `stopped`. | Pin A. Fails in Chromium, Firefox and WebKit. | Read the session at the top of `#stopPcm` and return after the wait when it moved. Drop that return. |
| C | `src/lib/audio/capture/recorder.ts:340-345` | A compressed take that was reset leaks into the next one. `ondataavailable` is the only recorder handler with no session check, and the last block arrives after the reset. The next recording then opens with the discarded audio, as two WebM files joined. `ffprobe` reads 20 packets where a clean take holds 6. With no new take, an idle recorder reports one chunk. | Pin B. Fails in Chromium and Firefox. The WebKit image encodes no compressed take. | Return from the handler when `session !== this.#session`. Drop that line. |
| H | `src/lib/audio/capture/recorder.ts:295-306` | A second `stop()` breaks both callers. The state stays `recording` while a stop runs, so the second call replaces `#awaitStop`. The first promise never settles. In compressed mode the second resolves at once, while `result` is still null. A double click on a stop button does this. | Pin C. PCM fails in all three engines. Compressed fails in Chromium and Firefox. | Keep the pending promise and return it from a second `stop()`. Drop that return. |
| H | `src/lib/audio/playback/player.ts:203-206`, `:231`, `:339`, `:486` | Every load drops the playback speed. An element returns to `defaultPlaybackRate` when its source changes, and the player sets only `playbackRate`. A speed set before the first play is lost. After a recovery the element plays at 1 while `player.rate` still says 1.5. | Pin D. Fails in all three engines. | Set `element.defaultPlaybackRate` to the held rate before each source change. Drop that line. |
| H | `src/lib/audio/playback/player.ts:434`, `:470`, `:475-477` | A stale recovery takes over a source the caller loaded again. The checks compare the URL, so `load()` of the same URL looks like no change. The old recovery swaps the source, starts playback nobody asked for, and drops a newer seek. A stale failure can also publish on the new load. A listener that loads another source on the swap notification is overridden too. | Pin E. The reload fails in all three engines. The listener case fails in a unit test. | Compare `this.#interruption !== interruption` at each check, and again after the swap is published. Put the URL comparison back. |
| M | `src/lib/audio/playback/player.ts:267-275` | `play()` answers false for playback that then starts. It acts on the broken element, which refuses with `NotSupportedError`. The recovery then plays the fresh source. A plain `play(url)` of an expired source does the same. A page that shows a refusal on false shows it over playing media. | Pin F. Both cases fail in all three engines. A second candidate passed all but the plain `play(url)` in Firefox, so the fix needs care there. | Answer with the outcome of the running recovery. Return false at once again. |
| M | `src/lib/audio/playback/player.ts:503-505` | A pause or another load during the fresh play is recorded as a refusal. Both abort the pending `element.play()`, and the recovery writes `AbortError` to `lastPlayError`. After a load the refusal stands against a source nobody tried to play. | Pin G. Fails in all three engines. | Skip an `AbortError` in that catch. Write every error again. |
| M | `src/lib/audio/playback/player.ts:254-269` | A pause right after a play is lost. `play()` waits for `unlock()` even on an unlocked element, so `play()` then `pause()` in one handler pauses first and plays second. The media keeps playing. During a recovery the same order sets `resume` back to true. | Pin H. Fails in all three engines. | Count pauses, and return when the count moved during the unlock. Drop that check. |
| L | `src/lib/audio/capture/recorder.test.ts:177`, `src/lib/audio/playback/player.test.ts:107` | Four promises have no test. A lost track during startup wires nothing. A reset take wires nothing under a newer take. A context suspended during the module load runs again. A play asked during a recovery is kept. The changelog states three of them. The code is right today in all four. | Pin I. Four tests, green on the hash. | In turn: drop the state half of the guard at `recorder.ts:390`. Drop its session half. Drop `:406`. Drop `player.ts:267`. The 709 tests stay green under each. |
| L | `CHANGELOG.md:30`, and the pull request text | "Every README link is a full GitHub address" is false. The README also links to npm, to Bits UI and to its own section on adapters. | `grep -noE '\]\([^)]*\)' README.md \| grep -v github.com` prints four links. | Say that every link to a file or a page in the repository is a full GitHub address. The bare "Every README link" is the claim that brings it back. |

A fix for these rows needs its own changelog lines. If it edits a public comment, `api/0.8.1` no longer matches the build and must be made again before the tag.

## Pins

The browser pins ran in a real page that loads the two classes from a bundle, inside a real click. The page serves a 60 second tone with ranges at `/good`. `/expired` answers 403. `/held` never answers. `/flaky` answers its first read and refuses later ranges. `mic` is the generated microphone from the test support, on one shared context.

```ts
// Pin A
const take = new AudioRecorder({ mode: "pcm", context, autoStopSeconds: 0 })
await take.start(); await sleep(300)
void take.stop(); take.reset(); await take.start()   // or: void take.stop(); await take.stop(); await take.start()
await sleep(1500); expect(take.state).toBe("recording")   // "stopped"

// Pin B
const take = new AudioRecorder({ autoStopSeconds: 0 })
await take.start(); await sleep(800); take.reset(); await take.start()
expect(take.chunkCount).toBe(0)   // 1
await sleep(300); await take.stop()
// ffprobe -show_entries packet=pts_time counts 20 packets in Chromium and 57 in Firefox. A clean take holds 6 and 16.

// Pin C
let first = false
void take.stop().then(() => { first = true }); await take.stop()
expect(take.result).not.toBeNull()   // null, compressed mode
await sleep(500); expect(first).toBe(true)   // false

// Pin D
const player = new AudioPlayer({ element }); player.rate = 1.5
await player.play("/good"); await sleep(400); expect(element.playbackRate).toBe(1.5)   // 1
// With the resolver pending: player.rate = 1.5, then answer "/good".
// element.playbackRate is 1 and player.rate is 1.5.

// Pin E, with a resolver that waits for answer
void player.play("/expired"); while (!player.recoveries) await sleep(10)
player.load("/expired"); player.resolveSource = null; answer.resolve("/good"); await sleep(1500)
expect([player.source, player.playing]).toEqual(["/expired", false])   // "/good", true
// The listener case, on the fake element of player.test.ts
player.subscribe(() => { if (player.source === fresh) player.load(other) })
answer.resolve(fresh); await settled; expect(player.source).toBe(other); expect(element.src).toBe(other)   // src is fresh

// Pin F
player.resolveSource = () => "/good"
expect(await player.play("/expired")).toBe(true)   // false, and player.playing is true a second later
// The same with load("/expired"), then play() while the resolver waits.

// Pin G
player.resolveSource = () => "/held"
await player.play("/flaky"); player.seek(5000); while (player.source !== "/held") await sleep(5)
player.pause()   // or player.load("/good")
await sleep(500); expect(player.lastPlayError).toBeNull()   // AbortError

// Pin H, on an unlocked player with "/good" loaded
void player.play(); player.pause(); await sleep(500); expect(player.playing).toBe(false)   // true

// Pin I, on fakes that hold each addModule in loads and count sources and resumes
const lost = take.start(); await tick(); track.ended(); loads[0].resolve(); await lost
expect([take.state, sources]).toEqual(["failed", 0])

const old = take.start(); await tick(); take.reset(); const next = take.start(); await tick()
loads[0].resolve(); await old; expect(sources).toBe(0)
loads[1].resolve(); await next; expect([take.state, sources]).toEqual(["recording", 1])

const run = take.start(); await tick(); const before = resumes; loads[0].resolve(); await run
expect(resumes).toBe(before + 1)

player.pause(); element.fire("pause"); element.fire("error")   // code 2, resolver pending
await player.play(); const plays = element.plays; answer.resolve(fresh); await tick()
expect(element.plays - plays).toBe(1)
```

## Out of scope

None. Every defect found sits in a file this change edits, and each can be fixed here.

## Severity counts and verdict

C 2, H 3, M 3, L 2. OUT_OF_SCOPE 0.

The fix for #124 is sound, and #125 is done. The release should wait for the rows above, because npm keeps what it publishes.

Verdict: REMEDIATE.
