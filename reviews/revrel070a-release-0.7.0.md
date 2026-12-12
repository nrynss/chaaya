# Review: Release 0.7.0 (pull request 121)

Reviewed hash: `b96fd844cb13dd92cc6b127d84a61697affbd8b2`
Worktree: `/home/nryn/work/chaaya-wt/release-0.7.0-rev-r1`
Base: `f36f11e9cdcaa029a9840e6949e4992da22a77fa` on `main`
Branch carrying the change: `release-0.7.0`

This file records one agent's read of the handed hash.
It is not a maintainer approval.
I did not write this change.
I fixed nothing in it.
The only commit this review adds is this review file.

## Scope verified

1. **Diff scope.** `git diff f36f11e...b96fd84 --stat` touches only `CHANGELOG.md`, `README.md`, and `api/0.7.0/`.
   The total is 111 files.
   The first commit `aea6b1d` touches only `CHANGELOG.md` and `README.md`.
   The freeze commit `b96fd84` touches only `api/0.7.0/`.
   That commit adds 109 files and nothing else.
2. **Freeze integrity.** `api/0.7.0/` holds 109 `.d.ts` files.
   `api/0.6.0/` holds 108 `.d.ts` files.
   `diff -r api/0.6.0 api/0.7.0 --brief` reports three paths only.
   The differing files are `core/sse/events.d.ts` and `timeline/index.d.ts`.
   The new file is `timeline/axis.d.ts`.
   No file present in `api/0.6.0/` is absent from `api/0.7.0/`.
   The `events.d.ts` change adds the `maxEvents` option and its prose.
   The `timeline/index.d.ts` change re-exports the axis surface.
   No export was removed in either differing file.
3. **Changelog.** The heading now reads `0.7.0 - 2026-12-12 (tag v0.7.0)`.
   No `Unreleased` heading remains.
   The preamble sentence that mentions Unreleased work stays.
   Both landed entries remain under `Added`.
   One entry covers `maxEvents`.
   The other entry covers unit-independent axis geometry.
   The hand-written commit changed the heading and added one short paragraph.
   It removed no bullet.
4. **README.** Status now names `0.7.0` as the current release.
   Status matches `api/0.7.0/` and tag `v0.7.0`.
   Releases now says `api/0.1.0` through `api/0.7.0` stay.
   Releases names `api/0.7.0/` as the freeze for this release.
   Releases says `tools/freeze-api.sh` refuses to overwrite `api/0.7.0/`.
   No claim that `0.6.0` is current remains.
5. **Package version.** `package.json` line 3 reads `"version": "0.7.0"`.
   This branch diff does not change `package.json`.
   This branch diff does not change `package-lock.json`.

## Gate

I ran `npm ci` in this worktree first.
It completed and installed 276 packages.

I then ran the gate with the browser leg skipped.

```sh
CHAAYA_SKIP_BROWSER=1 ./tools/check.sh
```

The gate exited 0.
The log ends with `Every check passed`.
The published api leg reports `Frozen declarations under api/0.7.0 match the build`.
The gate log also states that the browser leg was skipped.
WebKit cannot launch on this host.
I noted that fact instead of using a docker fallback.

## Mutation pin

I ran this probe in this worktree only.

```sh
printf '\n// mutation pin: reviewer tamper probe\n' >> api/0.7.0/timeline/axis.d.ts
npm run package
bash -c 'source tools/published-api.sh; check_published_api'
```

The package build exited 0.
The published api check exited 1.
It printed a unified diff for `timeline/axis.d.ts`.
The diff showed only the appended comment line.
It then printed `Blocked. The build differs from the frozen declarations under api/0.7.0.`

I restored the file with `git checkout -- api/0.7.0/timeline/axis.d.ts`.
`git status --porcelain` then printed nothing.
I reran the published api check directly.
It exited 0.
It printed `No public declaration removed since 0.6.0`.
It printed `Frozen declarations under api/0.7.0 match the build`.
The mutation was restored before I wrote this file.

## The seven questions

This is an owner-directed release with no GitHub issue.
I adapted questions 4 and 6 to that release context.
I say so at each adapted question below.

1. **Did a Svelte 4 idiom slip in?** No.
   The diff adds no `.svelte` file and no runtime module.
   Added lines hold no `export let` and no `$:`.
   The gate svelte4 leakage leg passed inside the full gate.
2. **Does a module touch a browser global at import time?** No.
   The diff adds declarations and markdown only.
   It adds no module that runs at import time.
   The one grep hit for a browser word sits in a comment.
   That comment says `document offset` in the new axis declaration.
   The gate server safety leg imported every entry point.
3. **Does a component carry a visual value?** No.
   The diff adds no component and no stylesheet.
   The new axis declaration carries geometry functions only.
   Its numeric fields take caller supplied values.
   The gate visual values leg passed inside the full gate.
4. **Adapted to the release context. Does the change, the pull request, or this review name a consuming app?** No.
   I read the pull request body for pull request 121.
   It names no consuming app.
   The hand-written diff lines name no consuming app.
   The gate consumer names leg printed no findings.
5. **Does any code, comment, or test cite a planning file or a private note?** No.
   The hand-written added lines cite no such file.
   The gate plan references leg printed no findings.
   Stripping removed nothing in this release diff.
6. **Adapted to the release context. Does `docs/scope.md` still match what this release covers?** Yes.
   This release adds no new coverage.
   It freezes declarations for work already landed.
   The scope file already describes `maxEvents` for `createEventStream`.
   The scope file already describes `createAxis` for caller units.
   This diff rightly leaves `docs/scope.md` untouched.
7. **Was this review run on the handed hash, in a worktree of its own?** Yes.
   I confirmed `b96fd84` with `git log -1` in this detached worktree.
   I fetched `origin` before creating the worktree.
   I ran every check inside this worktree.

## Hand-written commit style

The hand-written commit is `aea6b1d`.
Its added prose holds no semicolons.
Its added prose holds no em dashes.
Its added lines hold no consumer name.
Its added lines hold no planning reference.
Each new sentence reads at most 30 words.
The pull request body also holds no em dash.

## Findings

| Severity | Where | What | Pin | Mutation |
|---|---|---|---|---|
| (none) | | | | |

Severity counts at the reviewed hash:

- C: 0
- H: 0
- M: 0
- L: 0

No `OUT_OF_SCOPE` row arises from this diff.

## Verdict

APPROVE

I claim zero residue at every severity.
The residue count is C 0, H 0, M 0, and L 0.
No prior review round exists for this release.
