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
      'src/lib/route.ts', // TODO(code-standards)
      'src/lib/video/storyboard.ts', // TODO(code-standards)
      'src/lib/servedBy.ts', // TODO(code-standards)
      'src/lib/forms/formTransport.ts', // TODO(code-standards)
      'src/lib/engineTarget.ts', // TODO(code-standards)
      'src/lib/engineLossy.ts', // TODO(code-standards)
      'src/lib/cloud/reloadGuard.ts', // TODO(code-standards)
      'src/lib/resetDiagramStorage.ts', // TODO(code-standards)
      'src/lib/llmTransport.ts', // TODO(code-standards)
    ],
    rules: { 'no-restricted-imports': 'off' },
  },
])
