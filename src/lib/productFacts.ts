// What the assistant may say about the app itself. User-facing facts only: no internals.
// Keep in step with the app on every release; productFacts.test.ts checks the parts that live in code.

const FORMS_OFF = '- The Form Builder is not available yet; it is being developed. Do not promise a date.';
const FORMS_ON =
  '- User Task forms (new): each User Task can have a form. The AI drafts the fields from the process, and the user edits them with drag and drop and previews the form. Forms stay in the browser with the diagram and are in the JSON backup. Forms are not exported to Camunda yet and are not part of the .bpmn file.';

/** The sheet the assistant answers app questions from. User Task forms are behind a build flag, so one line follows it. */
export const productFacts = (formsEnabled: boolean) => `- The app creates BPMN 2.0 diagrams from a text description, or from a photo or sketch (a photo works only with an AI provider that reads images; DeepSeek does not).
- The user changes the diagram by chatting, asks questions about it, can undo AI changes and tidy the layout. Six ready-made templates: leave request, purchase order, customer complaint, employee onboarding, invoice approval, IT incident.
- A workspace keeps several diagrams, each with its own chat. There is no account and no server: diagrams and chats stay in the browser. Prompts and the diagram go only to the AI provider the user chose, with the user's own API key.
- Import: .bpmn files. Export: .bpmn, .svg and .png. Backup and restore: all diagrams together in one JSON file. No other export formats (for example no PDF, Word or Visio).
- Supported BPMN: pools and lanes, tasks (user, service, script, manual, send, receive, business rule), call activity, gateways (exclusive, inclusive, parallel, complex, event-based), events (start, end, intermediate, boundary; message, timer, signal, error, escalation, conditional, link, compensation, cancel, terminate), subprocess, transaction, ad-hoc and event subprocess, data objects, data stores, text annotations and groups.
- Execution setting per diagram: none, Camunda 7 (7.20 and later) or Camunda 8 (8.6 and later). For required values the user has not filled in, the app inserts visible temporary placeholders. The app does not deploy or run processes.
- DMN is not available yet; it is planned. Decision tables cannot be created, imported or edited. A Business Rule Task can still be drawn in a diagram.
${formsEnabled ? FORMS_ON : FORMS_OFF}
- The app is available in English and Indonesian; answers follow the language the user writes in.
- AI providers: OpenAI, Anthropic (Claude), Google Gemini, DeepSeek, or any OpenAI-compatible router.`;

export const PRODUCT_FACTS = productFacts(import.meta.env.VITE_FORMS === 'true');

export const PRODUCT_RULE =
  'Answer questions about the app only from [PRODUCT]. If a feature is not listed there, say it is not available or that you do not know; never guess.';
