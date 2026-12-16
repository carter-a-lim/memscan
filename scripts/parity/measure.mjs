/**
 * The render region, and pixel comparison over it.
 *
 * `scripts/gates.mjs` owns the definition of "the render" in this product: the
 * station panel is real HTML over the left 46% of a 1440x900 frame, the HUD
 * owns a band at the top and the bottom, and everything the register gate
 * measures lives inside the region those exclude. This module restates those
 * three numbers in one place so a second instrument cannot drift away from the
 * first, and `assertRegionMatchesGates` reads gates.mjs back to prove it.
 */
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const PANEL_SHARE = 0.46;
export const TOP_INSET = 56;
export const BOTTOM_INSET = 64;

/** Half-open pixel box [x0,x1) x [y0,y1) — the same predicate gates.mjs uses. */
export function regionFor(width, height) {
  const x0 = Math.round(width * PANEL_SHARE);
  const x1 = width;
  const y0 = TOP_INSET + 1;
  const y1 = height - BOTTOM_INSET;
  return { x0, x1, y0, y1, width: x1 - x0, height: y1 - y0, count: (x1 - x0) * (y1 - y0) };
}

const GATES = join(dirname(fileURLToPath(import.meta.url)), "..", "gates.mjs");

/**
 * Fail loudly if gates.mjs has moved its region. A parity number measured on a
 * different box than the gate's is not a number about this product.
 */
export async function assertRegionMatchesGates() {
  const text = await readFile(GATES, "utf8");
  const rx = text.match(/const RX = isPlate \? 0 : Math\.round\(W \* ([0-9.]+)\)/);
  const top = text.match(/y > ([0-9]+) && y < H - ([0-9]+)/);
  const problems = [];
  if (!rx) problems.push("panel share (const RX = ... W * N) not found");
  else if (Number(rx[1]) !== PANEL_SHARE) problems.push(`panel share ${rx[1]} != ${PANEL_SHARE}`);
  if (!top) problems.push("top/bottom inset (y > N && y < H - N) not found");
  else if (Number(top[1]) !== TOP_INSET) problems.push(`top inset ${top[1]} != ${TOP_INSET}`);
  else if (Number(top[2]) !== BOTTOM_INSET) problems.push(`bottom inset ${top[2]} != ${BOTTOM_INSET}`);
  if (problems.length) throw new Error(`gates.mjs region drifted: ${problems.join("; ")}`);
  return regionFor(1440, 900);
}

/**
 * One page that decodes two PNGs and measures them over the render region.
 * Kept in the browser so the decoder is the one the gates already use.
 */
export async function openRuler(browser) {
  const page = await browser.newPage();
  await page.setContent("<!doctype html><html><body></body></html>");
  return page;
}

/**
 * Statistics between two frames, over the render region only.
 *
 * `changed` counts pixels where any channel differs at all — the number the
 * brief calls "differing pixels". `allChanged` counts pixels where every
 * channel differs, `maxAbs` is the largest single-channel step, `meanAbs` and
 * `rmse` are over the three channels of every region pixel, so a uniform 1-code
 * grain shift and a shader regression report different shapes.
 *
 * `diffPng` is the same box, amplified, for a human to look at.
 */
export async function diffPair(page, a64, b64, region) {
  return page.evaluate(async ({ a, b, region }) => {
    const decode = async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      return { width: c.width, height: c.height, data: ctx.getImageData(0, 0, c.width, c.height).data };
    };
    const A = await decode(a);
    const B = await decode(b);
    if (A.width !== B.width || A.height !== B.height) {
      return { error: `size ${A.width}x${A.height} vs ${B.width}x${B.height}` };
    }
    const W = A.width;
    const H = A.height;
    const x0 = region.x0;
    const y0 = region.y0;
    const y1 = region.y1;
    let changed = 0;
    let allChanged = 0;
    let absSum = 0;
    let sqSum = 0;
    let maxAbs = 0;
    let saturating = 0;
    let meanA = 0;
    let n = 0;
    const out = new ImageData(W, H);
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < W; x += 1) {
        const i = (y * W + x) * 4;
        const dr = Math.abs(A.data[i] - B.data[i]);
        const dg = Math.abs(A.data[i + 1] - B.data[i + 1]);
        const db = Math.abs(A.data[i + 2] - B.data[i + 2]);
        const worst = Math.max(dr, dg, db);
        n += 1;
        meanA += (A.data[i] + A.data[i + 1] + A.data[i + 2]) / 3;
        if (worst > 0) changed += 1;
        if (dr > 0 && dg > 0 && db > 0) allChanged += 1;
        if (worst > maxAbs) maxAbs = worst;
        if (worst === 255) saturating += 1;
        const m = (dr + dg + db) / 3;
        absSum += m;
        sqSum += (dr * dr + dg * dg + db * db) / 3;
        out.data[i] = Math.min(255, worst * 8);
        out.data[i + 1] = worst > 0 ? 32 : 0;
        out.data[i + 2] = worst > 0 ? 32 : 0;
        out.data[i + 3] = 255;
      }
    }
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    c.getContext("2d").putImageData(out, 0, 0);
    return {
      width: W,
      height: H,
      region: { x0, y0, y1, px: n },
      changed,
      changedPct: (100 * changed) / n,
      allChanged,
      allChangedPct: (100 * allChanged) / n,
      meanAbs: absSum / n,
      maxAbs,
      rmse: Math.sqrt(sqSum / n),
      saturating,
      regionMeanLuma: meanA / n,
      diffPng: c.toDataURL("image/png")
    };
  }, { a: a64, b: b64, region });
}
