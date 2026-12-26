#!/usr/bin/env node
// check-layout.mjs: the one gate Kyspec ships (METHOD.md "Gates").
//
// Under changes/ it refuses:
//   - an archive directory, at any depth (METHOD.md "Finishing a change": a
//     finished change is deleted; git holds the history)
//   - an entry named with a date prefix, at any depth (the archive's naming)
//   - a change file whose H2 sections are not exactly the seven, in order
//     (METHOD.md "A change")
//   - a change directory without its <name>.md (METHOD.md "A change")
//   - a waiting marker on a task under ## Tasks that is not
//     `(waiting: <name | YYYY-MM-DD | release> — <what unblocks it>)`, that
//     waits on access, that sits anywhere but the start of the task, or that
//     stays on a ticked task (METHOD.md "A change")
// Under ideas/ it refuses:
//   - an idea whose first line is not `status: seed | explored | parked |
//     rejected | adopted` (METHOD.md "Three tiers")
//
// Under specs/ it refuses:
//   - a spec over the budget that specs/over-budget.json does not list, a listed
//     spec over the size listed for it, a line of that list no longer needed,
//     and, read against a commit (--base), a list that grew (METHOD.md "Three
//     tiers")
//
// Outside specs/, changes/ and ideas/, in every file git lists, it refuses:
//   - a decision cited as D-<capability>-<n> that no spec holds as a note, where
//     that capability has notes; and, read against a commit (--base), a cited
//     decision or a cited spec that was there at that commit and is gone
//     (METHOD.md "Three tiers"). A push fails on the files it changed and on
//     what it took out, and is warned of the rest. A file under a path given
//     as --frozen is never edited again (an applied migration) and is not read.
//
// A directory directly under changes/ or ideas/ that is not a change directory
// (it holds no <name>.md of its own name) is a product directory (METHOD.md
// "Products"), and its entries are read the same way, one level down.
//
// Run: node check-layout.mjs [<repository root>] [--base <commit>] [--frozen <path>]…   (exit 1 on any problem)
// With --base, the commit a push began at, the budget's list may not have grown since it, and a citation
// that is not there fails in the files changed since it; without, every such citation is warned of.
// With --frozen <path>, as often as there are such paths, the files under it are not read for citations.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";

export const CHANGE_SECTIONS = Object.freeze([
  "Why",
  "Specs",
  "Prior art",
  "Decisions",
  "Tasks",
  "Surface review",
  "Verification",
]);

export const IDEA_STATUSES = Object.freeze(["seed", "explored", "parked", "rejected", "adopted"]);

// A spec is read whole by the session that works on its capability (METHOD.md "Three tiers").
export const SPEC_BUDGET_BYTES = 60_000;
const BUDGET_LIST = "specs/over-budget.json";

const DATE_PREFIX = /^\d{4}-\d{2}-\d{2}-/;

const RULE = Object.freeze({
  archive:
    "METHOD.md, Finishing a change: a finished change is deleted (git rm changes/<name>); git holds the history, there is no archive",
  sections: `METHOD.md, A change: exactly these H2 sections, in order: ${CHANGE_SECTIONS.join(", ")}`,
  file: "METHOD.md, A change: a change is changes/<name>.md, or changes/<name>/<name>.md beside its attachments",
  status: `METHOD.md, Three tiers: an idea's first line is \`status: ${IDEA_STATUSES.join(" | ")}\``,
  waiting:
    "METHOD.md, A change: a blocked task opens with `(waiting: <name> [on <act>] | <YYYY-MM-DD> | release — <what unblocks it>)` or `(after <task number> — <what>)`; missing access is never a wait, and the marker goes when the task is ticked",
  ideaWaiting:
    "METHOD.md, Three tiers: an open question only a person can answer is a list item that opens with `(waiting: <name> [on <act>] — <question>)`; missing access is never a wait",
  text: "METHOD.md, A change: a change or an idea is plain text, its lines ending in LF or CRLF, so a grep reads every line",
  budget: `METHOD.md, Three tiers: a spec is at most ${SPEC_BUDGET_BYTES} bytes (60 KB), so a session reads the whole of it: say what the system does now, leave to git what it did, or divide the capability`,
  ceiling: `METHOD.md, Three tiers: a spec over the budget keeps the size listed for it as its ceiling: cut as much as the push adds (a decision another one changed, what a fix found), never a requirement the system keeps`,
  list: `METHOD.md, Three tiers: ${BUDGET_LIST} holds the specs that were over the budget when the rule came, each with its size, and the list only shrinks`,
  cited:
    "METHOD.md, Three tiers: a decision cited outside specs/, changes/ and ideas/ is a note in a spec, and no push takes out a decision or a spec that is cited there: take the citation out with it, or cite what says it now",
  checkout:
    "METHOD.md, A change: what is under changes/ and ideas/ is committed as it is checked out, no symlink, no working-tree-encoding or filter attribute, no submodule, and git able to say so, so a grep of the repository reads what the gate reads",
});

// A person's name, as a grep matches it byte for byte: one or more words of ASCII letters, each
// starting with a capital, an apostrophe or hyphen inside a word, one space between them
// ("Tal", "Mary Ann", "O'Brien").
const PERSON = /^[A-Z](?:[A-Za-z'-]*[A-Za-z])?(?: [A-Z](?:[A-Za-z'-]*[A-Za-z])?)*$/;
// A marker's opening holds printable ASCII only, and no backtick: no tab, no other or invisible
// space, no character a reader sees and a grep does not.
const ODD_SPACE = /[^\x20-\x7E]|`/;
const ACT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TASK_REF = /^[0-9][0-9A-Za-z]*(?:\.[0-9A-Za-z]+)*$/;
const NO_ACCESS = "missing access is never a wait: the thread that meets it acquires it";

/** The marker's text up to its closing parenthesis, or null when it never closes. */
function markerText(marker) {
  let depth = 0;
  for (let i = 0; i < marker.length; i++) {
    if (marker[i] === "(") depth++;
    else if (marker[i] === ")" && --depth === 0) return marker.slice(0, i + 1);
  }
  return null;
}

/** Why a waiting marker's <who> is wrong: a person (on an act), a date, or release; in an idea, a person only. */
function whoProblem(who, idea) {
  if (/ on /i.test(who) && !/ on /.test(who)) return `"${who}": " on " before an act is written in lowercase`;
  const act = / on /.test(who) ? /^(.+?) on (.+)$/.exec(who) : null;
  const name = act ? act[1] : who;
  if (/\baccess\b/i.test(name)) return NO_ACCESS;
  if (act) {
    if (!PERSON.test(name) || name === "release") return `an act follows a person's name, never "${name}"`;
    return ACT.test(act[2]) ? null : `"${act[2]}" is not an act id: lowercase words joined by hyphens`;
  }
  if (PERSON.test(who)) return null;
  if (who === "release") return idea ? "an idea's question waits on a person, by name" : null;
  if (/^\p{L}/u.test(who)) {
    return `"${who}": a person's name is one person's, in ASCII letters, each word starting with a capital letter, as the report matches names byte for byte`;
  }
  if (idea) return `"${who}": an idea's question waits on a person, by name`;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(who) ? new Date(`${who}T00:00:00Z`) : null;
  if (date && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(who)) return null;
  return `"${who}" is not a person's name, a date YYYY-MM-DD, or release`;
}

/**
 * Why one marker breaks its form, or null. `raw` is the text from "(waiting" or "(after" on as
 * written; `marker` is the same with inline code replaced, for finding where it closes.
 */
function waitingMarkerProblem(marker, ticked, { raw = marker, idea = false } = {}) {
  if (ticked) return "a ticked task still carries its waiting marker";
  const whole = markerText(marker);
  if (!whole) return "the waiting marker is never closed";
  const dash = raw.indexOf(" — ");
  const head = dash < 0 ? "" : raw.slice(0, dash);
  if (ODD_SPACE.test(head) || / {2}/.test(head) || / $/.test(head)) {
    return `"${head} — \u2026" holds something other than printable ASCII with one space between its words (a tab, a doubled, other or invisible space, a letter outside ASCII, code); a marker's opening is spelled one way, so a grep finds every one`;
  }
  if (/^\(after\b/i.test(whole)) {
    const after = /^\(after (.*?) — (.+)\)$/s.exec(whole);
    return after && TASK_REF.test(after[1]) ? null : `"${whole}" is not \`(after <task number> — <what>)\``;
  }
  const form = /^\(waiting: (.*?) — (.+)\)$/s.exec(whole);
  if (!form || !form[1]) return `"${whole}" is not the waiting marker's form`;
  return whoProblem(form[1], idea);
}

// A fenced code block opens at a line of three or more backticks (with no backtick after them)
// or tildes, after any indentation, and closes at a line of at least as many of the same
// character with nothing after them but spaces. Returns the new fence, or undefined for a line
// that neither opens nor closes one.
function fenceStep(line, fence) {
  const run = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(line);
  if (!run) return undefined;
  if (!fence) return run[1][0] === "`" && run[2].includes("`") ? undefined : { char: run[1][0], length: run[1].length };
  return run[1][0] === fence.char && run[1].length >= fence.length && /^[ \t]*$/.test(run[2]) ? null : undefined;
}

/**
 * [line number, why] for what makes a reader and grep see different lines: a line break other
 * than LF or CRLF (a lone CR, U+0085, U+2028, U+2029, a form feed or vertical tab), or a NUL byte.
 */
export function plainTextProblems(text) {
  const problems = [];
  text.split("\n").forEach((line, index) => {
    if (/\r(?!$)|[\u0085\u2028\u2029\f\v]/.test(line)) {
      problems.push([index + 1, "a line break other than LF or CRLF (a lone CR, U+0085, U+2028, U+2029, a form feed or vertical tab) splits a line where grep does not"]);
    }
    if (line.includes("\0")) problems.push([index + 1, "a NUL byte makes grep read the file as binary"]);
  });
  return problems;
}

// What the kyspec-waiting greps return, read wider than any locale's [[:space:]]: a task's or an
// idea's opening. A line under changes/ or ideas/ that matches is a marker the gate reads, or it
// is refused, so every grep hit is a wait.
const GREP_SPACE = "[\\s\\u0085\\u180e\\u200b]";
const GREP_TASK = new RegExp(`^${GREP_SPACE}*(?:[-*+]|[0-9]+[.)])${GREP_SPACE}+\\[ \\]${GREP_SPACE}+(?:[0-9][0-9A-Za-z]*(?:\\.[0-9A-Za-z]+)*[.)]?${GREP_SPACE}+)?\\((?:waiting: |after )`);
const GREP_IDEA = new RegExp(`^${GREP_SPACE}*(?:[-*+]|[0-9]+[.)])${GREP_SPACE}+\\(waiting: `);
const STRAY =
  "looks like a waiting marker to the kyspec-waiting greps but is none the gate reads (in a fence, outside ## Tasks, in a file that is not a change or an idea, or not an item of its own); quote it in a code span";

/** Every file under dir, at any depth, as [relative path, absolute path]. */
function allFiles(dir, rel) {
  const files = [];
  for (const entry of entries(dir)) {
    const path = `${rel}/${entry.name}`;
    if (entry.isDirectory()) files.push(...allFiles(join(dir, entry.name), path));
    else if (entry.isFile()) files.push([path, join(dir, entry.name)]);
  }
  return files;
}

/** Lines that the greps return under dir but that are not in read (a Map of path to line numbers). */
function strayMarkerProblems(dir, rel, pattern, read) {
  const problems = [];
  for (const [path, abs] of allFiles(dir, rel)) {
    readFileSync(abs, "utf8").split("\n").forEach((line, index) => {
      if (pattern.test(line) && !read.get(path)?.has(index + 1)) problems.push(`${path}:${index + 1} ${STRAY}`);
    });
  }
  return problems;
}

// A list item of any kind (`-`, `*`, `+`, `1.`, `1)`); a task is one with a checkbox,
// and its text may begin with a task number (`3`, `4.2`, `4c.3`, `3)`).
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/;
const TASK_START = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.*)$/;
const TASK_NUMBER = /^[0-9][0-9A-Za-z]*(?:\.[0-9A-Za-z]+)*[.)]?\s+/;
// A code span: a run of backticks closed by a run of the same length (CommonMark).
const CODE_SPAN = /(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g;
// The one spelling a grep finds: the marker's opening, through its " — ", on the item's first
// line, with plain spaces or tabs before it.
const CANON_TASK = /^[ \t]*(?:[-*+]|[0-9]+[.)])[ \t]+\[[ xX]\][ \t]+(?:[0-9][0-9A-Za-z]*(?:\.[0-9A-Za-z]+)*[.)]?[ \t]+)?\((?:waiting:|after) [^\r\n]*? — /;
const CANON_IDEA = /^[ \t]*(?:[-*+]|[0-9]+[.)])[ \t]+\(waiting: [^\r\n]*? — /;
const FIRST_LINE = "a marker's opening, through its \" — \", sits on the item's first line after plain spaces, so a grep finds it";
const NEAR_MISS = /^\(\s+(?:waiting|after)\b/i;

/**
 * The text under `## Tasks`, outside fenced blocks, as entries: a task joined with its wrapped
 * lines ({ line, ticked: true | false, text }), or any other line, a group heading among them
 * ({ line, ticked: null, text }).
 */
function tasksSectionEntries(text) {
  const result = [];
  let fence = null;
  let inTasks = false;
  let task = null;
  text.split(/\r\n?|\n/).forEach((line, index) => {
    const step = fenceStep(line, fence);
    if (step !== undefined) {
      fence = step;
      task = null;
      return;
    }
    const h2 = fence ? null : /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (h2) inTasks = h2[1] === "Tasks";
    if (fence || !inTasks || h2 || !line.trim()) {
      task = null;
      return;
    }
    const start = TASK_START.exec(line);
    if (start && !/^#{1,6}\s/.test(line)) {
      task = { line: index + 1, ticked: start[1] !== " ", text: start[2], first: line };
      result.push(task);
    } else if (task && !LIST_ITEM.test(line) && !/^#{1,6}\s/.test(line)) {
      task.text += ` ${line.trim()}`;
    } else {
      task = null;
      result.push({ line: index + 1, ticked: null, text: line });
    }
  });
  return result;
}

/** [line number, why] for each broken waiting marker under a change's ## Tasks. */
export function waitingMarkerProblems(text) {
  const problems = [];
  for (const entry of tasksSectionEntries(text)) {
    // Inline code quotes a marker as an example; it is not one, and it still holds its place.
    const body = entry.text.replace(CODE_SPAN, "code");
    if (entry.ticked === null) {
      if (/\(waiting\b/i.test(body)) problems.push([entry.line, "a waiting marker opens an open task, never other text under Tasks"]);
      continue;
    }
    const rest = body.replace(TASK_NUMBER, "");
    const raw = entry.text.replace(TASK_NUMBER, "");
    const opens = /^\((?:waiting|after)\b/i.test(rest);
    let opening = null;
    if (NEAR_MISS.test(rest)) opening = `"${rest.slice(0, 40)}\u2026" is not the waiting marker's form`;
    else if (opens) {
      // The form first, then where it sits: a misspelt opening is named as misspelt.
      opening = waitingMarkerProblem(rest, entry.ticked, { raw });
      if (!opening && !CANON_TASK.test(entry.first)) opening = FIRST_LINE;
    }
    if (opening) problems.push([entry.line, opening]);
    if ([...rest.matchAll(/\(waiting\b/gi)].some((match) => match.index > 0)) {
      problems.push([entry.line, "a waiting marker opens the task (after its number), never inside its text"]);
    }
  }
  return problems;
}

/** The H2 headings of a markdown text, skipping fenced code blocks. */
export function h2Headings(text) {
  const headings = [];
  let fence = null;
  for (const line of text.split(/\r\n?|\n/)) {
    const step = fenceStep(line, fence);
    if (step !== undefined) {
      fence = step;
      continue;
    }
    const heading = fence ? null : /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) headings.push(heading[1]);
  }
  return headings;
}

function entries(dir) {
  return readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
}

function isChangeDir(dir, name) {
  return existsSync(join(dir, name, `${name}.md`));
}

/** An idea's list items, each with the lines it wraps onto: { line, first, box, text }. */
function ideaItems(text) {
  const items = [];
  let fence = null;
  let item = null;
  text.split(/\r\n?|\n/).forEach((line, index) => {
    const step = fenceStep(line, fence);
    if (step !== undefined) {
      fence = step;
      item = null;
      return;
    }
    if (fence || !line.trim() || /^#{1,6}\s/.test(line)) {
      item = null;
      return;
    }
    const start = /^\s*(?:[-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?(.*)$/.exec(line);
    if (start) {
      item = { line: index + 1, first: line, box: Boolean(start[1]), text: start[2] };
      items.push(item);
    } else if (item) {
      item.text += ` ${line.trim()}`;
    }
  });
  return items;
}

/** [line number, why] for each list item in an idea that opens with a broken waiting marker. */
export function ideaWaitingProblems(text) {
  const problems = [];
  for (const item of ideaItems(text)) {
    const rest = item.text.replace(CODE_SPAN, "code");
    let why = null;
    if (NEAR_MISS.test(rest)) why = `"${rest.slice(0, 40)}\u2026" is not the waiting marker's form`;
    else if (!/^\(waiting\b/i.test(rest)) continue;
    else if (item.box) why = "an idea's waiting question is a plain list item, no checkbox";
    else {
      why = waitingMarkerProblem(rest, false, { raw: item.text, idea: true });
      if (!why && !CANON_IDEA.test(item.first)) why = FIRST_LINE;
    }
    if (why) problems.push([item.line, why]);
  }
  return problems;
}

/** Archive directories and date-prefixed entries anywhere under changes/. */
export function changeTreeProblems(root = ".") {
  const changes = join(root, "changes");
  if (!existsSync(changes)) return [];
  const problems = [];
  const walk = (dir, rel) => {
    for (const entry of entries(dir)) {
      const path = `${rel}/${entry.name}`;
      if (entry.isDirectory() && entry.name === "archive") {
        problems.push(`${path}/ exists; ${RULE.archive}.`);
        continue;
      }
      if (DATE_PREFIX.test(entry.name)) problems.push(`${path} is named with a date prefix; ${RULE.archive}.`);
      if (entry.isDirectory()) walk(join(dir, entry.name), path);
    }
  };
  walk(changes, "changes");
  return problems;
}

/** Every change file's sections, and every change directory's <name>.md. */
export function changeFileProblems(root = ".") {
  const changes = join(root, "changes");
  if (!existsSync(changes)) return [];
  const problems = [];
  const files = [];
  const collect = (dir, rel, depth) => {
    for (const entry of entries(dir)) {
      const path = `${rel}/${entry.name}`;
      if (entry.isFile()) {
        if (entry.name.endsWith(".md")) files.push(path);
        continue;
      }
      if (!entry.isDirectory() || entry.name === "archive" || DATE_PREFIX.test(entry.name)) continue;
      if (isChangeDir(dir, entry.name)) {
        files.push(`${path}/${entry.name}.md`);
        continue;
      }
      // Not a change directory. At the top level it is a product directory when
      // it holds markdown or directories of its own; a directory of loose
      // attachments is a change that lost its file.
      const inner = entries(join(dir, entry.name));
      const looksLikeProduct = inner.some((e) => e.isDirectory() || e.name.endsWith(".md"));
      if (depth === 0 && looksLikeProduct) collect(join(dir, entry.name), path, 1);
      else problems.push(`${path}/ has no ${entry.name}.md; ${RULE.file}.`);
    }
  };
  collect(changes, "changes", 0);
  const read = new Map();
  for (const file of files.sort()) {
    const text = readFileSync(join(root, file), "utf8");
    const headings = h2Headings(text);
    if (headings.join("\n") !== CHANGE_SECTIONS.join("\n")) {
      problems.push(`${file} has H2 sections [${headings.join(", ")}]; ${RULE.sections}.`);
    }
    for (const [line, why] of plainTextProblems(text)) problems.push(`${file}:${line} ${why}; ${RULE.text}.`);
    for (const [line, why] of waitingMarkerProblems(text)) problems.push(`${file}:${line} ${why}; ${RULE.waiting}.`);
    read.set(file, new Set(tasksSectionEntries(text).filter((entry) => entry.ticked !== null).map((entry) => entry.line)));
  }
  for (const stray of strayMarkerProblems(changes, "changes", GREP_TASK, read)) problems.push(`${stray}; ${RULE.waiting}.`);
  return problems;
}

/** Every idea's first line is its status line. */
export function ideaStatusProblems(root = ".") {
  const ideas = join(root, "ideas");
  if (!existsSync(ideas)) return [];
  const problems = [];
  const check = (dir, rel, depth) => {
    for (const entry of entries(dir)) {
      const path = `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        if (depth === 0) check(join(dir, entry.name), path, 1);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
      const text = readFileSync(join(dir, entry.name), "utf8");
      const first = text.split(/\r\n?|\n/, 1)[0];
      const status = /^status:\s*(.*)$/i.exec(first);
      if (!status || !IDEA_STATUSES.includes(/^[a-z]*/.exec(status[1])[0])) {
        problems.push(`${path} starts "${first.trim()}"; ${RULE.status}.`);
      }
      for (const [line, why] of plainTextProblems(text)) problems.push(`${path}:${line} ${why}; ${RULE.text}.`);
      for (const [line, why] of ideaWaitingProblems(text)) problems.push(`${path}:${line} ${why}; ${RULE.ideaWaiting}.`);
      read.set(path, new Set(ideaItems(text).map((item) => item.line)));
    }
  };
  const read = new Map();
  check(ideas, "ideas", 0);
  for (const stray of strayMarkerProblems(ideas, "ideas", GREP_IDEA, read)) problems.push(`${stray}; ${RULE.ideaWaiting}.`);
  return problems;
}

/**
 * What makes the checkout differ from what git stores, so the gate (reading the checkout) and a
 * grep of the repository (reading git's objects) would see different text: a symlink under
 * changes/ or ideas/ (or either directory itself), and, where git can say, a file there under a
 * `working-tree-encoding` attribute.
 */
export function checkoutProblems(root = ".") {
  const problems = [];
  const files = [];
  const walk = (dir, rel) => {
    for (const entry of entries(dir)) {
      const path = `${rel}/${entry.name}`;
      if (entry.isSymbolicLink()) problems.push(`${path} is a symlink; ${RULE.checkout}.`);
      else if (entry.isDirectory()) walk(join(dir, entry.name), path);
      else if (entry.isFile()) files.push(path);
    }
  };
  for (const top of ["changes", "ideas"]) {
    const dir = join(root, top);
    if (!existsSync(dir)) continue;
    if (lstatSync(dir).isSymbolicLink()) problems.push(`${top}/ is a symlink; ${RULE.checkout}.`);
    else walk(dir, top);
  }
  if (existsSync(join(root, ".git"))) problems.push(...gitStoreProblems(root, files));
  return problems;
}

/**
 * Asked of git, NUL-separated so no file name can break the answer: a file under changes/ or
 * ideas/ with a working-tree-encoding or filter attribute, and a submodule there. When git cannot
 * answer, the gate says so and fails, never passes unchecked.
 */
function gitStoreProblems(root, files) {
  const problems = [];
  const git = (args, input) =>
    execFileSync("git", ["-C", root, ...args], { input, encoding: "utf8", maxBuffer: 1 << 30, stdio: ["pipe", "pipe", "pipe"] });
  try {
    if (files.length > 0) {
      const fields = git(["check-attr", "-z", "--stdin", "working-tree-encoding", "filter"], files.map((f) => `${f}\0`).join("")).split("\0");
      for (let i = 0; i + 2 < fields.length; i += 3) {
        const [path, attribute, value] = [fields[i], fields[i + 1], fields[i + 2]];
        if (value !== "unspecified" && value !== "unset") problems.push(`${path} has ${attribute} ${value}; ${RULE.checkout}.`);
      }
    }
    const staged = git(["ls-files", "-s", "-z", "--", "changes", "ideas"]).split("\0");
    for (const entry of staged) {
      const submodule = /^160000 [0-9a-f]+ \d+\t(.*)$/s.exec(entry);
      if (submodule) problems.push(`${submodule[1]} is a submodule; ${RULE.checkout}.`);
    }
  } catch (error) {
    const why = String(error.stderr || error.message || error).split("\n").find((line) => line.trim()) ?? "no answer";
    problems.push(`git could not say how changes/ and ideas/ are stored (${why.trim()}); ${RULE.checkout}.`);
  }
  return problems;
}

/** The budget's list as an object of path to bytes, or null when the text is not one. */
function budgetList(text) {
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    return null;
  }
  if (!list || typeof list !== "object" || Array.isArray(list)) return null;
  const sound = Object.entries(list).every(([path, bytes]) => /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$)).+\.md$/.test(path) && Number.isInteger(bytes) && bytes > 0);
  return sound ? list : null;
}

/**
 * Every markdown file under specs/ against the budget (METHOD.md "Three tiers"). `before` is the
 * list as it stood when the push began: an object, null when there was no list (the push that
 * adopts the rule makes it), or left out when nothing says (a run by hand).
 */
export function specBudgetProblems(root = ".", { before } = {}) {
  const specs = join(root, "specs");
  if (!existsSync(specs)) return [];
  const listed = existsSync(join(root, BUDGET_LIST));
  const list = listed ? budgetList(readFileSync(join(root, BUDGET_LIST), "utf8")) : {};
  if (!list) return [`${BUDGET_LIST} is not a JSON object of a spec's path under specs/ to its size in bytes; ${RULE.list}.`];
  const problems = [];
  const seen = new Set();
  for (const [path, abs] of allFiles(specs, "specs")) {
    if (!path.endsWith(".md")) continue;
    const key = path.slice("specs/".length);
    const size = statSync(abs).size;
    seen.add(key);
    if (!(key in list)) {
      if (size > SPEC_BUDGET_BYTES) problems.push(`${path} is ${size} bytes; ${RULE.budget}.`);
    } else if (size <= SPEC_BUDGET_BYTES) {
      problems.push(`${path} is ${size} bytes, within the budget; remove its line from ${BUDGET_LIST}; ${RULE.list}.`);
    } else if (size > list[key]) {
      problems.push(`${path} is ${size} bytes, over the ${list[key]} that ${BUDGET_LIST} keeps for it; ${RULE.ceiling}.`);
    }
  }
  for (const key of Object.keys(list)) {
    if (!seen.has(key)) problems.push(`specs/${key} is listed in ${BUDGET_LIST} and is no spec; remove its line; ${RULE.list}.`);
  }
  if (before) {
    for (const [key, bytes] of Object.entries(list)) {
      if (!(key in before)) problems.push(`${BUDGET_LIST} lists ${key}, which it did not when the push began; ${RULE.list}.`);
      else if (bytes > before[key]) problems.push(`${BUDGET_LIST} raises ${key} from ${before[key]} to ${bytes}; ${RULE.list}.`);
    }
  }
  return problems;
}

/**
 * The budget's list as it stood at a commit: { before } with an object, or null when that commit
 * had no list; { problem } when git cannot say, so the gate fails and never passes unchecked.
 */
function budgetListAt(root, commit) {
  const git = (args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "pipe"] });
  try {
    git(["cat-file", "-e", `${commit}^{commit}`]);
    if (!git(["ls-tree", "--name-only", commit, "--", BUDGET_LIST]).trim()) return { before: null };
    const before = budgetList(git(["show", `${commit}:./${BUDGET_LIST}`]));
    // A list that was unreadable then holds nothing to compare with.
    return { before };
  } catch (error) {
    const why = String(error.stderr || error.message || error).split("\n").find((line) => line.trim()) ?? "no answer";
    return { problem: `${BUDGET_LIST}: git could not read the list as it stood at ${commit.slice(0, 12)} (${why.trim()}); ${RULE.list}.` };
  }
}

// A decision's id, as a note opens with it and as code cites it: D-<capability>-<n>.
const ID = "D-[a-z0-9]+(-[a-z0-9]+)*-[0-9]+";
const CITED_ID = /(?<![A-Za-z0-9-])D-([a-z0-9]+(?:-[a-z0-9]+)*)-\d+(?![A-Za-z0-9])/g;
// A note: a list item or a heading that opens with the id, bold or not, in a page that is no change and no idea.
const NOTE_LINE = `^[[:space:]]*([-*+] |#{1,6} )(\\*\\*)?${ID}`;
const NOTE_ID = new RegExp(`^\\s*(?:[-*+] |#{1,6} )(?:\\*\\*)?(${ID})(?![A-Za-z0-9])`);
// A spec's path from the repository's root, or up from the citing file; another tree's (vendor/specs/…) is not read.
const CITED_SPEC = /(?<![\w/.-])((?:\.\.?\/)*)(specs\/[\w./-]*[\w-]\.md)(?![\w-])/g;
const CITES = " cites what is not there: ";
// A page of specs, changes or ideas, the repository's own or a tree's inside it (an example product).
const TIER = /(?:^|\/)(?:specs|changes|ideas)\//;

/** The file a citation problem is in, or null for any other problem: a push fails on it only when it changed that file. */
export function citingFile(problem) {
  const at = problem.indexOf(CITES);
  return at > 0 ? problem.slice(0, at) : null;
}

/**
 * Citations outside specs/, changes/ and ideas/ of what is not there (METHOD.md "Three tiers"), read
 * from the files git lists (tracked, or not yet added and not ignored). A decision no spec holds as a
 * note is one problem for each citing file; an id is read only when its capability has a note
 * somewhere, so a test's own `D-fixture-1` is none. With `base`, the commit a push began at, what was
 * there then and is gone is named too, a decision by the page that held it and a spec by its path:
 * those problems are the push's own, whatever file cites them. A spec that never was a file is not
 * read: code may cite the spec its open change is still to write. `frozen` is the paths whose files
 * are never edited again, such as applied migrations: what one cites cannot be mended, so none is read.
 */
export function citationProblems(root = ".", { base, frozen = [] } = {}) {
  if (!existsSync(join(root, ".git")) || !existsSync(join(root, "specs"))) return [];
  const git = (args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "pipe"] });
  const grep = (args) => {
    try {
      return git(["grep", "-I", "-z", ...args]);
    } catch (error) {
      if (error.status === 1) return ""; // no line matches
      throw error;
    }
  };
  // "<path>\0<line>" for each matching line; with a commit, "<commit>:<path>\0<line>".
  const notesIn = (lines, strip = 0) => {
    const notes = new Map();
    for (const record of lines.split("\n")) {
      const cut = record.indexOf("\0");
      const page = cut === -1 ? "" : record.slice(strip, cut);
      const id = cut === -1 || /(?:^|\/)(?:changes|ideas)\//.test(page) ? null : NOTE_ID.exec(record.slice(cut + 1))?.[1];
      if (id && !notes.has(id)) notes.set(id, page);
    }
    return notes;
  };
  let held, cited;
  try {
    held = notesIn(grep(["--untracked", "-E", "-e", NOTE_LINE, "--", "*.md"]));
    cited = grep(["--untracked", "-n", "-E", "-e", ID, "-e", "specs/[A-Za-z0-9._/-]+\\.md", "--", "."]);
  } catch (error) {
    const why = String(error.stderr || error.message || error).split("\n").find((line) => line.trim()) ?? "no answer";
    return [`git could not list what cites a decision or a spec (${why.trim()}); ${RULE.cited}.`];
  }
  const capabilities = new Set([...held.keys()].map((id) => id.replace(/-\d+$/, "")));
  const unread = (file) => TIER.test(file) || frozen.some((path) => file === path || file.startsWith(path.replace(/\/*$/, "/")));
  const missing = new Map(); // a citing file -> the ids it cites that no spec holds, in the order met
  const citedBy = new Map(); // an id no spec holds, or a spec that is no file -> the files that cite it
  const cite = (what, file) => {
    if (!citedBy.has(what)) citedBy.set(what, new Set());
    citedBy.get(what).add(file);
  };
  for (const record of cited.split("\n")) {
    const [file, , ...rest] = record.split("\0");
    if (rest.length === 0 || unread(file)) continue;
    const line = rest.join("\0");
    for (const [id] of line.matchAll(CITED_ID)) {
      if (held.has(id) || !capabilities.has(id.replace(/-\d+$/, ""))) continue;
      if (!missing.has(file)) missing.set(file, []);
      if (!missing.get(file).includes(id)) missing.get(file).push(id);
      cite(id, file);
    }
    for (const [, up, spec] of line.matchAll(CITED_SPEC)) {
      const path = up ? normalize(join(dirname(file), up, spec)) : spec;
      if (path.startsWith("specs/") && !(existsSync(join(root, path)) && statSync(join(root, path)).isFile())) cite(path, file);
    }
  }
  const by = (what) => {
    const files = [...citedBy.get(what)].sort();
    return files.slice(0, 5).join(", ") + (files.length > 5 ? ` and ${files.length - 5} more` : "");
  };
  const problems = [];
  if (base) {
    try {
      const before = notesIn(grep(["-E", "-e", NOTE_LINE, base, "--", "*.md"]), base.length + 1);
      const taken = new Map(); // the page that held a note when the push began -> the cited ids it lost
      for (const [id, page] of before) {
        if (held.has(id) || !citedBy.has(id)) continue;
        if (!taken.has(page)) taken.set(page, []);
        taken.get(page).push(id);
      }
      for (const page of [...taken.keys()].sort()) {
        problems.push(`${page} no longer holds ${taken.get(page).map((id) => `${id} (cited in ${by(id)})`).join(", ")}; ${RULE.cited}.`);
      }
      const specsThen = new Set(git(["ls-tree", "-r", "-z", "--name-only", base, "--", "specs"]).split("\0"));
      for (const spec of [...citedBy.keys()].filter((what) => specsThen.has(what)).sort()) {
        problems.push(`${spec} is gone, and is cited in ${by(spec)}; ${RULE.cited}.`);
      }
    } catch {
      // A commit git cannot read is the budget rule's to report; nothing is compared here.
    }
  }
  for (const file of [...missing.keys()].sort()) problems.push(`${file}${CITES}${missing.get(file).join(", ")}; ${RULE.cited}.`);
  return problems;
}

/** The files changed since a commit, in the checkout or not yet added, or null when git cannot say. */
function changedSince(root, commit) {
  const git = (args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
  try {
    return new Set([...git(["diff", "--name-only", "-z", commit, "--"]).split("\0"), ...git(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0")].filter(Boolean));
  } catch {
    return null;
  }
}

/** Every problem under root. `base` is the commit a push began at, for the rules that compare with it; `frozen`, the paths never edited again. */
export function layoutProblems(root = ".", { base, frozen } = {}) {
  const then = base && existsSync(join(root, "specs")) ? budgetListAt(root, base) : {};
  return [
    ...checkoutProblems(root),
    ...changeTreeProblems(root),
    ...changeFileProblems(root),
    ...ideaStatusProblems(root),
    ...(then.problem ? [then.problem] : specBudgetProblems(root, "before" in then ? { before: then.before } : {})),
    ...citationProblems(root, { base, frozen }),
  ];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const flag = args.indexOf("--base");
  const base = flag === -1 ? undefined : args.splice(flag, 2)[1];
  const frozen = [];
  for (let at = args.indexOf("--frozen"); at !== -1; at = args.indexOf("--frozen")) frozen.push(...args.splice(at, 2).slice(1));
  const root = args[0] ?? ".";
  // A citation that is not there fails in a file changed since the base, and is warned of anywhere else.
  const changed = base ? changedSince(root, base) : null;
  const problems = [];
  const warned = [];
  for (const problem of layoutProblems(root, { base, frozen })) {
    const file = citingFile(problem);
    (file !== null && !changed?.has(file) ? warned : problems).push(problem);
  }
  const why = base ? "in a file this push did not change" : "with no push to read (--base <commit>)";
  for (const problem of warned.slice(0, 20)) process.stdout.write(`check-layout: not failed, ${why}: ${problem}\n`);
  const more = warned.length - 20;
  if (more > 0) process.stdout.write(`check-layout: not failed, ${why}: ${more} more ${more === 1 ? "file cites" : "files cite"} what is not there\n`);
  for (const problem of problems) process.stderr.write(`check-layout: ${problem}\n`);
  if (problems.length === 0) process.stdout.write(`check-layout: ok (${root})\n`);
  process.exit(problems.length === 0 ? 0 : 1);
}
