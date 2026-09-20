import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig({
  plugins: [react(), cloudflare({ inspectorPort: process.env.RIO_BROWSER_TEST === '1' ? false : 37054 })],
  optimizeDeps: { entries: ['index.html'] },
  server: {
    host: '127.0.0.1',
    port: 7054,
    strictPort: true,
    allowedHosts: ['rio.dev.hexly.ai'],
    watch: { ignored: ['**/reference/**'] },
  },
});
