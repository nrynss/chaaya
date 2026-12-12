# Review: bounded event history for createEventStream (issue 117 round 1)

Reviewed hash: `0af88aca5e3869b2d9673f668cc2169cf3438b1f`
Worktree: `/home/nryn/work/chaaya-wt/issue-117-rev-r1` (detached at the handed hash, confirmed with `git log -1`)
Base: `b2dd4ef5be431e13a0193e0991fe5a89abee10cf` on `main`

This file records one agent's read of the change. It is not a maintainer approval.

## What I read

- `AGENTS.md` in full from the main checkout, issue 117, and pull request 119.
- The full diff from `main` to the reviewed hash. Eight files changed.
- `src/lib/core/sse/events.ts` and `events.test.ts` at the reviewed hash.
- `src/lib/core/sse/loop.ts` for the wire notify and cursor paths.
- The base version of `events.ts` at `b2dd4ef` for the throwing callback comparison.

## Verification against the acceptance list

- Omitted limit. `#store` keeps the old spread append when `maxEvents` is undefined (`events.ts` lines 202 to 205).
- Existing tests are unchanged. The new tests sit in a new `describe` block from line 243 onward.
- Positive limit. `#store` slices at most limit minus one earlier events, then appends (`events.ts` lines 207 to 208).
- Zero returns early in `#store` (line 206). Limit one uses the explicit empty slice, so `slice(-0)` never runs.
- Arrival order across prime, catch-up, and wire is covered by the limit two flow test.
- Earlier snapshots never mutate. Slicing and spreading build a new array each time.
- Zero keeps an empty list. It still calls `onFrame` for every accepted event.
- Zero still moves the cursor through `noteId` or the loop. It still sends `Last-Event-ID` on reconnect.
- Zero still closes on a terminal event. The prime flow test covers that close.
- Callback-only prime and catch-up notify once per accepted event, even with no cursor move.
- Filtered and replay events notify nothing. The accepted flag is set only after both checks pass.
- No double notify when cursor move and terminal coincide. One `if` guards the single notify in `#applyEvent`.
- Throwing `onFrame` matches base behaviour. Base stored the event, then notified by identity in `finally`.
- The new code stores and marks acceptance before `onFrame`, then notifies in `finally`.
- A throw still skips `noteId` and the terminal close in both versions. Tests pin that at positive and zero limits.
- Invalid limits throw `RangeError` in the constructor. No stream opens and no fetch runs.
- Negative, fractional, `NaN`, both infinities, and unsafe integers are all rejected by `Number.isSafeInteger`.
- Zero and `Number.MAX_SAFE_INTEGER` construct without throwing. The test asserts both.
- Duplicates, filtered names, empty id reset, and heartbeat comments are covered by named tests.
- The stress test primes 5000 frames. Limit 10 keeps exactly 10 and zero keeps none, with every callback delivered.

## Gate commands and outcomes

- `git log -1` in the review worktree printed the handed hash. Pass.
- `npm ci` in the review worktree. Pass. It added 276 packages.
- `npm test -- src/lib/core/sse` after `npm ci`. Pass. Six files and 65 tests passed.
- `CHAAYA_SKIP_BROWSER=1 ./tools/check.sh`. Pass. Exit code 0. The log ends with `Every check passed`.
- `git diff` from base to the reviewed hash over `api/0.6.0/`. Empty. Zero lines changed.
- `package-lock.json` diff from base. Two version lines only, both at the root. Pass.
- Browser legs did not run. WebKit cannot launch on this host, so I did not run the docker fallback.

## Mutation results

Each mutation was a one or two line edit in my worktree. I ran `npm test -- src/lib/core/sse/events.test.ts` after each edit. I restored the file with `git checkout` after each run.

1. Zero stores everything. The zero branch appended to the list instead of returning. Result: killed. Seven tests failed.
2. Accepted marking moved after the `onFrame` call. Result: killed. Both throwing callback tests failed.
3. Off by one. The kept count became limit minus two instead of limit minus one. Result: killed. Five tests failed.
4. Validation weakened. The guard accepted minus one, fractions, and non-finite values. Result: killed. The invalid limits test failed.
5. Accepted flag notify removed. The notify condition used only the loop change flag. Result: killed. Four tests failed.

No mutation survived. The status was clean after every restore.

## Review questions

1. Did a Svelte 4 idiom slip in? No. The only Svelte file change adds words to a paragraph in the scope route. It adds no `export let`, no `$:`, and no store.
2. Does a module touch a browser global at import time? No. The changed code uses `Number.isSafeInteger` only. A grep for browser globals in `events.ts` found none. The gate server safety leg imported `@nrynss/chaaya/sse` without error.
3. Does a component carry a visual value? No. The scope route change is prose only. It adds no colour, font, shadow, or spacing value.
4. Does the change, its issue, or its pull request name a consumer? No. The docs examples use a generic path. No consumer name appears in the diff, the issue, or the pull request.
5. Does any code, comment, or test cite a planning file or a private note? No. The new comments state their reasons directly. The gate plan references leg passed with no output.
6. Does `docs/scope.md` still match what the change covers? Yes. `docs/scope.md` gains a matching paragraph. The scope route, `docs/job-progress.md` examples, and the CHANGELOG entry agree with the code.
7. Was this review run on the handed hash, in a worktree of its own? Yes. This review ran in `/home/nryn/work/chaaya-wt/issue-117-rev-r1`, detached at the handed hash. Mutations ran there and were restored there.

## Findings

| Severity | Where | What | Pin | Mutation |
|---|---|---|---|---|
| None | None | No findings at any severity. C 0, H 0, M 0, L 0. | Not applicable | Not applicable |

Severity counts: C 0, H 0, M 0, L 0.

## Verdict

APPROVE. Zero residue. There are no open findings at any severity against the reviewed hash.
