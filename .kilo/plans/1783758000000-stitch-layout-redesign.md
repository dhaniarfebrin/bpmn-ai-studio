# Plan: Google Stitch-inspired floating layout

## Goal
Restructure the top-level layout so the BPMN canvas + properties panel fills
the whole viewport edge-to-edge, with two floating overlays:
- **Prompt input** — bottom-center floating card (input + model selector +
  alert banners inside the same card).
- **LLM response panel** — top-left floating card, collapsible; auto-expands
  on new assistant message.
- **Settings icon** — top-right floating icon button (replaces top navbar).

Color palette unchanged (white/slate/indigo, per current Tailwind classes).

## Decisions (locked)
- **Response panel:** Collapsible, auto-open on new assistant message.
  Not draggable/resizable (keep it simple; fixed size + position).
- **Prompt card:** Single floating card that contains input + model selector
  + alert banners (error / render error / retry).
- **Navbar:** Removed. Settings becomes a floating icon in the top-right
  corner over the canvas. Logo/branding dropped (or moved into settings
  modal header — see out of scope).
- **Canvas + properties panel:** Full viewport under floating overlays. No
  layout changes inside `BpmnCanvas`; only the wrapper size changes.
- **Zoom controls (bottom-right of canvas):** Unchanged, sit under any
  floating card overlap zone. Prompt card is centered so no collision.

## Key facts (verified in code)
- `src/App.tsx` — top-level layout: `h-screen flex flex-col`, top `<nav>`
  (h-14) + `grid grid-cols-[30%_70%]` splitting `ChatWindow` and
  `BpmnCanvas`. Renders `SettingsModal` at the root.
- `src/features/chat/ChatWindow.tsx` — composes `ChatHeader`,
  `AlertBanners`, `ChatMessagesArea`, `ChatInputArea`, `LaneConversionModal`.
  Uses `useChatLogic()` for state.
- Chat sub-components under `src/features/chat/components/`:
  `ChatHeader.tsx`, `ChatMessagesArea.tsx`, `ChatInputArea.tsx`,
  `AlertBanners.tsx`, `LaneConversionModal.tsx`.
- `src/features/bpmn/BpmnCanvas.tsx` — self-contained: initializes bpmn-js
  modeler, mounts properties panel via `propertiesPanelRef`, owns its own
  zoom controls + reset modal. Layout inside the component doesn't need
  changes for this task.

## Design notes

1. **Where the redesign lives.** Only `App.tsx` and the top-level
   composition change substantially. `ChatWindow.tsx` is replaced (or
   deleted) — its children become directly composed inside two new floating
   containers.

2. **Floating overlay strategy.** Use `absolute`/`fixed` positioned wrappers
   over a full-bleed canvas. Root becomes:
   ```
   <div className="relative h-screen w-full bg-slate-50">
     <BpmnModelerProvider>
       <BpmnCanvas />                              // absolute inset-0
       <FloatingResponsePanel ... />              // absolute top-4 left-4
       <FloatingPromptCard ... />                 // absolute bottom-6 left-1/2 -translate-x-1/2
       <FloatingSettingsButton ... />             // absolute top-4 right-4
     </BpmnModelerProvider>
     <SettingsModal ... />
     <LaneConversionModal ... />                  // hoisted out of ChatWindow
   </div>
   ```
   `BpmnCanvas` no longer sits in a grid cell; wrap in a full-bleed
   `<div className="absolute inset-0">` OR set `BpmnCanvas` to `h-full
   w-full` and give parent `position: relative`.

3. **Response panel component.** Two visual states:
   - **Expanded:** `w-96` (~24rem) × `max-h-[70vh]`, rounded card with
     border/shadow, header showing "Assistant" + collapse button, body =
     current `ChatMessagesArea` scrollable list. `AlertBanners` NOT here
     (moved to prompt card per decision).
   - **Collapsed:** Small pill/badge with message count + expand icon,
     `~40px` height, still top-left. Click to expand.
   - **Auto-open trigger:** `useEffect` watching `state.messages.length` —
     when it increases and last role is `assistant`, set `expanded=true`.
   - Empty state (no messages): render collapsed pill only, or hide until
     first message. Recommend: hide until first message; nothing to show.

4. **Prompt card component.** Rounded card with shadow, `w-[min(720px,90vw)]`,
   `bottom-6`, `left-1/2 -translate-x-1/2`. Vertical stack inside:
   - Alert banners (`AlertBanners`) — only rendered if there's an active
     error/renderError.
   - Model selector row (small).
   - Textarea/input row + submit button.
   Reuse content from existing `ChatInputArea` + `AlertBanners`.
   Retain the `handleFocusInput`/`inputRef` behavior.

5. **Settings floating button.** Small `absolute top-4 right-4 z-10`
   ghost button with the `Settings` icon; onClick opens `SettingsModal`.
   Optional small brand mark (icon-only) in `top-4 left-4` UNDER the
   response panel; recommend skip it to stay minimal.

6. **Z-index layering.** Canvas (default 0), floating cards
   (`z-10`/`z-20`), modals (`z-50` from Radix). Ensure floating cards
   don't cover bpmn-js `.djs-palette`/`.djs-context-pad`. The palette is
   on left-middle by default; response panel is top-left so avoid vertical
   collision by placing panel with enough top offset. Verify manually.

7. **State/hook wiring.** `useChatLogic()` stays the source of truth. It
   currently returns `state` + `actions`. New composition calls the hook
   in `App.tsx` (or a small `FloatingChat` wrapper) and threads slices
   into the three floating components as props. `LaneConversionModal`
   needs to see `state.showLaneConversionModal` + related actions — hoist
   its render alongside `SettingsModal`.

8. **Removing/emptying `ChatWindow.tsx`.** Delete it, OR keep as a thin
   wrapper that owns `useChatLogic()` and renders the three floating
   pieces + modals; second option preserves the file boundary and keeps
   `App.tsx` tiny. Recommend: **rename to `FloatingChat.tsx`** (or keep as
   `ChatWindow.tsx` but rework internals) — thin owner of the chat state
   for all three overlays.

## Task list (ordered)

1. **New sub-components (floating shells).**
   - `src/features/chat/components/FloatingResponsePanel.tsx`:
     props: `messages`, `isLoading`, `messagesEndRef` (or inner ref);
     internal `expanded` state + collapse toggle; auto-expand effect on
     new assistant message. Renders `ChatMessagesArea` when expanded.
   - `src/features/chat/components/FloatingPromptCard.tsx`:
     props: all `ChatInputArea` props + banner props; internally renders
     `AlertBanners` (above) + inline model selector + input.

2. **Rework `ChatWindow.tsx`** (rename to `FloatingChat` or keep name):
   - Own `useChatLogic()` + refs.
   - Render `FloatingResponsePanel`, `FloatingPromptCard`, and
     `LaneConversionModal` at the same level (no shared flex column).
   - Remove `ChatHeader` (its content is folded into panel headers or
     dropped; retain `isConfigured` warning inside the prompt card as a
     small hint if not configured).

3. **Rework `App.tsx`.**
   - Drop the top `<nav>`.
   - Root becomes `relative h-screen w-full bg-slate-50`.
   - Render inside `BpmnModelerProvider`:
     - Full-bleed `<BpmnCanvas />` wrapper (`absolute inset-0`).
     - `<FloatingChat />` (or split-in-place using the new components).
     - `<FloatingSettingsButton onClick={() => setSettingsOpen(true)} />`.
   - Keep `<SettingsModal />` at root as before.

4. **New floating settings button.**
   - Simple inline in `App.tsx` OR
     `src/components/FloatingSettingsButton.tsx`. Ghost button with
     `Settings` icon, `absolute top-4 right-4 z-10`, subtle background so
     it's readable over any canvas color. Recommend inline in App.tsx to
     avoid an extra file.

5. **BpmnCanvas wrapper.**
   - Wrap in `<div className="absolute inset-0">` in `App.tsx`, or add
     `h-full w-full` sizing directly (whichever needs fewer changes to
     the component's internal size logic). Verify canvas + properties
     panel still fill correctly.

6. **Delete unused pieces.**
   - Remove `ChatHeader.tsx` if no longer referenced.
   - Remove old grid + navbar code from `App.tsx`.

7. **Verify + polish.**
   - `bun run dev` and check visually:
     - Canvas full-bleed, palette on left, zoom controls bottom-right,
       properties panel on right — all still work.
     - Prompt card bottom-center, doesn't cover zoom controls.
     - Response panel top-left, collapse/expand works, auto-open on new
       assistant reply.
     - Settings icon top-right opens `SettingsModal`.
     - `LaneConversionModal` still triggers correctly.
   - `bun run build` passes.

## Edge cases
- **Palette collision:** bpmn-js palette sits at left ~middle; response
  panel at top-left shouldn't overlap. If it does at small heights,
  either shift panel down or narrow palette top offset — decide during
  visual verification.
- **Very small viewport:** floating cards should not overflow. Use
  `max-w-[calc(100vw-2rem)]` for prompt card and
  `max-w-[calc(100vw-2rem)] max-h-[calc(100vh-8rem)]` for response
  panel.
- **Not configured yet:** current UX auto-opens `SettingsModal` when
  `!isConfigured`. Preserve. In redesign, the prompt card should still
  disable input when `!isConfigured`.
- **Long assistant response:** panel body scrolls; ensure `messagesEndRef`
  scroll-into-view still works when panel expands.
- **Auto-open loop:** effect must only trigger on last-message-role
  transition, not on every render. Track previous `messages.length` via
  ref to avoid re-expanding after user manually collapses (edge:
  new message arrives after collapse → still auto-expand; acceptable).

## Validation
- Build: `bun run build` clean.
- Lint: no NEW errors vs baseline.
- Manual scenarios:
  1. Fresh load → Settings modal opens; after save, canvas full-bleed,
     prompt card visible at bottom, response panel hidden (no messages).
  2. Type prompt → response arrives → response panel auto-expands with
     the assistant message.
  3. Collapse response panel → still see badge/pill; expand restores.
  4. Trigger `renderError` (e.g. bad command) → alert banner appears
     inside the prompt card.
  5. Open Settings via top-right icon → modal opens; Cancel restores.
  6. Reset diagram works from BpmnCanvas controls.
  7. Lane conversion modal still triggers on `replace_xml` with lanes.

## Out of scope
- Theming/dark-mode.
- Draggable / resizable floating cards.
- Message history persistence beyond current session.
- Redesign of `SettingsModal`, `LaneConversionModal`, `ResetConfirmModal`.
- Branding/logo placement in the new layout (dropped for now).
- Mobile/touch optimization.

## Implementation note
This plan requires source edits; switch to an implementation-capable agent
to execute it.
