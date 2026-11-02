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

## 3. Problem and goals

- [?] The problem this process solves and its goals are to confirm.

## 4. Users and roles

- Employee
- Manager
- HR

## 5. Scope

- In scope: the 13 steps listed in Process flow.
- [?] Out of scope: what this process does not cover is to confirm.

## 6. User stories

- **US-01** As Employee, I can fill in leave form.
- **US-02** As Manager, I can review request.
- **US-03** As HR, I can approve long leave.

## 7. Process flow

1. Employee: Need time off (start event)
2. Employee: Fill in leave form (user task)
3. Manager: Review request (user task)
4. Manager: Approved by manager? (exclusive gateway)
5. Manager: More than 5 days? (exclusive gateway)
6. Manager: Notify employee: rejected (send task)
7. HR: Approve long leave (user task)
8. HR: Deduct leave balance in HRIS (service task)
9. Employee: Leave rejected (end event)
10. HR: Approved by HR? (exclusive gateway)
11. HR: Confirm leave to employee (send task)
12. HR: Notify employee: rejected by HR (send task)
13. Employee: Leave approved (end event)

## 8. Business rules

- **BR-01** [?] Decision "Approved by manager?": exactly one of these paths is taken. Yes leads to "More than 5 days?"; No (default) leads to "Notify employee: rejected". The condition is not defined for: Yes.
- **BR-02** [?] Decision "More than 5 days?": exactly one of these paths is taken. Yes leads to "Approve long leave"; No (default) leads to "Deduct leave balance in HRIS". The condition is not defined for: Yes.
- **BR-03** [?] Decision "Approved by HR?": exactly one of these paths is taken. Yes leads to "Deduct leave balance in HRIS"; No (default) leads to "Notify employee: rejected by HR". The condition is not defined for: Yes.

## 9. Notifications and integrations

- **INT-01** [?] The step "Notify employee: rejected" sends a message: the channel is to confirm.
- **INT-02** [?] The automatic step "Deduct leave balance in HRIS" uses an external system: the system and its interface are to confirm.
- **INT-03** [?] The step "Confirm leave to employee" sends a message: the channel is to confirm.
- **INT-04** [?] The step "Notify employee: rejected by HR" sends a message: the channel is to confirm.

## 10. Acceptance criteria

- **AC-01** Given the process starts at "Need time off"  
  When the answer to "Approved by manager?" is "Yes"  
  And the answer to "More than 5 days?" is "Yes"  
  And the answer to "Approved by HR?" is "Yes"  
  Then these steps are done in this order: "Fill in leave form" → "Review request" → "Approve long leave" → "Deduct leave balance in HRIS" → "Confirm leave to employee"  
  And the process ends at "Leave approved"
- **AC-02** Given the process starts at "Need time off"  
  When the answer to "Approved by manager?" is "Yes"  
  And the answer to "More than 5 days?" is "Yes"  
  And the answer to "Approved by HR?" is "No"  
  Then these steps are done in this order: "Fill in leave form" → "Review request" → "Approve long leave" → "Notify employee: rejected by HR"  
  And the process ends at "Leave rejected"
- **AC-03** Given the process starts at "Need time off"  
  When the answer to "Approved by manager?" is "Yes"  
  And the answer to "More than 5 days?" is "No"  
  Then these steps are done in this order: "Fill in leave form" → "Review request" → "Deduct leave balance in HRIS" → "Confirm leave to employee"  
  And the process ends at "Leave approved"
- **AC-04** Given the process starts at "Need time off"  
  When the answer to "Approved by manager?" is "No"  
  Then these steps are done in this order: "Fill in leave form" → "Review request" → "Notify employee: rejected"  
  And the process ends at "Leave rejected"

## 11. Success metrics

- [?] Success metrics and their targets are to confirm.

## 12. Open questions

- **Q-01** [?] No condition is defined for these decisions: "More than 5 days?". What rule decides each one?
- **Q-02** [?] No form is defined for these User Tasks: "Fill in leave form", "Review request", "Approve long leave". Which information does each one collect?
- **Q-03** [?] Through which channel does "Notify employee: rejected" send its message, and to whom?
- **Q-04** [?] Through which channel does "Notify employee: rejected by HR" send its message, and to whom?
- **Q-05** [?] Which system does "Deduct leave balance in HRIS" use, and through which interface?
- **Q-06** [?] Through which channel does "Confirm leave to employee" send its message, and to whom?
- **Q-07** [?] No error path is modelled for these automatic steps: "Deduct leave balance in HRIS". What happens when one of them fails?
- **Q-08** [?] No deadline or timer is modelled. What happens when a step is not done in time?

## 13. Assumptions

- [?] Assumptions and dependencies are to confirm.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
