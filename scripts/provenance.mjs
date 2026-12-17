/**
 * provenance.mjs — what wrote this file, and whether the file beside it is older.
 *
 *   import { provenance, claim, luma } from "./provenance.mjs";
 *
 * The rule this exists for: a capture is deliverable only if its sidecar names
 * the commit it came from and that commit is the head being described. A stale
 * mp4 in a familiar folder is the easiest way to hand someone old code and call
 * it new — it happened, and a 13:30 preview averaging 11/255 was forwarded as the
 * current film while head was seven commits later.
 *
 * Every capture script writes `<name>.capture.json` beside its output with the
 * commit, the dirty state and the luma distribution, prints the commit, and
 * shouts when the file it is about to replace was written from a different
 * commit. `--strict` turns the shout into a refusal to overwrite.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const git = (args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

/** The commit and worktree state of the checkout doing the work. */
export function provenance() {
  let commit = "unknown";
  let dirty = true;
  try {
    commit = git(["rev-parse", "HEAD"]);
    dirty = git(["status", "--porcelain"]).length > 0;
  } catch {
    /* not a git checkout: unknown is the honest answer */
  }
  return {
    commit,
    short: commit.slice(0, 8),
    dirty,
    at: new Date().toISOString(),
    cwd: process.cwd()
  };
}

/**
 * Which picture a route draws, in words, so an outlined capture and a measured one
 * can never be mistaken for each other. The outline pass is a reading aid on the bare
 * route (`?bare=1&outline=1`); it is not the film, and no gate reads it.
 */
export function mode(route = "") {
  const query = String(route).split("?")[1] ?? "";
  const flags = new URLSearchParams(query);
  const bare = flags.has("bare");
  const outlined = flags.has("outline");
  if (bare && outlined) return "bare+outline";
  if (bare) return "bare";
  if (outlined) return "outline-only";
  return "dressed";
}

/**
 * Write `<base>.capture.json` beside a capture, and refuse (or shout about) a
 * file that is about to be replaced by a different commit's run.
 *
 * Returns the path written. `prov.before` is the sidecar that was already there,
 * so the caller can print both commits.
 */
export function claim(outputPath, prov, extra = {}, { strict = false } = {}) {
  const side = outputPath.replace(/\.[a-z0-9]+$/i, ".capture.json");
  let before = null;
  if (existsSync(side)) {
    try {
      before = JSON.parse(readFileSync(side, "utf8"));
    } catch {
      before = { commit: "unreadable" };
    }
  }
  const stale = Boolean(before && before.commit && before.commit !== prov.commit);
  if (stale) {
    const line = `STALE  ${side} was written from ${String(before.commit).slice(0, 8)} (${before.at ?? "no timestamp"}), this run is ${prov.short}`;
    console.log(line);
    if (strict) {
      console.log("       --strict: refusing to overwrite a capture from another commit. Delete it first.");
      process.exit(1);
    }
  }
  const body = { ...extra, commit: prov.commit, short: prov.short, dirty: prov.dirty, at: prov.at, replaces: before?.commit ?? null, sidecar: side };
  writeFileSync(side, JSON.stringify(body, null, 2) + "\n");
  return { sidecar: side, before, stale };
}

/**
 * The luma distribution of a file, in 0..255, on a decoded sample.
 *
 * A preview that averages 11/255 must not be able to pass as the film, so this
 * is written into every capture sidecar and printed at the end of every run.
 * `dark10` is the share of pixels below a tenth of full scale — the bare tier's
 * own readability bar is expressed in that currency.
 */
export function luma(mp4, { stride = 10 } = {}) {
  const stats = (filter) => {
    const out = execFileSync(
      "ffmpeg",
      ["-v", "error", "-i", mp4, "-vf", filter, "-f", "null", "-"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
    );
    return out;
  };
  const grab = (filter) => {
    // signalstats prints one metadata line per sampled frame; YAVG is the mean
    // of the frame's luma plane in 0..255.
    const text = execFileSync(
      "ffmpeg",
      ["-v", "info", "-i", mp4, "-vf", `select='not(mod(n\\,${stride}))',${filter},metadata=print:key=lavfi.signalstats.YAVG:file=-`, "-f", "null", "-"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    );
    const vals = [...text.matchAll(/lavfi\.signalstats\.YAVG=([0-9.]+)/g)].map((m) => Number(m[1]));
    return vals;
  };
  stats("null");
  const means = grab("signalstats");
  if (!means.length) return null;
  const sorted = [...means].sort((a, b) => a - b);
  const pct = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  // Threshold-then-average is how a share of pixels becomes a luma number:
  // after this filter YAVG/255 is exactly the fraction below 10/255.
  const dark = grab("lutyuv=y='if(lt(val,10),255,0)',signalstats");
  const dark10 = dark.length ? dark.reduce((a, b) => a + b, 0) / dark.length / 255 : null;
  return {
    sample: `${means.length} frames, 1 in ${stride}`,
    mean: means.reduce((a, b) => a + b, 0) / means.length,
    p05: pct(0.05),
    p50: pct(0.5),
    p95: pct(0.95),
    dark10
  };
}

/** One line, for the end of a run and for a report. */
export function lumaLine(l) {
  if (!l) return "luma      unavailable";
  return `luma      mean ${l.mean.toFixed(1)}/255, p05 ${l.p05.toFixed(1)}, p50 ${l.p50.toFixed(1)}, p95 ${l.p95.toFixed(1)}, ${(l.dark10 * 100).toFixed(2)}% below 10/255  (${l.sample})`;
}
