import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
const here = path => fileURLToPath(new URL(path, import.meta.url));
export default defineConfig({ root: here('./'), plugins: [{ name: 'isolated-session-adapters', enforce: 'pre', resolveId(source) {
  if (/context\/AuthContext(?:\.jsx)?$/.test(source) || source === './AuthContext') return here('./MockAuth.jsx');
  if (source === 'firebase/firestore') return here('./FirestoreAdapter.js');
  if (/lib\/firebase(?:\.js)?$/.test(source) || source === './firebase') return here('./FirebaseAdapter.js');
} }, react()], server: { port: 5179, strictPort: true, fs: { allow: [here('../../')] } } });
