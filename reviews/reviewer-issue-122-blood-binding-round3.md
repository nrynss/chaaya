# Third review: the Blood binding and the 0.8.0 release files

Reviewed hash: `01365d3b1ae1e95b75a9b8cc9718a7f1ccc0cec5`, against `main` at `429cfbe`. The work since the second review is `c9b9f46...01365d3`.
Worktree: `/home/nryn/work/chaaya-wt/issue-122-rev-r3`, detached.

This file records one agent's read of the change. It is not a maintainer approval. The reviewer did not write, review, or remediate any of it, and edited no product code.

## Commands

| Command | Exit | Result |
|---|---|---|
| `git log -1` | 0 | The handed hash. |
| `npm ci` | 0 | |
| `./tools/check.sh` with the browser leg, no probe beside it | 0 | 702 unit tests, 346 Chromium and Firefox tests, 163 WebKit tests. |
| Clean clone of the hash, `npm ci`, `./tools/check.sh` with the browser leg | 0, 0 | The same counts. One run. The change edits no gate step, so the three run rule does not apply. |
| CI on the pull request at this hash | pass | Read with `gh pr checks 123`. CI skips the browser leg. |
| 18 mutations of `src/lib/blood`, each run against `blood.test.ts` and restored | | All 18 killed. |
| 2 mutations of `src/lib/blood/app.ts`, each run against `blood.spec.ts` on Chromium and Firefox and restored | 1, 1 | Both killed. |
| `blood.spec.ts` on Chromium and Firefox, 15 repeats | 0 | 120 passed. |
| `blood.spec.ts` on WebKit in the pinned image, 10 repeats | 0 | 40 passed. |
| `vitest run src/lib/blood`, 15 times | 0 | No failure. |
| `tools/published-api.sh` with one line added to `api/0.8.0/blood/app.d.ts`, then restored | 1, 0 | The guard sees the edit. |
| `npm pack`, installed offline into a bare consumer | 0 | See the release section. |

The WebKit flake tracked in nrynss/chaaya#124 did not appear in either gate run.

## Review questions

1. Did a Svelte 4 idiom slip in? No.
2. Does a module touch a browser global at import time? No. Every export of the packed tarball imports in bare Node.
3. Does a component carry a visual value? No. The entry ships no component.
4. Does the change, its issue, or its pull request name a consumer? No. I read all three.
5. Does any code, comment or test cite a planning file or a private note, or did stripping one lose its reason? No.
6. Does `docs/scope.md` still match what the change covers? Yes. The release commits add no coverage.
7. Was this review run on the handed hash, in a worktree of its own? Yes.

## State of the second review's finding

| Severity | Finding | State | Evidence |
|---|---|---|---|
| L | The comment on `unexpected` claimed a failure that never happened, so an unwanted report passed. | Closed | The handler now collects, `afterEach` expects none, and the comment says so. Both of that review's mutations now fail, one test and two tests. |

The other new checks hold too.

- **Late reports.** A handler made to reject after the fact fails nine tests, so the wait in `afterEach` does its work. No test uses fake timers, so that wait cannot hang.
- **Microtask order.** Moving the `plan` call below the state change survived the second review. It now fails the new test.
- **Escaped page errors.** A throw queued from `send` fails the three browser tests that press a button, at the `afterEach` check.
- **The error list after the next press.** An extra report at the `recording` phase fails the new last assertion of the unknown command test.

## State of the first review's findings

`git diff 42070a0..01365d3 -- src/lib/blood` touches `blood.test.ts` alone. The product code is the code the second review closed. I ran one mutation again for each finding, and five for the last.

| Severity | Finding | State | Evidence at this hash |
|---|---|---|---|
| M | A reading left inside a `send` before every listener heard. | Closed | Removing the hold fails four tests. |
| M | A media type with a parameter did not load. | Closed | Stripping the parameter fails one test. |
| M | Two observations of one stream shared its lifetime silently. | Closed | One `attach()` per observation fails seven tests. |
| M | The docs promised a `BloodError` for every failure. | Closed | The four places name the `TypeError`. A `BloodError` in `encodeJson` fails three tests. |
| M | Commands could run out of call order, against a comment. | Closed | The docs state both rules. A `send` that queues its commands fails five tests. |
| L | `read` ran after the teardown. | Closed | Removing the check fails one test. |
| L | An equal state could notify. | Closed | The docs name the JSON text and its key order. An order-blind comparison fails one test. |
| L | Five promises had no test. | Closed | Each of the five mutations fails one test. |

Residue against the first review: C zero, H zero, M zero of five, L zero of three.
Residue against the second review: C zero, H zero, M zero, L zero of one.

## Release

- **Record.** `api/0.8.0/` holds 115 files. The set and the bytes equal the declarations in the packed tarball. The build in this worktree and the one in the clean clone are identical.
- **Against 0.7.0.** `diff -rq` reports the `blood` directory alone, six files. No declaration changed or went away.
- **Older records.** `git ls-tree -r` lists the same blobs on `main` and here for every record before 0.8.0.
- **Changelog.** The entry is true and has the 0.7.0 form. Nothing else landed on `main` since `v0.7.0`, so it is complete.
- **README.** Status and Releases name 0.8.0 in the five places the 0.7.0 release changed.
- **Versions.** `package.json` and both lockfile roots say 0.8.0. npm holds 0.7.0 as its latest, and no 0.8.0.
- **Pull request text.** The counts, the 115 declarations, the six added files, and the additive claim are all true at this hash. It states the skipped live device checks and names the owner's decision.
- **Tarball.** 254 files: `dist`, the licence, the README, and the manifest. It holds no test, no wasm file, and no Blood source. It has no runtime dependency.
- **Exports.** Every export target exists. All 24 modules import in Node. One file that imports all 24 and uses every exported Blood type compiles under strict `tsc` with `skipLibCheck` off, for `nodenext` and for `bundler`. The packed entry also loaded the fixture and applied a `send`.

## Findings

| Severity | Where | What | Pin | Mutation |
|---|---|---|---|---|
| (none) | | | | |

## Out of scope

| Severity | Owning path | What | Pin |
|---|---|---|---|
| OUT_OF_SCOPE, L | `package.json:4` | The npm description still says "A Svelte 5 kit". The README has called the kit framework-neutral since 0.6.0. The manifest also names no `repository`, and the tarball carries no `docs/`, so the README's `docs/` links do not resolve inside the package. Both predate this change and shipped in 0.7.0. | `npm view @nrynss/chaaya description repository` prints the old description and no repository. |

npm fixes a version's manifest at publish, so the owner may want to settle that row first.

## Judgement calls, not findings

- `openStudio` in the documented page does not undo its first observation when a later `observe` throws. That needs a module that lacks one of the page's own exports, which is a build mistake.
- A caller that changes its `initial` object while the module loads sees the change in `app.state`, and the module does not. The first review recorded the same call.
- `call` applies none of its own answer. A page import that notifies an observed target during it can still move the state right after, as the order section says.
- If the page itself runs out of memory while it copies an answer, the error is a plain `RangeError` and that one answer stays allocated. I read this from the code and did not run it.
- The two test routes keep takes and streams in memory by run name, and they do not split multi-line event data. They serve the browser checks, and no package ships them.
- The changelog dates the release 2026-12-26. The date is right only if the tag goes on that day.

## Severity counts and verdict

C 0, H 0, M 0, L 0. OUT_OF_SCOPE 1.

I claim zero residue against every finding of both earlier reviews: C zero, H zero, M zero of five, and L zero of four.

Verdict: APPROVE.
