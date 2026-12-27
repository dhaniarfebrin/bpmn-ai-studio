# Changelog

What changed in each release of BPMN AI Studio. A release is what the `release` branch deploys to https://bpmn-ai-studio.pages.dev. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/) (0.x while the app is in testing). How to cut a release: [DEPLOY.md](DEPLOY.md#releasing-a-version).

## [0.21.1] — 2026-12-28

### Changed

- **The npm page explains the app with pictures.** A short quick start, what you can do, and search keywords. The app itself is unchanged.

## [0.21.0] — 2026-12-28

### Added

- **Run it on your own computer, with Continue with ChatGPT.** A small local server opens the app at http://127.0.0.1:4141 and signs in with your ChatGPT Plus or Pro account, so no API key is needed. API keys and routers still work. The sign-in stays in a file on your computer. Tested on macOS only.
- **An outline before a large new diagram.** A new diagram from a request of 11 to 60 words first shows its phases and decisions. Draw it, skip it, or type a correction.
- **One card per problem.** Ask the chat to check your diagram and each problem gets a card with the step, the fix, **Show on diagram** and **Apply**.
- **Answers appear while they are written.** Scroll up and the chat stays where you are reading. Stop drops the unfinished answer.
- **A wider Assistant.** Drag the panel's edge to resize it, or choose **Widen for reading**. Replies show headings, lists, code and tables.

### Changed

- **New diagrams follow BPMN modelling rules more closely.** Decisions sit in the lane of the step they judge. A step that nothing leads to, or that splits with no gateway, gets one repair call. An edit that causes either gets one small follow-up edit.
- **Your diagrams now live in IndexedDB.** IndexedDB is the default storage; the browser's localStorage is limited to about 5 MB and writes block the page, while IndexedDB has far more room. The first time you open this version your diagrams are copied over; the old localStorage copy is kept and never written, so you can roll back for one release. Building with `VITE_STORAGE_IDB=0` opts out and keeps the localStorage starter. If your browser blocks IndexedDB (a private window in some browsers), the app keeps using localStorage. After going back to an older build, changes made there are merged at the next load (a diagram changed on both sides keeps the newer one and a "(copy from older version)" diagram), and if IndexedDB cannot be opened after a migration a blocking screen explains it instead of showing an old copy. Known limits: if you go back to an older version and edit, deleted diagrams come back and a rename-only change is lost.

### Fixed

- **The model you pick is remembered.** Before, reloading the page went back to the default model.
- **Undo after Reset diagram brings back the diagram you reset.** Before, it went back to the version before the last edit. The reset dialog now says what is deleted for good.
- **A share link no longer touches your saved diagrams.** Opening a shared diagram does not read or write the workspace, and the share viewer now uses the browser language instead of the saved app language.

## [0.20.0] — 2026-11-11

### Added

- **Interview mode.** On an empty canvas, "Interview me" asks one question at a time (what the process is about, what starts it, the first step, the next steps, who decides, what happens on a no, how it ends) and grows the diagram from your answers. Each question comes with a few picks you can click or ignore; "No more steps" and "No decision here" skip ahead, and saying "enough" stops at any time (at most 12 questions). If the question model fails, a fixed question is asked instead. An answer that is a question ("what does this do?") leaves the interview and is answered as usual.

### Fixed

- **An opinion prompt without question words is answered.** "Bagus nggak alurnya" no longer gets "what should change?"; the intent check now runs before the vague-request check.

## [0.19.0] — 2026-11-10

### Fixed

- **The chat answers instead of editing when you ask for advice, a review or an analysis.** "Review this diagram", "kasih saran" or "is this process correct" no longer change the diagram, and a failed intent check now answers. An answer that recommends changes ends with buttons that apply each one.

## [0.18.0] — 2026-11-10

### Added

- **A vague request on a diagram gets a question.** With a diagram on the canvas, a short request that names no change, such as "bagusin dong" or "make it better", asks what to change and offers four picks instead of guessing. One small model check decides; if it fails, the request runs as before. A request that names a change, asks a question, follows up on the chat or has a selection is never held.
- **Step notes in the requirements document.** A "Step notes" panel in the workspace takes what the diagram cannot say: input, output, failure handling and notes for a service task, channel, recipient and content for a send task, SLA and assignment for a user task. A filled field replaces the "to confirm" mark of that step. An open question gets an answer box and moves to "answered" (its Q number stays retired), and each non-functional item takes a target value. Notes of a deleted step are removed with a notice. They are stored with the document (and the backup), not in the diagram. The element Documentation note in the Properties panel now says it becomes the step's purpose in the document.
- **Spec pack for developers and coding agents.** In the SRS, "Spec pack" downloads a .zip: the process step by step (`steps/`), the diagram, the forms, the acceptance criteria as Gherkin, the open questions and a snippet for AGENTS.md. An item still to confirm stays marked `[?]` and the snippet tells the agent not to build it.

### Changed

- **The empty-canvas question reaches more first prompts.** A short first prompt that names no subject, such as "bikinin yang bagus", now asks what to draw too, judged by one small model check that fails open. A question about the app ("does it support DMN?") is never held.
- **The SRS reads the process step by step.** Each step has a card in order: a user task shows its form and field table, a gateway its rule, a task with an error path its exception, and the acceptance criteria sit at the decision they test. Requirement numbers are unchanged; the PRD is the same. Preview, PDF, Word and Markdown all use it.

### Fixed

- **A terminate end stops the other branches of its scope in the walkthrough.** After a terminate end event, branches still waiting in the same sub-process or pool are no longer walked.

## [0.17.0] — 2026-11-07

### Added

- **Decisions travel inside the `.bpmn` file.** Export BPMN and the forms zip now carry your decision tables, and importing such a file brings them back. Camunda 7.22 and 8.8 still deploy the file.
- **Indonesian Properties panel.** With the screen in Indonesian, the panel's labels, group titles, descriptions and the element type in its header show in Indonesian. A string without a translation stays English. The panel shows a language switch at the next selection.
- **A first prompt with no subject gets a question.** Typing only "buat diagram" asks what to draw and offers four picks. A prompt that names a subject still draws at once.
- **The walkthrough reaches more of the diagram.** It follows boundary events when you take them, hands over to other pools through message flows, lists what it did not reach, and says where a loop goes back to.

### Changed

- **Undo goes back to the empty canvas.** The first diagram, a template or an import on an empty canvas leaves a restore point, so Undo can return to nothing without losing the chat.
- **A hand-drawn canvas is saved before a template replaces it.**
- **Field words in chat reach the form.** When the diagram has forms, a request about a field is routed to the form, and the chat asks "did you mean the form of X?" when it cannot tell.
- **The app remembers models that rejected JSON mode** across reloads.

### Fixed

- **A manual branch pick in the walkthrough** no longer lets a later gateway re-read the answer it overrode.
- **The walkthrough no longer enters a subprocess** that a boundary event cuts short.

## [0.16.0] — 2026-11-06

### Added

- **A guide at /docs/.** A public page in Indonesian with the features, how to get started, a short tester guide, privacy and an FAQ. The top bar has a new **Panduan** link that opens it in a new tab.
- **Search engines can read the app.** The page now has a canonical address, structured data, a text fallback when scripts are off and a real sitemap.

## [0.15.2] — 2026-11-04

### Added

- **A refresh keeps you in the workspace.** Reloading the page now reopens Forms on the same task, Decisions or the requirements document instead of the canvas. A new tab still starts on the canvas.

## [0.15.1] — 2026-11-04

### Added

- **Ask for the requirements document in chat.** Typing "make a PRD" or "buat dokumen SRS" answers at once, with no AI call, and shows a button that opens the requirements document on that template. With no diagram yet, it tells you to draw one first.

## [0.15.0] — 2026-11-04

### Added

- **Export your forms with the diagram.** **Export > BPMN + forms (.zip)** gives one `.bpmn` file plus a Camunda Forms `.form` file per User Task that has a form, and each task points at its form (Camunda 8 form definition, Camunda 7 form reference). A task that already has a form of its own is left as it is and listed. Plain **Export BPMN** is unchanged. The item is off, with the reason on hover, until the engine is Camunda 7 or 8 and a form exists. Checked by deploying the pair on Camunda 7.22.0 and 8.8.5 (the engine finds the form and the task completes); not checked in the Tasklist or Camunda Modeler.

### Changed

- **The Export menu says why an item is off.** The video walkthrough now needs a diagram and, when the diagram has User Tasks, at least one form.

## [0.14.2] — 2026-11-04

### Fixed

- **The diagram and the properties panel no longer stay blank after a reload.** On a slow connection or a cold cache the app gave up drawing your saved diagram after one second, and it only came back after reloading a few more times. It now waits for the canvas to load, and shows a warning if the diagram still cannot be drawn.

## [0.14.1] — 2026-11-04

### Fixed

- **Reset diagram now also clears the requirements document and the forms.** Before, the cover fields, edited sections and forms of the old diagram stayed and came back on the next one. Decisions are still kept unless you tick **Also delete N decisions**.
- **The video walkthrough form no longer lets text show under the footer.** The title and the Render footer stay in place while the options scroll, and **Advanced** is no longer cut off. The decisions of **Set main path** use two columns.

## [0.14.0] — 2026-11-04

### Added

- **Delete all decisions.** The decision picker has a **Delete all decisions** item (with a confirmation); a toast offers **Undo**. **Reset diagram** can also delete the decisions through an **Also delete N decisions** checkbox, off by default.
- **A zip of your videos.** Once two or more videos are done, **Download all (.zip)** saves them in one file.

### Changed

- **The video walkthrough form is easier to use.** Render, the total and any error stay in a footer that does not scroll away, with overall progress while rendering. Quality is one choice (Quick 720p/30, Sharp 1080p/30, Smooth 1080p/60) and form detail and sound effects are under **Advanced**. Each group has **Select all / None**, the requirements video is one checkbox in its group, and your options (not AI narration) are remembered. 720p at 60 fps is no longer offered.

### Fixed

- **The examples show again after Reset diagram** when decisions are left. Before, one stored decision hid them and the chat looked empty.
- **Changing the main path no longer keeps the old "what if" picks.** Their ids are counters, so a kept pick could point at a different scenario.

## [0.13.0] — 2026-11-04

### Added

- **A video walkthrough of your process.** **Export → Video walkthrough…** opens a form where you pick scenarios (the main path, one what-if per decision branch, one per boundary event, and the message exchange between pools), set the main path, form detail, 720p or 1080p, 30 or 60 fps, sound effects and optional AI narration. Each scenario renders in your browser to its own MP4 (WebM where the browser has no MP4 codec). The form shows a live token and cost estimate, and the actual tokens and cost after a run. Elements no video shows are listed in the form.
- **The walkthrough goes inside subprocesses and knows more notations.** A subprocess, transaction or ad-hoc subprocess is entered and left in the same video (up to two levels deep, framed on the diagram); an event subprocess is its own "what if" video; a link throw event jumps to its catch event; a multi-instance task shows a badge and how it repeats; a call activity names the process it calls; a cancel or compensation boundary event is a "what if" video with its compensation handler.
- **Decision tables and a requirements overview in the walkthrough.** A Business Rule Task linked to a decision table gets a scene that checks the table with sample values (illustrative) and shows the matching row. **Add a requirements overview video** films counts per requirement kind and the top items of a few sections, with the items still to confirm flagged; it is made from the requirements document without AI. Finished videos can be played in the form before downloading.

### Known limits

- Needs a browser with WebCodecs (the menu item is hidden otherwise). Firefox renders slower than real time and cannot write AAC audio. A call activity is shown as one step (its called process is not filmed), subprocesses nested deeper than two levels stay one step, and the sample values of a decision table are made up from the table. The token estimate is a heuristic.

## [0.12.0] — 2026-11-02

### Added

- **A requirements document (PRD or SRS) from your diagram.** **Export → Requirements document…** opens a page that reads the open diagram, its forms and its decisions and writes a product requirements document (lean, for the client) or a software requirements specification (for the development team), in English or Indonesian. It lists users and roles, steps, user stories, functional requirements with stable numbers (FR-03), business rules and decision tables, screens and the data dictionary, integrations, acceptance criteria per path, a traceability matrix and an open-questions list. What the diagram does not say shows as `[?]` and "to confirm" instead of being invented. Engine settings appear as a short summary, never raw values.
- **Edit, switch and keep.** Turn sections on or off, edit a section in place, fill in title, client, author, version and status. When the diagram changes after you edited a section it is marked Outdated, and you choose Keep or Reset to generated. The document is saved with the diagram in the browser and is in the JSON backup.
- **Download as PDF, Word or Markdown.** PDF goes through the browser print dialog (**Print / PDF**); Word (.docx) and Markdown are files. The Word library loads only when you click Word.
- **Write with AI.** One button asks the assistant for the summary, goals, scope, success metrics and assumptions (PRD), or the introduction, overall description and non-functional notes (SRS). Each result is a draft you **Apply** or **Discard**, with **Regenerate** per section and **Apply all** and **Discard all**. A number the diagram does not contain is replaced by `[?]`, and the AI never proposes target values. Without a key you get a notice, and the document still works.

### Known limits

- PDF comes only from the browser print dialog and has no page-numbered footer. The AI text is not marked in the PDF, Word or Markdown files, and it is not tied to the document language. The assistant cannot create the document from chat yet. See KNOWN-ISSUES #25.

## [0.11.0] — 2026-11-02

### Added

- **A hint to pick Camunda 7 or 8.** With the engine on None, the Properties tab shows a short line with **Camunda 7** and **Camunda 8** buttons under the panel, because the engine settings (assignee, job type, listeners, timers and more) appear only after you pick one. The hint is always there on None; it is gone as soon as an engine is set.
- **Help and open groups in the Properties panel.** For Camunda 7 and 8 the groups you reach for most start open (general, implementation or task definition, assignment, external task or called decision), and the fields carry a tooltip. 18 fields also have a one-line help text in English and Indonesian (assignee, candidate groups, form key, async before and after, external topic, history time to live, called element, condition and others). The tooltips of the panel itself stay English.
- **Engine checks.** For a Camunda 7 or 8 diagram the app checks the engine settings as you edit and lists the problems in the issues card under **Engine checks (n)**: the Camunda compatibility rules (for versions 7.20 to 7.24 and 8.6 to 8.11, by the version the diagram declares, or the oldest when it declares none) plus our own checks for Camunda 7 (a service task with no implementation, an external task with no topic, a call activity with no called element, an invalid timer or retry cycle, a multi-instance step with no collection). Each item has **Show**, which opens the Properties tab and puts the cursor in the field; an error also marks the field itself in the panel. The list shows five items and "+N more". The checks never stop an export or a request, and they are written in the language of the screen.
- **The placeholder count follows panel edits.** The engine card and the summary under it now count the placeholders of the live canvas, so an edit in the Properties panel (a job type, an assignee) lowers the count at once instead of at the next assistant edit.
- **A new Camunda 8 user task is deployable.** A user task on Camunda 8 now gets an empty Zeebe user task and a form reference placeholder, so the Camunda 8.6 warnings about the user task definition and form disappear on a fresh diagram. They are temporary like the other placeholders: counted in Issues, removed again when you leave Camunda 8 while unchanged.
- **A multi-instance step gets a placeholder collection.** A multi-instance step with nothing to loop over now gets one, so a fresh diagram has no engine check for it: on Camunda 8 a Zeebe loop extension with the input collection `=[]` (also when the extension was missing), on Camunda 7 a `camunda:collection` of `${placeholderCollection}` (skipped when the step has a loop cardinality or a collection). Like the other placeholders it is counted in Issues and removed when you leave the engine while unchanged.

### Changed

- **The internal marker row is hidden in the panel.** The `bpmnStudio.placeholder` extension property no longer shows in the Extension properties group of Camunda 7 and 8. It is still in the exported XML, and **Add** still works in that group.
- Smoke deploys against real engines (not part of the app or CI): Camunda 7.22 and 8.8.5 now also run diagrams that carry the values the panel writes (topic, async, input and output mappings, listener, history time to live, assignee, job type, retries, headers, message correlation key). See [scripts/smoke/README.md](scripts/smoke/README.md).

### Fixed

- **A short answer to a form or decisions question is no longer lost.** After the assistant asked about forms or decisions ("Which should I do now?", "Which value wins?"), an answer such as two task names, "yes" or "high" went to the diagram edit and ended in "I could not find anything to change". The next short message now continues that form or decisions request, and a clear diagram edit still goes to the diagram. The assistant also no longer asks you to narrow a form request down to one or two tasks: it changes many forms at once.

### Known limits

- The labels of the Properties panel are English only; the help texts and the engine checks follow the language of the screen. See KNOWN-ISSUES #24.
- Engine checks cover the Camunda compatibility rules and our Camunda 7 checks, not every mistake. There is no engine version picker yet; the version comes from the diagram.
- A warning shows in the issues list only, not on the field. A hint-level finding is not shown.

## [0.10.1] — 2026-11-02

### Added

- **PRIORITY and OUTPUT ORDER tables the assistant can rank.** An output column now takes a list of values in rank order (highest priority first), written as the `outputValues` of the output, the same text the table's "Predefined values" editor writes. The assistant sets them when it creates a table with one of these hit policies or adds or changes an output, and it sees the values of an imported table. Without them Camunda 8 returns the rows in table order (PRIORITY gave "low" where "high" was meant). In the table, double-click a string output's header to edit its values.
- **A warning for a ranking table with no output values** (Camunda 8 and no engine), in the issue menu of the Decisions workspace, in English and Indonesian. When the assistant's own reply creates the problem, it gets one correction call, like a FEEL error; a table that already had it, or a rename, does not cost a call.
- A note on the result variable of a decision with several outputs in the **Decision** tab: it says whether the variable holds a map or a list of maps and lists the output names.

### Changed

- The default result variable of a decision with several outputs is the decision's name in camelCase (it was the first output's name, which read as one value but held a map of all outputs). Links that already have a variable keep it.
- The Camunda smoke fixtures (`scripts/smoke`) now write output values through the app's own ops, and add fixtures for a value missing from the list and for a PRIORITY table with two outputs.

### Verified

- Camunda 7.22.0 and 8.8.5, run with `scripts/smoke`: on 8.8.5 PRIORITY returns "high" and OUTPUT ORDER returns `["high","low"]` with the values, and "low" and `["low","high"]` without them. A value that a rule returns but the list leaves out deploys and evaluates, and ranks last. A PRIORITY table with two outputs ranks by the first and returns both. Camunda 7.22 still rejects PRIORITY and OUTPUT ORDER (the app warns, with or without values).

### Fixed

- **"Update all forms" no longer stops at "That is too many forms at once".** A change to more than 5 forms now runs in batches, one after the other, with "Updating forms 1/2…" in the Assistant, and everything it changed is stored together: one **Undo last AI forms** takes it all back. If one batch fails or asks a question, the forms from the other batches stay changed and the reply lists the forms it left alone, with the reason. A form you keep as it is asks once for the whole request. A request for more than 20 forms (4 batches) is still refused, now with the number of forms and a hint to name the tasks.

## [0.10.0] — 2026-11-02

### Added

- **Forms button in the top bar.** **Forms (n)** sits before **Decisions** and opens the form workspace in one click, with the number of User Tasks that have a form (and a dot while a draft waits for review). It opens on the selected User Task, else the task under review, else the one opened last, else the first with a form. It is hidden while the diagram has no User Task.
- **The assistant creates and edits forms.** Ask for the form of a User Task ("buat form untuk Review request"), or of every task, and it writes a draft you review with **Apply** or **Discard**. Ask for a change ("make the email required", "tambah kolom telepon", "ubah status jadi dropdown dengan opsi ...", "show the reason only when the answer is no") and it is applied at once, with the changes listed in the reply and an **Open form** button. A form you marked **Keep as it is** asks before the chat changes it, and a field you wrote by hand is changed only when you ask, with a note saying so. One change is one step of **Undo** in the form workspace; **Undo last AI forms** takes back every form the chat changed. Changes are checked, applied together or not at all, and corrected once when they fail.
- **Fields as context.** Select fields in the form workspace and they show as chips above the prompt box, so "make this required" means those fields. With the workspace open, the open form is the context even with nothing selected. The X on a chip deselects the field.
- Router and product answers know forms: "does the form have an email field?" is still an answer, "add a user task to fill the form" still draws the diagram, and the assistant now says it can create and change forms.
- **The assistant draws what it makes.** A new diagram (also one generated from an image) draws itself: pools and lanes wipe in from the left, then the steps appear in flow order, each flow draws from its source to the next step, and a small AI cursor with the name of the step it is at moves along. An edit shows only what changed: removed items fade out, the rest glides to make room, changed steps pulse, added steps appear with their flows. The Assistant shows "Drawing ..." with a **Skip** button, and the reply comes after the drawing. A click, a scroll or a key press skips to the end at once. The diagram and the undo history are final before the drawing starts, so nothing waits on it. With the system's reduced-motion setting on, it is one 180 ms fade (a new diagram) or a fade of the added items (an edit), with no cursor and no status line. The drawing takes at most 2.5 s for a new diagram and 1.2 s for an edit. The orange marks of what the assistant changed now appear when the drawing ends.

### Fixed

- **The walkthrough marks every flow it walks.** The flows into a parallel join (and into a merge), and the flow into a parallel split, stayed black because the gateway is not a step and the flow was only kept for steps. They now show as walked with the step after the gateway.
- **No stray dashed line when a flow is selected.** bpmn-js links a flow's label to the middle of the flow, and the layout puts labels near the start, so a selected long or bent flow showed a diagonal line from the label across the canvas. A selected flow shows no link; a selected label still shows it. Selection rings of steps and events are unchanged.
- A hand edit on the canvas no longer drops the assignee, inputs, outputs and the lane or pool roles the assistant knew; they are kept by id, so forms are not marked "Outdated" after a move.
- The field count in the Form preview now matches the badge on the task: a field copied from an earlier step counts in both.

### Known limits

- A request with field words but no "form" word ("make the email required") reaches the form path only with a User Task selected and a working router call; if the call fails it is treated as a diagram edit.
- A task without a name shows no form hint in the prompt box.
- The reply to a form change does not name **Undo last AI forms**; ask the assistant where the undo is.

## [0.9.0] — 2026-11-02

### Added

- **Decisions (DMN).** The **Decisions** button in the top bar opens a workspace for decision tables, expressions and the decision requirements diagram (DRD), next to the process. Create a table, import a `.dmn` file (DMN 1.1 and 1.2 are converted to 1.3; a file for another engine is converted to the diagram's), edit cells, hit policy and columns in the table, and export `.dmn` or a copy of everything in the JSON backup. Each diagram keeps its own decisions in the browser, with **Undo AI change**, a restore point per AI change and a warning before an id change that Business Rule Tasks use. The decisions follow the engine of the diagram (None, Camunda 7 with the history time to live, Camunda 8) and the engine switch moves them with it.
- **A Business Rule Task calls a decision.** A new **Decision** tab in the Properties panel picks a decision or creates one, sets the result variable (and, on Camunda 7, the result mapping), and opens it in Decisions. The link is written the way the engine reads it: `camunda:decisionRef`, `<zeebe:calledDecision>`, or a neutral `studio:decisionRef` on a plain diagram, which becomes the engine's own when you pick an engine.
- **The assistant edits decisions.** Ask for a decision table ("buat tabel keputusan kredit: skor di bawah 600 ditolak, ..."), a new rule, a changed cell, another hit policy or a new input column. The change is typed operations applied together or not at all, checked (FEEL syntax, columns per row), corrected once when it fails, and written only when it holds. Select a decision, a row or a column in Decisions and it is the context for "this" (chips above the prompt box). A changed row is marked until you edit the table. Questions ("what does the risk table do?") are answered from the stored decisions, and "does it support DMN?" now says yes and where the button is.
- **Process and decisions in one request.** "Create an order process where a business rule task decides the discount: ..." draws the process with one Business Rule Task per decision, then writes the tables and links each task. If the tables fail, the process stays and a card offers **Create** to try again.
- **Issues of the decisions** (FEEL errors, structure, per-engine warnings) are listed in Decisions and are written in the language of the screen. A `bun run validate:dmn <dir>` check runs the same rules on files.
- Live evaluation of the decision change call, the router and the process-and-decisions chain (`eval/dmn.json`, `eval/routing.json`, `eval/dmn.eval.test.ts`); five DMN product questions in the guardrail cases.

### Changed

- The assistant's description of the app now lists Decisions (its buttons, `.dmn` import and export, what the chat can do) instead of "DMN is not available yet".
- The table, hit policy list and expression view of Decisions use the app's own type, spacing, hover and focus ring; dmn-js's "View DRD" button is gone (the DRD / Table switch above does the same). The bpmn.io watermark is untouched.
- A `.bpmn` import for another engine now moves the stored decisions to that engine, or leaves them and says so when that would drop their settings.
- Going back to **None** from Camunda names the Business Rule Task whose decision link would lose its result variable.
- The router calls the model once only when a request carries a decision signal; three `if ... then` clauses, not two, open that gate (two plain gateway sentences were wasting a call in five of seven cases).
- Internal: the chat's decision apply and chain code load only when a decisions request runs (-2.5 kB gzip in the first load). The first load is still about 18 kB gzip larger than v0.8.0 (11.7 kB over v0.8.1), past the 10 kB budget; most of it is the interface texts of both languages.

### Known limits

- Camunda 7 rejects the PRIORITY and OUTPUT ORDER hit policies (the app warns). On Camunda 8 they deploy, but the assistant cannot write the output values they rank by yet, so their result is not the expected one; use UNIQUE, FIRST, ANY, RULE ORDER or COLLECT for executable decisions.
- Tested on Camunda 7.22 and Camunda 8.8.5; Camunda 8.6 is not tested.
- The router sometimes reads a one-line "policy" with a single threshold as a decision table instead of a gateway.

## [0.8.2] — 2026-11-02

### Fixed

- **Switching the engine no longer marks forms "Outdated".** Switching a diagram from None to Camunda and back made the forms of User Tasks followed by a decision gateway show "The process changed since this form was written". The temporary condition the app puts on a branch without a label counted as a change to the branch. Only real changes (names, lanes, earlier steps, gateway names, branch labels and targets, a condition you wrote) mark a form outdated now, and forms written before this fix keep their status.
- **The Form tab no longer says "This task is not in the saved diagram yet" for a task the assistant drew.** When the assistant gave a message, signal, error or escalation the same id as a task (or gave two items one id), the app drew the task under a new id (`pack_order` became `pack_order_2`) but stored the old one. Anything that looks a task up by its id on the canvas then missed it: the Form tab, the selection you send to the assistant, and the forms offered. The app now stores the diagram exactly as drawn, and a diagram saved by an earlier version is repaired when it opens. A form written for the old id moves to the new one in the same step, and so does its copy in "Undo form AI", so no form is left without its task.
- **A link to a message, signal, error or escalation the assistant forgot to list is kept.** Before, "'Order' pointed to a message, signal, error or escalation that does not fit it, so the link was removed" cost you the link. Now the missing message, signal, error or escalation is created, named after the step or flow (or the id the assistant used), and nothing is lost. A link to a thing of another kind, or on a step that cannot carry one, is still removed with that notice. On a Camunda diagram the new message also gets the temporary values the engine needs.

## [0.8.1] — 2026-11-01

### Fixed

- **The assistant no longer says a User Task has no form when it has one.** Asked "does this task have a form, list the fields", it answered from the diagram alone and could not see forms, so it claimed the task had none and invented fields. Questions to the assistant now carry what you see on screen: which User Tasks have a form (written by AI, edited, outdated, kept as it is, or an AI draft waiting for review), the fields of the selected task or of a task you name (label, type, required, "from an earlier step", "show only when"), the diagram name, the engine, the temporary values the app filled in, the warnings in the Issues list, and the names of the buttons in your language. Field variable names are given only when you ask for them.
- The assistant treats a temporary placeholder (a timer, a branch condition, a script the app filled in so a Camunda diagram can deploy) as a placeholder, not as the process's real setting, and says engine settings such as the assignee are in the step's **Properties** panel instead of guessing.
- Asking the assistant to create or change a form ("buatkan form untuk task ini", "add a field email") no longer edits the diagram. The assistant says it cannot change forms in chat and points to the **Form** tab, **Generate with AI** and **Open form**. Creating and editing forms from chat is planned.
- The assistant's description of the app now uses the names on screen (Form tab, Open form, Generate with AI, Keep as it is, Undo last AI forms, Walk through) instead of "Form Builder", and lists what it cannot do (change forms, see earlier images, see other diagrams).
- Internal: form statuses and field counts moved to `src/lib/forms/formChatContext.ts`; the live eval has five `context` cases for the new blocks.

## [0.8.0] — 2026-11-01

### Added

- **Selection as context.** Select steps, flows, lanes or pools on the canvas and the assistant works on exactly those: "rename this to Approve", "add an approval after this", "delete this" or "what does this step do?". The selected items show as chips above the prompt box (the X deselects on the canvas), the box says it is waiting for a request about them, and a sent message shows what it was about. An applied edit clears the selection.

### Fixed

- Resetting a diagram that was already empty now clears the chat too, as resetting a diagram with content already did.

### Changed

- Internal: the form workspace reads the canvas selection through the shared selection hook of the canvas.

## [0.7.1] — 2026-11-01

### Fixed

- The active option of a toggle or tab strip is now clearly marked (Edit / Preview, Properties / Form, Field / Validation / Logic, and the inspector's choice groups).
- In the form workspace, the step menu no longer hides the number of the current step behind the Ask AI card.

## [0.7.0] — 2026-11-01

### Added

- **Forms for every User Task.** Select a User Task and open the **Form** tab in the Properties card, or open the form workspace, to see the form the person doing that step fills in.
  - **Generate with AI.** One click drafts forms for all User Tasks from the process: fields that fit the step, decisions the next gateway needs, and earlier answers shown where they are needed. The draft appears field by field and you review it in place with **Discard** or **Apply**; fields you edited by hand are never overwritten, and you can undo.
  - **Build or edit by hand.** Drag fields from the palette (text, paragraph, number, currency, date, email, phone, dropdown, single choice, checkboxes, yes/no, file, "from an earlier step", section, divider, info note), reorder them by dragging or with the keyboard, set width (full, half, third), validation (presets such as email, phone or NIK, lengths, ranges, dates, file types) and "show only when" conditions in the inspector. Variable names are English camelCase.
  - **Walk through the process.** A presenter view steps from start to end, fills each form with sample data that flows to later steps, follows the gateway your answers choose, and lights up the current step on the canvas. Use the arrow keys to move.
  - Forms are saved with the diagram, included in backups, and re-attached when a task you deleted comes back.
- The assistant now says the Form Builder is available.

### Changed

- **Easier-to-read layout.** The happy path runs straight to the right and rejections or exceptions go below it (unless the step belongs to another lane). Connections choose the route with the fewest crossings instead of looping around, and labels stay inside their pool. The model is asked to label every branch of a decision and to place an end event in the lane of the step before it; a branch without a label is mentioned in the reply.
- Opening the Properties card refits the diagram if the card would cover it.
- Internal: the remaining feature switches were removed; incremental edits and automatic layout are always on.

### Known limits

- Gateways whose condition is free text take the default branch in the walkthrough; you can pick another branch there.
- Branches that meet again before the end keep the previous layout order.
- Forms were measured on DeepSeek only (first reply valid 94.7% over 57 calls, every case complete after at most one retry, no data lost).

## [0.6.4] — 2026-11-01

### Fixed

- **The selection ring sits 9px around a selected shape again.** The canvas library now draws the outline only on first hover or selection, so the offset was never applied.
- Internal: the off-page link validation test matches the current message wording. Both end-to-end failures had been present since 0.6.2; the full suite is green again (305 tests).

## [0.6.3] — 2026-11-01

### Fixed

- **A provider whose credit or quota is used up now says so at once.** Before, the app retried up to six times and then showed a misleading rate-limit message. An exhausted OpenAI or Gemini quota and a low Anthropic credit balance now show the balance message, and an invalid Gemini key is reported as a rejected key.
- **Retries no longer send an empty assistant turn**, which some providers reject.
- A temporarily overloaded provider (HTTP 529) is retried.

### Changed

- Diagnostics name the provider and model behind each retry or fallback.
- Internal: live evaluations keep every run with its raw replies and a health summary, ready for measuring more providers.

## [0.6.2] — 2026-11-01

### Security

- **Element ids from the model can no longer inject XML.** An id the model invents is now escaped wherever it is written and must be a valid XML name; a reply with a bad id is retried once. Before, a crafted id could smuggle an attribute such as `camunda:class` into the exported file.
- **Text in your diagram, imported files and earlier messages is treated as data, not instructions.** Block markers inside names, documentation, history and clarify options are neutralised, and over-long clarify options are rejected.

### Changed

- **The assistant stays on topic and speaks your language, not ours.** It answers about BPMN, DMN as a standard, your diagram and the app's features, politely declines other topics, and uses readable type names ("Business Rule Task"). It no longer mentions internal names of the app's data or prompts.
- **Questions about the app get a real answer.** "Do you support DMN?" or "Can I export to PDF?" is answered from a short product sheet (DMN and the Form Builder are not available yet; export is BPMN, SVG, PNG and the JSON backup), also on an empty canvas, instead of drawing a diagram.
- **AI changes to code on a Camunda diagram are flagged.** When the AI sets a script, a flow condition, a loop expression, a called process or a timer value, the change list starts with "Review before deploying". Values the app fills in as placeholders are not counted.
- A failed render after an AI edit now shows a plain message; the technical detail is in Diagnostics.

## [0.6.1] — 2026-11-01

### Fixed

- **The screen no longer jumps up after a reply.** When a new message scrolled into view in the Assistant, the whole canvas could shift up by about 40px, so the issues list and the floating cards slid over the top bar. The conversation now scrolls on its own and the canvas stays still.

### Changed

- **Internal: the end-to-end tests run in about 2 minutes instead of 9.** They now run in parallel against a production build; the app itself does not change.

## [0.6.0] — 2026-11-01

### Changed

- **A new floating layout.** The diagram now fills the whole window, and everything else floats over it as rounded cards: the document pill (name, engine, issues) and the action pills (Import, Export, Feedback, Settings, Properties) at the top, the Assistant card on the left, the Properties card on the right, a slim tool palette, and the zoom controls at the bottom right. Fit keeps the diagram clear of every card.
- **The Assistant is one card with the conversation and the prompt box inside it.** On an empty diagram it shows examples and templates. Minimize it to a small pill at the top left (with a dot when there is a new reply); **Ctrl/Cmd+K** opens it and puts the cursor in the prompt box, **Esc** minimizes it. Below 1280px wide only one of Assistant or Properties is open at a time, and on narrow screens the Assistant opens as a drawer.
- **Replies are easier to read.** Answers use plain text with bullets, and what changed in the diagram is a short "N changes" list you can expand or collapse, instead of one long sentence. Clarifying options show as suggestions you can click.
- **Notices are calmer.** Toasts are one-line messages at the bottom centre with "View in Assistant" when the Assistant is hidden. Import warnings and placeholder steps live behind an issues chip in the document pill ("N placeholders"), whose list opens by itself when something new comes in.
- **The Properties card** opens General and Task definition first and marks a field still holding a placeholder in amber.
- **Reset moved** to the diagram menu as "New blank diagram", so it is no longer next to the zoom buttons where its icon looked like undo.

### Fixed

- The Export menu could be hidden under a toast and not clicked.
- On short screens the folded tool palette could cover the start of the diagram after Fit.
- The element menu next to a selected shape could cover a dialog and swallow its clicks.

## [0.5.3] — 2026-11-01

### Fixed

- **No more Content Security Policy error in the browser console.** The schema library tested whether it could compile code at startup, which the site's security policy reports as a violation. It now validates without that test; nothing you use changes.
- **Message flows between pools are no longer lost silently.** When the model puts lanes in a process without saying which pool they belong to, the app now places each lane in the pool with the same name. Before, all lanes moved to the first pool, the other pool ended up empty and its message flows turned into ordinary sequence flows, so an exported file could miss them. If a message flow still has to be turned into a sequence flow, or a pool is left empty, the app now tells you.

## [0.5.2] — 2026-10-31

### Changed

- **Internal: faster CI.** CI now checks only build and lint, on pushes to `main` and on pull requests, in about a minute instead of 12 to 16. Unit and E2E tests run in the release check or in the manual "Full tests" workflow. The app itself is the same as 0.5.1; testers will not notice a difference.

## [0.5.1] — 2026-10-31

### Changed

- **The prompt card stays in the middle at the bottom of the canvas.** It no longer moves after the first message or when the Assistant panel opens or closes. The text box is now on top; attach, a compact model picker, usage and **Undo AI change**/redo are in the row below it. The placeholder is shorter, and the Shift+Enter hint moves to a tooltip.
- **The Assistant button and panel move to the bottom-left corner**, away from the prompt card. On a narrow canvas the button shows only its icon and the number of replies.

### Fixed

- **Exported diagrams deploy on Camunda again when automatic layout falls back.** Connections were written without waypoints, which Camunda 7 and 8 reject. Every connection now has waypoints, and older drafts are repaired on export.
- **The file follows the BPMN schema order.** Text annotations, groups and associations come after the steps and flows, so a diagram with an annotation passes schema validation.
- **Placeholders also fill engine settings that exist but are empty**: an empty Camunda 8 script, called decision, job type or multi-instance input collection, a Camunda 7 external task without a topic, a blank timer, gateway condition or history time to live, and a message, signal, error or escalation without a name or code. A value you set is never replaced.
- **A catch event without an error code still catches every error.** Codes are filled only where an error or escalation is thrown, except Camunda 8 escalations, which always get one because Camunda 8 ignores an escalation catch without a code.
- **An empty timer cycle or date keeps its type** when a file is imported, and a start event no longer gets a duration placeholder.
- **Message flows between collapsed pools go around a pool in the way** instead of crossing it.

### Known limits

- Tried on Camunda 7.22 and Camunda 8.8.5, not on Camunda 8.6.
- A Camunda 8 business rule task with a placeholder decision raises an incident when reached, until a decision with that id is deployed.
- A Camunda 8 escalation thrown with one placeholder code is not caught by a catch event that points to a different escalation.

## [0.5.0] — 2026-10-31

### Upgrade notice

- **Your saved diagrams from v0.4.0 are migrated automatically the first time this version opens**, to the new first-class fields (documentation, messages, signals, errors, escalations and the rest). Rolling back to v0.4.0 afterwards still loads the diagrams, but v0.4.0 does not know the new root and reference fields, so those are not recognised there. Export a backup before upgrading if you may need to go back.

### Added

- **Pick the engine of a diagram.** An "Engine" selector (None, Camunda 7, Camunda 8) sets what the diagram is written for, before or after it exists. The choice is written into the file as `modeler:executionPlatform`. Camunda 7 and 8 never convert into each other, and a Camunda diagram goes back to None only while it holds no engine settings of its own.
- **An engine properties panel.** For a Camunda diagram, the canvas has the properties panel of that engine (implementation, task definition, assignment, extension properties and the rest), and the behaviours that keep its settings consistent. A diagram with no engine gets neither.
- **Placeholders so a Camunda diagram deploys.** The app fills each empty required setting of a Camunda 7 or 8 diagram (job type or expression of a service task, script, timer, gateway conditions and default, the message, error, escalation or signal of an event, a correlation key, the executable flag, a history time to live) with a value that deploys, and a banner lists the steps that still use one. A value you or the model replaces stops counting, and switching back to None removes what the app filled in.
- **More of BPMN is a field of the diagram, so the AI can read and edit it.** Documentation (`bpmn:documentation`) of steps, flows, lanes, pools and the process is the `description`, written into the exported file and sent to the model. New: messages, signals, errors and escalations (names and codes) with the events, send/receive tasks and message flows that point to them; script task code and language; non-interrupting event subprocess starts; a default flow out of a task or subprocess; the cancel event of a transaction; instantiating and parallel event-based gateways; the ad hoc subprocess.
- **Diagnostics classify "Ops fallback" and eval runs are logged.** Internal; testers will not notice it.

### Changed

- **A file with a multiple or parallel multiple event is no longer rejected.** The event is skipped, listed in the import summary, and the rest of the file is imported.
- An event-based gateway that leads to anything other than a catch event or a receive task is now an error.
- **Import failure and import warnings are written in plain language** (English and Indonesian) and name the element they are about, instead of showing a technical message.
- **Indonesian text is fixed.** "Kosongkan Diagram", "Mesin" and the term "boundary event" are now translated or kept consistently.
- Diagram libraries (diagram-js, CodeMirror) are aligned to one version each.

### Fixed

- **The Settings dialog no longer grows past its card.**
- **The Save error is readable** in English and Indonesian, and a DeepSeek key that could not be verified now says so instead of failing silently.
- **Panels no longer stack on each other.** The canvas has one overlay, so the Assistant panel, the prompt card, banners, toasts and notifications do not overlap and no longer cover the palette, the zoom toolbar, the header or the watermark.
- **The Reset button can be clicked again**, and the title of the properties panel is no longer hidden.
- **The diagram is fitted again only when an element is covered**, so it no longer jumps after every change.
- **The API Error banner can be closed.**
- **The Restore button is no longer red.**
- **Editing an imported Camunda diagram no longer always falls back to a full render.** The change check ignored engine namespace declarations that nothing uses, which made every edit look like a large change.

### Known limits

- Placeholders were not deployed to a real Camunda engine; only the `camunda-compat` lint was run on them.
- On Camunda 8, a service, send or business rule task that holds a placeholder waits for a job worker of type "placeholder", so it will not complete until you set a real job type.
- The `scriptFormat` for Camunda 7 JUEL was not tried on an engine.
- `isExecutable="false"` in an imported file is treated like an empty value.
- The properties panel is in English only.
- Three Camunda 8 files are still refused by the validation (an event subprocess with two starts, a link event with no name, a gateway with no flow). The message is now plain language.
- After the migration, rolling back to v0.4.0 loads the diagrams, but the new root and reference fields are not recognised there.

## [0.4.0] — 2026-10-30

### Upgrade notice

- **This version moves your saved diagrams to a new storage schema (v2) and removes the old v1 data. Rolling back to v0.3.x afterwards is not safe: v0.3.x opens an empty workspace.** Export a backup before upgrading if you may need to go back. Details under Changed.

### Added

- **Camunda 7 and Camunda 8 files stay intact.** A `.bpmn` file imported from Camunda keeps its `camunda:` and `zeebe:` attributes, extension elements, root-level message, error, signal and escalation definitions, the original process and participant ids and the process name, after an AI edit and an export. Before this, that data was dropped when the diagram was rebuilt.
- **A warning when engine settings cannot be kept.** If an edit leaves out Camunda engine settings that the app cannot preserve, a banner says "Some Camunda 7 engine settings could not be kept" (or Camunda 8) and lists what is affected. Exporting then asks "Export with missing settings?" and the file is only written after you choose "Export anyway".
- **The target engine is read from the file.** The app detects Camunda 7 or 8 from `modeler:executionPlatform` or the namespaces in the imported file.
- **A BPMN validator for files.** `bun run validate:bpmn <file-or-folder>` checks a file with bpmnlint, the Camunda compatibility rules for its target and version, and the BPMN XSD when `xmllint` is installed. It is a developer tool and does not change the app.

### Changed

- **Storage schema v2.** Diagrams and undo snapshots are now saved under new keys (`bpmn-studio.richGraph.v2`, `bpmn-studio.graphSnapshots.v2`); only v2 is written. The first time this version opens, it moves the v0.3.x data (`*.richGraph.v1` and `*.graphSnapshots.v1`) of every diagram in the workspace, not only the open one, to v2 and then removes the v1 keys, each only after its v2 copy is written. If the write is refused (storage full) the v1 data stays, the diagram still opens, and the storage-full message shows. Data that cannot be read is left in place and listed in the diagnostics. Chat, canvas drafts, the arranged flag and the diagram list keep their keys. A diagram written by a newer version than this one is shown empty with a notice and is never read, saved over or removed. An internal storage interface now fronts the browser storage.
- **Workspace backups are version 2.** This version always exports version 2 and imports version 1 (moved to v2) and version 2. A v0.3.x app rejects a version 2 backup ("Not a BPMN AI Studio backup"). A backup from a newer version is refused with its own message.
- **Rolling back to v0.3.x is not safe after this upgrade.** The v1 keys are removed, so v0.3.x opens an empty workspace; the diagrams stay in v2 in the browser and come back when this version is opened again, but anything made in v0.3.x in between is not merged. Export a backup before rolling back (v0.3.x cannot import it, so keep this version for restoring). An old tab left open across the update will save into v1 keys that this version no longer reads.

### Known limits

- No target picker and no properties panel per engine yet. The target comes only from the imported file.
- `documentation` and named references (for example a message or signal by name) are not first-class fields of the diagram yet.
- Nothing was deployed to a real Camunda engine; the validator and the fixtures are the only checks.
- The AI cannot write engine settings. This is deliberate: it only keeps what the file already has.

## [0.3.2] — 2026-10-30

### Fixed

- **The default model is a current one.** Anthropic now starts on Claude Sonnet 5.5, OpenAI on GPT-6 Luna and Gemini on Gemini 3.5 Flash-Lite, and a saved list that still holds a retired model (Claude Sonnet 4.5, Opus 4.1, Claude 3, DeepSeek chat/reasoner) moves to its replacement.
- **The model list only shows chat models.** Audio, realtime, transcription, image, embedding and search models no longer appear, and the default is chosen from models with a known price instead of the first one in the list. Deprecated models are marked.
- **Image attach follows the model.** The paperclip is switched off for a model that cannot read images, warns when that is not known, and a send with an image is stopped if you switch to such a model first. DeepSeek Flash now accepts images; DeepSeek V4 Pro does not.
- **A DeepSeek key that is refused is no longer saved.** If DeepSeek rejects the key, Settings stays open with the "key was not saved" notice, like the other providers. If DeepSeek's model list is only unreachable, the key is still saved and the built-in models are used.
- **A blocked image send has its own title.** Choosing a model that cannot read images after attaching one now shows "Can't send" instead of "Diagram Render Warning".

### Known limits

- Only DeepSeek was checked against the live service (eval precision 10/10, corpus 4/6). The new Anthropic, OpenAI and Gemini defaults, their model lists and the prices shown for them come from the providers' documentation and were not checked live.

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

[Unreleased]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.21.1...HEAD
[0.21.1]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.21.0...v0.21.1
[0.21.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.20.0...v0.21.0
[0.17.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.15.2...v0.16.0
[0.15.2]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.15.1...v0.15.2
[0.15.1]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.15.0...v0.15.1
[0.15.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.14.2...v0.15.0
[0.14.2]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.14.1...v0.14.2
[0.14.1]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.14.0...v0.14.1
[0.14.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.10.1...v0.11.0
[0.10.1]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.8.2...v0.9.0
[0.8.2]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.8.1...v0.8.2
[0.8.1]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.7.1...v0.8.0
[0.7.1]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.6.4...v0.7.0
[0.6.4]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.6.3...v0.6.4
[0.6.3]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.6.2...v0.6.3
[0.6.2]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.5.3...v0.6.0
[0.5.3]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.3.2...v0.4.0
[0.3.2]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/dhaniarfebrin/bpmn-ai-studio/releases/tag/v0.1.0
