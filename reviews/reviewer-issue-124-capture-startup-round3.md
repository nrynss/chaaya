# Third review: capture startup, overlapping commands and the 0.8.1 release

Reviewed hash: `be512521c4c030d796b70dff916f833900af108e`, against `v0.8.0` (`49277c3`) and against the second review (`26af8c3`).
Worktree: `/home/nryn/work/chaaya-wt/issue-124-rev-r3`, detached.
Covers issues #124 and #125, the third set of recorder and player fixes, the browser checks and the release files.

This file records one agent's read of the change. It is not a maintainer approval. The reviewer did not write, review or remediate this change before, and committed no product code.

## Commands

| Command | Exit | Result |
|---|---|---|
| `git log -1` | 0 | The handed hash. |
| `npm ci` | 0 | |
| `./tools/check.sh` with the browser leg, once | 0 | 791 unit tests. 436 browser tests on Chromium and Firefox, 4 skipped. 200 on WebKit in the pinned image, 20 skipped. |
| The browser pins of both earlier reviews, on a bundle of the hash and one of `v0.8.0`, in three engines | | Every pin holds on the hash. The unit pins of both reviews were rerun through their mutations. |
| About 30 new scenarios, on both bundles, in three engines | | Two differ from 0.8.0 for the worse. They are the first finding. |
| 24 mutations of the recorder and the player on the audio unit tests | | 22 killed, one of them by a hang that ran into its limit. Of the two survivors, a tracked browser check covers one, which the author's log shows killed. The last finding is the other. |
| The upload check through a network drop, 20 repeats beside six busy loops, Chromium and Firefox | 0, 0 | 40 of 40 passed. |
| `cmp` of all 115 public declarations against `api/0.8.1` and `api/0.8.0` | | Byte identical to 0.8.1. Three files differ from 0.8.0, in comments only. |

The change edits no gate step, so the rule of three clean clone runs does not apply. I ran no clean clone.

## State of every prior finding

| Round | Severity | Finding | State | Evidence |
|---|---|---|---|---|
| 1 | C | An old PCM stop ends a newer take | Closed | Pin passes in three engines. Mutation killed. |
| 1 | C | A reset compressed take leaks into the next | Closed | No early chunk and one container head, in Chromium and Firefox. Mutation killed. |
| 1 | H | A second `stop()` breaks both callers | Closed | PCM in three engines, compressed in two. Mutation killed. |
| 1 | H | Every load drops the speed | Closed | Pin passes in three engines. Mutation killed. |
| 1 | H | A stale recovery takes over a new load | Closed | Pin passes in three engines. Both mutations killed. |
| 1 | M | `play()` answers false for playback that then starts | Closed | Both cases pass in three engines. |
| 1 | M | A pause or a load is recorded as a refusal | Closed | Pin passes in three engines. Mutation killed. |
| 1 | M | A pause right after a play is lost | Closed | Pin passes in three engines. Mutation killed. |
| 1 | L | Four promises have no test | Closed | The three recorder mutations are killed, and so is one on the first `resume()`. Without the wait for a recovery, the player tests hang. |
| 1 | L | The README claim | Closed | Only npm, Bits UI and two links inside the page lack a GitHub address. The changelog says so correctly. |
| 2 | H | The older of two plays wins | Closed | All eight cases pass in three engines. Moving the load behind the wait fails nine unit tests. |
| 2 | H | `stop()` throws without `Promise.withResolvers` | Closed | PCM in three engines, compressed in two. No library module uses the function now. |
| 2 | M | The first play is silent after the clip ended | Closed | Pin passes in three engines. Mutation killed. |
| 2 | M | A seek can cancel the first play | Closed | Shows 30, answers true and plays, in three engines. Mutation killed. |
| 2 | L | The changelog omits two changes | Closed | Both lines are there and true. |
| 2 | L | Four more promises have no test | Closed | All four mutations killed. |
| 2 | Out of scope, L | The upload check can lose its last marker | Closed | The page ends the take on the audio clock. 40 loaded repeats passed. |

## What held against 0.8.0

- **Addresses.** Relative and blob addresses, a second play of the same one, and an address that names its own start behave as before. A play costs one request, with the same count before and after the unlock.
- **Streams.** A stream without a length plays, plays again after the native controls, and comes back from a recovery.
- **The `currentTime = 0` on each swap.** It costs no request with `preload="none"`, and it overrides no start in the address. It stops an early seek from moving the next source.
- **Unlocks.** Repeated and parallel unlocks load the source once and keep it. A native pause, a native load, or a removal from the page loses the prime. The next play then works.
- **Listeners.** A listener that loads, plays, pauses at a mark, or chains a playlist gets the newest command. Two players that pause each other end as in 0.8.0.
- **The recorder.** A suspended, a closed and an owned context end as before. So do the automatic stop and a listener that starts a new take on `stopped`.
- **The peaks client and the upload store.** The same calls run in the same order. A transfer the browser refuses now rejects the promise and no longer throws from the call. An `await` sees no difference.

In WebKit for Linux, the promise of a play right after a pause and a seek often stays pending while the clip runs. A bare element did it 29 times in 60, the old player 19 and the new one 12. It is the engine.

## The rerun rule

The command check runs a sequence again when only the clock stands, or when its phase never came. I measured three things.

**The player adds no stall.** I replayed ended clips in WebKit.

| Host | Bare element | 0.8.0 | This hash |
|---|---|---|---|
| Idle | 0 of 550 | 0 of 550 | 1 of 550 |
| Nine pages at once on six CPUs | 25 of 660 | 31 of 660 | 31 of 660 |

WebKit also loses the `ended` event of a clip now and then: 3, 2 and 2 of 1,650. That is one source of a phase that never comes. Firefox under load starts a clip many seconds late, and the bare element is no faster than either player.

**The reruns are rare on an idle host.** 3,960 sequences in WebKit needed none. Under load the same number needed 13, and 12 of them were replays. With nine pages at once, Chromium needed 1 in 2,970. Firefox needed 12 before my time limit ended that run, 8 of them in one phase. Five calmer runs of that phase needed none.

**The rule can hide a fault of the player.** The second finding has the numbers. No fault I could find hides there today.

The excuse for a missing answer is sound in WebKit, as the figures above show. It also applies in Chromium and Firefox, where I did not measure a need for it.

## The mono signal

It hides an engine defect and no defect of the kit. A bare worklet, with no kit code, read a stereo stream in WebKit under load. In 6 of 25 takes the channels were 128 to 512 frames apart. With one channel it was 0 of 25, and on an idle host both were 0. The old signal had two equal channels, so it could not tell a mix from one channel either. A unit test still pins the mix.

## Review questions

1. Did a Svelte 4 idiom slip in? No.
2. Does a module touch a browser global at import time? No. The server safety step passes.
3. Does a component carry a visual value? No.
4. Does the change, its issue, or its pull request name a consumer? No.
5. Does any code, comment or test cite a planning file or a private note, or did stripping one lose the reason it carried? No.
6. Does `docs/scope.md` still match what the change covers? Yes.
7. Was this review run on the handed hash, in a worktree of its own? Yes.

## Findings

| Severity | Where | What | Pin | Mutation |
|---|---|---|---|---|
| L | `src/lib/audio/playback/player.ts:264`, `:489` | The player no longer drives media the caller attached to its own element after `unlock()`. With an address set on the element, `seek()` does nothing. With a `srcObject`, `playing` stays false, `currentTime` stays zero, and `pause()` leaves the media playing. 0.8.0 did all of it. The options type tells callers to hand sources to the player, in 0.8.0 too, so this is an L and not more. The changelog does not mention it. | Pin A. Both cases fail in Chromium, Firefox and WebKit, and pass on 0.8.0. | Return from `seek()` with no source only while the element holds the silent clip, and count no element with a `srcObject` as holding it. Both cases then pass in three engines. Undo either half. |
| L | `src/routes/tests/audio-takeover/commands.ts:252-266`, `:199` | The rerun hides an intermittent fault of the player, and nothing reports that a rerun happened. The comment says a fault of the player shows up in every run, and that holds only for a constant one. The rule covers all engines and phases, though its reason is WebKit replaying an ended clip. One in fifty is also a figure for a loaded host. | Pin B. A fault in one play of ten passes in 9 of 9 runs, over three engines. | Rerun only in WebKit and only in the two ended phases, and return the rerun count. Drop those limits. |
| L | `src/lib/audio/playback/player.ts:454` | One promise of the new code has no test. An address that names its own start keeps it when the first play comes before the metadata. The code is right today. | Pin C. Green on the hash and on 0.8.0 in three engines. | Drop `\|\| null`. The clip then starts at zero in Chromium and Firefox. The 194 audio unit tests and 49 playback browser tests on Chromium stay green. |

## Pins

The browser pins ran inside a real click, on a page that loads the classes from a bundle. `/good` is a 60 second tone with ranges.

```ts
// Pin A, on a video element e that player drives
await player.unlock()
e.src = URL.createObjectURL(await (await fetch("/good")).blob()); await e.play()
player.seek(30); await sleep(200)
expect(Math.floor(e.currentTime)).toBe(30)   // 0

await player.unlock()   // on a new element and player
e.srcObject = stream; await e.play(); await sleep(300)   // stream comes from an oscillator
expect(player.playing).toBe(true)   // false
player.pause(); await sleep(100); expect(e.paused).toBe(true)   // false

// Pin B, a stand-in for a clock that stops, after the play resolves in #start
if (Math.random() < 0.1) {
	const at = Math.floor(element.currentTime)
	Object.defineProperty(element, "currentTime", { configurable: true, get: () => at, set: () => undefined })
}

// Pin C
player.load("/good#t=10"); await player.play(); await sleep(300)
expect(Math.floor(e.currentTime)).toBe(10)   // 0 under the mutation
```

Pin B ran the whole command check on the unlocked phase, 110 sequences a run.

| Fault | Engine | Red runs | Reruns |
|---|---|---|---|
| The clock stops, 1 play in 20 | WebKit | 0 of 3 | 6 |
| The clock stops, 1 play in 10 | WebKit | 0 of 3 | 34 |
| The clock stops, 1 play in 10 | Chromium | 0 of 3 | 26 |
| The clock stops, 1 play in 10 | Firefox | 0 of 3 | 24 |
| The clock stops, 1 play in 5 | WebKit | 1 of 2 | 43 |
| No listeners on 1 element in 10 | WebKit | 0 of 2 | 34 |
| No listeners on 1 element in 10 | Chromium | 0 of 3 | 44 |
| No listeners on 1 element in 10 | Firefox | 1 of 3 | 33 |

A fault that stops the clock and also moves the position or an answer is not excused, and the check went red on one.

## Release

The version agrees in `package.json`, the lockfile, the changelog and the README. No declaration changes shape. Apart from the first finding, the changelog covers every difference from 0.8.0 that I could observe. The pull request text is true, and its test counts match my gate run.

## Not covered

- Safari on macOS or iOS, a real microphone, and a real device loss.
- The 300 repeats of the shared context check. I read the author's log of 300 passes on this hash and did not repeat them.
- Clean clone runs, and the gate on the ten earlier commits.
- The third finding's mutation against the browser checks in Firefox and WebKit.

## Out of scope

None.

## Severity counts and verdict

C 0, H 0, M 0, L 3. OUT_OF_SCOPE 0.

All sixteen prior findings and the earlier out of scope row are closed, with zero residue in C, H, M and L. The three new rows are small. One is behaviour outside the documented contract and two are about tests. They are open, and the protocol fixes every severity.

Verdict: REMEDIATE.
