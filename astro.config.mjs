import { defineConfig } from "astro/config";
import react from "@astrojs/react";

export default defineConfig({
  site: "https://carter-a-lim.github.io",
  base: process.env.BASE_PATH || "/",
  integrations: [react()],
  build: { inlineStylesheets: "always" },
  vite: {
    // The renderer's worker is a module worker, and it imports the scene as a
    // module: an IIFE bundle cannot split, so it has to be an ES module — which
    // is what `new Worker(..., { type: "module" })` asks for anyway.
    worker: { format: "es" },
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
