import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    react(),
    cloudflare({
      inspectorPort: process.env.RIO_BROWSER_TEST === "1" ? false : 37054,
    }),
  ],
  optimizeDeps: { entries: ["index.html"] },
  server: {
    host: "127.0.0.1",
    port: 7054,
    strictPort: true,
    allowedHosts: ["rio.dev.hexly.ai"],
    watch: { ignored: ["**/reference/**"] },
  },
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
  },
});
