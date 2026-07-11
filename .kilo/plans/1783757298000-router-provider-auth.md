# Plan: Add custom OpenAI-compatible router as a new provider

## Goal
Add a 4th provider ("router") that authenticates against a user-supplied
OpenAI-compatible proxy (custom baseURL + API key). Existing OpenAI/Anthropic/
Gemini paths stay untouched. Model list is user-managed (manual entries in
Settings, no auto-fetch), stored per-router in localStorage via Zustand
persist, and appears in the chat model dropdown when provider === 'router'.

## Decisions (locked)
- **Router type:** Custom OpenAI-compatible proxy (not OpenRouter). LLM
  requests go through `@ai-sdk/openai` with a custom `baseURL`.
- **Scope:** Additive — router is a new `ProviderId = 'router'` alongside
  `openai | anthropic | gemini`. Existing providers unchanged.
- **Provider naming:** `id: 'router'`, `name: 'Custom Router'`.
- **Storage:** Router-specific fields in `AppState`:
  - `routerBaseUrl: string`
  - `routerModels: ModelOption[]` (manual, user-managed)
  - Reuse existing `apiKey` for router's key when `provider === 'router'`.
  - Zustand `persist` already writes to localStorage — no new storage layer.
- **Model listing:** Manual only. No `fetchAvailableModels` call for router.
  Chat dropdown reads `routerModels` directly when provider is router.
- **Settings UI:** List widget with per-row Add/Remove buttons (input for
  model `id`, optional `label`) shown only when `selectedProvider === 'router'`.
  Also shows the `Base URL` input (only for router).
- **Transport:** `router` branch in `llmTransport.ts` uses
  `createOpenAI({ apiKey, baseURL: routerBaseUrl })`.

## Key facts (verified in code)
- `src/store/useAppStore.ts` — flat state: `provider`, `apiKey`,
  `isConfigured`, `availableModels`. Persisted with key `bpmn-ai-storage`.
- `src/lib/providers/index.ts` — registry + `getProviderList()`; add router
  there.
- `src/lib/providers/openai.ts` — adapter is just `{ id, name, defaultModel }`;
  add `src/lib/providers/router.ts` with `defaultModel: ''` (no baked default;
  user picks from their own list).
- `src/lib/providers/types.ts` — `ProviderId` union; extend to include
  `'router'`.
- `src/lib/llmTransport.ts` — has `if (provider === 'openai') { createOpenAI(...) }`;
  add router branch that also uses `createOpenAI({ apiKey, baseURL })`.
- `src/lib/providerModels.ts` — `fetchAvailableModels` switch; add `router`
  case that short-circuits (returns whatever is stored, or throws "manual only").
  `fallbackModels.router = []`.
- `src/components/SettingsModal.tsx` — currently one dropdown + apiKey +
  auto-fetches models. Needs conditional UI when router selected: hide the
  "Fetching Models…" spinner path, show baseURL input + model list editor.
- `src/features/chat/hooks/useChatLogic.ts` — reads
  `useAppStore((s) => s.availableModels)` and `fallbackModels[provider]`.
  Needs to prefer `routerModels` when `provider === 'router'`.

## Design notes

1. **`isConfigured` semantics.** Currently
   `isConfigured = !!(key && provider)`. For router, must also require
   `routerBaseUrl`. Change `setApiKey` (or add `syncConfigured`) to compute
   `isConfigured` based on provider:
   - `router`: `!!(apiKey && routerBaseUrl)`
   - others: unchanged.
   Also recompute when `routerBaseUrl` or `provider` changes.

2. **`defaultModel` for router.** Empty string. `useChatLogic` already falls
   back to `selectedModel.trim() || defaultModel`. When router has no models
   and user hasn't typed, `modelToUse` becomes `''` — `createOpenAI(...)('')`
   will fail at the proxy. Guard `onSubmit`: if `provider === 'router' &&
   !modelToUse`, set a friendly `renderError` ("Pilih model dulu di dropdown")
   and return early.

3. **Model list editor UI (Settings).** Only render when
   `selectedProvider === 'router'`.
   - Base URL input (required, placeholder `https://proxy.example.com/v1`).
   - Model list: array of `{ id, label? }` in local component state;
     each row = two inputs (id required, label optional) + trash button;
     "+ Add model" button below.
   - Save writes `routerBaseUrl`, `apiKey`, and `routerModels` to store.
   - Skip the `fetchAvailableModels(...)` call in the router branch;
     `setAvailableModels` is not used for router (chat reads `routerModels`).

4. **Chat model dropdown resolution.** In `useChatLogic`:
   ```ts
   const availableModels = useMemo(() => {
     if (provider === 'router') return routerModels;
     return storedModels.length > 0 ? storedModels : fallbackModels[provider];
   }, [provider, storedModels, routerModels]);
   ```
   Add `routerModels` to store selectors.

5. **Router adapter.** New file `src/lib/providers/router.ts`:
   ```ts
   export const routerAdapter: ProviderAdapter = {
     id: 'router',
     name: 'Custom Router',
     defaultModel: '',
   };
   ```
   Register in `providers/index.ts`. Add `{ id: 'router', name: 'Custom Router' }`
   to `getProviderList()`.

6. **Transport branch.**
   ```ts
   } else if (provider === 'router') {
     const { routerBaseUrl } = useAppStore.getState();
     if (!routerBaseUrl) throw new Error('Router baseURL is required.');
     const client = createOpenAI({ apiKey, baseURL: routerBaseUrl });
     modelInstance = client(modelToUse);
   }
   ```
   Note: `modelToUse` is passed in; error out earlier if empty.

7. **Persistence migration.** Existing users have persisted state without
   `routerBaseUrl` / `routerModels`. Zustand `persist` merges partial state,
   so new fields default via the store initializer. No `version` bump needed
   because `ProviderId` union widening is backward-compatible (existing
   `provider` values still valid).

## Task list (ordered)

1. **Extend `ProviderId` + adapter.**
   - `src/lib/providers/types.ts`: `ProviderId = 'openai' | 'anthropic' | 'gemini' | 'router'`.
   - `src/lib/providers/router.ts` (new): export `routerAdapter`.
   - `src/lib/providers/index.ts`: register in `providerRegistry` and add
     `{ id: 'router', name: 'Custom Router' }` to `getProviderList()`.

2. **Store: router fields + isConfigured logic.**
   - `src/store/useAppStore.ts`: add
     `routerBaseUrl: string` (default `''`),
     `routerModels: ModelOption[]` (default `[]`),
     `setRouterBaseUrl(url)`,
     `setRouterModels(models)`.
   - Recompute `isConfigured` in `setApiKey`, `setProvider`, `setRouterBaseUrl`
     so router requires both `apiKey && routerBaseUrl`; others just `apiKey`.
     Consider a small helper `computeConfigured(state, patch)` used by all
     three setters.

3. **Transport router branch.**
   - `src/lib/llmTransport.ts`: after Gemini branch, add router branch:
     read `routerBaseUrl` from store; throw if empty; use
     `createOpenAI({ apiKey, baseURL: routerBaseUrl })`.
   - Early-return / throw a clear error if `modelToUse` is empty for router.

4. **Model catalog: router no-op.**
   - `src/lib/providerModels.ts`:
     - `fallbackModels.router = []`.
     - `fetchAvailableModels` router case: throw
       `new Error('Model list untuk Custom Router diisi manual di Settings.')`
       OR return `[]`. Either is fine — the Settings modal must skip fetch
       for router (see task 5), so this path shouldn't be hit; if it is,
       throw so the bug is visible.

5. **Settings modal: router-specific fields + list editor.**
   - `src/components/SettingsModal.tsx`:
     - When `selectedProvider === 'router'`:
       - Show `Base URL` input (bound to local state; loaded from
         `routerBaseUrl`).
       - Show model list editor: array of `{ id, label }` rows with input(s)
         + trash button; `+ Add model` button.
       - Skip the auto-fetch flow. On Save: call `setProvider('router')`,
         `saveApiKey(apiKey.trim())`, `setRouterBaseUrl(baseUrl.trim())`,
         `setRouterModels(rows.filter(r => r.id.trim()))`.
     - For other providers: keep existing flow.
     - Update `providerDescriptions.router = 'OpenAI-compatible proxy.
       Isi Base URL + API key + daftar model.'`.

6. **Chat dropdown: read router models.**
   - `src/features/chat/hooks/useChatLogic.ts`:
     - Add `routerModels = useAppStore((s) => s.routerModels)`.
     - Change `availableModels` memo: return `routerModels` when
       `provider === 'router'`.
     - Guard `onSubmit`: if `provider === 'router' && !modelToUse` then
       `setRenderError('Pilih model dulu di dropdown Settings/Chat.')` and return.

## Edge cases
- User selects router but leaves model list empty → chat blocked until model
  picked (guard in `onSubmit`; friendly `renderError`).
- User selects router but leaves baseURL empty → `isConfigured=false`; Save
  button disabled; transport throws if somehow bypassed.
- Existing persisted state (pre-migration) → `routerBaseUrl` and
  `routerModels` default via initializer; users on OpenAI/Anthropic/Gemini
  see no behavior change.
- Duplicate model IDs in the list → last write wins in dropdown; not
  worth de-duplicating in code (trivial edge, user visible).
- `saveApiKey` currently resets `isConfigured` based only on
  `state.provider` — after refactor, ensure switching provider from router
  to another and back does not leave `isConfigured` stale.

## Validation
- `bun run build` passes.
- `bun run lint` shows no NEW errors vs baseline (pre-existing errors OK).
- Manual scenarios:
  1. Fresh install: choose Custom Router → enter baseURL, apiKey, add
     2 models → Save → dropdown shows 2 models → send a prompt → request
     hits `<baseURL>/chat/completions` with `Authorization: Bearer <key>`.
  2. Switch provider router → openai and back — settings persist per provider.
  3. Router with empty model list → chat submit blocked with friendly error.
  4. Router with baseURL empty → Save disabled.
- Existing OpenAI/Anthropic/Gemini flows still work end-to-end (regression).

## Out of scope
- Auto-discovery via `<baseURL>/v1/models`.
- Per-provider model list persistence for OpenAI/Anthropic/Gemini (still
  auto-fetched).
- OpenRouter-specific model ID normalization (e.g. `vendor/model` prefix).
- Multi-router (only one router config at a time).
- Headers / extra request options beyond `apiKey` + `baseURL`.

## Implementation note
This plan requires source edits; switch to an implementation-capable agent
to execute it.
