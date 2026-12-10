import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

const API_PORT = Number(process.env.PORT ?? 8787);

/**
 * Base path the app is served from.
 * - Local / Vercel / custom domain: "/" (default)
 * - GitHub Pages project site: "/<repo-name>/"  (the deploy workflow sets VITE_BASE automatically)
 */
function normaliseBase(b: string | undefined): string {
  if (!b || b === "/") return "/";
  return `/${b.replace(/^\/+|\/+$/g, "")}/`;
}
const BASE = normaliseBase(process.env.VITE_BASE);

export default defineConfig({
  base: BASE,
  plugins: [
    react(),
    VitePWA({
      // "prompt": a new version waits until the user taps "Update" (see src/lib/pwa.ts),
      // so an automatic reload can't throw away something they're typing.
      registerType: "prompt",
      includeAssets: ["favicon.svg", "apple-touch-icon.png"],
      manifest: {
        name: "Waistline",
        short_name: "Waistline",
        description: "Waist and weight tracking, a simple exercise plan, and meals from what you have.",
        theme_color: "#F6F4EF",
        background_color: "#F6F4EF",
        display: "standalone",
        orientation: "portrait",
        // Must match the base so the installed app opens (and stays) inside its own scope on GitHub Pages.
        id: BASE,
        start_url: BASE,
        scope: BASE,
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        navigateFallback: `${BASE}index.html`,
        navigateFallbackDenylist: [/\/api\//],
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: { chunkSizeWarningLimit: 800 },
  server: {
    port: 5173,
    proxy: { "/api": `http://localhost:${API_PORT}` },
  },
  preview: {
    proxy: { "/api": `http://localhost:${API_PORT}` },
  },
});
