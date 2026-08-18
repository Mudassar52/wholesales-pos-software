import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    // Route-based lazy loading (React.lazy) already splits each page into
    // its own chunk. This further separates third-party libraries into a
    // stable vendor chunk so it's cached independently of app code.
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) return 'vendor'
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
})
