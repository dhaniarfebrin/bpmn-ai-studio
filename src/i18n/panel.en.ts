// Help text under the key fields of the Properties panel. The key is `panel.help.<entry id>`, where the
// entry id is the panel's own (see src/features/bpmn/panelConfig.ts). Kept apart from en.ts so the panel
// copy can change without touching the shared dictionary; src/i18n/index.ts merges both.
export const panelEn = {
  'panel.help.documentation': 'Shown as the purpose of this step in the requirements document.',
  'panel.help.taskDefinitionType': 'Names the job worker that runs this step. Use the same text as the worker\'s job type.',
  'panel.help.assignmentDefinitionAssignee': 'Who gets the task: a user name, or a FEEL expression such as =manager.',
  'panel.help.assignmentDefinitionCandidateGroups': 'Groups that may claim the task: a comma-separated list, or a FEEL expression.',
  'panel.help.messageSubscriptionCorrelationKey': 'A FEEL expression that links an incoming message to this process instance, such as =orderId.',
  'panel.help.targetProcessId': 'Process id of the process to call, such as shipping-process. It must match the id of the called process.',
  'panel.help.decisionId': 'Id of the decision to run, as written in the DMN file.',
  'panel.help.conditionExpression.c8': 'A FEEL expression that returns true or false, such as =amount > 1000. The flow is taken when it returns true.',
  'panel.help.multiInstance-inputCollection': 'A FEEL expression that returns the list to loop over. One instance runs for each item.',
  'panel.help.formId': 'Id of the form to show for this task. It must match the id of a deployed form.',
  'panel.help.externalTopic': 'The topic an external worker polls for. Use the same text in the worker.',
  'panel.help.assignee': 'User id who gets the task. It can be an expression such as ${initiator}.',
  'panel.help.candidateGroups': 'Groups that may claim the task: a comma-separated list, or an expression.',
  'panel.help.candidateUsers': 'Users that may claim the task: a comma-separated list, or an expression.',
  'panel.help.formKey': 'The form shown for this task, such as embedded:app:forms/review.html.',
  'panel.help.asynchronousContinuationBefore': 'Runs this step as its own job. The work before it is saved first, so a failure here does not undo it.',
  'panel.help.historyTimeToLive': 'Days to keep the history of finished instances. Leave empty to use the engine default.',
  'panel.help.calledElement': 'Process definition key of the process to call. It must match the id of the called process.',
  'panel.help.conditionExpression.c7': 'An expression that returns true or false, such as ${amount > 1000}. The flow is taken when it returns true.',
} as const;
