import { defineConfig } from "vite";

export default defineConfig({
  build: {
    target: "es2022",
    // The policy in vercel.json forbids inline scripts, styles and data URLs.
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
    // Stellar's SDK is one large file. It loads only when a visitor starts something live.
    chunkSizeWarningLimit: 1_500,
  },
});
