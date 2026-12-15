import { defineConfig } from "astro/config";
import react from "@astrojs/react";

export default defineConfig({
  site: "https://carter-a-lim.github.io",
  base: process.env.BASE_PATH || "/",
  integrations: [react()],
  build: { inlineStylesheets: "always" },
  vite: {
    build: {
      assetsInlineLimit: 2048,
      cssCodeSplit: false
    }
  }
});
