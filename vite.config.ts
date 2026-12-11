// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import path from "node:path";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { pwaOutputPaths } from "./scripts/pwa-output";

const stub = (f: string) => path.resolve(import.meta.dirname, "./src/lib", f);
let clientOutputDirectory = "dist/client";

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    plugins: [{
      name: "nb-offline-client-output",
      apply: "build",
      enforce: "post",
      configEnvironment(name, config) {
        if (name === "client" && config.build?.outDir) {
          clientOutputDirectory = config.build.outDir;
        }
      },
    }, VitePWA({
      strategies: "generateSW",
      filename: "sw.js",
      outDir: "dist/client",
      injectRegister: null,
      registerType: "autoUpdate",
      manifest: false,
      devOptions: { enabled: false },
      integration: {
        beforeBuildServiceWorker(options) {
          Object.assign(options.workbox, pwaOutputPaths(clientOutputDirectory));
        },
      },
      workbox: {
        navigateFallback: null,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        maximumFileSizeToCacheInBytes: 20 * 1024 * 1024,
        globPatterns: ["**/*.{js,mjs,css,woff,woff2,wasm,png,webp,svg,html,bcmap,pfb,ttf}"],
        runtimeCaching: [
          {
            urlPattern: ({ request, url, sameOrigin }) => sameOrigin && request.mode === "navigate" && !url.pathname.startsWith("/~oauth") && !url.pathname.startsWith("/api/"),
            handler: "NetworkFirst",
            options: { networkTimeoutSeconds: 3 },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/assets/") && /\.(?:js|mjs|css|woff2?|wasm)$/.test(url.pathname),
            handler: "CacheFirst",
            options: { cacheName: "nb-hashed-assets" },
          },
        ],
      },
    })],
    define: {
      __BUNDLED_DEV__: JSON.stringify(process.env.NODE_ENV !== "production"),
      __COMMIT_SHA__: JSON.stringify(process.env.GITHUB_SHA ?? "dev"),
    },
    // PDF.js ships its worker as an ES module.
    worker: { format: "es" },
    resolve: {
      alias: [
        // Carried over from the source build: unused, heavy or Node-only subtrees.
        {
          find: /@sentry[\\/]core[\\/]build[\\/]esm[\\/]integrations[\\/]mcp-server([\\/].*)?$/,
          replacement: stub("sentry-mcp-stub.ts"),
        },
        { find: /^refractor(\/.*)?$/, replacement: stub("refractor-stub.ts") },
        { find: /^rehype-prism-plus(\/.*)?$/, replacement: stub("refractor-stub.ts") },
      ],
    },
  },
});
