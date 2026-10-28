# [Feature]: Sprint 1.5 - UI Polish & Layout Enhancement (Sleek Light Theme)

## System Context
**Role:** Expert React Frontend Developer with strong UI/UX skills.
**Project:** "BPMN AI Studio" - A pure client-side web app.
**Tech Stack:** React, Tailwind CSS, Shadcn UI, Lucide React.
**Design Goal:** A "stunning", modern SaaS-like interface (similar to Vercel/Linear). Light theme, clean typography, subtle shadows, and an Indigo accent.

## Overview
Before integrating the complex BPMN and AI logic, we need to upgrade the basic grid layout into a polished, professional "Studio" interface. 

---

## 🎨 Design Requirements

1. **Color Palette:**
   - Backgrounds: `bg-slate-50` (canvas/main), `bg-white` (panels/cards).
   - Borders: `border-slate-200`.
   - Text: `text-slate-900` (primary), `text-slate-500` (secondary).
   - Accent: `indigo-600` (for primary buttons/icons).

2. **Structure:**
   - **Top Navbar (Height: ~14 / 56px):** Fixed at the top. Contains the App Logo/Title (Left) and a Settings Button (Right).
   - **Main Content Area:** Takes the remaining height (`calc(100vh - 56px)`).
   - **Left Panel (Chat):** `30%` width. White background, right border. Needs a structured layout (Header, Scrollable Body, Fixed Input Area).
   - **Right Panel (Canvas):** `70%` width. Very light gray/slate background. Should feature a subtle dot-grid pattern to resemble a design canvas.

---

## 🏃‍♂️ Execution Tasks

### Task 1: Global UI Preparation
1. Ensure `lucide-react` is used for icons (e.g., `Sparkles`, `Settings`, `Send`, `Workflow`).
2. Add a custom CSS utility in `src/index.css` for the "dot-grid" pattern (this avoids messy inline Tailwind).
   ```css
   @layer utilities {
     .bg-dot-pattern {
       background-image: radial-gradient(circle, #cbd5e1 1px, transparent 1px);
       background-size: 24px 24px;
     }
   }
   ```

### Task 2: Refactor `App.tsx` (Add Navbar & Restructure)
Modify `src/App.tsx` to include a top navigation bar.
- **Navbar:** White background, bottom border (`border-b border-slate-200`), flexbox layout (items center, justify between), padding x-4.
  - Left: Logo icon (`Workflow` or `Sparkles` from Lucide) + "BPMN AI Studio" text (font-semibold).
  - Right: "Settings" button (using Shadcn `Button` variant "outline" or "ghost" with a `Settings` icon) that triggers the `SettingsModal`.
- **Main Grid:** Adjust the container below the Navbar to take the remaining height and use the `grid-cols-[30%_70%]` layout.

### Task 3: Polish `ChatWindow.tsx`
Transform the placeholder into a structured Chat interface.
- Add an outer container: `flex flex-col h-full bg-white`.
- **Header:** Sticky top area with text "AI Assistant" and a subtle bottom border.
- **Message Area:** A `flex-1 overflow-y-auto p-4` container. Add 2 dummy messages (one User, one AI) to visualize the styling.
  - *User message:* Light gray bubble, aligned right.
  - *AI message:* No bubble, left border indigo, aligned left.
- **Input Area:** Fixed at the bottom, padded. Add a dummy Shadcn `Input` field and a `Button` with a `Send` icon.

### Task 4: Polish `BpmnCanvas.tsx`
Transform the placeholder into a stunning canvas area.
- Add an outer container: `relative h-full w-full bg-slate-50 bg-dot-pattern overflow-hidden`.
- Keep a visual placeholder (e.g., a nice floating badge or centered text with an icon) indicating "Canvas Ready. Waiting for AI generation...".

---

## ✅ Acceptance Criteria
- [ ] Top Navbar exists with App Title and functional Settings button.
- [ ] Canvas area features the `bg-dot-pattern` visual.
- [ ] Chat panel has a clear header, scrollable message area (with dummy styling), and a fixed bottom input area.
- [ ] Overall aesthetic feels clean, modern, and utilizes the Slate/Indigo color palette.
- [ ] No layout breakage; scrollbars only appear inside the Chat message area.