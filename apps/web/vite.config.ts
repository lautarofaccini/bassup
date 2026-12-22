import { defineConfig } from "vite";
import solid from "vite-plugin-solid";

// Same values as public/_headers: SharedArrayBuffer needs cross-origin isolation.
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  plugins: [solid()],
  // The database comes with its own WebAssembly, found from its module.
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
  server: { headers },
  preview: { headers },
});
