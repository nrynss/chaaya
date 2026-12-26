# Fourth review: caller media, the rerun bound and the 0.8.1 release

Reviewed hash: `0813d16d596d8c5b677f2ad3238be7d05e61d4d3`. The subject is its difference from the third review (`c66b817`), compared with `v0.8.0` (`49277c3`).
Worktree: `/home/nryn/work/chaaya-wt/issue-124-rev-r4`, detached.
Covers issues #124 and #125. The code up to `be51252` had a full review before, so this one is scoped to the three commits after it.

This file records one agent's read of the change. It is not a maintainer approval. The reviewer did not write, review or remediate this change before, and committed no product code.

## Commands

| Command | Exit | Result |
|---|---|---|
| `git log -1` | 0 | The handed hash. |
| `npm ci` | 0 | |
| `./tools/check.sh` with the browser leg, first run | 1 | 795 unit tests passed. One browser test failed in Firefox, 443 passed, 4 skipped. The WebKit leg never ran. The out of scope row describes the failure. |
| The same, second run | 0 | 795 unit tests. 444 browser tests on Chromium and Firefox, 4 skipped. 204 on WebKit in the pinned image, 20 skipped. |
| 20 scenarios on bundles of `v0.8.0`, `be51252` and this hash, in three engines | | Two findings below. |
| 24 mutations from the earlier rounds on the audio unit tests | | 23 killed, one of them by a hang that ran into its limit. The survivor is the swap to position zero. The third review saw it survive too, and names the browser check that covers it. |
| The four mutations of this diff on the audio unit tests | | All killed. |
| `cmp` of all 115 frozen declarations against the build | | Byte identical. Three files differ from 0.8.0, in comments only. |

The machine was busy with other work during both gate runs. The change edits no gate step, so I ran no clean clone.

The author's gate log began nine minutes after this commit. It ends with exit 0 and has every step. Its counts are 795, 444 and 204. The log does not name the hash. I read the times, the counts and the clean tree as the evidence.

## State of every prior finding

| Round | Severity | Finding | State | Evidence |
|---|---|---|---|---|
| 3 | L | Media the caller attached is not driven | Closed as reported | Pin A passes in three engines. Undoing either half fails unit tests. The first finding below is a new gap beside it. |
| 3 | L | The rerun hides an intermittent fault | Closed | Pin B is red in every run, see below. |
| 3 | L | No test for an address that names its start | Closed | Pin C reads 10 in three engines. Dropping the null fails one unit test. |
| 1, 2 | C, H, M, L | All sixteen, and the earlier out of scope row | Still closed | Their mutations are killed on this hash. The unit and browser tests are green. The diff only adds tests, and it changes none of the older pins. |

Zero residue in C, H, M and L for the findings of all three rounds as they were reported.

## The player

I compared these with 0.8.0 in three engines.

- **An empty address.** With `src = ""` all three engines return the page address, not an empty string. The page answers, so the failure is `decode`, as in 0.8.0. No recovery runs. Removing the attribute fires no error in either version.
- **An element that holds only the clip.** A seek does nothing. Neither does a number that is not finite, where 0.8.0 threw in Chromium and Firefox.
- **A refused unlock, then a broken address.** It reports `network`. 0.8.0 said `decode`. The next play works.
- **A broken address set during the unlock.** It reports `network`, or recovers when a resolver exists.
- **A recovery from a caller address.** The resolver runs once, the element gets the fresh address, and `source` publishes it. A failure in mid play did the same in 0.8.0.
- **A file that is no audio.** It reports `decode` and asks no resolver, as before.
- **A stream set during an unlock, a load or a recovery.** This diff changes no outcome of a recovery against `be51252`. A stream set and cleared during the unlock leaves a player that plays the next source.
- **A stream cleared later.** The next load and seek work. The published position is the first finding.

## The rerun rule

Reruns need WebKit and one of the two ended phases. Elsewhere the list of spare elements is empty and the bound is zero. The page counts each rerun, and the spec asserts the count.

I built the site with a clock that stops in one play of ten.

| Engine | Phase | Red runs | Reruns |
|---|---|---|---|
| WebKit | ended | 5 of 5 | 12 each |
| WebKit | locked end | 5 of 5 | 8 to 12 |
| WebKit | unlocked | 5 of 5 | 0 |
| Chromium | ended, unlocked | 4 of 4 | 0 |
| Firefox | ended, unlocked | 4 of 4 | 0 |

The unchanged site passed five runs of all nine phases in WebKit. It used 0 to 3 reruns in the ended phase and none elsewhere. The author's log of the same fault shows one green run of five in the locked end phase, so a miss there is possible. The comment claims no certainty.

The longer waits weaken nothing. A state that never comes right is still red, only later. The two phases that may rerun keep the shorter limit. The excuse for a missing answer now holds in WebKit alone.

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
| L | `src/lib/audio/playback/player.ts:493`, `:502` | After the caller clears its stream with `srcObject = null`, `currentTime` keeps the last position of the stream until the next load. The element is at zero. It holds the clip again, so the player ignores the event that says so. 0.8.0 published zero in Chromium and WebKit. In Firefox both versions keep the old value. | Pin D. Fails in Chromium and WebKit, and passes there on 0.8.0. | Read the clock from the element also while it holds the clip, when there is no source, no unlock and no recovery. Pin D then passes in both engines. Undo that. |
| L | `CHANGELOG.md:68`, `src/lib/audio/playback/player.ts:564` | The changelog says a refused address the caller set after `unlock()` reports `network` and can recover. That holds only while the player has no source. After any `load()`, or after one recovery, it reports `decode` and asks no resolver. The player then checks its own source instead of the address that failed. The outcome equals 0.8.0, so the claim is what is wrong. | Pin E. The first case recovers. The other two report `decode`, in three engines. | Keep the address the player last set, and check the element's own when it differs. All three cases then recover. Undo that. Naming the limit in the changelog and the comment would also close it. |

I tried both fixes together on a scratch copy and reverted them. Pin A stayed green in three engines.

## Pins

They ran inside a real click, on a page that loads the class from a bundle. `/good` is a 60 second tone. `/expired` answers 403.

```ts
// Pin D
await player.unlock()
e.srcObject = stream; await e.play(); await sleep(1500)   // stream comes from an oscillator
player.pause(); await sleep(200)
e.srcObject = null; await sleep(2000)
expect(player.currentTime).toBe(e.currentTime)   // 1.5, not 0

// Pin E, on a new player each time, whose resolveSource answers /good
await player.unlock()
// case one: nothing more
// case two: player.load("/good"), then wait for the metadata
// case three: e.src = "/expired", then wait for the recovery
e.src = "/expired"; await sleep(900)
expect(player.error).toBe(null)   // decode in cases two and three
```

| Pin | Chromium | Firefox | WebKit |
|---|---|---|---|
| D, 0.8.0 | 0 | 1.5 | 0 |
| D, this hash | 1.5 | 1.5 | 1.5 |
| E, this hash | recovers, decode, decode | the same | the same |

## Release

The new changelog entry is true for a player without a source, and too wide otherwise. The other statements I checked in the pull request text are true. Its counts match the author's log and my second gate run. The text on reruns matches the code. The author's 300 loaded repeats of the capture check passed on this hash, by the log.

## Not covered

- Safari on macOS or iOS, a real microphone, and a real device loss.
- Clean clone runs, and the gate on the two earlier commits of this diff. I did not read the author's logs of those in full.
- The author's 300 repeats. I read the log and did not repeat them.
- The browser pins of the first two rounds outside the tracked specs.
- An error of the silent clip itself, in a browser. By the code the player ignores it as an event, and this diff does not change that.
- Clearing a paused caller address in WebKit, where my probe lost its gesture. The running case is covered.

## Out of scope

| Severity | Where | What | Pin | Owner |
|---|---|---|---|---|
| L | `src/routes/tests/clip-preview/+page.svelte:46` | The marker gap check can fail in Firefox on a busy host. The gap read 36000 samples and not 48000. The page captures through a script processor on the main thread, which may drop blocks. I did not prove that cause. | `clip-preview.spec.ts:15` failed once in two full gate runs. Alone it passed 20 of 20. | The clip preview harness. The page, its spec, the scheduler and the core are unchanged since 0.8.0. |

## Severity counts and verdict

C 0, H 0, M 0, L 2. OUT_OF_SCOPE 1, L.

Every earlier finding is closed as it was reported. The two new rows are small. One is a stale position beside the first fix of this round, and one is a claim wider than the code. They are open, and the protocol fixes every severity.

Verdict: REMEDIATE.
