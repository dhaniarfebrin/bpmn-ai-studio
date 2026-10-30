# Camunda fixtures

Real-world BPMN/DMN for Camunda 7 (`camunda:` namespace) and Camunda 8 (`zeebe:` namespace). Used to test that engine-specific extension data survives a round trip. Upstream files are verbatim copies (no edits). Each one parses with `bpmn-moddle` plus the matching engine package without warnings (`src/lib/camundaFixtures.test.ts`).

Layout:

- `c7/`: Camunda 7 BPMN, parsed with `camunda-bpmn-moddle`.
- `c8/`: Camunda 8 BPMN, parsed with `zeebe-bpmn-moddle`.
- `dmn/`: DMN referenced by the C7 fixtures (for the later DMN phase).

## Sources and licenses

Raw files were fetched from the pinned commits below.

| Short name | Repository | Commit | License |
| --- | --- | --- | --- |
| camunda-bpm-examples | https://github.com/camunda/camunda-bpm-examples | `6c7f4c4adb4beb9a2f5d4c5e49fc1ddfc6dab3fc` | Apache-2.0 |
| get-started | https://github.com/camunda/camunda-platform-get-started | `2299c3a758da9b580107777aef3265c477474040` | Apache-2.0 |
| zeebe-bpmn-moddle | https://github.com/camunda/zeebe-bpmn-moddle | `a9e2868e865c400e53cedc69da915a8759e74dc7` | MIT, Copyright (c) 2020-present Camunda Services GmbH |
| properties-panel | https://github.com/bpmn-io/bpmn-js-properties-panel | `38f35d0bc50a79d0357f21c1646f918b3e076f17` | MIT, Copyright (c) 2015 camunda Services GmbH |

Both licenses permit redistribution with the license notice kept; see each repository's `LICENSE` file.

Files marked "handwritten" were written for this repo (attributes checked against `camunda-bpmn-moddle/resources/camunda.json` and `zeebe-bpmn-moddle/resources/zeebe.json`) because no official example covered those features. They are not Camunda-authored.

Paths below are relative to the repository root at the pinned commit. `zeebe-bpmn-moddle` and `properties-panel` files are those projects' own test fixtures, so they are small and feature-focused rather than complete processes.

## c7/

| File | Source | Features |
| --- | --- | --- |
| `order-handling.bpmn` | camunda-bpm-examples `clients/java/order-handling/order-handling.bpmn` | external task (`camunda:type`, `camunda:topic`), subprocess, timer boundary and timer start (cycle) |
| `loan-granting.bpmn` | camunda-bpm-examples `spring-boot-starter/external-task-client/loan-granting-spring-boot-webapp/src/main/resources/bpmn/loan-granting.bpmn` | external task, `camunda:inputOutput` with `camunda:script`, multi-instance subprocess (`camunda:collection`, `camunda:elementVariable`), timer |
| `parse-bpmn-process.bpmn` | camunda-bpm-examples `bpmn-model-api/parse-bpmn/src/test/resources/process.bpmn` | `camunda:formData` / `camunda:formField` on start event, service task with `camunda:expression` and `asyncBefore`, user task `assignee` and `candidateGroups`, script task (`scriptFormat`), `camunda:executionListener`, `camunda:historyTimeToLive` |
| `invoice-payment-events.bpmn` | camunda-bpm-examples `usertask/task-form-embedded-bpmn-events/src/main/resources/invoicePayment.bpmn` | `camunda:formKey` on start event and user task, error and escalation boundary events, `bpmn:error` and `bpmn:escalation` root elements |
| `invoice-approval-forms.bpmn` | camunda-bpm-examples `usertask/task-camunda-forms/src/main/resources/invoiceApproval.bpmn` | `camunda:formKey` (`camunda-forms:`), user task `assignee` |
| `loan-approval-delegate.bpmn` | camunda-bpm-examples `deployment/embedded-spring-rest/src/main/resources/loanApproval.bpmn` | service task `camunda:delegateExpression` |
| `instantiating-process.bpmn` | camunda-bpm-examples `startevent/message-start/src/main/resources/instantiating_process.bpmn` | service task `camunda:class` |
| `message-start-process.bpmn` | camunda-bpm-examples `startevent/message-start/src/main/resources/message_start_process.bpmn` | message start event, `bpmn:message` root element |
| `job-announcement.bpmn` | camunda-bpm-examples `testing/assert/job-announcement-publication-process/src/test/resources/camunda-testing-job-announcement.bpmn` | `modeler:executionPlatform` (Camunda Platform 7.15.0), lanes, call activity with `camunda:in`, user tasks with expression `assignee` and `candidateGroups`, service task `camunda:expression` |
| `order-item-process.bpmn` | camunda-bpm-examples `quarkus-extension/spin-plugin-example/src/main/resources/process.bpmn` | `modeler:executionPlatform` (Camunda Platform 7.14.0), sequential multi-instance subprocess, `camunda:delegateExpression` |
| `handwritten-business-rule-call-activity.bpmn` | handwritten | `modeler:executionPlatform` 7.20.0, business rule task (`camunda:decisionRef`, `decisionRefBinding`, `mapDecisionResult`, `resultVariable`; decision `dish` is in `dmn/dinner-decisions.dmn`), call activity (`calledElementBinding`, `camunda:in` by source / sourceExpression / businessKey, `camunda:out` by source and `variables="all"`) |
| `handwritten-events-listeners-data.bpmn` | handwritten | `modeler:executionPlatform` 7.20.0, user task with `assignee`, `candidateUsers`, `candidateGroups`, `dueDate`, `priority`, `formKey`, `camunda:taskListener` (expression, class), `camunda:executionListener` (delegateExpression), signal throw (`camunda:async`) and catch with `bpmn:signal` root elements, non-interrupting timer boundary, event subprocess with non-interrupting timer start, data object, data object reference, data input and output associations |

## c8/

All carry `modeler:executionPlatform="Camunda Cloud"` except `multi-instance.bpmn`, `simple.bpmn` and `user-task-form-definition.bpmn`.

| File | Source | Features |
| --- | --- | --- |
| `send-email.bpmn` | get-started `process/send-email.bpmn` | `zeebe:taskDefinition`, user task with `zeebe:formDefinition` (`camunda-forms:bpmn:`) and embedded `zeebe:userTaskForm` |
| `simple.bpmn` | zeebe-bpmn-moddle `test/fixtures/xml/simple.bpmn` | `zeebe:taskDefinition`, `zeebe:ioMapping`, `zeebe:taskHeaders`, `zeebe:loopCharacteristics` |
| `execution-listeners.bpmn` | zeebe-bpmn-moddle `test/fixtures/xml/zeebe-execution-listeners.bpmn` | `zeebe:executionListeners` on process, subprocess, task, events and gateway |
| `extension-properties.bpmn` | zeebe-bpmn-moddle `test/fixtures/xml/zeebe-properties.bpmn` | `zeebe:properties` (`zeebe:property`), timer, `zeebe:taskDefinition` |
| `binding-type.bpmn` | zeebe-bpmn-moddle `test/fixtures/xml/zeebe-bindingType.bpmn` | call activity `zeebe:calledElement`, business rule task `zeebe:calledDecision`, `zeebe:formDefinition`, binding types |
| `user-task-form-definition.bpmn` | zeebe-bpmn-moddle `test/fixtures/xml/userTask-zeebe-formDefinition.bpmn` | `zeebe:userTask`, `zeebe:formDefinition` (`formId`, `externalReference`) |
| `properties-provider.bpmn` | properties-panel `test/spec/provider/zeebe/ZeebePropertiesProvider.bpmn` | script task (`zeebe:script`), call activity, `zeebe:ioMapping`, timer, error, escalation and message events, non-interrupting boundary event |
| `message-subscription.bpmn` | properties-panel `test/spec/provider/zeebe/MessageProps.bpmn` | message catch / start events with `zeebe:subscription` (`correlationKey`), `bpmn:message` root element, event subprocess (`triggeredByEvent`) |
| `assignment-definition.bpmn` | properties-panel `test/spec/provider/zeebe/AssignmentDefinitionProps.bpmn` | `zeebe:assignmentDefinition` (assignee, candidate groups and users), `zeebe:taskHeaders` |
| `script-task.bpmn` | properties-panel `test/spec/provider/zeebe/ScriptImplementationProps.bpmn` | script task with `zeebe:script` and with `zeebe:taskDefinition` plus `zeebe:taskHeaders` |
| `business-rule-called-decision.bpmn` | properties-panel `test/spec/provider/zeebe/BusinessRuleImplementationProps.bpmn` | business rule task with `zeebe:calledDecision` (`decisionId`, `resultVariable`) and with `zeebe:taskDefinition` |
| `multi-instance.bpmn` | properties-panel `test/spec/provider/zeebe/MultiInstanceProps.bpmn` | `bpmn:multiInstanceLoopCharacteristics` with `zeebe:loopCharacteristics` |
| `error-root-element.bpmn` | properties-panel `test/spec/provider/zeebe/ErrorProps.bpmn` | error events, `bpmn:error` root element |
| `escalation-root-element.bpmn` | properties-panel `test/spec/provider/zeebe/EscalationProps.bpmn` | escalation events, `bpmn:escalation` root element |
| `signal-root-element.bpmn` | properties-panel `test/spec/provider/zeebe/SignalProps.bpmn` | signal events, `bpmn:signal` root element |
| `handwritten-user-task-listeners-data.bpmn` | handwritten | `modeler:executionPlatform` 8.8.0, `zeebe:userTask`, `zeebe:assignmentDefinition`, `zeebe:priorityDefinition`, `zeebe:taskSchedule`, `zeebe:formDefinition` (`formId`), `zeebe:taskListeners`, `zeebe:ioMapping`, call activity with `zeebe:calledElement`, non-interrupting timer boundary, service task with `zeebe:taskDefinition` and `zeebe:taskHeaders`, data object, data object reference, data input and output associations |

## dmn/

| File | Source | Notes |
| --- | --- | --- |
| `dinner-decisions.dmn` | camunda-bpm-examples `dmn-engine/dmn-engine-drg/src/main/resources/org/camunda/bpm/example/drg/dinnerDecisions.dmn` | DMN 1.1 decision requirements graph (`beverages`, `dish`) with `camunda:historyTimeToLive`. Referenced by `c7/handwritten-business-rule-call-activity.bpmn`. |

## Not covered by an official example

Handwritten fixtures fill these gaps: C7 `camunda:decisionRef` and `camunda:out`, C7 `camunda:taskListener`, C7 signal events and event subprocess, C7 non-interrupting boundary, data objects and data associations (both engines), C8 `zeebe:taskListeners`, `zeebe:priorityDefinition`, `zeebe:taskSchedule`.

Upstream files skipped because they do not parse cleanly with the engine packages in `node_modules` (unresolved references or attributes unknown to the pinned descriptors), for example `zeebe-businessId.bpmn` and the `ExecutionListenerProps.bpmn` / `TaskListenerProps.bpmn` fixtures from properties-panel.
