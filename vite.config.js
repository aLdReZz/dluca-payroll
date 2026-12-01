import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Strip debug logging from production builds only (kept in dev).
  esbuild: {
    drop: ['console', 'debugger'],
  },
  build: {
    rollupOptions: {
      output: {
        // Split stable third-party libs into their own cacheable chunks so they
        // don't rehash when app code changes, and heavy libs (recharts,
        // html2canvas) load only with the routes that pull them in.
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (id.includes('recharts') || id.includes('d3-') || id.includes('victory-vendor')) return 'recharts'
          if (id.includes('html2canvas')) return 'html2canvas'
          if (id.includes('@firebase/messaging') || id.includes('firebase/messaging')) return 'firebase-messaging'
          if (id.includes('firebase') || id.includes('@firebase')) return 'firebase'
          if (id.includes('react-router') || id.includes('/react-dom/') || id.includes('/react/') || id.includes('/scheduler/')) return 'react'
          if (id.includes('date-fns')) return 'date-fns'
        },
      },
    },
  },
})
