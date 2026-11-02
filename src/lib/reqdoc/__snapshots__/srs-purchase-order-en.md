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

## 4. External interfaces

- **INT-01** [?] The message event "Order received" receives a message (its name is to confirm).
- **INT-02** [?] The step "Deliver goods and send invoice" sends a message: the channel is to confirm.
- **INT-03** [?] The step "Send purchase order" sends a message: the channel is to confirm.
- **INT-04** [?] The step "Notify requester: rejected" sends a message: the channel is to confirm.
- **INT-05** [?] The step "Receive goods and invoice" waits for a message: the channel is to confirm.
- **INT-06** "Send purchase order" (Company) sends the message "Purchase order" to "Order received" (Supplier).
- **INT-07** "Deliver goods and send invoice" (Supplier) sends the message "Goods and invoice" to "Receive goods and invoice" (Company).

## 5. Functional requirements

- **FR-01** The system shall let Requester create purchase request.
- **FR-02** The system shall send a message in the step "Deliver goods and send invoice".
- **FR-03** The system shall let Procurement check request and pick supplier.
- **FR-04** The system shall let Finance check budget.
- **FR-05** The system shall route the request by "Budget available?".
- **FR-06** The system shall send a message in the step "Send purchase order".
- **FR-07** The system shall send a message in the step "Notify requester: rejected".
- **FR-08** The system shall wait for a message in the step "Receive goods and invoice".
- **FR-09** The system shall let Finance pay the supplier.

## 6. Business rules

- **BR-01** [?] Decision "Budget available?": exactly one of these paths is taken. Yes leads to "Send purchase order"; No (default) leads to "Notify requester: rejected". The condition is not defined for: Yes.

## 7. Data requirements

- Nothing is modelled for this section yet.

## 8. Events, timing and exceptions

- **EVT-01** [?] No timers, durations or deadlines are modelled: response times and deadlines (SLA) are to confirm.
- **EXC-01** [?] No error handling is modelled: what happens when a step fails is to confirm.

## 9. Non-functional requirements

- **NFR-01** [?] Functional suitability: to confirm. Which cases must the process cover completely and correctly?
- **NFR-02** [?] Performance efficiency: to confirm. How fast must a step respond, and how many requests are expected in a period?
- **NFR-03** [?] Compatibility: to confirm. Which other systems must the process work with or exchange data with?
- **NFR-04** [?] Usability: to confirm. Who uses the screens, on which devices and in which languages? Which accessibility needs apply?
- **NFR-05** [?] Reliability and availability: to confirm. When must the process be available, and what may be lost if it stops?
- **NFR-06** [?] Security and access: to confirm. Who may do which step, and which data must be protected or recorded in an audit trail?
- **NFR-07** [?] Maintainability: to confirm. Who changes the process later, and how often do its rules change?
- **NFR-08** [?] Flexibility and portability: to confirm. In which environments must the process run, and how easily must it adapt?
- **NFR-09** [?] Safety: to confirm. Can a wrong or late outcome harm people or property? Which limits apply?

## 10. Acceptance criteria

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

## 11. Traceability matrix

- **FR-01** Create purchase request (Type: user task; Lane: Requester; Element id: t\_request)
- **FR-02** Deliver goods and send invoice (Type: send task; Lane: Sales; Element id: s\_ship)
- **FR-03** Check request and pick supplier (Type: user task; Lane: Procurement; Element id: t\_choose)
- **FR-04** Check budget (Type: user task; Lane: Finance; Element id: t\_budget)
- **FR-05** Budget available? (Type: exclusive gateway; Lane: Finance; Element id: g\_budget)
- **FR-06** Send purchase order (Type: send task; Lane: Procurement; Element id: t\_po)
- **FR-07** Notify requester: rejected (Type: send task; Lane: Finance; Element id: t\_reject)
- **FR-08** Receive goods and invoice (Type: receive task; Lane: Procurement; Element id: t\_receive)
- **FR-09** Pay the supplier (Type: user task; Lane: Finance; Element id: t\_pay)
- **BR-01** Budget available? (Type: exclusive gateway; Lane: Finance; Element id: g\_budget)
- **INT-01** Order received (Type: start event; Lane: Sales; Element id: s\_start)
- **INT-02** Deliver goods and send invoice (Type: send task; Lane: Sales; Element id: s\_ship)
- **INT-03** Send purchase order (Type: send task; Lane: Procurement; Element id: t\_po)
- **INT-04** Notify requester: rejected (Type: send task; Lane: Finance; Element id: t\_reject)
- **INT-05** Receive goods and invoice (Type: receive task; Lane: Procurement; Element id: t\_receive)
- **INT-06** Send purchase order (Type: send task; Lane: Procurement; Element id: t\_po)
- **INT-07** Deliver goods and send invoice (Type: send task; Lane: Sales; Element id: s\_ship)

## 12. Engine notes

- No execution engine is chosen: the diagram is plain BPMN, so no implementation details are recorded.

## 13. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Create purchase request", "Check request and pick supplier", "Check budget", "Pay the supplier". Which information does each one collect?
- **Q-02** [?] Through which channel does "Send purchase order" send its message, and to whom?
- **Q-03** [?] Through which channel does "Notify requester: rejected" send its message, and to whom?
- **Q-04** [?] Through which channel does "Deliver goods and send invoice" send its message, and to whom?
- **Q-05** [?] No deadline or timer is modelled. What happens when a step is not done in time?

## 14. Diagram

- The diagram of "Purchase order" is included as a picture in the Word and PDF export.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
