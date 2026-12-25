import { execSync } from "node:child_process";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import solid from "vite-plugin-solid";

// Same values as public/_headers: SharedArrayBuffer needs cross-origin isolation.
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};
/** Nothing of the player leaves the app: the page can only talk to its own site. */
const policy =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'";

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
        background_color: "#e3152e",
        theme_color: "#e3152e",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // The installer comes from the server, not from the saved app.
        navigateFallbackDenylist: [/^\/desktop\//],
        globPatterns: ["**/*.{js,css,html,wasm,svg,png,woff2}"],
        // The camera and the formats of the tablatures weigh more than the rest: kept from their first use.
        globIgnores: ["**/{vision_,CameraTrial,sight,scores}*"],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/(vision_|CameraTrial|sight|scores|hand_landmarker)/,
            handler: "CacheFirst",
            options: { cacheName: "camera" },
          },
        ],
        maximumFileSizeToCacheInBytes: 4_000_000,
      },
    }),
  ],
  // The database comes with its own WebAssembly, found from its module.
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
  server: { headers },
  preview: { headers: { ...headers, "Content-Security-Policy": policy } },
});
