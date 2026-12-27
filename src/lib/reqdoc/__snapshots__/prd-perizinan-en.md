# Permit application: product requirements

## 1. Document information

- **Title:** Permit application: product requirements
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

- An applicant files for a permit. The service counter checks the documents, a reviewer assesses the application, a decision table says whether the reviewer or the head of the office decides, and the applicant is told the answer. Example only, not a legal requirement.

## 3. Problem and goals

- [?] The problem this process solves and its goals are to confirm.

## 4. Users and roles

- Applicant
- Service counter
- Reviewer
- Head of office

## 5. Scope

- In scope: the 16 steps listed in Process flow.
- [?] Out of scope: what this process does not cover is to confirm.

## 6. User stories

- **US-01** As Applicant, I can fill in the application.
- **US-02** As Service counter, I can check the documents.
- **US-03** As Reviewer, I can review the application.
- **US-04** As Head of office, I can decide on the application.

## 7. Process flow

1. Applicant: Need a permit (start event)
2. Applicant: Fill in the application (user task)
3. Service counter: Check the documents (user task)
4. Service counter: Documents complete? (exclusive gateway)
5. Reviewer: Review the application (user task)
6. Service counter: Ask the applicant to complete the documents (send task)
7. Reviewer: Recommendation? (exclusive gateway)
8. Applicant: Application returned (end event)
9. Reviewer: Check who decides (business rule task)
10. Service counter: Notify the applicant: refused (send task)
11. Reviewer: Who decides? (exclusive gateway)
12. Applicant: Application refused (end event)
13. Head of office: Decide on the application (user task)
14. Service counter: Issue the permit and notify the applicant (send task)
15. Head of office: Approved by the head? (exclusive gateway)
16. Service counter: Permit issued (end event)

## 8. Business rules

- **BR-01** [?] Decision "Documents complete?": exactly one of these paths is taken. Yes leads to "Review the application"; No (default) leads to "Ask the applicant to complete the documents". The condition is not defined for: Yes.
- **BR-02** [?] Decision "Recommendation?": exactly one of these paths is taken. Approve leads to "Check who decides"; Refuse (default) leads to "Notify the applicant: refused". The condition is not defined for: Approve.
- **BR-03** [?] Decision "Who decides?": exactly one of these paths is taken. Head must decide leads to "Decide on the application"; Reviewer can decide (default) leads to "Issue the permit and notify the applicant". The condition is not defined for: Head must decide.
- **BR-04** [?] Decision "Approved by the head?": exactly one of these paths is taken. Yes leads to "Issue the permit and notify the applicant"; No (default) leads to "Notify the applicant: refused". The condition is not defined for: Yes.
- [?] Step "Check who decides" points to decision "reviewRoute", but no decision table is available.

## 9. Notifications and integrations

- **INT-01** [?] The step "Ask the applicant to complete the documents" sends a message: the channel is to confirm.
- **INT-02** [?] The step "Notify the applicant: refused" sends a message: the channel is to confirm.
- **INT-03** [?] The step "Issue the permit and notify the applicant" sends a message: the channel is to confirm.

## 10. Acceptance criteria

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

## 11. Success metrics

- [?] Success metrics and their targets are to confirm.

## 12. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Fill in the application", "Check the documents", "Review the application", "Decide on the application". Which information does each one collect?
- **Q-02** [?] Through which channel does "Ask the applicant to complete the documents" send its message, and to whom?
- **Q-03** [?] Through which channel does "Issue the permit and notify the applicant" send its message, and to whom?
- **Q-04** [?] Through which channel does "Notify the applicant: refused" send its message, and to whom?
- **Q-05** [?] No deadline or timer is modelled. What happens when a step is not done in time?
- **Q-06** [?] Business rule task "Check who decides" points to the decision "reviewRoute", which does not exist. Which decision does it run?

## 13. Assumptions

- [?] Assumptions and dependencies are to confirm.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
