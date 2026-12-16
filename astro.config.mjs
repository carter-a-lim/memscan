import { defineConfig } from "astro/config";
import react from "@astrojs/react";

export default defineConfig({
  // The dev toolbar is a DOM widget pinned over the canvas: in a capture it is
  // burned into every frame, in front of the scene. Off everywhere.
  devToolbar: { enabled: false },
  site: "https://carter-a-lim.github.io",
  base: process.env.BASE_PATH || "/",
  integrations: [react()],
  build: { inlineStylesheets: "always" },
  vite: {
    build: {
      assetsInlineLimit: 2048,
      cssCodeSplit: false,
      rollupOptions: {
        output: {
          // three and its react renderer are half a megabyte that never changes
          // between deploys: split, so the browser caches them apart from the
          // site's own code and parses them off the critical path.
          manualChunks(id) {
            if (!id.includes("node_modules")) return undefined;
            if (id.includes("/three/") || id.includes("\\three\\")) return "three";
            if (id.includes("@react-three") || id.includes("react-reconciler")) return "fiber";
            if (id.includes("/react-dom/") || id.includes("/react/") || id.includes("\\react")) return "react";
            return undefined;
          }
        }
      }
    }
  }
});
