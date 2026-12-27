# BPMN AI Studio

[![npm](https://img.shields.io/npm/v/bpmn-ai-studio.svg)](https://www.npmjs.com/package/bpmn-ai-studio)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/dhaniarfebrin/bpmn-ai-studio/blob/main/LICENSE)

**Describe a process in plain words and get a BPMN diagram, forms, DMN decisions and a requirements
document.** It runs on your own computer. Sign in with your ChatGPT Plus or Pro account, or use an
API key.

![A leave request process drawn from a chat message](https://raw.githubusercontent.com/dhaniarfebrin/bpmn-ai-studio/v0.21.0/docs/screenshots/diagram-en.png)

[Full tutorial](https://github.com/dhaniarfebrin/bpmn-ai-studio#-your-first-diagram) · [Features](https://github.com/dhaniarfebrin/bpmn-ai-studio#-features) · [Report a bug](https://github.com/dhaniarfebrin/bpmn-ai-studio/issues)

## Quick start

Needs [Node.js](https://nodejs.org) 22 or newer.

1. Start the app. It opens at http://127.0.0.1:4141; stop it with Ctrl+C.

   ```bash
   npx bpmn-ai-studio
   ```

2. Choose **Continue with ChatGPT**, or paste an API key (OpenAI, Anthropic, Google Gemini, DeepSeek
   or any OpenAI-compatible router).
3. Describe your process, for example: *An employee files a leave request. The manager approves or
   rejects it.*

To install it for good: `npm install -g bpmn-ai-studio`, then run `bpmn-ai-studio`.

## What you can do

- **Draw and change by chatting.** Only what you asked for changes, and you can still edit by hand.
- **Check the diagram.** Each problem gets a card with the step and the fix.
- **Add forms and decision tables** to the steps that need them.
- **Export** BPMN, PNG, PDF, a Word requirements document or a video.

| Problems found, with fixes | Decision tables |
|---|---|
| ![Cards with problems and fixes](https://raw.githubusercontent.com/dhaniarfebrin/bpmn-ai-studio/v0.21.0/docs/screenshots/findings.png) | ![DMN decision table](https://raw.githubusercontent.com/dhaniarfebrin/bpmn-ai-studio/v0.21.0/docs/screenshots/decisions.png) |

The chat answers in the screenshots are written by hand. A real model can make mistakes: check a
diagram before you use it.

## Options

`--no-open`, `--port <number>` (or `BPMN_STUDIO_PORT`), `--help`, `--version`.

Keep the same port: the browser keeps diagrams per address, so another port shows an empty app.

## Sign in

Choose **Continue with ChatGPT** and approve the request in the browser. Requests then use your
ChatGPT plan; see and limit that in [ChatGPT usage settings](https://chatgpt.com/settings/usage).

Prompts and diagram content go from your computer to OpenAI under your ChatGPT account.

## Where the sign-in is stored

In `~/.config/bpmn-ai-studio/chatgpt.json` (set `BPMN_STUDIO_DATA` to use another folder), readable
only by your user on macOS and Linux. It is not stored in the browser. Treat the file as a password.

Use the app only on a computer you do not share. While it runs, other programs and other users on the
same computer can reach it and use your ChatGPT plan. Other websites and other devices cannot.

To use a different ChatGPT account: sign out, stop the app, delete that file, and sign in again.

## Update and remove

- Update: `npm install -g bpmn-ai-studio@latest`, or `npx bpmn-ai-studio@latest`.
- Remove: sign out in Settings, then `npm uninstall -g bpmn-ai-studio` and delete
  `~/.config/bpmn-ai-studio`. You can also disconnect the app in ChatGPT Settings. Diagrams are in
  your browser's storage for http://127.0.0.1:4141; back them up first if you want to keep them.

## License

MIT. This project is not affiliated with, or endorsed by, OpenAI.
