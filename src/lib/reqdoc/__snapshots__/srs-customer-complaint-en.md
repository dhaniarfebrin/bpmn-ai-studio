# Customer complaint: software requirements specification

## 1. Document information

- **Title:** Customer complaint: software requirements specification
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

- This document describes the requirements of the process "Customer complaint".
- Customer service logs a complaint and tries to solve it on the spot. Otherwise a supervisor investigates, Operations corrects the problem when the complaint is valid, and the customer is told the outcome.
- [?] Definitions, acronyms and references are to confirm.

## 3. Overall description

- [?] Product perspective: how this process fits the wider system landscape is to confirm.
- User class: Customer service
- User class: Supervisor
- User class: Operations
- [?] Operating environment (hosting, browsers, devices) is to confirm.
- [?] Constraints (policy, regulation, deadlines) are to confirm.
- [?] Assumptions and dependencies are to confirm.

## 4. Process journey

### 1. Complaint received

- **Type:** start event
- **Lane:** Customer service

- Next: 2. Log the complaint

### 2. Log the complaint

- **Type:** user task
- **Lane:** Customer service
- **Requirements:** FR-01

- **FR-01** The system shall let Customer service log the complaint.

- Next: 3. Can it be solved on the spot?

- **Acceptance criteria:** AC-01, AC-02, AC-03
- **Open questions:** Q-01

### 3. Can it be solved on the spot?

- **Type:** exclusive gateway
- **Lane:** Customer service
- **Requirements:** FR-02, BR-01

- **FR-02** The system shall route the request by "Can it be solved on the spot?".
- **BR-01** [?] Decision "Can it be solved on the spot?": exactly one of these paths is taken. Yes leads to "Solve it with the customer"; No (default) leads to "Investigate the complaint". The condition is not defined for: Yes.

- If "Yes": 4. Solve it with the customer
- If "No": 7. Investigate the complaint

### 4. Solve it with the customer

- **Type:** user task
- **Lane:** Customer service
- **Reached by:** From 3. Can it be solved on the spot?, answer "Yes"
- **Requirements:** FR-03

- **FR-03** The system shall let Customer service solve it with the customer.

- Next: 5. Close the ticket

### 5. Close the ticket

- **Type:** user task
- **Lane:** Customer service
- **Requirements:** FR-05

- **FR-05** The system shall let Customer service close the ticket.

- Next: 6. Complaint closed

### 6. Complaint closed

- **Type:** end event
- **Lane:** Customer service

### 7. Investigate the complaint

- **Type:** user task
- **Lane:** Supervisor
- **Reached by:** From 3. Can it be solved on the spot?, answer "No"
- **Requirements:** FR-04

- **FR-04** The system shall let Supervisor investigate the complaint.

- Next: 8. Is the complaint valid?

### 8. Is the complaint valid?

- **Type:** exclusive gateway
- **Lane:** Supervisor
- **Requirements:** FR-06, BR-02

- **FR-06** The system shall route the request by "Is the complaint valid?".
- **BR-02** [?] Decision "Is the complaint valid?": exactly one of these paths is taken. Yes leads to "Correct the problem"; No (default) leads to "Tell the customer the outcome". The condition is not defined for: Yes.

- If "Yes": 9. Correct the problem
- If "No": 10. Tell the customer the outcome

### 9. Correct the problem

- **Type:** user task
- **Lane:** Operations
- **Reached by:** From 8. Is the complaint valid?, answer "Yes"
- **Requirements:** FR-07

- **FR-07** The system shall let Operations correct the problem.

- Next: 10. Tell the customer the outcome

### 10. Tell the customer the outcome

- **Type:** send task
- **Lane:** Customer service
- **Requirements:** FR-08, INT-01

- **FR-08** The system shall send a message in the step "Tell the customer the outcome".
- **INT-01** [?] The step "Tell the customer the outcome" sends a message: the channel is to confirm.

- Next: joins 5. Close the ticket

- **Open questions:** Q-02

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

- **AC-01** Given the process starts at "Complaint received"  
  When the answer to "Can it be solved on the spot?" is "Yes"  
  Then these steps are done in this order: "Log the complaint" → "Solve it with the customer" → "Close the ticket"  
  And the process ends at "Complaint closed"
- **AC-02** Given the process starts at "Complaint received"  
  When the answer to "Can it be solved on the spot?" is "No"  
  And the answer to "Is the complaint valid?" is "Yes"  
  Then these steps are done in this order: "Log the complaint" → "Investigate the complaint" → "Correct the problem" → "Tell the customer the outcome" → "Close the ticket"  
  And the process ends at "Complaint closed"
- **AC-03** Given the process starts at "Complaint received"  
  When the answer to "Can it be solved on the spot?" is "No"  
  And the answer to "Is the complaint valid?" is "No"  
  Then these steps are done in this order: "Log the complaint" → "Investigate the complaint" → "Tell the customer the outcome" → "Close the ticket"  
  And the process ends at "Complaint closed"

## 9. Traceability matrix

| Requirement | Element | Type | Lane | Element id |
| --- | --- | --- | --- | --- |
| FR-01 | Log the complaint | user task | Customer service | `t_log` |
| FR-02 | Can it be solved on the spot? | exclusive gateway | Customer service | `g_quick` |
| FR-03 | Solve it with the customer | user task | Customer service | `t_solve` |
| FR-04 | Investigate the complaint | user task | Supervisor | `t_investigate` |
| FR-05 | Close the ticket | user task | Customer service | `t_close` |
| FR-06 | Is the complaint valid? | exclusive gateway | Supervisor | `g_valid` |
| FR-07 | Correct the problem | user task | Operations | `t_fix` |
| FR-08 | Tell the customer the outcome | send task | Customer service | `t_inform` |
| BR-01 | Can it be solved on the spot? | exclusive gateway | Customer service | `g_quick` |
| BR-02 | Is the complaint valid? | exclusive gateway | Supervisor | `g_valid` |
| INT-01 | Tell the customer the outcome | send task | Customer service | `t_inform` |

## 10. Engine notes

- No execution engine is chosen: the diagram is plain BPMN, so no implementation details are recorded.

## 11. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Log the complaint", "Solve it with the customer", "Investigate the complaint", "Correct the problem", "Close the ticket". Which information does each one collect?
- **Q-02** [?] Through which channel does "Tell the customer the outcome" send its message, and to whom?
- **Q-03** [?] No deadline or timer is modelled. What happens when a step is not done in time?

## 12. Diagram

- The diagram of "Customer complaint" is included as a picture in the Word and PDF export.

## 13. Responsibility matrix (RACI)

| ID | Task | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Log the complaint | Customer service |  |  |  |
| `RACI-02` [?] | Solve it with the customer | Customer service |  |  |  |
| `RACI-03` [?] | Investigate the complaint | Supervisor |  |  |  |
| `RACI-04` [?] | Close the ticket | Customer service |  |  |  |
| `RACI-05` [?] | Correct the problem | Operations |  |  |  |
| `RACI-06` [?] | Tell the customer the outcome | Customer service |  |  |  |

- [?] "Log the complaint" has no Accountable person or role.
- [?] "Solve it with the customer" has no Accountable person or role.
- [?] "Investigate the complaint" has no Accountable person or role.
- [?] "Close the ticket" has no Accountable person or role.
- [?] "Correct the problem" has no Accountable person or role.
- [?] "Tell the customer the outcome" has no Accountable person or role.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
