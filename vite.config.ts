import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist/client',
    emptyOutDir: true
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8848',
        changeOrigin: true
      },
      '/healthz': {
        target: 'http://127.0.0.1:8848',
        changeOrigin: true
      }
    }
  }
});
