---
name: kyspec-verify
description: Verify a released change as its user would, in a fresh thread that did not write the code - from the change's Why and Specs and only what the product's user has, against production or the deployed branch, never the diff - sorting each finding as it is seen, and append a dated cycle to the change's Verification. A cycle after the first checks what failed and what the fix put in doubt, and keeps every other pass. Use for /kyspec-verify <change>, or when kyspec-implement names it. Under ff (fast forward, method "The chain"), the driving thread goes on to the step its verdict names.
---

# /kyspec-verify

**Hard rule: this runs in a fresh thread that did not write the code.** If this thread planned,
built or reviewed the change, stop here and start a fresh agent or session given only the change
name (method #7).

The optional step of `METHOD.md` "The chain", required when the change touched a user-facing
flow: the surface the repository's `AGENTS.md` "Method declarations" declares, or any UI flow.
Its definition is method "Verify". In a repository that nests by product (method "Products"),
every path here gains its `<product>/` segment.

**Input:** the change name. Read only the change's `## Why`, its `## Specs` (and the main specs
those name: a requirement already moved is read there), and its `## Verification` for the
environment, the earlier cycles and the `In doubt` lines. Nothing else of the change, no diff,
no commits, no source.

## Steps

1. **Scope.** In the first cycle, list the requirements and scenarios to check, one line each,
   by spec path and requirement name. In a later cycle the scope is the items that failed or
   were blocked in the cycle before, and what the `In doubt after cycle <n>` lines written
   since then name; a release since that cycle with no such line puts the whole change in
   doubt. Every other item is kept, unchecked: it goes on the `Kept:` line with the cycle and
   the deploy of its pass. Never widen the scope to whatever the product happens to do. A
   scenario no user can reach by ordinary means (fault injection, a scale or paid plan the user
   would not buy for this) is listed as `out of reach — <why>`, outside the verdict, so a later
   cycle does not chase it.
2. **Be the user.** Hold only what the product's user holds: its public docs and published
   clients for a product whose users are agents or developers, the app in a browser for one used
   by people. No repository source, no staff credentials, no internal endpoints, unless this
   product's user has them too. Sign in with the identities `AGENTS.md` "Method declarations"
   lists under Verifier identities; a kind of user a scenario needs with no identity yet, make
   the way that user would get one and record it there first. A missing sign-in is never a
   block. Spend nothing beyond the product's free path, and remove what you create the way
   `AGENTS.md` says, so no human decision is left behind.
3. **Use the released thing,** against production or the deployed branch that Verification
   names, never a local build. For each scenario, do the WHEN, observe the THEN, and keep what
   you did and what you saw, written so the next cycle can do it again (the command and its
   output, the URL and the response, the screen and the input). The first cycle chooses its
   inputs. A later cycle does again what the item's last check wrote, in the cycle before or in
   the cycle its `Kept:` line named (the change keeps those lines), and tries nothing else. An item observed after a release that landed during the cycle names that deploy. A
   scenario in reach that you could not exercise this time is `blocked — <why>`, never a pass.
4. **Sort each finding as you see it,** alone (method "Verify"). Fix nothing here.
   - A THEN in scope is not met: the item is `fail`. Add one unchecked task under `## Tasks`
     naming the requirement and what was observed, then commit and push it the way `AGENTS.md`
     says, before the next item, so the fix can start. An item blocked on a person, a date or a
     release gets its task with the waiting marker (method "A change"), naming the person's
     declared act where one fits.
   - A THEN holds with a rough edge (a doubled word, a gap, a wording), or the fault is beside
     the change: the item is not failed by it. File it at once where the repository tracks
     issues, after a search for an open issue that already covers it: what was seen, where,
     what was expected. Name the issue on the cycle's `Beside:` line. No task.
   - It harms users now (a crash, something shown to someone who may not see it, lost data,
     money moved wrongly): its task or issue opens with `Harm:`, and the coordination room is
     told at high importance if `AGENTS.md` declares one.
5. **Append the cycle** under `## Verification`; a `Kept:` or `Beside:` line with nothing to
   name is left out:

   ```
   Verify cycle <n> of <N> — <YYYY-MM-DD>, <who ran it>, against <deploy>
   Scope: <spec path: requirement>, …   Out of reach: <requirement — why>, …
   Kept: <requirement> — pass, cycle <k> on <deploy>; …
   - <requirement>: pass | fail | blocked — <what was done and what was observed>
   Beside: <finding> → <issue>; …
   Verdict: pass | fail
   ```

   `N` is the budget: five, or the `Verify budget: N — <reason>` line under Verification. The
   verdict is `pass` only when every item in scope passes; the kept items stand. When an item
   fails with the same observation as the last time it was checked, write
   `Verdict: fail — no progress on <requirement>`, so the driving thread stops instead of
   trying again (method "Verify").
6. **Commit** the change file the way `AGENTS.md` says.

## End

Verdict `pass`: name `/kyspec-finish <name>`. Verdict `fail`: name `/kyspec-implement <name>`,
which releases the fix, says what it puts in doubt, and comes back here, to a fresh thread, for
the next cycle. Under fast forward (method "The chain"), the thread that started this one goes
straight on to that step.
