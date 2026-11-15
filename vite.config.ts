import path from "path"
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { buildDefines } from './buildInfo'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: buildDefines(),
  resolve: {
    dedupe: ['@bpmn-io/lezer-feel'],
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})
