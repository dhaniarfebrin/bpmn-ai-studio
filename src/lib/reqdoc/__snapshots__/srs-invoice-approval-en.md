# Invoice approval: software requirements specification

## 1. Document information

- **Title:** Invoice approval: software requirements specification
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

- This document describes the requirements of the process "Invoice approval".
- Finance staff match a supplier invoice with the purchase order. The department head approves it. Amounts over the limit also need the finance manager, who can approve or reject, then payment is scheduled. Wrong or rejected invoices go back to the supplier.
- [?] Definitions, acronyms and references are to confirm.

## 3. Overall description

- [?] Product perspective: how this process fits the wider system landscape is to confirm.
- User class: Finance staff
- User class: Department head
- User class: Finance manager
- [?] Operating environment (hosting, browsers, devices) is to confirm.
- [?] Constraints (policy, regulation, deadlines) are to confirm.
- [?] Assumptions and dependencies are to confirm.

## 4. Process journey

### 1. Invoice received

- **Type:** start event
- **Lane:** Finance staff

- Next: 2. Match invoice with purchase order

### 2. Match invoice with purchase order

- **Type:** user task
- **Lane:** Finance staff
- **Requirements:** FR-01

- **FR-01** The system shall let Finance staff match invoice with purchase order.

- Next: 3. Invoice correct?

- **Acceptance criteria:** AC-01, AC-02, AC-03, AC-04, AC-05
- **Open questions:** Q-02

### 3. Invoice correct?

- **Type:** exclusive gateway
- **Lane:** Finance staff
- **Requirements:** FR-02, BR-01

- **FR-02** The system shall route the request by "Invoice correct?".
- **BR-01** [?] Decision "Invoice correct?": exactly one of these paths is taken. Yes leads to "Approve the invoice"; No (default) leads to "Return invoice to supplier". The condition is not defined for: Yes.

- If "Yes": 4. Approve the invoice
- If "No": 11. Return invoice to supplier

### 4. Approve the invoice

- **Type:** user task
- **Lane:** Department head
- **Reached by:** From 3. Invoice correct?, answer "Yes"
- **Requirements:** FR-03

- **FR-03** The system shall let Department head approve the invoice.

- Next: 5. Approved?

### 5. Approved?

- **Type:** exclusive gateway
- **Lane:** Department head
- **Requirements:** FR-05, BR-02

- **FR-05** The system shall route the request by "Approved?".
- **BR-02** [?] Decision "Approved?": exactly one of these paths is taken. Yes leads to "Amount over the limit?"; No (default) leads to "Return invoice to supplier". The condition is not defined for: Yes.

- If "Yes": 6. Amount over the limit?
- If "No": 11. Return invoice to supplier

### 6. Amount over the limit?

- **Type:** exclusive gateway
- **Lane:** Finance staff
- **Reached by:** From 5. Approved?, answer "Yes"
- **Requirements:** FR-06, BR-03

- **FR-06** The system shall route the request by "Amount over the limit?".
- **BR-03** [?] Decision "Amount over the limit?": exactly one of these paths is taken. Yes leads to "Review for final approval"; No (default) leads to "Schedule payment". The condition is not defined for: Yes.

- If "Yes": 7. Review for final approval
- If "No": 9. Schedule payment

- **Open questions:** Q-01

### 7. Review for final approval

- **Type:** user task
- **Lane:** Finance manager
- **Reached by:** From 6. Amount over the limit?, answer "Yes"
- **Requirements:** FR-07

- **FR-07** The system shall let Finance manager review for final approval.

- Next: 8. Approved by finance manager?

### 8. Approved by finance manager?

- **Type:** exclusive gateway
- **Lane:** Finance manager
- **Requirements:** FR-09, BR-04

- **FR-09** The system shall route the request by "Approved by finance manager?".
- **BR-04** [?] Decision "Approved by finance manager?": exactly one of these paths is taken. Yes leads to "Schedule payment"; No (default) leads to "Return invoice to supplier". The condition is not defined for: Yes.

- If "Yes": 9. Schedule payment
- If "No": 11. Return invoice to supplier

### 9. Schedule payment

- **Type:** user task
- **Lane:** Finance staff
- **Reached by:** From 8. Approved by finance manager?, answer "Yes"
- **Requirements:** FR-08

- **FR-08** The system shall let Finance staff schedule payment.

- Next: 10. Invoice paid

### 10. Invoice paid

- **Type:** end event
- **Lane:** Finance staff

### 11. Return invoice to supplier

- **Type:** send task
- **Lane:** Finance staff
- **Reached by:** From 8. Approved by finance manager?, answer "No"
- **Requirements:** FR-04, INT-01

- **FR-04** The system shall send a message in the step "Return invoice to supplier".
- **INT-01** [?] The step "Return invoice to supplier" sends a message: the channel is to confirm.

- Next: 12. Invoice returned

- **Open questions:** Q-03

### 12. Invoice returned

- **Type:** end event
- **Lane:** Finance staff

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

- **AC-01** Given the process starts at "Invoice received"  
  When the answer to "Invoice correct?" is "Yes"  
  And the answer to "Approved?" is "Yes"  
  And the answer to "Amount over the limit?" is "Yes"  
  And the answer to "Approved by finance manager?" is "Yes"  
  Then these steps are done in this order: "Match invoice with purchase order" → "Approve the invoice" → "Review for final approval" → "Schedule payment"  
  And the process ends at "Invoice paid"
- **AC-02** Given the process starts at "Invoice received"  
  When the answer to "Invoice correct?" is "Yes"  
  And the answer to "Approved?" is "Yes"  
  And the answer to "Amount over the limit?" is "Yes"  
  And the answer to "Approved by finance manager?" is "No"  
  Then these steps are done in this order: "Match invoice with purchase order" → "Approve the invoice" → "Review for final approval" → "Return invoice to supplier"  
  And the process ends at "Invoice returned"
- **AC-03** Given the process starts at "Invoice received"  
  When the answer to "Invoice correct?" is "Yes"  
  And the answer to "Approved?" is "Yes"  
  And the answer to "Amount over the limit?" is "No"  
  Then these steps are done in this order: "Match invoice with purchase order" → "Approve the invoice" → "Schedule payment"  
  And the process ends at "Invoice paid"
- **AC-04** Given the process starts at "Invoice received"  
  When the answer to "Invoice correct?" is "Yes"  
  And the answer to "Approved?" is "No"  
  Then these steps are done in this order: "Match invoice with purchase order" → "Approve the invoice" → "Return invoice to supplier"  
  And the process ends at "Invoice returned"
- **AC-05** Given the process starts at "Invoice received"  
  When the answer to "Invoice correct?" is "No"  
  Then these steps are done in this order: "Match invoice with purchase order" → "Return invoice to supplier"  
  And the process ends at "Invoice returned"

## 9. Traceability matrix

| Requirement | Element | Type | Lane | Element id |
| --- | --- | --- | --- | --- |
| FR-01 | Match invoice with purchase order | user task | Finance staff | `t_check` |
| FR-02 | Invoice correct? | exclusive gateway | Finance staff | `g_match` |
| FR-03 | Approve the invoice | user task | Department head | `t_approve` |
| FR-04 | Return invoice to supplier | send task | Finance staff | `t_return` |
| FR-05 | Approved? | exclusive gateway | Department head | `g_approved` |
| FR-06 | Amount over the limit? | exclusive gateway | Finance staff | `g_limit` |
| FR-07 | Review for final approval | user task | Finance manager | `t_final` |
| FR-08 | Schedule payment | user task | Finance staff | `t_pay` |
| FR-09 | Approved by finance manager? | exclusive gateway | Finance manager | `g_final` |
| BR-01 | Invoice correct? | exclusive gateway | Finance staff | `g_match` |
| BR-02 | Approved? | exclusive gateway | Department head | `g_approved` |
| BR-03 | Amount over the limit? | exclusive gateway | Finance staff | `g_limit` |
| BR-04 | Approved by finance manager? | exclusive gateway | Finance manager | `g_final` |
| INT-01 | Return invoice to supplier | send task | Finance staff | `t_return` |

## 10. Engine notes

- No execution engine is chosen: the diagram is plain BPMN, so no implementation details are recorded.

## 11. Open questions

- **Q-01** [?] No condition is defined for these decisions: "Amount over the limit?". What rule decides each one?
- **Q-02** [?] No form is defined for these User Tasks: "Match invoice with purchase order", "Approve the invoice", "Review for final approval", "Schedule payment". Which information does each one collect?
- **Q-03** [?] Through which channel does "Return invoice to supplier" send its message, and to whom?
- **Q-04** [?] No deadline or timer is modelled. What happens when a step is not done in time?

## 12. Diagram

- The diagram of "Invoice approval" is included as a picture in the Word and PDF export.

## 13. Responsibility matrix (RACI)

| ID | Task | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Match invoice with purchase order | Finance staff |  |  |  |
| `RACI-02` [?] | Approve the invoice | Department head |  |  |  |
| `RACI-03` [?] | Return invoice to supplier | Finance staff |  |  |  |
| `RACI-04` [?] | Review for final approval | Finance manager |  |  |  |
| `RACI-05` [?] | Schedule payment | Finance staff |  |  |  |

- [?] "Match invoice with purchase order" has no Accountable person or role.
- [?] "Approve the invoice" has no Accountable person or role.
- [?] "Return invoice to supplier" has no Accountable person or role.
- [?] "Review for final approval" has no Accountable person or role.
- [?] "Schedule payment" has no Accountable person or role.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
