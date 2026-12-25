# Second review: the Blood binding

Reviewed hash: `42070a0875f96b6755a3059b92fa49b5e51e5c7e`, against `main`. The remediation is `814169b...42070a0`.
Worktree: `/home/nryn/work/chaaya-wt/issue-122-rev-r2`, detached.

This file records one agent's read of the change. It is not a maintainer approval. The reviewer did not write, review, or remediate the change, and edited no product code.

## Commands

| Command | Exit | Result |
|---|---|---|
| `git log -1` | 0 | The handed hash. |
| `npm ci` | 0 | |
| `./tools/check.sh` with the browser leg, on a quiet host | 0 | 701 unit tests, 346 Chromium and Firefox tests, 163 WebKit tests. |
| Clean clone of the hash, `npm ci`, `./tools/check.sh` with the browser leg | 0, 0 | The same counts. One run. The change edits no gate step, so the three run rule does not apply. |
| 22 probes under Vitest, against the tracked modules | 0 | They cover the earlier pins, the shared attachment, the hold, and the order rules. |
| 27 mutations of `src/lib/blood`, each run against the tracked test and restored | | 26 killed, 1 survived. See the judgement calls. |
| 2 more mutations that report an error nobody expects | | Both survived. See the finding. |
| `loadBlood` over HTTP with seven media types, in Chromium 153, Firefox 155, and WebKit 26.6 | 0 | All seven load in all three engines. WebKit ran in the pinned image. |
| `tsc` over every exported type, against the packed tarball | 0 | Strict, `nodenext`, `skipLibCheck` off. The tarball holds no Blood source and no wasm file. |
| `node` importing the packed entry with no DOM, then one `send` | 0 | |

The WebKit flake tracked in nrynss/chaaya#124 did not appear in either gate run.

## Review questions

1. Did a Svelte 4 idiom slip in? No.
2. Does a module touch a browser global at import time? No. The packed entry imports and runs in bare Node.
3. Does a component carry a visual value? No. The entry ships no component.
4. Does the change, its issue, or its pull request name a consumer? No. I read all three.
5. Does any code, comment or test cite a planning file or a private note, or did stripping one lose its reason? No.
6. Does `docs/scope.md` still match what the change covers? Yes.
7. Was this review run on the handed hash, in a worktree of its own? Yes.

## State of the earlier findings

| Severity | Earlier finding | State | Evidence |
|---|---|---|---|
| M | A reading left inside a `send` before every listener heard. | Closed | Pin A passes. Five mutations of the hold and the drain all fail the tracked test. |
| M | A media type with a parameter did not load. | Closed | Pin B passes. The raw streaming compiler rejects the parameter in all three engines, and `loadBlood` loads it. Three mutations killed. |
| M | Two observations of one stream shared its lifetime silently. | Closed | Pin C passes on a real stream. Seven mutations of the sharing killed. A run of 3000 random starts and stops over two apps kept one attachment exactly while one had a user. |
| M | The docs promised a `BloodError` for every failure. | Closed | `error.ts`, `app.ts`, the docs, the README, and the changelog now name the `TypeError`. The tests agree, and a `BloodError` in `encodeJson` fails three of them. |
| M | Commands could run out of call order, against a comment. | Closed | The docs state both rules, and Pin E gives the documented order. A `send` that queues its commands fails five tests, the handler case among them. |
| L | `read` ran after the teardown. | Closed | Pin F passes on a real `createRecordingSession`, not only on the stand-in. The mutation is killed. |
| L | An equal state could notify. | Closed | The docs and the types say that the comparison is of JSON text, key order included. Pin G gives `version` 1 as documented. |
| L | Five promises had no test. | Closed | Each of the five mutations now fails, and so do two off by one variants. |

Residue against the first review: C zero, H zero, M zero of five, L zero of three.

## Findings

| Severity | Where | What | Pin | Mutation |
|---|---|---|---|---|
| L | `src/lib/blood/blood.test.ts:34-37` | The comment on `unexpected` says that an error no test expected "fails the test at the point of the report". It never does. Every `onError` call goes through `#report` in `app.ts:281-287`, which catches what the handler throws and logs it. A test that passes `unexpected` therefore stays green when the binding reports an error it should not. That is the default of `open`, so every observation test that uses it lacks the check they claim. | Pin I. Both mutations beside it leave all 56 tests green. With `unexpected` also collecting its errors, and `afterEach` expecting none, the clean code passes all 56. The first mutation then fails one test and the second fails two. | In `#apply`, change `if (!observation.open) return` to `if (!observation.open) return this.#report(new Error("dropped"))`. The second makes the same change to the `open` check in `#run`. Each breaks the promise that a teardown drops them quietly. |

```ts
// Pin I, the sensor that holds what the comment claims
const surprises: unknown[] = []
const unexpected = (error: unknown): void => {
	surprises.push(error)
	throw error
}
afterEach(() => {
	expect(surprises.splice(0)).toEqual([])
	vi.restoreAllMocks()
})
```

## What held under attack

- **Attachment.** Frozen objects, functions, and objects with no prototype all share and release. A double teardown releases once. A teardown that throws leaves no stale entry. An `attach()` that replays state, fails with a joined observation, or sees that one stop inside the retry ends with one teardown.
- **Hold.** Fifty chained readings, each with a failing nested `send`, reach every listener in order. A trap inside a listener strands nothing and reports once. An `onError` that sends and notifies again leaves the hold released. An `observe` from inside a page import waits and then sends.
- **Lifetime section.** `{ subscribe: stream.subscribe }` leaves the lifetime to the page, for a stream and for a session. A `reactive` proxy counts as another target, and stopping it closes the stream for the other side, as documented.

## Judgement calls, not findings

- A comment at `src/lib/blood/app.ts:219-221` says that an observation's commands go ahead of any microtask a state listener queues. The code does that. No test holds it, and it is the one surviving mutation (move the `plan` call below the state change). The public docs do not promise it.
- A state listener that always changes an observed target loops without end. The page causes that, and I read it as a bug in the page. I did not run this one.
- An observation that joined from inside an `attach()` that then failed stays subscribed with nothing attached until another one arrives. The tests assert this choice.
- The pull request text still gives the gate counts of `a7d4085`. The counts at this hash are in the table above.

## Out of scope

None new. nrynss/chaaya#124 already owns the WebKit flake.

## Severity counts and verdict

C 0, H 0, M 0, L 1. OUT_OF_SCOPE 0.

Every earlier finding is closed with zero residue, severity by severity. The one new finding is in a test, and the product code needs no change for it. A comment that misdescribes behaviour still needs its fix reviewed.

Verdict: REMEDIATE.
