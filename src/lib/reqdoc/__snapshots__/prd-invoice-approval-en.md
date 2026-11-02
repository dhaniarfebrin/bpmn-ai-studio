# Invoice approval: product requirements

## 1. Document information

- **Title:** Invoice approval: product requirements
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

- Finance staff match a supplier invoice with the purchase order. The department head approves it. Amounts over the limit also need the finance manager, who can approve or reject, then payment is scheduled. Wrong or rejected invoices go back to the supplier.

## 3. Problem and goals

- [?] The problem this process solves and its goals are to confirm.

## 4. Users and roles

- Finance staff
- Department head
- Finance manager

## 5. Scope

- In scope: the 12 steps listed in Process flow.
- [?] Out of scope: what this process does not cover is to confirm.

## 6. User stories

- **US-01** As Finance staff, I can match invoice with purchase order.
- **US-02** As Department head, I can approve the invoice.
- **US-03** As Finance manager, I can review for final approval.
- **US-04** As Finance staff, I can schedule payment.

## 7. Process flow

1. Finance staff: Invoice received (start event)
2. Finance staff: Match invoice with purchase order (user task)
3. Finance staff: Invoice correct? (exclusive gateway)
4. Department head: Approve the invoice (user task)
5. Finance staff: Return invoice to supplier (send task)
6. Department head: Approved? (exclusive gateway)
7. Finance staff: Invoice returned (end event)
8. Finance staff: Amount over the limit? (exclusive gateway)
9. Finance manager: Review for final approval (user task)
10. Finance staff: Schedule payment (user task)
11. Finance manager: Approved by finance manager? (exclusive gateway)
12. Finance staff: Invoice paid (end event)

## 8. Business rules

- **BR-01** [?] Decision "Invoice correct?": exactly one of these paths is taken. Yes leads to "Approve the invoice"; No (default) leads to "Return invoice to supplier". The condition is not defined for: Yes.
- **BR-02** [?] Decision "Approved?": exactly one of these paths is taken. Yes leads to "Amount over the limit?"; No (default) leads to "Return invoice to supplier". The condition is not defined for: Yes.
- **BR-03** [?] Decision "Amount over the limit?": exactly one of these paths is taken. Yes leads to "Review for final approval"; No (default) leads to "Schedule payment". The condition is not defined for: Yes.
- **BR-04** [?] Decision "Approved by finance manager?": exactly one of these paths is taken. Yes leads to "Schedule payment"; No (default) leads to "Return invoice to supplier". The condition is not defined for: Yes.

## 9. Notifications and integrations

- **INT-01** [?] The step "Return invoice to supplier" sends a message: the channel is to confirm.

## 10. Acceptance criteria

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

## 11. Success metrics

- [?] Success metrics and their targets are to confirm.

## 12. Open questions

- **Q-01** [?] No condition is defined for these decisions: "Amount over the limit?". What rule decides each one?
- **Q-02** [?] No form is defined for these User Tasks: "Match invoice with purchase order", "Approve the invoice", "Review for final approval", "Schedule payment". Which information does each one collect?
- **Q-03** [?] Through which channel does "Return invoice to supplier" send its message, and to whom?
- **Q-04** [?] No deadline or timer is modelled. What happens when a step is not done in time?

## 13. Assumptions

- [?] Assumptions and dependencies are to confirm.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
