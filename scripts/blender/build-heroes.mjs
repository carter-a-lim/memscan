/**
 * Build every hero tower, from whichever Blender this machine has.
 *
 *   node scripts/blender/build-heroes.mjs [-- --only vora]
 *
 * The scripts are the source; the GLBs in public/models are their output. This
 * wrapper exists so nobody has to remember where a portable Blender was
 * unpacked: it takes BLENDER_BIN if set, else the newest portable build under
 * ~/.capy/work/blender, else `blender` on PATH.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

function findBlender() {
  if (process.env.BLENDER_BIN && existsSync(process.env.BLENDER_BIN)) return process.env.BLENDER_BIN;
  const root = path.join(homedir(), ".capy", "work", "blender");
  if (existsSync(root)) {
    const builds = readdirSync(root)
      .filter((n) => n.startsWith("blender-"))
      .sort()
      .reverse();
    for (const build of builds) {
      const exe = path.join(root, build, process.platform === "win32" ? "blender.exe" : "blender");
      if (existsSync(exe)) return exe;
    }
  }
  return "blender";
}

const blender = findBlender();
const extra = process.argv.slice(2);
const script = path.join(process.cwd(), "scripts", "blender", "build_heroes.py");
const args = ["-b", "--factory-startup", "--python", script];
if (extra.length) args.push("--", ...extra);

console.log(`blender: ${blender}`);
const res = spawnSync(blender, args, { stdio: "inherit" });
if (res.error) {
  console.error("could not run Blender. Set BLENDER_BIN, or unpack a portable build into ~/.capy/work/blender.");
  process.exit(1);
}
process.exit(res.status ?? 0);
