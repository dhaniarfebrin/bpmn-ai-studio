# BPMN AI Studio (on your computer)

Describe a process in plain words and get a BPMN diagram, forms, DMN decisions and a requirements
document. This package runs the app on your own computer and lets you sign in with your ChatGPT
Plus or Pro account, so no API key is needed. API keys still work.

This project is not affiliated with, or endorsed by, OpenAI.

## Install and run

Needs Node 22 or newer.

```bash
npx bpmn-ai-studio
```

or

```bash
npm install -g bpmn-ai-studio
bpmn-ai-studio
```

The app opens at http://127.0.0.1:4141. Stop it with Ctrl+C.

Options: `--no-open`, `--port <number>` (or `BPMN_STUDIO_PORT`), `--help`, `--version`.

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
