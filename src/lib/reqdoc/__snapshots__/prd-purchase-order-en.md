# Purchase order: product requirements

## 1. Document information

- **Title:** Purchase order: product requirements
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

## 2. Summary

- A requester asks to buy something. Finance checks the budget, Procurement sends the purchase order to the supplier, receives the goods and the invoice, and Finance pays.

## 3. Problem and goals

- [?] The problem this process solves and its goals are to confirm.

## 4. Users and roles

- Requester (in Company)
- Procurement (in Company)
- Finance (in Company)
- Sales (in Supplier)

## 5. Scope

- In scope: the 14 steps listed in Process flow.
- [?] Out of scope: what this process does not cover is to confirm.

## 6. User stories

- **US-01** As Requester, I can create purchase request.
- **US-02** As Procurement, I can check request and pick supplier.
- **US-03** As Finance, I can check budget.
- **US-04** As Finance, I can pay the supplier.

## 7. Process flow

1. Requester: Need to buy something (start event)
2. Sales: Order received (start event, message)
3. Requester: Create purchase request (user task)
4. Sales: Deliver goods and send invoice (send task)
5. Procurement: Check request and pick supplier (user task)
6. Sales: Order delivered (end event)
7. Finance: Check budget (user task)
8. Finance: Budget available? (exclusive gateway)
9. Procurement: Send purchase order (send task)
10. Finance: Notify requester: rejected (send task)
11. Procurement: Receive goods and invoice (receive task)
12. Requester: Request rejected (end event)
13. Finance: Pay the supplier (user task)
14. Finance: Purchase completed (end event)

## 8. Business rules

- **BR-01** [?] Decision "Budget available?": exactly one of these paths is taken. Yes leads to "Send purchase order"; No (default) leads to "Notify requester: rejected". The condition is not defined for: Yes.

## 9. Notifications and integrations

- **INT-01** [?] The message event "Order received" receives a message (its name is to confirm).
- **INT-02** [?] The step "Deliver goods and send invoice" sends a message: the channel is to confirm.
- **INT-03** [?] The step "Send purchase order" sends a message: the channel is to confirm.
- **INT-04** [?] The step "Notify requester: rejected" sends a message: the channel is to confirm.
- **INT-05** [?] The step "Receive goods and invoice" waits for a message: the channel is to confirm.
- **INT-06** "Send purchase order" (Company) sends the message "Purchase order" to "Order received" (Supplier).
- **INT-07** "Deliver goods and send invoice" (Supplier) sends the message "Goods and invoice" to "Receive goods and invoice" (Company).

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

## 11. Success metrics

- [?] Success metrics and their targets are to confirm.

## 12. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Create purchase request", "Check request and pick supplier", "Check budget", "Pay the supplier". Which information does each one collect?
- **Q-02** [?] Through which channel does "Send purchase order" send its message, and to whom?
- **Q-03** [?] Through which channel does "Notify requester: rejected" send its message, and to whom?
- **Q-04** [?] Through which channel does "Deliver goods and send invoice" send its message, and to whom?
- **Q-05** [?] No deadline or timer is modelled. What happens when a step is not done in time?

## 13. Assumptions

- [?] Assumptions and dependencies are to confirm.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
