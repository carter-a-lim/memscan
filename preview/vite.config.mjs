import { defineConfig } from "vite";

/**
 * The hero preview is its own little app: it imports the site's shader modules
 * (so the register cannot drift) and serves the GLBs from public/models. It is
 * never built into the site; `npm run preview:heroes` runs it, and the frames
 * it draws are the deliverable.
 */
export default defineConfig({
  root: import.meta.dirname,
  publicDir: "../public",
  server: {
    host: "127.0.0.1",
    port: 5199,
    strictPort: true,
    fs: { allow: [".."] }
  }
});
