# Leave request: software requirements specification

## 1. Document information

- **Title:** Leave request: software requirements specification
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

- This document describes the requirements of the process "Leave request".
- An employee files a leave request. The manager approves or rejects it. Leave of more than 5 days also needs HR approval, and then HR deducts the leave balance in the HRIS.
- [?] Definitions, acronyms and references are to confirm.

## 3. Overall description

- [?] Product perspective: how this process fits the wider system landscape is to confirm.
- User class: Employee
- User class: Manager
- User class: HR
- [?] Operating environment (hosting, browsers, devices) is to confirm.
- [?] Constraints (policy, regulation, deadlines) are to confirm.
- [?] Assumptions and dependencies are to confirm.

## 4. External interfaces

- **INT-01** [?] The step "Notify employee: rejected" sends a message: the channel is to confirm.
- **INT-02** [?] The automatic step "Deduct leave balance in HRIS" uses an external system: the system and its interface are to confirm.
- **INT-03** [?] The step "Confirm leave to employee" sends a message: the channel is to confirm.
- **INT-04** [?] The step "Notify employee: rejected by HR" sends a message: the channel is to confirm.

## 5. Functional requirements

- **FR-01** The system shall let Employee fill in leave form.
- **FR-02** The system shall let Manager review request.
- **FR-03** The system shall route the request by "Approved by manager?".
- **FR-04** The system shall route the request by "More than 5 days?".
- **FR-05** The system shall send a message in the step "Notify employee: rejected".
- **FR-06** The system shall let HR approve long leave.
- **FR-07** The system shall automatically deduct leave balance in HRIS.
- **FR-08** The system shall route the request by "Approved by HR?".
- **FR-09** The system shall send a message in the step "Confirm leave to employee".
- **FR-10** The system shall send a message in the step "Notify employee: rejected by HR".

## 6. Business rules

- **BR-01** [?] Decision "Approved by manager?": exactly one of these paths is taken. Yes leads to "More than 5 days?"; No (default) leads to "Notify employee: rejected". The condition is not defined for: Yes.
- **BR-02** [?] Decision "More than 5 days?": exactly one of these paths is taken. Yes leads to "Approve long leave"; No (default) leads to "Deduct leave balance in HRIS". The condition is not defined for: Yes.
- **BR-03** [?] Decision "Approved by HR?": exactly one of these paths is taken. Yes leads to "Deduct leave balance in HRIS"; No (default) leads to "Notify employee: rejected by HR". The condition is not defined for: Yes.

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

## 11. Traceability matrix

- **FR-01** Fill in leave form (Type: user task; Lane: Employee; Element id: t\_form)
- **FR-02** Review request (Type: user task; Lane: Manager; Element id: t\_review)
- **FR-03** Approved by manager? (Type: exclusive gateway; Lane: Manager; Element id: g\_ok)
- **FR-04** More than 5 days? (Type: exclusive gateway; Lane: Manager; Element id: g\_long)
- **FR-05** Notify employee: rejected (Type: send task; Lane: Manager; Element id: t\_reject\_mgr)
- **FR-06** Approve long leave (Type: user task; Lane: HR; Element id: t\_hr)
- **FR-07** Deduct leave balance in HRIS (Type: service task; Lane: HR; Element id: t\_deduct)
- **FR-08** Approved by HR? (Type: exclusive gateway; Lane: HR; Element id: g\_hr)
- **FR-09** Confirm leave to employee (Type: send task; Lane: HR; Element id: t\_confirm)
- **FR-10** Notify employee: rejected by HR (Type: send task; Lane: HR; Element id: t\_reject\_hr)
- **BR-01** Approved by manager? (Type: exclusive gateway; Lane: Manager; Element id: g\_ok)
- **BR-02** More than 5 days? (Type: exclusive gateway; Lane: Manager; Element id: g\_long)
- **BR-03** Approved by HR? (Type: exclusive gateway; Lane: HR; Element id: g\_hr)
- **INT-01** Notify employee: rejected (Type: send task; Lane: Manager; Element id: t\_reject\_mgr)
- **INT-02** Deduct leave balance in HRIS (Type: service task; Lane: HR; Element id: t\_deduct)
- **INT-03** Confirm leave to employee (Type: send task; Lane: HR; Element id: t\_confirm)
- **INT-04** Notify employee: rejected by HR (Type: send task; Lane: HR; Element id: t\_reject\_hr)

## 12. Engine notes

- No execution engine is chosen: the diagram is plain BPMN, so no implementation details are recorded.

## 13. Open questions

- **Q-01** [?] No condition is defined for these decisions: "More than 5 days?". What rule decides each one?
- **Q-02** [?] No form is defined for these User Tasks: "Fill in leave form", "Review request", "Approve long leave". Which information does each one collect?
- **Q-03** [?] Through which channel does "Notify employee: rejected" send its message, and to whom?
- **Q-04** [?] Through which channel does "Notify employee: rejected by HR" send its message, and to whom?
- **Q-05** [?] Which system does "Deduct leave balance in HRIS" use, and through which interface?
- **Q-06** [?] Through which channel does "Confirm leave to employee" send its message, and to whom?
- **Q-07** [?] No error path is modelled for these automatic steps: "Deduct leave balance in HRIS". What happens when one of them fails?
- **Q-08** [?] No deadline or timer is modelled. What happens when a step is not done in time?

## 14. Diagram

- The diagram of "Leave request" is included as a picture in the Word and PDF export.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
