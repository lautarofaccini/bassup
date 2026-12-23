import { execSync } from "node:child_process";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import solid from "vite-plugin-solid";

// Same values as public/_headers: SharedArrayBuffer needs cross-origin isolation.
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

/** In a pull request, CI builds a merge commit: any of them tells the version. */
const build = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();

export default defineConfig({
  define: { __BUILD__: JSON.stringify(build) },
  plugins: [
    solid(),
    VitePWA({
      registerType: "prompt",
      injectRegister: null,
      manifest: {
        id: "/",
        name: "Bassup",
        short_name: "Bassup",
        lang: "es",
        display: "standalone",
        background_color: "#14161a",
        theme_color: "#14161a",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,wasm,svg,png}"],
        maximumFileSizeToCacheInBytes: 4_000_000,
      },
    }),
  ],
  // The database comes with its own WebAssembly, found from its module.
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
  server: { headers },
  preview: { headers },
});
