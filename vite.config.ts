import path from "path"
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    dedupe: ['@bpmn-io/lezer-feel'],
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})
