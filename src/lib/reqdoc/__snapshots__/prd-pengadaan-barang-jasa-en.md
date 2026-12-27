# Procurement of goods or services: product requirements

## 1. Document information

- **Title:** Procurement of goods or services: product requirements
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

- A requester asks to buy goods or services. The unit head confirms the need, Procurement collects quotes, a decision table picks the approval level, Finance approves bigger purchases, Procurement orders and checks the delivery, and Finance pays. Example only, not a legal requirement.

## 3. Problem and goals

- [?] The problem this process solves and its goals are to confirm.

## 4. Users and roles

- Requester
- Unit head
- Procurement
- Finance

## 5. Scope

- In scope: the 19 steps listed in Process flow.
- [?] Out of scope: what this process does not cover is to confirm.

## 6. User stories

- **US-01** As Requester, I can submit purchase request.
- **US-02** As Unit head, I can review the need.
- **US-03** As Procurement, I can collect and compare quotes.
- **US-04** As Finance, I can approve price and budget.
- **US-05** As Procurement, I can receive and check the delivery.
- **US-06** As Finance, I can pay the supplier.

## 7. Process flow

1. Requester: Need goods or services (start event)
2. Requester: Submit purchase request (user task)
3. Unit head: Review the need (user task)
4. Unit head: Need approved? (exclusive gateway)
5. Procurement: Collect and compare quotes (user task)
6. Unit head: Notify requester: rejected (send task)
7. Procurement: Check approval level (business rule task)
8. Requester: Request rejected (end event)
9. Procurement: Approval level? (exclusive gateway)
10. Finance: Approve price and budget (user task)
11. Procurement: Place the order with the supplier (send task)
12. Finance: Finance approved? (exclusive gateway)
13. Procurement: Receive and check the delivery (user task)
14. Finance: Notify requester: rejected (send task)
15. Procurement: Delivery as ordered? (exclusive gateway)
16. Finance: Pay the supplier (user task)
17. Procurement: Ask the supplier to correct it (send task)
18. Finance: Purchase completed (end event)
19. Procurement: Delivery sent back (end event)

## 8. Business rules

- **BR-01** [?] Decision "Need approved?": exactly one of these paths is taken. Yes leads to "Collect and compare quotes"; No (default) leads to "Notify requester: rejected". The condition is not defined for: Yes.
- **BR-02** [?] Decision "Approval level?": exactly one of these paths is taken. Unit head and Finance leads to "Approve price and budget"; Unit head only (default) leads to "Place the order with the supplier". The condition is not defined for: Unit head and Finance.
- **BR-03** [?] Decision "Finance approved?": exactly one of these paths is taken. Yes leads to "Place the order with the supplier"; No (default) leads to "Notify requester: rejected". The condition is not defined for: Yes.
- **BR-04** [?] Decision "Delivery as ordered?": exactly one of these paths is taken. Yes leads to "Pay the supplier"; No (default) leads to "Ask the supplier to correct it". The condition is not defined for: Yes.
- [?] Step "Check approval level" points to decision "approvalLevel", but no decision table is available.

## 9. Notifications and integrations

- **INT-01** [?] The step "Notify requester: rejected" sends a message: the channel is to confirm.
- **INT-02** [?] The step "Place the order with the supplier" sends a message: the channel is to confirm.
- **INT-03** [?] The step "Notify requester: rejected" sends a message: the channel is to confirm.
- **INT-04** [?] The step "Ask the supplier to correct it" sends a message: the channel is to confirm.

## 10. Acceptance criteria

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

## 11. Success metrics

- [?] Success metrics and their targets are to confirm.

## 12. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Submit purchase request", "Review the need", "Collect and compare quotes", "Approve price and budget", "Receive and check the delivery", +1 more. Which information does each one collect?
- **Q-02** [?] Through which channel does "Notify requester: rejected" send its message, and to whom?
- **Q-03** [?] Through which channel does "Notify requester: rejected" send its message, and to whom?
- **Q-04** [?] Through which channel does "Place the order with the supplier" send its message, and to whom?
- **Q-05** [?] Through which channel does "Ask the supplier to correct it" send its message, and to whom?
- **Q-06** [?] No deadline or timer is modelled. What happens when a step is not done in time?
- **Q-07** [?] Business rule task "Check approval level" points to the decision "approvalLevel", which does not exist. Which decision does it run?

## 13. Assumptions

- [?] Assumptions and dependencies are to confirm.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
