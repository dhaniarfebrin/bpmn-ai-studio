import path from "path"
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { buildDefines } from './buildInfo'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const src = path.resolve(__dirname, "./src")
  // VITE_STORAGE_IDB=1: main.tsx gets the IndexedDB starter (hydrate first, then import the app). Off by default.
  const storageIdb = loadEnv(mode, process.cwd(), 'VITE_').VITE_STORAGE_IDB === '1'
  return {
    plugins: [react()],
    define: buildDefines(),
    resolve: {
      dedupe: ['@bpmn-io/lezer-feel'],
      alias: storageIdb
        ? [
            { find: '@', replacement: src },
            { find: /^\.\/startApp$/, replacement: path.resolve(src, 'startApp.idb.tsx') },
          ]
        : { "@": src },
    },
  }
})
