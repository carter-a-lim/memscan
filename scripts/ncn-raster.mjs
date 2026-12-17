// Rasterise an SVG at a chosen pixel scale, for the block extractor.
// Local build tool only: the SVG it reads lives in `ref/`, which is git-ignored.
//
// `vb` pins the export's own viewBox and drops its clip paths: the artwork runs
// well past the frame the export was composed in, and the frame's clips would
// otherwise blank everything outside it.
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";

const [, , svg, out, scaleArg, wArg, hArg, vbArg] = process.argv;
if (!svg || !out) {
  console.error("usage: node scripts/ncn-raster.mjs <svg> <png> [scale] [vw] [vh] [x0,y0,w,h]");
  process.exit(1);
}
const scale = Number(scaleArg || 2);
let vw = Number(wArg || 698);
let vh = Number(hArg || 961);
let vb = vbArg ? vbArg.split(",").map(Number) : null;
if (vb) {
  vw = Math.round(vb[2]);
  vh = Math.round(vb[3]);
  vb = [vb[0], vb[1], vw, vh];
}

const src = readFileSync(svg, "utf8");
let doc = src.replace(/\sclip-path="[^"]*"/g, "");
if (vb) {
  doc = doc.replace(/<svg\b[^>]*>/, (tag) => {
    let t = tag
      .replace(/\swidth="[^"]*"/, "")
      .replace(/\sheight="[^"]*"/, "")
      .replace(/\sviewBox="[^"]*"/, "");
    return t.replace("<svg", `<svg width="${vw}" height="${vh}" viewBox="${vb.join(" ")}"`);
  });
}
const tmp = out.replace(/\.png$/, "-page.svg");
writeFileSync(tmp, doc);

const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: scale });
await p.goto("file://" + tmp.replace(/\\/g, "/"));
await p.waitForTimeout(400);
await p.screenshot({ path: out, clip: { x: 0, y: 0, width: vw, height: vh } });
await b.close();
