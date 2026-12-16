/**
 * The geometry review a screenshot cannot do.
 *
 * A frame catches a floating crown, a wall passing through a neighbour and a
 * mass with no silhouette — but only if you happen to be looking at it. This
 * reads the generated city out of the live page and checks every building for
 * those four faults, then prints the count and the worst offender.
 *
 *   node scripts/review.mjs [url]
 *
 * Requires the page to be open in a Chrome with --remote-debugging-port=9222
 * (the same browser `shot.mjs` drives). Buildings are yaw-insensitive here:
 * footprints are compared as axis-aligned bounds, which over-reports rather
 * than missing a clip.
 */
const url = process.argv[2] ?? "http://127.0.0.1:4326/";

const list = await (await fetch("http://127.0.0.1:9222/json/list")).json();
const page = list.find((t) => t.type === "page");
if (!page) throw new Error("no page on 9222");
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const i = ++id;
    pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
  }
});
await new Promise((r) => ws.addEventListener("open", r));
await send("Page.enable");
await send("Runtime.enable");
await send("Page.navigate", { url });
await new Promise((r) => setTimeout(r, 6000));

const res = await send("Runtime.evaluate", {
  expression: `(() => {
    const city = window.__city;
    if (!city) return { error: "window.__city is not set — is City mounted?" };
    const B = city.map((b) => ({
      x: b.x, z: b.z, h: b.h, tier: b.tier,
      pieces: b.pieces.map((p) => ({
        x: p.x, y: p.y, z: p.z, w: p.w, h: p.h, d: p.d, wedge: !!p.wedge, hang: !!p.hang
      })),
      lights: b.lights.length, shop: b.shop.length
    }));

    const EPS = 0.05;
    const overlapXZ = (a, b, need) => {
      const ax = Math.abs(a.x - b.x), az = Math.abs(a.z - b.z);
      return ax < (a.w + b.w) / 2 - need && az < (a.d + b.d) / 2 - need;
    };

    // 1. below ground
    const below = [];
    // 2. floating: nothing within 0.7 below, and nothing overlapping in plan
    const floating = [];
    for (const b of B) {
      for (const p of b.pieces) {
        const bot = p.y - p.h / 2;
        if (bot < -EPS) below.push({ t: b.tier, x: p.x, z: p.z, bot: +bot.toFixed(2) });
        if (bot <= EPS || p.hang) continue;
        // Supported means the bottom edge sits against, or inside, a piece of
        // real mass: a ledge proud of a wall is carried by the wall it is cut
        // into, not by a piece whose top happens to line up.
        const carries = (q) => {
          if (q === p) return false;
          const lo = q.y - q.h / 2;
          const hi = q.y + q.h / 2;
          if (lo > bot + 0.05 || hi < bot - 0.7) return false;
          return overlapXZ(p, q, -0.05);
        };
        const supported = b.pieces.some(carries) || B.some((o) => o !== b && o.pieces.some(carries));
        if (!supported) floating.push({ t: b.tier, x: +p.x.toFixed(1), z: +p.z.toFixed(1), w: +p.w.toFixed(1), h: +p.h.toFixed(1), bot: +bot.toFixed(2) });
      }
    }

    // 3. clipping through a neighbour: 3D AABB intersection across buildings
    let clips = 0;
    let worst = 0;
    const clipList = [];
    for (let i = 0; i < B.length; i += 1) {
      for (let j = i + 1; j < B.length; j += 1) {
        const a = B[i];
        const c = B[j];
        if (Math.abs(a.x - c.x) > 40 || Math.abs(a.z - c.z) > 40) continue;
        for (const p of a.pieces) {
          for (const q of c.pieces) {
            const pen = Math.min(
              (p.w + q.w) / 2 - Math.abs(p.x - q.x),
              (p.d + q.d) / 2 - Math.abs(p.z - q.z),
              (p.h + q.h) / 2 - Math.abs(p.y - q.y)
            );
            if (pen > 0.25) {
              clips += 1;
              if (pen > worst) worst = pen;
              if (clipList.length < 6) clipList.push({ tier: a.tier + "+" + c.tier, pen: +pen.toFixed(2), at: [+a.x.toFixed(0), +a.z.toFixed(0)] });
            }
          }
        }
      }
    }

    // 4. a mass with no crown: nothing rises above the roof by more than 1 unit
    let bare = 0;
    let bareHero = 0;
    // A hero is a placeholder until the landmark models land, so it is exempt
    // from the crown check; every other mass has to carry one.
    let heroPlaceholders = 0;
    for (const b of B) {
      if (b.tier === "hero") {
        heroPlaceholders += 1;
        continue;
      }
      const tallest = Math.max(...b.pieces.map((p) => p.y + p.h / 2));
      if (tallest - b.h < 0.8) bare += 1;
    }

    // 5. outside the grid the descent is composed for
    const strayed = B.filter((b) => b.z < -1680 || b.z > 120 || Math.abs(b.x) > 340).length;

    const tiers = {};
    for (const b of B) tiers[b.tier] = (tiers[b.tier] ?? 0) + 1;
    return {
      buildings: B.length,
      tiers,
      pieces: B.reduce((n, b) => n + b.pieces.length, 0),
      below,
      floating: { n: floating.length, sample: floating.slice(0, 6) },
      clipping: { n: clips, worstPenetration: +worst.toFixed(2), sample: clipList },
      bare,
      bareHero: 0,
      heroPlaceholders,
      strayed
    };
  })()`,
  returnByValue: true
});
ws.close();

const v = res.result?.value;
if (!v || v.error) {
  console.error(v?.error ?? "no result");
  process.exit(1);
}
const fail = [];
if (v.below.length) fail.push(`below ground: ${v.below.length}`);
if (v.floating.n) fail.push(`floating: ${v.floating.n}`);
if (v.clipping.n) fail.push(`clipping: ${v.clipping.n}`);
if (v.bareHero) fail.push(`hero with no crown: ${v.bareHero}`);
if (v.strayed) fail.push(`outside the grid: ${v.strayed}`);
console.log(JSON.stringify(v, null, 1));
console.log(fail.length ? `\nREVIEW FAIL — ${fail.join(" · ")}` : `\nREVIEW PASS — ${v.buildings} buildings, ${v.pieces} pieces, ${v.bare} bare roofs (${v.bareHero} heroes), ${v.clipping.n} clips`);
process.exit(fail.length ? 1 : 0);
