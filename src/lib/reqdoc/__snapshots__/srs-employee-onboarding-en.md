# Employee onboarding: software requirements specification

## 1. Document information

- **Title:** Employee onboarding: software requirements specification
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

- This document describes the requirements of the process "Employee onboarding".
- After a job offer is accepted, HR prepares the contract. HR, IT and the manager then work in parallel on the desk, the laptop and the work plan. After the first-day orientation the manager checks in after 30 days.
- [?] Definitions, acronyms and references are to confirm.

## 3. Overall description

- [?] Product perspective: how this process fits the wider system landscape is to confirm.
- User class: HR
- User class: IT
- User class: Manager
- [?] Operating environment (hosting, browsers, devices) is to confirm.
- [?] Constraints (policy, regulation, deadlines) are to confirm.
- [?] Assumptions and dependencies are to confirm.

## 4. Process journey

### 1. Job offer accepted

- **Type:** start event
- **Lane:** HR

- Next: 2. Prepare contract and employee file

### 2. Prepare contract and employee file

- **Type:** user task
- **Lane:** HR
- **Requirements:** FR-01

- **FR-01** The system shall let HR prepare contract and employee file.

- Next: 3. (unnamed)

- **Open questions:** Q-01

### 3. (unnamed)

- **Type:** parallel gateway
- **Lane:** HR

- At the same time: 4. Arrange desk and access card
- At the same time: 10. Set up laptop and accounts
- At the same time: 11. Prepare the 30-day work plan

### 4. Arrange desk and access card

- **Type:** user task
- **Lane:** HR
- **Reached by:** In parallel, from 3. (unnamed)
- **Requirements:** FR-02

- **FR-02** The system shall let HR arrange desk and access card.

- Next: 5. Run first-day orientation

### 5. Run first-day orientation

- **Type:** user task
- **Lane:** HR
- **Requirements:** FR-05

- **FR-05** The system shall let HR run first-day orientation.

- Next: 6. Check in after 30 days

### 6. Check in after 30 days

- **Type:** user task
- **Lane:** Manager
- **Requirements:** FR-06

- **FR-06** The system shall let Manager check in after 30 days.

- Next: 7. Settled in well?

- **Acceptance criteria:** AC-01, AC-02

### 7. Settled in well?

- **Type:** exclusive gateway
- **Lane:** Manager
- **Requirements:** FR-07, BR-01

- **FR-07** The system shall route the request by "Settled in well?".
- **BR-01** [?] Decision "Settled in well?": exactly one of these paths is taken. Yes leads to "Onboarding completed"; No (default) leads to "Agree on extra support". The condition is not defined for: Yes.

- If "Yes": 8. Onboarding completed
- If "No": 9. Agree on extra support

### 8. Onboarding completed

- **Type:** end event
- **Lane:** Manager
- **Reached by:** From 7. Settled in well?, answer "Yes"

### 9. Agree on extra support

- **Type:** user task
- **Lane:** HR
- **Reached by:** From 7. Settled in well?, answer "No"
- **Requirements:** FR-08

- **FR-08** The system shall let HR agree on extra support.

- Next: joins 8. Onboarding completed

### 10. Set up laptop and accounts

- **Type:** user task
- **Lane:** IT
- **Reached by:** In parallel, from 3. (unnamed)
- **Requirements:** FR-03

- **FR-03** The system shall let IT set up laptop and accounts.

- Next: joins 5. Run first-day orientation

### 11. Prepare the 30-day work plan

- **Type:** user task
- **Lane:** Manager
- **Reached by:** In parallel, from 3. (unnamed)
- **Requirements:** FR-04

- **FR-04** The system shall let Manager prepare the 30-day work plan.

- Next: joins 5. Run first-day orientation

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

## 9. Traceability matrix

| Requirement | Element | Type | Lane | Element id |
| --- | --- | --- | --- | --- |
| FR-01 | Prepare contract and employee file | user task | HR | `t_contract` |
| FR-02 | Arrange desk and access card | user task | HR | `t_desk` |
| FR-03 | Set up laptop and accounts | user task | IT | `t_it` |
| FR-04 | Prepare the 30-day work plan | user task | Manager | `t_plan` |
| FR-05 | Run first-day orientation | user task | HR | `t_orient` |
| FR-06 | Check in after 30 days | user task | Manager | `t_checkin` |
| FR-07 | Settled in well? | exclusive gateway | Manager | `g_ok` |
| FR-08 | Agree on extra support | user task | HR | `t_support` |
| BR-01 | Settled in well? | exclusive gateway | Manager | `g_ok` |

## 10. Engine notes

- No execution engine is chosen: the diagram is plain BPMN, so no implementation details are recorded.

## 11. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Prepare contract and employee file", "Arrange desk and access card", "Set up laptop and accounts", "Prepare the 30-day work plan", "Run first-day orientation", +2 more. Which information does each one collect?
- **Q-02** [?] No deadline or timer is modelled. What happens when a step is not done in time?

## 12. Diagram

- The diagram of "Employee onboarding" is included as a picture in the Word and PDF export.

## 13. Responsibility matrix (RACI)

| ID | Task | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Prepare contract and employee file | HR |  |  |  |
| `RACI-02` [?] | Arrange desk and access card | HR |  |  |  |
| `RACI-03` [?] | Set up laptop and accounts | IT |  |  |  |
| `RACI-04` [?] | Prepare the 30-day work plan | Manager |  |  |  |
| `RACI-05` [?] | Run first-day orientation | HR |  |  |  |
| `RACI-06` [?] | Check in after 30 days | Manager |  |  |  |
| `RACI-07` [?] | Agree on extra support | HR |  |  |  |

- [?] "Prepare contract and employee file" has no Accountable person or role.
- [?] "Arrange desk and access card" has no Accountable person or role.
- [?] "Set up laptop and accounts" has no Accountable person or role.
- [?] "Prepare the 30-day work plan" has no Accountable person or role.
- [?] "Run first-day orientation" has no Accountable person or role.
- [?] "Check in after 30 days" has no Accountable person or role.
- [?] "Agree on extra support" has no Accountable person or role.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
