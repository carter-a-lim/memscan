import {
  CanvasTexture,
  LinearMipmapLinearFilter,
  NearestFilter,
  RepeatWrapping,
  SRGBColorSpace
} from "three";
import { SEED, mulberry32 } from "./config";

const cache = new Map<string, CanvasTexture>();

/**
 * The window tile. 32x64 canvas, 2px cells, one cell lit in three, lit cells
 * drawn in neutral white so the building shader can give each building one
 * window temperature. The tile covers 45 x 60 metres of facade, which makes a
 * window cell roughly 2.8 x 1.9 metres.
 */
export function windowTexture(): CanvasTexture {
  const cached = cache.get("windows");
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 64;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("canvas 2d unavailable");

  g.clearRect(0, 0, 32, 64);
  const rnd = mulberry32(SEED ^ 0x51ed);

  for (let y = 1; y < 63; y += 2) {
    for (let x = 1; x < 31; x += 2) {
      if (rnd() > 0.36) continue;
      g.globalAlpha = 0.4 + rnd() * 0.6;
      g.fillStyle = "#ffffff";
      g.fillRect(x, y, 1, 1);
    }
  }

  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = NearestFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  cache.set("windows", texture);
  return texture;
}

export interface SignTexture {
  texture: CanvasTexture;
  aspect: number;
}

function fitText(g: CanvasRenderingContext2D, text: string, max: number, start: number) {
  let size = start;
  g.font = `700 ${size}px "Chakra Petch", "Bahnschrift", sans-serif`;
  const width = g.measureText(text).width;
  if (width > max) {
    size = Math.max(20, Math.floor(size * (max / width)));
    g.font = `700 ${size}px "Chakra Petch", "Bahnschrift", sans-serif`;
  }
  return size;
}

/** A lit sign board. Long project names are fitted to the board. */
export function signTexture(text: string, color: string, wide = false): SignTexture {
  const key = `${text}|${color}|${wide ? "w" : "n"}`;
  const cached = cache.get(key);
  if (cached) return { texture: cached, aspect: wide ? 2.67 : 4 };

  const w = wide ? 1024 : 512;
  const h = wide ? 384 : 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("canvas 2d unavailable");

  g.fillStyle = "#07030c";
  g.fillRect(0, 0, w, h);

  g.strokeStyle = color;
  g.globalAlpha = 0.85;
  g.lineWidth = wide ? 5 : 3;
  g.strokeRect(wide ? 12 : 6, wide ? 12 : 6, w - (wide ? 24 : 12), h - (wide ? 24 : 12));
  g.globalAlpha = 1;

  const maxWidth = w - (wide ? 140 : 60);
  const size = fitText(g, text, maxWidth, wide ? 150 : 76);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.shadowColor = color;
  g.shadowBlur = wide ? 30 : 18;
  g.fillStyle = color;
  g.fillText(text, w / 2, wide ? h * 0.42 : h * 0.52);

  if (wide) {
    g.shadowBlur = 0;
    g.globalAlpha = 0.75;
    g.font = `500 ${Math.min(34, size * 0.22)}px "Chakra Petch", "Bahnschrift", sans-serif`;
    g.fillStyle = "#efebe4";
    g.fillText("vocaview.com", w / 2, h * 0.74);
    g.globalAlpha = 1;
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  cache.set(key, texture);
  return { texture, aspect: w / h };
}

/** A blade sign: characters run down the board. */
export function bladeTexture(text: string, color: string): SignTexture {
  const key = `blade|${text}|${color}`;
  const cached = cache.get(key);
  if (cached) return { texture: cached, aspect: 128 / 640 };

  const w = 128;
  const h = 640;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("canvas 2d unavailable");

  g.fillStyle = "#06030b";
  g.fillRect(0, 0, w, h);

  g.strokeStyle = color;
  g.globalAlpha = 0.8;
  g.lineWidth = 3;
  g.strokeRect(5, 5, w - 10, h - 10);
  g.globalAlpha = 1;

  const chars = text.split("");
  const step = Math.min(52, (h - 70) / Math.max(1, chars.length));
  const size = Math.min(44, step * 0.8);
  g.font = `700 ${size}px "Chakra Petch", "Bahnschrift", sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.shadowColor = color;
  g.shadowBlur = 16;
  g.fillStyle = color;
  const total = chars.length * step;
  const top = (h - total) / 2 + step / 2;
  chars.forEach((ch, i) => g.fillText(ch, w / 2, top + i * step));

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  cache.set(key, texture);
  return { texture, aspect: w / h };
}

/** The room behind the lit window at the end of the descent. */
export function windowInteriorTexture(): SignTexture {
  const key = "interior";
  const cached = cache.get(key);
  if (cached) return { texture: cached, aspect: 1.7 };

  const w = 512;
  const h = 300;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("canvas 2d unavailable");

  const room = g.createLinearGradient(0, 0, 0, h);
  room.addColorStop(0, "#6a3418");
  room.addColorStop(0.55, "#33180f");
  room.addColorStop(1, "#0a0508");
  g.fillStyle = room;
  g.fillRect(0, 0, w, h);

  // lamp glow, top right
  const lamp = g.createRadialGradient(w * 0.78, h * 0.24, 4, w * 0.78, h * 0.24, w * 0.42);
  lamp.addColorStop(0, "rgba(255,226,170,1)");
  lamp.addColorStop(0.25, "rgba(255,180,96,0.55)");
  lamp.addColorStop(1, "rgba(255,140,60,0)");
  g.fillStyle = lamp;
  g.fillRect(0, 0, w, h);

  // desk lamp: shade, arm, pool of light
  g.fillStyle = "#f7c979";
  g.beginPath();
  g.moveTo(w * 0.72, h * 0.2);
  g.lineTo(w * 0.86, h * 0.2);
  g.lineTo(w * 0.82, h * 0.3);
  g.lineTo(w * 0.76, h * 0.3);
  g.closePath();
  g.fill();
  g.strokeStyle = "#c99a58";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(w * 0.79, h * 0.3);
  g.lineTo(w * 0.79, h * 0.44);
  g.stroke();

  // desk line
  g.fillStyle = "#0b0709";
  g.fillRect(0, h * 0.7, w, h * 0.3);

  // monitor: a lit edge, a few code lines and a cursor glow on the glass
  g.fillStyle = "#0d090c";
  g.fillRect(w * 0.1, h * 0.44, w * 0.3, h * 0.24);
  const screen = g.createLinearGradient(w * 0.1, h * 0.44, w * 0.4, h * 0.68);
  screen.addColorStop(0, "rgba(0,229,255,0.16)");
  screen.addColorStop(1, "rgba(0,229,255,0.02)");
  g.fillStyle = screen;
  g.fillRect(w * 0.115, h * 0.455, w * 0.27, h * 0.21);
  g.fillStyle = "rgba(239,235,228,0.42)";
  for (let i = 0; i < 4; i += 1) {
    g.fillRect(w * 0.13 + (i % 2) * 8, h * (0.48 + i * 0.038), w * (0.1 + (i % 3) * 0.03), 1.5);
  }
  g.fillStyle = "rgba(0,229,255,0.85)";
  g.fillRect(w * 0.255, h * 0.595, 3, 10);
  const cursorGlow = g.createRadialGradient(w * 0.256, h * 0.6, 1, w * 0.256, h * 0.6, 26);
  cursorGlow.addColorStop(0, "rgba(0,229,255,0.35)");
  cursorGlow.addColorStop(1, "rgba(0,229,255,0)");
  g.fillStyle = cursorGlow;
  g.fillRect(w * 0.18, h * 0.48, w * 0.16, h * 0.24);

  // chair back, between the desk and the lamp
  g.fillStyle = "#0a0609";
  g.beginPath();
  g.roundRect(w * 0.63, h * 0.52, w * 0.14, h * 0.3, 8);
  g.fill();
  g.fillStyle = "rgba(255,180,96,0.1)";
  g.fillRect(w * 0.63, h * 0.52, w * 0.015, h * 0.3);

  // silhouette: head and shoulders in front of the light
  g.fillStyle = "#08040a";
  g.beginPath();
  g.ellipse(w * 0.52, h * 0.52, w * 0.062, h * 0.105, 0, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(w * 0.38, h);
  g.quadraticCurveTo(w * 0.43, h * 0.66, w * 0.52, h * 0.64);
  g.quadraticCurveTo(w * 0.63, h * 0.67, w * 0.68, h);
  g.closePath();
  g.fill();

  // vignette: the room is dark at the edges and lit at the lamp
  const shade = g.createRadialGradient(w * 0.72, h * 0.34, h * 0.12, w * 0.55, h * 0.5, w * 0.72);
  shade.addColorStop(0, "rgba(0,0,0,0)");
  shade.addColorStop(0.55, "rgba(6,3,8,0.45)");
  shade.addColorStop(1, "rgba(4,2,6,0.92)");
  g.fillStyle = shade;
  g.fillRect(0, 0, w, h);

  // rain on the glass
  g.strokeStyle = "rgba(239,235,228,0.05)";
  g.lineWidth = 1;
  for (let i = 0; i < 26; i += 1) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 1, y + 6 + Math.random() * 10);
    g.stroke();
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  cache.set(key, texture);
  return { texture, aspect: w / h };
}

let glow: CanvasTexture | null = null;

/** Soft round sprite for street lamps. */
export function glowTexture(): CanvasTexture {
  if (glow) return glow;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("canvas 2d unavailable");
  const gradient = g.createRadialGradient(32, 32, 1, 32, 32, 31);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.2, "rgba(255,255,255,0.78)");
  gradient.addColorStop(0.6, "rgba(255,255,255,0.1)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gradient;
  g.fillRect(0, 0, 64, 64);
  glow = new CanvasTexture(canvas);
  glow.colorSpace = SRGBColorSpace;
  return glow;
}

let poster: CanvasTexture | null = null;

/**
 * A pasted notice: torn paper, one bar of ink, one block of type. Drawn, not
 * loaded — it exists so the wall at eye height has something to catch the light.
 */
export function posterTexture(): { texture: CanvasTexture } {
  if (poster) return { texture: poster };
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 128;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("canvas 2d unavailable");

  g.fillStyle = "#cfc6b4";
  g.fillRect(0, 0, 96, 128);
  g.fillStyle = "#8d2038";
  g.fillRect(8, 10, 80, 30);
  g.fillStyle = "#161218";
  for (let i = 0; i < 7; i += 1) {
    const w = 44 + ((i * 37) % 36);
    g.fillRect(8, 50 + i * 8, w, 3);
  }
  g.fillStyle = "rgba(0,0,0,0.32)";
  g.fillRect(0, 104, 96, 24);

  // Torn bottom edge, cut out of the alpha.
  g.globalCompositeOperation = "destination-out";
  for (let x = 0; x < 96; x += 6) {
    g.beginPath();
    g.moveTo(x, 128);
    g.lineTo(x + 3, 104 + ((x * 7) % 20));
    g.lineTo(x + 6, 128);
    g.fill();
  }
  poster = new CanvasTexture(canvas);
  poster.colorSpace = SRGBColorSpace;
  return { texture: poster };
}

let steam: CanvasTexture | null = null;

/** One soft puff: a radial falloff with a little noise, no visible boundary. */
export function steamTexture(): CanvasTexture {
  if (steam) return steam;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("canvas 2d unavailable");
  const gradient = g.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,255,0.55)");
  gradient.addColorStop(0.35, "rgba(255,255,255,0.28)");
  gradient.addColorStop(0.7, "rgba(255,255,255,0.07)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gradient;
  g.fillRect(0, 0, size, size);
  // Break the circle up so it reads as vapour rather than a spotlight.
  for (let i = 0; i < 26; i += 1) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 6 + Math.random() * 18;
    const d = Math.hypot(x - size / 2, y - size / 2) / (size / 2);
    if (d > 1) continue;
    const puff = g.createRadialGradient(x, y, 0, x, y, r);
    puff.addColorStop(0, `rgba(255,255,255,${0.1 * (1 - d)})`);
    puff.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = puff;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  steam = new CanvasTexture(canvas);
  steam.colorSpace = SRGBColorSpace;
  return steam;
}
