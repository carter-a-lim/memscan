/**
 * Paints the layer plates and writes them to public/art/.
 *
 *   node scripts/paint-layers.mjs           # all plates
 *   node scripts/paint-layers.mjs far mid   # named plates
 *
 * The painters run in Chrome, not in Node: canvas, the real Chakra Petch face
 * and WebP encoding are all there, and adding a native canvas binding to a
 * Windows ARM64 laptop is a dependency nobody needs. Chrome also writes the
 * review montage (renders/layers.png) so the art can be looked at as one sheet.
 */
import { chromium } from "playwright";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const outDir = join(root, "public", "art");
const reviewDir = join(root, "renders");

const fontUrl = pathToFileURL(join(root, "public", "fonts", "chakra-petch-latin-700-normal.woff2")).href;
const painters = await readFile(join(here, "paint", "painters.mjs"), "utf8");

const only = process.argv.slice(2);

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: CP; src: url("${fontUrl}") format("woff2"); font-weight: 700; }
html, body { margin: 0; background: #05020a; }
</style></head><body><script type="module">
${painters}
window.__ready = true;
</script></body></html>`;

await mkdir(outDir, { recursive: true });
await mkdir(reviewDir, { recursive: true });

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--allow-file-access-from-files", "--hide-scrollbars"]
});
const page = await browser.newPage();
page.on("console", (m) => {
  if (m.type() === "error") console.error("[paint]", m.text());
});
// setContent would give the page an about:blank origin, which cannot load the
// font over file://; a real file next to the repo can.
const workDir = join(here, "paint", ".work");
await mkdir(workDir, { recursive: true });
const pagePath = join(workDir, "paint.html");
await writeFile(pagePath, html);
await page.goto(pathToFileURL(pagePath).href, { waitUntil: "load" });
await page.waitForFunction(() => window.__ready === true);

const fontOk = await page.evaluate(async () => {
  await document.fonts.load("700 40px CP");
  const faces = [...document.fonts].map((f) => `${f.family}:${f.status}`);
  return faces.join(",");
});
console.log(`font  ${fontOk}`);

const atlasUrl = pathToFileURL(join(root, "public", "art", "props-atlas.webp")).href;
const propsUrl = pathToFileURL(join(root, "public", "art", "props.json")).href;
const atlasOk = await page.evaluate(
  async ({ atlas, props }) => {
    const img = new Image();
    img.src = atlas;
    await img.decode();
    window.__atlas = img;
    window.__props = await (await fetch(props)).json();
    return `${window.__atlas.naturalWidth}x${window.__atlas.naturalHeight} ${window.__props.props.length} props`;
  },
  { atlas: atlasUrl, props: propsUrl }
);
console.log(`atlas ${atlasOk}`);

const results = await page.evaluate(async (keep) => {
  const all = await window.__paintAll();
  return all
    .filter((p) => keep.length === 0 || keep.includes(p.id))
    .map((p) => ({ id: p.id, png: p.png, webp: p.webp }));
}, only);

let total = 0;
for (const r of results) {
  const png = Buffer.from(r.png.split(",")[1], "base64");
  const webp = Buffer.from(r.webp.split(",")[1], "base64");
  // Flat art compresses well losslessly; take whichever is smaller so the
  // value blocks stay exact wherever PNG wins.
  // Always lossless. A lossy encode drifts a ramp step by a few units, which is
  // enough for the posterise on decode to snap a lit face back onto its base:
  // that is exactly how the first cel pass disappeared. PNG keeps the hexes
  // exact, and flat art compresses well enough to stay inside the budget.
  // Always .png, because the runtime asks for .png: choosing the extension by
  // size wrote mega.webp while artUrl requested mega.png, so the plate the
  // camera was looking at never changed and every art pass looked like a no-op.
  const bytes = png.length <= 400 * 1024 ? png : webp;
  const name = `${r.id}.png`;
  await writeFile(join(outDir, name), bytes);
  total += bytes.length;
  console.log(
    `${r.id.padEnd(12)} ${name.padEnd(20)} ${(bytes.length / 1024).toFixed(0).padStart(4)} KB` +
      `   (png ${(png.length / 1024).toFixed(0)}, webp ${(webp.length / 1024).toFixed(0)})`
  );
}

// Review montage: every plate on one sheet, at half size, in depth order.
const montage = await page.evaluate(async (keep) => {
  const ids = ["sky", "far", "mega", "mid", "near", "street-wall", "street-road", "fg"].filter(
    (id) => keep.length === 0 || keep.includes(id)
  );
  const all = await window.__paintAll();
  const list = ids.map((id) => all.find((p) => p.id === id)).filter(Boolean);
  const cellW = 512;
  const cellH = 320;
  const cols = 4;
  const rows = Math.ceil(list.length / cols);
  const c = document.createElement("canvas");
  c.width = cols * cellW;
  c.height = rows * cellH;
  const x = c.getContext("2d");
  x.fillStyle = "#542653";
  x.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < list.length; i += 1) {
    const img = new Image();
    img.src = list[i].png;
    await img.decode();
    const px = (i % cols) * cellW;
    const py = Math.floor(i / cols) * cellH;
    x.drawImage(img, px, py, cellW, cellH);
    x.fillStyle = "#FCEE0A";
    x.font = "700 18px CP";
    x.fillText(list[i].id, px + 10, py + 24);
  }
  return c.toDataURL("image/png");
}, only);

await writeFile(join(reviewDir, "layers.png"), Buffer.from(montage.split(",")[1], "base64"));
await browser.close();

console.log(`\n${results.length} plate(s), ${(total / 1024).toFixed(0)} KB total; review at renders/layers.png`);
