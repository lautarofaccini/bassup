import { defineConfig } from "vite";
import solid from "vite-plugin-solid";

// Same values as public/_headers: SharedArrayBuffer needs cross-origin isolation.
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  plugins: [solid()],
  server: { headers },
  preview: { headers },
});
