import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('./', import.meta.url));
const mock = fileURLToPath(new URL('./MockAppContext.jsx', import.meta.url));
export default defineConfig({
  root, plugins: [{ name: 'accounting-test-context', enforce: 'pre', resolveId(source) { if (/context\/AppContext(?:\.jsx)?$/.test(source)) return mock; } }, react()],
  server: { port: 5178, strictPort: true, fs: { allow: [fileURLToPath(new URL('../../', import.meta.url))] } },
});
