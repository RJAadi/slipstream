import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [svelte({ compilerOptions: { runes: true } })],
  root: __dirname,
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4780',
        changeOrigin: true,
        // The API going away mid-response (a restart) ends the browser's side too, as a direct
        // connection would: the event stream then errors and the tab reconnects and re-bootstraps
        configure: (proxy) => {
          proxy.on('proxyRes', (proxyRes, _req, res) => {
            proxyRes.on('close', () => {
              if (!res.writableEnded) res.destroy();
            });
          });
        },
      },
    },
  },
  build: {
    outDir: resolve(__dirname, '../server/public'),
    emptyOutDir: true,
  },
});
