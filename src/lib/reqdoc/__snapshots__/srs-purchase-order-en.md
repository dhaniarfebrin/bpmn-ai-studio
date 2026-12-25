# Purchase order: software requirements specification

## 1. Document information

- **Title:** Purchase order: software requirements specification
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

- This document describes the requirements of the process "Purchase order".
- A requester asks to buy something. Finance checks the budget, Procurement sends the purchase order to the supplier, receives the goods and the invoice, and Finance pays.
- [?] Definitions, acronyms and references are to confirm.

## 3. Overall description

- [?] Product perspective: how this process fits the wider system landscape is to confirm.
- User class: Requester (in Company)
- User class: Procurement (in Company)
- User class: Finance (in Company)
- User class: Sales (in Supplier)
- [?] Operating environment (hosting, browsers, devices) is to confirm.
- [?] Constraints (policy, regulation, deadlines) are to confirm.
- [?] Assumptions and dependencies are to confirm.

## 4. Process journey

### 1. Need to buy something

- **Type:** start event
- **Lane:** Requester

- Next: 2. Create purchase request

### 2. Create purchase request

- **Type:** user task
- **Lane:** Requester
- **Requirements:** FR-01

- **FR-01** The system shall let Requester create purchase request.

- Next: 3. Check request and pick supplier

- **Open questions:** Q-01

### 3. Check request and pick supplier

- **Type:** user task
- **Lane:** Procurement
- **Requirements:** FR-03

- **FR-03** The system shall let Procurement check request and pick supplier.

- Next: 4. Check budget

### 4. Check budget

- **Type:** user task
- **Lane:** Finance
- **Requirements:** FR-04

- **FR-04** The system shall let Finance check budget.

- Next: 5. Budget available?

- **Acceptance criteria:** AC-01, AC-02

### 5. Budget available?

- **Type:** exclusive gateway
- **Lane:** Finance
- **Requirements:** FR-05, BR-01

- **FR-05** The system shall route the request by "Budget available?".
- **BR-01** [?] Decision "Budget available?": exactly one of these paths is taken. Yes leads to "Send purchase order"; No (default) leads to "Notify requester: rejected". The condition is not defined for: Yes.

- If "Yes": 6. Send purchase order
- If "No": 10. Notify requester: rejected

### 6. Send purchase order

- **Type:** send task
- **Lane:** Procurement
- **Reached by:** From 5. Budget available?, answer "Yes"
- **Requirements:** FR-06, INT-03, INT-06

- **FR-06** The system shall send a message in the step "Send purchase order".
- **INT-03** [?] The step "Send purchase order" sends a message: the channel is to confirm.
- **INT-06** "Send purchase order" (Company) sends the message "Purchase order" to "Order received" (Supplier).

- Next: 7. Receive goods and invoice

- **Open questions:** Q-02

### 7. Receive goods and invoice

- **Type:** receive task
- **Lane:** Procurement
- **Requirements:** FR-08, INT-05

- **FR-08** The system shall wait for a message in the step "Receive goods and invoice".
- **INT-05** [?] The step "Receive goods and invoice" waits for a message: the channel is to confirm.

- Next: 8. Pay the supplier

### 8. Pay the supplier

- **Type:** user task
- **Lane:** Finance
- **Requirements:** FR-09

- **FR-09** The system shall let Finance pay the supplier.

- Next: 9. Purchase completed

### 9. Purchase completed

- **Type:** end event
- **Lane:** Finance

### 10. Notify requester: rejected

- **Type:** send task
- **Lane:** Finance
- **Reached by:** From 5. Budget available?, answer "No"
- **Requirements:** FR-07, INT-04

- **FR-07** The system shall send a message in the step "Notify requester: rejected".
- **INT-04** [?] The step "Notify requester: rejected" sends a message: the channel is to confirm.

- Next: 11. Request rejected

- **Open questions:** Q-03

### 11. Request rejected

- **Type:** end event
- **Lane:** Requester

### 12. Order received

- **Type:** start event, message
- **Lane:** Sales
- **Requirements:** INT-01

- **INT-01** [?] The message event "Order received" receives a message (its name is to confirm).

- Next: 13. Deliver goods and send invoice

- **Acceptance criteria:** AC-03

### 13. Deliver goods and send invoice

- **Type:** send task
- **Lane:** Sales
- **Requirements:** FR-02, INT-02, INT-07

- **FR-02** The system shall send a message in the step "Deliver goods and send invoice".
- **INT-02** [?] The step "Deliver goods and send invoice" sends a message: the channel is to confirm.
- **INT-07** "Deliver goods and send invoice" (Supplier) sends the message "Goods and invoice" to "Receive goods and invoice" (Company).

- Next: 14. Order delivered

- **Open questions:** Q-04

### 14. Order delivered

- **Type:** end event
- **Lane:** Sales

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

- **AC-01** Given the process starts at "Need to buy something"  
  When the answer to "Budget available?" is "Yes"  
  Then these steps are done in this order: "Create purchase request" → "Check request and pick supplier" → "Check budget" → "Send purchase order" → "Receive goods and invoice" → "Pay the supplier"  
  And the process ends at "Purchase completed"
- **AC-02** Given the process starts at "Need to buy something"  
  When the answer to "Budget available?" is "No"  
  Then these steps are done in this order: "Create purchase request" → "Check request and pick supplier" → "Check budget" → "Notify requester: rejected"  
  And the process ends at "Request rejected"
- **AC-03** Given the process starts at "Order received"  
  When the process runs straight through, without a decision  
  Then these steps are done in this order: "Deliver goods and send invoice"  
  And the process ends at "Order delivered"

## 9. Traceability matrix

| Requirement | Element | Type | Lane | Element id |
| --- | --- | --- | --- | --- |
| FR-01 | Create purchase request | user task | Requester | `t_request` |
| FR-02 | Deliver goods and send invoice | send task | Sales | `s_ship` |
| FR-03 | Check request and pick supplier | user task | Procurement | `t_choose` |
| FR-04 | Check budget | user task | Finance | `t_budget` |
| FR-05 | Budget available? | exclusive gateway | Finance | `g_budget` |
| FR-06 | Send purchase order | send task | Procurement | `t_po` |
| FR-07 | Notify requester: rejected | send task | Finance | `t_reject` |
| FR-08 | Receive goods and invoice | receive task | Procurement | `t_receive` |
| FR-09 | Pay the supplier | user task | Finance | `t_pay` |
| BR-01 | Budget available? | exclusive gateway | Finance | `g_budget` |
| INT-01 | Order received | start event | Sales | `s_start` |
| INT-02 | Deliver goods and send invoice | send task | Sales | `s_ship` |
| INT-03 | Send purchase order | send task | Procurement | `t_po` |
| INT-04 | Notify requester: rejected | send task | Finance | `t_reject` |
| INT-05 | Receive goods and invoice | receive task | Procurement | `t_receive` |
| INT-06 | Send purchase order | send task | Procurement | `t_po` |
| INT-07 | Deliver goods and send invoice | send task | Sales | `s_ship` |

## 10. Engine notes

- No execution engine is chosen: the diagram is plain BPMN, so no implementation details are recorded.

## 11. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Create purchase request", "Check request and pick supplier", "Check budget", "Pay the supplier". Which information does each one collect?
- **Q-02** [?] Through which channel does "Send purchase order" send its message, and to whom?
- **Q-03** [?] Through which channel does "Notify requester: rejected" send its message, and to whom?
- **Q-04** [?] Through which channel does "Deliver goods and send invoice" send its message, and to whom?
- **Q-05** [?] No deadline or timer is modelled. What happens when a step is not done in time?

## 12. Diagram

- The diagram of "Purchase order" is included as a picture in the Word and PDF export.

## 13. Responsibility matrix (RACI)

| ID | Task | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Create purchase request | Requester |  |  |  |
| `RACI-02` [?] | Deliver goods and send invoice | Sales |  |  |  |
| `RACI-03` [?] | Check request and pick supplier | Procurement |  |  |  |
| `RACI-04` [?] | Check budget | Finance |  |  |  |
| `RACI-05` [?] | Send purchase order | Procurement |  |  |  |
| `RACI-06` [?] | Notify requester: rejected | Finance |  |  |  |
| `RACI-07` [?] | Receive goods and invoice | Procurement |  |  |  |
| `RACI-08` [?] | Pay the supplier | Finance |  |  |  |

- [?] "Create purchase request" has no Accountable person or role.
- [?] "Deliver goods and send invoice" has no Accountable person or role.
- [?] "Check request and pick supplier" has no Accountable person or role.
- [?] "Check budget" has no Accountable person or role.
- [?] "Send purchase order" has no Accountable person or role.
- [?] "Notify requester: rejected" has no Accountable person or role.
- [?] "Receive goods and invoice" has no Accountable person or role.
- [?] "Pay the supplier" has no Accountable person or role.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
