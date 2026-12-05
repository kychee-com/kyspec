# 04. Verify fails

Continues [02. Issue to finish](02-issue-to-finish.md) from the failed cycle.

## What the verifier left

Under `## Tasks` of `changes/archive-a-book.md`, one new unchecked line, pushed the moment the
verifier saw the failure, before it wrote its cycle:

```
- [ ] Verify cycle 1: unarchive returned the book with status `to-read`; it was `reading` when archived (specs/reading-list.md "Unarchiving") — observed on https://lantern.example, 2026-10-20
```

And under `## Verification`, cycle 1 with its three observations and `Verdict: fail`. Each
observation says what was done, so it can be done again. The verifier fixed nothing and read no
source; it does not know why unarchive loses the status, only that it does. That is the point:
its report is a user's report.

It sorted what it saw on two questions: whose is it, and how bad. A THEN in scope was not met,
so the item failed and became a task. Nothing else it saw was beside the change, so cycle 1 has
no `Beside:` line.

## Implement, again

`/kyspec-implement archive-a-book` reads the whole change, finds one open task, and works it.
The task was there as soon as the verifier pushed it, so the fix could start before the cycle
was written. The failing test first: unarchive a `reading` book, expect `reading`. It fails. The
cause is in `src/api/books.js`: unarchive rebuilt the book from its title and notes and let
`status` take its default. The fix keeps the status the book had.

Is this a decision? The agent checks: the requirement already says "with the status and notes
it had", so the fix fulfils the spec rather than deciding anything new. No new D-line. Had the
fix required a choice (say, a book archived as `read` coming back as `to-read` on purpose), that
would be a new decision under `## Decisions` and a changed scenario in the spec, in the same
commit (method "Change course in the file").

Commit `5e8d1f4`, push, CI 123 green, `/lantern-deploy` d_0433 live. With the release line the
builder says what the fix puts in doubt:

```
In doubt after cycle 1: nothing more — the fix keeps one field in unarchive; archive is untouched
```

The task is ticked with the SHA, then leaves the file as the run ends, the SHA in the commit
that removes it; Verification keeps the release lines, the latest cycle and that line. The change
touched a user-facing flow, so verify again, in a fresh thread, never this one.

## Verify, cycle 2

A new subagent, given only the change name, reads Why, Specs and Verification. It sees cycle 1
and the builder's line. Its scope is what failed and what is in doubt: one scenario. The two
that passed are kept, named with the cycle and deploy of their pass, and not run again. The
verifier takes the builder's word and reads no diff; had the line been missing, or named the
whole change, it would have run all three. It does what cycle 1 wrote for the item and tries
nothing new: only the first cycle explores.

On the way it sees the page's archive button read "Archive Archive" on a narrow screen. No
requirement in scope covers the button's label, so it is beside the change: the verifier
searches the tracker, finds nothing open, files lantern#14, and names it on the cycle's
`Beside:` line. It adds no task and does not count in the verdict.

```
Verify cycle 2 of 5 — 2026-10-21, a fresh session, against https://lantern.example (d_0433)
Scope: specs/reading-list.md: An archived book leaves the list and keeps its notes (Unarchiving)
Kept: Archiving — pass, cycle 1 on d_0421; Archiving twice — pass, cycle 1 on d_0421
- Unarchiving: pass — set `b_22` to `reading`, `POST /books/b_22/archive` then `POST /books/b_22/unarchive` → `200`; back on the list with status `reading` and both notes
Beside: the page's archive button reads "Archive Archive" at 375 px → lantern#14
Verdict: pass
```

It removes the book it created, commits, and names `/kyspec-finish archive-a-book`. The thread
that built the change drives this loop and stops it on a pass, on an item that makes no
progress, or at the budget of five cycles (method "Verify").

Had the button's fault been harm, a crash or another reader's notes on the page, the issue
would open with `Harm:` and the driving thread would fix it at once, as a commit of its own.
