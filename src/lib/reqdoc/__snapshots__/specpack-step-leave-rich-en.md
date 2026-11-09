---
element: "t_form"
type: "user task"
lane: "Employee"
requirements: ["FR-01", "UI-01", "DATA-01", "DATA-02", "DATA-03", "DATA-04", "DATA-05"]
next: ["Next: 3. Check leave entitlement"]
scenarios: []
questions: []
---
### 2. Fill in leave form

- **Type:** user task
- **Lane:** Employee
- **Requirements:** FR-01, UI-01, DATA-01, DATA-02, DATA-03, DATA-04, DATA-05

- **FR-01** The system shall let Employee fill in leave form.
- **UI-01** Screen "Leave request" for the step "Fill in leave form", completed by Employee.
  - About: Tell us when you will be away.

| Field | Type | Required | Validation | Shown when | Notes |
| --- | --- | --- | --- | --- | --- |
| Employee name | Short text | required | at least 2 characters; at most 80 characters |  |  |
| Leave type | Dropdown | required |  |  | options: Annual, Sick |
| Start date | Date | required | not before tomorrow |  |  |
| Days | Number | required | at least 1; at most 30 |  |  |
| Reason | Paragraph | optional |  | shown only when "Leave type" is "Annual" |  |


- Next: 3. Check leave entitlement
