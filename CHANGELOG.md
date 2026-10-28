# Changelog

What changed in each release of BPMN AI Studio. A release is what the `release` branch deploys to https://bpmn-ai-studio.pages.dev. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/) (0.x while the app is in testing). How to cut a release: [DEPLOY.md](DEPLOY.md#releasing-a-version).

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

[0.2.0]: https://github.com/Para-Pencari-Uang/bpmn-ai-studio/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Para-Pencari-Uang/bpmn-ai-studio/releases/tag/v0.1.0
