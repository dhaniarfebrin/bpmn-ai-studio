# IT incident: product requirements

## 1. Document information

- **Title:** IT incident: product requirements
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

- A user reports an IT problem and the helpdesk triages it. Urgent problems go straight to an engineer. Others are solved with standard steps and escalate to an engineer if not solved within 4 hours.

## 3. Problem and goals

- [?] The problem this process solves and its goals are to confirm.

## 4. Users and roles

- User
- Helpdesk
- Engineer

## 5. Scope

- In scope: the 10 steps listed in Process flow.
- [?] Out of scope: what this process does not cover is to confirm.

## 6. User stories

- **US-01** As User, I can report the problem.
- **US-02** As Helpdesk, I can log and triage the ticket.
- **US-03** As Engineer, I can fix the problem.
- **US-04** As Helpdesk, I can solve with standard steps.
- **US-05** As Helpdesk, I can close the ticket.

## 7. Process flow

1. User: Problem noticed (start event)
2. User: Report the problem (user task)
3. Helpdesk: Log and triage the ticket (user task)
4. Helpdesk: Is it urgent? (exclusive gateway)
5. Engineer: Fix the problem (user task)
6. Helpdesk: Solve with standard steps (user task)
7. Helpdesk: Tell the user it is solved (send task)
8. Helpdesk: Not solved in 4 hours (boundary event)
9. Helpdesk: Close the ticket (user task)
10. User: Problem solved (end event)

## 8. Business rules

- **BR-01** [?] Decision "Is it urgent?": exactly one of these paths is taken. Yes leads to "Fix the problem"; No (default) leads to "Solve with standard steps". The condition is not defined for: Yes.

## 9. Notifications and integrations

- **INT-01** [?] The step "Tell the user it is solved" sends a message: the channel is to confirm.

## 10. Acceptance criteria

- **AC-01** Given the process starts at "Problem noticed"  
  When the answer to "Is it urgent?" is "Yes"  
  Then these steps are done in this order: "Report the problem" → "Log and triage the ticket" → "Fix the problem" → "Tell the user it is solved" → "Close the ticket"  
  And the process ends at "Problem solved"
- **AC-02** Given the process starts at "Problem noticed"  
  When the answer to "Is it urgent?" is "No"  
  Then these steps are done in this order: "Report the problem" → "Log and triage the ticket" → "Solve with standard steps" → "Tell the user it is solved" → "Close the ticket"  
  And the process ends at "Problem solved"

## 11. Success metrics

- [?] Success metrics and their targets are to confirm.

## 12. Open questions

- **Q-01** [?] No form is defined for these User Tasks: "Report the problem", "Log and triage the ticket", "Solve with standard steps", "Fix the problem", "Close the ticket". Which information does each one collect?
- **Q-02** [?] Through which channel does "Tell the user it is solved" send its message, and to whom?

## 13. Assumptions

- [?] Assumptions and dependencies are to confirm.

---

*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*
