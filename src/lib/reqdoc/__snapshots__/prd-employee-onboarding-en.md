# Employee onboarding: product requirements

## 1. Document information

- **Title:** Employee onboarding: product requirements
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

- After a job offer is accepted, HR prepares the contract. HR, IT and the manager then work in parallel on the desk, the laptop and the work plan. After the first-day orientation the manager checks in after 30 days.

## 3. Problem and goals

- [?] The problem this process solves and its goals are to confirm.

## 4. Users and roles

- HR
- IT
- Manager

## 5. Scope

- In scope: the 12 steps listed in Process flow.
- [?] Out of scope: what this process does not cover is to confirm.

## 6. User stories

- **US-01** As HR, I can prepare contract and employee file.
- **US-02** As HR, I can arrange desk and access card.
- **US-03** As IT, I can set up laptop and accounts.
- **US-04** As Manager, I can prepare the 30-day work plan.
- **US-05** As HR, I can run first-day orientation.
- **US-06** As Manager, I can check in after 30 days.
- **US-07** As HR, I can agree on extra support.

## 7. Process flow

1. HR: Job offer accepted (start event)
2. HR: Prepare contract and employee file (user task)
3. HR: (unnamed) (parallel gateway)
4. HR: Arrange desk and access card (user task)
5. IT: Set up laptop and accounts (user task)
6. Manager: Prepare the 30-day work plan (user task)
7. HR: Run first-day orientation (user task)
8. Manager: Check in after 30 days (user task)
9. Manager: Settled in well? (exclusive gateway)
10. Manager: Onboarding completed (end event)
11. HR: Agree on extra support (user task)

## 8. Business rules

- **BR-01** [?] Decision "Settled in well?": exactly one of these paths is taken. Yes leads to "Onboarding completed"; No (default) leads to "Agree on extra support". The condition is not defined for: Yes.

## 9. Notifications and integrations

- Nothing is modelled for this section yet.

## 10. Acceptance criteria

- **AC-01** Given the process starts at "Job offer accepted"  
  When the answer to "Settled in well?" is "Yes"  
  Then these steps are done in this order: "Prepare contract and employee file" → "Arrange desk and access card" → "Set up laptop and accounts" → "Prepare the 30-day work plan" → "Run first-day orientation" → "Check in after 30 days"  
  And some of these steps can run at the same time  
  And the process ends at "Onboarding completed"
- **AC-02** Given the process starts at "Job offer accepted"  
  When the answer to "Settled in well?" is "No"  
  Then these steps are done in this order: "Prepare contract and employee file" → "Arrange desk and access card" → "Set up laptop and accounts" → "Prepare the 30-day work plan" → "Run first-day orientation" → "Check in after 30 days" → "Agree on extra support"  
  And some of these steps can run at the same time  
  And the process ends at "Onboarding completed"

## 11. Success metrics

- [?] Success metrics and their targets are to confirm.

## 12. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Prepare contract and employee file", "Arrange desk and access card", "Set up laptop and accounts", "Prepare the 30-day work plan", "Run first-day orientation", +2 more. Which information does each one collect?
- **Q-02** [?] No deadline or timer is modelled. What happens when a step is not done in time?

## 13. Assumptions

- [?] Assumptions and dependencies are to confirm.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
