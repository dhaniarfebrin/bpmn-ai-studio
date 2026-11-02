# Leave request: product requirements

## 1. Document information

- **Title:** Leave request: product requirements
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

- An employee files a leave request. The manager approves or rejects it. Leave of more than 5 days also needs HR approval, and then HR deducts the leave balance in the HRIS.
- Goal: Employees ask for leave and get a recorded decision.

## 3. Problem and goals

- [?] The problem this process solves and its goals are to confirm.

## 4. Users and roles

- Employee
- Manager
- HR

## 5. Scope

- In scope: the 20 steps listed in Process flow.
- [?] Out of scope: what this process does not cover is to confirm.

## 6. User stories

- **US-01** As Employee, I can fill in leave form.
- **US-02** As Manager, I can review request.
- **US-03** As HR, I can approve long leave.

## 7. Process flow

1. Employee: Need time off (start event)
2. Employee: Fill in leave form (user task)
3. HR: Check leave entitlement (business rule task)
4. Manager: Review request (user task)
5. Manager: Approved by manager? (exclusive gateway)
6. Manager: Manager silent for 2 days (boundary event)
7. Manager: More than 5 days? (exclusive gateway)
8. Manager: Notify employee: rejected (send task)
9. Manager: Remind manager (send task)
10. HR: Approve long leave (user task)
11. HR: Deduct leave balance in HRIS (service task)
12. Employee: Leave rejected (end event)
13. Manager: Reminder sent (end event)
14. HR: Approved by HR? (exclusive gateway)
15. HR: Confirm leave to employee (send task)
16. HR: HRIS update failed (boundary event)
17. HR: Notify employee: rejected by HR (send task)
18. Employee: Leave approved (end event)
19. HR: Alert HR: balance not updated (send task)
20. HR: Balance not updated (end event)

## 8. Business rules

- **BR-01** Decision "Approved by manager?": exactly one of these paths is taken. Yes (managerDecision = approved) leads to "More than 5 days?"; No (default) leads to "Notify employee: rejected".
- **BR-02** Decision "More than 5 days?": exactly one of these paths is taken. Yes (days \> 5) leads to "Approve long leave"; No (default) leads to "Deduct leave balance in HRIS".
- **BR-03** [?] Decision "Approved by HR?": exactly one of these paths is taken. Yes leads to "Deduct leave balance in HRIS"; No (default) leads to "Notify employee: rejected by HR". The condition is not defined for: Yes.
- Decision table "Leave approval": exactly one rule can match. Inputs: Leave type, Days. Outputs: Route. It also needs: Days. Used by: Check leave entitlement.
- **BR-04** When Leave type: "annual"; Days: \<= 5, then Route: "manager".
- **BR-05** When Leave type: "annual"; Days: \> 5, then Route: "hr".
- **BR-06** When Leave type: "sick", then Route: "manager". Note: Sick leave needs no HR step..
- Step "Check leave entitlement" evaluates decision "Leave approval".

## 9. Notifications and integrations

- **INT-01** The step "Notify employee: rejected" sends a message through Email.
- **INT-02** The step "Remind manager" sends a message through Email.
- **INT-03** The automatic step "Deduct leave balance in HRIS" uses the system HRIS.
- **INT-04** [?] The step "Confirm leave to employee" sends a message: the channel is to confirm.
- **INT-05** [?] The step "Notify employee: rejected by HR" sends a message: the channel is to confirm.
- **INT-06** [?] The step "Alert HR: balance not updated" sends a message: the channel is to confirm.

## 10. Acceptance criteria

- **AC-01** Given the process starts at "Need time off"  
  When the answer to "Approved by manager?" is "Yes"  
  And the answer to "More than 5 days?" is "Yes"  
  And the answer to "Approved by HR?" is "Yes"  
  Then these steps are done in this order: "Fill in leave form" → "Check leave entitlement" → "Review request" → "Approve long leave" → "Deduct leave balance in HRIS" → "Confirm leave to employee"  
  And the process ends at "Leave approved"
- **AC-02** Given the process starts at "Need time off"  
  When the answer to "Approved by manager?" is "Yes"  
  And the answer to "More than 5 days?" is "Yes"  
  And the answer to "Approved by HR?" is "No"  
  Then these steps are done in this order: "Fill in leave form" → "Check leave entitlement" → "Review request" → "Approve long leave" → "Notify employee: rejected by HR"  
  And the process ends at "Leave rejected"
- **AC-03** Given the process starts at "Need time off"  
  When the answer to "Approved by manager?" is "Yes"  
  And the answer to "More than 5 days?" is "No"  
  Then these steps are done in this order: "Fill in leave form" → "Check leave entitlement" → "Review request" → "Deduct leave balance in HRIS" → "Confirm leave to employee"  
  And the process ends at "Leave approved"
- **AC-04** Given the process starts at "Need time off"  
  When the answer to "Approved by manager?" is "No"  
  Then these steps are done in this order: "Fill in leave form" → "Check leave entitlement" → "Review request" → "Notify employee: rejected"  
  And the process ends at "Leave rejected"

## 11. Success metrics

- [?] Success metrics and their targets are to confirm.

## 12. Open questions

- **Q-01** [?] Through which channel does "Notify employee: rejected by HR" send its message, and to whom?
- **Q-02** [?] Through which channel does "Alert HR: balance not updated" send its message, and to whom?
- **Q-03** [?] Through which channel does "Confirm leave to employee" send its message, and to whom?

## 13. Assumptions

- [?] Assumptions and dependencies are to confirm.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
