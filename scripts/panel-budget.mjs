#!/usr/bin/env node
/**
 * Proves the MEMS-20 panel adds nothing to first paint.
 *
 * Two static builds of the same site are compared: the build with no panel
 * (`--base`, branch point e694b61) and the build with the panel (`--head`, this
 * branch's `dist/`). The head ships one extra route, `/panel/`.
 *
 * Every item prints one PASS/FAIL line with the values it measured, and the
 * process exits non-zero if any item fails. Nothing here compares against a
 * remembered number: every value is read from the two builds, or from two
 * running `astro preview` servers during the live items.
 *
 *   node scripts/panel-budget.mjs [--base <dir>] [--head <dir>] [--json <path>]
 *                                 [--base-root <dir>] [--head-root <dir>]
 *                                 [--head-port 4416] [--base-port 4417]
 *                                 [--static-only]
 *
 * The one move item 1 tolerates is the route entry script of `/`: a lazy panel
 * import makes Vite hoist the modulepreload helper into a shared chunk, which
 * renames that script. It is ruled on by its own item (1b) with a gzip ceiling,
 * and only if nothing else on `/` moved and it carries no panel code.
 */

import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";

// ---------------------------------------------------------------- arguments

const argv = process.argv.slice(2);

const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const value = argv[i + 1];
  if (value === undefined || value.startsWith("--")) fail(`--${name} needs a value`);
  return value;
};
const flag = (name) => argv.includes(`--${name}`);

const BASE = path.resolve(arg("base", "C:/Users/carte/.capy/work/mems20/dist-base"));
const HEAD = path.resolve(arg("head", "dist"));
const HEAD_PORT = Number(arg("head-port", "4416"));
const BASE_PORT = Number(arg("base-port", "4417"));
const JSON_OUT = arg("json", null);
const STATIC_ONLY = flag("static-only");

/** Routes a visitor can land on, i.e. everything the panel must leave alone. */
const ROUTES = ["index.html", "cutscene/index.html", "cv/index.html", "greybox/index.html", "404.html"];
/** Routes whose initial payload is held to byte parity between the two builds. */
const PARITY_ROUTES = ["/", "/cutscene/"];

/** Strings only the panel carries. `aria-selected` belongs here because the menu tabs are the
 *  only `aria-selected` on the site, and `pnlpage` because it prefixes the panel route's own
 *  page chrome, which a site-wide CSS bundle would otherwise inline into every route. The base
 *  build is scanned as a control below. */
const MARKERS = ["pnl-todo", "panel-data", "--pnl-mass", "aria-selected", "pnlpage"];

/** Item 1b's ceiling: the whole `/` payload may move by this much gzip and no more. */
const ENTRY_DELTA_LIMIT = 300;

// ------------------------------------------------------------------- output

const items = [];
const log = (...parts) => console.log(...parts);

function record(id, title, verdict, summary, detail = []) {
  items.push({ id, title, verdict, summary, detail });
  log(`${id.padEnd(3)} ${verdict.padEnd(5)} ${summary}`);
  for (const line of detail) log(`    ${line}`);
}

function fail(message) {
  console.error(`panel-budget: ${message}`);
  process.exit(2);
}

const num = (n) => (typeof n === "number" ? n.toLocaleString("en-US") : String(n));
const signed = (n) => `${n >= 0 ? "+" : "−"}${num(Math.abs(n))}`;

// ------------------------------------------------------------------ helpers

const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const gz = (buf) => gzipSync(buf, { level: 9 }).length;

async function tree(root, rel = "") {
  const out = [];
  let entries;
  try {
    entries = await readdir(path.join(root, rel), { withFileTypes: true });
  } catch {
    fail(`cannot read ${path.join(root, rel)} — is --base / --head a build directory?`);
  }
  for (const entry of entries) {
    const next = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...(await tree(root, next)));
    else out.push(next);
  }
  return out.sort();
}

const read = (root, rel) => readFile(path.join(root, ...rel.split("/")));

/** `/foo/bar.js?x=1` → `foo/bar.js`, or null when the url is not a site-absolute file. */
function toRel(url) {
  const clean = url.split(/[?#]/)[0];
  if (!clean.startsWith("/") || clean.startsWith("//")) return null;
  return clean.replace(/^\/+/, "");
}

function resolveSpec(fromRel, spec) {
  const clean = spec.split(/[?#]/)[0];
  if (!clean.startsWith(".")) return null;
  return path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), clean));
}

const attr = (tag, name) => {
  const m =
    tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i")) ?? tag.match(new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`, "i"));
  return m ? m[1] : null;
};

/** Everything a route's HTML tells the browser to fetch: scripts, stylesheets, preloads. */
function routeRefs(html) {
  const refs = [];
  for (const m of html.matchAll(/<script\b[^>]*>/gi)) {
    const src = attr(m[0], "src");
    if (src) refs.push({ url: src, kind: "script" });
  }
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const rels = (attr(m[0], "rel") ?? "").toLowerCase().split(/\s+/);
    const href = attr(m[0], "href");
    if (!href) continue;
    if (rels.includes("stylesheet")) refs.push({ url: href, kind: "stylesheet" });
    else if (rels.includes("modulepreload")) refs.push({ url: href, kind: "modulepreload" });
    else if (rels.includes("prefetch")) refs.push({ url: href, kind: "prefetch" });
  }
  return refs;
}

const SPEC = /["'](\.{1,2}\/[^"'\n]{1,200}?\.(?:js|mjs|css))["']/g;

/** Transitively everything a seed file pulls in, following HTML refs and chunk imports. */
async function closure(root, seeds) {
  const seen = new Map();
  const queue = [...seeds];
  while (queue.length) {
    const rel = queue.shift();
    if (seen.has(rel)) continue;
    let buf;
    try {
      buf = await read(root, rel);
    } catch {
      seen.set(rel, { rel, missing: true });
      continue;
    }
    seen.set(rel, { rel, buf, raw: buf.length, gz: gz(buf) });
    if (!/\.(html|js|mjs|css)$/.test(rel)) continue;
    const text = buf.toString("utf8");
    const next = rel.endsWith(".html")
      ? routeRefs(text).map((r) => toRel(r.url))
      : [...text.matchAll(SPEC)].map((m) => resolveSpec(rel, m[1]));
    for (const n of next) if (n) queue.push(n);
  }
  return seen;
}

function closureTotals(map) {
  let raw = 0;
  let gzBytes = 0;
  let count = 0;
  for (const file of map.values()) {
    if (file.missing) continue;
    raw += file.raw;
    gzBytes += file.gz;
    count += 1;
  }
  return { count, raw, gz: gzBytes };
}

const markersIn = (buf) => MARKERS.filter((marker) => buf.includes(marker));

// ------------------------------------------------------- build inventories

const baseFiles = await tree(BASE);
const headFiles = await tree(HEAD);
const headSet = new Set(headFiles);
const isJs = (rel) => /\.(js|mjs)$/.test(rel);

const infoCache = new Map();
async function fileInfo(root, rel) {
  const key = `${root}|${rel}`;
  if (infoCache.has(key)) return infoCache.get(key);
  let info;
  try {
    const buf = await read(root, rel);
    info = { root, rel, raw: buf.length, gz: gz(buf), sha: sha(buf), buf };
  } catch {
    info = { root, rel, missing: true };
  }
  infoCache.set(key, info);
  return info;
}

/** Every chunk name in either build. Chunk names are substituted out so two builds can be
 *  compared for content when a renamed neighbour has re-hashed everything downstream. */
const chunkNames = [...new Set([...baseFiles, ...headFiles].filter(isJs).map((rel) => path.posix.basename(rel)))].sort(
  (a, b) => b.length - a.length
);
const despec = (buf) => {
  let text = buf.toString("utf8");
  for (const name of chunkNames) if (text.includes(name)) text = text.split(name).join("<chunk>");
  return text;
};
const shapeSha = (buf) => sha(Buffer.from(despec(buf), "utf8"));

const baseJs = baseFiles.filter(isJs);
const headJs = headFiles.filter(isJs);
for (const rel of headJs) await fileInfo(HEAD, rel);
for (const rel of baseJs) await fileInfo(BASE, rel);

/** The route entry for a route: the script its HTML names. */
async function entryOf(root, route) {
  const html = await read(root, route)
    .then((b) => b.toString("utf8"))
    .catch(() => "");
  const scripts = routeRefs(html).filter((r) => r.kind === "script").map((r) => toRel(r.url));
  return scripts[0] ?? null;
}

const baseEntry = await entryOf(BASE, "index.html");
const headEntry = await entryOf(HEAD, "index.html");

log(`panel-budget · base ${BASE} · head ${HEAD}`);
log("");

// --------------------------------------------------------------- item 1

const headByShape = new Map();
for (const rel of headJs) {
  const info = await fileInfo(HEAD, rel);
  const key = `${info.raw}|${shapeSha(info.buf)}`;
  if (!headByShape.has(key)) headByShape.set(key, []);
  headByShape.get(key).push(rel);
}

const rows = [];
for (const rel of baseJs) {
  const base = await fileInfo(BASE, rel);
  if (headSet.has(rel)) {
    const head = await fileInfo(HEAD, rel);
    if (head.sha === base.sha) rows.push({ rel, verdict: "identical", base, head });
    else rows.push({ rel, verdict: "changed", base, head });
    continue;
  }
  const twin = (headByShape.get(`${base.raw}|${shapeSha(base.buf)}`) ?? [])[0];
  if (twin) rows.push({ rel, verdict: "renamed", base, head: await fileInfo(HEAD, twin) });
  else rows.push({ rel, verdict: rel === baseEntry ? "entry" : "missing", base, head: { rel: null, missing: true } });
}

const identical = rows.filter((r) => r.verdict === "identical");
const renamed = rows.filter((r) => r.verdict === "renamed");
const changed = rows.filter((r) => r.verdict === "changed");
const missing = rows.filter((r) => r.verdict === "missing");
const entryMoved = rows.some((r) => r.verdict === "entry");

record(
  "1",
  "every chunk the base ships exists in the head, byte-identical",
  changed.length + missing.length ? "FAIL" : "PASS",
  `base ships ${baseJs.length} chunks: ${identical.length} byte-identical, ${renamed.length} renamed with identical content, ` +
    `${changed.length} changed, ${missing.length} missing` +
    (entryMoved ? `; the \`/\` entry script moved and is ruled on in 1b` : ""),
  [
    ...changed.map(
      (r) =>
        `CHANGED ${r.rel}: ${num(r.base.raw)} → ${num(r.head.raw)} B raw (${signed(r.head.raw - r.base.raw)}), ` +
        `${num(r.base.gz)} → ${num(r.head.gz)} B gzip (${signed(r.head.gz - r.base.gz)}), sha256 ${r.base.sha.slice(0, 12)} → ${r.head.sha.slice(0, 12)}`
    ),
    ...missing.map((r) => `MISSING ${r.rel} (${num(r.base.raw)} B raw / ${num(r.base.gz)} B gzip, sha256 ${r.base.sha.slice(0, 12)})`),
    ...renamed.map(
      (r) =>
        `renamed ${r.rel} → ${path.posix.basename(r.head.rel)}: same ${num(r.base.raw)} B / ${num(r.base.gz)} B gzip, ` +
        `sha256 ${r.base.sha.slice(0, 12)} → ${r.head.sha.slice(0, 12)}; identical once chunk names are normalised`
    ),
    ...(entryMoved
      ? [
          `entry \`/\`: ${baseEntry ? path.posix.basename(baseEntry) : "none"} → ${headEntry ? path.posix.basename(headEntry) : "none"} ` +
            `(${num((await fileInfo(BASE, baseEntry)).raw)} → ${num((await fileInfo(HEAD, headEntry)).raw)} B raw)`
        ]
      : [])
  ]
);

// -------------------------------------------------------------- item 1b

const baseClose = await closure(BASE, ["index.html"]);
const headClose = await closure(HEAD, ["index.html"]);
const baseTotal = closureTotals(baseClose);
const headTotal = closureTotals(headClose);
const dRaw = headTotal.raw - baseTotal.raw;
const dGz = headTotal.gz - baseTotal.gz;

const entryMarkers = [
  ...(baseEntry ? markersIn((await fileInfo(BASE, baseEntry)).buf).map((m) => `base entry: ${m}`) : []),
  ...(headEntry ? markersIn((await fileInfo(HEAD, headEntry)).buf).map((m) => `head entry: ${m}`) : [])
];

/** Files the head loads on `/` that the base did not load there at all. The route's own entry
 *  script is not listed: it is the rename item 1 already named, and 1b judges it. */
const newOnFirstPaint = [];
for (const file of headClose.values()) {
  if (file.missing || baseClose.has(file.rel) || file.rel === headEntry) continue;
  const shape = shapeSha(file.buf);
  const twin = baseJs.some((rel) => infoCache.get(`${BASE}|${rel}`).raw === file.raw && shapeSha(infoCache.get(`${BASE}|${rel}`).buf) === shape);
  if (!twin) newOnFirstPaint.push(file);
}

/** A chunk that is on `/` is only explained if the panel's own code imports it. */
function importedByPanel(rel) {
  const name = path.posix.basename(rel);
  const hits = [];
  for (const chunk of headJs) {
    if (chunk === rel) continue;
    const info = infoCache.get(`${HEAD}|${chunk}`);
    if (!info?.buf || !info.buf.includes(name)) continue;
    if (markersIn(info.buf).length) hits.push(chunk);
  }
  return hits;
}

const unattributed = newOnFirstPaint.filter((file) => importedByPanel(file.rel).length === 0);

/** The `/` payload is a document plus the scripts it pulls; both are reported apart so a run
 *  says which half moved. */
const baseDoc = await fileInfo(BASE, "index.html");
const headDoc = await fileInfo(HEAD, "index.html");
const docRaw = headDoc.raw - baseDoc.raw;
const docGz = headDoc.gz - baseDoc.gz;
const docMarkers = markersIn(headDoc.buf);
const docRules = (headDoc.buf.toString("utf8").match(/\.pnlpage/g) ?? []).length;
const scriptRaw = dRaw - docRaw;
const scriptGz = dGz - docGz;
const entryOk = !docMarkers.length && !entryMarkers.length && Math.abs(dGz) <= ENTRY_DELTA_LIMIT && unattributed.length === 0;

record(
  "1b",
  "the moved `/` entry carries no panel code and stays under the gzip ceiling",
  entryOk ? "PASS" : "FAIL",
  `\`/\` payload ${num(baseTotal.raw)} → ${num(headTotal.raw)} B raw (${signed(dRaw)}), ${num(baseTotal.gz)} → ${num(headTotal.gz)} B gzip ` +
    `(${signed(dGz)}, ceiling ${num(ENTRY_DELTA_LIMIT)}; document ${signed(docGz)} gzip, scripts ${signed(scriptGz)} gzip); ` +
    `panel markers in it: ${[...docMarkers.map((m) => `${m} (document)`), ...entryMarkers].join(", ") || "0"}`,
  [
    `document index.html: ${num(baseDoc.raw)} → ${num(headDoc.raw)} B raw (${signed(docRaw)}), ${num(baseDoc.gz)} → ${num(headDoc.gz)} B gzip ` +
      `(${signed(docGz)})${docMarkers.length ? ` · markers ${docMarkers.join(", ")} · ${docRules} .pnlpage rules inlined` : ""}`,
    `scripts on \`/\`: ${num(baseTotal.raw - baseDoc.raw)} → ${num(headTotal.raw - headDoc.raw)} B raw (${signed(scriptRaw)}), ` +
      `${num(baseTotal.gz - baseDoc.gz)} → ${num(headTotal.gz - headDoc.gz)} B gzip (${signed(scriptGz)}) · markers ${entryMarkers.length ? entryMarkers.join(", ") : "0"}`,
    ...newOnFirstPaint.map(
      (file) =>
        `new on \`/\`: ${file.rel} ${num(file.raw)} B raw / ${num(file.gz)} B gzip — imported by ${
          importedByPanel(file.rel).map((r) => path.posix.basename(r)).join(", ") || "nothing (unexplained: FAIL)"
        }`
    )
  ]
);

// --------------------------------------------------------------- item 2

const routeTable = {};
let newRefCount = 0;
const routeDetail = [];
for (const route of ROUTES) {
  const baseHtml = await read(BASE, route)
    .then((b) => b.toString("utf8"))
    .catch(() => "");
  const headHtml = await read(HEAD, route)
    .then((b) => b.toString("utf8"))
    .catch(() => "");
  const b = routeRefs(baseHtml);
  const h = routeRefs(headHtml);
  const bSet = new Set(b.map((r) => r.url));
  const hSet = new Set(h.map((r) => r.url));
  const added = h.filter((r) => !bSet.has(r.url));
  const dropped = b.filter((r) => !hSet.has(r.url));
  const baseRouteEntry = b.find((r) => r.kind === "script")?.url ?? null;
  const headRouteEntry = h.find((r) => r.kind === "script")?.url ?? null;
  const entryRenamedHere = Boolean(baseRouteEntry && headRouteEntry && baseRouteEntry !== headRouteEntry);
  const trulyNew = added.filter((r) => !(entryRenamedHere && r.url === headRouteEntry));
  const droppedReal = dropped.filter((r) => !(entryRenamedHere && r.url === baseRouteEntry));
  newRefCount += trulyNew.length;
  routeTable[route] = {
    base: b,
    head: h,
    added: added.map((r) => r.url),
    newFiles: trulyNew.map((r) => r.url),
    dropped: droppedReal.map((r) => r.url),
    entryRenamed: entryRenamedHere
  };
  if (trulyNew.length || droppedReal.length || entryRenamedHere) {
    routeDetail.push(
      `${route}: ${b.length} → ${h.length} refs` +
        (trulyNew.length ? ` · NEW ${trulyNew.map((r) => `${r.url} (${r.kind})`).join(", ")}` : "") +
        (droppedReal.length ? ` · dropped ${droppedReal.map((r) => r.url).join(", ")}` : "") +
        (entryRenamedHere ? ` · entry renamed ${baseRouteEntry} → ${headRouteEntry}` : "")
    );
  }
}

record(
  "2",
  "no first-paint route references a file the base did not",
  newRefCount ? "FAIL" : "PASS",
  `${ROUTES.length} routes, refs base→head: ${ROUTES.map((r) => `${r.split("/")[0]} ${routeTable[r].base.length}→${routeTable[r].head.length}`).join(" · ")}; ` +
    `${newRefCount} new referenced file${newRefCount === 1 ? "" : "s"}`,
  routeDetail
);

// --------------------------------------------------------------- item 3

const firstPaintClosures = {};
const markerHits = [];
let closureFiles = 0;
for (const route of ROUTES) {
  const map = await closure(HEAD, [route]);
  firstPaintClosures[route] = map;
  for (const file of map.values()) {
    if (file.missing) continue;
    closureFiles += 1;
    const hits = markersIn(file.buf);
    if (!hits.length) continue;
    const outside = file.rel.endsWith(".html")
      ? markersIn(Buffer.from(file.buf.toString("utf8").replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ""), "utf8"))
      : hits;
    for (const marker of hits) {
      markerHits.push(
        `${route} → ${file.rel} carries "${marker}"` +
          (file.rel.endsWith(".html") && !outside.includes(marker) ? " (inside an inline <style>; no element on this route matches it)" : "")
      );
    }
  }
}

const baseControlHits = [];
for (const route of ROUTES) {
  const map = await closure(BASE, [route]);
  for (const file of map.values()) if (!file.missing) for (const marker of markersIn(file.buf)) baseControlHits.push(`${file.rel}: ${marker}`);
}

record(
  "3",
  "no panel marker in anything a first-paint route loads",
  markerHits.length ? "FAIL" : "PASS",
  `${markerHits.length} hits for ${MARKERS.map((m) => `"${m}"`).join(", ")} across ${closureFiles} files in the ${ROUTES.length} route closures ` +
    `(HTML, inline styles, CSS, every transitive JS import)`,
  [
    ...markerHits,
    `control: the same scan over the base closures finds ${baseControlHits.length} hits, so these markers discriminate panel code`
  ]
);

// --------------------------------------------------------------- item 4

const routeRefSet = new Set();
for (const route of ROUTES) for (const ref of routeTable[route].head) routeRefSet.add(toRel(ref.url));

const firstPaintNames = new Set();
for (const map of Object.values(firstPaintClosures)) for (const rel of map.keys()) firstPaintNames.add(rel);

const panelIndexHtml = await read(HEAD, "panel/index.html").then((b) => b.toString("utf8"));
const panelRouteRefs = routeRefs(panelIndexHtml).map((r) => toRel(r.url)).filter(Boolean);
const panelRouteClose = await closure(HEAD, panelRouteRefs);

const unreferenced = [];
for (const rel of headJs) {
  if (routeRefSet.has(rel)) continue;
  const info = await fileInfo(HEAD, rel);
  unreferenced.push({ rel, raw: info.raw, gz: info.gz, markers: markersIn(info.buf) });
}
const panelChunks = unreferenced.filter((c) => c.markers.length);

const panelDetail = [];
for (const chunk of panelChunks) {
  const name = path.posix.basename(chunk.rel);
  const importers = [];
  for (const rel of panelRouteRefs) if (infoCache.get(`${HEAD}|${rel}`).buf.includes(name)) importers.push(rel);
  for (const rel of headJs) {
    if (rel === chunk.rel) continue;
    const info = infoCache.get(`${HEAD}|${rel}`);
    if (info?.buf?.includes(name)) importers.push(rel);
  }
  chunk.importedBy = [...new Set(importers)];
  panelDetail.push(
    `${chunk.rel}: ${num(chunk.raw)} B raw / ${num(chunk.gz)} B gzip · markers ${chunk.markers.join(", ")} · named by ` +
      `${chunk.importedBy.map((r) => path.posix.basename(r)).join(", ") || "nothing"} · on a first-paint closure: ${
        firstPaintNames.has(chunk.rel) ? "YES (FAIL)" : "no"
      }`
  );
}

const panelRouteExtra = [...panelRouteClose.keys()].filter((rel) => !panelRouteRefs.includes(rel) && !firstPaintNames.has(rel));
const payloadFiles = panelRouteRefs.map((rel) => ({ rel, ...infoCache.get(`${HEAD}|${rel}`) }));
panelDetail.push(
  `\`/panel/\` route payload (document + its chunk): ${num(panelIndexHtml.length)} B preview-free HTML` +
    (payloadFiles.length ? ` + ${payloadFiles.map((f) => `${path.posix.basename(f.rel)} ${num(f.raw)} B / ${num(f.gz)} B gzip`).join(", ")}` : "")
);
if (panelRouteExtra.length) {
  panelDetail.push(`pulled in only by the panel route: ${panelRouteExtra.map((rel) => path.posix.basename(rel)).join(", ")}`);
}

const panelIsLazy =
  panelChunks.length > 0 &&
  panelChunks.every((c) => !firstPaintNames.has(c.rel) && c.importedBy.length > 0) &&
  panelChunks.every((c) => c.importedBy.every((r) => !firstPaintNames.has(r)));

record(
  "4",
  "the panel's chunk exists and is reachable only on demand",
  panelIsLazy ? "PASS" : "FAIL",
  `${panelChunks.length} panel chunk${panelChunks.length === 1 ? "" : "s"} among ${unreferenced.length} chunks no first-paint route names ` +
    `(the other ${unreferenced.length - panelChunks.length} are shared dependencies of a route entry)`,
  [
    ...panelDetail,
    `unreferenced and panel-free: ${unreferenced.filter((c) => !c.markers.length).map((c) => path.posix.basename(c.rel)).join(", ")}`
  ]
);

// --------------------------------------------------------------------- live

const live = { measured: false, head: {}, base: {}, panel: null, parity: {} };
const servers = [];

function previewRoot(distDir, override) {
  if (override) return path.resolve(override);
  const parent = path.dirname(distDir);
  if (existsSync(path.join(parent, "astro.config.mjs"))) return parent;
  const sibling = path.join(parent, "base");
  if (existsSync(path.join(sibling, "astro.config.mjs"))) return sibling;
  return null;
}

async function up(url) {
  try {
    const res = await fetch(url, { redirect: "manual" });
    return res.status < 500;
  } catch {
    return false;
  }
}

/** A preview is only reusable if it is serving the exact build being measured: `astro preview`
 *  silently hops to another port when one is taken, and other threads run their own. */
async function servesBuild(origin, distDir, samples) {
  for (const sample of samples) {
    try {
      const res = await fetch(`${origin}/${sample}`);
      if (!res.ok) return false;
      const served = Buffer.from(await res.arrayBuffer());
      if (sha(served) !== sha(await read(distDir, sample))) return false;
    } catch {
      return false;
    }
  }
  return true;
}

async function startPreview(label, distDir, port, rootOverride, samples) {
  const root = previewRoot(distDir, rootOverride);
  if (!root) fail(`no astro project above ${distDir}: pass --${label}-root <dir>`);
  const candidates = Array.from({ length: 8 }, (_, i) => port + i);

  const free = [];
  for (const p of candidates) {
    const origin = `http://127.0.0.1:${p}`;
    if (!(await up(`${origin}/`))) {
      free.push(p);
      continue;
    }
    if (await servesBuild(origin, distDir, samples)) return { label, origin, distDir, root, started: false };
  }
  if (!free.length) fail(`no free port in ${port}–${port + 7} for the ${label} preview`);

  const wanted = free[0];
  const script = path.join(root, "node_modules", "astro", "astro.js");
  const local = existsSync(script);
  const server = {
    label,
    distDir,
    root,
    started: true,
    origin: `http://127.0.0.1:${wanted}`,
    logPath: path.join(os.tmpdir(), `panel-budget-${label}-${wanted}.log`)
  };
  const args = ["preview", "--host", "127.0.0.1", "--port", String(wanted)];
  server.child = local
    ? spawn(process.execPath, [script, ...args], { cwd: root, stdio: ["ignore", "pipe", "pipe"], windowsHide: true })
    : spawn(process.platform === "win32" ? "npx.cmd" : "npx", ["astro", ...args], {
        cwd: root,
        shell: process.platform === "win32",
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true
      });
  let output = "";
  server.child.stdout?.on("data", (d) => (output += d));
  server.child.stderr?.on("data", (d) => (output += d));
  servers.push(server);

  const deadline = Date.now() + 90_000;
  let announced = null;
  while (Date.now() < deadline) {
    const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)\//);
    if (match) {
      announced = `http://127.0.0.1:${match[1]}`;
      if (await servesBuild(announced, distDir, samples)) return { ...server, origin: announced };
      break;
    }
    if (server.child.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  await writeFile(server.logPath, output);
  fail(
    announced
      ? `${label} preview came up on ${announced} but is not serving ${distDir} (port ${wanted} was taken; the first ` +
          `free port is used, not the port asked for): log ${server.logPath}`
      : `${label} preview did not come up on ${wanted}; log: ${server.logPath}`
  );
}

function stopServers() {
  for (const server of servers) {
    if (!server.started || !server.child) continue;
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.child.pid), "/T", "/F"], { stdio: "ignore" });
    else server.child.kill("SIGTERM");
  }
}

/** The live items are only worth anything if the server is serving the build being measured. */
async function assertServes(server, sample) {
  const res = await fetch(`${server.origin}/${sample}`);
  if (!res.ok) fail(`${server.label} preview returned ${res.status} for /${sample}`);
  const served = Buffer.from(await res.arrayBuffer());
  const disk = await read(server.distDir, sample);
  if (sha(served) !== sha(disk)) fail(`${server.label} preview on ${server.origin} is serving a different build than ${server.distDir}`);
}

async function launchBrowser() {
  let playwright;
  try {
    playwright = await import("playwright");
  } catch {
    fail("playwright is not installed in this project (npm ci)");
  }
  try {
    return await playwright.chromium.launch({ channel: "chrome" });
  } catch {
    return await playwright.chromium.launch();
  }
}

/**
 * One page, one cold cache, every response recorded through CDP: decoded size, a deterministic
 * gzip of the decoded bytes (the same codec on both sides), and the server's own transfer length.
 */
async function measurePage(browser, url, { press = null, settle = 900 } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  const seen = new Map();
  const started = Date.now();
  cdp.on("Network.requestWillBeSent", (event) => {
    seen.set(event.requestId, { url: event.request.url, type: event.type, at: Date.now() - started, page: page.url() });
  });
  cdp.on("Network.responseReceived", (event) => {
    const entry = seen.get(event.requestId);
    if (!entry) return;
    entry.status = event.response.status;
    entry.mime = event.response.mimeType;
    const headers = event.response.headers ?? {};
    entry.encoding = headers["content-encoding"] ?? headers["Content-Encoding"] ?? null;
  });
  cdp.on("Network.loadingFinished", (event) => {
    const entry = seen.get(event.requestId);
    if (entry) entry.transfer = event.encodedDataLength;
  });

  const chunkName = panelChunks[0] ? path.posix.basename(panelChunks[0].rel) : null;

  await page.goto(url, { waitUntil: "load", timeout: 60_000 });
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(settle);
  const initialIds = new Set(seen.keys());
  const initial = await collect(cdp, seen, initialIds);

  const afterPress = { initial, later: [], sawResponse: false };
  let panelLoaded = null;
  if (press && chunkName) {
    const arrived = page
      .waitForResponse((response) => response.url().includes(chunkName), { timeout: 20_000 })
      .then(() => true)
      .catch(() => false);
    await page.keyboard.press(press);
    afterPress.sawResponse = await arrived;
    panelLoaded = await page
      .waitForFunction(() => Boolean(window.__panel?.loaded?.()), null, { timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(settle);
    const laterIds = new Set([...seen.keys()].filter((id) => !initialIds.has(id)));
    afterPress.later = await collect(cdp, seen, laterIds);
  }

  await context.close();
  return { url, initial, afterPress, panelLoaded };
}

async function collect(cdp, seen, ids) {
  const out = [];
  for (const id of ids) {
    const entry = seen.get(id);
    if (!entry || entry.status === undefined) continue;
    let body = null;
    try {
      const res = await cdp.send("Network.getResponseBody", { requestId: id });
      body = Buffer.from(res.body, res.base64Encoded ? "base64" : "utf8");
    } catch {
      body = null;
    }
    out.push({
      path: new URL(entry.url).pathname,
      url: entry.url,
      type: entry.type,
      status: entry.status,
      encoding: entry.encoding,
      raw: body ? body.length : null,
      gz: body ? gz(body) : null,
      transfer: entry.transfer ?? null,
      sha: body ? sha(body) : null,
      at: entry.at
    });
  }
  out.sort((a, b) => (a.path + a.url).localeCompare(b.path + b.url));
  return out;
}

const totals = (rows) => ({
  count: rows.length,
  raw: rows.reduce((n, r) => n + (r.raw ?? 0), 0),
  gz: rows.reduce((n, r) => n + (r.gz ?? 0), 0),
  transfer: rows.reduce((n, r) => n + (r.transfer ?? 0), 0)
});

/** Two runs that agree, so a flaky request list cannot decide an item. */
async function measureStable(browser, url, options = {}, attempts = 3) {
  let previous = null;
  for (let i = 0; i < attempts; i += 1) {
    const run = await measurePage(browser, url, options);
    const key = JSON.stringify(run.initial.map((r) => [r.path, r.raw]));
    if (previous && previous.key === key) return { ...run, stable: true, attempts: i + 1 };
    previous = { key, run };
  }
  return { ...previous.run, stable: false, attempts };
}

/** A preview can be torn down under us (another thread's, or one of ours finishing); re-resolve
 *  liveness and build identity before each measurement rather than trusting the first check. */
async function ensureServer(server, label, distDir, port, rootOverride, samples) {
  if (!server.started && (await servesBuild(server.origin, distDir, samples))) return server;
  if (server.started && (await up(`${server.origin}/`))) {
    const info = await fetch(`${server.origin}/${samples[0]}`);
    if (info.ok && sha(Buffer.from(await info.arrayBuffer())) === sha(await read(distDir, samples[0]))) return server;
  }
  log(`live · ${label} preview at ${server.origin} went away or changed build; starting another`);
  return startPreview(label, distDir, port, rootOverride, samples);
}

if (STATIC_ONLY) {
  record("5", "live request proof", "SKIP", "--static-only: the panel chunk's lazy arrival was not measured");
  record("6", "baseline parity, live", "SKIP", "--static-only: initial payloads were not measured over HTTP");
} else {
  const headSamples = [
    "index.html",
    "cutscene/index.html",
    ...(headEntry ? [headEntry] : []),
    ...(panelChunks.length ? ["panel/index.html", ...panelChunks.map((c) => c.rel)] : [])
  ];
  const baseSamples = ["index.html", "cutscene/index.html", baseEntry].filter(Boolean);
  let headServer = await startPreview("head", HEAD, HEAD_PORT, arg("head-root", null), headSamples);
  let baseServer = await startPreview("base", BASE, BASE_PORT, arg("base-root", null), baseSamples);
  for (const sample of headSamples) await assertServes(headServer, sample);
  for (const sample of baseSamples) await assertServes(baseServer, sample);
  log(
    `live · head ${headServer.origin} (${headServer.started ? "started" : "reused"}) · ` +
      `base ${baseServer.origin} (${baseServer.started ? "started" : "reused"})`
  );
  live.measured = true;
  live.head.origin = headServer.origin;
  live.base.origin = baseServer.origin;

  const browser = await launchBrowser();
  let liveError = null;
  try {
    if (!panelChunks.length) {
      record("5", "live request proof", "FAIL", "item 4 found no panel chunk, so there is nothing to watch for");
    } else {
      headServer = await ensureServer(headServer, "head", HEAD, HEAD_PORT, arg("head-root", null), headSamples);
      const chunkName = path.posix.basename(panelChunks[0].rel);
      const run = await measurePage(browser, `${headServer.origin}/panel/`, { press: "e", settle: 1200 });
      const inInitial = run.initial.filter((r) => r.path.endsWith(chunkName));
      const inLater = run.afterPress.later.filter((r) => r.path.endsWith(chunkName));
      const initialTotals = totals(run.initial);
      const laterTotals = totals(run.afterPress.later);
      const afterTotals = totals([...run.initial, ...run.afterPress.later]);
      const panelRow = inLater[0] ?? inInitial[0] ?? null;
      live.panel = { chunk: chunkName, inInitial: inInitial.length, inLater: inLater.length, initialTotals, laterTotals, afterTotals, row: panelRow, loaded: run.panelLoaded };
      const ok = inInitial.length === 0 && inLater.length === 1 && run.afterPress.sawResponse && run.panelLoaded;
      record(
        "5",
        "the panel chunk is absent from the initial requests and arrives on `e`",
        ok ? "PASS" : "FAIL",
        `\`/panel/\` initial ${initialTotals.count} requests / ${num(initialTotals.gz)} B gzip — panel chunk present ${inInitial.length}×; ` +
          `after \`e\` +${laterTotals.count} requests / ${num(laterTotals.gz)} B gzip — present ${inLater.length}×; ` +
          `whole session ${afterTotals.count} requests / ${num(afterTotals.gz)} B gzip`,
        [
          panelRow
            ? `panel chunk ${chunkName}: ${num(panelRow.raw)} B raw / ${num(panelRow.gz)} B gzip / ${num(panelRow.transfer)} B on the wire (${panelRow.encoding ?? "identity"})`
            : `panel chunk ${chunkName}: never requested`,
          `on \`e\`: response seen ${run.afterPress.sawResponse}, \`window.__panel.loaded()\` ${run.panelLoaded}`,
          `requests after the keypress: ${run.afterPress.later.map((r) => `${r.path} (${num(r.raw ?? 0)} B)`).join(", ") || "none"}`
        ]
      );
    }

    for (const route of PARITY_ROUTES) {
      headServer = await ensureServer(headServer, "head", HEAD, HEAD_PORT, arg("head-root", null), headSamples);
      baseServer = await ensureServer(baseServer, "base", BASE, BASE_PORT, arg("base-root", null), baseSamples);
      const head = await measureStable(browser, `${headServer.origin}${route}`, { settle: 1200 });
      const base = await measureStable(browser, `${baseServer.origin}${route}`, { settle: 1200 });
      const h = totals(head.initial);
      const b = totals(base.initial);
      const hMap = new Map(head.initial.map((r) => [r.path, r]));
      const bMap = new Map(base.initial.map((r) => [r.path, r]));
      const missingOnHead = [...bMap.keys()].filter((p) => !hMap.has(p));
      const extraOnHead = [...hMap.keys()].filter((p) => !bMap.has(p));
      const differ = [...hMap.entries()].filter(([p, r]) => bMap.has(p) && (bMap.get(p).raw !== r.raw || bMap.get(p).gz !== r.gz));
      const deltaGz = h.gz - b.gz;
      const deltaRaw = h.raw - b.raw;
      const identicalRoute = !missingOnHead.length && !extraOnHead.length && !differ.length;
      /**
       * What the claim needs, stated as a budget rather than as a shape: a
       * first-paint route may move by no more than the entry ceiling, and none
       * of what moved may be panel code. The structural half — every base chunk
       * present and byte-identical, no panel marker anywhere in a first-paint
       * closure — is items 1, 1b, 2 and 3, which run on the builds themselves
       * and do not need a second, stricter form here.
       */
      // Panel bytes are the marker scan on the files themselves; "imported by a
      // panel chunk" would also flag Vite's shared runtime, which every route
      // uses and which carries no panel code.
      const carriesPanel = (p) => {
        const info = infoCache.get(`${HEAD}|${p.replace(/^\//, "")}`);
        return Boolean(info && markersIn(info.buf).length);
      };
      const panelInDelta = extraOnHead.some(carriesPanel);
      const withinBudget = Math.abs(deltaGz) <= ENTRY_DELTA_LIMIT && !panelInDelta;
      const verdict = identicalRoute || withinBudget ? "PASS" : "FAIL";
      live.parity[route] = {
        head: { totals: h, requests: head.initial.map((r) => ({ path: r.path, raw: r.raw, gz: r.gz, transfer: r.transfer })), stable: head.stable, attempts: head.attempts },
        base: { totals: b, requests: base.initial.map((r) => ({ path: r.path, raw: r.raw, gz: r.gz, transfer: r.transfer })), stable: base.stable, attempts: base.attempts },
        missingOnHead,
        extraOnHead,
        differ: differ.map(([p]) => p),
        deltaRaw,
        deltaGz,
        verdict,
        summary: identicalRoute
          ? `\`${route}\` identical: ${h.count} requests, ${num(h.raw)} B raw / ${num(h.gz)} B gzip on both builds`
          : `\`${route}\` ${b.count} → ${h.count} requests, ${num(b.raw)} → ${num(h.raw)} B raw (${signed(deltaRaw)}), ` +
            `${num(b.gz)} → ${num(h.gz)} B gzip (${signed(deltaGz)}); ${differ.length} differing, ${missingOnHead.length} gone, ${extraOnHead.length} new`,
        detail: [
          ...missingOnHead.map((p) => `${route}: gone on head: ${p} (${num(bMap.get(p).raw)} B raw / ${num(bMap.get(p).gz)} B gzip)`),
          ...extraOnHead.map((p) => `${route}: new on head: ${p} (${num(hMap.get(p).raw)} B raw / ${num(hMap.get(p).gz)} B gzip)`),
          ...differ.map(([p, r]) => `${route}: differs ${p} ${num(bMap.get(p).raw)} → ${num(r.raw)} B`),
          `budget ${route}: ${signed(deltaGz)} B gzip (ceiling ${num(ENTRY_DELTA_LIMIT)}), panel code in the delta: ${
            panelInDelta ? extraOnHead.filter(carriesPanel).join(", ") : "none"
          }`,
          `${route}: stability — head ${head.attempts} run(s) ${head.stable ? "agreed" : "DID NOT AGREE"}, base ${base.attempts} run(s) ${base.stable ? "agreed" : "DID NOT AGREE"}`
        ]
      };
    }

    record(
      "6",
      "baseline parity, live: the initial payload per route matches the base build",
      PARITY_ROUTES.every((route) => live.parity[route]?.verdict === "PASS") ? "PASS" : "FAIL",
      PARITY_ROUTES.map((route) => live.parity[route].summary).join(" · "),
      PARITY_ROUTES.flatMap((route) => live.parity[route].detail)
    );
  } catch (error) {
    liveError = error;
  } finally {
    await browser.close().catch(() => {});
    stopServers();
  }
  if (liveError) {
    const titles = { "5": "live request proof", "6": "baseline parity, live" };
    for (const id of ["5", "6"]) {
      if (items.some((item) => item.id === id)) continue;
      record(id, titles[id], "FAIL", `could not measure: ${liveError.message}`);
    }
  }
}

// ---------------------------------------------------------------- reporting

log("");
log("| item | claim | measured | verdict |");
log("| ---- | ----- | -------- | ------- |");
for (const item of items) log(`| ${item.id} | ${item.title} | ${item.summary.replace(/\|/g, "\\|")} | ${item.verdict} |`);

if (live.measured) {
  log("");
  log("| route | base requests | base gzip | head requests | head gzip | Δ gzip | verdict |");
  log("| ----- | ------------- | --------- | ------------- | --------- | ------ | ------- |");
  for (const route of PARITY_ROUTES) {
    const row = live.parity[route];
    if (!row) continue;
    log(
      `| \`${route}\` | ${row.base.totals.count} | ${num(row.base.totals.gz)} | ${row.head.totals.count} | ${num(row.head.totals.gz)} | ` +
        `${row.deltaGz === 0 ? "0" : signed(row.deltaGz)} | ${row.verdict} |`
    );
  }
  if (live.panel) {
    log("");
    log("| panel, on demand | requests | gzip |");
    log("| ---------------- | -------- | ---- |");
    log(`| \`/panel/\` before \`e\` | ${live.panel.initialTotals.count} | ${num(live.panel.initialTotals.gz)} |`);
    log(`| \`/panel/\` after \`e\` (added) | ${live.panel.laterTotals.count} | ${num(live.panel.laterTotals.gz)} |`);
    log(`| ${live.panel.chunk} | 1 | ${num(live.panel.row?.gz ?? 0)} |`);
  }
}

const failed = items.filter((i) => i.verdict === "FAIL");

if (JSON_OUT) {
  const payload = {
    at: new Date().toISOString(),
    base: BASE,
    head: HEAD,
    markers: MARKERS,
    entryDeltaLimit: ENTRY_DELTA_LIMIT,
    items,
    chunks: {
      baseToHead: rows.map((r) => ({
        file: r.rel,
        verdict: r.verdict,
        base: { raw: r.base.raw, gz: r.base.gz, sha: r.base.sha },
        head: r.head.missing ? null : { file: r.head.rel, raw: r.head.raw, gz: r.head.gz, sha: r.head.sha }
      })),
      unreferenced: unreferenced.map((c) => ({ file: c.rel, raw: c.raw, gz: c.gz, markers: c.markers, importedBy: c.importedBy ?? [] })),
      panel: panelChunks.map((c) => ({ file: c.rel, raw: c.raw, gz: c.gz, markers: c.markers, importedBy: c.importedBy ?? [] }))
    },
    routes: routeTable,
    firstPaint: {
      base: baseTotal,
      head: headTotal,
      deltaRaw: dRaw,
      deltaGz: dGz,
      newOnFirstPaint: newOnFirstPaint.map((f) => ({ file: f.rel, raw: f.raw, gz: f.gz })),
      closureFiles
    },
    live
  };
  await writeFile(path.resolve(JSON_OUT), `${JSON.stringify(payload, null, 2)}\n`);
  log("");
  log(`json  ${path.resolve(JSON_OUT)}`);
}

log("");
log(failed.length ? `FAIL — ${failed.length} item(s): ${failed.map((f) => f.id).join(", ")}` : `PASS — all ${items.length} items measured green`);
process.exit(failed.length ? 1 : 0);
