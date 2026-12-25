# Employee health-benefit claim: software requirements specification

## 1. Document information

- **Title:** Employee health-benefit claim: software requirements specification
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

- This document describes the requirements of the process "Employee health-benefit claim".
- An employee submits a health claim with proof. HR checks the documents and sends the claim to the health insurer, then records the result and pays any remaining amount. Example only, not a legal requirement.
- [?] Definitions, acronyms and references are to confirm.

## 3. Overall description

- [?] Product perspective: how this process fits the wider system landscape is to confirm.
- User class: Employee (in Company)
- User class: HR (in Company)
- User class: Health insurer (in Health insurer)
- [?] Operating environment (hosting, browsers, devices) is to confirm.
- [?] Constraints (policy, regulation, deadlines) are to confirm.
- [?] Assumptions and dependencies are to confirm.

## 4. Process journey

### 1. Medical cost to claim

- **Type:** start event
- **Lane:** Employee

- Next: 2. Submit the claim with proof

### 2. Submit the claim with proof

- **Type:** user task
- **Lane:** Employee
- **Requirements:** FR-01

- **FR-01** The system shall let Employee submit the claim with proof.

- Next: 3. Check the claim documents

- **Open questions:** Q-01

### 3. Check the claim documents

- **Type:** user task
- **Lane:** HR
- **Requirements:** FR-03

- **FR-03** The system shall let HR check the claim documents.

- Next: 4. Documents complete?

- **Acceptance criteria:** AC-01, AC-02, AC-03

### 4. Documents complete?

- **Type:** exclusive gateway
- **Lane:** HR
- **Requirements:** FR-04, BR-01

- **FR-04** The system shall route the request by "Documents complete?".
- **BR-01** [?] Decision "Documents complete?": exactly one of these paths is taken. Yes leads to "Send the claim to the health insurer"; No (default) leads to "Ask the employee to complete the claim". The condition is not defined for: Yes.

- If "Yes": 5. Send the claim to the health insurer
- If "No": 12. Ask the employee to complete the claim

### 5. Send the claim to the health insurer

- **Type:** send task
- **Lane:** HR
- **Reached by:** From 4. Documents complete?, answer "Yes"
- **Requirements:** FR-05, INT-03, INT-07

- **FR-05** The system shall send a message in the step "Send the claim to the health insurer".
- **INT-03** [?] The step "Send the claim to the health insurer" sends a message: the channel is to confirm.
- **INT-07** "Send the claim to the health insurer" (Company) sends the message "Claim" to "Claim received" (Health insurer).

- Next: 6. Receive the insurer's result

- **Open questions:** Q-03

### 6. Receive the insurer's result

- **Type:** receive task
- **Lane:** HR
- **Requirements:** FR-07, INT-05

- **FR-07** The system shall wait for a message in the step "Receive the insurer's result".
- **INT-05** [?] The step "Receive the insurer's result" waits for a message: the channel is to confirm.

- Next: 7. Claim accepted?

### 7. Claim accepted?

- **Type:** exclusive gateway
- **Lane:** HR
- **Requirements:** FR-08, BR-02

- **FR-08** The system shall route the request by "Claim accepted?".
- **BR-02** [?] Decision "Claim accepted?": exactly one of these paths is taken. Yes leads to "Record the result and pay any remaining amount"; No (default) leads to "Notify the employee: not accepted". The condition is not defined for: Yes.

- If "Yes": 8. Record the result and pay any remaining amount
- If "No": 10. Notify the employee: not accepted

### 8. Record the result and pay any remaining amount

- **Type:** user task
- **Lane:** HR
- **Reached by:** From 7. Claim accepted?, answer "Yes"
- **Requirements:** FR-09

- **FR-09** The system shall let HR record the result and pay any remaining amount.

- Next: 9. Claim completed

### 9. Claim completed

- **Type:** end event
- **Lane:** HR

### 10. Notify the employee: not accepted

- **Type:** send task
- **Lane:** HR
- **Reached by:** From 7. Claim accepted?, answer "No"
- **Requirements:** FR-10, INT-06

- **FR-10** The system shall send a message in the step "Notify the employee: not accepted".
- **INT-06** [?] The step "Notify the employee: not accepted" sends a message: the channel is to confirm.

- Next: 11. Claim not accepted

- **Open questions:** Q-04

### 11. Claim not accepted

- **Type:** end event
- **Lane:** Employee

### 12. Ask the employee to complete the claim

- **Type:** send task
- **Lane:** HR
- **Reached by:** From 4. Documents complete?, answer "No"
- **Requirements:** FR-06, INT-04

- **FR-06** The system shall send a message in the step "Ask the employee to complete the claim".
- **INT-04** [?] The step "Ask the employee to complete the claim" sends a message: the channel is to confirm.

- Next: 13. Claim returned

- **Open questions:** Q-02

### 13. Claim returned

- **Type:** end event
- **Lane:** Employee

### 14. Claim received

- **Type:** start event, message
- **Lane:** Health insurer
- **Requirements:** INT-01

- **INT-01** [?] The message event "Claim received" receives a message (its name is to confirm).

- Next: 15. Assess the claim and send the result

- **Acceptance criteria:** AC-04

### 15. Assess the claim and send the result

- **Type:** send task
- **Lane:** Health insurer
- **Requirements:** FR-02, INT-02, INT-08

- **FR-02** The system shall send a message in the step "Assess the claim and send the result".
- **INT-02** [?] The step "Assess the claim and send the result" sends a message: the channel is to confirm.
- **INT-08** "Assess the claim and send the result" (Health insurer) sends the message "Result" to "Receive the insurer's result" (Company).

- Next: 16. Result sent

- **Open questions:** Q-05

### 16. Result sent

- **Type:** end event
- **Lane:** Health insurer

### Requirements without a step

- **Requirements:** EVT-01, EXC-01

- **EVT-01** [?] No timers, durations or deadlines are modelled: response times and deadlines (SLA) are to confirm.
- **EXC-01** [?] No error handling is modelled: what happens when a step fails is to confirm.

## 5. Data requirements

- Nothing is modelled for this section yet.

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

- **AC-01** Given the process starts at "Medical cost to claim"  
  When the answer to "Documents complete?" is "Yes"  
  And the answer to "Claim accepted?" is "Yes"  
  Then these steps are done in this order: "Submit the claim with proof" → "Check the claim documents" → "Send the claim to the health insurer" → "Receive the insurer's result" → "Record the result and pay any remaining amount"  
  And the process ends at "Claim completed"
- **AC-02** Given the process starts at "Medical cost to claim"  
  When the answer to "Documents complete?" is "Yes"  
  And the answer to "Claim accepted?" is "No"  
  Then these steps are done in this order: "Submit the claim with proof" → "Check the claim documents" → "Send the claim to the health insurer" → "Receive the insurer's result" → "Notify the employee: not accepted"  
  And the process ends at "Claim not accepted"
- **AC-03** Given the process starts at "Medical cost to claim"  
  When the answer to "Documents complete?" is "No"  
  Then these steps are done in this order: "Submit the claim with proof" → "Check the claim documents" → "Ask the employee to complete the claim"  
  And the process ends at "Claim returned"
- **AC-04** Given the process starts at "Claim received"  
  When the process runs straight through, without a decision  
  Then these steps are done in this order: "Assess the claim and send the result"  
  And the process ends at "Result sent"

## 9. Traceability matrix

| Requirement | Element | Type | Lane | Element id |
| --- | --- | --- | --- | --- |
| FR-01 | Submit the claim with proof | user task | Employee | `t_submit` |
| FR-02 | Assess the claim and send the result | send task | Health insurer | `s_process` |
| FR-03 | Check the claim documents | user task | HR | `t_check` |
| FR-04 | Documents complete? | exclusive gateway | HR | `g_ok` |
| FR-05 | Send the claim to the health insurer | send task | HR | `t_forward` |
| FR-06 | Ask the employee to complete the claim | send task | HR | `t_return` |
| FR-07 | Receive the insurer's result | receive task | HR | `t_wait` |
| FR-08 | Claim accepted? | exclusive gateway | HR | `g_result` |
| FR-09 | Record the result and pay any remaining amount | user task | HR | `t_settle` |
| FR-10 | Notify the employee: not accepted | send task | HR | `t_notify` |
| BR-01 | Documents complete? | exclusive gateway | HR | `g_ok` |
| BR-02 | Claim accepted? | exclusive gateway | HR | `g_result` |
| INT-01 | Claim received | start event | Health insurer | `s_start` |
| INT-02 | Assess the claim and send the result | send task | Health insurer | `s_process` |
| INT-03 | Send the claim to the health insurer | send task | HR | `t_forward` |
| INT-04 | Ask the employee to complete the claim | send task | HR | `t_return` |
| INT-05 | Receive the insurer's result | receive task | HR | `t_wait` |
| INT-06 | Notify the employee: not accepted | send task | HR | `t_notify` |
| INT-07 | Send the claim to the health insurer | send task | HR | `t_forward` |
| INT-08 | Assess the claim and send the result | send task | Health insurer | `s_process` |

## 10. Engine notes

- No execution engine is chosen: the diagram is plain BPMN, so no implementation details are recorded.

## 11. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Submit the claim with proof", "Check the claim documents", "Record the result and pay any remaining amount". Which information does each one collect?
- **Q-02** [?] Through which channel does "Ask the employee to complete the claim" send its message, and to whom?
- **Q-03** [?] Through which channel does "Send the claim to the health insurer" send its message, and to whom?
- **Q-04** [?] Through which channel does "Notify the employee: not accepted" send its message, and to whom?
- **Q-05** [?] Through which channel does "Assess the claim and send the result" send its message, and to whom?
- **Q-06** [?] No deadline or timer is modelled. What happens when a step is not done in time?

## 12. Diagram

- The diagram of "Employee health-benefit claim" is included as a picture in the Word and PDF export.

## 13. Responsibility matrix (RACI)

| ID | Task | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Submit the claim with proof | Employee |  |  |  |
| `RACI-02` [?] | Assess the claim and send the result | Health insurer |  |  |  |
| `RACI-03` [?] | Check the claim documents | HR |  |  |  |
| `RACI-04` [?] | Send the claim to the health insurer | HR |  |  |  |
| `RACI-05` [?] | Ask the employee to complete the claim | HR |  |  |  |
| `RACI-06` [?] | Receive the insurer's result | HR |  |  |  |
| `RACI-07` [?] | Record the result and pay any remaining amount | HR |  |  |  |
| `RACI-08` [?] | Notify the employee: not accepted | HR |  |  |  |

- [?] "Submit the claim with proof" has no Accountable person or role.
- [?] "Assess the claim and send the result" has no Accountable person or role.
- [?] "Check the claim documents" has no Accountable person or role.
- [?] "Send the claim to the health insurer" has no Accountable person or role.
- [?] "Ask the employee to complete the claim" has no Accountable person or role.
- [?] "Receive the insurer's result" has no Accountable person or role.
- [?] "Record the result and pay any remaining amount" has no Accountable person or role.
- [?] "Notify the employee: not accepted" has no Accountable person or role.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
