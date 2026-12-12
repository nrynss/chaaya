# Review for issue 118 timeline axis, Round 2

Reviewed hash: `54d5f4174b645ec27bd2579f3dbc87abce5938eb`
Worktree: `/home/nryn/work/chaaya-wt/issue-118-rev-r2`
Base: `e539b2abdee688e2867c8ab65b365b4c4fedb0d0` on `origin/main`

This file records one agent read of the handed hash.
It is not a maintainer approval.

## What I read

- `AGENTS.md` in full from the main checkout at `/home/nryn/work/chaaya`.
- Issue 118 and pull request 120 through the GitHub CLI.
- The round 1 review file at `reviews/rev118a-issue-118-timeline-axis.md`.
- The full diff from `origin/main` to the reviewed hash.
- The remediation diff from `c9f37ce40b4b8ed42177645b843de1e71d6ef802` to the reviewed hash.
- `src/lib/timeline/axis.ts` and `axis.test.ts` at the reviewed hash.
- `src/lib/timeline/scale.ts` and the timeline barrel at the reviewed hash.
- `docs/scope.md` and the scope and timeline docs routes.
- `README.md` and the Unreleased section of `CHANGELOG.md`.

## Remediation check

- The range from the round 1 code commit to the reviewed hash touches two files.
- Those files are the round 1 review file and `src/lib/timeline/axis.test.ts`.
- Commit `98dc0514af155f2db019826aa827d9240d3fade1` adds only the round 1 review file.
- Commit `54d5f4174b645ec27bd2579f3dbc87abce5938eb` changes only `axis.test.ts`.
- That commit adds 15 lines and removes 3 lines in that one test file.
- No runtime file changes in the remediation commit.
- `axis.ts`, `scale.ts` and `index.ts` show no diff in that commit.
- Lines 4 to 10 of `axis.test.ts` import all five axis functions from `./index`.
- Line 11 imports the `Axis` and `AxisRange` types from `./index`.
- Lines 108 to 114 use those types and call each barrel function.
- The barrel test asserts the forward map, the inverse map, the zoom and the range.
- Existing tests in `scale.test.ts` show no diff against the base.
- Existing tests in `state.test.ts` show no diff against the base.
- Existing tests in `edit.test.ts` show no diff against the base.
- `package.json` and `package-lock.json` show no diff against the base.
- The frozen `api/0.6.0` tree shows no diff against the base.

## Acceptance re-verification

- Density 4 and origin 10 map position 13 to 12 pixels.
- A 2 by zoom about 13 gives density 8 and origin 11.5.
- Position 13 still maps to 12 pixels after that zoom.
- The forward formula reads `(u - o) * d` in `forwardOnAxis` at line 89.
- The inverse formula reads `x / d + o` in `inverseOnAxis` at line 94.
- The zoom origin reads `a - (a - o) / f` in `zoomOnAxis` at line 114.
- My Node probe imported the built barrel from `dist` after `npm ci`.
- The probe printed density 4, origin 10 and the pixel value 12 for unit 13.
- The probe printed the zoomed axis at density 8 and origin 11.5.
- The probe printed 12 pixels for unit 13 on the zoomed axis.
- The probe printed unit 13 back from 12 pixels on the first axis.
- The probe printed the range from 10 to 15 for a 20 pixel viewport.
- Line 62 of `docs/scope.md` states the same numbers and units.
- The equivalence test compares axis and time geometry over shared cases.
- `secondsToPixels` passes primitive fields to `forwardOnAxis` in `scale.ts` line 48.
- No call in the forward path builds an axis or a scale object.

## Gate commands and outcomes

- `git log -1` in the review worktree printed the handed hash.
- `npm ci` in the review worktree passed and added 276 packages.
- `npm test -- src/lib/timeline` passed with 4 files and 55 tests.
- `CHAAYA_SKIP_BROWSER=1 ./tools/check.sh` passed with exit code 0.
- The gate log ends with the line `Every check passed`.
- The gate log records that the browser leg was skipped under that flag.
- WebKit cannot launch on this host, so I did not run the docker fallback.
- The gate server safety leg imported the timeline entry point in plain Node.
- The gate published types leg passed in the same run.
- The same gate also passed with this review file present.

## Mutation results

Each mutation ran in the review worktree only.
Each mutation was one or two lines.
I restored the touched file with `git checkout` after each run.
The status was clean after each restore.
The final timeline run passed after all restores.

1. Barrel export `unitsToPixels` removed from line 19 of `src/lib/timeline/index.ts`.
   Result: killed. One test failed and 54 passed.
   The failure was `unitsToPixels is not a function` at `axis.test.ts` line 111.
2. Barrel export `pixelsToUnits` removed from line 19.
   Result: killed. One test failed and 54 passed.
   The failure was `pixelsToUnits is not a function` at `axis.test.ts` line 112.
3. Barrel export `visibleAxisRange` removed from line 19.
   Result: killed. One test failed and 54 passed.
   The failure was `visibleAxisRange is not a function` at `axis.test.ts` line 110.
4. Barrel export `zoomAxis` removed from line 19.
   Result: killed. One test failed and 54 passed.
   The failure was `zoomAxis is not a function` at `axis.test.ts` line 109.
5. Barrel export `createAxis` removed from line 19.
   Result: killed. One test failed and 54 passed.
   The failure was `createAxis is not a function` at `axis.test.ts` line 108.
6. Type line 20 removed from `src/lib/timeline/index.ts`.
   Result: killed. `npm run check` exited with code 1.
   The check reported missing `Axis` and `AxisRange` members at `axis.test.ts` line 11.
7. Zoom origin sign error in `src/lib/timeline/axis.ts` line 114.
   The division by the factor became a multiplication by the factor.
   Result: killed. Seven tests failed and 48 passed.
8. Density validation allows zero in `src/lib/timeline/axis.ts` line 75.
   The positive check accepted zero as valid.
   Result: killed. Seven tests failed and 48 passed.

## Round 1 residue

Round 1 returned REMEDIATE with counts C 0, H 0, M 0 and L 1.
Residue against round 1 at C is 0.
Residue against round 1 at H is 0.
Residue against round 1 at M is 0.
Residue against round 1 at L is 0.
The round 1 L finding named the barrel pin in `axis.test.ts`.
Mutations 1 to 6 above now kill each removed function and type export.
The geometry mutations 7 and 8 still die after the remediation.
No new defect appeared at any severity in this round.
I claim zero residue against round 1 at every severity.

## Review questions

1. Did a Svelte 4 idiom slip in?
   No. The changed routes add prose only.
   The new modules are plain TypeScript with no reactivity code.
2. Does a module touch a browser global at import time?
   No. The axis and scale modules are pure functions plus interfaces.
   The only `document` hit in `axis.ts` is the prose phrase for a caller offset.
   The gate server safety leg imported the built timeline module.
3. Does a component carry a visual value?
   No. The route changes add words to existing paragraphs.
   They add no colour, font, shadow, or spacing value.
4. Does the change, its issue, or its pull request name a consumer?
   No. The examples use generic document offsets and sample indices.
   The gate consumer names leg reported no hits.
5. Does any code, comment, or test cite a planning file or a private note?
   No. The new comments state the mapping reason directly.
   The gate plan references leg reported no hits.
6. Does `docs/scope.md` still match what the change covers?
   Yes. Line 62 matches the axis API and its units.
   The scope route, the timeline route, the README, and the changelog agree.
7. Was this review run on the handed hash, in a worktree of its own?
   Yes. It ran detached at the full hash above.
   The worktree path is `/home/nryn/work/chaaya-wt/issue-118-rev-r2`.

## Findings

New findings at C: 0.
New findings at H: 0.
New findings at M: 0.
New findings at L: 0.

| Severity | Where | What | Pin | Mutation |
|---|---|---|---|---|
| None | None | No new defect found in this round. | Gate and mutation runs above. | None |

Severity counts: C 0, H 0, M 0, L 0.
Residue against round 1: C 0, H 0, M 0, L 0.

## Verdict

APPROVE. Severity counts are C 0, H 0, M 0, and L 0.
I claim zero residue against round 1 at every severity.
The barrel pin now covers all five functions and both types.
The geometry, docs, and gate pass this round.
