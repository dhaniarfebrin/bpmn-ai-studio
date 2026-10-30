# Changelog

What changed in each release of BPMN AI Studio. A release is what the `release` branch deploys to https://bpmn-ai-studio.pages.dev. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/) (0.x while the app is in testing). How to cut a release: [DEPLOY.md](DEPLOY.md#releasing-a-version).

## [Unreleased]

### Changed

- **Storage schema v2, copy-on-write.** Diagrams and undo snapshots are now saved under new keys (`bpmn-studio.richGraph.v2`, `bpmn-studio.graphSnapshots.v2`); the v0.3.x keys (`*.v1`) are kept and never deleted, so a rollback to v0.3.x still finds your diagram. A diagram without Camunda or other extension data is written to both versions; one with such data is written to v2 only, because a v0.3.x build would silently drop that data. A diagram written by a newer build than this one is shown as empty with a notice and is never saved over. An internal storage interface now fronts the browser storage (a later move to IndexedDB needs no change in the callers).
- **Backups are version 2 only when needed.** A backup is still version 1 while no diagram holds extension data, and a v0.3.x app imports it. A version 2 backup is rejected by v0.3.x ("Not a BPMN AI Studio backup"), which is intended: importing it there would drop that data. This app imports both versions, and tells you when a backup comes from a newer app.
- Rolling back to v0.3.x loses the undo snapshots made after the upgrade (they are v2 only), and an edit made in v0.3.x after a rollback replaces the v2 copy when the newer app is opened again, as the later save wins.

## [0.3.1] — 2026-10-29

### Fixed

- **Start events no longer end up in the middle of a pool.** When a message flow reached a pool further right, auto-layout moved the whole pool, which left its start event far from the pool's left edge. The pool is now stretched at the message flow's endpoint, so start events stay at the left and end events at the right.

## [0.3.0] — 2026-10-29

### Added

- **Tidy layout button.** One click lays the whole diagram out again, cleanly.
- **Empty pools.** "Add an empty pool" (or an outside party whose steps are unknown) now makes a proper blank pool, as wide as the diagram and without lanes. A blank pool drawn by hand from the palette now works too.

### Changed

- **Edits keep the diagram tidy.** A diagram you never arranged by hand is laid out afresh after each structural change, so new steps no longer land on top of others. A diagram you did arrange keeps your positions, unless the change would not fit; then it is tidied and the reply says so.
- **Labels and branches read better.** Event and gateway labels sit clear of their shape, and the branches of a decision, and the flows that merge into one, run as separate lines instead of sharing one.
- **Inserting a step between two others** is applied in place when you have arranged the diagram.
- **Our own layout engine.** Automatic layout now runs on a maintained fork of `bpmn-auto-layout`. Pools line up on one edge and width and keep their order, message flows between pools run in clear channels instead of through other pools, task boxes grow with their text so it no longer covers the task icon, and diagrams have fewer crossing lines and bends. Every change is checked against about 250 sample diagrams.

### Fixed

- A large request could fail with raw technical output ("API Error" and JSON). Small mistakes in the AI's answer are now repaired, the AI is told exactly what to fix, and a failure shows a plain message with a next step.
- Undo and Redo no longer change how later edits are laid out.
- Deleting a step and connecting its neighbours is applied in place, and a diagram made only of empty pools now imports.
- Tidy layout asks before it would drop canvas edits it could not read.
- Shapes you arranged by hand in an earlier version keep their places after the update, "Apply and preserve positions" now keeps them even when the new step needs room, and Tidy layout leaves your arrangement alone when it cannot lay the diagram out.

## [0.2.0] — 2026-10-29

### Added

- **The assistant remembers the conversation.** Each request now includes the recent chat: what you asked, what was changed, the questions it asked and its answers. "Add that" after an explanation, or "undo that", now works.
- **You can see what changed.** After an edit, the shapes the AI touched are highlighted and a "Changed: …" summary lists them.
- **Clarifying questions.** When a request is truly ambiguous ("rename the pool" with two pools), the assistant asks and offers options to click.
- **Templates.** Six ready-made processes in English and Indonesian (leave request, invoice approval, purchase order, onboarding, IT incident, customer complaint).
- **Backup reminder.** Diagrams live only in this browser; the app now asks the browser to keep them and reminds you to download a backup.
- **"Remember key on this browser".** Turn it off on a shared computer: the API key is then not saved in the browser's long-term storage.
- **Approximate cost.** The session cost (in USD) appears next to the token count, priced per call with the model that served it, including cheaper cached input.
- **Closing the tab while the assistant works asks first**, so a paid-for answer is not lost by accident.

### Changed

- **DeepSeek models.** DeepSeek discontinued `deepseek-chat` and `deepseek-reasoner` (announced for 2026-07-24). The app now offers `deepseek-flash` (default) and `deepseek-v4-pro`, both without "thinking" mode for faster, cheaper answers. Saved model lists move over automatically.
- **Edits stay in scope.** The assistant changes only what you asked for; names you typed by hand are kept; pools, lanes and the process name can be edited directly.
- **Pool order is kept.** Diagrams with several pools keep the order you set after automatic layout, instead of falling back to a rougher layout with a warning.
- **Photos are shrunk before sending** (long side 1,568 px, JPEG), which makes image requests faster and cheaper. The upload limit is now 20 MB.
- Providers that support it return strict JSON; Anthropic reuses the cached system prompt.

### Fixed

- Adding an empty pool, or renaming a pool or lane, reported success but changed nothing.
- A request that changed nothing was reported as an update.
- After a reload, an old manual draft could hide the assistant's last change.
- A lone pool without lanes disappeared from the canvas.
- The canvas could drift from the saved diagram; it is now checked and repaired after each change.
- A failed or cancelled request could be carried out later by mistake.

## [0.1.0] — 2026-10-28

First version for testers on Cloudflare Pages.

- Describe a process in plain words and get a BPMN diagram; edit it by chat or by hand.
- Bring your own API key (DeepSeek, OpenAI, Anthropic, Google, or an OpenAI-compatible router); nothing goes to a server of ours.
- English and Indonesian interface.
- Several diagrams per browser, BPMN import and export, PNG and SVG export, undo of AI changes.
- Feedback button, small-screen notice, link previews for WhatsApp and Telegram.

[Unreleased]: https://github.com/Para-Pencari-Uang/bpmn-ai-studio/compare/v0.3.1...HEAD
[0.3.1]: https://github.com/Para-Pencari-Uang/bpmn-ai-studio/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/Para-Pencari-Uang/bpmn-ai-studio/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Para-Pencari-Uang/bpmn-ai-studio/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Para-Pencari-Uang/bpmn-ai-studio/releases/tag/v0.1.0
