import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  CHANGE_SECTIONS,
  changeFileProblems,
  changeTreeProblems,
  citationProblems,
  citingFile,
  h2Headings,
  ideaStatusProblems,
  layoutProblems,
  SPEC_BUDGET_BYTES,
  specBudgetProblems,
} from "./check-layout.mjs";

const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** A temp tree from { "relative/path.md": "content" } (a bare array means empty files). */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), "kyspec-layout-"));
  roots.push(root);
  const map = Array.isArray(files) ? Object.fromEntries(files.map((f) => [f, ""])) : files;
  for (const [rel, content] of Object.entries(map)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

const sevenSections = CHANGE_SECTIONS.map((s) => `## ${s}\n\ntext\n`).join("\n");
const change = `# a-change\n\nSource: owner/repo#1\n\n${sevenSections}`;

describe("h2Headings", () => {
  it("lists H2 headings in order and ignores other levels", () => {
    assert.deepEqual(h2Headings("# T\n\n## Why\n\n### Requirement: x\n\n## Specs\n"), ["Why", "Specs"]);
  });
  it("skips headings inside fenced code blocks", () => {
    const text = "## Why\n\n```md\n## Not a section\n```\n\n~~~\n## Nor this\n~~~\n\n## Specs\n";
    assert.deepEqual(h2Headings(text), ["Why", "Specs"]);
  });
});

describe("changeTreeProblems", () => {
  it("accepts a tree with no changes directory", () => {
    assert.deepEqual(changeTreeProblems(tree(["README.md"])), []);
  });
  it("refuses an archive directory at the top or inside a product", () => {
    const top = changeTreeProblems(tree(["changes/archive/old/old.md"]));
    assert.equal(top.length, 1);
    assert.match(top[0], /^changes\/archive\/ exists; METHOD\.md, Finishing a change/);
    const nested = changeTreeProblems(tree(["changes/app/archive/old/old.md"]));
    assert.match(nested[0], /^changes\/app\/archive\/ exists/);
  });
  it("refuses a date-prefixed change but not a dated attachment inside one", () => {
    const problems = changeTreeProblems(tree(["changes/2026-10-07-foo/foo.md", "changes/bar/bar.md", "changes/bar/notes-2026-10-07.md"]));
    assert.equal(problems.length, 1);
    assert.match(problems[0], /^changes\/2026-10-07-foo is named with a date prefix/);
  });
});

describe("changeFileProblems", () => {
  it("accepts a single-product layout: files and <name>/<name>.md directories", () => {
    assert.deepEqual(changeFileProblems(tree({ "changes/foo.md": change, "changes/bar/bar.md": change, "changes/bar/spike.sh": "" })), []);
  });
  it("accepts a product-nested layout", () => {
    assert.deepEqual(changeFileProblems(tree({ "changes/app/foo.md": change, "changes/app/bar/bar.md": change, "changes/site/baz.md": change })), []);
  });
  it("refuses a change with a missing, extra or reordered section", () => {
    const missing = change.replace("## Prior art\n\ntext\n", "");
    const extra = `${change}\n## Notes\n\nmore\n`;
    const reordered = change.replace("## Why\n\ntext\n\n## Specs", "## Specs\n\ntext\n\n## Why");
    for (const [name, text] of Object.entries({ missing, extra, reordered })) {
      const problems = changeFileProblems(tree({ [`changes/${name}.md`]: text }));
      assert.equal(problems.length, 1, name);
      assert.match(problems[0], new RegExp(`^changes/${name}\\.md has H2 sections \\[.*\\]; METHOD\\.md, A change: exactly these H2 sections`));
    }
  });
  it("does not count a heading inside a fenced block as a section", () => {
    const fenced = change.replace("## Verification\n\ntext\n", "## Verification\n\n```\n## Verify cycle\n```\n");
    assert.deepEqual(changeFileProblems(tree({ "changes/foo.md": fenced })), []);
  });
  it("refuses a change directory without its <name>.md", () => {
    const nested = changeFileProblems(tree(["changes/app/foo/other.md"]));
    assert.equal(nested.length, 1);
    assert.match(nested[0], /^changes\/app\/foo\/ has no foo\.md; METHOD\.md, A change/);
    const attachmentsOnly = changeFileProblems(tree(["changes/foo/spike.sh"]));
    assert.equal(attachmentsOnly.length, 1);
    assert.match(attachmentsOnly[0], /^changes\/foo\/ has no foo\.md/);
  });
});

describe("waiting markers", () => {
  const withTasks = (lines) => change.replace("## Tasks\n\ntext\n", `## Tasks\n\n${lines.join("\n")}\n`);
  const problemsFor = (lines) => changeFileProblems(tree({ "changes/foo.md": withTasks(lines) }));

  it("accepts a person, a date and a release, after a task number, with dashes and parentheses in the what", () => {
    assert.deepEqual(problemsFor([
      "- [ ] (waiting: Dana — the store attestation (her account)) Submit the listing.",
      "- [ ] 4.2 (waiting: 2026-12-01 — the 14-day ledger — then contact owners) Review the ledger.",
      "- [ ] (waiting: release — the next CLI publish) Release the template text.",
      "- [ ] (waiting: Mary O'Neil — the domain transfer) Point the domain.",
      "- [ ] 4c.3 (waiting: Tal — the re-issue named in 10.2) Re-issue the key.",
      "- [ ] Make the gate refuse `(waiting: access — x)` and `- [x] y (waiting: Dana — z)` quoted as examples.",
      "- [x] Done with evidence, abc1234.",
    ]), []);
  });
  it("refuses a marker anywhere but the start of the task, open or ticked", () => {
    const problems = problemsFor([
      "- [ ] Check the export as a member (waiting: access — a member sign-in).",
      "- [x] Publish the export to the store (waiting: Dana — the store attestation).",
      "- [ ] 2.1 Ship it (Waiting on release).",
      "- [ ] (waiting: Dana — the attestation) then (waiting: release — the publish) Two markers.",
    ]);
    assert.equal(problems.length, 4);
    for (const problem of problems) assert.match(problem, /a waiting marker opens the task.*; METHOD\.md, A change/);
  });
  it("reads a task as a whole list item: wrapped lines, numbered and + lists", () => {
    assert.deepEqual(problemsFor([
      "- [ ] (waiting: Dana — the store",
      "  attestation (her account)) Submit the listing.",
      "1. [ ] (waiting: release — the next publish) Release the template.",
      "+ [ ] 3.1 (waiting: 2026-12-01 — the ledger) Review it.",
    ]), []);
    const problems = problemsFor([
      "- [ ] Check the export as a member, then",
      "  (waiting: access — a member sign-in) record it.",
      "- [x] Publish the export to the store",
      "  (waiting: Dana — the store attestation).",
      "1. [ ] (waiting: access — a sign-in) Verify it.",
      "2. [x] (waiting: release — the publish) Ticked.",
      "+ [ ] Ship it (waiting: Dana — the click).",
      "",
      "Prose under Tasks that waits (waiting: Tal — a decision) is no task.",
    ]);
    assert.equal(problems.length, 6);
    assert.match(problems[0], /^changes\/foo\.md:\d+ .*a waiting marker opens the task/);
    assert.match(problems[2], /missing access is never a wait/);
    assert.match(problems[3], /ticked/);
    assert.match(problems[5], /a waiting marker opens an open task/);
  });
  it("reads group headings under Tasks, a `3)` task number, and code spans of any backtick run", () => {
    assert.deepEqual(problemsFor([
      "### 2. Store",
      "- [ ] 3) (waiting: Dana — the store attestation) Publish the listing.",
      "- [ ] Quote ``(waiting: access — x)`` and ```a `tick` (waiting: access — y)``` as examples.",
    ]), []);
    const problems = problemsFor([
      "### 2. Member checks (waiting: access — a member sign-in)",
      "- [ ] 2.1 Check the export as a member.",
      "",
      "#### 3. Store (waiting: Dana — the store attestation)",
      "- [x] 3.1 Published — 2026-11-17.",
    ]);
    assert.equal(problems.length, 2);
    for (const problem of problems) assert.match(problem, /a waiting marker opens an open task, never other text under Tasks/);
  });
  it("reads files saved with Windows line endings, and refuses access anywhere in <who>", () => {
    const crlf = (text) => text.replace(/\n/g, "\r\n");
    const good = withTasks([
      "- [ ] (waiting: release — the next publish) Release it.",
      "- [ ] 2.1 (waiting: Dana — the store",
      "  attestation) Submit the listing.",
    ]);
    const bad = withTasks(["- [ ] (waiting: access — a sign-in) Verify it.", "- [x] (waiting: release — x) Ticked."]);
    assert.deepEqual(changeFileProblems(tree({ "changes/foo.md": crlf(good) })), []);
    assert.equal(changeFileProblems(tree({ "changes/foo.md": crlf(bad) })).length, 2);
    assert.deepEqual(ideaStatusProblems(tree({ "ideas/a.md": crlf("status: seed\n\n# A\n") })), []);
    const access = problemsFor(["- [ ] (waiting: AWS access — the SSO login) Read the logs."]);
    assert.equal(access.length, 1);
    assert.match(access[0], /missing access is never a wait/);
  });
  it("reads markers only under Tasks, outside fenced blocks, and refuses a marker-shaped line anywhere else", () => {
    const verification = change
      .replace("## Verification\n\ntext\n", "## Verification\n\n- [ ] (waiting: Dana — not a task here)\n")
      .replace("## Tasks\n\ntext\n", "## Tasks\n\n```md\n- [ ] (waiting: Dana — an example)\n```\n");
    const problems = changeFileProblems(tree({ "changes/foo.md": verification }));
    assert.equal(problems.length, 2);
    for (const problem of problems) assert.match(problem, /quote it in a code span/);
    const quoted = change
      .replace("## Verification\n\ntext\n", "## Verification\n\n- [ ] `(waiting: access — quoted)`\n")
      .replace("## Tasks\n\ntext\n", "## Tasks\n\n```md\n- `(waiting: access — quoted)`\n```\n");
    assert.deepEqual(changeFileProblems(tree({ "changes/foo.md": quoted })), []);
  });
  it("refuses access, a malformed marker, an invalid date, and a ticked task that kept its marker", () => {
    const problems = problemsFor([
      "- [ ] (waiting: access — a member sign-in) Verify the news page.",
      "- [ ] (waiting: Access to the org — membership) Read the receiver.",
      "- [ ] (waiting: Dana) No what.",
      "- [ ] (waiting on Dana — the click) Not the form.",
      "- [ ] (waiting: 2026-13-40 — a date that is none) Wait.",
      "- [ ] (waiting: dana@example.com — an address, not a name) Wait.",
      "- [ ] (waiting: Dana — never closed",
      "- [x] (waiting: release — the publish) Ticked, marker left on.",
    ]);
    assert.equal(problems.length, 8);
    for (const problem of problems) assert.match(problem, /^changes\/foo\.md:\d+ .*; METHOD\.md, A change: a blocked task opens with/);
    assert.match(problems[0], /missing access is never a wait/);
    assert.match(problems[1], /missing access is never a wait/);
    assert.match(problems[7], /ticked/);
  });
});

describe("acts and dependencies", () => {
  const withTasks = (lines) => change.replace("## Tasks\n\ntext\n", `## Tasks\n\n${lines.join("\n")}\n`);
  const problemsFor = (lines) => changeFileProblems(tree({ "changes/foo.md": withTasks(lines) }));

  it("accepts a person wait on a declared act, a one-off, and a wait on another task", () => {
    assert.deepEqual(problemsFor([
      "- [ ] (waiting: Dana on phone — check the export on her phone) Accept the export.",
      "- [ ] 2.1 (waiting: Dana on openai-platform — submit the plugin) Submit it.",
      "- [ ] (waiting: Dana — pick the launch day) Launch.",
      "- [ ] 3 (after 2.1 — the plugin is listed) Announce it.",
      "- [ ] Ship it (after 5.3 lands, in prose).",
      "- [x] 6.4 `wallets send` (after `kms-wallet-signer` 3.2 lands): done — abc1234.",
      "- [ ] (waiting: Dana on aws-access — grant the role) Read the logs.",
    ]), []);
  });
  it("refuses a malformed act, an act on a date, an after without a task, and a ticked after", () => {
    const problems = problemsFor([
      "- [ ] (waiting: Dana on Phone Check — x) A.",
      "- [ ] (waiting: 2026-12-01 on phone — x) B.",
      "- [ ] (after — x) C.",
      "- [ ] (after the deploy — x) D.",
      "- [x] (after 2 — x) E.",
      "- [ ] (waiting: access on phone — x) F.",
    ]);
    assert.equal(problems.length, 6);
    assert.match(problems[0], /"Phone Check" is not an act id/);
    assert.match(problems[1], /an act follows a person's name/);
    assert.match(problems[2], /\(after <task number> — <what>\)/);
    assert.match(problems[3], /\(after <task number> — <what>\)/);
    assert.match(problems[4], /ticked/);
    assert.match(problems[5], /missing access is never a wait/);
  });
});

describe("one spelling, so a grep finds every wait", () => {
  const withTasks = (lines) => change.replace("## Tasks\n\ntext\n", `## Tasks\n\n${lines.join("\n")}\n`);
  it("refuses extra spaces inside a marker", () => {
    const problems = changeFileProblems(tree({ "changes/foo.md": withTasks([
      "- [ ] (waiting:  Dana — x) A.",
      "- [ ] (waiting: Dana  — x) B.",
      "- [ ] (waiting: Dana  on phone — x) C.",
      "- [ ] (waiting: Dana on  phone — x) D.",
      "- [ ] (after  2 — x) E.",
    ]) }));
    assert.equal(problems.length, 5);
    for (const problem of problems) assert.match(problem, /one space/);
  });
  it("refuses a checkbox on an idea's waiting question", () => {
    const problems = ideaStatusProblems(tree({ "ideas/a.md": "status: seed\n\n- [ ] (waiting: Dana — pick the name)\n" }));
    assert.equal(problems.length, 1);
    assert.match(problems[0], /a plain list item, no checkbox/);
  });
});

describe("the marker's opening is on one plain line", () => {
  const withTasks = (lines) => change.replace("## Tasks\n\ntext\n", `## Tasks\n\n${lines.join("\n")}\n`);
  const problemsFor = (lines) => changeFileProblems(tree({ "changes/foo.md": withTasks(lines) }));
  it("accepts a marker whose what wraps after its opening", () => {
    assert.deepEqual(problemsFor([
      "- [ ] (waiting: Dana on phone — check the export",
      "  on her phone) Accept it.",
      "- [ ] 2.1 (after 2 — the plugin",
      "  is listed) Announce it.",
    ]), []);
  });
  it("refuses an opening split across lines, a number alone, a no-break space, a lowercase name and a spaced parenthesis", () => {
    const problems = problemsFor([
      "- [ ] (waiting: Dana on phone",
      "  — check it) A.",
      "",
      "- [ ] (waiting: Dana on phone —",
      "  check it) B.",
      "",
      "- [ ] 2.",
      "  (waiting: Dana — x) C.",
      "",
      "- [ ] (after",
      "  2 — publish) D.",
      "",
      "- [ ]\u00A0(waiting: Dana — x) E.",
      "- [ ] (waiting: dana — x) F.",
      "- [ ] ( waiting: Dana — x) G.",
    ]);
    assert.equal(problems.length, 7);
    for (const problem of problems.slice(0, 5)) assert.match(problem, /first line/);
    assert.match(problems[5], /capital/);
    assert.match(problems[6], /not the waiting marker's form/);
  });
});

describe("waits in ideas", () => {
  it("reads a question that wraps, and refuses one whose opening is split or follows a no-break space", () => {
    assert.deepEqual(ideaStatusProblems(tree({ "ideas/a.md": "status: seed\n\n- (waiting: Dana — pick the name\n  for the launch)\n" })), []);
    const problems = ideaStatusProblems(tree({ "ideas/b.md": "status: seed\n\n- (waiting: Dana on phone\n  — x)\n\n-\u00A0(waiting: Dana — y)\n" }));
    assert.equal(problems.length, 2);
    for (const problem of problems) assert.match(problem, /first line/);
  });
  it("checks a list item that opens with a marker, and leaves prose alone", () => {
    const ok = tree({
      "ideas/a.md": "status: seed\n\n# A\n\n## Open questions\n\n- (waiting: Dana — pick the name) Which name?\n- Prose may say (waiting for a worker) and `(waiting: access — x)`.\n",
    });
    assert.deepEqual(ideaStatusProblems(ok), []);
    const bad = ideaStatusProblems(tree({
      "ideas/b.md": "status: seed\n\n- (waiting: access — a sign-in) Read it.\n* (waiting: Dana) No what.\n",
    }));
    assert.equal(bad.length, 2);
    assert.match(bad[0], /^ideas\/b\.md:3 missing access is never a wait.*; METHOD\.md, Three tiers/);
    assert.match(bad[1], /^ideas\/b\.md:4 /);
  });
});

describe("what the gate accepts, a grep finds", () => {
  const withTasks = (lines) => change.replace("## Tasks\n\ntext\n", `## Tasks\n\n${lines.join("\n")}\n`);
  const problemsFor = (lines) => changeFileProblems(tree({ "changes/foo.md": withTasks(lines) }));
  const idea = (lines) => ideaStatusProblems(tree({ "ideas/a.md": `status: seed\n\n${lines.join("\n")}\n` }));
  it("refuses a tab, an invisible or other space, or code in a marker's opening", () => {
    const lines = [
      "- [ ] (waiting: \tDana on phone — x) A.",
      "- [ ] (waiting: Dana\t — x) B.",
      "- [ ] (waiting: Dana on phone\t — x) C.",
      "- [ ] (waiting: Dana\u3000 — x) D.",
      "- [ ] (waiting: Dana\uFEFF — x) E.",
      "- [ ] (waiting: Dana\u2003on phone — x) F.",
      "- [ ] (waiting: 2026-11-10\t — x) G.",
      "- [ ] (waiting: Dana `on phone` — x) H.",
      "- [ ] (after\u00A02 — x) I.",
    ];
    const problems = problemsFor(lines);
    assert.equal(problems.length, lines.length);
    for (const problem of problems) assert.match(problem, /one space between its words/);
    assert.equal(idea(["- (waiting: \tDana — x)", "- (waiting: Dana\u00A0— x)"]).length, 2);
  });
  it("refuses a lone carriage return and a NUL byte, and keeps CRLF", () => {
    const lone = changeFileProblems(tree({ "changes/foo.md": withTasks(["- [ ] A.\r- [ ] (waiting: access — x) B."]) }));
    assert.ok(lone.some((p) => /line break other than LF or CRLF/.test(p)));
    const nul = changeFileProblems(tree({ "changes/foo.md": withTasks(["- [ ] A.\0"]) }));
    assert.ok(nul.some((p) => /NUL byte/.test(p)));
    assert.ok(ideaStatusProblems(tree({ "ideas/a.md": "status: seed\r- (waiting: access — x)\n" })).some((p) => /line break other than LF or CRLF/.test(p)));
    for (const separator of ["\u2028", "\u2029", "\u0085", "\f", "\v"]) {
      const odd = changeFileProblems(tree({ "changes/foo.md": withTasks([`- [ ] A.${separator}B.`]) }));
      assert.ok(odd.some((p) => /line break other than LF or CRLF/.test(p)), JSON.stringify(separator));
    }
    assert.deepEqual(changeFileProblems(tree({ "changes/foo.md": withTasks(["- [ ] (waiting: Dana — x) A."]).replace(/\n/g, "\r\n") })), []);
  });
  it("reads a marker or refuses it, wherever a fence opens or closes", () => {
    const kinds = (lines) => problemsFor(lines).map((p) => (/quote it in a code span/.test(p) ? "stray" : /never a wait/.test(p) ? "access" : p));
    // A line with an info string never closes a fence: the marker inside is a stray, the one after the close is read.
    assert.deepEqual(kinds(["```", "a", "```js", "- [ ] (waiting: Dana — x) inside.", "```", "- [ ] (waiting: access — x) A."]), ["access", "stray"]);
    // Backticks after the run: inline code, not a fence, so the marker is read.
    assert.deepEqual(kinds(["```inline``` here", "- [ ] (waiting: access — x) A."]), ["access"]);
    // A shorter run does not close a longer fence.
    assert.deepEqual(kinds(["````", "```", "- [ ] (waiting: Dana — x) quoted.", "````", "- [ ] (waiting: access — x) A."]), ["access", "stray"]);
    // Whatever the gate takes for a fence, a marker-shaped line in it is refused, never skipped.
    assert.deepEqual(kinds(["    ```", "- [ ] (waiting: Dana — x) quoted.", "    ```"]), ["stray"]);
    assert.deepEqual(kinds(["```\t", "- [ ] (waiting: Dana — x) quoted.", "```\t"]), ["stray"]);
  });
  it("refuses a marker-shaped line in an attachment, any file under changes/ or ideas/, or a heading's section", () => {
    const attached = changeFileProblems(tree({
      "changes/foo/foo.md": withTasks(["- [ ] (waiting: Dana — x) A."]),
      "changes/foo/notes.md": "## Tasks\n\n- [ ] (waiting: Dana — x) in an attachment\n",
      "changes/foo/log.txt": "- [ ] (after 2 — x) in a log\n",
    }));
    assert.deepEqual(attached.map((p) => p.split(" ")[0]), ["changes/foo/log.txt:1", "changes/foo/notes.md:3"]);
    const ideas = ideaStatusProblems(tree({
      "ideas/a.md": "status: seed\n\n```\n- (waiting: Dana — fenced)\n```\n",
      "ideas/p/q/deep.md": "- (waiting: Dana — two levels down)\n",
    }));
    assert.deepEqual(ideas.map((p) => p.split(" ")[0]), ["ideas/a.md:4", "ideas/p/q/deep.md:1"]);
  });
  it("takes a name as one person's, capitalised words, and \" on \" in lowercase", () => {
    for (const who of ["Dana via phone", "Dana and Sam", "Dana.", "Dana's team", "Tal's father and mother"]) {
      assert.match(problemsFor([`- [ ] (waiting: ${who} — x) A.`])[0], /one person's, in ASCII letters/, who);
    }
    // Letters outside ASCII, and invisible ones, are refused: a grep matches a name byte for byte.
    for (const who of ["Zo\u00EB", "Dana\u034F", "Da\u3164na", "Dana\uFE0F", "\u0414ana", "Dan\u0430"]) {
      assert.match(problemsFor([`- [ ] (waiting: ${who} — x) A.`])[0], /printable ASCII/, who);
    }
    assert.match(problemsFor(["- [ ] (waiting: Dana On phone — x) A."])[0], /written in lowercase/);
    assert.deepEqual(problemsFor(["- [ ] (waiting: Mary Ann — x) A.", "- [ ] (waiting: O'Brien on phone — x) B.", "- [ ] (waiting: DANA — x) C."]), []);
  });
  it("names a misspelt opening as misspelt, before where it sits", () => {
    assert.match(problemsFor(["- [ ] (after — x) A."])[0], /is not `\(after <task number> — <what>\)`/);
    assert.match(problemsFor(["- [ ] (waiting: Dana on Phone Check — x) A."])[0], /is not an act id/);
  });
  it("lets an idea's question wait on a person only", () => {
    for (const marker of ["(waiting: 2026-11-10 — x)", "(waiting: release — x)"]) {
      assert.match(idea([`- ${marker}`])[0], /waits on a person/, marker);
    }
    assert.deepEqual(idea(["- (waiting: Dana on phone — x)"]), []);
  });
});

describe("ideaStatusProblems", () => {
  it("accepts every status, a reason after a dash, and product nesting", () => {
    const ok = tree({
      "ideas/a.md": "status: seed\n\n# A\n",
      "ideas/b.md": "status: explored\n",
      "ideas/c.md": "status: parked — waits on a second customer\n",
      "ideas/d.md": "status: rejected — duplicates specs/x.md\n",
      "ideas/e.md": "status: adopted — changes/e.md\n",
      "ideas/app/f.md": "Status: explored\n",
      "ideas/app/notes.txt": "not an idea",
    });
    assert.deepEqual(ideaStatusProblems(ok), []);
  });
  it("refuses an idea whose first line is not a status", () => {
    const problems = ideaStatusProblems(tree({ "ideas/a.md": "# A\n\nstatus: seed\n", "ideas/b.md": "status: maybe\n" }));
    assert.equal(problems.length, 2);
    assert.match(problems[0], /^ideas\/a\.md starts "# A"; METHOD\.md, Three tiers/);
    assert.match(problems[1], /^ideas\/b\.md starts "status: maybe"/);
  });
});

describe("a spec fits its budget", () => {
  const spec = (bytes) => "x".repeat(bytes);
  const over = SPEC_BUDGET_BYTES + 1;
  const list = (entries) => `${JSON.stringify(entries, null, 2)}\n`;

  it("accepts a tree with no specs, and specs at the budget or under it", () => {
    assert.deepEqual(specBudgetProblems(tree(["README.md"])), []);
    assert.deepEqual(specBudgetProblems(tree({ "specs/a.md": spec(SPEC_BUDGET_BYTES), "specs/app/b.md": "# B\n", "specs/c/c.md": "# C\n" })), []);
  });
  it("refuses a spec over the budget, in a product or a spec's directory too, and counts no attachment", () => {
    const problems = specBudgetProblems(tree({ "specs/a.md": spec(over), "specs/app/b.md": spec(over), "specs/app/c/c.md": spec(over), "specs/app/c/fixture.json": spec(over * 2) }));
    assert.equal(problems.length, 3);
    assert.match(problems[0], new RegExp(`^specs/a\\.md is ${over} bytes; METHOD\\.md, Three tiers: a spec is at most ${SPEC_BUDGET_BYTES} bytes`));
    assert.match(problems[1], /^specs\/app\/b\.md is /);
    assert.match(problems[2], /^specs\/app\/c\/c\.md is /);
  });
  it("holds a listed spec to the size listed for it", () => {
    const files = { "specs/app/big.md": spec(90_000), "specs/over-budget.json": list({ "app/big.md": 90_000 }) };
    assert.deepEqual(specBudgetProblems(tree(files)), []);
    const grown = specBudgetProblems(tree({ ...files, "specs/app/big.md": spec(90_001) }));
    assert.equal(grown.length, 1);
    assert.match(grown[0], /^specs\/app\/big\.md is 90001 bytes, over the 90000 that specs\/over-budget\.json keeps for it; .*cut as much as the push adds/);
    assert.deepEqual(specBudgetProblems(tree({ ...files, "specs/app/big.md": spec(70_000) })), [], "a listed spec may shrink under its ceiling");
  });
  it("asks for the line of a spec that fits the budget, or is gone, to be removed", () => {
    const fits = specBudgetProblems(tree({ "specs/a.md": spec(SPEC_BUDGET_BYTES), "specs/over-budget.json": list({ "a.md": 90_000, "gone.md": 70_000 }) }));
    assert.equal(fits.length, 2);
    assert.match(fits[0], /^specs\/a\.md is 60000 bytes, within the budget; remove its line from specs\/over-budget\.json/);
    assert.match(fits[1], /^specs\/gone\.md is listed in specs\/over-budget\.json and is no spec; remove its line/);
  });
  it("refuses a list that grew or a ceiling that rose since the push began, and lets one be made where there was none", () => {
    const root = tree({ "specs/a.md": spec(80_000), "specs/b.md": spec(70_000), "specs/over-budget.json": list({ "a.md": 80_000, "b.md": 70_000 }) });
    assert.deepEqual(specBudgetProblems(root), []);
    assert.deepEqual(specBudgetProblems(root, { before: null }), [], "the list is made when the rule is adopted");
    assert.deepEqual(specBudgetProblems(root, { before: { "a.md": 80_000, "b.md": 75_000, "c.md": 90_000 } }), [], "a line may go and a ceiling may come down");
    const problems = specBudgetProblems(root, { before: { "a.md": 79_000 } });
    assert.equal(problems.length, 2);
    assert.match(problems[0], /^specs\/over-budget\.json raises a\.md from 79000 to 80000; .*the list only shrinks/);
    assert.match(problems[1], /^specs\/over-budget\.json lists b\.md, which it did not when the push began; .*the list only shrinks/);
  });
  it("refuses a list that is not spec paths and sizes", () => {
    for (const text of ["not json", "[]", '{"a.md": "big"}', '{"a.md": -1}', '{"../a.md": 70000}', "null"]) {
      const problems = specBudgetProblems(tree({ "specs/a.md": "# A\n", "specs/over-budget.json": text }));
      assert.equal(problems.length, 1, text);
      assert.match(problems[0], /^specs\/over-budget\.json is not a JSON object of a spec's path under specs\/ to its size in bytes/);
    }
  });
  it("reads the list as it stood at a commit, from git, and says so when git cannot", () => {
    const root = tree({ "specs/a.md": spec(80_000), "README.md": "x\n" });
    const git = (...args) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
    git("init", "-q", "-b", "main");
    git("add", "-A");
    git("commit", "-q", "-m", "a spec over the budget");
    const none = git("rev-parse", "HEAD");
    writeFileSync(join(root, "specs", "over-budget.json"), list({ "a.md": 80_000 }));
    git("add", "-A");
    git("commit", "-q", "-m", "the list");
    const listed = git("rev-parse", "HEAD");
    assert.deepEqual(layoutProblems(root, { base: none }), [], "no list at the base: this push makes it");
    assert.deepEqual(layoutProblems(root, { base: listed }), []);
    writeFileSync(join(root, "specs", "a.md"), spec(85_000));
    writeFileSync(join(root, "specs", "over-budget.json"), list({ "a.md": 85_000 }));
    const raised = layoutProblems(root, { base: listed });
    assert.equal(raised.length, 1);
    assert.match(raised[0], /^specs\/over-budget\.json raises a\.md from 80000 to 85000/);
    const unknown = layoutProblems(root, { base: "0123456789abcdef0123456789abcdef01234567" });
    assert.equal(unknown.length, 1);
    assert.match(unknown[0], /^specs\/over-budget\.json: git could not read the list as it stood at 0123456789ab/);
    const cli = (...args) => {
      try { return execFileSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "check-layout.mjs"), root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (error) { return error.stderr; }
    };
    assert.match(cli("--base", listed), /^check-layout: specs\/over-budget\.json raises a\.md from 80000 to 85000/);
    assert.match(cli(), /^check-layout: ok/);
  });
});

describe("layoutProblems", () => {
  it("is the union of the three checks", () => {
    const root = tree({ "changes/archive/x/x.md": change, "changes/y.md": "## Why\n", "ideas/z.md": "# Z\n" });
    assert.equal(layoutProblems(root).length, 3);
  });
  it("holds the specs to their budget too", () => {
    const problems = layoutProblems(tree({ "specs/a.md": "x".repeat(SPEC_BUDGET_BYTES + 1) }));
    assert.equal(problems.length, 1);
    assert.match(problems[0], /^specs\/a\.md is /);
  });
  it("passes the example product and the migrated tree in this repository", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    assert.deepEqual(layoutProblems(join(here, "examples", "lantern")), []);
    assert.deepEqual(layoutProblems(join(here, "examples", "migration", "after")), []);
  });
});

describe("what the gate reads is what git stores", () => {
  const dana = (lines) => change.replace("## Tasks\n\ntext\n", `## Tasks\n\n${lines.join("\n")}\n`);
  it("refuses a symlink under changes/ or ideas/, and either directory as a symlink", () => {
    const root = tree({ "elsewhere/foo.md": dana(["- [ ] (waiting: Dana — x) A."]), "ideas/a.md": "status: seed\n" });
    mkdirSync(join(root, "changes"));
    symlinkSync(join(root, "elsewhere/foo.md"), join(root, "changes/foo.md"));
    assert.ok(layoutProblems(root).some((p) => /^changes\/foo\.md is a symlink/.test(p)));
    const linked = tree({ "real/foo.md": dana(["- [ ] (waiting: Dana — x) A."]) });
    symlinkSync(join(linked, "real"), join(linked, "changes"));
    assert.ok(layoutProblems(linked).some((p) => /^changes\/ is a symlink/.test(p)));
  });
  it("refuses a file under a working-tree-encoding attribute, asked of git", () => {
    const root = tree({
      "changes/foo.md": dana(["- [ ] (waiting: Dana — x) A."]),
      "ideas/a.md": "status: seed\n",
      ".gitattributes": "ideas/*.md working-tree-encoding=UTF-16LE-BOM\n",
    });
    execFileSync("git", ["init", "-q", root]);
    const problems = layoutProblems(root);
    assert.ok(problems.some((p) => /^ideas\/a\.md has working-tree-encoding UTF-16LE-BOM/.test(p)), problems.join("\n"));
    assert.ok(!problems.some((p) => /^changes\/foo\.md has working-tree-encoding/.test(p)));
  });
  it("takes a name whose words end in a letter", () => {
    const problemsFor = (who) => changeFileProblems(tree({ "changes/foo.md": dana([`- [ ] (waiting: ${who} — x) A.`]) }));
    for (const who of ["Dana'", "Dana-", "X'", "Z''"]) assert.match(problemsFor(who)[0], /one person's/, who);
    assert.deepEqual(problemsFor("O'Brien"), []);
  });
});

describe("git can say how changes/ and ideas/ are stored, and they are stored as checked out", () => {
  const dana = (lines) => change.replace("## Tasks\n\ntext\n", `## Tasks\n\n${lines.join("\n")}\n`);
  it("refuses a filter attribute under changes/ or ideas/", () => {
    const root = tree({
      "changes/foo.md": dana(["- [ ] (waiting: Dana — x) A."]),
      "ideas/a.md": "status: seed\n",
      ".gitattributes": "changes/*.md filter=lfs\n",
    });
    execFileSync("git", ["init", "-q", root]);
    assert.ok(layoutProblems(root).some((p) => /^changes\/foo\.md has filter lfs/.test(p)));
  });
  it("refuses a submodule under changes/ or ideas/", () => {
    const root = tree({ "ideas/a.md": "status: seed\n" });
    execFileSync("git", ["init", "-q", root]);
    execFileSync("git", ["-C", root, "update-index", "--add", "--cacheinfo", "160000,1111111111111111111111111111111111111111,changes/sub"]);
    assert.ok(layoutProblems(root).some((p) => /^changes\/sub is a submodule/.test(p)));
  });
  it("fails, never passes unchecked, when git cannot answer", () => {
    const root = tree({ "changes/foo.md": dana(["- [ ] (waiting: Dana — x) A."]), ".git": "gitdir: /nonexistent/kyspec-gate-test\n" });
    assert.ok(layoutProblems(root).some((p) => /^git could not say how changes\/ and ideas\/ are stored/.test(p)));
  });
  it("reads a file name holding a newline or a quote without losing the answer", () => {
    const root = tree({
      "changes/foo.md": dana(["- [ ] (waiting: Dana — x) A."]),
      'changes/x\n"y.txt': "notes\n",
      ".gitattributes": "changes/foo.md working-tree-encoding=UTF-16LE-BOM\n",
    });
    execFileSync("git", ["init", "-q", root]);
    const problems = layoutProblems(root);
    assert.ok(problems.some((p) => /^changes\/foo\.md has working-tree-encoding UTF-16LE-BOM/.test(p)), problems.join("\n"));
    assert.ok(!problems.some((p) => /git could not say/.test(p)), problems.join("\n"));
  });
});

describe("a cited decision exists", () => {
  const notes = (...ids) => `# A\n\n## Design notes\n\n${ids.map((id) => `- **${id}. A choice.** Why. Rejects: the other.\n`).join("")}`;
  /** A repository of these files, committed, with git to run in it. */
  const repo = (files) => {
    const root = tree(files);
    const git = (...args) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
    git("init", "-q", "-b", "main");
    git("add", "-A");
    git("commit", "-q", "-m", "first");
    return { root, git };
  };
  const cli = (root, ...args) => {
    const file = join(dirname(fileURLToPath(import.meta.url)), "check-layout.mjs");
    try {
      return { code: 0, out: execFileSync(process.execPath, [file, root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), err: "" };
    } catch (error) {
      return { code: error.status, out: error.stdout, err: error.stderr };
    }
  };

  it("reads nothing where there are no specs, or no repository to list the files of", () => {
    assert.deepEqual(citationProblems(tree({ "src/a.js": "// D-a-9\n" })), []);
    assert.deepEqual(citationProblems(tree({ "specs/a.md": notes("D-a-1"), "src/a.js": "// D-a-9, specs/gone.md\n" })), []);
  });
  it("refuses a cited decision that no spec holds", () => {
    const { root } = repo({
      "specs/a.md": notes("D-a-1"),
      "specs/app/b.md": "# B\n\n### D-b-1: a note under a heading\n\nWhy.\n",
      "docs/principles.md": "- **D-method-3. A note in a page of principles.** Why.\n",
      "src/fine.js": "// D-a-1 and D-b-1, D-method-3 (specs/a.md, ../specs/app/b.md)\n",
      "src/gone.js": "// why: D-a-2, and D-a-1's reason\nconst x = 1; // D-a-2 again, D-b-7 to D-b-9\n",
    });
    const problems = citationProblems(root);
    assert.deepEqual(problems.map((p) => p.split(";")[0]), ["src/gone.js cites what is not there: D-a-2, D-b-7, D-b-9"]);
    assert.match(problems[0], /; METHOD\.md, Three tiers: a decision cited outside specs\/, changes\/ and ideas\/ is a note in a spec/);
    assert.deepEqual(problems.map(citingFile), ["src/gone.js"]);
    assert.equal(citingFile("specs/a.md is 70000 bytes; METHOD.md, Three tiers"), null);
  });
  it("reads no citation in a spec, a change or an idea, no id of a capability that has no note, and no spec that never was a file", () => {
    const { root } = repo({
      "specs/a.md": `${notes("D-a-1")}\nSee D-a-7 and specs/old.md.\n`,
      "changes/x.md": "D-a-8, specs/planned.md\n\n- **D-a-8. A decision still in its change.**\n",
      "ideas/y.md": "status: seed\n\nD-a-9\n",
      "examples/shop/specs/cart.md": notes("D-cart-1"),
      "examples/shop/changes/z.md": "D-cart-2\n",
      "src/a.js": "// D-fixture-1 is a test's own string, ID-a-5 and D-a-1x are no ids, vendor/specs/x.md is another tree's\n// specs/planned.md is the spec an open change is still to write\n",
    });
    assert.deepEqual(citationProblems(root), []);
    assert.deepEqual(citationProblems(root, { base: "HEAD" }), []);
    writeFileSync(join(root, "src", "a.js"), "// D-a-8\n");
    assert.deepEqual(citationProblems(root).map((p) => p.split(";")[0]), ["src/a.js cites what is not there: D-a-8"], "a note in a change is none");
  });
  it("reads a file not yet added, and leaves out what git ignores", () => {
    const { root } = repo({ "specs/a.md": notes("D-a-1"), ".gitignore": "build/\n" });
    mkdirSync(join(root, "build"));
    writeFileSync(join(root, "build", "out.js"), "// D-a-2\n");
    writeFileSync(join(root, "new.js"), "// D-a-3\n");
    assert.deepEqual(citationProblems(root).map((p) => p.split(";")[0]), ["new.js cites what is not there: D-a-3"]);
  });
  it("names the spec a push took a cited decision out of", () => {
    const { root, git } = repo({ "specs/a.md": notes("D-a-1", "D-a-2", "D-a-3"), "src/a.js": "// D-a-2\n", "src/b.js": "// D-a-2, D-a-3\n" });
    const base = git("rev-parse", "HEAD");
    writeFileSync(join(root, "specs", "a.md"), notes("D-a-1"));
    const problems = citationProblems(root, { base });
    assert.deepEqual(problems.map((p) => p.split(";")[0]), [
      "specs/a.md no longer holds D-a-2 (cited in src/a.js, src/b.js), D-a-3 (cited in src/b.js)",
      "src/a.js cites what is not there: D-a-2",
      "src/b.js cites what is not there: D-a-2, D-a-3",
    ]);
    assert.equal(citingFile(problems[0]), null);
    assert.ok(layoutProblems(root, { base }).includes(problems[0]));
  });
  it("reads no file under a path that is never edited again", () => {
    const { root, git } = repo({ "specs/a.md": notes("D-a-1", "D-a-2"), "db/migrations/001.sql": "-- D-a-2, D-a-7\n", "db/migrations.js": "// D-a-8\n", "src/a.js": "// D-a-9\n" });
    const base = git("rev-parse", "HEAD");
    writeFileSync(join(root, "specs", "a.md"), notes("D-a-1"));
    for (const frozen of [["db/migrations"], ["db/migrations/"]]) {
      assert.deepEqual(citationProblems(root, { base, frozen }).map((p) => p.split(";")[0]), [
        "db/migrations.js cites what is not there: D-a-8",
        "src/a.js cites what is not there: D-a-9",
      ]);
    }
    const run = cli(root, "--frozen", "db/migrations", "--base", base, "--frozen", "src");
    assert.equal(run.code, 0, run.err);
    assert.match(run.out, /not failed, in a file this push did not change: db\/migrations\.js cites/);
    assert.doesNotMatch(run.out, /001\.sql|src\/a\.js/);
  });
  it("names a cited spec a push took away, from the root or up from the citing file", () => {
    const { root, git } = repo({ "specs/a.md": notes("D-a-1"), "specs/app/b.md": "# B\n", "src/a.js": "// specs/app/b.md\n", "docs/deep/b.md": "[b](../../specs/app/b.md), specs/a.md\n" });
    const base = git("rev-parse", "HEAD");
    assert.deepEqual(citationProblems(root, { base }), []);
    rmSync(join(root, "specs", "app", "b.md"));
    assert.deepEqual(citationProblems(root), [], "with no commit to read against, nothing says it ever was a file");
    assert.deepEqual(citationProblems(root, { base }).map((p) => p.split(";")[0]), ["specs/app/b.md is gone, and is cited in docs/deep/b.md, src/a.js"]);
  });
  it("fails a push on the files it changed and on a decision it took out, and warns of the rest", () => {
    const { root, git } = repo({ "specs/a.md": notes("D-a-1"), "src/old.js": "// D-a-5\n", "src/kept.js": "// D-a-1\n" });
    const base = git("rev-parse", "HEAD");
    const untouched = cli(root, "--base", base);
    assert.equal(untouched.code, 0, untouched.err);
    assert.match(untouched.out, /^check-layout: not failed, in a file this push did not change: src\/old\.js cites what is not there: D-a-5/m);
    assert.match(untouched.out, /^check-layout: ok/m);
    assert.equal(cli(root).code, 0, "with no push to read, a citation is warned of");
    writeFileSync(join(root, "src", "kept.js"), "// D-a-1, D-a-6\n");
    const changed = cli(root, "--base", base);
    assert.equal(changed.code, 1);
    assert.match(changed.err, /^check-layout: src\/kept\.js cites what is not there: D-a-6/m);
    assert.doesNotMatch(changed.err, /src\/old\.js/);
    writeFileSync(join(root, "src", "kept.js"), "// D-a-1\n");
    writeFileSync(join(root, "specs", "a.md"), notes("D-a-9"));
    const removed = cli(root, "--base", base);
    assert.equal(removed.code, 1);
    assert.match(removed.err, /^check-layout: specs\/a\.md no longer holds D-a-1 \(cited in src\/kept\.js\)/m);
  });
});
