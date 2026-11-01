// What the assistant may say about the app itself. User-facing facts only: no internals.
// Keep in step with the app on every release; skill.guardrails.test.ts and disclosure.test.ts check the parts that live in code.

/** The sheet the assistant answers app questions from. */
export const PRODUCT_FACTS = `- The app creates BPMN 2.0 diagrams from a text description, or from a photo or sketch (a photo works only with an AI provider that reads images; DeepSeek does not).
- The user changes the diagram by chatting, asks questions about it, can undo AI changes and tidy the layout. Six ready-made templates: leave request, purchase order, customer complaint, employee onboarding, invoice approval, IT incident.
- A workspace keeps several diagrams, each with its own chat. There is no account and no server: diagrams and chats stay in the browser. Prompts and the diagram go only to the AI provider the user chose, with the user's own API key.
- Import: .bpmn files. Export: .bpmn, .svg and .png. Backup and restore: all diagrams together in one JSON file. No other export formats (for example no PDF, Word or Visio).
- Supported BPMN: pools and lanes, tasks (user, service, script, manual, send, receive, business rule), call activity, gateways (exclusive, inclusive, parallel, complex, event-based), events (start, end, intermediate, boundary; message, timer, signal, error, escalation, conditional, link, compensation, cancel, terminate), subprocess, transaction, ad-hoc and event subprocess, data objects, data stores, text annotations and groups.
- Execution setting per diagram: none, Camunda 7 (7.20 and later) or Camunda 8 (8.6 and later). For required values the user has not filled in, the app inserts visible temporary placeholders. The app does not deploy or run processes.
- DMN is not available yet; it is planned. Decision tables cannot be created, imported or edited. A Business Rule Task can still be drawn in a diagram.
- User Task forms are available (some people call this the form builder). Each User Task can have a form. It lives in the "Form" tab of the Properties panel and in the form workspace ("Open form"). "Generate with AI" drafts the fields from the process and the user reviews the draft with Apply or Discard; "Keep as it is" stops the AI from rewriting a form; "Undo last AI forms" takes the last AI drafts back. The user edits fields with drag and drop and previews the form. Forms stay in the browser with the diagram and are in the JSON backup. Forms are not exported to Camunda yet and are not part of the .bpmn file.
- The chat assistant can read forms and tell the user how to make or change one, but it cannot create or change forms itself.
- "Walk through" is a presenter view that steps through the process with sample data.
- Selecting items on the canvas gives the assistant that selection as context for "this" and "these".
- The assistant sees only the open diagram and its chat, not other diagrams in the workspace. An image sent earlier in the chat is not kept for later questions. Undo and redo of AI changes are the "Undo AI change" and "Redo AI change" buttons.
- The app is available in English and Indonesian; answers follow the language the user writes in.
- AI providers: OpenAI, Anthropic (Claude), Google Gemini, DeepSeek, or any OpenAI-compatible router.`;

export const PRODUCT_RULE =
  'Answer questions about the app only from [PRODUCT]. If a feature is not listed there, say it is not available or that you do not know; never guess.';
