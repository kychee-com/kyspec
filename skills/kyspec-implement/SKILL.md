---
name: kyspec-implement
description: Execute a change file's Tasks — tests first where the repo asks, each Specs requirement moved into its spec in the same commit as the code, every task ticked with evidence, surface review when declared — push, record CI, then run the product's declared release skills and record their evidence. Use for /kyspec-implement <change>, "implement <change>", or "implement owner/repo#N" (plans first when no change exists). Under ff (fast forward, method "The chain"), runs on through release, verify and finish.
---

# /kyspec-implement

Step three of `METHOD.md` "The chain". In a repository that nests by product (method
"Products"), every path here gains its `<product>/` segment.

**Input:** a change name or an issue. No change yet: run `/kyspec-plan` first, or, below the
no-change-file line (method "A change"), just do the work. Read the whole change first.

## Steps

1. **Set up where `AGENTS.md` says** (its workspace, branch and install rules, before trusting
   any typecheck or test). Renew plan's claim in the coordination room, or take one, only if
   `AGENTS.md` declares a room.
2. **Work the Tasks in order.** For each: write the failing test first where the repository's
   convention asks, make it pass, keep the diff to the task. When the task satisfies a
   requirement under `## Specs`, edit the main spec in the same commit as the code (method #1):
   add or amend the requirement and its scenarios, present tense, and replace its text under
   Specs with one line, `→ in <spec path>`. A decision that governs the code the task lands
   moves the same way (method #3): into the owning spec's `## Design notes` as
   `D-<capability>-N`, next free N, rationale and rejected alternative kept, the code citing
   the D-id, and one line left under Decisions, `D<n> → D-<capability>-N in <spec path>`. A
   decision the task changes is rewritten under its own id, never amended by a second note,
   and a fix that chooses nothing adds no note. The spec keeps to its budget (method "Three
   tiers"): cut what the system no longer does, never a requirement it still keeps. Tick
   the task with evidence (method #6): a count, a dated live check, `~~struck~~ not needed —
   D<n>`, `~~struck~~ moved — <where>`, or a commit SHA, recorded once it is on the main branch
   (a commit cannot name itself, and a rebase rewrites SHAs). A task blocked outside the work
   gets the waiting marker (method "A change"): a person on a declared act where one fits,
   `after <n>` when it waits on another task; missing access is acquired, never marked.
3. **Change course in the file.** A design surprise becomes a new or amended decision under
   Decisions plus the tasks it implies, never an unrecorded detour. Ask the user only for a
   choice that the change, its prior art and the specs cannot settle; under fast forward (method "The chain"), make that choice too and
   record it as a decision, unless it is one of the stops that section lists.
4. **Surface review.** If `AGENTS.md` declares one and the diff touches its paths, or changes
   what they serve from code elsewhere, run it on the diff; its output replaces the planning
   note under `## Surface review` and rides in the same push as the files it covers. A `fail`
   is fixed, never pushed. Otherwise the section keeps `Surface review: N/A — <reason>`.
5. **Check and push.** Run the checks `AGENTS.md` names for what changed and push the way it
   says (to the main branch, or as the pull request that reaches it; rebase when behind). Then,
   in one follow-up commit to the change file, record the SHAs now on the main branch on their
   tasks and, under `## Verification`, the CI run for the pushed commit and its result; that
   bookkeeping commit's own CI is not recorded. Red CI is answered by the next push, not by an
   explanation.
6. **Release.** Of the skills `AGENTS.md` "Method declarations" lists under Release, run those
   this diff still needs once pushed (each one says what it ships; a deploy that already ran on
   the push is evidence, not a step to repeat). Record the release evidence under Verification:
   the deploy run and its live check, the published version, or `Release: none — <reason>`.
   For a fix that follows a verify cycle, write with it what the fix puts in doubt (method "The
   loop"): `In doubt after cycle <n>: <requirements or items> — <why>`, `the whole change` when
   the fix reaches that far, `nothing more` when it reaches only what failed. Without the line
   the next cycle checks the whole change again.
7. **Report to the room,** only if `AGENTS.md` declares one: done or paused, and what is next;
   release the claim.

## End

**Compact the change** (method "What an open change holds") in the last commit of the run:
ticked and struck tasks leave the file, their evidence in that commit's message; Decisions keeps
only what is not yet in a spec, so the pointer lines step 2 left go too; Specs keeps its
pointers; Verification keeps the CI and release lines, the latest cycle, the `In doubt` lines
written since it, and each earlier cycle its `Kept:` line names, cut to that cycle's first line
and the lines of those items (finish and the next verifier read them). Then name the next step:

- `/kyspec-verify <name>` when the change touched a user-facing flow (the declared surface, or
  any UI flow). It must run in a fresh thread that did not write the code, so in a one-thread
  chain start it as a fresh agent (a subagent or new session given only the change name),
  never inline. This thread drives the loop (method "Verify"): while the verifier runs, fetch
  the change file and work each failure as its task is pushed, one opening with `Harm:` first;
  release, and write what the fix puts in doubt (step 6). Read the finished cycle from the
  change file, then start the next fresh verifier, which checks what failed and what is in
  doubt and keeps every other pass, until a cycle passes, an item makes no progress (it fails
  with the same observation as the last time it was checked), or the budget is spent (five
  cycles, or the `Verify budget` line under Verification). An issue a cycle's `Beside:` line
  names is not this change's work, unless it opens with `Harm:`: that one is fixed at once, as
  a commit of its own. At a stop short of pass, leave the tasks unchecked, write
  `Verify stopped after cycle N — <what remains>` under Verification, and tell the user (and
  the room at high importance, if one is declared).
- Otherwise write `Verify: skipped — <reason>` under Verification and name
  `/kyspec-finish <name>`.
- Under fast forward (method "The chain"), go straight on to the step named: the verify loop,
  then finish. Only the person's own "skip verify" skips a required verify, written
  `Verify: skipped — by <name>: <reason>`.
- Stopped short: first move out each open task that serves no requirement and no decision
  (method "A change") and mark each one that waits; then name the tasks left and that
  `/kyspec-implement <name>` resumes them.
