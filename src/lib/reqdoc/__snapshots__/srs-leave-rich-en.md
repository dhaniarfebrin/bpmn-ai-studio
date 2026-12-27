# Leave request: software requirements specification

## 1. Document information

- **Title:** Leave request: software requirements specification
- **Version:** 0.1
- **Date:** 2026-11-02
- **Author:** not set
- **Client:** not set
- **Status:** Draft

*[?] marks an item that is to confirm: nobody has decided it yet.*

### Approvals

| Name | Role | Date | Signature |
| --- | --- | --- | --- |
|   |   |   |   |
|   |   |   |   |
|   |   |   |   |

## 2. Introduction

- This document describes the requirements of the process "Leave request".
- An employee files a leave request. The manager approves or rejects it. Leave of more than 5 days also needs HR approval, and then HR deducts the leave balance in the HRIS.
- Goal: Employees ask for leave and get a recorded decision.
- [?] Definitions, acronyms and references are to confirm.

## 3. Overall description

- [?] Product perspective: how this process fits the wider system landscape is to confirm.
- User class: Employee
- User class: Manager
- User class: HR
- [?] Operating environment (hosting, browsers, devices) is to confirm.
- [?] Constraints (policy, regulation, deadlines) are to confirm.
- [?] Assumptions and dependencies are to confirm.

## 4. Process journey

### 1. Need time off

- **Type:** start event
- **Lane:** Employee

- Next: 2. Fill in leave form

### 2. Fill in leave form

- **Type:** user task
- **Lane:** Employee
- **Requirements:** FR-01, UI-01, DATA-01, DATA-02, DATA-03, DATA-04, DATA-05

- **FR-01** The system shall let Employee fill in leave form.
- **UI-01** Screen "Leave request" for the step "Fill in leave form", completed by Employee.
  - About: Tell us when you will be away.

| Field | Type | Required | Validation | Shown when | Notes |
| --- | --- | --- | --- | --- | --- |
| Employee name | Short text | required | at least 2 characters; at most 80 characters |  |  |
| Leave type | Dropdown | required |  |  | options: Annual, Sick |
| Start date | Date | required | not before tomorrow |  |  |
| Days | Number | required | at least 1; at most 30 |  |  |
| Reason | Paragraph | optional |  | shown only when "Leave type" is "Annual" |  |

- Next: 3. Check leave entitlement

### 3. Check leave entitlement

- **Type:** business rule task
- **Lane:** HR
- **Requirements:** FR-02

- **FR-02** The system shall evaluate the decision of the step "Check leave entitlement" automatically.
- Decision table "Leave approval": exactly one rule can match. Inputs: Leave type, Days. Outputs: Route. It also needs: Days. Used by: Check leave entitlement.

| Rule | Leave type | Days | Route | Note |
| --- | --- | --- | --- | --- |
| BR-04 | "annual" | \<= 5 | "manager" |  |
| BR-05 | "annual" | \> 5 | "hr" |  |
| BR-06 | "sick" |  | "manager" | Sick leave needs no HR step. |

- Step "Check leave entitlement" evaluates decision "Leave approval".

- Next: 4. Review request

### 4. Review request

- **Type:** user task
- **Lane:** Manager
- **Requirements:** FR-03, UI-02, EXC-01, DATA-01, DATA-04, DATA-06, DATA-07

- **FR-03** The system shall let Manager review request.
- **UI-02** Screen "Review leave request" for the step "Review request", completed by Manager.

| Field | Type | Required | Validation | Shown when | Notes |
| --- | --- | --- | --- | --- | --- |
| Employee name | Shown from an earlier step |  |  |  | from the step "Fill in leave form" |
| Days | Shown from an earlier step |  |  |  | from the step "Fill in leave form" |
| Decision | Single choice | required |  |  | options: Approve, Reject |
| Comment | Paragraph | optional | at most 500 characters |  |  |

- **EXC-01** The timer event "Manager silent for 2 days" on the step "Review request" does not interrupt the step. Time: P2D. Next step: "Remind manager".

- Next: 5. Approved by manager?
- On "Manager silent for 2 days": 17. Remind manager

- **Acceptance criteria:** AC-01, AC-02, AC-03, AC-04

### 5. Approved by manager?

- **Type:** exclusive gateway
- **Lane:** Manager
- **Requirements:** FR-04, BR-01

- **FR-04** The system shall route the request by "Approved by manager?".
- **BR-01** Decision "Approved by manager?": exactly one of these paths is taken. Yes (managerDecision = approved) leads to "More than 5 days?"; No (default) leads to "Notify employee: rejected".

- If "Yes": 6. More than 5 days?
- If "No": 16. Notify employee: rejected

### 6. More than 5 days?

- **Type:** exclusive gateway
- **Lane:** Manager
- **Reached by:** From 5. Approved by manager?, answer "Yes"
- **Requirements:** FR-05, BR-02

- **FR-05** The system shall route the request by "More than 5 days?".
- **BR-02** Decision "More than 5 days?": exactly one of these paths is taken. Yes (days \> 5) leads to "Approve long leave"; No (default) leads to "Deduct leave balance in HRIS".

- If "Yes": 7. Approve long leave
- If "No": 9. Deduct leave balance in HRIS

### 7. Approve long leave

- **Type:** user task
- **Lane:** HR
- **Reached by:** From 6. More than 5 days?, answer "Yes"
- **Requirements:** FR-08, UI-03, DATA-04, DATA-08, DATA-09

- **FR-08** The system shall let HR approve long leave.
- **UI-03** Screen "Approve long leave" for the step "Approve long leave", completed by HR.

| Field | Type | Required | Validation | Shown when | Notes |
| --- | --- | --- | --- | --- | --- |
| Days | Shown from an earlier step |  |  |  | from the step "Fill in leave form" |
| HR decision | Dropdown | required |  |  | options: Approve, Reject |
| Remarks | Paragraph | optional |  |  |  |

- Next: 8. Approved by HR?

### 8. Approved by HR?

- **Type:** exclusive gateway
- **Lane:** HR
- **Requirements:** FR-10, BR-03

- **FR-10** The system shall route the request by "Approved by HR?".
- **BR-03** [?] Decision "Approved by HR?": exactly one of these paths is taken. Yes leads to "Deduct leave balance in HRIS"; No (default) leads to "Notify employee: rejected by HR". The condition is not defined for: Yes.

- If "Yes": 9. Deduct leave balance in HRIS
- If "No": 14. Notify employee: rejected by HR

### 9. Deduct leave balance in HRIS

- **Type:** service task
- **Lane:** HR
- **Reached by:** From 8. Approved by HR?, answer "Yes"
- **Requirements:** FR-09, INT-03, EXC-02

- **FR-09** The system shall automatically deduct leave balance in HRIS.
- **INT-03** The automatic step "Deduct leave balance in HRIS" uses the system HRIS.
- **EXC-02** The error event "HRIS update failed" on the step "Deduct leave balance in HRIS" interrupts the step. Code: HRIS\_UPDATE. Next step: "Alert HR: balance not updated".

- Next: 10. Confirm leave to employee
- On "HRIS update failed": 12. Alert HR: balance not updated

### 10. Confirm leave to employee

- **Type:** send task
- **Lane:** HR
- **Requirements:** FR-11, INT-04

- **FR-11** The system shall send a message in the step "Confirm leave to employee".
- **INT-04** [?] The step "Confirm leave to employee" sends a message: the channel is to confirm.

- Next: 11. Leave approved

- **Open questions:** Q-03

### 11. Leave approved

- **Type:** end event
- **Lane:** Employee

### 12. Alert HR: balance not updated

- **Type:** send task
- **Lane:** HR
- **Reached by:** Exception "HRIS update failed" of 9. Deduct leave balance in HRIS
- **Requirements:** FR-13, INT-06

- **FR-13** The system shall send a message in the step "Alert HR: balance not updated".
- **INT-06** [?] The step "Alert HR: balance not updated" sends a message: the channel is to confirm.

- Next: 13. Balance not updated

- **Open questions:** Q-02

### 13. Balance not updated

- **Type:** end event
- **Lane:** HR

### 14. Notify employee: rejected by HR

- **Type:** send task
- **Lane:** HR
- **Reached by:** From 8. Approved by HR?, answer "No"
- **Requirements:** FR-12, INT-05

- **FR-12** The system shall send a message in the step "Notify employee: rejected by HR".
- **INT-05** [?] The step "Notify employee: rejected by HR" sends a message: the channel is to confirm.

- Next: 15. Leave rejected

- **Open questions:** Q-01

### 15. Leave rejected

- **Type:** end event
- **Lane:** Employee

### 16. Notify employee: rejected

- **Type:** send task
- **Lane:** Manager
- **Reached by:** From 5. Approved by manager?, answer "No"
- **Requirements:** FR-06, INT-01

- **FR-06** The system shall send a message in the step "Notify employee: rejected".
- **INT-01** The step "Notify employee: rejected" sends a message through Email.

- Next: joins 15. Leave rejected

### 17. Remind manager

- **Type:** send task
- **Lane:** Manager
- **Reached by:** Exception "Manager silent for 2 days" of 4. Review request
- **Requirements:** FR-07, INT-02

- **FR-07** The system shall send a message in the step "Remind manager".
- **INT-02** The step "Remind manager" sends a message through Email.

- Next: 18. Reminder sent

### 18. Reminder sent

- **Type:** end event
- **Lane:** Manager

## 5. Data requirements

- **DATA-01** Employee name (employeeName): Text, required. Collected in: Fill in leave form. Validation: at least 2 characters; at most 80 characters. Shown in: Review request (value from Fill in leave form).
- **DATA-02** Leave type (leaveType): One choice from a list, required. Collected in: Fill in leave form. Options: Annual, Sick.
- **DATA-03** Start date (startDate): Date, required. Collected in: Fill in leave form. Validation: not before tomorrow.
- **DATA-04** Days (days): Number, required. Collected in: Fill in leave form. Validation: at least 1; at most 30. Shown in: Review request (value from Fill in leave form), Approve long leave (value from Fill in leave form).
- **DATA-05** Reason (reason): Text, optional. Collected in: Fill in leave form.
- **DATA-06** Decision (managerDecision): One choice from a list, required. Collected in: Review request. Options: Approve, Reject.
- **DATA-07** Comment (managerComment): Text, optional. Collected in: Review request. Validation: at most 500 characters.
- **DATA-08** HR decision (hrDecision): One choice from a list, required. Collected in: Approve long leave. Options: Approve, Reject.
- **DATA-09** Remarks (hrRemarks): Text, optional. Collected in: Approve long leave.

## 6. Business rules

- The business rules of each step are in its card in the process journey.

## 7. Non-functional requirements

- **NFR-01** [?] Functional suitability: to confirm. Which cases must the process cover completely and correctly?
- **NFR-02** [?] Performance efficiency: to confirm. How fast must a step respond, and how many requests are expected in a period?
- **NFR-03** [?] Compatibility: to confirm. Which other systems must the process work with or exchange data with?
- **NFR-04** [?] Usability: to confirm. Who uses the screens, on which devices and in which languages? Which accessibility needs apply?
- **NFR-05** [?] Reliability and availability: to confirm. When must the process be available, and what may be lost if it stops?
- **NFR-06** [?] Security and access: to confirm. Who may do which step, and which data must be protected or recorded in an audit trail?
- **NFR-07** [?] Maintainability: to confirm. Who changes the process later, and how often do its rules change?
- **NFR-08** [?] Flexibility and portability: to confirm. In which environments must the process run, and how easily must it adapt?
- **NFR-09** [?] Safety: to confirm. Can a wrong or late outcome harm people or property? Which limits apply?

## 8. Acceptance criteria

- **AC-01** Given the process starts at "Need time off"  
  When the answer to "Approved by manager?" is "Yes"  
  And the answer to "More than 5 days?" is "Yes"  
  And the answer to "Approved by HR?" is "Yes"  
  Then these steps are done in this order: "Fill in leave form" → "Check leave entitlement" → "Review request" → "Approve long leave" → "Deduct leave balance in HRIS" → "Confirm leave to employee"  
  And the process ends at "Leave approved"
- **AC-02** Given the process starts at "Need time off"  
  When the answer to "Approved by manager?" is "Yes"  
  And the answer to "More than 5 days?" is "Yes"  
  And the answer to "Approved by HR?" is "No"  
  Then these steps are done in this order: "Fill in leave form" → "Check leave entitlement" → "Review request" → "Approve long leave" → "Notify employee: rejected by HR"  
  And the process ends at "Leave rejected"
- **AC-03** Given the process starts at "Need time off"  
  When the answer to "Approved by manager?" is "Yes"  
  And the answer to "More than 5 days?" is "No"  
  Then these steps are done in this order: "Fill in leave form" → "Check leave entitlement" → "Review request" → "Deduct leave balance in HRIS" → "Confirm leave to employee"  
  And the process ends at "Leave approved"
- **AC-04** Given the process starts at "Need time off"  
  When the answer to "Approved by manager?" is "No"  
  Then these steps are done in this order: "Fill in leave form" → "Check leave entitlement" → "Review request" → "Notify employee: rejected"  
  And the process ends at "Leave rejected"

## 9. Traceability matrix

| Requirement | Element | Type | Lane | Element id |
| --- | --- | --- | --- | --- |
| FR-01 | Fill in leave form | user task | Employee | `t_form` |
| FR-02 | Check leave entitlement | business rule task | HR | `t_rules` |
| FR-03 | Review request | user task | Manager | `t_review` |
| FR-04 | Approved by manager? | exclusive gateway | Manager | `g_ok` |
| FR-05 | More than 5 days? | exclusive gateway | Manager | `g_long` |
| FR-06 | Notify employee: rejected | send task | Manager | `t_reject_mgr` |
| FR-07 | Remind manager | send task | Manager | `t_remind` |
| FR-08 | Approve long leave | user task | HR | `t_hr` |
| FR-09 | Deduct leave balance in HRIS | service task | HR | `t_deduct` |
| FR-10 | Approved by HR? | exclusive gateway | HR | `g_hr` |
| FR-11 | Confirm leave to employee | send task | HR | `t_confirm` |
| FR-12 | Notify employee: rejected by HR | send task | HR | `t_reject_hr` |
| FR-13 | Alert HR: balance not updated | send task | HR | `t_alert` |
| BR-01 | Approved by manager? | exclusive gateway | Manager | `g_ok` |
| BR-02 | More than 5 days? | exclusive gateway | Manager | `g_long` |
| BR-03 | Approved by HR? | exclusive gateway | HR | `g_hr` |
| UI-01 | Fill in leave form | user task | Employee | `t_form` |
| UI-02 | Review request | user task | Manager | `t_review` |
| UI-03 | Approve long leave | user task | HR | `t_hr` |
| INT-01 | Notify employee: rejected | send task | Manager | `t_reject_mgr` |
| INT-02 | Remind manager | send task | Manager | `t_remind` |
| INT-03 | Deduct leave balance in HRIS | service task | HR | `t_deduct` |
| INT-04 | Confirm leave to employee | send task | HR | `t_confirm` |
| INT-05 | Notify employee: rejected by HR | send task | HR | `t_reject_hr` |
| INT-06 | Alert HR: balance not updated | send task | HR | `t_alert` |
| EXC-01 | Manager silent for 2 days | boundary event | Manager | `b_wait` |
| EXC-02 | HRIS update failed | boundary event | HR | `b_fail` |

## 10. Engine notes

- No execution engine is chosen: the diagram is plain BPMN, so no implementation details are recorded.

## 11. Open questions

- **Q-01** [?] Through which channel does "Notify employee: rejected by HR" send its message, and to whom?
- **Q-02** [?] Through which channel does "Alert HR: balance not updated" send its message, and to whom?
- **Q-03** [?] Through which channel does "Confirm leave to employee" send its message, and to whom?

## 12. Diagram

- The diagram of "Leave request" is included as a picture in the Word and PDF export.

## 13. Responsibility matrix (RACI)

| ID | Task | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Fill in leave form | Employee |  |  |  |
| `RACI-02` [?] | Check leave entitlement | HR |  |  |  |
| `RACI-03` [?] | Review request | Manager |  |  |  |
| `RACI-04` [?] | Notify employee: rejected | Manager |  |  |  |
| `RACI-05` [?] | Remind manager | Manager |  |  |  |
| `RACI-06` [?] | Approve long leave | HR |  |  |  |
| `RACI-07` [?] | Deduct leave balance in HRIS | HR |  |  |  |
| `RACI-08` [?] | Confirm leave to employee | HR |  |  |  |
| `RACI-09` [?] | Notify employee: rejected by HR | HR |  |  |  |
| `RACI-10` [?] | Alert HR: balance not updated | HR |  |  |  |

- [?] "Fill in leave form" has no Accountable person or role.
- [?] "Check leave entitlement" has no Accountable person or role.
- [?] "Review request" has no Accountable person or role.
- [?] "Notify employee: rejected" has no Accountable person or role.
- [?] "Remind manager" has no Accountable person or role.
- [?] "Approve long leave" has no Accountable person or role.
- [?] "Deduct leave balance in HRIS" has no Accountable person or role.
- [?] "Confirm leave to employee" has no Accountable person or role.
- [?] "Notify employee: rejected by HR" has no Accountable person or role.
- [?] "Alert HR: balance not updated" has no Accountable person or role.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
