# Expense reimbursement: product requirements

## 1. Document information

- **Title:** Expense reimbursement: product requirements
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

- An employee claims a work expense with receipts. A decision table picks the approval route, the manager and Finance check it, and Finance pays the employee. Example only, not a legal requirement.

## 3. Problem and goals

- [?] The problem this process solves and its goals are to confirm.

## 4. Users and roles

- Employee
- Manager
- Finance

## 5. Scope

- In scope: the 13 steps listed in Process flow.
- [?] Out of scope: what this process does not cover is to confirm.

## 6. User stories

- **US-01** As Employee, I can submit the expense claim with receipts.
- **US-02** As Manager, I can review the expense claim.
- **US-03** As Finance, I can check receipts and approve payment.
- **US-04** As Finance, I can pay the employee.

## 7. Process flow

1. Employee: Paid a work expense (start event)
2. Employee: Submit the expense claim with receipts (user task)
3. Finance: Check the approval route (business rule task)
4. Finance: Approval route? (exclusive gateway)
5. Manager: Review the expense claim (user task)
6. Finance: Check receipts and approve payment (user task)
7. Manager: Approved by the manager? (exclusive gateway)
8. Finance: Payment approved? (exclusive gateway)
9. Manager: Notify the employee: rejected (send task)
10. Finance: Pay the employee (user task)
11. Finance: Notify the employee: rejected (send task)
12. Employee: Claim rejected (end event)
13. Finance: Expense reimbursed (end event)

## 8. Business rules

- **BR-01** [?] Decision "Approval route?": exactly one of these paths is taken. Manager, then Finance leads to "Review the expense claim"; Finance only (default) leads to "Check receipts and approve payment". The condition is not defined for: Manager, then Finance.
- **BR-02** [?] Decision "Approved by the manager?": exactly one of these paths is taken. Yes leads to "Check receipts and approve payment"; No (default) leads to "Notify the employee: rejected". The condition is not defined for: Yes.
- **BR-03** [?] Decision "Payment approved?": exactly one of these paths is taken. Yes leads to "Pay the employee"; No (default) leads to "Notify the employee: rejected". The condition is not defined for: Yes.
- [?] Step "Check the approval route" points to decision "expenseRoute", but no decision table is available.

## 9. Notifications and integrations

- **INT-01** [?] The step "Notify the employee: rejected" sends a message: the channel is to confirm.
- **INT-02** [?] The step "Notify the employee: rejected" sends a message: the channel is to confirm.

## 10. Acceptance criteria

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

## 11. Success metrics

- [?] Success metrics and their targets are to confirm.

## 12. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Submit the expense claim with receipts", "Review the expense claim", "Check receipts and approve payment", "Pay the employee". Which information does each one collect?
- **Q-02** [?] Through which channel does "Notify the employee: rejected" send its message, and to whom?
- **Q-03** [?] Through which channel does "Notify the employee: rejected" send its message, and to whom?
- **Q-04** [?] No deadline or timer is modelled. What happens when a step is not done in time?
- **Q-05** [?] Business rule task "Check the approval route" points to the decision "expenseRoute", which does not exist. Which decision does it run?

## 13. Assumptions

- [?] Assumptions and dependencies are to confirm.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
