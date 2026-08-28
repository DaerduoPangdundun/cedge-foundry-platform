import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const appDir = dirname(fileURLToPath(import.meta.url));
const workspaceRoot = resolve(appDir, "../..");
const apiProxyTarget = process.env.SIM_SANDBOX_API_PROXY_TARGET || process.env.FOUNDRY_API_PROXY_TARGET || "http://127.0.0.1:8790";

export default defineConfig({
  root: ".",
  cacheDir: resolve(workspaceRoot, "node_modules/.vite/sim-sandbox-web"),
  resolve: {
    dedupe: ["react", "react-dom"],
    alias: [
      { find: /^react$/, replacement: resolve(workspaceRoot, "node_modules/react") },
      { find: /^react-dom$/, replacement: resolve(workspaceRoot, "node_modules/react-dom") },
      { find: /^react-dom\/client$/, replacement: resolve(workspaceRoot, "node_modules/react-dom/client.js") },
      { find: /^react\/jsx-dev-runtime$/, replacement: resolve(workspaceRoot, "node_modules/react/jsx-dev-runtime.js") },
      { find: /^react\/jsx-runtime$/, replacement: resolve(workspaceRoot, "node_modules/react/jsx-runtime.js") },
      { find: "#shared/simulation", replacement: resolve(workspaceRoot, "packages/shared/src/simulation.ts") }
    ]
  },
  build: {
    outDir: "dist",
    emptyOutDir: true
  },
  server: {
    host: "127.0.0.1",
    port: 5175,
    fs: {
      allow: [appDir, workspaceRoot]
    },
    proxy: {
      "/api": apiProxyTarget
    }
  }
});
