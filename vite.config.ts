import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // For the test suites. The demonstration of the app is another thing: src/data/demoSession.ts.
  define: { __FINANCE_HUB_DEMO__: JSON.stringify(process.env.FINANCE_HUB_DEMO === '1') },
  // The test servers run at the same time and must not share the dependency cache.
  cacheDir: process.env.FINANCE_HUB_VITE_CACHE_DIR || undefined,
  server: {
    port: 5173,
    strictPort: false,
    // The dev server serves the project folder: the user's data is not part of the app
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/*.db', '**/*.db-*', '**/*.xlsx', '**/*.local.*'] },
    proxy: {
      '/api': {
        target: process.env.VITE_API_TARGET || 'http://127.0.0.1:3001',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('error', (_err, req, res) => {
            if ('writeHead' in res && !res.headersSent) {
              if (req.url?.startsWith('/api/health')) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, offline: true }));
              } else {
                res.writeHead(503, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Backend offline' }));
              }
            }
          });
        },
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
