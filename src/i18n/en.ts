// Source of truth for message keys. Values are the exact English UI copy.
export const en = {
  // common
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.continue': 'Continue',
  'common.reload': 'Reload',
  'common.retry': 'Retry',
  'common.dismiss': 'Dismiss',
  'common.save': 'Save',
  'common.open': 'Open',
  'common.rename': 'Rename',
  'common.delete': 'Delete',
  'common.keepCurrentDiagram': 'Keep current diagram',

  // app shell
  'app.openSettings': 'Open settings',
  'app.openDiagrams': 'Open diagrams',
  'app.loadingCanvas': 'Loading canvas',
  'app.staleTab.title': 'This diagram changed in another tab',
  'app.staleTab.body': 'Reload this tab to continue without overwriting that work.',
  'app.somethingWrong': 'Something went wrong',
  'app.resetSavedDiagram': 'Reset saved diagram',

  // onboarding gate
  'onboarding.title': 'Before you start',
  'onboarding.intro':
    'This app runs entirely in your browser. There is no server behind it, and nothing is sent to the authors of this app.',
  'onboarding.providerData':
    'Prompts and diagram content are sent to the AI provider you select (DeepSeek, OpenAI, Anthropic, Google, or a router you configure yourself).',
  'onboarding.apiKey':
    "Your API key is stored in this browser and is sent only to that provider.",
  'onboarding.noRevoke':
    'Because there is no backend, this app cannot revoke or delete your key. Use a key with a limited spend limit.',
  'onboarding.exports':
    'Exports stay local: exported files are created on your device and never uploaded.',
  'onboarding.accept': 'I understand',

  // settings
  'settings.title': 'AI Provider Configuration',
  'settings.descRouter': 'Configure your custom OpenAI-compatible proxy.',
  'settings.descProvider':
    "Select your AI provider and enter your API key. We'll fetch available models.",
  'settings.descKeyStays': 'The key stays in this browser and is sent only to that provider.',
  'settings.warning': 'Warning',
  'settings.keyNotSaved': 'The key was not saved. Check the key or use Test connection.',
  'settings.language': 'Language / Bahasa',
  'settings.provider': 'AI Provider',
  'settings.recommended': 'Recommended for most users: DeepSeek — low cost and tested with this app.',
  'settings.providerDesc.openai': 'Use your OpenAI API key (starts with sk-)',
  'settings.providerDesc.anthropic': 'Use your Anthropic API key (starts with sk-ant-)',
  'settings.providerDesc.gemini': 'Use your Google AI API key from Google Cloud Console',
  'settings.providerDesc.deepseek': 'DeepSeek. Enter the API key; the model list is built in.',
  'settings.providerDesc.router': 'OpenAI-compatible proxy. Enter Base URL, API key and models.',
  'settings.getKey': 'Get a key',
  'settings.howToKey': 'How to get a key',
  'settings.howToKeyDeepseek':
    '1. Sign up at platform.deepseek.com. 2. Top up a small prepaid balance. 3. Create an API key and paste it here.',
  'settings.howToKeyOther':
    '1. Sign in to {provider}. 2. Set up billing. 3. Create an API key and paste it here.',
  'settings.baseUrl': 'Base URL',
  'settings.apiKeyLabel': 'API Key',
  'settings.apiKeyPlaceholder': 'Enter your {provider} API key',
  'settings.apiKeyPlaceholderRouter': 'Enter your proxy API key',
  'settings.testing': 'Testing...',
  'settings.testConnection': 'Test connection',
  'settings.connectionOk': 'Connection OK',
  'settings.keyPrivacy':
    'Stored in this browser. Requests go directly to your AI provider; no app server sees the key. Prompts and diagram contents are sent to that provider. Use a limited-spend key: clearing it here does not revoke it at the provider.',
  'settings.modelList': 'Model List',
  'settings.modelIdPlaceholder': 'Model ID (e.g. openai/gpt-4o)',
  'settings.modelLabelPlaceholder': 'Label (optional)',
  'settings.removeModel': 'Remove model',
  'settings.addModel': 'Add model',
  'settings.sampleFailed': 'Could not load the sample diagram',
  'settings.fetchFailed': 'Failed to fetch models',
  'settings.importSupported': 'Supported BPMN import',
  'settings.importSupportedBody':
    'Imports tasks, events, gateways, subprocesses, transactions, call activities, boundary events, pools, nested lanes, data objects, artifacts and sequence/message/association flows. Unsupported elements are skipped and listed after import.',
  'settings.modelTip':
    'Tip: the semantic pipeline needs a model with strong JSON output (for example a recent DeepSeek, GPT, Claude or Gemini model).',
  'settings.clearKey': 'Clear stored key',
  'settings.exploreSample': 'Explore sample',
  'settings.fetching': 'Fetching Models...',
  'settings.save': 'Save Configuration',

  // reset dialog
  'dialog.reset.title': 'Reset Diagram',
  'dialog.reset.body':
    'Are you sure you want to reset the canvas? All unsaved progress will be permanently lost, and the diagram will return to its default empty state.',
  'dialog.reset.confirm': 'Reset Diagram',

  // workspace (diagrams) modal
  'workspace.title': 'Diagrams',
  'workspace.description': 'Each diagram keeps its own graph, chat and snapshots in this browser.',
  'workspace.nameLabel': 'Diagram name',
  'workspace.active': 'Active',
  'workspace.updated': 'Updated {date}',
  'workspace.openNamed': 'Open {name}',
  'workspace.renameNamed': 'Rename {name}',
  'workspace.deleteNamed': 'Delete {name}',
  'workspace.confirmDelete': 'Confirm delete',
  'workspace.confirmDeleteNamed': 'Confirm delete {name}',
  'workspace.newNamePlaceholder': 'New diagram name',
  'workspace.newDiagram': 'New diagram',
  'workspace.downloadBackup': 'Download backup',
  'workspace.restoreBackup': 'Restore from backup',
  'workspace.backupFile': 'Backup file',
  'workspace.nothingImported': 'No diagrams could be imported from this file.',
  'workspace.importedOne': 'Imported {n} diagram',
  'workspace.importedMany': 'Imported {n} diagrams',
  'workspace.skippedSuffix': ', skipped {n}',
  'workspace.restoreFailed': 'Restore failed.',
  'workspace.defaultName': 'Untitled diagram',
  'workspace.cannotDeleteLast': 'Cannot delete the last diagram.',
  'workspace.notBackup': 'Not a BPMN AI Studio backup.',
  'workspace.storageFullImport':
    'Browser storage is full. Imported {n} diagrams before running out of space.',

  // canvas
  'canvas.importFileLabel': 'Import BPMN file',
  'canvas.dismissWarnings': 'Dismiss import warnings',
  'canvas.moreWarnings': '+{n} more',
  'issues.title': 'Issues ({n})',
  'issues.collapse': 'Collapse issues',
  'issues.expand': 'Expand issues',
  'issues.import': 'Import warnings',
  'canvas.zoomIn': 'Zoom In',
  'canvas.zoomOut': 'Zoom Out',
  'canvas.fit': 'Fit to Screen',
  'canvas.import': 'Import BPMN',
  'canvas.exportBpmn': 'Export BPMN',
  'canvas.exportSvg': 'Export SVG',
  'canvas.exportPng': 'Export PNG',
  'canvas.reset': 'Reset Diagram',
  'canvas.showProperties': 'Show Properties',
  'canvas.hideProperties': 'Hide Properties',
  'canvas.showPropertiesPanel': 'Show Properties Panel',
  'canvas.hidePropertiesPanel': 'Hide Properties Panel',
  'canvas.closeProperties': 'Close properties',
  'canvas.renderFailed': 'Diagram could not be rendered: {message}',
  'canvas.importNeedsBpmn': 'Import failed: choose a .bpmn file',
  'canvas.importNotReady': 'Import failed: canvas is not ready yet',
  'canvas.viewControls': 'View controls',
  'canvas.emptyTitle': 'Your diagram will appear here',
  'canvas.emptyBefore': 'Describe the process in the Assistant, pick an example, or ',
  'canvas.emptyImport': 'import a .bpmn file',
  'canvas.building': 'Building your diagram…',
  'topbar.import': 'Import',
  'topbar.export': 'Export',
  'topbar.properties': 'Properties',
  'workspace.resetHint': 'Clear the canvas of the open diagram and start over.',

  // empty state
  'empty.heading': 'What process do you want to map?',
  'empty.hint': 'Describe it in your own words. I draw the BPMN diagram, and you keep refining it here.',
  'empty.try': 'Try an example',
  'empty.example1Label': 'Customer orders online, the warehouse ships, finance invoices',
  'empty.example2Label': 'Pengajuan cuti: atasan menyetujui, HR untuk lebih dari 5 hari',
  'empty.example3Label': 'IT incident escalated to an engineer after 4 hours',
  'empty.example1':
    'Customer places an order online. The warehouse packs and ships it. Finance sends the invoice. If the item is out of stock, notify the customer and cancel the order.',
  'empty.example2':
    'Proses pengajuan cuti: karyawan mengisi form, atasan menyetujui atau menolak, cuti lebih dari 5 hari perlu persetujuan HR, lalu sistem HRIS memotong saldo cuti.',
  'empty.example3':
    'IT incident: a user reports a problem, the helpdesk triages it, and if it is not solved within 4 hours it is escalated to an engineer.',

  // chat panel and prompt card
  'chat.ai': 'AI',
  'chat.you': 'You',
  'chat.greeting':
    "Hello! I'm your BPMN AI Assistant. Describe the business process you'd like to diagram, and I'll generate a BPMN model for you.",
  'chat.generating': 'Generating response...',
  'chat.working': 'Working on it…',
  'chat.changesOne': '1 change',
  'chat.changesMany': '{n} changes',
  'chat.showAllChanges': 'Show all {n}',
  'chat.showFewerChanges': 'Show fewer',
  'chat.cancelled': 'Cancelled.',
  'chat.assistant': 'Assistant',
  'chat.collapsePanel': 'Collapse panel',
  'chat.expandPanel': 'Expand assistant panel',
  'chat.rail': 'Assistant shortcuts',
  'chat.askAi': 'Ask AI',
  'chat.askAiTitle': 'Ask AI ({key})',
  'chat.unread': 'New reply',
  'chat.apiError': 'API Error',
  'chat.renderWarning': 'Diagram Render Warning',
  'chat.cantSend': "Can't send",
  'chat.diagnosticsCopied': 'Diagnostics copied',
  'chat.copyDiagnostics': 'Copy diagnostics',
  'chat.model': 'Model',
  'chat.defaultModel': 'Default: {model}',
  'chat.usageTitle': 'Tokens used by the last request',
  'chat.undoTitle': 'Undo the last AI change ({n} saved)',
  'chat.undoAria': 'Undo last AI change, {n} saved',
  'chat.undoLabel': 'Undo AI change',
  'chat.redo': 'Redo AI change',
  'chat.modelListFallback':
    'Model list unavailable — using built-in defaults. Verify the model ID in Settings.',
  'chat.removeImage': 'Remove image',
  'chat.attachTitle': 'Attach an image of a process',
  'chat.attachDisabledModel': 'This model does not accept images. Choose another model.',
  'chat.attachUnknown': 'Not sure this model accepts images. Try it; if it fails, choose another model.',
  'chat.modelImages': 'images',
  'chat.modelDeprecated': 'deprecated',
  'chat.attachAria': 'Attach image',
  'chat.placeholder': 'Describe a process in your own words…',
  'chat.newlineHint': 'Enter to send, Shift+Enter for a new line',
  'chat.placeholderUnconfigured': 'Configure API key in settings first',
  'chat.send': 'Send prompt',
  'chat.toastView': 'View in Assistant',
  'chat.toastDismiss': 'Dismiss completion notification',
  'chat.imageTag': '[image: {name}]',
  'chat.progressElements': '{time} · {n} elements',
  'chat.progressRepair': 'fixing semantic errors...',

  // chat results and notices
  'chat.generated': 'BPMN diagram generated',
  'chat.updated': 'BPMN diagram updated',
  'chat.answerReady': 'Answer ready',
  'chat.importedTitle': 'BPMN imported',
  'chat.importedSkippedTitle': 'BPMN imported with skipped items',
  'chat.importedSummary': 'Imported {file}: {elements} elements, {flows} flows.',
  'chat.skippedSummary': 'Skipped {n}: {items}',
  'chat.skippedEntry': 'Skipped: {entry}',
  'chat.manualItemsSkipped':
    'Manual canvas items outside the supported subset stay out of the AI context: {items}',
  'chat.restoredTitle': 'Previous diagram restored',
  'chat.restoredDetail': 'Restored before: {label}',
  'chat.restoreUndoneTitle': 'Restore undone',
  'chat.restoredFrom': 'Restored the diagram from before: {label}',
  'chat.restoredPrevious': 'Restored the previous diagram.',
  'chat.reapplied': 'Re-applied the diagram from before the restore.',
  'chat.imageDiscarded': 'Image discarded. The diagram was not modified.',
  'chat.structuralDiscarded': 'Structural change discarded. The diagram was not modified.',
  'snapshot.beforeImport': 'Before importing {file}',
  'snapshot.beforeImage': 'Before generating from {file}',

  // chat errors
  'errors.importFailed': 'Import failed: {details}',
  'errors.importFileFailed': 'Failed to import {file}: {message}',
  'errors.importCancelled': 'Import cancelled. Manual canvas edits were kept.',
  'errors.canvasNotReady': 'Canvas is not ready',
  'errors.canvasNotReadyDot': 'Canvas is not ready.',
  'errors.canvasNotReadyReload': 'Canvas is not ready. Reload the page and try again.',
  'errors.noImagesModel':
    'The selected model ({model}) does not accept images. Remove the image or choose another model.',
  'errors.imageRejected':
    '{provider} did not accept the image with this model. Remove the image or choose a model that accepts images.',
  'errors.selectModel': 'Select a model in the dropdown or add one in Settings.',
  'errors.renderFailed': 'Failed to render diagram: {message}',
  'errors.renderFailedGeneric': 'The diagram could not be drawn. Copy the diagnostics for details.',
  'errors.tidyFailed': 'Tidy layout could not lay this diagram out, so your arrangement is unchanged.',
  'errors.manualKept': 'Manual canvas edits were kept. Re-run the prompt to overwrite them.',
  'errors.noPrevious': 'No previous diagram to restore.',
  'errors.restoreFailed': 'Failed to restore previous diagram: {message}',
  'errors.redoFailed': 'Failed to redo: {message}',
  'errors.keyRequired': 'API Key is required. Please configure it in Settings.',
  'errors.idle': 'The provider stopped responding for 60 seconds. Please retry.',
  'errors.maxTime':
    'The request took longer than 5 minutes. Generate the main flow first, then add details in follow-up prompts.',
  'errors.tooLarge':
    'This process is too large to generate in one go. Generate the main flow first, then add details in follow-up prompts.',
  'errors.storageFull':
    'Browser storage is full. The diagram is still open; export it and clear space.',
  'errors.imageType': 'Use a PNG, JPEG or WebP image.',
  'errors.imageSize': 'Image is larger than 20 MB.',
  'errors.imageRead': 'Could not read the image.',
  'errors.keyRejected': '{provider} rejected the API key. Check it in Settings.',
  'errors.insufficientBalance':
    '{provider} reports an insufficient balance. Top up your account, then retry.',
  'errors.rateLimited': '{provider} is limiting requests right now. Wait a minute, then retry.',
  'errors.modelUnavailable': 'The selected model is not available for this key. Choose another model.',
  'errors.providerDown': '{provider} is having problems. Retry in a few minutes.',
  'errors.unreachable': 'Could not reach {provider}. Check your internet connection or the router URL.',

  // confirmation dialogs
  'dialog.discardEdits.title': 'Discard manual canvas edits?',
  'dialog.discardEdits.importBody':
    'Importing {file} will replace the current diagram and any manual edits.',
  'dialog.discardEdits.importDetail':
    'The file itself is not modified. This only replaces the canvas and stored graph.',
  'dialog.discardEdits.importConfirm': 'Discard and import',
  'dialog.image.title': 'Replace the current diagram with the image?',
  'dialog.image.body':
    'The diagram generated from the image replaces the current diagram and any manual edits.',
  'dialog.image.detail': 'A snapshot is saved first, so you can restore the previous diagram.',
  'dialog.image.confirm': 'Replace diagram',
  'dialog.structural.title': 'Apply structural change?',
  'dialog.structural.body':
    'This change adds, removes or reconnects diagram elements ({summary}).',
  'dialog.structural.confirm': 'Apply change',
  'dialog.preserve.title': 'Preserve manual positions?',
  'dialog.preserve.body':
    'The canvas contains manual edits. Rebuilding will keep manual element positions but may replace other manual changes.',
  'dialog.preserve.detail':
    'Positions of existing elements are kept. Manually added elements or property edits may be replaced.',
  'dialog.preserve.confirm': 'Apply and preserve positions',
  'dialog.discard.body':
    'The canvas contains edits that were not produced by the assistant. Rebuilding from the AI response will replace them.',
  'dialog.discard.detail': 'Manual edits cannot be recovered after this point.',
  'dialog.discard.confirm': 'Discard and apply',
  'dialog.keepManual': 'Keep manual edits',
  'dialog.restore.title': 'Restore previous diagram?',
  'dialog.restore.body':
    'This replaces the current diagram with the version before the last applied edit.',
  'dialog.restore.previousEdit': 'Previous edit: {label}',
  'dialog.restore.previousSnapshot': 'Previous diagram snapshot',
  'dialog.restore.saved': 'Saved: {date}',
  'dialog.restore.replaced': 'The current diagram will be replaced.',
  'dialog.restore.confirm': 'Restore diagram',

  // change summaries
  'ops.added': '{n} elements added',
  'ops.removed': '{n} elements removed',
  'ops.updated': '{n} elements updated',
  'ops.flowChanges': '{n} flow changes',
  'ops.metadataOnly': 'metadata-only change',
  'ops.element': 'element',
  'ops.connection': 'connection from {from} to {to}',
  'ops.connectionBare': 'connection',
  'ops.addedPool': 'Added pool "{name}"',
  'ops.removedPool': 'Removed pool "{name}"',
  'ops.addedLane': 'Added lane "{name}"',
  'ops.renamedLane': 'Renamed lane "{from}" to "{to}"',
  'ops.removedLane': 'Removed lane "{name}"',
  'ops.processKind': 'Changed process kind to {kind}',
  'ops.addedItem': 'Added {what}',
  'ops.removedItem': 'Removed {what}',
  'ops.updatedItem': 'Updated {what}',
  'ops.more': '+{n} more changes',

  // plain words for element kinds
  'kind.start': 'start',
  'kind.end': 'end',
  'kind.event': 'event',
  'kind.step': 'step',
  'kind.decision': 'decision',
  'kind.subprocess': 'sub-process',
  'kind.note': 'note',
  'kind.data': 'data',
  'kind.group': 'group',
  'kind.element': 'element',

  // semantic checks, shown at display time (the model keeps the English text)
  'semantic.scopePool': 'Pool {name}',
  'semantic.scopeProcess': 'The diagram',
  'semantic.noStart': '{scope} has no start event',
  'semantic.multipleStart': '{scope} has {n} start events',
  'semantic.noEnd': '{scope} has no end event',
  'semantic.timerNoDetail': '{id} timer has no duration/date/cycle',
  'semantic.conditionalNoCondition': '{id} conditional event has no condition',
  'semantic.boundaryNoTrigger': '{id} boundary event has no trigger',
  'semantic.degenerateGateway': '{id} gateway has one outgoing flow',
  'semantic.linkCrossPool': 'link {name} pairs events in different pools ({from} -> {to})',
  'semantic.gatewayNoIn': '{id} gateway has no incoming flow',
  'semantic.gatewayNoOut': '{id} gateway has no outgoing flow',
  'semantic.unlabeledBranch': '{id} gateway has {n} outgoing flow(s) without a label',
  'semantic.eventGatewayTarget':
    '{id} event-based gateway leads to {target}; it must lead to a catch event or a receive task',
  'semantic.eventGatewayInstantiate': '{id} event-based gateway starts the process but has an incoming flow',
  'semantic.cancelBoundary': '{id} cancel boundary must be attached to a transaction',
  'semantic.cancelEnd': '{id} cancel end event must be inside a transaction',
  'semantic.refNotAllowed': '{id} cannot point to a message, signal, error or escalation',
  'semantic.refWrongKind': '{id} must point to a {expected}, but its reference is a {found}',
  'semantic.refMissing': '{id} points to a missing {kind}: {ref}',

  // plain-language repair messages
  'friendly.autoFixed': '{message}',
  'friendly.anElement': 'An element',
  'friendly.danglingFlow': 'A connection was removed because one of its ends is missing.',
  'friendly.flowCrossSubprocess': 'A connection was removed because it crossed a sub-process boundary.',
  'friendly.subprocessUnknown': '{subject} was moved out of something that is not a sub-process.',
  'friendly.subprocessCycle': '{subject} was moved out of a sub-process that contained itself.',
  'friendly.boundaryEvent': 'Boundary event {name}',
  'friendly.aBoundaryEvent': 'A boundary event',
  'friendly.boundaryUnknownHost': '{subject} was detached because its host cannot carry one.',
  'friendly.boundaryInSubprocess': '{subject} was moved out of a sub-process it cannot sit in.',
  'friendly.groupMissing': '{subject} refers to a group frame that does not exist.',
  'friendly.lane': 'Lane {name}',
  'friendly.aLane': 'A lane',
  'friendly.laneParentCycle': '{subject} was nested inside itself, so the nesting was removed.',
  'friendly.linkNoName': 'Off-page link {name} has no link name.',
  'friendly.linkUnpaired': 'Off-page link "{name}" has no matching partner.',
  'friendly.refInvalid':
    '{subject} pointed to a message, signal, error or escalation that does not fit it, so the link was removed.',
  'friendly.scriptMisplaced': '{subject} is not a script task, so its script was removed.',
  'friendly.interruptingMisplaced':
    '{subject} is not the start of an event sub-process, so its "non-interrupting" setting was removed.',
  'friendly.interruptingForced':
    '{subject} always interrupts (error and compensation starts cannot be non-interrupting), so the setting was removed.',
  'friendly.gatewayFlagMisplaced':
    '{subject} is not an event-based gateway, so its "starts the process" and type settings were removed.',
  'friendly.gatewayParallelNeedsInstantiate':
    '{subject} waits for all events, which only works when it starts the process, so the type was reset.',

  // pool repairs shown after a generate or import
  'friendly.messageDemoted':
    'A message between two parties became a plain arrow because the model did not say which pool each lane belongs to. Ask for the pools again if you need message flows.',
  'friendly.poolEmptied':
    'Pool "{name}" is empty because the model did not say which pool its lanes belong to. Ask again with the lanes placed in their pools.',

  // feedback and small screens
  'feedback.open': 'Send feedback',
  'feedback.title': 'Send feedback',
  'feedback.body': 'Tell us what happened or what was confusing. The text below is copied, then the feedback form opens in a new tab: paste it there.',
  'feedback.messageLabel': 'What happened?',
  'feedback.messagePlaceholder': 'For example: I asked for an approval step and nothing changed.',
  'feedback.includeDiagram': 'Include my diagram (its names and steps)',
  'feedback.previewLabel': 'What will be sent (your API key is never included)',
  'feedback.submit': 'Copy and open form',
  'feedback.copied': 'Copied. Paste it into the form that just opened.',
  'feedback.copyFailed': 'Copying failed. Select the text above, copy it, then paste it into the form.',
  'smallScreen.title': 'Best on a laptop or desktop',
  'smallScreen.body': 'Diagrams need room. On a phone the canvas and the chat overlap and are hard to edit.',
  'smallScreen.continue': 'Continue anyway',

  // tester polish: lock canvas buttons while the assistant works
  'canvas.lockedWhileBusy': 'Wait for the assistant to finish, or cancel it first',

  // container edits: review summary when only pools, lanes or the process change
  'ops.containersOnly': 'pool or lane changes',

  // D2 templates: start from a ready-made process, no API key needed
  'templates.heading': 'Or start from a template',
  'settings.startFromTemplate': 'Use a template',
  'snapshot.beforeTemplate': 'Before loading the template {title}',
  'dialog.template.title': 'Replace the canvas with a template?',
  'dialog.template.body':
    'The template "{title}" will replace what is on the canvas, including manual edits.',
  'dialog.template.confirm': 'Replace with template',
  'chat.templateTitle': 'Template loaded',
  'chat.templateLoaded':
    'Loaded the template "{title}". Edit it on the canvas, or describe a change in the prompt box.',
  // trust and precision A-state: honest no-change outcome
  'chat.noChange': 'I could not find anything to change for that request. Try naming the step, lane or pool you mean.',
  // Task B: freeze guard note after a full-graph edit
  'chat.frozenNote': 'Kept {count} other item(s) unchanged.',
  // Task D1: clarifying question options
  'chat.clarifyOptions': 'Pick one to continue',
  // Task C1: one-line summary of what the assistant changed
  'chat.changed': 'Changed: {items}',
  'chat.changedMore': 'Changed: {items} (+{n} more)',
  // Final review M3: plainer "Changed:" items
  'ops.renamedPool': 'Renamed pool "{from}" to "{to}"',
  'ops.renamedProcess': 'Renamed process "{from}" to "{to}"',
  'ops.renamedItem': 'Renamed {kind} "{from}" to "{to}"',
  'ops.containersLayout': 'Pool or lane layout',
  'ops.engineChanged': 'Changed the engine settings of {what}',
  'ops.executionReview': 'Review before deploying: the AI set or changed code or an expression on {what}',
  'ops.engineContainers': 'Changed the engine settings of the process, a pool or a lane',
  // engine data that could not be kept (lossy), shown in the canvas banner and before export
  'lossy.summary': 'Some {engine} settings could not be kept: {items}',
  'lossy.engineC7': 'Camunda 7 engine',
  'lossy.engineC8': 'Camunda 8 engine',
  'lossy.engineNone': 'engine',
  'lossy.more': '{items} and {n} more',
  'dialog.exportLossy.title': 'Export with missing settings?',
  'dialog.exportLossy.body':
    'The exported file will not have everything the diagram had, so it may not run the same on the engine. {summary}',
  'dialog.exportLossy.confirm': 'Export anyway',
  // S4: approximate session cost
  'chat.cost': '{cost} this session',
  'chat.costTitle': "Approximate. Your provider's billing page is the real number.",

  // S2: remember key on this browser
  'settings.rememberKey': 'Remember key on this browser',
  'settings.rememberKeyHelp':
    'Using a shared computer? Turn this off, and clear the key when you are done.',
  'errors.imageNotShrunk': 'This image could not be shrunk and is larger than 4 MB. Try a screenshot or a smaller photo.',
  // S1: data safety, backup reminder
  'backup.title': 'Backup recommended',
  'backup.reminder': 'Your diagrams are saved only in this browser. Download a backup.',
  'backup.open': 'Back up now',
  // C2: session cost across models
  'chat.costPartial': '{cost} this session, models without a price not counted',
  // L2: model output that does not fit the diagram format
  'errors.badFormat':
    "The AI's answer did not fit the diagram format. Try asking for one change at a time.",
  'chat.formatError': "Could not use the AI's answer",
  // L1: layout policy and Tidy layout
  'chat.layoutTidied': 'Layout was tidied because the change did not fit the current arrangement.',
  'canvas.tidy': 'Tidy layout',
  'snapshot.beforeTidy': 'Before tidying the layout',
  'chat.tidied': 'Tidied the layout. The process itself is unchanged.',
  'chat.tidiedTitle': 'Layout tidied',
  // L5: review fixes
  'errors.noDiagram': 'The AI did not answer with a diagram. Try again, rephrase the request, or pick another model.',
  'semantic.blackBoxLane': 'pool {pool} is a black box and cannot own lane {lane}',
  'semantic.blackBoxElement': 'element {id} is inside a black box pool',
  // Tidy with unreadable canvas edits
  'dialog.tidyDiscard.body':
    'Your latest canvas edits could not be read, so tidying would lay out the saved diagram without them.',
  'dialog.tidyDiscard.confirm': 'Discard and tidy',
  // B0: unnamed gateway in a warning
  'semantic.unnamed': 'An unnamed',
  // X0.5: storage schema v2
  'storage.newerVersion':
    'This diagram was made by a newer version of the app. It is not shown and stays untouched; open it in the newer version, or start a new diagram.',
  'workspace.backupNewer':
    'This backup was made by a newer version of the app. Update the app, then import it again.',
  // X1: engine (execution target) selector and placeholders
  'target.label': 'Engine',
  'target.none': 'None',
  'target.c7': 'Camunda 7',
  'target.c8': 'Camunda 8',
  'target.help':
    'The engine that will run this diagram. Pick one to get its settings in the properties panel and a diagram it can deploy.',
  'target.hint.none': 'A drawing only: nothing to run, no engine settings.',
  'target.hint.c7': 'Camunda 7, version 7.20 or newer.',
  'target.hint.c8': 'Camunda 8, version 8.6 or newer.',
  'target.blocked.engineToEngine':
    'Camunda 7 and Camunda 8 settings cannot be converted into each other, so the engine cannot be switched. Start a new diagram for the other engine.',
  'target.blocked.hasEngineData':
    'This diagram has {engine} settings (for example an assignee or a task type). Going back to "None" would delete them. Remove them first, or keep the engine.',
  'target.blocked.busy': 'Wait for the assistant to finish before changing the engine.',
  'target.blocked.failed': 'The engine could not be changed. Try again.',
  'target.blocked.title': 'Engine not changed',
  'target.idChanged':
    'The process id is the key the engine deploys this process under. Changing it makes the engine treat this as a new process, not a new version of the old one.',
  'snapshot.beforeTarget': 'Before changing the engine to {engine}',
  'chat.targetChanged': 'Engine set to {engine}.',
  'placeholder.summary':
    '{n} steps use a placeholder so the diagram can be deployed. Replace them before real use.',
  'placeholder.summaryOne':
    '1 step uses a placeholder so the diagram can be deployed. Replace it before real use.',
  'placeholder.chip': '{n} placeholders',
  'placeholder.chipOne': '1 placeholder',
  'placeholder.field': 'placeholder',
  'placeholder.show': 'Show which',
  'placeholder.hide': 'Hide list',
  'placeholder.kind.implementation': 'what it runs',
  'placeholder.kind.script': 'script code',
  'placeholder.kind.timer': 'timer time',
  'placeholder.kind.message': 'message name',
  'placeholder.kind.error': 'error code',
  'placeholder.kind.escalation': 'escalation code',
  'placeholder.kind.signal': 'signal name',
  'placeholder.kind.condition': 'branch condition',
  'placeholder.kind.default': 'default branch',
  'placeholder.kind.loop': 'collection to loop over',
  // fix/ux-settings
  'settings.keyUnverified':
    'The key is saved, but {provider} could not check it right now, so the built-in models are used. Try Test connection later.',
  // fix/ux-import-i18n
  'placeholder.kind.scriptFormat': 'script language',
  'canvas.layoutFallback':
    'The diagram could not be arranged automatically, so a simple layout is shown. Drag shapes into place if needed.',
  'errors.importBlocked':
    '{file} was not imported: {issues}. Fix this in the tool that made the file, then import it again. The diagram on the canvas was not changed.',
  'friendly.repeated': '{text} (×{n})',
  'semantic.linkNoName': '{id} off-page link has no link name',
  'semantic.linkPairing':
    'Off-page link "{name}" needs exactly one throw and one catch event, found {throws} throw and {catches} catch',
  'semantic.eventSubprocessType': '{id} element is not a sub-process, so it cannot be an event sub-process',
  'semantic.eventSubprocessStart': '{id} event sub-process needs exactly one start event, found {n}',
  'semantic.eventSubprocessTrigger':
    '{id} event sub-process needs a trigger on its start event, such as a message or a timer',
  'semantic.eventSubprocessFlow': '{id} event sub-process cannot have sequence flows connected to it',
  'skipped.unsupported': '{kind} {id} is not supported yet and was left out',
  'skipped.noProcess': '{kind} {id} was left out: a diagram with only empty pools has no process to keep it in',
  'skipped.laneSet': 'The lane settings of {id} cannot be kept',
  'skipped.foreign': 'Extra content {tag} inside {id} cannot be kept',
  'skipped.connection': 'Connection {id} was left out because it touches an element that was left out',
  'skipped.multipleEvent':
    'Event {id} has {n} triggers at once (a multiple event), which is not supported, so it was left out',
  'skipped.eventDefinition': 'Event {id} uses the trigger "{name}", which is not supported, so it was left out',
  'skipped.attribute':
    'A setting on the {tag} element was ignored because the file does not declare its "{prefix}" namespace. The element itself was kept',
  'skipped.unknownContent': 'Unknown content {tag} inside an element was ignored',
  'skipped.laneAdded': 'Pool {pool} had no lanes, so one lane was added',
  'skipped.categoryNoGroup': '{subject} refers to a category that has no group frame, so the reference was ignored',
  'skipped.definitions': 'File-level information ({what}) cannot be kept',
  'skipped.defs.imports': 'links to other files',
  'skipped.defs.relationships': 'relationships between diagrams',
  'skipped.defs.extensions': 'extra settings',
  // fix/ux-layout
  'target.blocked.dismiss': 'Dismiss engine message',
} as const;
