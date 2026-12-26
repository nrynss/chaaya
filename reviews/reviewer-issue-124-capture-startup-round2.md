# Second review: capture startup, overlapping commands and the 0.8.1 release

Reviewed hash: `b42e7ccb90ef1b5c3496f6e59aa3047511d059fa`, against `origin/main` and against the first reviewed hash.
Worktree: `/home/nryn/work/chaaya-wt/issue-124-rev-r2`, detached.
Covers issues #124 and #125, the later recorder, player and session fixes, and the release files.

This file records one agent's read of the change. It is not a maintainer approval. The reviewer did not write, review or remediate this change before, and committed no product code.

## Commands

| Command | Exit | Result |
|---|---|---|
| `git log -1` | 0 | The handed hash. |
| `npm ci` | 0 | |
| `./tools/check.sh` with the browser leg | 0 | 771 unit tests. 388 browser tests on Chromium and Firefox. 182 on WebKit in the pinned image. |
| Clean clone of the hash, `npm ci`, `./tools/check.sh`, first run | 0, 1 | 771 and 387 passed. One upload check failed. See Out of scope. |
| The same clone, second run | 0 | 771, 388 and 182 passed. |
| The first review's browser pins, build of the hash | 0, 1 | All pass in Chromium and Firefox. In WebKit only the two compressed cases fail, because that image has no encoder. |
| The new pins below, build of the hash and build of `origin/main` | 1, 1 | The table below gives each result. |
| 54 mutations written by the remediator, rerun here | | 53 killed. One survived, and no pin of mine shows a defect behind it. |
| 22 mutations of my own on the audio unit tests | | 6 killed. 16 survived. The last finding names the ones that matter. |
| 40 random recorder command runs in each mode, in a real page | 0 | Every promise settled, no microphone stayed open. The old build leaves a stop pending. |
| 15,000 random player command runs on a fake element | | No promise hung. The wrong answers trace to the first finding. |
| `npm pack` against the published 0.8.0 tarball | 0 | Only the recorder, the player, the session, the root module, `package.json` and `README.md` differ. |
| `cmp` of all 115 public declarations against `api/0.8.1` | 0 | Byte identical. |

The new browser checks also ran four times each on Chromium and Firefox beside four busy loops. All 160 runs passed. An earlier attempt with eight repeats ran nothing, because the server did not start in time.

This change edits no gate step, so the rule of three clean clone runs in a row does not apply.

## State of every prior finding

| Prior severity | Finding | State | Evidence |
|---|---|---|---|
| C | An old PCM stop ends a newer take | Closed | Pin passes in three engines. Dropping the session check fails the unit tests. |
| C | A reset compressed take leaks into the next | Closed | One container head, and the same packet count as a clean take, in Chromium and Firefox. |
| H | A second `stop()` breaks both callers | Closed | PCM passes in three engines, compressed in two. |
| H | Every load drops the speed | Closed | Pin passes in three engines. |
| H | A stale recovery takes over a new load | Closed | Pin passes in three engines. The listener case passes in the unit tests. |
| M | `play()` answers false for playback that then starts | Closed | Both cases pass in three engines. The first finding below is a new cause of the same symptom. |
| M | A pause or a load is recorded as a refusal | Closed | Pin passes in three engines. |
| M | A pause right after a play is lost | Closed | Pin passes in three engines. |
| L | Four promises have no test | Closed | Each of the four mutations now fails a test. |
| L | The README claim | Closed | The changelog and the pull request text are now true on this point. |

## Judgement on the named behaviour changes

- **`play()` waits for the end of a recovery.** Right. The old answer was false for media that then played. A silent resolver holds the answer, and a pause or a load frees it. The declaration says so. The changelog does not.
- **A play cut short leaves `lastPlayError` alone.** Right, and documented in both places. The field names the latest refusal, and nobody refused that play.
- **`play()` is refused after a final failure.** Right. The old call stayed pending in Chromium and Firefox. In WebKit it answered true and nothing moved. The changelog says how to retry.
- **The element is paused after a final failure.** Right. The playback page already says both failures stop the element. Firefox used to play out its buffer while `playing` said false. The changelog omits it.
- **A caller's mute during the unlock is lost.** Accept. 0.8.0 does the same. The element is already muted then, so no event tells the player.
- **A direct seek between the swap and the metadata is overridden.** Accept. 0.8.0 does the same, and the options type tells callers to drive the player.

All of these fit a patch release once the findings below are fixed.

Two more points are judgement calls and not findings. After a recovery, `play()` with the first address loads that address again and starts at zero, as in 0.8.0. The line that clears `resume` when a play waits changes nothing a test can see.

## Review questions

1. Did a Svelte 4 idiom slip in? No.
2. Does a module touch a browser global at import time? No. The server safety step passes.
3. Does a component carry a visual value? No.
4. Does the change, its issue, or its pull request name a consumer? No.
5. Does any code, comment or test cite a planning file or a private note, or did stripping one lose the reason it carried? No.
6. Does `docs/scope.md` still match what the change covers? Yes.
7. Was this review run on the handed hash, in a worktree of its own? Yes.

## Findings

The first three are regressions against 0.8.0. I tried a candidate fix for the first four outside the tree and then dropped it. With it every pin below passes in every engine that can run it, and so do the 174 audio unit tests.

| Severity | Where | What | Pin | Mutation |
|---|---|---|---|---|
| H | `src/lib/audio/playback/player.ts:293-298` | The older of two plays wins. `play(address)` loads only after the unlock, and that load withdraws every play made meanwhile. So `play(a)` then `play(b)` plays `a`, and the second call answers false. `play(a)` twice answers false to the second caller while `a` plays, with no refusal to read. 0.8.0 plays `b`, and answers true both times. The window is the whole first unlock, 15 to 25 ms here in Firefox and WebKit. On an unlocked element it is the same turn of the event loop. The late load has two older symptoms. A `seek()` right after `play(address)` is lost. After `play(address)` then `pause()`, a plain `play()` starts the previous source. | Pin A. Fails in Chromium, Firefox and WebKit. The first two cases pass on 0.8.0. | Start the unlock, load at once, then read the intent. Move that load back behind the wait. |
| H | `src/lib/audio/capture/recorder.ts:319`, `src/lib/audio/playback/player.ts:312` | `stop()` throws where `Promise.withResolvers` does not exist, such as Safari before 17.4, Chrome before 119 and Firefox before 121. The state stays `recording`, the microphone stays on, and no recording arrives. 0.8.0 records there. Only the uploader and the peaks worker client used that function before, and no page states a browser floor. A lost take would be a C, but few users still run such a browser. | Pin B. Fails for PCM in three engines and for compressed in two. Passes on 0.8.0. | Build the promise with `new Promise` and keep its resolver. Put `Promise.withResolvers` back. |
| M | `src/lib/audio/playback/player.ts:448` | The first `player.play()` is silent after the user played the clip to its end with the element's own controls. The unlock holds the end position and puts it back, so the clip ends at once. `play()` still answers true. 0.8.0 plays from the start. | Pin C. Fails in Firefox and WebKit. Passes in Chromium, and in all three on 0.8.0. | Hold no position when `element.ended`. Drop that condition. |
| M | `src/lib/audio/playback/player.ts:268-270`, `:478-480`, `:527-533` | A seek can cancel the first play. When a recovery outlasts the unlock, the element still holds the silent clip, and the player treats it as the caller's media. A seek then moves the clip. Firefox and WebKit fire `ended`, the player reads that as a pause by the caller, and playback never starts. In all three engines `currentTime` shows almost zero in place of the seek. 0.8.0 shows the seek, and also never plays. | Pin D. The lost play fails in Firefox and WebKit. The position fails in all three. | Treat the clip as private until a real source replaces it, for events and for seeks. Limit that to the unlock again. |
| L | `CHANGELOG.md:38-55`, and the pull request text | The pull request says the changelog lists every fix a user can notice. It omits two changes. `play()` during a recovery now waits, for good when the resolver never answers. A final failure now pauses the element, which cuts off the buffered rest in Firefox. | `grep -niE "pauses" CHANGELOG.md` prints nothing, and `grep -n waits CHANGELOG.md` prints only the line on a compressed `stop()`. For Firefox, a source dropped in mid play stops at 1.38 s here and ran on from 1.41 s to 2.21 s on 0.8.0. | Add both lines. Remove either one. |
| L | `src/lib/audio/playback/player-takeover.test.ts` | Four promises of the new design have no test. A second error during a recovery starts no second one. The metadata releases the held position, so a later recovery returns to where playback was. A lost audio sink refuses no later play. An address given during a recovery still names that source after the swap. The code is right today in all four. | Pin E. Four tests, green on the hash. | In turn: drop `this.#recovery` from `:558`. Drop `:503`. Drop the `output` test at `:347`. Drop the comparison at `:295`. With all four applied, the 771 unit tests and 116 audio and transcript browser tests stay green. |

## Pins

The browser pins ran inside a real click, on a page that loads the classes from a bundle. `/good` is a 60 second tone with ranges. `/short` is a one second tone. `/expired` answers 403. `e` is an audio element with `preload` set to `metadata`, and `player` drives it.

```ts
// Pin A, each case on a new player, with and without an unlock before it
const a = player.play("/good-a"), b = player.play("/good-b")
expect([await b, e.src]).toEqual([true, "/good-b"])   // false, "/good-a"

const one = player.play("/good"), two = player.play("/good")
expect([await one, await two]).toEqual([true, true])   // true, false

void player.play("/good"); player.seek(30); await sleep(300)
expect(Math.floor(e.currentTime)).toBe(30)   // 0, also on 0.8.0

player.load("/good-b"); void player.play("/good-a"); player.pause(); await player.play()
expect(e.src).toBe("/good-a")   // "/good-b", also on 0.8.0

// Pin B, with "delete Promise.withResolvers" run before the bundle loads
const take = new AudioRecorder({ mode, context, autoStopSeconds: 0 })
await take.start(); await sleep(300); await take.stop()   // throws TypeError
expect([take.state, take.result !== null, track.readyState]).toEqual(["stopped", true, "ended"])
// "recording", false, "live"

// Pin C
player.load("/short"); await e.play(); while (!e.ended) await sleep(20)
await player.play(); await sleep(300)
expect(e.ended).toBe(false)   // true, and currentTime is 1

// Pin D, with a resolver that waits for answer
player.load("/expired"); while (!player.recoveries) await sleep(5)
const play = player.play(); await sleep(300); player.seek(30)
expect(player.currentTime).toBe(30)   // 0.000125
await sleep(300); answer.resolve("/good")
expect([await play, e.paused]).toEqual([true, false])   // false, true

// Pin E, on the fake element and the build helper of player-takeover.test.ts
await breakSource(); element.fail(3); element.deliver(); await settle()
expect([answers.length, player.recoveries, player.error]).toEqual([1, 1, null])

await breakSource(); player.seek(5); answers[0].resolve(OTHER); await settle()
element.fire("loadedmetadata"); element.currentTime = 40; element.fire("timeupdate")
element.fail(2); element.deliver(); await settle(); answers[1].resolve(FRESH); await settle()
element.fire("loadedmetadata"); expect(element.currentTime).toBe(40)

player.load(FIRST); await player.play(); element.deliver()
element.error = { code: 3, message: "OnMediaSinkAudioError" }; element.fire("error")
const real = element.play.bind(element); element.play = () => { element.error = null; return real() }
expect(await player.play()).toBe(true)

// On a locked element that holds its clip, with FIRST loaded and its recovery waiting:
const again = watch(player.play(FIRST)); answer.resolve(FRESH); await settle()
element.hold = false; element.start(); await settle()
expect([again.answer, player.source]).toEqual([true, FRESH])
```

## Release

The version agrees in `package.json`, the lockfile, the changelog and the README. Older records are untouched. The difference from `api/0.8.0` is comments only. The tarball holds the build, the licence, the README and the manifest, and no test. Every export resolves and typechecks from the tarball. Every README link to the repository names a tracked file. The tag `v0.8.1` does not exist yet, and npm still serves 0.8.0.

A fix that edits a public comment needs `api/0.8.1` made again before the tag.

## Out of scope

| Severity | Where | What | Pin | Owner |
|---|---|---|---|---|
| L | `src/routes/tests/audio-upload/+page.svelte:148`, `tests/playwright/audio-upload.spec.ts:229` | The check that streams a take through a network drop can lose its last marker on a busy host. The page ends the take on a wall clock timer, while the signal runs on the audio clock. The page uses the browser's own recorder and none of the code this change edits. | The first clean clone run. Expected 15 markers, received 14, in Chromium. Twenty repeats beside six busy loops failed once more, at `:176`, where no new bytes arrived while the network was down. | The audio upload check and its test page. |

## Severity counts and verdict

C 0, H 2, M 2, L 2. OUT_OF_SCOPE 1.

All ten prior findings are closed, with zero residue in C, H, M and L. The new ones stand against the remediation, and the first three are worse than what 0.8.0 does. npm keeps what it publishes, so they come first.

Verdict: REMEDIATE.
