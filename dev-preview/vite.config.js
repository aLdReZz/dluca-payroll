// Dev-only preview of the Dashboard with sample data (no sign-in needed).
// Run: npx vite --config dev-preview/vite.config.js  → http://localhost:5180/dev-preview/dash.html
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

const mock = fileURLToPath(new URL('./mockAppContext.js', import.meta.url))
const mockAuth = fileURLToPath(new URL('./mockAuthContext.js', import.meta.url))

export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  plugins: [react()],
  resolve: { alias: [
    { find: /^\.\.\/context\/AppContext$/, replacement: mock },
    { find: /^\.\.\/context\/AuthContext$/, replacement: mockAuth },
  ] },
  server: { port: 5180, strictPort: true },
})
