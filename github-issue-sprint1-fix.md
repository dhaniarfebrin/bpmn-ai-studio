# [Bug]: Fix Sprint 1 Implementation (Layout & Component Scaffolding)

## System Context
**Role:** You are an Expert React Frontend Developer.
**Project:** "BPMN AI Studio" - A pure client-side web app to generate and edit BPMN 2.0 diagrams via AI.
**Tech Stack:** Bun, Vite, React, TypeScript, Tailwind CSS.

## Issue Description
The initial Sprint 1 implementation has two minor issues that need to be corrected before we proceed to Sprint 2:
1. **Layout Violation:** `App.tsx` is currently using Flexbox for its main layout instead of the explicitly requested CSS Grid (`grid-cols-[30%_70%]`).
2. **Missing Exports:** The feature component files (`ChatWindow.tsx` and `BpmnCanvas.tsx`) were created as empty files. Importing empty files in `App.tsx` causes React to throw an error because there are no default or named exports.

---

## 🏃‍♂️ TASK 1: Fix App.tsx Layout (CSS Grid)
Modify the `src/App.tsx` file to strictly use Tailwind CSS Grid for the 2-column layout.

**Requirements:**
- Keep existing imports and Zustand state logic exactly as they are.
- Change the main wrapper `div` inside the `return` statement.
- Use `grid` and `grid-cols-[30%_70%]` to achieve the layout.
- Ensure the parent container takes up the full screen height (`h-screen`).
- Remove the `w-[30%]` and `w-[70%]` classes from the child columns, as the Grid parent will now handle the sizing automatically.

## 🏃‍♂️ TASK 2: Create Valid React Placeholders
We need to populate the empty feature files with valid React components so the application compiles successfully.

**Requirements for `src/features/chat/ChatWindow.tsx`:**
- Create and export a named functional component `ChatWindow`.
- Return a simple `div` that takes up full height (`h-full`).
- Add centered placeholder text (e.g., "Chat Area Placeholder").

**Requirements for `src/features/bpmn/BpmnCanvas.tsx`:**
- Create and export a named functional component `BpmnCanvas`.
- Return a simple `div` that takes up full height (`h-full`).
- Add a dashed border and centered placeholder text (e.g., "Canvas Area Placeholder").

---

## ✅ ACCEPTANCE CRITERIA
- [ ] `App.tsx` uses `grid grid-cols-[30%_70%]` instead of Flexbox.
- [ ] `ChatWindow.tsx` exports a valid React component.
- [ ] `BpmnCanvas.tsx` exports a valid React component.
- [ ] `bun run dev` runs without any import or module compilation errors.
