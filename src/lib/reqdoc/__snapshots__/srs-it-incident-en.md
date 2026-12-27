# IT incident: software requirements specification

## 1. Document information

- **Title:** IT incident: software requirements specification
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

- This document describes the requirements of the process "IT incident".
- A user reports an IT problem and the helpdesk triages it. Urgent problems go straight to an engineer. Others are solved with standard steps and escalate to an engineer if not solved within 4 hours.
- [?] Definitions, acronyms and references are to confirm.

## 3. Overall description

- [?] Product perspective: how this process fits the wider system landscape is to confirm.
- User class: User
- User class: Helpdesk
- User class: Engineer
- [?] Operating environment (hosting, browsers, devices) is to confirm.
- [?] Constraints (policy, regulation, deadlines) are to confirm.
- [?] Assumptions and dependencies are to confirm.

## 4. Process journey

### 1. Problem noticed

- **Type:** start event
- **Lane:** User

- Next: 2. Report the problem

### 2. Report the problem

- **Type:** user task
- **Lane:** User
- **Requirements:** FR-01

- **FR-01** The system shall let User report the problem.

- Next: 3. Log and triage the ticket

- **Open questions:** Q-01

### 3. Log and triage the ticket

- **Type:** user task
- **Lane:** Helpdesk
- **Requirements:** FR-02

- **FR-02** The system shall let Helpdesk log and triage the ticket.

- Next: 4. Is it urgent?

- **Acceptance criteria:** AC-01, AC-02

### 4. Is it urgent?

- **Type:** exclusive gateway
- **Lane:** Helpdesk
- **Requirements:** FR-03, BR-01

- **FR-03** The system shall route the request by "Is it urgent?".
- **BR-01** [?] Decision "Is it urgent?": exactly one of these paths is taken. Yes leads to "Fix the problem"; No (default) leads to "Solve with standard steps". The condition is not defined for: Yes.

- If "Yes": 5. Fix the problem
- If "No": 9. Solve with standard steps

### 5. Fix the problem

- **Type:** user task
- **Lane:** Engineer
- **Reached by:** From 4. Is it urgent?, answer "Yes"
- **Requirements:** FR-04

- **FR-04** The system shall let Engineer fix the problem.

- Next: 6. Tell the user it is solved

### 6. Tell the user it is solved

- **Type:** send task
- **Lane:** Helpdesk
- **Requirements:** FR-06, INT-01

- **FR-06** The system shall send a message in the step "Tell the user it is solved".
- **INT-01** [?] The step "Tell the user it is solved" sends a message: the channel is to confirm.

- Next: 7. Close the ticket

- **Open questions:** Q-02

### 7. Close the ticket

- **Type:** user task
- **Lane:** Helpdesk
- **Requirements:** FR-07

- **FR-07** The system shall let Helpdesk close the ticket.

- Next: 8. Problem solved

### 8. Problem solved

- **Type:** end event
- **Lane:** User

### 9. Solve with standard steps

- **Type:** user task
- **Lane:** Helpdesk
- **Reached by:** From 4. Is it urgent?, answer "No"
- **Requirements:** FR-05, EXC-01

- **FR-05** The system shall let Helpdesk solve with standard steps.
- **EXC-01** The timer event "Not solved in 4 hours" on the step "Solve with standard steps" interrupts the step. Time: PT4H. Next step: "Fix the problem".

- Next: joins 6. Tell the user it is solved
- On "Not solved in 4 hours": joins 5. Fix the problem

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

- **AC-01** Given the process starts at "Problem noticed"  
  When the answer to "Is it urgent?" is "Yes"  
  Then these steps are done in this order: "Report the problem" → "Log and triage the ticket" → "Fix the problem" → "Tell the user it is solved" → "Close the ticket"  
  And the process ends at "Problem solved"
- **AC-02** Given the process starts at "Problem noticed"  
  When the answer to "Is it urgent?" is "No"  
  Then these steps are done in this order: "Report the problem" → "Log and triage the ticket" → "Solve with standard steps" → "Tell the user it is solved" → "Close the ticket"  
  And the process ends at "Problem solved"

## 9. Traceability matrix

| Requirement | Element | Type | Lane | Element id |
| --- | --- | --- | --- | --- |
| FR-01 | Report the problem | user task | User | `t_report` |
| FR-02 | Log and triage the ticket | user task | Helpdesk | `t_triage` |
| FR-03 | Is it urgent? | exclusive gateway | Helpdesk | `g_urgent` |
| FR-04 | Fix the problem | user task | Engineer | `t_fix` |
| FR-05 | Solve with standard steps | user task | Helpdesk | `t_solve` |
| FR-06 | Tell the user it is solved | send task | Helpdesk | `t_notify` |
| FR-07 | Close the ticket | user task | Helpdesk | `t_close` |
| BR-01 | Is it urgent? | exclusive gateway | Helpdesk | `g_urgent` |
| INT-01 | Tell the user it is solved | send task | Helpdesk | `t_notify` |
| EXC-01 | Not solved in 4 hours | boundary event | Helpdesk | `b_timer` |

## 10. Engine notes

- No execution engine is chosen: the diagram is plain BPMN, so no implementation details are recorded.

## 11. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Report the problem", "Log and triage the ticket", "Solve with standard steps", "Fix the problem", "Close the ticket". Which information does each one collect?
- **Q-02** [?] Through which channel does "Tell the user it is solved" send its message, and to whom?

## 12. Diagram

- The diagram of "IT incident" is included as a picture in the Word and PDF export.

## 13. Responsibility matrix (RACI)

| ID | Task | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Report the problem | User |  |  |  |
| `RACI-02` [?] | Log and triage the ticket | Helpdesk |  |  |  |
| `RACI-03` [?] | Fix the problem | Engineer |  |  |  |
| `RACI-04` [?] | Solve with standard steps | Helpdesk |  |  |  |
| `RACI-05` [?] | Tell the user it is solved | Helpdesk |  |  |  |
| `RACI-06` [?] | Close the ticket | Helpdesk |  |  |  |

- [?] "Report the problem" has no Accountable person or role.
- [?] "Log and triage the ticket" has no Accountable person or role.
- [?] "Fix the problem" has no Accountable person or role.
- [?] "Solve with standard steps" has no Accountable person or role.
- [?] "Tell the user it is solved" has no Accountable person or role.
- [?] "Close the ticket" has no Accountable person or role.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
