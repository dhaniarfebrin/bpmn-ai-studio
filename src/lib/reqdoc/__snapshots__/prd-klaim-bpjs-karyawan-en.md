# Employee health-benefit claim: product requirements

## 1. Document information

- **Title:** Employee health-benefit claim: product requirements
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

- An employee submits a health claim with proof. HR checks the documents and sends the claim to the health insurer, then records the result and pays any remaining amount. Example only, not a legal requirement.

## 3. Problem and goals

- [?] The problem this process solves and its goals are to confirm.

## 4. Users and roles

- Employee (in Company)
- HR (in Company)
- Health insurer (in Health insurer)

## 5. Scope

- In scope: the 16 steps listed in Process flow.
- [?] Out of scope: what this process does not cover is to confirm.

## 6. User stories

- **US-01** As Employee, I can submit the claim with proof.
- **US-02** As HR, I can check the claim documents.
- **US-03** As HR, I can record the result and pay any remaining amount.

## 7. Process flow

1. Employee: Medical cost to claim (start event)
2. Health insurer: Claim received (start event, message)
3. Employee: Submit the claim with proof (user task)
4. Health insurer: Assess the claim and send the result (send task)
5. HR: Check the claim documents (user task)
6. Health insurer: Result sent (end event)
7. HR: Documents complete? (exclusive gateway)
8. HR: Send the claim to the health insurer (send task)
9. HR: Ask the employee to complete the claim (send task)
10. HR: Receive the insurer's result (receive task)
11. Employee: Claim returned (end event)
12. HR: Claim accepted? (exclusive gateway)
13. HR: Record the result and pay any remaining amount (user task)
14. HR: Notify the employee: not accepted (send task)
15. HR: Claim completed (end event)
16. Employee: Claim not accepted (end event)

## 8. Business rules

- **BR-01** [?] Decision "Documents complete?": exactly one of these paths is taken. Yes leads to "Send the claim to the health insurer"; No (default) leads to "Ask the employee to complete the claim". The condition is not defined for: Yes.
- **BR-02** [?] Decision "Claim accepted?": exactly one of these paths is taken. Yes leads to "Record the result and pay any remaining amount"; No (default) leads to "Notify the employee: not accepted". The condition is not defined for: Yes.

## 9. Notifications and integrations

- **INT-01** [?] The message event "Claim received" receives a message (its name is to confirm).
- **INT-02** [?] The step "Assess the claim and send the result" sends a message: the channel is to confirm.
- **INT-03** [?] The step "Send the claim to the health insurer" sends a message: the channel is to confirm.
- **INT-04** [?] The step "Ask the employee to complete the claim" sends a message: the channel is to confirm.
- **INT-05** [?] The step "Receive the insurer's result" waits for a message: the channel is to confirm.
- **INT-06** [?] The step "Notify the employee: not accepted" sends a message: the channel is to confirm.
- **INT-07** "Send the claim to the health insurer" (Company) sends the message "Claim" to "Claim received" (Health insurer).
- **INT-08** "Assess the claim and send the result" (Health insurer) sends the message "Result" to "Receive the insurer's result" (Company).

## 10. Acceptance criteria

- **AC-01** Given the process starts at "Medical cost to claim"  
  When the answer to "Documents complete?" is "Yes"  
  And the answer to "Claim accepted?" is "Yes"  
  Then these steps are done in this order: "Submit the claim with proof" → "Check the claim documents" → "Send the claim to the health insurer" → "Receive the insurer's result" → "Record the result and pay any remaining amount"  
  And the process ends at "Claim completed"
- **AC-02** Given the process starts at "Medical cost to claim"  
  When the answer to "Documents complete?" is "Yes"  
  And the answer to "Claim accepted?" is "No"  
  Then these steps are done in this order: "Submit the claim with proof" → "Check the claim documents" → "Send the claim to the health insurer" → "Receive the insurer's result" → "Notify the employee: not accepted"  
  And the process ends at "Claim not accepted"
- **AC-03** Given the process starts at "Medical cost to claim"  
  When the answer to "Documents complete?" is "No"  
  Then these steps are done in this order: "Submit the claim with proof" → "Check the claim documents" → "Ask the employee to complete the claim"  
  And the process ends at "Claim returned"
- **AC-04** Given the process starts at "Claim received"  
  When the process runs straight through, without a decision  
  Then these steps are done in this order: "Assess the claim and send the result"  
  And the process ends at "Result sent"

## 11. Success metrics

- [?] Success metrics and their targets are to confirm.

## 12. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Submit the claim with proof", "Check the claim documents", "Record the result and pay any remaining amount". Which information does each one collect?
- **Q-02** [?] Through which channel does "Ask the employee to complete the claim" send its message, and to whom?
- **Q-03** [?] Through which channel does "Send the claim to the health insurer" send its message, and to whom?
- **Q-04** [?] Through which channel does "Notify the employee: not accepted" send its message, and to whom?
- **Q-05** [?] Through which channel does "Assess the claim and send the result" send its message, and to whom?
- **Q-06** [?] No deadline or timer is modelled. What happens when a step is not done in time?

## 13. Assumptions

- [?] Assumptions and dependencies are to confirm.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
