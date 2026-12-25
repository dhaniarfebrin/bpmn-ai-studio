# Expense reimbursement: software requirements specification

## 1. Document information

- **Title:** Expense reimbursement: software requirements specification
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

- This document describes the requirements of the process "Expense reimbursement".
- An employee claims a work expense with receipts. A decision table picks the approval route, the manager and Finance check it, and Finance pays the employee. Example only, not a legal requirement.
- [?] Definitions, acronyms and references are to confirm.

## 3. Overall description

- [?] Product perspective: how this process fits the wider system landscape is to confirm.
- User class: Employee
- User class: Manager
- User class: Finance
- [?] Operating environment (hosting, browsers, devices) is to confirm.
- [?] Constraints (policy, regulation, deadlines) are to confirm.
- [?] Assumptions and dependencies are to confirm.

## 4. Process journey

### 1. Paid a work expense

- **Type:** start event
- **Lane:** Employee

- Next: 2. Submit the expense claim with receipts

### 2. Submit the expense claim with receipts

- **Type:** user task
- **Lane:** Employee
- **Requirements:** FR-01

- **FR-01** The system shall let Employee submit the expense claim with receipts.

- Next: 3. Check the approval route

- **Open questions:** Q-01

### 3. Check the approval route

- **Type:** business rule task
- **Lane:** Finance
- **Requirements:** FR-02

- **FR-02** The system shall evaluate the decision of the step "Check the approval route" automatically.
- [?] Step "Check the approval route" points to decision "expenseRoute", but no decision table is available.

- Next: 4. Approval route?

- **Acceptance criteria:** AC-01, AC-02, AC-03, AC-04, AC-05
- **Open questions:** Q-05

### 4. Approval route?

- **Type:** exclusive gateway
- **Lane:** Finance
- **Requirements:** FR-03, BR-01

- **FR-03** The system shall route the request by "Approval route?".
- **BR-01** [?] Decision "Approval route?": exactly one of these paths is taken. Manager, then Finance leads to "Review the expense claim"; Finance only (default) leads to "Check receipts and approve payment". The condition is not defined for: Manager, then Finance.

- If "Manager, then Finance": 5. Review the expense claim
- If "Finance only": 7. Check receipts and approve payment

### 5. Review the expense claim

- **Type:** user task
- **Lane:** Manager
- **Reached by:** From 4. Approval route?, answer "Manager, then Finance"
- **Requirements:** FR-04

- **FR-04** The system shall let Manager review the expense claim.

- Next: 6. Approved by the manager?

### 6. Approved by the manager?

- **Type:** exclusive gateway
- **Lane:** Manager
- **Requirements:** FR-06, BR-02

- **FR-06** The system shall route the request by "Approved by the manager?".
- **BR-02** [?] Decision "Approved by the manager?": exactly one of these paths is taken. Yes leads to "Check receipts and approve payment"; No (default) leads to "Notify the employee: rejected". The condition is not defined for: Yes.

- If "Yes": 7. Check receipts and approve payment
- If "No": 13. Notify the employee: rejected

### 7. Check receipts and approve payment

- **Type:** user task
- **Lane:** Finance
- **Reached by:** From 6. Approved by the manager?, answer "Yes"
- **Requirements:** FR-05

- **FR-05** The system shall let Finance check receipts and approve payment.

- Next: 8. Payment approved?

### 8. Payment approved?

- **Type:** exclusive gateway
- **Lane:** Finance
- **Requirements:** FR-07, BR-03

- **FR-07** The system shall route the request by "Payment approved?".
- **BR-03** [?] Decision "Payment approved?": exactly one of these paths is taken. Yes leads to "Pay the employee"; No (default) leads to "Notify the employee: rejected". The condition is not defined for: Yes.

- If "Yes": 9. Pay the employee
- If "No": 11. Notify the employee: rejected

### 9. Pay the employee

- **Type:** user task
- **Lane:** Finance
- **Reached by:** From 8. Payment approved?, answer "Yes"
- **Requirements:** FR-09

- **FR-09** The system shall let Finance pay the employee.

- Next: 10. Expense reimbursed

### 10. Expense reimbursed

- **Type:** end event
- **Lane:** Finance

### 11. Notify the employee: rejected

- **Type:** send task
- **Lane:** Finance
- **Reached by:** From 8. Payment approved?, answer "No"
- **Requirements:** FR-10, INT-02

- **FR-10** The system shall send a message in the step "Notify the employee: rejected".
- **INT-02** [?] The step "Notify the employee: rejected" sends a message: the channel is to confirm.

- Next: 12. Claim rejected

- **Open questions:** Q-03

### 12. Claim rejected

- **Type:** end event
- **Lane:** Employee

### 13. Notify the employee: rejected

- **Type:** send task
- **Lane:** Manager
- **Reached by:** From 6. Approved by the manager?, answer "No"
- **Requirements:** FR-08, INT-01

- **FR-08** The system shall send a message in the step "Notify the employee: rejected".
- **INT-01** [?] The step "Notify the employee: rejected" sends a message: the channel is to confirm.

- Next: joins 12. Claim rejected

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

- **AC-01** Given the process starts at "Paid a work expense"  
  When the answer to "Approval route?" is "Manager, then Finance"  
  And the answer to "Approved by the manager?" is "Yes"  
  And the answer to "Payment approved?" is "Yes"  
  Then these steps are done in this order: "Submit the expense claim with receipts" → "Check the approval route" → "Review the expense claim" → "Check receipts and approve payment" → "Pay the employee"  
  And the process ends at "Expense reimbursed"
- **AC-02** Given the process starts at "Paid a work expense"  
  When the answer to "Approval route?" is "Manager, then Finance"  
  And the answer to "Approved by the manager?" is "Yes"  
  And the answer to "Payment approved?" is "No"  
  Then these steps are done in this order: "Submit the expense claim with receipts" → "Check the approval route" → "Review the expense claim" → "Check receipts and approve payment" → "Notify the employee: rejected"  
  And the process ends at "Claim rejected"
- **AC-03** Given the process starts at "Paid a work expense"  
  When the answer to "Approval route?" is "Manager, then Finance"  
  And the answer to "Approved by the manager?" is "No"  
  Then these steps are done in this order: "Submit the expense claim with receipts" → "Check the approval route" → "Review the expense claim" → "Notify the employee: rejected"  
  And the process ends at "Claim rejected"
- **AC-04** Given the process starts at "Paid a work expense"  
  When the answer to "Approval route?" is "Finance only"  
  And the answer to "Payment approved?" is "Yes"  
  Then these steps are done in this order: "Submit the expense claim with receipts" → "Check the approval route" → "Check receipts and approve payment" → "Pay the employee"  
  And the process ends at "Expense reimbursed"
- **AC-05** Given the process starts at "Paid a work expense"  
  When the answer to "Approval route?" is "Finance only"  
  And the answer to "Payment approved?" is "No"  
  Then these steps are done in this order: "Submit the expense claim with receipts" → "Check the approval route" → "Check receipts and approve payment" → "Notify the employee: rejected"  
  And the process ends at "Claim rejected"

## 9. Traceability matrix

| Requirement | Element | Type | Lane | Element id |
| --- | --- | --- | --- | --- |
| FR-01 | Submit the expense claim with receipts | user task | Employee | `t_claim` |
| FR-02 | Check the approval route | business rule task | Finance | `t_route` |
| FR-03 | Approval route? | exclusive gateway | Finance | `g_route` |
| FR-04 | Review the expense claim | user task | Manager | `t_mgr` |
| FR-05 | Check receipts and approve payment | user task | Finance | `t_fin` |
| FR-06 | Approved by the manager? | exclusive gateway | Manager | `g_mgr` |
| FR-07 | Payment approved? | exclusive gateway | Finance | `g_fin` |
| FR-08 | Notify the employee: rejected | send task | Manager | `t_reject1` |
| FR-09 | Pay the employee | user task | Finance | `t_pay` |
| FR-10 | Notify the employee: rejected | send task | Finance | `t_reject2` |
| BR-01 | Approval route? | exclusive gateway | Finance | `g_route` |
| BR-02 | Approved by the manager? | exclusive gateway | Manager | `g_mgr` |
| BR-03 | Payment approved? | exclusive gateway | Finance | `g_fin` |
| INT-01 | Notify the employee: rejected | send task | Manager | `t_reject1` |
| INT-02 | Notify the employee: rejected | send task | Finance | `t_reject2` |

## 10. Engine notes

- No execution engine is chosen: the diagram is plain BPMN, so no implementation details are recorded.

## 11. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Submit the expense claim with receipts", "Review the expense claim", "Check receipts and approve payment", "Pay the employee". Which information does each one collect?
- **Q-02** [?] Through which channel does "Notify the employee: rejected" send its message, and to whom?
- **Q-03** [?] Through which channel does "Notify the employee: rejected" send its message, and to whom?
- **Q-04** [?] No deadline or timer is modelled. What happens when a step is not done in time?
- **Q-05** [?] Business rule task "Check the approval route" points to the decision "expenseRoute", which does not exist. Which decision does it run?

## 12. Diagram

- The diagram of "Expense reimbursement" is included as a picture in the Word and PDF export.

## 13. Responsibility matrix (RACI)

| ID | Task | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Submit the expense claim with receipts | Employee |  |  |  |
| `RACI-02` [?] | Check the approval route | Finance |  |  |  |
| `RACI-03` [?] | Review the expense claim | Manager |  |  |  |
| `RACI-04` [?] | Check receipts and approve payment | Finance |  |  |  |
| `RACI-05` [?] | Notify the employee: rejected | Manager |  |  |  |
| `RACI-06` [?] | Pay the employee | Finance |  |  |  |
| `RACI-07` [?] | Notify the employee: rejected | Finance |  |  |  |

- [?] "Submit the expense claim with receipts" has no Accountable person or role.
- [?] "Check the approval route" has no Accountable person or role.
- [?] "Review the expense claim" has no Accountable person or role.
- [?] "Check receipts and approve payment" has no Accountable person or role.
- [?] "Notify the employee: rejected" has no Accountable person or role.
- [?] "Pay the employee" has no Accountable person or role.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
