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

## 4. External interfaces

- Nothing is modelled for this section yet.

## 5. Functional requirements

- **FR-01** The system shall let HR prepare contract and employee file.
- **FR-02** The system shall let HR arrange desk and access card.
- **FR-03** The system shall let IT set up laptop and accounts.
- **FR-04** The system shall let Manager prepare the 30-day work plan.
- **FR-05** The system shall let HR run first-day orientation.
- **FR-06** The system shall let Manager check in after 30 days.
- **FR-07** The system shall route the request by "Settled in well?".
- **FR-08** The system shall let HR agree on extra support.

## 6. Business rules

- **BR-01** [?] Decision "Settled in well?": exactly one of these paths is taken. Yes leads to "Onboarding completed"; No (default) leads to "Agree on extra support". The condition is not defined for: Yes.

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

## 11. Traceability matrix

- **FR-01** Prepare contract and employee file (Type: user task; Lane: HR; Element id: t\_contract)
- **FR-02** Arrange desk and access card (Type: user task; Lane: HR; Element id: t\_desk)
- **FR-03** Set up laptop and accounts (Type: user task; Lane: IT; Element id: t\_it)
- **FR-04** Prepare the 30-day work plan (Type: user task; Lane: Manager; Element id: t\_plan)
- **FR-05** Run first-day orientation (Type: user task; Lane: HR; Element id: t\_orient)
- **FR-06** Check in after 30 days (Type: user task; Lane: Manager; Element id: t\_checkin)
- **FR-07** Settled in well? (Type: exclusive gateway; Lane: Manager; Element id: g\_ok)
- **FR-08** Agree on extra support (Type: user task; Lane: HR; Element id: t\_support)
- **BR-01** Settled in well? (Type: exclusive gateway; Lane: Manager; Element id: g\_ok)

## 12. Engine notes

- No execution engine is chosen: the diagram is plain BPMN, so no implementation details are recorded.

## 13. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Prepare contract and employee file", "Arrange desk and access card", "Set up laptop and accounts", "Prepare the 30-day work plan", "Run first-day orientation", +2 more. Which information does each one collect?
- **Q-02** [?] No deadline or timer is modelled. What happens when a step is not done in time?

## 14. Diagram

- The diagram of "Employee onboarding" is included as a picture in the Word and PDF export.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
