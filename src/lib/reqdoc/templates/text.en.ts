/**
 * Document wording, English. Headings and phrase patterns only: user content (names, labels) is
 * never translated by code. `{name}` marks a value filled in by `fill`. Keep the keys in step with
 * `text.id.ts`; the type of that table is derived from this one.
 */
export const TEXT_EN = {
  // Section headings (`section.<SectionId>`)
  'section.info': 'Document information',
  'section.summary': 'Summary',
  'section.goals': 'Problem and goals',
  'section.users': 'Users and roles',
  'section.scope': 'Scope',
  'section.stories': 'User stories',
  'section.flow': 'Process flow',
  'section.rules': 'Business rules',
  'section.integrations': 'Notifications and integrations',
  'section.acceptance': 'Acceptance criteria',
  'section.metrics': 'Success metrics',
  'section.questions': 'Open questions',
  'section.assumptions': 'Assumptions',
  'section.introduction': 'Introduction',
  'section.overall': 'Overall description',
  'section.interfaces': 'External interfaces',
  'section.functional': 'Functional requirements',
  'section.journey': 'Process journey',
  'section.data': 'Data requirements',
  'section.events': 'Events, timing and exceptions',
  'section.nfr': 'Non-functional requirements',
  'section.traceability': 'Traceability matrix',
  'section.engine': 'Engine notes',
  'section.diagram': 'Diagram',

  // Document titles
  'doc.title.prd': '{name}: product requirements',
  'doc.title.srs': '{name}: software requirements specification',

  // Document information labels
  'meta.title': 'Title',
  'meta.version': 'Version',
  'meta.date': 'Date',
  'meta.author': 'Author',
  'meta.client': 'Client',
  'meta.status': 'Status',
  'meta.statusDraft': 'Draft',
  'meta.approvals': 'Approvals',
  'meta.approvalName': 'Name',
  'meta.approvalRole': 'Role',
  'meta.approvalDate': 'Date',
  'meta.approvalSignature': 'Signature',
  'meta.generatedFrom': 'Generated from the diagram saved at {date}.',

  // Item status
  'status.confirm': 'to confirm',
  'status.notSet': 'not set',
  'status.none': 'none',

  // Requirement id kinds
  'kind.US': 'User story',
  'kind.FR': 'Functional requirement',
  'kind.BR': 'Business rule',
  'kind.DATA': 'Data item',
  'kind.UI': 'Screen',
  'kind.INT': 'Interface',
  'kind.EVT': 'Event or timing',
  'kind.EXC': 'Exception',
  'kind.AC': 'Acceptance criterion',
  'kind.NFR': 'Non-functional requirement',
  'kind.Q': 'Open question',

  // Phrase patterns
  'phrase.story': 'As {lane}, I can {task}.',
  'phrase.fr.user': 'The system shall let {lane} {task}.',
  'phrase.fr.auto': 'The system shall automatically {task}.',
  'phrase.fr.route': 'The system shall route the request by "{gateway}".',
  'phrase.ac.given': 'Given {text}',
  'phrase.ac.when': 'When {text}',
  'phrase.ac.then': 'Then {text}',
  'phrase.more': '+{count} more',
  'phrase.confirmValue': '{what}: to confirm',

  // Journey cards
  'step.type': 'Type',
  'step.lane': 'Lane',
  'step.from': 'Reached by',
  'step.requirements': 'Requirements',
  'step.scenarios': 'Acceptance criteria',
  'step.questions': 'Open questions',

  // Traceability matrix columns
  'trace.reqId': 'Requirement',
  'trace.element': 'Element',
  'trace.type': 'Type',
  'trace.lane': 'Lane',
  'trace.elementId': 'Element id',
} as const;

export type TextKey = keyof typeof TEXT_EN;
