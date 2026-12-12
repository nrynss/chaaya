# Review for issue 118 timeline axis, Round 1

Reviewed hash: `c9f37ce40b4b8ed42177645b843de1e71d6ef802`
Worktree: `/home/nryn/work/chaaya-wt/issue-118-rev-r1`
Base: `e539b2abdee688e2867c8ab65b365b4c4fedb0d0` on `origin/main`

This file records one agent read of the handed hash.
It is not a maintainer approval.

## What I read

- `AGENTS.md` in full from the main checkout at `/home/nryn/work/chaaya`.
- Issue 118 and pull request 120 through the GitHub CLI.
- The full diff from `origin/main` to the reviewed hash.
- The diff touches nine files and matches the listed scope.
- `src/lib/timeline/axis.ts` and `axis.test.ts` at the reviewed hash.
- `src/lib/timeline/scale.ts` and the timeline barrel at the reviewed hash.
- The base `scale.ts` exception messages for comparison.
- `docs/scope.md` and the scope and timeline docs routes.
- `README.md` and the Unreleased section of `CHANGELOG.md`.

## Verification against the acceptance list

- Density 4 and origin 10 map position 13 to 12 pixels.
- A 2 by zoom about 13 gives density 8 and origin 11.5.
- Position 13 still maps to 12 pixels after that zoom.
- The forward formula reads `(u - o) * d` in `forwardOnAxis`.
- The inverse formula reads `x / d + o` in `inverseOnAxis`.
- The zoom density reads `d * f` in `zoomOnAxis`.
- The zoom origin reads `a - (a - o) / f` in `zoomOnAxis`.
- Inverse round trips pass with a tolerance of 9 decimal places in the test.
- My independent probe also round tripped position 7.25 exactly within tolerance.
- Negative origins map without clamping in the axis test and in my probe.
- Fractional density 2.5 maps position 4.5 to 7.5 pixels.
- Fractional positions stay unrounded in the forward map at the reviewed hash.
- Negative coordinates stay negative in the test and in my probe.
- A zero viewport reads an empty range at the origin on the axis path.
- A negative viewport reads an empty range at the origin on the axis path.
- A zero viewport reads an empty range at the scroll on the time path.
- A negative viewport reads an empty range at the scroll on the time path.
- Identity zoom returns the same density and origin values.
- Zoom out by 0.5 about 5 gives density 50 and origin minus 1 in the test.
- Non finite and non positive axis densities throw `RangeError`.
- A non finite axis origin throws `RangeError`.
- Non finite and non positive zoom factors throw `RangeError` on the axis path.
- A non finite zoom anchor throws `RangeError` on the axis path.
- Time path messages match the base for density and scroll.
- Time path messages match the base for factor and anchor.
- Time path messages match the base for density and spacing in `chooseTicks`.
- My probe printed each time message and compared it with the base wording.
- The labels stay `density`, `scroll`, `factor`, `anchor`, and `spacing`.
- Existing tests in `scale.test.ts` show no diff against the base.
- Existing tests in `state.test.ts` show no diff against the base.
- Existing tests in `edit.test.ts` show no diff against the base.
- The equivalence test compares forward and inverse maps over shared cases.
- The equivalence test compares visible ranges over shared cases.
- The equivalence test compares zoomed density and origin over shared cases.
- `secondsToPixels` passes primitive fields to `forwardOnAxis` in `scale.ts` line 48.
- `unitsToPixels` passes primitive fields to `forwardOnAxis` in `axis.ts` line 45.
- No call in the forward path builds an axis or a scale object.
- The built `dist/timeline/scale.js` shows the same primitive call after packaging.
- The diff shows no change to the handle module.
- The diff shows no change to the edit maths module.
- The diff shows no change to the observable scale state module.
- The barrel resolves all five axis functions at the reviewed hash.
- My Node probe imported the built barrel and found each function present.
- The barrel also re-exports the `Axis` and `AxisRange` types at line 20.
- No new package entry point appears in the `package.json` exports map.
- `package.json` shows no diff against the base in this pull request.
- `package-lock.json` shows no diff against the base in this pull request.
- The package version stays at 0.7.0 from the landed base change.
- The frozen `api/0.6.0` tree shows no diff against the base.
- `axis.ts` uses no browser global code at import time.
- `scale.ts` uses no browser global code at import time.
- The word document in a comment there names a caller offset example.
- It does not read a browser global.

## Docs check

- `docs/scope.md` line 62 documents the origin in caller units.
- The same paragraph documents the anchor in caller units.
- The same paragraph documents the visible range in caller units.
- The same paragraph documents density as pixels per unit.
- The same paragraph documents viewport width as pixels.
- The scope route now says timeline geometry for seconds and caller units.
- The timeline route gives the offset example under zoom and scroll.
- The timeline route states the units for origin, anchor, range, density, and viewport.
- The README module line now says seconds and caller units to pixels.
- The changelog Unreleased entry names the new axis functions.
- The changelog entry states that the seconds API keeps its validation.
- No semicolons appear in the added prose or comments.
- No em dashes appear in the added prose or comments.
- No consumer name appears in the added files.
- No planning reference appears in the added code, comments, or tests.

## Gate commands and outcomes

- `git log -1` in the review worktree printed the handed hash.
- `npm ci` in the review worktree passed and added 276 packages.
- `npm test -- src/lib/timeline` passed with 4 files and 55 tests.
- `CHAAYA_SKIP_BROWSER=1 ./tools/check.sh` passed with exit code 0.
- The gate log ends with the line `Every check passed`.
- Browser legs did not run under that flag on this host.
- WebKit cannot launch on this host, so I did not run the docker fallback.
- The gate server safety leg imported the timeline entry point in plain Node.
- The gate published types leg passed in the same run.
- The same gate also passed with this review file present.

## Mutation results

Each mutation ran in the review worktree only.
Each mutation was one or two lines.
I restored the touched file with `git checkout` after each run.
The tree was clean after each restore.

1. Zoom origin sign error. The origin formula multiplied by the factor.
   Result: killed. Six timeline tests failed.
2. Forward map rounds to integer pixels.
   Result: killed. Three timeline tests failed.
3. Empty viewport returns a non empty range. The width check was removed.
   Result: killed. Two timeline tests failed on the negative width case.
4. Density validation allows zero. The positive check accepted zero.
   Result: killed. Seven timeline tests failed.
5. Time forward map diverges from the axis map.
   The scroll sign flipped in `secondsToPixels` only.
   Result: killed. Five timeline tests failed.
6. One axis export removed from the barrel.
   Removing `unitsToPixels` from `src/lib/timeline/index.ts` line 19.
   Result: survived. The timeline suite still passed with 55 tests.
   Removing `createAxis` alone failed one barrel test.
   Removing the `Axis` type line alone also left 55 tests passing.

## Review questions

1. Did a Svelte 4 idiom slip in?
   No. The changed routes add prose only.
   The new modules are plain TypeScript with no reactivity code.
2. Does a module touch a browser global at import time?
   No. The axis and scale modules are pure functions plus interfaces.
   The gate server safety leg imported the built timeline module.
3. Does a component carry a visual value?
   No. The route changes add words to existing paragraphs.
   They add no colour, font, shadow, or spacing value.
4. Does the change, its issue, or its pull request name a consumer?
   No. The examples use generic document offsets and sample indices.
   No consumer name appears in the diff, the issue, or the pull request.
5. Does any code, comment, or test cite a planning file or a private note?
   No. The new comments state the mapping reason directly.
   No stripped reference lost its reason in the new code.
6. Does `docs/scope.md` still match what the change covers?
   Yes. Line 62 matches the axis API and its units.
   The scope route, the timeline route, the README, and the changelog agree.
7. Was this review run on the handed hash, in a worktree of its own?
   Yes. It ran detached at the full hash above.
   The worktree path is `/home/nryn/work/chaaya-wt/issue-118-rev-r1`.

## Findings

| Severity | Where | What | Pin | Mutation |
|---|---|---|---|---|
| L | `src/lib/timeline/axis.test.ts` lines 4 and 100 to 103 | The barrel test imports only `createAxis` from the barrel. It imports the other axis functions from `axis.ts` directly. It never imports `Axis` or `AxisRange` from the barrel. The exports resolve at the reviewed hash, so no shipped behaviour breaks now. The pin still fails to protect four functions and both types. | Mutation 6 above. Removing `unitsToPixels` from line 19 left `npm test -- src/lib/timeline` passing at 55 tests. Removing the type line at line 20 also left 55 tests passing. My Node probe found all five functions in the built barrel at the hash. | Remove `unitsToPixels` from the barrel export list on line 19 of `src/lib/timeline/index.ts`. Run `npm test -- src/lib/timeline`. The suite still passes. |

Severity counts: C 0, H 0, M 0, L 1.

The fix for the one L finding is test only.
Import all five axis functions from the barrel in the barrel test.
Use the `Axis` and `AxisRange` types from the barrel there too.
That change cannot alter runtime behaviour at the reviewed hash.

## Verdict

REMEDIATE. Severity counts are C 0, H 0, M 0, and L 1.
The code geometry, docs, gate, and first five mutations pass review.
The barrel pin in mutation 6 survives and remains as residue.
