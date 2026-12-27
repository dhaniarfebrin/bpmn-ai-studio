# Permit application: software requirements specification

## 1. Document information

- **Title:** Permit application: software requirements specification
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

- This document describes the requirements of the process "Permit application".
- An applicant files for a permit. The service counter checks the documents, a reviewer assesses the application, a decision table says whether the reviewer or the head of the office decides, and the applicant is told the answer. Example only, not a legal requirement.
- [?] Definitions, acronyms and references are to confirm.

## 3. Overall description

- [?] Product perspective: how this process fits the wider system landscape is to confirm.
- User class: Applicant
- User class: Service counter
- User class: Reviewer
- User class: Head of office
- [?] Operating environment (hosting, browsers, devices) is to confirm.
- [?] Constraints (policy, regulation, deadlines) are to confirm.
- [?] Assumptions and dependencies are to confirm.

## 4. Process journey

### 1. Need a permit

- **Type:** start event
- **Lane:** Applicant

- Next: 2. Fill in the application

### 2. Fill in the application

- **Type:** user task
- **Lane:** Applicant
- **Requirements:** FR-01

- **FR-01** The system shall let Applicant fill in the application.

- Next: 3. Check the documents

- **Open questions:** Q-01

### 3. Check the documents

- **Type:** user task
- **Lane:** Service counter
- **Requirements:** FR-02

- **FR-02** The system shall let Service counter check the documents.

- Next: 4. Documents complete?

- **Acceptance criteria:** AC-01, AC-02, AC-03, AC-04, AC-05

### 4. Documents complete?

- **Type:** exclusive gateway
- **Lane:** Service counter
- **Requirements:** FR-03, BR-01

- **FR-03** The system shall route the request by "Documents complete?".
- **BR-01** [?] Decision "Documents complete?": exactly one of these paths is taken. Yes leads to "Review the application"; No (default) leads to "Ask the applicant to complete the documents". The condition is not defined for: Yes.

- If "Yes": 5. Review the application
- If "No": 15. Ask the applicant to complete the documents

### 5. Review the application

- **Type:** user task
- **Lane:** Reviewer
- **Reached by:** From 4. Documents complete?, answer "Yes"
- **Requirements:** FR-04

- **FR-04** The system shall let Reviewer review the application.

- Next: 6. Recommendation?

### 6. Recommendation?

- **Type:** exclusive gateway
- **Lane:** Reviewer
- **Requirements:** FR-06, BR-02

- **FR-06** The system shall route the request by "Recommendation?".
- **BR-02** [?] Decision "Recommendation?": exactly one of these paths is taken. Approve leads to "Check who decides"; Refuse (default) leads to "Notify the applicant: refused". The condition is not defined for: Approve.

- If "Approve": 7. Check who decides
- If "Refuse": 13. Notify the applicant: refused

### 7. Check who decides

- **Type:** business rule task
- **Lane:** Reviewer
- **Reached by:** From 6. Recommendation?, answer "Approve"
- **Requirements:** FR-07

- **FR-07** The system shall evaluate the decision of the step "Check who decides" automatically.
- [?] Step "Check who decides" points to decision "reviewRoute", but no decision table is available.

- Next: 8. Who decides?

- **Open questions:** Q-06

### 8. Who decides?

- **Type:** exclusive gateway
- **Lane:** Reviewer
- **Requirements:** FR-09, BR-03

- **FR-09** The system shall route the request by "Who decides?".
- **BR-03** [?] Decision "Who decides?": exactly one of these paths is taken. Head must decide leads to "Decide on the application"; Reviewer can decide (default) leads to "Issue the permit and notify the applicant". The condition is not defined for: Head must decide.

- If "Head must decide": 9. Decide on the application
- If "Reviewer can decide": 11. Issue the permit and notify the applicant

### 9. Decide on the application

- **Type:** user task
- **Lane:** Head of office
- **Reached by:** From 8. Who decides?, answer "Head must decide"
- **Requirements:** FR-10

- **FR-10** The system shall let Head of office decide on the application.

- Next: 10. Approved by the head?

### 10. Approved by the head?

- **Type:** exclusive gateway
- **Lane:** Head of office
- **Requirements:** FR-12, BR-04

- **FR-12** The system shall route the request by "Approved by the head?".
- **BR-04** [?] Decision "Approved by the head?": exactly one of these paths is taken. Yes leads to "Issue the permit and notify the applicant"; No (default) leads to "Notify the applicant: refused". The condition is not defined for: Yes.

- If "Yes": 11. Issue the permit and notify the applicant
- If "No": 13. Notify the applicant: refused

### 11. Issue the permit and notify the applicant

- **Type:** send task
- **Lane:** Service counter
- **Reached by:** From 10. Approved by the head?, answer "Yes"
- **Requirements:** FR-11, INT-03

- **FR-11** The system shall send a message in the step "Issue the permit and notify the applicant".
- **INT-03** [?] The step "Issue the permit and notify the applicant" sends a message: the channel is to confirm.

- Next: 12. Permit issued

- **Open questions:** Q-03

### 12. Permit issued

- **Type:** end event
- **Lane:** Service counter

### 13. Notify the applicant: refused

- **Type:** send task
- **Lane:** Service counter
- **Reached by:** From 10. Approved by the head?, answer "No"
- **Requirements:** FR-08, INT-02

- **FR-08** The system shall send a message in the step "Notify the applicant: refused".
- **INT-02** [?] The step "Notify the applicant: refused" sends a message: the channel is to confirm.

- Next: 14. Application refused

- **Open questions:** Q-04

### 14. Application refused

- **Type:** end event
- **Lane:** Applicant

### 15. Ask the applicant to complete the documents

- **Type:** send task
- **Lane:** Service counter
- **Reached by:** From 4. Documents complete?, answer "No"
- **Requirements:** FR-05, INT-01

- **FR-05** The system shall send a message in the step "Ask the applicant to complete the documents".
- **INT-01** [?] The step "Ask the applicant to complete the documents" sends a message: the channel is to confirm.

- Next: 16. Application returned

- **Open questions:** Q-02

### 16. Application returned

- **Type:** end event
- **Lane:** Applicant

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

- **AC-01** Given the process starts at "Need a permit"  
  When the answer to "Documents complete?" is "Yes"  
  And the answer to "Recommendation?" is "Approve"  
  And the answer to "Who decides?" is "Head must decide"  
  And the answer to "Approved by the head?" is "Yes"  
  Then these steps are done in this order: "Fill in the application" → "Check the documents" → "Review the application" → "Check who decides" → "Decide on the application" → "Issue the permit and notify the applicant"  
  And the process ends at "Permit issued"
- **AC-02** Given the process starts at "Need a permit"  
  When the answer to "Documents complete?" is "Yes"  
  And the answer to "Recommendation?" is "Approve"  
  And the answer to "Who decides?" is "Head must decide"  
  And the answer to "Approved by the head?" is "No"  
  Then these steps are done in this order: "Fill in the application" → "Check the documents" → "Review the application" → "Check who decides" → "Decide on the application" → "Notify the applicant: refused"  
  And the process ends at "Application refused"
- **AC-03** Given the process starts at "Need a permit"  
  When the answer to "Documents complete?" is "Yes"  
  And the answer to "Recommendation?" is "Approve"  
  And the answer to "Who decides?" is "Reviewer can decide"  
  Then these steps are done in this order: "Fill in the application" → "Check the documents" → "Review the application" → "Check who decides" → "Issue the permit and notify the applicant"  
  And the process ends at "Permit issued"
- **AC-04** Given the process starts at "Need a permit"  
  When the answer to "Documents complete?" is "Yes"  
  And the answer to "Recommendation?" is "Refuse"  
  Then these steps are done in this order: "Fill in the application" → "Check the documents" → "Review the application" → "Notify the applicant: refused"  
  And the process ends at "Application refused"
- **AC-05** Given the process starts at "Need a permit"  
  When the answer to "Documents complete?" is "No"  
  Then these steps are done in this order: "Fill in the application" → "Check the documents" → "Ask the applicant to complete the documents"  
  And the process ends at "Application returned"

## 9. Traceability matrix

| Requirement | Element | Type | Lane | Element id |
| --- | --- | --- | --- | --- |
| FR-01 | Fill in the application | user task | Applicant | `t_apply` |
| FR-02 | Check the documents | user task | Service counter | `t_check` |
| FR-03 | Documents complete? | exclusive gateway | Service counter | `g_complete` |
| FR-04 | Review the application | user task | Reviewer | `t_review` |
| FR-05 | Ask the applicant to complete the documents | send task | Service counter | `t_incomplete` |
| FR-06 | Recommendation? | exclusive gateway | Reviewer | `g_rec` |
| FR-07 | Check who decides | business rule task | Reviewer | `t_route` |
| FR-08 | Notify the applicant: refused | send task | Service counter | `t_refuse` |
| FR-09 | Who decides? | exclusive gateway | Reviewer | `g_route` |
| FR-10 | Decide on the application | user task | Head of office | `t_head` |
| FR-11 | Issue the permit and notify the applicant | send task | Service counter | `t_issue` |
| FR-12 | Approved by the head? | exclusive gateway | Head of office | `g_head` |
| BR-01 | Documents complete? | exclusive gateway | Service counter | `g_complete` |
| BR-02 | Recommendation? | exclusive gateway | Reviewer | `g_rec` |
| BR-03 | Who decides? | exclusive gateway | Reviewer | `g_route` |
| BR-04 | Approved by the head? | exclusive gateway | Head of office | `g_head` |
| INT-01 | Ask the applicant to complete the documents | send task | Service counter | `t_incomplete` |
| INT-02 | Notify the applicant: refused | send task | Service counter | `t_refuse` |
| INT-03 | Issue the permit and notify the applicant | send task | Service counter | `t_issue` |

## 10. Engine notes

- No execution engine is chosen: the diagram is plain BPMN, so no implementation details are recorded.

## 11. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Fill in the application", "Check the documents", "Review the application", "Decide on the application". Which information does each one collect?
- **Q-02** [?] Through which channel does "Ask the applicant to complete the documents" send its message, and to whom?
- **Q-03** [?] Through which channel does "Issue the permit and notify the applicant" send its message, and to whom?
- **Q-04** [?] Through which channel does "Notify the applicant: refused" send its message, and to whom?
- **Q-05** [?] No deadline or timer is modelled. What happens when a step is not done in time?
- **Q-06** [?] Business rule task "Check who decides" points to the decision "reviewRoute", which does not exist. Which decision does it run?

## 12. Diagram

- The diagram of "Permit application" is included as a picture in the Word and PDF export.

## 13. Responsibility matrix (RACI)

| ID | Task | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Fill in the application | Applicant |  |  |  |
| `RACI-02` [?] | Check the documents | Service counter |  |  |  |
| `RACI-03` [?] | Review the application | Reviewer |  |  |  |
| `RACI-04` [?] | Ask the applicant to complete the documents | Service counter |  |  |  |
| `RACI-05` [?] | Check who decides | Reviewer |  |  |  |
| `RACI-06` [?] | Notify the applicant: refused | Service counter |  |  |  |
| `RACI-07` [?] | Decide on the application | Head of office |  |  |  |
| `RACI-08` [?] | Issue the permit and notify the applicant | Service counter |  |  |  |

- [?] "Fill in the application" has no Accountable person or role.
- [?] "Check the documents" has no Accountable person or role.
- [?] "Review the application" has no Accountable person or role.
- [?] "Ask the applicant to complete the documents" has no Accountable person or role.
- [?] "Check who decides" has no Accountable person or role.
- [?] "Notify the applicant: refused" has no Accountable person or role.
- [?] "Decide on the application" has no Accountable person or role.
- [?] "Issue the permit and notify the applicant" has no Accountable person or role.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
