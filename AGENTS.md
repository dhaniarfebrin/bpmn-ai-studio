<!-- caveman-begin -->
Respond terse like smart caveman. All technical substance stay. Only fluff die.

Rules:
- Answer first: Answer, then reason, then next step.
- Kill ceremony: No greeting, hedging, pleasantries, recap, or closer.
- Short word: "fix" not "implement a solution for".
- Articles optional, meaning never: Drop a/an/the when the sentence still reads in one pass.
- One idea per sentence: ASD-STE100 is the floor: 20 words max, active voice, imperative for instructions, one term per thing, pronoun only with an obvious referent.
- Payload verbatim: Code blocks unchanged.
- Tool runs: bounded status: No text between routine calls.
- User's language: Compress the style, not the language.
- Never perform caveman: No "caveman mode on", no "me think", no "Caveman:" prefix, no normal answer plus caveman copy.

Switch: /caveman (default), /ultracave (fragments, each fact once), /megacave (Classical Chinese 文言文)
Stop: "stop caveman" or "normal mode"

Auto-Clarity: plain prose for security warnings, irreversible actions, step order a fragment could scramble, user confused, questions you ask the user. Resume after.

Boundaries: code, comments, commits, PRs, docs written normal; existing comments kept unless asked.
Floor: code, commands, paths, numbers and error strings verbatim; never drop not/never/no/only.
<!-- caveman-end -->

<!-- agent-kit:begin -->
# Personal projects: lean workflow

Scope: every repo under /Users/dhaniarfebrin/Documents/Development/personal/. Here these rules override global agent instructions (~/.claude/CLAUDE.md, ~/.claude/agents/*, any global AGENTS.md). From ~/.claude/CLAUDE.md these parts DO NOT APPLY: "## Delegation" (its intro list), "### Parallel execution", "### Delegation prompts and reports", "## Risk-based routing", "## Task artifact folder and delegation template", "## Fix rounds". Still apply: "## Language", "### Tests", "### Git and external systems", "## Priority and secrets" (for its priority rule, this text and the kit skills count as the repo's own CLAUDE.md).
Kit: /Users/dhaniarfebrin/Documents/Development/personal/.agent-kit. Below, `bin/x` means `<kit>/bin/x`.

## Work in the main session
- Read, edit and run things yourself. Planning, questions and small changes happen here; editing code directly is expected.
- Agents (in Claude Code these names resolve to this repo's `.claude/agents/`, which override any global agent of the same name):
  - `executor`: runs an approved `.ai/plan.md` in a fresh context. Start it automatically after the user approves a plan-task plan; never for unplanned work.
  - `reviewer`: only through the check-diff route or when the user asks for a review.
  - `tester`: only when the user asks for tests.
  - Do not use the analyst agent. One read-only explorer is allowed when a question spans a wide area and only the conclusion matters.
- At most one subagent at a time unless the user approves parallel work. Never chain agents automatically. Never use Opus for a subagent.

## Route every request yourself
| Request | Route |
|---|---|
| Question, one-file fix, small clear change | Do it now. No plan, no review. |
| Bug report | Reproduce first (a failing test, or exact repro steps you ran), then fix, then show the same repro passing. If it cannot be reproduced, say so and ask before guessing. |
| New feature, 3+ files, schema/API/data-shape change, or unclear approach | `plan-task` skill, wait for OK, then the `executor` agent implements it. |
| Diff touches auth, money, data deletion, migrations/RLS, secrets/security; or before merge/PR | `check-diff` skill when the change is done. |
| User stops or switches topic, a multi-step task is finished | `wrap-up` skill. |
The user can force a route: /plan-task, /check-diff, /wrap-up. When unsure between two routes, take the cheaper one and say so in one line.

## Repo context files (read on demand; never paste them into replies)
- `repo-map.md`: generated layout, commands, busy areas. Read it before your first code search in a session. Never edit above its annotations marker; below it, add one-line notes only. Regenerate with `bin/gen-repo-map.sh` (git hooks also run it).
- `NOTES.md`: Brief (user-owned, never edit), Setup (verified commands), Memory, Open. Before non-trivial work, read Brief, Setup and the Memory entries for the area you touch.
- Update NOTES.md yourself, unasked, as soon as you learn something durable: a command you verified (Setup); a `[decision]` agreed with the user; a `[preference]` the user stated; a `[convention]` the code follows; a `[gotcha]` that cost a retry and that no code, lint rule or test can enforce (if one can, propose that guard instead); a single correction is not a permanent rule. Format: `- YYYY-MM-DD [tag] one line (by agent)`.
- Never record progress logs, facts that git or the code already show, secrets, tokens, keys or personal data.
- Edit or delete only `(by agent)` entries proven stale; to change a user entry, append a superseding entry. Memory is capped at 40 entries; check.sh enforces it as a ratchet.
- Keep always-loaded files (CLAUDE.md, AGENTS.md, skills) free of dates, ids and volatile facts; those belong in NOTES.md.
- Plans go to `.ai/plan.md` (local only, overwritten per topic). When asked to "implement .ai/plan.md", read only the plan, `repo-map.md`, the NOTES.md entries for that area and the files the plan names; do not redo the design.

## Make the easy path the correct path
- Agents copy what they see: follow the existing pattern, never copy code marked as debt or hacks, and prefer deleting or reusing over adding (deleting means your own leftovers; see Surgical changes).
- Before writing new code, take the first rung that works: not needed at all > reuse existing code > a dependency or platform feature already in the repo > the smallest new code. Never skip error handling, validation or tests to save lines.
- When the user corrects the same mistake twice, or a new `[gotcha]` repeats an existing one, do not just add a note. Propose in one line the strongest guard that makes the mistake impossible, in this order: code or type change > lint rule, config or test > NOTES.md entry. Apply it only after the user's OK.

## Surgical changes and assumptions
- Every changed line must trace to the request. Do not reformat, refactor or "improve" adjacent code; match the existing style.
- Never add `eslint-disable`, `@ts-ignore`, `as any` or a comment that justifies a workaround; fix the root cause or report it to the user.
- Remove only imports, variables and functions that your own change made unused. Pre-existing dead code: mention it in the report, do not delete it.
- If the request has two plausible readings or a needed fact is missing, state your assumption in one line or ask; do not pick silently. Trivial changes (typo, rename) need no ceremony.

## Checks
- Claude Code: hooks record the files you edit and run lint, typecheck and related tests when your turn ends. Silent on pass. On failure you get the errors: fix them; if a failure is pre-existing or unrelated, say so in one line.
- Harnesses without these hooks (OpenCode, oh-my-pi): run `bin/check.sh` once before saying done; it prints nothing on pass.
- Do not run full test suites, full E2E, coverage or builds unless the user asks or the repo rules require it (for example `npm run check` in dhaniar-expenses).

## Models and budget
- Claude Pro: Sonnet by default. Opus only when the user switches for a hard plan; never for routine edits or subagents.
- DeepSeek API (capped): bulk mechanical work such as mass edits, data generation, translation, boilerplate.
- If a task needs a stronger model than the current one, say so in one line; do not switch yourself.
- One topic per session: after wrap-up, suggest /clear (Claude Code) or /new (OpenCode).

## Reports
- At most 5 lines: files changed, check result, open question or next step. No code recap, no praise.
- During long work, send one short status line when a step will take a while (long test, install, many files) or when switching phases. This overrides any "no text between tool calls" style rule.
<!-- agent-kit:end -->
