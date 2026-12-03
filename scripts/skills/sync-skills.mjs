#!/usr/bin/env node
// Skill mirror parity (Phase 151 Theme A). The repo carries each `midnite-*` skill in two mirrors,
// `.agents/skills/` (runtime-neutral, the source; Codex, Antigravity and most other CLIs read it)
// and `.claude/skills/`. The Claude copy adds `argument-hint` / `allowed-tools` frontmatter and
// names `AskUserQuestion` and its other tools; the neutral one says "Invoke with:" and names them in plain words. Those
// differences are intentional and live in the SUBSTITUTIONS table below; anything not in it is drift.
//
//   node scripts/skills/sync-skills.mjs                  audit: print per-skill status, exit 1 on drift
//   node scripts/skills/sync-skills.mjs --json           machine-readable audit
//   node scripts/skills/sync-skills.mjs --lint [--json]  check every skill's script references and flags, SKILL.md drift beyond the
//                                                        SUBSTITUTIONS table, and byte drift of the
//                                                        non-SKILL files between mirrors, and that the onboarding kit
//                                                        is in sync (sync-template.mjs --check); exit 1 on any problem
//   node scripts/skills/sync-skills.mjs --write          propagate bodies from the source mirror
//   node scripts/skills/sync-skills.mjs --write --from claude --skill midnite-sitrep
//
// `--no-llm` is accepted everywhere as a documented no-op: this script has no LLM use.
// Statuses: `identical` (byte-equal), `mirror-variant` (equal once the intentional differences are
// normalised away), `drift` (real content differs), `missing` (absent from a mirror).
// `--write` replaces each target SKILL.md BODY with the source body and keeps the target's own
// frontmatter, so Claude-only keys survive; a missing skill dir is created from the source.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { KIT, run as checkTemplate } from './sync-template.mjs';

export const MIRRORS = ['.agents', '.claude'];
export const CLAUDE_ONLY_KEYS = ['argument-hint', 'allowed-tools'];

/** Split a SKILL.md into `{front, body}`; `front` includes the `---` fences and trailing newline. */
export function splitSkill(text) {
  const m = /^(---\r?\n[\s\S]*?\r?\n---\r?\n)([\s\S]*)$/.exec(text);
  return m ? { front: m[1], body: m[2] } : { front: '', body: text };
}

/**
 * The substitution table: every intentional per-runtime wording difference, as data. Each row is
 * `[claude form, neutral form]`. A byte diff of the two mirrors is the wrong check (the Claude copy names its own
 * tools, the neutral copy says it in plain words), so `normalise` rewrites each Claude form to its neutral form
 * on collapsed whitespace and the mirrors then compare equal. A difference that is NOT a row here is real drift.
 * Rows run in order, so a specific phrase goes above the bare word it contains. The first row is a pattern for
 * the mirror directory in a path (`.claude/skills/x` and `.agents/skills/x` name the same skill).
 * Every row carries a trailing `//` comment saying why that difference is intentional; a new row needs one.
 */
export const SUBSTITUTIONS = [
  [/\.(?:agents|claude)\/skills\//g, '<mirror>/skills/'], // the mirror dir is just where the copy lives; both name the same skill
  ['Use **AskUserQuestion** to present the 5 as options', 'Present the 5 as options'], // AskUserQuestion is a Claude Code tool; other CLIs ask in plain words
  ['rounds of questions via AskUserQuestion to nail', 'rounds of questions to nail'], // AskUserQuestion is Claude-only; neutral copy drops the tool name
  ['Confirm with user via AskUserQuestion.', 'Confirm with user via interactive questions.'], // Claude names its question tool; neutral says interactive questions
  ['One `AskUserQuestion` call, up to four questions', 'One question page, up to four questions'], // Claude-only tool name; neutral says question page
  ['One `AskUserQuestion` page, two `multiSelect` questions', 'One question page, two multi-select questions'], // Claude-only tool name and its multiSelect flag
  ['One `AskUserQuestion`:', 'One question:'], // Claude-only tool name
  ['one `AskUserQuestion` call.', 'one question call.'], // Claude-only tool name
  ['`AskUserQuestion` checkboxes (`multiSelect: true`):', 'multi-select checkboxes:'], // Claude-only tool name and its multiSelect flag
  ['one AskUserQuestion call, four questions', 'one round of four questions to the user'], // Claude-only tool name
  ['Ask one question with `AskUserQuestion`, header', 'Ask one question, header'], // Claude-only tool name
  [/ via AskUserQuestion\b/g, ''], // trailing 'via <tool>' adds nothing in the neutral copy
  ['AskUserQuestion', 'a direct question to the user'], // catch-all for any remaining bare mention of the Claude-only tool
  ['with TodoWrite.', 'with a running task list.'], // TodoWrite is a Claude Code tool; neutral says task list
  ['mirroring its TodoWrite list', 'mirroring its own task list'], // TodoWrite is a Claude Code tool
  ['`$ARGUMENTS`', 'the invocation'], // $ARGUMENTS is Claude's slash-command placeholder; other CLIs have none
  ['an `Explore` agent', 'a dedicated read-only sub-task, if your CLI supports spawning one,'], // Explore is a Claude Code subagent type; other CLIs may lack one
  ['Invokes `Skill({skill: "midnite-build", args: "<phase>"})`', 'Invokes the `midnite-build` skill'], // Skill() is Claude's invocation call; neutral names the skill
  ['offer an **Artifact**: a small', 'offer to build a small'], // Artifact is a Claude-only publish tool
  ['Surface it with **SendUserFile** (the PDF path)', 'Share the PDF file (the path)'], // SendUserFile is Claude-only; neutral shares the path
  ['Under Codex or Antigravity, offer the models that CLI exposes instead.', 'Offer the models your own CLI exposes.'], // the Claude copy lists the other CLIs; neutral is already one of them
  ['Spawn one background `Agent` per unit, `model:` from §1, every call for the wave **in one message**.', "Spawn one background subagent per unit using your CLI's own parallel-subagent mechanism, passing the §1 model where the CLI supports a choice, every launch for the wave together."], // Agent/model: is Claude's spawn call; other CLIs spawn their own way
  ['Schedule with `CronCreate` (`recurring: true`) at the §1 interval, or the `loop` skill if that is already wired up — never both. The cron prompt', "Schedule with your CLI's own recurring facility at the §1 interval (or self-pace by checking back after it) — never two mechanisms. The prompt"], // CronCreate/loop are Claude scheduling tools
  ['`CronDelete` the sitrep job (or stop the loop),', 'cancel the recurring sitrep,'], // CronDelete is a Claude scheduling tool
  ['`SendMessage` it', 'message it'], // SendMessage is Claude's agent-messaging tool
  ['(`SendMessage`)', '(a message)'], // SendMessage is Claude's agent-messaging tool
  ['`TaskStop` it once', 'Close it once'], // TaskStop is a Claude Code tool
  ["this session's transcript (`~/.claude/projects/<cwd-slug>/<session>.jsonl`, the `type==\"user\"` entries)", "this session's own conversation history (the user's messages)"], // the jsonl transcript path is Claude's storage layout
  ['the scratchpad (load the `artifact-design` skill first) and publish it with **Artifact**; otherwise write nothing.', 'the scratchpad and share its path; otherwise write nothing.'], // Artifact publishing is Claude-only
  // A Claude-only paragraph about the Claude-only `allowed-tools` key.
  ['`allowed-tools` drops `Write` and `Edit` to make that cheaper to honour, but it is not a guarantee: `Bash` is here for `gh pr list`, and `gh` can merge as easily as it can list. The constraint above is the real one, and it is on you.', ''], // allowed-tools is a Claude-only frontmatter key, so its explanation is Claude-only too
];

/** Normalise away the intentional per-runtime differences so mirrors can be compared. */
export function normalise(text) {
  const { front, body } = splitSkill(text);
  const keep = front
    .split('\n')
    .filter((l) => !CLAUDE_ONLY_KEYS.some((k) => l.startsWith(`${k}:`)))
    .join('\n');
  let b = body
    .split('\n')
    .filter((l) => !/^\*\*Invoke with:\*\*/.test(l))
    .join('\n')
    .replace(/\s+/g, ' ');
  for (const [from, to] of SUBSTITUTIONS) b = typeof from === 'string' ? b.split(from).join(to) : b.replace(from, to);
  return `${keep.replace(/\s+/g, ' ').trim()}\n${b.replace(/\s+/g, ' ').trim()}`;
}

export function compare(a, b) {
  if (a === b) return 'identical';
  return normalise(a) === normalise(b) ? 'mirror-variant' : 'drift';
}

const listSkills = (root, mirror) => {
  const dir = join(root, mirror, 'skills');
  return existsSync(dir) ? readdirSync(dir).filter((n) => existsSync(join(dir, n, 'SKILL.md'))) : [];
};

/** Audit every skill across mirrors against `source`. Returns `[{skill, mirrors:{<m>:status}}]`. */
export function audit(root, { source = '.agents', only } = {}) {
  const names = [...new Set(MIRRORS.flatMap((m) => listSkills(root, m)))].filter((n) => !only || n === only).sort();
  return names.map((skill) => {
    const src = join(root, source, 'skills', skill, 'SKILL.md');
    const srcText = existsSync(src) ? readFileSync(src, 'utf8') : null;
    const mirrors = {};
    for (const m of MIRRORS) {
      if (m === source) continue;
      const f = join(root, m, 'skills', skill, 'SKILL.md');
      if (srcText === null || !existsSync(f)) mirrors[m] = 'missing';
      else mirrors[m] = compare(srcText, readFileSync(f, 'utf8'));
    }
    return { skill, mirrors };
  });
}

/** Propagate `source` bodies into the other mirrors (see header). Returns the list of written paths. */
export function write(root, { source = '.agents', only } = {}) {
  const written = [];
  for (const { skill } of audit(root, { source, only })) {
    const srcDir = join(root, source, 'skills', skill);
    if (!existsSync(join(srcDir, 'SKILL.md'))) continue;
    const srcSkill = splitSkill(readFileSync(join(srcDir, 'SKILL.md'), 'utf8'));
    for (const m of MIRRORS) {
      if (m === source) continue;
      const dir = join(root, m, 'skills', skill);
      const file = join(dir, 'SKILL.md');
      if (!existsSync(file)) {
        mkdirSync(dir, { recursive: true });
        cpSync(srcDir, dir, { recursive: true });
        written.push(file);
        continue;
      }
      const cur = readFileSync(file, 'utf8');
      const next = splitSkill(cur).front + srcSkill.body;
      if (next !== cur) {
        writeFileSync(file, next);
        written.push(file);
      }
      for (const entry of readdirSync(srcDir)) {
        if (entry !== 'SKILL.md' && !existsSync(join(dir, entry))) cpSync(join(srcDir, entry), join(dir, entry), { recursive: true });
      }
    }
  }
  return written;
}

// ---- --lint ---------------------------------------------------------------------------------------
// Every skill that names a script must name one that exists, with flags that script accepts. The flag
// check is a static scan of the script's source for the literal `--flag` (a `case` arm, an `argv.includes`
// or a documented no-op comment all count), plus the sibling `.mjs` of a `.sh` wrapper. It is static on
// purpose: running `--help` on thirty scripts would execute them, and several have no help at all.

// Only `scripts/skills/` is ours to check: a bare `scripts/render.mjs` or `scripts/tracker-check.mjs` in a
// template belongs to the repo the skill is installed into.
// `--no-llm` is the one flag a skill attaches to a whole step rather than to one command.
const GLOBAL_FLAGS = ['--no-llm'];
const SKILL_ROOTS = ['.agents/skills', '.claude/skills', 'templates/midnite/.agents/skills', 'templates/midnite/.claude/skills', 'templates/media-video/.agents/skills', 'templates/media-video/.claude/skills', 'templates/media-game/skills'];
const SCRIPT_RE = /[\w$.{}<>*/-]*(?:scripts\/skills\/[\w$.{}<>*/-]+|\$\{?\w+\}?[\w$.{}<>*/-]*)\.(?:mjs|sh|js)\b/g;

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const f = join(dir, n);
    if (statSync(f).isDirectory()) walk(f, out);
    else out.push(f);
  }
  return out;
}

/** `--flag` tokens a script's source mentions (and its `.mjs` sibling when it is a `.sh` wrapper). */
export function acceptedFlags(file) {
  let text = readFileSync(file, 'utf8');
  if (file.endsWith('.sh')) {
    const sib = file.replace(/\.sh$/, '.mjs');
    if (existsSync(sib)) text += readFileSync(sib, 'utf8');
  }
  return new Set(text.match(/--[a-z][a-z0-9-]*/g) ?? []);
}

/** Script references in one SKILL.md: `[{line, script, flags}]`. Flags come from the same inline code span
 * or fenced line as the script, plus bare-flag spans (`Add `--no-llm``) on a line that names scripts. */
export function extractRefs(text) {
  const refs = [];
  text.split('\n').forEach((raw, i) => {
    const spans = raw.match(/`[^`]+`/g)?.map((s) => s.slice(1, -1)) ?? [];
    const units = spans.length ? spans : [raw];
    const bare = spans.filter((s) => GLOBAL_FLAGS.includes(s));
    for (const u of units) {
      for (const m of u.matchAll(SCRIPT_RE)) {
        const rest = u.slice(m.index + m[0].length).split(/&&|\||;/)[0];
        refs.push({ line: i + 1, script: m[0], flags: [...new Set([...(rest.match(/(?<![\w-])--[a-z][a-z0-9-]*/g) ?? []), ...bare])] });
      }
    }
  });
  return refs;
}

/** Lint every skill tree under `root`. Returns `[{file, line?, kind, detail}]`. */
export function lint(root) {
  const problems = [];
  const cache = new Map();
  const flagsOf = (f) => cache.get(f) ?? cache.set(f, acceptedFlags(f)).get(f);
  for (const sr of SKILL_ROOTS) {
    for (const f of walk(join(root, sr)).filter((x) => basename(x) === 'SKILL.md')) {
      const rel = relative(root, f);
      for (const r of extractRefs(readFileSync(f, 'utf8'))) {
        if (/[<>*]/.test(r.script)) continue; // a placeholder, not a path
        if (r.script.includes('$')) {
          problems.push({ file: rel, line: r.line, kind: 'undefined-variable', detail: `${r.script} uses a variable no step defines` });
          continue;
        }
        const target = join(root, r.script);
        if (!existsSync(target)) {
          problems.push({ file: rel, line: r.line, kind: 'missing-script', detail: r.script });
          continue;
        }
        for (const flag of r.flags) {
          if (!flagsOf(target).has(flag)) problems.push({ file: rel, line: r.line, kind: 'unknown-flag', detail: `${r.script} does not accept ${flag}` });
        }
      }
    }
  }
  // SKILL.md itself: equal once the SUBSTITUTIONS table is applied, or it is drift. A skill present in one mirror
  // only is flagged when both mirror trees exist (a tree with no `.claude/skills` yet is not a mirror pair).
  // Four trees, two comparisons per kit: the repo's pair plus each shipped kit's pair.
  for (const kit of ['', 'templates/midnite', 'templates/media-video']) {
    const base = join(root, kit);
    const bothMirrors = MIRRORS.every((m) => existsSync(join(base, m, 'skills')));
    for (const { skill, mirrors } of audit(base)) {
      for (const [m, status] of Object.entries(mirrors)) {
        const file = join(kit, m, 'skills', skill, 'SKILL.md');
        if (status === 'drift') problems.push({ file, kind: 'skill-drift', detail: 'differs from the .agents copy beyond the SUBSTITUTIONS table' });
        else if (status === 'missing' && bothMirrors) problems.push({ file, kind: 'skill-missing', detail: `absent from ${m}` });
      }
    }
  }
  // Non-SKILL files (helper scripts, references, templates) must be byte-identical across each pair of mirrors.
  const rels = (dir) => walk(join(root, dir)).map((x) => relative(join(root, dir), x)).filter((x) => basename(x) !== 'SKILL.md');
  const pairs = [['.agents/skills', '.claude/skills'], ['templates/midnite/.agents/skills', 'templates/midnite/.claude/skills'], ['templates/media-video/.agents/skills', 'templates/media-video/.claude/skills']];
  for (const [a, b] of pairs) {
    for (const r of [...new Set([...rels(a), ...rels(b)])].sort()) {
      const fa = join(root, a, r);
      const fb = join(root, b, r);
      if (!existsSync(fa) || !existsSync(fb)) problems.push({ file: existsSync(fa) ? join(a, r) : join(b, r), kind: 'mirror-missing', detail: `absent from ${existsSync(fa) ? b : a}` });
      else if (!readFileSync(fa).equals(readFileSync(fb))) problems.push({ file: join(a, r), kind: 'mirror-drift', detail: `differs from ${join(b, r)}` });
    }
  }
  // The onboarding kit is generated from these skills (sync-template.mjs): a skill change that forgets it fails here.
  if (existsSync(join(root, KIT))) {
    const t = checkTemplate(root);
    if (t.code !== 0) for (const line of t.lines) problems.push({ file: KIT, kind: 'template-drift', detail: line });
  }
  return problems;
}

function main(argv) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const arg = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
  const from = arg('--from');
  const opts = { source: from ? `.${from.replace(/^\./, '')}` : '.agents', only: arg('--skill') };
  if (argv.includes('--lint')) {
    const problems = lint(root);
    if (argv.includes('--json')) console.log(JSON.stringify({ problems }, null, 2));
    else console.log(problems.length ? `${problems.map((p) => `${p.file}${p.line ? `:${p.line}` : ''}  ${p.kind}  ${p.detail}`).join('\n')}\n\n${problems.length} problem(s)` : 'skill lint clean');
    return problems.length ? 1 : 0;
  }
  if (argv.includes('--write')) {
    const files = write(root, opts);
    console.log(files.length ? files.map((f) => `wrote ${f}`).join('\n') : 'nothing to write');
    return 0;
  }
  const rows = audit(root, opts);
  const bad = rows.filter((r) => Object.values(r.mirrors).some((s) => s === 'drift' || s === 'missing'));
  if (argv.includes('--json')) console.log(JSON.stringify({ source: opts.source, rows, drift: bad.map((r) => r.skill) }, null, 2));
  else {
    for (const r of rows) console.log(`${r.skill.padEnd(36)} ${Object.entries(r.mirrors).map(([m, s]) => `${m}:${s}`).join('  ')}`);
    console.log(`\n${rows.length} skills, ${bad.length} with drift or missing copies`);
  }
  return bad.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv.slice(2)));
