import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages project site: https://USERNAME.github.io/sampler/
// Override with VITE_BASE=/ for root-domain deploys.
const base = process.env.VITE_BASE ?? '/sampler/';

/** Redirect "/sampler" → "/sampler/" so slash-less links never hit a 404. */
function trailingSlashRedirect(basePath: string): Plugin {
  const bare = basePath.replace(/\/$/, '');
  return {
    name: 'trailing-slash-redirect',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === bare || req.url === `${bare}?`) {
          res.statusCode = 302;
          res.setHeader('Location', `${bare}/`);
          res.end();
          return;
        }
        next();
      });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === bare || req.url === `${bare}?`) {
          res.statusCode = 302;
          res.setHeader('Location', `${bare}/`);
          res.end();
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  base,
  plugins: [react(), trailingSlashRedirect(base)],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    // emit AudioWorklet processors as real files (never inline as data URLs)
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          zip: ['jszip'],
        },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: true,
    headers: {
      // never serve a stale HTML shell from the preview
      'Cache-Control': 'no-store',
    },
  },
});
