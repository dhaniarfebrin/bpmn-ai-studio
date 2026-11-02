# Customer complaint: product requirements

## 1. Document information

- **Title:** Customer complaint: product requirements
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

- Customer service logs a complaint and tries to solve it on the spot. Otherwise a supervisor investigates, Operations corrects the problem when the complaint is valid, and the customer is told the outcome.

## 3. Problem and goals

- [?] The problem this process solves and its goals are to confirm.

## 4. Users and roles

- Customer service
- Supervisor
- Operations

## 5. Scope

- In scope: the 10 steps listed in Process flow.
- [?] Out of scope: what this process does not cover is to confirm.

## 6. User stories

- **US-01** As Customer service, I can log the complaint.
- **US-02** As Customer service, I can solve it with the customer.
- **US-03** As Supervisor, I can investigate the complaint.
- **US-04** As Customer service, I can close the ticket.
- **US-05** As Operations, I can correct the problem.

## 7. Process flow

1. Customer service: Complaint received (start event)
2. Customer service: Log the complaint (user task)
3. Customer service: Can it be solved on the spot? (exclusive gateway)
4. Customer service: Solve it with the customer (user task)
5. Supervisor: Investigate the complaint (user task)
6. Customer service: Close the ticket (user task)
7. Supervisor: Is the complaint valid? (exclusive gateway)
8. Customer service: Complaint closed (end event)
9. Operations: Correct the problem (user task)
10. Customer service: Tell the customer the outcome (send task)

## 8. Business rules

- **BR-01** [?] Decision "Can it be solved on the spot?": exactly one of these paths is taken. Yes leads to "Solve it with the customer"; No (default) leads to "Investigate the complaint". The condition is not defined for: Yes.
- **BR-02** [?] Decision "Is the complaint valid?": exactly one of these paths is taken. Yes leads to "Correct the problem"; No (default) leads to "Tell the customer the outcome". The condition is not defined for: Yes.

## 9. Notifications and integrations

- **INT-01** [?] The step "Tell the customer the outcome" sends a message: the channel is to confirm.

## 10. Acceptance criteria

- **AC-01** Given the process starts at "Complaint received"  
  When the answer to "Can it be solved on the spot?" is "Yes"  
  Then these steps are done in this order: "Log the complaint" → "Solve it with the customer" → "Close the ticket"  
  And the process ends at "Complaint closed"
- **AC-02** Given the process starts at "Complaint received"  
  When the answer to "Can it be solved on the spot?" is "No"  
  And the answer to "Is the complaint valid?" is "Yes"  
  Then these steps are done in this order: "Log the complaint" → "Investigate the complaint" → "Correct the problem" → "Tell the customer the outcome" → "Close the ticket"  
  And the process ends at "Complaint closed"
- **AC-03** Given the process starts at "Complaint received"  
  When the answer to "Can it be solved on the spot?" is "No"  
  And the answer to "Is the complaint valid?" is "No"  
  Then these steps are done in this order: "Log the complaint" → "Investigate the complaint" → "Tell the customer the outcome" → "Close the ticket"  
  And the process ends at "Complaint closed"

## 11. Success metrics

- [?] Success metrics and their targets are to confirm.

## 12. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Log the complaint", "Solve it with the customer", "Investigate the complaint", "Correct the problem", "Close the ticket". Which information does each one collect?
- **Q-02** [?] Through which channel does "Tell the customer the outcome" send its message, and to whom?
- **Q-03** [?] No deadline or timer is modelled. What happens when a step is not done in time?

## 13. Assumptions

- [?] Assumptions and dependencies are to confirm.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
