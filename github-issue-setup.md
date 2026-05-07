# [Feature]: Initialize BPMN AI Studio Project (Pure Frontend)

## System Context
**Role:** You are an Expert React Frontend Developer.
**Project:** "BPMN AI Studio" - A pure client-side web app to generate and edit BPMN 2.0 diagrams via AI.
**Tech Stack:** Bun, Vite, React, TypeScript, Tailwind CSS, Shadcn/UI, Zustand, bpmn-js, Vercel AI SDK (`ai`), `lucide-react`.

### 🚨 STRICT RULES
1. **PURE FRONTEND ONLY:** DO NOT create any Node.js backend, Express, or Next.js API routes.
2. **BROWSER ONLY:** All LLM requests must be fetched directly from the browser.
3. **STORAGE:** Use `localStorage` via Zustand persist middleware to save the API Key.
4. **PERFORMANCE:** We use `bun` as the package manager. Always use `bun add` / `bunx`.

---

## 🏃‍♂️ TASK 1: Scaffolding & Initialization
Execute the following commands sequentially in your terminal to set up the foundation:

```bash
# 1. Initialize Vite project with Bun
bun create vite bpmn-ai-studio --template react-ts
cd bpmn-ai-studio
bun install

# 2. Install Tailwind CSS & standard dependencies
bun add -D tailwindcss postcss autoprefixer @types/node
bunx tailwindcss init -p

# 3. Install core libraries
bun add zustand bpmn-js ai lucide-react
```

### 1.1 Configure Tailwind (`tailwind.config.js`)
Overwrite the generated `tailwind.config.js` with:
```javascript
/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {},
  },
  plugins: [],
}
```

### 1.2 Configure CSS (`src/index.css`)
Overwrite `src/index.css` with exactly this:
```css
@tailwind base;
@tailwind components;
@tailwind utilities;

html, body, #root {
  height: 100%;
  margin: 0;
}
```

### 1.3 Configure Path Aliases for Shadcn
**Update `vite.config.ts`:**
```typescript
import path from "path"
import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})
```

**Update `tsconfig.json` (inside `compilerOptions`):**
```json
    "baseUrl": ".",
    "paths": {
      "@/*": [
        "./src/*"
      ]
    }
```

### 1.4 Install Shadcn UI
Run the following inside the `bpmn-ai-studio` folder:
```bash
bunx shadcn-ui@latest init -y
bunx shadcn-ui@latest add dialog input button
```

---

## 🏃‍♂️ TASK 2: Folder Structure & State Management

### 2.1 Create Folders
Create the following empty files to prepare our architecture:
- `src/store/useAppStore.ts`
- `src/components/SettingsModal.tsx`
- `src/features/chat/ChatWindow.tsx`
- `src/features/bpmn/BpmnCanvas.tsx`
- `src/lib/skill.ts`

### 2.2 Global State (Zustand)
Write `src/store/useAppStore.ts`:
```typescript
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface AppState {
  apiKey: string;
  isConfigured: boolean;
  setApiKey: (key: string) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      apiKey: '',
      isConfigured: false,
      setApiKey: (key: string) => set({ apiKey: key, isConfigured: !!key }),
    }),
    {
      name: 'bpmn-ai-storage',
    }
  )
);
```

---

## 🏃‍♂️ TASK 3: Layout & Settings Modal

### 3.1 Settings Modal (`src/components/SettingsModal.tsx`)
Create a modal using Shadcn UI `Dialog`, `Input`, and `Button` to ask the user for their LLM API Key and save it using `useAppStore`.

### 3.2 Main Layout (`src/App.tsx`)
Create a 2-column layout using Tailwind:
- **Left Column (30%):** Placeholder for ChatWindow. Has a right border.
- **Right Column (70%):** Placeholder for BpmnCanvas. Light gray background.
- Trigger `SettingsModal` to open automatically if `!isConfigured` from the store.

---

## ✅ ACCEPTANCE CRITERIA
- [ ] Project runs locally using `bun run dev` without errors.
- [ ] Tailwind utility classes work.
- [ ] Shadcn components render correctly.
- [ ] Entering an API key in the modal saves it to `localStorage` (verify in DevTools).
- [ ] App displays a 30/70 split screen.

**Instruction for the AI Model:** Reply with "✅ Setup complete. The UI is ready for the BPMN Modeler and AI Chat integrations." once you have finished these tasks.
