#!/usr/bin/env node
/**
 * Lit coverage and band shares, the two numbers the light pass is driven by.
 *
 *   node scripts/plan-coverage.mjs --shot=renders/MEMS-29/plan/probe.png
 *
 * Lit coverage is the share of frame pixels at or above 200/255 — the reference's
 * is 9.4 %; the dark band is at or under 10/255, and the reference's is 53.3 %.
 * Both are read from the same histogram, so a change can be quoted against the
 * still without a second tool.
 */
import sharp from "sharp";

const argv = {};
for (const a of process.argv.slice(2)) {
  const [k, v] = a.replace(/^--/, "").split("=");
  argv[k] = v ?? "1";
}
const SHOT = argv.shot || "renders/MEMS-29/plan/probe.png";
const REF = argv.ref || "ref/city-plan-target.jpg";

const stats = async (file, w = 1440) => {
  const { data, info } = await sharp(file).resize(w, Math.round((w * 900) / 1440), { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const n = info.width * info.height;
  let dark = 0;
  let lit = 0;
  let mid = 0;
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    const l = 0.2126 * data[i * 3] + 0.7152 * data[i * 3 + 1] + 0.0722 * data[i * 3 + 2];
    sum += l;
    if (l <= 10) dark += 1;
    else if (l >= 200) lit += 1;
    else if (l >= 96) mid += 1;
  }
  return { dark: (dark / n) * 100, lit: (lit / n) * 100, mid: (mid / n) * 100, mean: sum / n };
};

const ours = await stats(SHOT);
const ref = await stats(REF);
const f = (v) => `${v.toFixed(1).padStart(5)} %`;
console.log(`coverage  ${SHOT}`);
console.log(`  ours      dark ${f(ours.dark)}  lit ${f(ours.lit)}  upper-mid ${f(ours.mid)}  mean ${ours.mean.toFixed(1)}`);
console.log(`  still     dark ${f(ref.dark)}  lit ${f(ref.lit)}  upper-mid ${f(ref.mid)}  mean ${ref.mean.toFixed(1)}`);
const dDark = ours.dark - ref.dark;
const dLit = ours.lit - ref.lit;
const ok = Math.abs(dDark) <= 8 && Math.abs(dLit) <= 3;
console.log(`  ${ok ? "PASS" : "FAIL"}      dark within +-8 pts (${dDark >= 0 ? "+" : ""}${dDark.toFixed(1)}), lit within +-3 (${dLit >= 0 ? "+" : ""}${dLit.toFixed(1)})`);
process.exit(ok ? 0 : 1);
