// Rasterise an SVG at a chosen pixel scale, for the block extractor.
// Local build tool only: the SVG it reads lives in `ref/`, which is git-ignored.
import { chromium } from "playwright";

const [, , svg, out, scaleArg] = process.argv;
if (!svg || !out) {
  console.error("usage: node scripts/ncn-raster.mjs <svg> <png> [scale]");
  process.exit(1);
}
const scale = Number(scaleArg || 2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 698, height: 961 }, deviceScaleFactor: scale });
await p.goto("file://" + svg.replace(/\\/g, "/"));
await p.waitForTimeout(400);
await p.screenshot({ path: out, clip: { x: 0, y: 0, width: 698, height: 961 } });
await b.close();
