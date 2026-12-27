import http from 'node:http';

const PORT = Number(process.env.MOCK_LLM_PORT || 4321);
const BASE = { id: 'chatcmpl-mock', object: 'chat.completion.chunk', created: 1, model: 'mock' };

function chunk(delta, finish = null) {
  return `data: ${JSON.stringify({ ...BASE, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}

function send(res, content) {
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, authorization',
  });
  res.write(chunk({ role: 'assistant', content }));
  res.write(
    `data: ${JSON.stringify({
      ...BASE,
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 },
    })}\n\n`,
  );
  res.end('data: [DONE]\n\n');
}

// Forms: a reply for the User Tasks the outline lists (`T1 <id> "<name>"`), narrowed to the `[WRITE]` ids. The first
// task asks for the applicant's data; later tasks show it and decide. A process whose text holds `mock-forms-slow` is
// answered in small pieces with pauses, so a test can see the draft being written.
function formsReply(user) {
  const outline = [...user.matchAll(/^T\d+ (\S+) "(.*)"/gm)].map((match) => ({ id: match[1], name: match[2] }));
  const write = user.match(/^\[WRITE\] (.+)$/m)?.[1].split(',').map((id) => id.trim());
  const targets = outline.filter((task) => !write || write.includes(task.id));
  const forms = targets.map((task) => {
    const first = outline[0]?.id === task.id;
    const fields = first
      ? [
          { key: 'fullName', kind: 'text', label: 'Full name', required: true, placeholder: 'e.g. Rina Wijaya' },
          { key: 'leaveType', kind: 'select', label: 'Leave type', required: true, options: [{ value: 'annual', label: 'Annual' }, { value: 'sick', label: 'Sick' }, { value: 'other', label: 'Other' }] },
          { key: 'startDate', kind: 'date', label: 'Start date', required: true, width: 'half' },
          { key: 'endDate', kind: 'date', label: 'End date', required: true, width: 'half' },
          { key: 'reason', kind: 'textarea', label: 'Reason', showIf: { field: 'leaveType', op: 'eq', value: 'other' } },
        ]
      : [
          { key: 'fullName', kind: 'display', label: 'Full name' },
          { key: 'approved', kind: 'boolean', label: 'Approve this request?', required: true },
          { key: 'managerNote', kind: 'textarea', label: 'Note', showIf: { field: 'approved', op: 'eq', value: false } },
        ];
    return { taskId: task.id, fields };
  });
  return {
    variables: [
      { key: 'fullName', type: 'text', label: 'Full name' },
      { key: 'leaveType', type: 'enum', label: 'Leave type' },
      { key: 'startDate', type: 'date', label: 'Start date' },
      { key: 'endDate', type: 'date', label: 'End date' },
      { key: 'reason', type: 'text', label: 'Reason' },
      { key: 'approved', type: 'boolean', label: 'Approved' },
      { key: 'managerNote', type: 'text', label: 'Note' },
    ],
    forms,
  };
}

// The decisions named in `[DECISION STEPS]`, one per line: `- "Name"` or `- "Name" (task id: X)`.
function decisionSteps(user) {
  const at = user.indexOf('[DECISION STEPS]\n');
  if (at < 0) return [];
  const block = user.slice(at + 17).split('\n\n')[0];
  return [...block.matchAll(/^- "(.+?)"(?: \(task id: (.+?)\))?$/gm)].map((match) => ({ name: match[1], taskId: match[2] }));
}

// DMN: ops for the `[DMN]` view the message carries, picked by what `[REQ]` and `[SELECTION]` say. Markers in the request:
// `mock-dmn-clarify` asks a question, `mock-dmn-unsupported` refuses, `mock-dmn-bad` first points a row that does not exist
// and, once the message holds `[PROBLEMS]`, answers well; `mock-dmn-priority` first adds a PRIORITY table with no output values and,
// once the message holds `[PROBLEMS]`, adds it with the values "high", "mid", "low". A selected decision, row or column plus "rename", "change",
// "update" or "make" edits it; a selected decision plus "add ... rule" adds a row. Anything else adds a table named after `called 'X'`, else "Approval level".
function dmnReply(user) {
  const at = user.lastIndexOf('[REQ]\n');
  const request = at >= 0 ? user.slice(at + 6) : user;
  let view = { decisions: [] };
  try { view = JSON.parse(user.match(/^\[DMN\]\n(.+)$/m)?.[1] ?? '{}'); } catch { /* an empty view */ }
  const selected = [...user.matchAll(/^- (decision|inputData|rule|input|output) (\S+) (?:"[^"]*")?(?: of decision (\S+))?/gm)]
    .map((match) => ({ kind: match[1], id: match[2], decisionId: match[3] }));
  const outputsOf = (decisionId) => view.decisions?.find((decision) => decision.id === decisionId)?.table?.outputs?.length ?? 1;

  if (request.includes('mock-dmn-clarify')) {
    return { ops: [{ op: 'clarify', question: 'Which amount limit should the decision use?', options: ['1000', '5000'] }], summary: '' };
  }
  if (request.includes('mock-dmn-unsupported')) {
    return { ops: [{ op: 'unsupported', reason: 'Decision services cannot be made here.' }], summary: '' };
  }
  if (request.includes('mock-dmn-bad') && !user.includes('[PROBLEMS]')) {
    return { ops: [{ op: 'updateRule', id: 'Rule_missing', then: ['"x"'] }], summary: 'Changed a row.' };
  }
  if (request.includes('mock-dmn-priority')) {
    const values = user.includes('[PROBLEMS]') ? ['"high"', '"mid"', '"low"'] : undefined;
    return {
      ops: [{
        op: 'addDecision',
        key: 'level',
        name: 'Risk level',
        table: {
          hitPolicy: 'PRIORITY',
          inputs: [{ label: 'Amount', expr: 'amount', type: 'number' }],
          outputs: [{ label: 'Level', name: 'level', type: 'string', ...(values ? { values } : {}) }],
          rules: [
            { when: ['> 100'], then: ['"low"'] },
            { when: ['> 1000'], then: ['"high"'] },
          ],
        },
      }],
      summary: 'Added the Risk level decision.',
    };
  }
  const pick = (kind) => selected.find((item) => item.kind === kind);
  const rule = pick('rule');
  const column = pick('input') ?? pick('output');
  const decision = pick('decision');
  if (rule && /\b(change|update|set|make)\b/i.test(request)) {
    const then = Array.from({ length: outputsOf(rule.decisionId) }, () => '"manual review"');
    return { ops: [{ op: 'updateRule', id: rule.id, then }], summary: 'Changed the selected row.' };
  }
  if (decision && /\badd\b.*\brule\b/i.test(request)) {
    const table = view.decisions?.find((item) => item.id === decision.id)?.table;
    return {
      ops: [{
        op: 'addRule',
        decisionId: decision.id,
        when: (table?.inputs ?? []).map(() => '-'),
        then: (table?.outputs ?? [{}]).map(() => '"vip"'),
      }],
      summary: 'Added a rule to the decision.',
    };
  }
  if (column && /\b(rename|label)\b/i.test(request)) {
    return { ops: [{ op: column.kind === 'input' ? 'updateInput' : 'updateOutput', id: column.id, label: 'Renamed column' }], summary: 'Renamed the selected column.' };
  }
  if (decision && /\brename\b/i.test(request)) {
    const name = request.match(/\bto ['"]?([^'"\n]+)/i)?.[1]?.trim() || 'Renamed decision';
    return { ops: [{ op: 'renameDecision', id: decision.id, name }], summary: `Renamed the decision to ${name}.` };
  }
  // The chain of "both" and the offer card's retry name the decisions in quotes on the first line of the request.
  const listed = request.match(/^(?:Write these decisions as decision tables|Create decision tables for): *(.*)$/m)?.[1];
  const names = listed ? [...listed.matchAll(/"([^"]+)"/g)].map((match) => match[1]) : [];
  if (names.length === 0) names.push(request.match(/called ['"]([^'"]+)['"]/)?.[1] ?? 'Approval level');
  return {
    ops: names.map((name) => ({
      op: 'addDecision',
      name,
      table: {
        hitPolicy: 'UNIQUE',
        inputs: [{ label: 'Amount', expr: 'amount', type: 'number' }],
        outputs: [{ label: 'Approval', name: 'approval', type: 'string' }],
        rules: [
          { when: ['< 1000'], then: ['"auto"'] },
          { when: ['[1000..10000]'], then: ['"manager"'] },
          { when: ['> 10000'], then: ['"director"'] },
        ],
      },
    })),
    summary: names.length === 1 ? `Added the ${names[0]} decision.` : `Added ${names.length} decisions.`,
  };
}

// Form changes: typed ops for the `[FORM]` view the message carries, picked by a marker in `[REQ]`. Ids are the aliases of the
// view (f1, f2, ...; t1). The field the user picked is the first `field f2 "Label" of form t1` line of `[SELECTION]`; a line
// `form t1 "Task" (open ...)` only names the form. Markers: `mock-form-add` adds a required Email field after the picked
// field (last without one), `mock-form-require` makes the picked field required, `mock-form-remove` removes the picked
// field (else "Reason"), `mock-form-dropdown` turns the picked field (else the first text field) into a dropdown with 3
// options, `mock-form-showif` shows the picked field (else "End date") only when the first dropdown or yes/no field of
// the form has its second option (true), `mock-form-clarify` asks a question, `mock-form-all-require` makes the first field of every form required, `mock-form-unsupported` refuses, `mock-form-bad`
// first points a field that does not exist and, once the message holds `[PROBLEMS]`, adds the Email field. Any other
// request asks which field is meant, as the real model does when nothing says.
function formEditReply(user) {
  const at = user.lastIndexOf('[REQ]\n');
  const request = at >= 0 ? user.slice(at + 6) : user;
  let view = { forms: [] };
  try { view = JSON.parse(user.match(/^\[FORM\]\n(.+)$/m)?.[1] ?? '{}'); } catch { /* an empty view */ }
  const from = user.indexOf('[SELECTION]\n');
  const block = from < 0 ? '' : user.slice(from + 12).split('\n\n')[0];
  const picked = [...block.matchAll(/^field (\S+) "(.*)" of form (\S+)$/gm)].map((match) => ({ id: match[1], form: match[3] }));
  const open = block.match(/^form (\S+) "/m)?.[1];
  const form = view.forms?.find((entry) => entry.form === (picked[0]?.form ?? open)) ?? view.forms?.[0];
  const fields = form?.fields ?? [];
  const target = picked[0] ? fields.find((field) => field.id === picked[0].id) : undefined;
  const byLabel = (label) => fields.find((field) => field.label === label);
  const ask = (question) => ({ ops: [{ op: 'clarify', question, options: fields.slice(0, 3).map((field) => field.label) }], summary: '' });

  if (request.includes('mock-form-clarify')) return ask('Which field do you mean?');
  // `mock-form-all-require` makes the first field of every form of the view required, so a batched request shows in all of them.
  if (request.includes('mock-form-all-require')) {
    const ops = (view.forms ?? []).flatMap((entry) => (entry.fields?.[0] ? [{ op: 'updateField', id: entry.fields[0].id, required: true }] : []));
    return { ops, summary: `Made the first field required in ${ops.length} forms.` };
  }
  if (request.includes('mock-form-unsupported')) {
    return { ops: [{ op: 'unsupported', reason: 'Copying a field from an earlier step is not possible here.' }], summary: '' };
  }
  if (request.includes('mock-form-bad') && !user.includes('[PROBLEMS]')) {
    return { ops: [{ op: 'updateField', id: 'f99', required: true }], summary: 'Changed a field.' };
  }
  if (request.includes('mock-form-require')) {
    if (!target) return ask('Which field should be required?');
    return { ops: [{ op: 'updateField', id: target.id, required: true }], summary: `"${target.label}" is now required.` };
  }
  if (request.includes('mock-form-remove')) {
    const doomed = target ?? byLabel('Reason');
    if (!doomed) return ask('Which field should I remove?');
    return { ops: [{ op: 'removeField', id: doomed.id }], summary: `Removed "${doomed.label}".` };
  }
  if (request.includes('mock-form-dropdown')) {
    const field = target ?? fields.find((entry) => entry.kind === 'text');
    if (!field) return ask('Which field should become a dropdown?');
    return { ops: [{ op: 'changeKind', id: field.id, kind: 'select', options: ['Staff', 'Contractor', 'Intern'] }], summary: `"${field.label}" is now a dropdown.` };
  }
  if (request.includes('mock-form-showif')) {
    const field = target ?? byLabel('End date');
    const ref = fields.find((entry) => (entry.kind === 'select' || entry.kind === 'boolean') && entry.id !== field?.id);
    if (!field || !ref) return ask('Which field should be shown only sometimes?');
    const value = ref.kind === 'boolean' ? true : ref.options?.[1];
    return { ops: [{ op: 'setCondition', id: field.id, when: { field: ref.id, op: 'eq', value } }], summary: `"${field.label}" is shown only when "${ref.label}" is set.` };
  }
  if (request.includes('mock-form-add') || request.includes('mock-form-bad')) {
    if (!form) return ask('Which form should get the field?');
    return {
      ops: [{ op: 'addField', form: form.form, kind: 'text', label: 'Email', ...(target ? { after: target.id } : {}), required: true, format: 'email' }],
      summary: target ? `Added a required Email field after "${target.label}".` : 'Added a required Email field.',
    };
  }
  // A follow-up that only names tasks ("Collect Documents" and "Extend Probation"): the first field of every form of the view becomes required.
  if (/^\s*"[^"]+"(?:\s*(?:and|,|dan)\s*"[^"]+")*\s*$/.test(request)) {
    const ops = (view.forms ?? []).flatMap((entry) => (entry.fields?.[0] ? [{ op: 'updateField', id: entry.fields[0].id, required: true }] : []));
    return { ops, summary: `Updated ${ops.length} forms.` };
  }
  return ask('Which field do you mean?');
}

// The requirements document narrative: `[DOCUMENT] ... | language: <name> | write: <section ids>` names what to write, and
// `ref=<id>` marks the items it may point at (the process first). One reply per requested section, so a one-section
// "Regenerate" gets one section. Items that restate the input are not to confirm and carry the process ref; proposals and
// questions are to confirm. Markers (in the process name or description): `mock-reqdoc-numbers` adds an item with a
// number the input does not hold, not marked to confirm (the check must force it); `mock-reqdoc-refs` points every item at a
// ref that does not exist (the check must drop it); `mock-reqdoc-garbage` answers text that is not JSON, on every try; `mock-reqdoc-slow` streams the reply over about 2.5 seconds.
const REQDOC_TEXT = {
  en: {
    summary: (name) => [{ text: `The process "${name}" is carried out by the people named in the diagram and ends when a path reaches an end.`, confirm: false }],
    goals: () => [{ text: 'The goal of this process is to handle each request in one clear way; the owner should confirm it.', confirm: true }],
    scope: () => [{ text: 'Is anything outside this process, such as payment or archiving, out of scope?', confirm: true }],
    metrics: () => [{ text: 'How will the owner tell that this process works well, and who is responsible for that measure?', confirm: true }],
    assumptions: () => [{ text: 'We assume that the people in each lane already have the tools they need for their steps.', confirm: true }],
    introduction: () => [
      { text: 'This document describes how the process runs from its start to its end.', confirm: false },
      { text: 'Request: the item this process handles. Its definition is to be confirmed.', confirm: true },
    ],
    overall: () => [{ text: 'In which systems does this process run, and which limits apply to it?', confirm: true }],
    nfr: () => [{ text: 'Who may see or change the data of this process, and what must be recorded?', confirm: true }],
    invented: 'Each request must be answered within 37 hours at a cost of USD 91,250.',
  },
  id: {
    summary: (name) => [{ text: `Proses "${name}" dijalankan oleh orang-orang yang disebut dalam diagram dan berakhir ketika sebuah jalur mencapai akhir.`, confirm: false }],
    goals: () => [{ text: 'Tujuan proses ini adalah menangani setiap permintaan dengan satu cara yang jelas; pemilik perlu mengonfirmasinya.', confirm: true }],
    scope: () => [{ text: 'Apakah ada hal di luar proses ini, seperti pembayaran atau pengarsipan, yang tidak termasuk cakupan?', confirm: true }],
    metrics: () => [{ text: 'Bagaimana pemilik menilai bahwa proses ini berjalan baik, dan siapa yang bertanggung jawab atas ukuran itu?', confirm: true }],
    assumptions: () => [{ text: 'Kami berasumsi bahwa orang di setiap lajur sudah memiliki alat yang mereka perlukan untuk langkahnya.', confirm: true }],
    introduction: () => [
      { text: 'Dokumen ini menjelaskan bagaimana proses berjalan dari awal sampai akhir.', confirm: false },
      { text: 'Permintaan: hal yang ditangani oleh proses ini. Definisinya masih perlu dikonfirmasi.', confirm: true },
    ],
    overall: () => [{ text: 'Proses ini berjalan di sistem apa saja, dan batasan apa yang berlaku untuknya?', confirm: true }],
    nfr: () => [{ text: 'Siapa yang boleh melihat atau mengubah data proses ini, dan apa yang harus dicatat?', confirm: true }],
    invented: 'Setiap permintaan harus dijawab dalam 37 jam dengan biaya Rp 91.250.',
  },
};

function reqdocReply(user) {
  if (user.includes('mock-reqdoc-garbage')) return 'not json at all';
  const head = user.match(/^\[DOCUMENT\] (.+)$/m)?.[1] ?? '';
  const lang = /language: Indonesian/.test(head) ? 'id' : 'en';
  const write = (head.match(/write: (.+)$/)?.[1] ?? '').split(',').map((id) => id.trim()).filter(Boolean);
  const process = user.match(/^\[PROCESS\] ref=(\S+) "(.*?)"/m);
  const processRef = process?.[1];
  const name = process?.[2] ?? 'Process';
  const texts = REQDOC_TEXT[lang];
  const refsFor = (confirm) => (user.includes('mock-reqdoc-refs') ? ['ref_does_not_exist'] : confirm ? [] : processRef ? [processRef] : []);
  const sections = write.filter((id) => typeof texts[id] === 'function').map((id) => {
    const items = texts[id](name).map((item) => ({ ...item, refs: refsFor(item.confirm) }));
    if (user.includes('mock-reqdoc-numbers')) items.push({ text: texts.invented, refs: refsFor(false), confirm: false });
    return { id, items };
  });
  return { sections };
}

// The router: `intent` is "talk" for a question or an explain request, else "modify"; `kind` is "dmn" when the request or the
// open Decisions workspace is about decisions. Markers: `mock-both` answers "both", `mock-bpmn` answers "bpmn" even in the
// workspace, `mock-route-garbage` answers text that is not JSON (the app falls back to its old path). `kind` is "form" for
// a `mock-form-*` marker (`mock-form-create` makes the action "create", `mock-form-all` sets "all") and when the form workspace
// is open; a form word alone, with no marker, is still a question.
function routeReply(user) {
  const at = user.lastIndexOf('[REQUEST]\n');
  const request = at >= 0 ? user.slice(at + 10) : user;
  if (request.includes('mock-route-garbage')) return 'not json at all';
  // `mock-form-*` is a request about a form, and a request to change something even when it says "form". Without a
  // marker, a form word makes it a question.
  const formMarker = /mock-form-/.test(request) && !request.includes('mock-bpmn');
  // The word "forms" inside another marker (`mock-forms-slow`) is no form word: that prompt creates a diagram.
  const plain = request.replace(/mock-[a-z0-9-]+/g, '');
  const talk = !formMarker && (/\?|\b(explain|what|why|how|jelaskan|apa)\b/i.test(request) || /\bforms?\b/i.test(plain));
  const previous = user.includes('Previous turn: forms') ? 'form' : user.includes('Previous turn: decisions') ? 'dmn' : '';
  const workspaceOpen = user.includes('Decisions workspace: open');
  const formWorkspaceOpen = user.includes('Form workspace: open');
  let kind = 'bpmn';
  if (request.includes('mock-both')) kind = 'both';
  else if (formMarker) kind = 'form';
  // A short answer after a form or decisions turn (`Previous turn: forms` or `Previous turn: decisions` in [CONTEXT]) continues it.
  else if (!request.includes('mock-bpmn') && previous && !/mock-/.test(request)) kind = previous;
  else if (!request.includes('mock-bpmn') && (workspaceOpen || /\b(dmn|decisions?|decision tables?|rules?|rows?|columns?|tabel keputusan|aturan)\b/i.test(request))) kind = 'dmn';
  else if (formWorkspaceOpen && !request.includes('mock-bpmn')) kind = 'form';
  // `both` names the decisions the request puts in quotes ("Credit risk"), as the router prompt asks.
  const decisions = kind === 'both' ? [...request.matchAll(/"([^"]+)"/g)].slice(0, 3).map((match) => ({ name: match[1] })) : [];
  const form = kind === 'form'
    ? {
        action: request.includes('mock-form-create') ? 'create' : 'change',
        // A follow-up names the tasks in quotes.
        tasks: formMarker || !previous ? [] : [...request.matchAll(/"([^"]+)"/g)].map((match) => match[1]),
        all: request.includes('mock-form-all'),
      }
    : undefined;
  return { intent: talk ? 'talk' : 'modify', kind, decisions, ...(form ? { form } : {}) };
}

async function sendSlow(res, content) {
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, authorization',
  });
  const size = Math.ceil(content.length / 10);
  for (let at = 0; at < content.length; at += size) {
    res.write(chunk({ role: 'assistant', content: content.slice(at, at + size) }));
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  res.write(
    `data: ${JSON.stringify({ ...BASE, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 400, completion_tokens: 200, total_tokens: 600 } })}\n\n`,
  );
  res.end('data: [DONE]\n\n');
}

function readBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (part) => (body += part));
    req.on('end', () => resolve(body));
  });
}

// Requests seen since the last reset, by kind of prompt, for E2E assertions on how many model calls
// an edit cost and in which order. GET /__count returns them; /__count?reset=1 returns them and clears them.
// Each Playwright worker talks to its own `/w<n>` URL prefix and gets its own counters, so parallel workers
// do not disturb each other. A request without a prefix uses the `default` namespace.
const SEQUENCE_LIMIT = 500;
const seenBy = new Map();

function seenFor(ns) {
  if (!seenBy.has(ns)) seenBy.set(ns, { counts: {}, sequence: [] });
  return seenBy.get(ns);
}

function kindOf(system) {
  if (system.includes('write one interview question')) return 'interview';
  if (system.includes('outline a new BPMN diagram')) return 'outline';
  if (system.includes('narrative parts of a requirements document')) return 'reqdoc';
  if (system.includes('You change the data-entry forms of User Tasks')) return 'formEdit';
  if (system.includes('You design the data-entry forms')) return 'forms';
  if (system.includes('You design DMN decisions')) return 'dmn';
  if (system.includes('check a short first request')) return 'subject';
  if (system.includes('check a short request against an existing')) return 'concrete';
  if (system.includes('route a modeling request')) return 'route';
  if (system.includes('classify a user request')) return 'classify';
  if (system.includes('answer questions about an existing BPMN process')) return 'explain';
  if (system.includes('repair a BPMN RichGraph')) return 'repair';
  if (system.includes('BPMN 2.0 process analyst')) return 'analyze';
  if (system.includes('small JSON edit plan')) return 'ops';
  if (system.includes('BPMN 2.0 process editor')) return 'edit';
  return 'other';
}

function record(ns, kind) {
  const seen = seenFor(ns);
  seen.counts[kind] = (seen.counts[kind] ?? 0) + 1;
  seen.sequence.push(kind);
  if (seen.sequence.length > SEQUENCE_LIMIT) seen.sequence.shift();
}

function textOf(message) {
  return typeof message.content === 'string' ? message.content : JSON.stringify(message.content);
}

function stateFrom(text) {
  const start = text.lastIndexOf('[STATE]');
  if (start < 0) return null;
  const jsonStart = text.indexOf('{', start);
  const end = text.indexOf('\n\n[', jsonStart);
  if (jsonStart < 0 || end < 0) return null;
  try {
    return JSON.parse(text.slice(jsonStart, end));
  } catch {
    return null;
  }
}

function editGraph(state, request) {
  if (!state?.elements) return state;
  if (request.includes('break semantic')) {
    const start = state.elements.find((element) => element.type === 'bpmn:StartEvent');
    if (start) {
      start.eventDefinition = 'link';
      start.linkName = 'BROKEN';
    }
    return state;
  }
  if (request.includes("new lane called 'Legal'")) {
    state.lanes ??= [];
    state.lanes.push({
      id: 'lane_legal',
      name: 'Legal',
      order: state.lanes.length,
      ...(state.pools?.[0] ? { poolId: state.pools[0].id } : {}),
    });
    const task = state.elements.find((element) => element.id === 'new_task_e2e') ?? state.elements.find((element) => element.type.endsWith('Task'));
    if (task) task.laneId = 'lane_legal';
    state.description = 'Moved a task into a new Legal lane.';
    return state;
  }
  if (request.includes('timer boundary')) {
    const task = state.elements.find((element) => element.id === 'manual') ?? state.elements.find((element) => element.type.endsWith('Task'));
    if (task && !state.elements.some((element) => element.id === 'boundary_timer')) {
      state.elements.push({
        id: 'boundary_timer',
        type: 'bpmn:BoundaryEvent',
        name: 'Timer',
        attachedTo: task.id,
        eventDefinition: 'timer',
        timer: { type: 'duration', value: 'PT1H' },
        ...(task.laneId ? { laneId: task.laneId } : {}),
      });
    }
    state.description = 'Added a timer boundary.';
    return state;
  }
  if (request.includes('note annotation')) {
    const task = state.elements.find((element) => element.id === 'manual') ?? state.elements.find((element) => element.type.endsWith('Task'));
    if (task && !state.elements.some((element) => element.id === 'note_new')) {
      state.elements.push({
        id: 'note_new',
        type: 'bpmn:TextAnnotation',
        name: 'Note',
        text: 'Manual note',
        ...(task.laneId ? { laneId: task.laneId } : {}),
      });
      state.flows.push({
        id: 'assoc_note',
        from: task.id,
        to: 'note_new',
        kind: 'association',
      });
    }
    state.description = 'Added an annotation.';
    return state;
  }
  if (request.includes('error boundary')) {
    const task = state.elements.find((element) => element.id === 'manual') ?? state.elements.find((element) => element.type.endsWith('Task'));
    if (task && !state.elements.some((element) => element.id === 'boundary_new')) {
      state.elements.push({
        id: 'boundary_new',
        type: 'bpmn:BoundaryEvent',
        name: 'New error',
        attachedTo: task.id,
        eventDefinition: 'error',
        ...(task.laneId ? { laneId: task.laneId } : {}),
      });
    }
    state.description = 'Added an error boundary.';
    return state;
  }
  if (request.includes('without a frame')) {
    const task = state.elements.find((element) => element.type.endsWith('Task'));
    if (task) task.group = 'Manual Step';
    state.description = 'Added a group reference without a frame.';
    return state;
  }
  if (request.includes('three links')) {
    const laneId = state.lanes?.[0]?.id;
    state.elements.push(
      { id: 'link_dup_1', type: 'bpmn:IntermediateThrowEvent', name: 'Link one', eventDefinition: 'link', linkName: 'DUP', ...(laneId ? { laneId } : {}) },
      { id: 'link_dup_2', type: 'bpmn:IntermediateThrowEvent', name: 'Link two', eventDefinition: 'link', linkName: 'DUP', ...(laneId ? { laneId } : {}) },
      { id: 'link_dup_3', type: 'bpmn:IntermediateCatchEvent', name: 'Link catch', eventDefinition: 'link', linkName: 'DUP', ...(laneId ? { laneId } : {}) },
    );
    state.description = 'Added three link events sharing a name.';
    return state;
  }
  if (request.includes('cross-pool link') && (state.pools?.length ?? 0) >= 2) {
    const [first, second] = state.lanes ?? [];
    state.elements.push(
      { id: 'link_throw_cross', type: 'bpmn:IntermediateThrowEvent', name: 'Throw cross', eventDefinition: 'link', linkName: 'CROSS', ...(first ? { laneId: first.id } : {}) },
      { id: 'link_catch_cross', type: 'bpmn:IntermediateCatchEvent', name: 'Catch cross', eventDefinition: 'link', linkName: 'CROSS', ...(second ? { laneId: second.id } : {}) },
    );
    state.description = 'Paired link events across pools.';
    return state;
  }
  if (request.includes('Notify Legal')) {
    const task = state.elements.find((element) => element.type.endsWith('Task'));
    if (task && !state.elements.some((element) => element.id === 'task_notify_legal')) {
      state.elements.push({
        id: 'task_notify_legal',
        type: 'bpmn:ServiceTask',
        name: 'Notify Legal',
        laneId: task.laneId,
      });
      state.flows.push({
        id: 'flow_notify_legal',
        from: task.id,
        to: 'task_notify_legal',
        kind: 'sequence',
      });
    }
    state.description = 'Added a Notify Legal service task.';
    return state;
  }
  // Task B drift: renames the requested task, plus an unrelated task and a
  // lane the plan's scope does not cover. The freeze guard must revert those.
  if (request.includes('with drift')) {
    for (const element of state.elements) {
      if (element.name === 'Review') element.name = 'Inspect';
      else if (element.type.endsWith('Task')) element.name = `${element.name} (drifted)`;
    }
    const lane = state.lanes?.find((candidate) => candidate.name === 'Approve');
    if (lane) lane.name = 'Drifted lane';
    state.description = 'Renamed Review to Inspect.';
    return state;
  }
  // Container-only edits. The rename branch comes first: the chat history in
  // a later request still contains the add prompt.
  if (request.includes('rename the pool Client to Customer')) {
    const pool = state.pools?.find((candidate) => candidate.name === 'Client');
    if (pool) pool.name = 'Customer';
    state.description = 'Renamed the pool Client to Customer.';
    return state;
  }
  if (request.includes('rename the empty pool to Client')) {
    // "Empty" means no element sits in one of its lanes, so the handler does
    // not depend on what name the importer gives a nameless participant.
    const lanePool = new Map((state.lanes ?? []).map((lane) => [lane.id, lane.poolId]));
    const used = new Set(state.elements.map((element) => lanePool.get(element.laneId)));
    const pool = state.pools?.find((candidate) => !used.has(candidate.id));
    if (pool) pool.name = 'Client';
    state.description = 'Renamed the empty pool to Client.';
    return state;
  }
  if (request.includes('add an empty pool called Client') || request.includes('add an empty pool named Client')) {
    if (!state.pools?.some((pool) => pool.id === 'pool_client')) {
      // A lanes-only diagram is one implicit pool: make it explicit first, unless a black box alone
      // is asked for: that reply leaves the process pool to the app.
      if (!state.pools?.length && !request.includes('named Client')) {
        state.pools = [{ id: 'pool_main', name: state.process.name }];
        for (const lane of state.lanes ?? []) lane.poolId ??= 'pool_main';
      }
      state.pools ??= [];
      // "named" asks for a black-box pool (no process); "called" keeps the expanded one.
      state.pools.push({ id: 'pool_client', name: 'Client', ...(request.includes('named Client') ? { blackBox: true } : {}) });
      state.process.kind = 'collaboration';
    }
    state.description = 'Added an empty Client pool.';
    return state;
  }
  const task = state.elements.find((element) => element.id === 'new_task_e2e');
  if (task && request.includes('Final Check')) task.name = 'Final Check';
  state.description = 'Updated the requested task.';
  return state;
}

function repairGraph(state) {
  if (!state?.elements) return state;
  const start = state.elements.find((element) => element.type === 'bpmn:StartEvent');
  if (start?.eventDefinition === 'link') {
    delete start.eventDefinition;
    delete start.linkName;
  }
  return state;
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type, authorization',
    });
    res.end();
    return;
  }
  const url = new URL(req.url, 'http://mock');
  const prefixed = url.pathname.match(/^\/w(\d+)(\/.*)$/);
  const ns = prefixed ? prefixed[1] : 'default';
  const route = prefixed ? prefixed[2] : url.pathname;
  if (route === '/__count') {
    const seen = seenFor(ns);
    const total = Object.values(seen.counts).reduce((sum, n) => sum + n, 0);
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify({ total, counts: seen.counts, sequence: seen.sequence }));
    if (url.searchParams.has('reset')) {
      seen.counts = {};
      seen.sequence = [];
    }
    return;
  }
  if (route === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
    return;
  }
  if (route === '/v1/models') {
    res.writeHead(200, {
      'content-type': 'application/json',
      'access-control-allow-origin': '*',
    });
    res.end(JSON.stringify({ data: [{ id: 'mock' }] }));
    return;
  }
  if (route !== '/v1/chat/completions' || req.method !== 'POST') {
    res.writeHead(404);
    res.end();
    return;
  }

  const body = await readBody(req);
  let payload = {};
  try { payload = JSON.parse(body); } catch { /* fall through */ }
  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  const system = [
    typeof payload.system === 'string' ? payload.system : '',
    ...messages
      .filter((message) => message.role === 'system')
      .map((message) => (typeof message.content === 'string' ? message.content : '')),
  ].join('\n');
  // The branch is picked from the last user message, not from the whole conversation. A follow-up
  // turn (a retry hint) carries no request of its own: it answers the first turn, so it inherits
  // that turn's text. `thread` is every message, for markers that apply to the whole call.
  const turns = messages.filter((message) => message.role === 'user').map(textOf);
  const last = turns.at(-1) ?? '';
  const followUp = turns.length > 1 && !last.includes('[REQ]');
  const user = followUp ? `${turns[0]}\n${last}` : last;
  const thread = messages.map(textOf).join('\n');
  const state = stateFrom(user);
  const kind = kindOf(system);
  record(ns, kind);

  for (const [status, message] of [[401, 'Authentication Fails'], [402, 'Insufficient Balance']]) {
    if (thread.includes(`mock-error-${status}`)) {
      res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify({ error: { message } }));
      return;
    }
  }
  if (thread.includes('mock-slow')) await new Promise((resolve) => setTimeout(resolve, 10_000));

  if (kind === 'forms') {
    const reply = JSON.stringify(formsReply(user));
    if (user.includes('mock-forms-slow')) await sendSlow(res, reply);
    else send(res, reply);
    return;
  }
  if (kind === 'formEdit') {
    send(res, JSON.stringify(formEditReply(user)));
    return;
  }
  if (kind === 'dmn') {
    send(res, JSON.stringify(dmnReply(user)));
    return;
  }
  if (kind === 'reqdoc') {
    const reply = reqdocReply(user);
    const body = typeof reply === 'string' ? reply : JSON.stringify(reply);
    if (user.includes('mock-reqdoc-slow')) await sendSlow(res, body);
    else send(res, body);
    return;
  }
  if (kind === 'outline') {
    // No phases: the app draws at once, as before the outline existed.
    send(res, JSON.stringify({ phases: [] }));
    return;
  }
  if (kind === 'interview') {
    // Interview mode: a worded question for the [SLOT]. `mock-interview-fail` in the last answer: the call fails (the app keeps its fixed question).
    if (user.includes('mock-interview-fail')) {
      res.writeHead(500, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify({ error: { message: 'interview question failed' } }));
      return;
    }
    const slot = user.match(/\[SLOT\]\n(\w+)/)?.[1] ?? 'unknown';
    send(res, JSON.stringify({ question: `Mock question for ${slot}?`, picks: [`Mock ${slot} A`, `Mock ${slot} B`] }));
    return;
  }
  if (kind === 'subject') {
    // `mock-nosubject` in the request: it names nothing to draw. `mock-subject-fail`: the check itself fails.
    if (user.includes('mock-subject-fail')) {
      res.writeHead(500, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify({ error: { message: 'subject check failed' } }));
      return;
    }
    send(res, JSON.stringify({ hasSubject: !user.includes('mock-nosubject') }));
    return;
  }
  if (kind === 'concrete') {
    // `mock-vague` in the [REQUEST]: it names no change. A picked option (" — ") is concrete. `mock-concrete-fail`: the check fails.
    const request = user.slice(user.indexOf('[REQUEST]'));
    if (request.includes('mock-concrete-fail')) {
      res.writeHead(500, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify({ error: { message: 'concrete check failed' } }));
      return;
    }
    send(res, JSON.stringify({ concrete: !(request.includes('mock-vague') && !request.includes(' — ')) }));
    return;
  }
  if (kind === 'route') {
    const reply = routeReply(user);
    send(res, typeof reply === 'string' ? reply : JSON.stringify(reply));
    return;
  }
  if (system.includes('classify a user request')) {
    // A request about a form is "talk", as the router prompt says.
    const at = user.lastIndexOf('[REQUEST]\n');
    const aboutForm = at >= 0 && /\bforms?\b/i.test(user.slice(at));
    // Only the request decides, not the [HISTORY] before it: a verbless edit follows earlier questions in the same chat.
    const asked = at >= 0 ? user.slice(at) : user;
    send(res, JSON.stringify({ intent: aboutForm || asked.includes('mock-suggest') || asked.includes('mock-findings') || asked.includes('mock-answer-slow') || asked.includes('Explain') || asked.includes('What') || asked.includes('?') ? 'talk' : 'modify' }));
    return;
  }
  if (system.includes('answer questions about an existing BPMN process')) {
    // `mock-product-echo`: say what the product facts in the system prompt say about DMN, so a test sees they reached the model.
    if (user.includes('mock-product-echo')) {
      send(res, /DMN decision tables are available/.test(system)
        ? 'DMN decision tables are available in the app. (from the product facts)'
        : 'DMN is not available in the app. (from the product facts)');
      return;
    }
    // `mock-forms-echo`: answer from the [FORMS] block only, and name the block, so a test sees what reached the model
    // and that the disclosure filter turns the tag into words.
    if (user.includes('mock-forms-echo')) {
      const at = user.indexOf('\n\n[FORMS]\n');
      const block = at < 0 ? '' : user.slice(at, user.indexOf('\n\n[QUESTION]'));
      const labels = [...block.matchAll(/^\d+\. "(.+?)"/gm)].map((match) => match[1]);
      const summary = block.split('\n').find((line) => line.startsWith('- ')) ?? 'none';
      send(res, labels.length > 0
        ? `The form asks: ${labels.join('; ')}. Summary: ${summary} (from [FORMS])`
        : `No fields listed. Summary: ${summary} (from [FORMS])`);
      return;
    }
    // `mock-decisions-echo`: answer from the [DECISIONS] block only, and name the block, so a test sees what reached the model.
    if (user.includes('mock-decisions-echo')) {
      const at = user.indexOf('\n\n[DECISIONS]\n');
      const block = at < 0 ? '' : user.slice(at, user.indexOf('\n\n[QUESTION]'));
      const names = [...block.matchAll(/^- "(.+?)":/gm)].map((match) => match[1]);
      const rules = [...block.matchAll(/^\d+\. when .+$/gm)].map((match) => match[0]);
      const selected = block.split('\n').find((line) => line.startsWith('Selected in the Decisions workspace')) ?? 'none';
      send(res, names.length > 0
        ? `Decisions: ${names.join('; ')}. Rules: ${rules.join(' / ') || 'not listed'}. ${selected} (from [DECISIONS])`
        : 'No decisions listed (from [DECISIONS])');
      return;
    }
    // `mock-suggest`: an answer that recommends a change ends with a SUGGEST line, which the app turns into a button.
    if (user.includes('mock-suggest')) {
      send(res, 'A notice to Legal after the first task would help.\nSUGGEST: Notify Legal after the first task');
      return;
    }
    // `mock-findings`: a check of the coverage fixture; each FINDING line becomes a card.
    if (user.includes('mock-findings')) {
      send(res, [
        'Two problems.',
        'FINDING: manual | The check has no clear name | rename this to Verify request',
        'FINDING: send | The notice does not say who gets it | rename this to Notify applicant',
      ].join('\n'));
      return;
    }
    // `mock-answer-slow`: an answer that arrives in pieces, so a test sees it while it is written.
    if (user.includes('mock-answer-slow')) {
      await sendSlow(res, [
        'The request is checked first.',
        '',
        'After the check the process waits for the timer, then sends a notice to the person who asked and closes the case. Nothing else happens before the end.',
        'FINDING: manual | The check has no clear name | rename this to Verify request',
      ].join('\n'));
      return;
    }
    send(res, 'The timer waits for PT1H before the process continues. Element id: timer.');
    return;
  }
  if (system.includes('repair a BPMN RichGraph')) {
    send(res, JSON.stringify(repairGraph(state)));
    return;
  }
  if (system.includes('BPMN 2.0 process analyst')) {
    const generated = {
      version: 1,
      description: 'Mock generated process.',
      meta: { createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), originalPrompt: 'mock', editHistory: [] },
      process: { id: 'Process_mock', name: 'Mock', kind: 'process' },
      elements: [
        // An image request starts broken so the repair pass has something to fix.
        { id: 'start', type: 'bpmn:StartEvent', name: 'Start', ...(user.includes('"image_url"') ? { eventDefinition: 'link', linkName: 'BROKEN' } : {}) },
        { id: 'task', type: 'bpmn:UserTask', name: 'Work' },
        { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
      ],
      flows: [
        { id: 'flow_1', from: 'start', to: 'task', kind: 'sequence' },
        { id: 'flow_2', from: 'task', to: 'end', kind: 'sequence' },
      ],
    };
    // "both": one Business Rule Task for each decision named in [DECISION STEPS], before the work task.
    const steps = decisionSteps(user);
    if (steps.length > 0) {
      const tasks = steps.map((step, index) => ({ id: step.taskId ?? `brt_${index + 1}`, type: 'bpmn:BusinessRuleTask', name: step.name }));
      generated.elements.splice(1, 0, ...tasks);
      const order = ['start', ...tasks.map((task) => task.id), 'task', 'end'];
      generated.flows = order.slice(1).map((to, index) => ({ id: `flow_${index + 1}`, from: order[index], to, kind: 'sequence' }));
    }
    // A message named like the User Task: the app gives the task another id (`task_2`) and must keep the diagram and its forms agreeing on it.
    if (user.includes('mock-id-collide')) generated.messages = [{ id: 'task', name: 'Work request' }];
    // A send task that points at a message the model never listed: the app creates the message and keeps the link.
    if (user.includes('mock-ref-missing')) {
      generated.elements.splice(2, 0, { id: 'notify', type: 'bpmn:SendTask', name: 'Notify', ref: 'notify_msg' });
      generated.flows.splice(1, 1,
        { id: 'flow_2', from: 'task', to: 'notify', kind: 'sequence' },
        { id: 'flow_3', from: 'notify', to: 'end', kind: 'sequence' },
      );
    }
    // Q2: an image that shows only an external party: a black-box pool and lanes with no pool.
    if (user.includes('mock-black-box')) {
      generated.pools = [{ id: 'pool_client', name: 'Client', blackBox: true }];
      generated.lanes = [{ id: 'lane_team', name: 'Team', order: 0 }];
      for (const element of generated.elements) element.laneId = 'lane_team';
    }
    // L2: a timer the model wrote as free text, which no repair can place. The
    // retry gets a fixed answer only after its hint names the failing path;
    // "mock-bad-timer-always" never fixes it.
    if (user.includes('mock-bad-timer')) {
      const fixed = !user.includes('mock-bad-timer-always') && user.includes('elements[2].timer');
      generated.elements.splice(2, 0, {
        id: 'wait',
        type: 'bpmn:IntermediateCatchEvent',
        name: 'Wait',
        eventDefinition: 'timer',
        timer: fixed ? { type: 'duration', value: 'PT1H' } : 'sometime tomorrow',
      });
      generated.flows.splice(1, 1,
        { id: 'flow_2', from: 'task', to: 'wait', kind: 'sequence' },
        { id: 'flow_3', from: 'wait', to: 'end', kind: 'sequence' },
      );
    }
    send(res, JSON.stringify(generated));
    return;
  }
  if (system.includes('small JSON edit plan')) {
    // Task D1: "rename the pool to X" names no pool. With one pool it is clear
    // and applies; with two or more the mock asks which. A follow-up
    // "rename the pool to X — <pool name>" picks the pool. Match the [REQ]
    // only: the [HISTORY] block still holds earlier prompts.
    // A [NOTE] after the request (the intent check already said modify) is not part of it.
    const req = user.slice(user.lastIndexOf('[REQ]') + '[REQ]'.length).split('\n\n[NOTE]\n')[0].trim();
    // Conversation history: "add that" refers to the explain answer. The new task is named
    // after the answer only when the answer reached the [HISTORY] block. `[HISTORY]\n` (with
    // the newline) is the real block; the system prompt says "[HISTORY] is".
    if (req === 'add that' && state?.elements) {
      const at = user.lastIndexOf('[HISTORY]\n');
      const history = at < 0 ? '' : user.slice(at, user.lastIndexOf('[REQ]'));
      const seen = history.includes('Assistant: The timer waits for PT1H');
      const task = state.elements.find((element) => element.type.endsWith('Task'));
      send(res, JSON.stringify({
        description: seen ? 'Added a task for the timer wait.' : 'The explain answer did not reach the model.',
        ops: [{
          kind: 'create-element',
          element: {
            id: 'task_history',
            type: 'bpmn:ServiceTask',
            name: seen ? 'Wait for PT1H' : 'History missing',
            ...(task?.laneId ? { laneId: task.laneId } : {}),
          },
        }],
      }));
      return;
    }
    // Standard fields: a description is documentation, so this edit renders in place.
    if (req.includes('Document the review step') && state?.elements?.some((element) => element.id === 'task_review')) {
      send(res, JSON.stringify({
        description: 'Documented the review step.',
        ops: [{ kind: 'update-element', id: 'task_review', patch: { description: 'Reviewed by two people.' } }],
      }));
      return;
    }
    // F1b: "rename this to X" is about the first `element` line of [SELECTION]. Without one it asks which step.
    const renameThis = req.match(/^rename this to (.+)$/);
    if (renameThis && state?.elements) {
      const at = user.lastIndexOf('\n\n[SELECTION]\n');
      const block = at < 0 ? '' : user.slice(at, user.lastIndexOf('\n\n[REQ]'));
      const line = block.split('\n').find((entry) => /^- element \S+ /.test(entry));
      if (line) {
        const id = line.split(' ')[2];
        send(res, JSON.stringify({
          description: `Renamed the selected step to ${renameThis[1]}.`,
          ops: [{ kind: 'update-element', id, patch: { name: renameThis[1] } }],
        }));
      } else {
        const steps = state.elements.filter((element) => element.type.endsWith('Task')).slice(0, 4);
        send(res, JSON.stringify({
          clarify: { question: 'Which step should I rename?', options: steps.map((element) => element.name) },
        }));
      }
      return;
    }
    const poolRename = req.match(/^rename the pool to (.+?)(?: — (.+))?$/);
    if (poolRename && state?.pools?.length) {
      const [, name, picked] = poolRename;
      const pools = state.pools;
      const target = picked ? pools.find((pool) => pool.name === picked) : pools.length === 1 ? pools[0] : undefined;
      if (target) {
        send(res, JSON.stringify({
          description: `Renamed the pool ${target.name} to ${name}.`,
          ops: [{ kind: 'update-pool', id: target.id, patch: { name } }],
        }));
        return;
      }
      if (!picked) {
        send(res, JSON.stringify({
          clarify: { question: 'Which pool should I rename?', options: pools.slice(0, 4).map((pool) => pool.name) },
        }));
        return;
      }
    }
    // Interview mode: a composed answer adds one step before the end event, or names the end. Only the [REQ] counts.
    const interviewStep = req.match(/^Add a step "(.+)" (?:right after the start event|after the latest step)/);
    if (interviewStep && state?.elements) {
      const id = `task_iv_${state.elements.length}`;
      const end = state.elements.find((element) => element.type === 'bpmn:EndEvent');
      const flow = state.flows.find((item) => item.to === end?.id);
      if (flow) {
        send(res, JSON.stringify({
          description: `Added ${interviewStep[1]}.`,
          ops: [
            { kind: 'create-element', element: { id, type: 'bpmn:UserTask', name: interviewStep[1] } },
            { kind: 'create-flow', flow: { id: `flow_${id}`, from: id, to: flow.to, kind: 'sequence' } },
            { kind: 'update-flow', id: flow.id, patch: { to: id } },
          ],
        }));
        return;
      }
    }
    const interviewEnd = req.match(/^The process ends when: (.+)\. Name the end event/);
    if (interviewEnd && state?.elements) {
      const end = state.elements.find((element) => element.type === 'bpmn:EndEvent');
      if (end) {
        send(res, JSON.stringify({
          description: `The process ends when ${interviewEnd[1]}.`,
          ops: [{ kind: 'update-element', id: end.id, patch: { name: interviewEnd[1] } }],
        }));
        return;
      }
    }
    if (user.includes("new lane called 'Legal'") || user.includes('break semantic')) {
      send(res, JSON.stringify({ needsFullGraph: true }));
      return;
    }
    if (user.includes('Notify Legal') && state?.elements) {
      const task = state.elements.find((element) => element.type.endsWith('Task'));
      if (task && !state.elements.some((element) => element.id === 'task_notify_legal')) {
        send(res, JSON.stringify({
          description: 'Added a Notify Legal service task.',
          ops: [
            {
              kind: 'create-element',
              element: {
                id: 'task_notify_legal',
                type: 'bpmn:ServiceTask',
                name: 'Notify Legal',
                ...(task.laneId ? { laneId: task.laneId } : {}),
              },
            },
            {
              kind: 'create-flow',
              flow: { id: 'flow_notify_legal', from: task.id, to: 'task_notify_legal', kind: 'sequence' },
            },
          ],
        }));
        return;
      }
    }
    if (user.includes("boundary with a path from 'Manual check'") && state?.elements) {
      const task = state.elements.find((element) => element.id === 'manual');
      const end = state.elements.find((element) => element.id === 'end');
      if (task && end && !state.elements.some((element) => element.id === 'boundary_path')) {
        send(res, JSON.stringify({
          description: 'Added a boundary with a path.',
          ops: [
            {
              kind: 'create-element',
              element: {
                id: 'boundary_path',
                type: 'bpmn:BoundaryEvent',
                name: 'Escalate',
                attachedTo: task.id,
                eventDefinition: 'escalation',
                ...(task.laneId ? { laneId: task.laneId } : {}),
              },
            },
            {
              kind: 'create-flow',
              flow: { id: 'flow_boundary_path', from: 'boundary_path', to: end.id, kind: 'sequence' },
            },
          ],
        }));
        return;
      }
    }
    if (user.includes("timer boundary to 'Manual check'") && state?.elements) {
      const task = state.elements.find((element) => element.id === 'manual');
      if (task && !state.elements.some((element) => element.id === 'boundary_timer')) {
        send(res, JSON.stringify({
          description: 'Added a timer boundary.',
          ops: [
            {
              kind: 'create-element',
              element: {
                id: 'boundary_timer',
                type: 'bpmn:BoundaryEvent',
                name: 'Timer',
                attachedTo: task.id,
                eventDefinition: 'timer',
                timer: { type: 'duration', value: 'PT1H' },
                ...(task.laneId ? { laneId: task.laneId } : {}),
              },
            },
          ],
        }));
        return;
      }
    }
    // L1: a step inserted into a flow retargets the flow and adds one that continues to the old end.
    const insert = req.match(/^Insert Check Quota between '(.+)' and '(.+)'\.?$/);
    if (insert && state?.flows && !state.elements.some((element) => element.id === 'task_quota')) {
      const idOf = (name) => state.elements.find((element) => element.name === name)?.id;
      const flow = state.flows.find((item) => item.from === idOf(insert[1]) && item.to === idOf(insert[2]));
      if (flow) {
        send(res, JSON.stringify({
          description: 'Inserted Check Quota.',
          ops: [
            { kind: 'create-element', element: { id: 'task_quota', type: 'bpmn:UserTask', name: 'Check Quota' } },
            { kind: 'create-flow', flow: { id: 'flow_quota', from: 'task_quota', to: flow.to, kind: 'sequence' } },
            { kind: 'update-flow', id: flow.id, patch: { to: 'task_quota' } },
          ],
        }));
        return;
      }
    }
    // R2: a step deleted and its neighbours joined: the incoming flow moves to the step's successor.
    const del = req.match(/^Delete '(.+)' and join '(.+)' to '(.+)'\.?$/);
    if (del && state?.flows) {
      const idOf = (name) => state.elements.find((element) => element.name === name)?.id;
      const [step, before, after] = [idOf(del[1]), idOf(del[2]), idOf(del[3])];
      const incoming = state.flows.find((item) => item.from === before && item.to === step);
      const outgoing = state.flows.find((item) => item.from === step && item.to === after);
      if (step && incoming && outgoing) {
        send(res, JSON.stringify({
          description: `Deleted ${del[1]}.`,
          ops: [
            { kind: 'remove-flow', id: outgoing.id },
            { kind: 'remove-element', id: step },
            { kind: 'update-flow', id: incoming.id, patch: { to: after } },
          ],
        }));
        return;
      }
    }
    // A plain rename of one step, as an ops reply: an update-element op the canvas can replay in place.
    const renameStep = req.match(/^Rename the step '(.+)' to '(.+)'\.?$/);
    if (renameStep && state?.elements) {
      const task = state.elements.find((element) => element.name === renameStep[1]);
      if (task) {
        send(res, JSON.stringify({
          description: `Renamed ${renameStep[1]} to ${renameStep[2]}.`,
          ops: [{ kind: 'update-element', id: task.id, patch: { name: renameStep[2] } }],
        }));
        return;
      }
    }
    if (user.includes("Make 'Manual check' a loop") && state?.elements) {
      const task = state.elements.find((element) => element.name === 'Manual check');
      if (task) {
        send(res, JSON.stringify({
          description: 'Made Manual check a loop.',
          ops: [{ kind: 'update-element', id: task.id, patch: { loop: { type: 'standard' } } }],
        }));
        return;
      }
    }
    if (user.includes('extended artifacts') && state?.elements) {
      const task = state.elements.find((element) => element.type.endsWith('Task'));
      send(res, JSON.stringify({
        description: 'Added artifacts, a loop and a conditional event.',
        ops: [
          {
            kind: 'create-element',
            element: { id: 'store_billing', type: 'bpmn:DataStoreReference', name: 'Billing DB' },
          },
          {
            kind: 'create-element',
            element: { id: 'group_review', type: 'bpmn:Group', name: 'Review group' },
          },
          {
            kind: 'create-element',
            element: {
              id: 'task_retry_payment',
              type: 'bpmn:ServiceTask',
              name: 'Retry payment',
              loop: { type: 'standard', testBefore: true, maximum: 3 },
              ...(task?.laneId ? { laneId: task.laneId } : {}),
            },
          },
          {
            kind: 'create-element',
            element: {
              id: 'event_check_stock',
              type: 'bpmn:IntermediateCatchEvent',
              name: 'Check stock',
              eventDefinition: 'conditional',
              attributes: { condition: 'stock > 0' },
              ...(task?.laneId ? { laneId: task.laneId } : {}),
            },
          },
        ],
      }));
      return;
    }
    if (user.includes('Billing DB') && state?.elements) {
      send(res, JSON.stringify({
        description: 'Added a Billing DB data store.',
        ops: [
          {
            kind: 'create-element',
            element: { id: 'store_billing', type: 'bpmn:DataStoreReference', name: 'Billing DB' },
          },
        ],
      }));
      return;
    }
    if (user.includes('Retry payment') && state?.elements) {
      const task = state.elements.find((element) => element.type.endsWith('Task'));
      send(res, JSON.stringify({
        description: 'Added a retry task.',
        ops: [
          {
            kind: 'create-element',
            element: {
              id: 'task_retry_payment',
              type: 'bpmn:ServiceTask',
              name: 'Retry payment',
              loop: { type: 'standard', testBefore: true, maximum: 3 },
              ...(task?.laneId ? { laneId: task.laneId } : {}),
            },
          },
        ],
      }));
      return;
    }
    if (user.includes('Check stock') && state?.elements) {
      const task = state.elements.find((element) => element.type.endsWith('Task'));
      send(res, JSON.stringify({
        description: 'Added a conditional catch event.',
        ops: [
          {
            kind: 'create-element',
            element: {
              id: 'event_check_stock',
              type: 'bpmn:IntermediateCatchEvent',
              name: 'Check stock',
              eventDefinition: 'conditional',
              attributes: { condition: 'stock > 0' },
              ...(task?.laneId ? { laneId: task.laneId } : {}),
            },
          },
        ],
      }));
      return;
    }
    if (user.includes('Review group') && state?.elements) {
      send(res, JSON.stringify({
        description: 'Added a Review group.',
        ops: [
          {
            kind: 'create-element',
            element: { id: 'group_review', type: 'bpmn:Group', name: 'Review group' },
          },
        ],
      }));
      return;
    }
    // Task B: container edits as typed ops. The rename branch comes first:
    // the chat history in a later request still contains the add prompt.
    if (user.includes('rename the pool Client to Customer') && state?.pools) {
      const pool = state.pools.find((candidate) => candidate.name === 'Client');
      if (pool) {
        send(res, JSON.stringify({
          description: 'Renamed the pool Client to Customer.',
          ops: [{ kind: 'update-pool', id: pool.id, patch: { name: 'Customer' } }],
        }));
        return;
      }
    }
    if ((user.includes('add an empty pool called Client') || user.includes('add an empty pool named Client')) && state?.elements
      && !state.pools?.some((pool) => pool.id === 'pool_client')) {
      const ops = [];
      // A lanes-only diagram is one implicit pool: make it explicit first, unless a black box alone
      // is asked for: that reply leaves the process pool to the app.
      if (!state.pools?.length && !user.includes('named Client')) {
        ops.push({ kind: 'create-pool', pool: { id: 'pool_main', name: state.process.name } });
        for (const lane of state.lanes ?? []) {
          ops.push({ kind: 'update-lane', id: lane.id, patch: { poolId: 'pool_main' } });
        }
      }
      ops.push({
        kind: 'create-pool',
        pool: { id: 'pool_client', name: 'Client', ...(user.includes('named Client') ? { blackBox: true } : {}) },
      });
      send(res, JSON.stringify({ description: 'Added an empty Client pool.', ops }));
      return;
    }
    if (user.includes('with drift') && state?.elements) {
      const target = state.elements.find((element) => element.name === 'Review');
      send(res, JSON.stringify({
        needsFullGraph: true,
        scope: { elements: target ? [target.id] : [], containers: false },
      }));
      return;
    }
    if (user.includes('message flow back to Customer') && state?.pools) {
      send(res, JSON.stringify({
        description: 'Added a message flow back to the customer.',
        ops: [
          {
            kind: 'create-flow',
            flow: { id: 'mf_new', from: 'supplier_receive', to: 'pool_customer', kind: 'message' },
          },
        ],
      }));
      return;
    }
    send(res, JSON.stringify({ needsFullGraph: true }));
    return;
  }
  if (system.includes('BPMN 2.0 process editor')) {
    send(res, JSON.stringify(editGraph(state, user)));
    return;
  }
  send(res, JSON.stringify({ ok: true }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mock LLM listening on http://127.0.0.1:${PORT}/v1`);
});
