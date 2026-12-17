// Keep the locally generated district network out of a build.
// It is a derivative of ODbL data and is served only by the dev server on /trace,
// so a `dist` that carries it would be a shipped copy of it. Astro copies `public/`
// wholesale; this removes the one file afterwards.
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const targets = ["dist/trace/ncn-map.json", "dist/trace/ncn-lots.json", "dist/trace/ncn-buildings.json", "dist/trace/ncz-decoded.json"];
for (const rel of targets) {
  const p = join(process.cwd(), rel);
  if (existsSync(p)) {
    rmSync(p);
    console.log(`ncn-strip-dist: removed ${rel} (local-only layer)`);
  }
}
