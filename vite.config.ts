import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { APP_HOST } from './server/localOnly.ts';

/** The address to open, in place of the technical ones. */
const showAddress: Plugin = {
  name: 'finance-hub-address',
  configureServer(server) {
    server.printUrls = () => {
      const address = server.httpServer?.address();
      const port = address && typeof address === 'object' ? address.port : server.config.server.port;
      server.config.logger.info(`\n  Finance Hub: http://${APP_HOST}:${port}\n`);
    };
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), showAddress],
  // For the test suites. The demonstration of the app is another thing: src/data/demoSession.ts.
  define: { __FINANCE_HUB_DEMO__: JSON.stringify(process.env.FINANCE_HUB_DEMO === '1') },
  // The test servers run at the same time and must not share the dependency cache.
  cacheDir: process.env.FINANCE_HUB_VITE_CACHE_DIR || undefined,
  server: {
    port: 5173,
    // Another port would be another address, and the one people know would open nothing
    strictPort: true,
    // The server restricts the .env when it opens, which Vite would take for a new configuration and restart in the
    // middle of the first load. No screen reads that file
    watch: { ignored: ['**/.env'] },
    // No other site may show the app inside itself
    headers: { 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' },
    // The dev server serves the project folder: the user's data is not part of the app
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/*.db', '**/*.db-*', '**/*.cofre', '**/*.cofre.novo', '**/*.xlsx', '**/*.local.*'] },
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
