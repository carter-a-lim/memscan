import { defineConfig } from "astro/config";
import react from "@astrojs/react";

export default defineConfig({
  integrations: [react()],
  build: { inlineStylesheets: "auto" },
  vite: {
    build: {
      assetsInlineLimit: 2048,
      cssCodeSplit: false
    }
  }
});
