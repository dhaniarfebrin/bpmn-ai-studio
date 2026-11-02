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
- Goal: Employees ask for leave and get a recorded decision.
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

- **UI-01** Screen "Leave request" for the step "Fill in leave form", completed by Employee.
  - About: Tell us when you will be away.
  - Employee name: Short text, required; at least 2 characters; at most 80 characters.
  - Leave type: Dropdown, required; options: Annual, Sick.
  - Start date: Date, required; not before tomorrow.
  - Days: Number, required; at least 1; at most 30.
  - Reason: Paragraph, optional; shown only when "Leave type" is "Annual".
- **UI-02** Screen "Review leave request" for the step "Review request", completed by Manager.
  - Employee name: Shown from an earlier step (from the step "Fill in leave form").
  - Days: Shown from an earlier step (from the step "Fill in leave form").
  - Decision: Single choice, required; options: Approve, Reject.
  - Comment: Paragraph, optional; at most 500 characters.
- **UI-03** Screen "Approve long leave" for the step "Approve long leave", completed by HR.
  - HR decision: Dropdown, required; options: Approve, Reject.
  - Remarks: Paragraph, optional.
- **INT-01** The step "Notify employee: rejected" sends a message through Email.
- **INT-02** The step "Remind manager" sends a message through Email.
- **INT-03** The automatic step "Deduct leave balance in HRIS" uses the system HRIS.
- **INT-04** [?] The step "Confirm leave to employee" sends a message: the channel is to confirm.
- **INT-05** [?] The step "Notify employee: rejected by HR" sends a message: the channel is to confirm.
- **INT-06** [?] The step "Alert HR: balance not updated" sends a message: the channel is to confirm.

## 5. Functional requirements

- **FR-01** The system shall let Employee fill in leave form.
- **FR-02** The system shall evaluate the decision of the step "Check leave entitlement" automatically.
- **FR-03** The system shall let Manager review request.
- **FR-04** The system shall route the request by "Approved by manager?".
- **FR-05** The system shall route the request by "More than 5 days?".
- **FR-06** The system shall send a message in the step "Notify employee: rejected".
- **FR-07** The system shall send a message in the step "Remind manager".
- **FR-08** The system shall let HR approve long leave.
- **FR-09** The system shall automatically deduct leave balance in HRIS.
- **FR-10** The system shall route the request by "Approved by HR?".
- **FR-11** The system shall send a message in the step "Confirm leave to employee".
- **FR-12** The system shall send a message in the step "Notify employee: rejected by HR".
- **FR-13** The system shall send a message in the step "Alert HR: balance not updated".

## 6. Business rules

- **BR-01** Decision "Approved by manager?": exactly one of these paths is taken. Yes (managerDecision = approved) leads to "More than 5 days?"; No (default) leads to "Notify employee: rejected".
- **BR-02** Decision "More than 5 days?": exactly one of these paths is taken. Yes (days \> 5) leads to "Approve long leave"; No (default) leads to "Deduct leave balance in HRIS".
- **BR-03** [?] Decision "Approved by HR?": exactly one of these paths is taken. Yes leads to "Deduct leave balance in HRIS"; No (default) leads to "Notify employee: rejected by HR". The condition is not defined for: Yes.
- Decision table "Leave approval": exactly one rule can match. Inputs: Leave type, Days. Outputs: Route. It also needs: Days. Used by: Check leave entitlement.
- **BR-04** When Leave type: "annual"; Days: \<= 5, then Route: "manager".
- **BR-05** When Leave type: "annual"; Days: \> 5, then Route: "hr".
- **BR-06** When Leave type: "sick", then Route: "manager". Note: Sick leave needs no HR step..
- Step "Check leave entitlement" evaluates decision "Leave approval".

## 7. Data requirements

- **DATA-01** Employee name (employeeName): Text, required. Collected in: Fill in leave form. Validation: at least 2 characters; at most 80 characters. Shown in: Review request (value from Fill in leave form).
- **DATA-02** Leave type (leaveType): One choice from a list, required. Collected in: Fill in leave form. Options: Annual, Sick.
- **DATA-03** Start date (startDate): Date, required. Collected in: Fill in leave form. Validation: not before tomorrow.
- **DATA-04** Days (days): Number, required. Collected in: Fill in leave form. Validation: at least 1; at most 30. Shown in: Review request (value from Fill in leave form), Approve long leave (value from Fill in leave form).
- **DATA-05** Reason (reason): Text, optional. Collected in: Fill in leave form.
- **DATA-06** Decision (managerDecision): One choice from a list, required. Collected in: Review request. Options: Approve, Reject.
- **DATA-07** Comment (managerComment): Text, optional. Collected in: Review request. Validation: at most 500 characters.
- **DATA-08** HR decision (hrDecision): One choice from a list, required. Collected in: Approve long leave. Options: Approve, Reject.
- **DATA-09** Remarks (hrRemarks): Text, optional. Collected in: Approve long leave.

## 8. Events, timing and exceptions

- **EXC-01** The timer event "Manager silent for 2 days" on the step "Review request" does not interrupt the step. Time: P2D. Next step: "Remind manager".
- **EXC-02** The error event "HRIS update failed" on the step "Deduct leave balance in HRIS" interrupts the step. Code: HRIS\_UPDATE. Next step: "Alert HR: balance not updated".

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

## 11. Traceability matrix

- **FR-01** Fill in leave form (Type: user task; Lane: Employee; Element id: t\_form)
- **FR-02** Check leave entitlement (Type: business rule task; Lane: HR; Element id: t\_rules)
- **FR-03** Review request (Type: user task; Lane: Manager; Element id: t\_review)
- **FR-04** Approved by manager? (Type: exclusive gateway; Lane: Manager; Element id: g\_ok)
- **FR-05** More than 5 days? (Type: exclusive gateway; Lane: Manager; Element id: g\_long)
- **FR-06** Notify employee: rejected (Type: send task; Lane: Manager; Element id: t\_reject\_mgr)
- **FR-07** Remind manager (Type: send task; Lane: Manager; Element id: t\_remind)
- **FR-08** Approve long leave (Type: user task; Lane: HR; Element id: t\_hr)
- **FR-09** Deduct leave balance in HRIS (Type: service task; Lane: HR; Element id: t\_deduct)
- **FR-10** Approved by HR? (Type: exclusive gateway; Lane: HR; Element id: g\_hr)
- **FR-11** Confirm leave to employee (Type: send task; Lane: HR; Element id: t\_confirm)
- **FR-12** Notify employee: rejected by HR (Type: send task; Lane: HR; Element id: t\_reject\_hr)
- **FR-13** Alert HR: balance not updated (Type: send task; Lane: HR; Element id: t\_alert)
- **BR-01** Approved by manager? (Type: exclusive gateway; Lane: Manager; Element id: g\_ok)
- **BR-02** More than 5 days? (Type: exclusive gateway; Lane: Manager; Element id: g\_long)
- **BR-03** Approved by HR? (Type: exclusive gateway; Lane: HR; Element id: g\_hr)
- **UI-01** Fill in leave form (Type: user task; Lane: Employee; Element id: t\_form)
- **UI-02** Review request (Type: user task; Lane: Manager; Element id: t\_review)
- **UI-03** Approve long leave (Type: user task; Lane: HR; Element id: t\_hr)
- **INT-01** Notify employee: rejected (Type: send task; Lane: Manager; Element id: t\_reject\_mgr)
- **INT-02** Remind manager (Type: send task; Lane: Manager; Element id: t\_remind)
- **INT-03** Deduct leave balance in HRIS (Type: service task; Lane: HR; Element id: t\_deduct)
- **INT-04** Confirm leave to employee (Type: send task; Lane: HR; Element id: t\_confirm)
- **INT-05** Notify employee: rejected by HR (Type: send task; Lane: HR; Element id: t\_reject\_hr)
- **INT-06** Alert HR: balance not updated (Type: send task; Lane: HR; Element id: t\_alert)
- **EXC-01** Manager silent for 2 days (Type: boundary event; Lane: Manager; Element id: b\_wait)
- **EXC-02** HRIS update failed (Type: boundary event; Lane: HR; Element id: b\_fail)

## 12. Engine notes

- No execution engine is chosen: the diagram is plain BPMN, so no implementation details are recorded.

## 13. Open questions

- **Q-01** [?] Through which channel does "Notify employee: rejected by HR" send its message, and to whom?
- **Q-02** [?] Through which channel does "Alert HR: balance not updated" send its message, and to whom?
- **Q-03** [?] Through which channel does "Confirm leave to employee" send its message, and to whom?

## 14. Diagram

- The diagram of "Leave request" is included as a picture in the Word and PDF export.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
