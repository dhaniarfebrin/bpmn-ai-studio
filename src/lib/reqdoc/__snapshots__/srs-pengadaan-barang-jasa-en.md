# Procurement of goods or services: software requirements specification

## 1. Document information

- **Title:** Procurement of goods or services: software requirements specification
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

- This document describes the requirements of the process "Procurement of goods or services".
- A requester asks to buy goods or services. The unit head confirms the need, Procurement collects quotes, a decision table picks the approval level, Finance approves bigger purchases, Procurement orders and checks the delivery, and Finance pays. Example only, not a legal requirement.
- [?] Definitions, acronyms and references are to confirm.

## 3. Overall description

- [?] Product perspective: how this process fits the wider system landscape is to confirm.
- User class: Requester
- User class: Unit head
- User class: Procurement
- User class: Finance
- [?] Operating environment (hosting, browsers, devices) is to confirm.
- [?] Constraints (policy, regulation, deadlines) are to confirm.
- [?] Assumptions and dependencies are to confirm.

## 4. Process journey

### 1. Need goods or services

- **Type:** start event
- **Lane:** Requester

- Next: 2. Submit purchase request

### 2. Submit purchase request

- **Type:** user task
- **Lane:** Requester
- **Requirements:** FR-01

- **FR-01** The system shall let Requester submit purchase request.

- Next: 3. Review the need

- **Open questions:** Q-01

### 3. Review the need

- **Type:** user task
- **Lane:** Unit head
- **Requirements:** FR-02

- **FR-02** The system shall let Unit head review the need.

- Next: 4. Need approved?

- **Acceptance criteria:** AC-01, AC-02, AC-03, AC-04, AC-05, AC-06

### 4. Need approved?

- **Type:** exclusive gateway
- **Lane:** Unit head
- **Requirements:** FR-03, BR-01

- **FR-03** The system shall route the request by "Need approved?".
- **BR-01** [?] Decision "Need approved?": exactly one of these paths is taken. Yes leads to "Collect and compare quotes"; No (default) leads to "Notify requester: rejected". The condition is not defined for: Yes.

- If "Yes": 5. Collect and compare quotes
- If "No": 19. Notify requester: rejected

### 5. Collect and compare quotes

- **Type:** user task
- **Lane:** Procurement
- **Reached by:** From 4. Need approved?, answer "Yes"
- **Requirements:** FR-04

- **FR-04** The system shall let Procurement collect and compare quotes.

- Next: 6. Check approval level

### 6. Check approval level

- **Type:** business rule task
- **Lane:** Procurement
- **Requirements:** FR-06

- **FR-06** The system shall evaluate the decision of the step "Check approval level" automatically.
- [?] Step "Check approval level" points to decision "approvalLevel", but no decision table is available.

- Next: 7. Approval level?

- **Open questions:** Q-07

### 7. Approval level?

- **Type:** exclusive gateway
- **Lane:** Procurement
- **Requirements:** FR-07, BR-02

- **FR-07** The system shall route the request by "Approval level?".
- **BR-02** [?] Decision "Approval level?": exactly one of these paths is taken. Unit head and Finance leads to "Approve price and budget"; Unit head only (default) leads to "Place the order with the supplier". The condition is not defined for: Unit head and Finance.

- If "Unit head and Finance": 8. Approve price and budget
- If "Unit head only": 10. Place the order with the supplier

### 8. Approve price and budget

- **Type:** user task
- **Lane:** Finance
- **Reached by:** From 7. Approval level?, answer "Unit head and Finance"
- **Requirements:** FR-08

- **FR-08** The system shall let Finance approve price and budget.

- Next: 9. Finance approved?

### 9. Finance approved?

- **Type:** exclusive gateway
- **Lane:** Finance
- **Requirements:** FR-10, BR-03

- **FR-10** The system shall route the request by "Finance approved?".
- **BR-03** [?] Decision "Finance approved?": exactly one of these paths is taken. Yes leads to "Place the order with the supplier"; No (default) leads to "Notify requester: rejected". The condition is not defined for: Yes.

- If "Yes": 10. Place the order with the supplier
- If "No": 17. Notify requester: rejected

### 10. Place the order with the supplier

- **Type:** send task
- **Lane:** Procurement
- **Reached by:** From 9. Finance approved?, answer "Yes"
- **Requirements:** FR-09, INT-02

- **FR-09** The system shall send a message in the step "Place the order with the supplier".
- **INT-02** [?] The step "Place the order with the supplier" sends a message: the channel is to confirm.

- Next: 11. Receive and check the delivery

- **Open questions:** Q-04

### 11. Receive and check the delivery

- **Type:** user task
- **Lane:** Procurement
- **Requirements:** FR-11

- **FR-11** The system shall let Procurement receive and check the delivery.

- Next: 12. Delivery as ordered?

### 12. Delivery as ordered?

- **Type:** exclusive gateway
- **Lane:** Procurement
- **Requirements:** FR-13, BR-04

- **FR-13** The system shall route the request by "Delivery as ordered?".
- **BR-04** [?] Decision "Delivery as ordered?": exactly one of these paths is taken. Yes leads to "Pay the supplier"; No (default) leads to "Ask the supplier to correct it". The condition is not defined for: Yes.

- If "Yes": 13. Pay the supplier
- If "No": 15. Ask the supplier to correct it

### 13. Pay the supplier

- **Type:** user task
- **Lane:** Finance
- **Reached by:** From 12. Delivery as ordered?, answer "Yes"
- **Requirements:** FR-14

- **FR-14** The system shall let Finance pay the supplier.

- Next: 14. Purchase completed

### 14. Purchase completed

- **Type:** end event
- **Lane:** Finance

### 15. Ask the supplier to correct it

- **Type:** send task
- **Lane:** Procurement
- **Reached by:** From 12. Delivery as ordered?, answer "No"
- **Requirements:** FR-15, INT-04

- **FR-15** The system shall send a message in the step "Ask the supplier to correct it".
- **INT-04** [?] The step "Ask the supplier to correct it" sends a message: the channel is to confirm.

- Next: 16. Delivery sent back

- **Open questions:** Q-05

### 16. Delivery sent back

- **Type:** end event
- **Lane:** Procurement

### 17. Notify requester: rejected

- **Type:** send task
- **Lane:** Finance
- **Reached by:** From 9. Finance approved?, answer "No"
- **Requirements:** FR-12, INT-03

- **FR-12** The system shall send a message in the step "Notify requester: rejected".
- **INT-03** [?] The step "Notify requester: rejected" sends a message: the channel is to confirm.

- Next: 18. Request rejected

- **Open questions:** Q-03

### 18. Request rejected

- **Type:** end event
- **Lane:** Requester

### 19. Notify requester: rejected

- **Type:** send task
- **Lane:** Unit head
- **Reached by:** From 4. Need approved?, answer "No"
- **Requirements:** FR-05, INT-01

- **FR-05** The system shall send a message in the step "Notify requester: rejected".
- **INT-01** [?] The step "Notify requester: rejected" sends a message: the channel is to confirm.

- Next: joins 18. Request rejected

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

- **AC-01** Given the process starts at "Need goods or services"  
  When the answer to "Need approved?" is "Yes"  
  And the answer to "Approval level?" is "Unit head and Finance"  
  And the answer to "Finance approved?" is "Yes"  
  And the answer to "Delivery as ordered?" is "Yes"  
  Then these steps are done in this order: "Submit purchase request" → "Review the need" → "Collect and compare quotes" → "Check approval level" → "Approve price and budget" → "Place the order with the supplier" → "Receive and check the delivery" → "Pay the supplier"  
  And the process ends at "Purchase completed"
- **AC-02** Given the process starts at "Need goods or services"  
  When the answer to "Need approved?" is "Yes"  
  And the answer to "Approval level?" is "Unit head and Finance"  
  And the answer to "Finance approved?" is "Yes"  
  And the answer to "Delivery as ordered?" is "No"  
  Then these steps are done in this order: "Submit purchase request" → "Review the need" → "Collect and compare quotes" → "Check approval level" → "Approve price and budget" → "Place the order with the supplier" → "Receive and check the delivery" → "Ask the supplier to correct it"  
  And the process ends at "Delivery sent back"
- **AC-03** Given the process starts at "Need goods or services"  
  When the answer to "Need approved?" is "Yes"  
  And the answer to "Approval level?" is "Unit head and Finance"  
  And the answer to "Finance approved?" is "No"  
  Then these steps are done in this order: "Submit purchase request" → "Review the need" → "Collect and compare quotes" → "Check approval level" → "Approve price and budget" → "Notify requester: rejected"  
  And the process ends at "Request rejected"
- **AC-04** Given the process starts at "Need goods or services"  
  When the answer to "Need approved?" is "Yes"  
  And the answer to "Approval level?" is "Unit head only"  
  And the answer to "Delivery as ordered?" is "Yes"  
  Then these steps are done in this order: "Submit purchase request" → "Review the need" → "Collect and compare quotes" → "Check approval level" → "Place the order with the supplier" → "Receive and check the delivery" → "Pay the supplier"  
  And the process ends at "Purchase completed"
- **AC-05** Given the process starts at "Need goods or services"  
  When the answer to "Need approved?" is "Yes"  
  And the answer to "Approval level?" is "Unit head only"  
  And the answer to "Delivery as ordered?" is "No"  
  Then these steps are done in this order: "Submit purchase request" → "Review the need" → "Collect and compare quotes" → "Check approval level" → "Place the order with the supplier" → "Receive and check the delivery" → "Ask the supplier to correct it"  
  And the process ends at "Delivery sent back"
- **AC-06** Given the process starts at "Need goods or services"  
  When the answer to "Need approved?" is "No"  
  Then these steps are done in this order: "Submit purchase request" → "Review the need" → "Notify requester: rejected"  
  And the process ends at "Request rejected"

## 9. Traceability matrix

| Requirement | Element | Type | Lane | Element id |
| --- | --- | --- | --- | --- |
| FR-01 | Submit purchase request | user task | Requester | `t_request` |
| FR-02 | Review the need | user task | Unit head | `t_head` |
| FR-03 | Need approved? | exclusive gateway | Unit head | `g_need` |
| FR-04 | Collect and compare quotes | user task | Procurement | `t_quotes` |
| FR-05 | Notify requester: rejected | send task | Unit head | `t_reject1` |
| FR-06 | Check approval level | business rule task | Procurement | `t_level` |
| FR-07 | Approval level? | exclusive gateway | Procurement | `g_level` |
| FR-08 | Approve price and budget | user task | Finance | `t_fin` |
| FR-09 | Place the order with the supplier | send task | Procurement | `t_order` |
| FR-10 | Finance approved? | exclusive gateway | Finance | `g_fin` |
| FR-11 | Receive and check the delivery | user task | Procurement | `t_receive` |
| FR-12 | Notify requester: rejected | send task | Finance | `t_reject2` |
| FR-13 | Delivery as ordered? | exclusive gateway | Procurement | `g_ok` |
| FR-14 | Pay the supplier | user task | Finance | `t_pay` |
| FR-15 | Ask the supplier to correct it | send task | Procurement | `t_return` |
| BR-01 | Need approved? | exclusive gateway | Unit head | `g_need` |
| BR-02 | Approval level? | exclusive gateway | Procurement | `g_level` |
| BR-03 | Finance approved? | exclusive gateway | Finance | `g_fin` |
| BR-04 | Delivery as ordered? | exclusive gateway | Procurement | `g_ok` |
| INT-01 | Notify requester: rejected | send task | Unit head | `t_reject1` |
| INT-02 | Place the order with the supplier | send task | Procurement | `t_order` |
| INT-03 | Notify requester: rejected | send task | Finance | `t_reject2` |
| INT-04 | Ask the supplier to correct it | send task | Procurement | `t_return` |

## 10. Engine notes

- No execution engine is chosen: the diagram is plain BPMN, so no implementation details are recorded.

## 11. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Submit purchase request", "Review the need", "Collect and compare quotes", "Approve price and budget", "Receive and check the delivery", +1 more. Which information does each one collect?
- **Q-02** [?] Through which channel does "Notify requester: rejected" send its message, and to whom?
- **Q-03** [?] Through which channel does "Notify requester: rejected" send its message, and to whom?
- **Q-04** [?] Through which channel does "Place the order with the supplier" send its message, and to whom?
- **Q-05** [?] Through which channel does "Ask the supplier to correct it" send its message, and to whom?
- **Q-06** [?] No deadline or timer is modelled. What happens when a step is not done in time?
- **Q-07** [?] Business rule task "Check approval level" points to the decision "approvalLevel", which does not exist. Which decision does it run?

## 12. Diagram

- The diagram of "Procurement of goods or services" is included as a picture in the Word and PDF export.

## 13. Responsibility matrix (RACI)

| ID | Task | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Submit purchase request | Requester |  |  |  |
| `RACI-02` [?] | Review the need | Unit head |  |  |  |
| `RACI-03` [?] | Collect and compare quotes | Procurement |  |  |  |
| `RACI-04` [?] | Notify requester: rejected | Unit head |  |  |  |
| `RACI-05` [?] | Check approval level | Procurement |  |  |  |
| `RACI-06` [?] | Approve price and budget | Finance |  |  |  |
| `RACI-07` [?] | Place the order with the supplier | Procurement |  |  |  |
| `RACI-08` [?] | Receive and check the delivery | Procurement |  |  |  |
| `RACI-09` [?] | Notify requester: rejected | Finance |  |  |  |
| `RACI-10` [?] | Pay the supplier | Finance |  |  |  |
| `RACI-11` [?] | Ask the supplier to correct it | Procurement |  |  |  |

- [?] "Submit purchase request" has no Accountable person or role.
- [?] "Review the need" has no Accountable person or role.
- [?] "Collect and compare quotes" has no Accountable person or role.
- [?] "Notify requester: rejected" has no Accountable person or role.
- [?] "Check approval level" has no Accountable person or role.
- [?] "Approve price and budget" has no Accountable person or role.
- [?] "Place the order with the supplier" has no Accountable person or role.
- [?] "Receive and check the delivery" has no Accountable person or role.
- [?] "Pay the supplier" has no Accountable person or role.
- [?] "Ask the supplier to correct it" has no Accountable person or role.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
