import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', '.remember', '.claude', '.superpowers', '.ai', 'e2e/live']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ['src/lib/**/*.{ts,tsx}'],
    ignores: ['**/*.test.*', 'src/lib/testing/**', 'src/lib/reqdoc/fixtures/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            '@/store/*',
            '@/features/*',
            '@/components/*',
            '**/store/*',
            '**/features/*',
            '**/components/*',
          ],
        },
      ],
    },
  },
  {
    // TODO(code-standards): known violations; the list only shrinks (docs/code-standards.md)
    files: [
      'src/lib/servedBy.ts', // TODO(code-standards)
      'src/lib/llmTransport.ts', // TODO(code-standards)
    ],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.*', 'src/lib/testing/**'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'localStorage', message: 'Use getStoragePort() from src/lib/storagePort.ts; direct use is limited to the allowlist in eslint.config.js.' },
      ],
    },
  },
  {
    // Direct localStorage users. The first group stays (adapter, journal, diagnostics, settings, tiny preferences).
    files: [
      'src/lib/storagePort.ts',
      'src/lib/storage/journal.ts',
      'src/lib/diagnostics.ts',
      'src/store/useAppStore.ts',
      'src/lib/providers/jsonMode.ts',
      'src/features/video/videoStore.ts',
      'src/lib/applyVerify.ts',
      'src/features/bpmn/reveal/captureBefore.ts',
      'src/lib/backupReminder.ts',
      'src/features/chat/chatHistoryStorage.ts', // TODO(idb-slice-2): move onto the port
      'src/lib/canvasDraftStorage.ts', // TODO(idb-slice-2)
      'src/lib/arrangedByHand.ts', // TODO(idb-slice-2)
    ],
    rules: { 'no-restricted-globals': 'off' },
  },
])
