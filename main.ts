// Cutest kitten picture — procedural drawing, no assets, no network.
// Renders a small ginger kitten sitting in a basket on a warm rug at
// golden hour, with a red yarn ball beside it, and writes entry.png.

import { writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const W = 1024;
const H = 1024;

// ---- tiny deterministic PRNG (mulberry32) ----
let seed = 20261202;
function rnd(): number {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---- pixel buffer ----
const px = new Uint8Array(W * H * 3);

type RGB = [number, number, number];

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function setPx(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  px[i] = clamp255(c[0]);
  px[i + 1] = clamp255(c[1]);
  px[i + 2] = clamp255(c[2]);
}

function getPx(x: number, y: number): RGB {
  const i = (y * W + x) * 3;
  return [px[i], px[i + 1], px[i + 2]];
}

// Blend colour over the pixel with alpha 0..1.
function blendPx(x: number, y: number, c: RGB, a: number): void {
  if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
  if (a >= 1) {
    setPx(x, y, c);
    return;
  }
  const i = (y * W + x) * 3;
  px[i] = clamp255(px[i] + (c[0] - px[i]) * a);
  px[i + 1] = clamp255(px[i + 1] + (c[1] - px[i + 1]) * a);
  px[i + 2] = clamp255(px[i + 2] + (c[2] - px[i + 2]) * a);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mix(c1: RGB, c2: RGB, t: number): RGB {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}

function shade(c: RGB, f: number): RGB {
  return [c[0] * f, c[1] * f, c[2] * f];
}

// ---- shapes ----
function fillRect(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
  for (let y = Math.max(0, y0 | 0); y <= Math.min(H - 1, y1 | 0); y++) {
    for (let x = Math.max(0, x0 | 0); x <= Math.min(W - 1, x1 | 0); x++) {
      setPx(x, y, c);
    }
  }
}

// Filled ellipse, optionally with a soft edge (feather px) and a
// vertical brightness ramp (top factor -> bottom factor).
function ellipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  c: RGB,
  feather = 0,
  topF = 1,
  botF = 1,
): void {
  const x0 = Math.max(0, Math.floor(cx - rx - feather));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx + feather));
  const y0 = Math.max(0, Math.floor(cy - ry - feather));
  const y1 = Math.min(H - 1, Math.ceil(cy + ry + feather));
  for (let y = y0; y <= y1; y++) {
    const dy = (y - cy) / ry;
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rx;
      const d = dx * dx + dy * dy;
      if (d > 1 + (feather > 0 ? feather / Math.min(rx, ry) : 0)) continue;
      let a = 1;
      if (feather > 0 && d > 1) {
        const edge = Math.sqrt(d) - 1;
        a = 1 - edge / (feather / Math.min(rx, ry));
        if (a <= 0) continue;
      }
      const f = lerp(topF, botF, (y - (cy - ry)) / (2 * ry));
      blendPx(x, y, shade(c, f), a);
    }
  }
}

function circle(cx: number, cy: number, r: number, c: RGB, feather = 0): void {
  ellipse(cx, cy, r, r, c, feather);
}

// Filled triangle (for ears / blanket folds).
function triangle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  c: RGB,
): void {
  const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
  const maxX = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
  const minY = Math.max(0, Math.floor(Math.min(ay, by, cy)));
  const maxY = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
  const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  if (d === 0) return;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const w0 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
      const w1 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
      const w2 = 1 - w0 - w1;
      if (w0 >= 0 && w1 >= 0 && w2 >= 0) setPx(x, y, c);
    }
  }
}

// Short line with round caps, drawn as a chain of small discs.
function stroke(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  w: number,
  c: RGB,
  alpha = 1,
): void {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(dist));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    circle(lerp(x0, x1, t), lerp(y0, y1, t), w / 2, c);
    // re-apply alpha by blending back toward background is complex;
    // instead draw at full alpha only when alpha >= 1, else soften
    // by drawing a slightly darker mix — handled by caller colours.
    void alpha;
  }
}

// ---- PNG encoder (filter 0, zlib deflate) ----
const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crcIn = new Uint8Array(4 + data.length);
  crcIn.set(out.subarray(4, 8), 0);
  crcIn.set(data, 4);
  dv.setUint32(8 + data.length, crc32(crcIn));
  return out;
}

// ---- palette ----
const SKY_TOP: RGB = [255, 214, 150];
const SKY_BOT: RGB = [255, 178, 118];
const WALL: RGB = [246, 196, 138];
const FLOOR: RGB = [196, 138, 84];
const RUG: RGB = [214, 96, 84];
const RUG2: RGB = [238, 150, 104];
const BASKET: RGB = [176, 124, 66];
const BASKET_D: RGB = [146, 100, 50];
const BLANKET: RGB = [250, 232, 200];
const BLANKET_D: RGB = [238, 210, 168];
const FUR: RGB = [232, 158, 84];
const FUR_D: RGB = [206, 128, 58];
const FUR_L: RGB = [248, 190, 122];
const CREAM: RGB = [255, 240, 214];
const PINK: RGB = [238, 140, 140];
const PINK_D: RGB = [214, 110, 110];
const AMBER: RGB = [214, 128, 28];
const AMBER_D: RGB = [150, 84, 10];
const YARN: RGB = [214, 62, 62];

function drawBackground(): void {
  // warm golden-hour gradient sky
  for (let y = 0; y < 640; y++) {
    const t = y / 640;
    const c = mix(SKY_TOP, SKY_BOT, t);
    for (let x = 0; x < W; x++) setPx(x, y, c);
  }
  // soft sun glow, upper right
  for (let y = 0; y < 560; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.hypot(x - 790, y - 150) / 420;
      if (d < 1) {
        const a = (1 - d) * 0.28;
        blendPx(x, y, [255, 240, 190], a);
      }
    }
  }
  // sun disc
  circle(790, 150, 64, [255, 244, 200]);
  circle(790, 150, 52, [255, 250, 222]);
  // floor
  for (let y = 640; y < H; y++) {
    const t = (y - 640) / (H - 640);
    const c = mix(FLOOR, shade(FLOOR, 0.82), t);
    for (let x = 0; x < W; x++) setPx(x, y, c);
  }
  // floorboards: soft horizontal bands
  for (let y = 660; y < H; y += 92) {
    for (let x = 0; x < W; x++) blendPx(x, y, [120, 78, 40], 0.25);
  }
  // window light patch on the floor
  ellipse(700, 900, 300, 90, [255, 214, 150], 60);
}

function drawRug(): void {
  // big round rug under the basket
  ellipse(512, 892, 430, 96, RUG, 8);
  ellipse(512, 892, 372, 76, RUG2, 6);
  ellipse(512, 892, 300, 56, RUG, 5);
  // rug ring dots
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    circle(512 + Math.cos(a) * 336, 892 + Math.sin(a) * 66, 7, [255, 226, 180]);
  }
}

function drawBasket(): void {
  // basket body: wide rounded bowl, wider than the kitten so the
  // weave shows on both sides
  ellipse(512, 800, 372, 150, BASKET, 6, 1.02, 0.88);
  // weave: horizontal bands
  for (let y = 706; y < 940; y += 26) {
    const half = 372 * Math.sqrt(Math.max(0, 1 - ((y - 800) / 150) ** 2));
    for (let x = Math.floor(512 - half); x <= Math.ceil(512 + half); x++) {
      if (((x / 18) | 0) % 2 === 0) blendPx(x, y, BASKET_D, 0.3);
    }
  }
  // weave: vertical strands
  for (let x = 170; x <= 854; x += 30) {
    const half = 150 * Math.sqrt(Math.max(0, 1 - ((x - 512) / 372) ** 2));
    for (let y = Math.floor(800 - half); y <= Math.ceil(800 + half); y++) {
      if (((y / 22) | 0) % 2 === 0) blendPx(x, y, BASKET_D, 0.22);
    }
  }
  // basket rim: thick rolled edge, lighter on top
  ellipse(512, 700, 378, 62, BASKET_D, 4);
  ellipse(512, 692, 372, 54, BASKET, 3);
  ellipse(512, 688, 348, 42, shade(BASKET, 0.7), 2);
}

function drawBlanket(): void {
  // folded cream blanket draped over the basket's left rim only
  ellipse(282, 706, 128, 52, BLANKET, 10, 1.0, 0.96);
  ellipse(282, 706, 104, 38, BLANKET_D, 8);
  // one soft stripe across the fold
  ellipse(282, 700, 96, 9, [222, 130, 116], 5);
}

function drawYarn(): void {
  // red yarn ball to the right of the basket
  const cx = 872;
  const cy = 890;
  circle(cx, cy, 66, YARN, 4, );
  // yarn wraps: curved arcs as offset circles
  for (let i = 0; i < 7; i++) {
    const a = -0.9 + i * 0.3;
    const r = 66 - i * 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r * 0.9;
    circle(x, y, 5, shade(YARN, 0.7));
  }
  // loose strand trailing toward the kitten
  stroke(830, 930, 700, 962, 6, YARN);
  stroke(700, 962, 640, 950, 6, YARN);
  // highlight
  ellipse(cx - 20, cy - 24, 24, 16, [255, 150, 140], 10);
}

// ---- kitten ----
function drawKitten(): void {
  // tail: one smooth curled tube on the rug beside the basket,
  // drawn as many small overlapping discs along a curve
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    // quadratic bezier: base -> control -> tip
    const x =
      (1 - t) * (1 - t) * 690 + 2 * (1 - t) * t * 830 + t * t * 880;
    const y =
      (1 - t) * (1 - t) * 850 + 2 * (1 - t) * t * 880 + t * t * 760;
    const r = 30 - t * 15;
    circle(x, y, r + 4, FUR_D, 2);
    circle(x, y, r, FUR, 2);
  }
  // two soft tail stripes
  circle(806, 872, 6, FUR_D);
  circle(856, 838, 6, FUR_D);

  // body: sitting upright, plump
  ellipse(512, 640, 190, 200, FUR, 6, 1.04, 0.9);
  // cream belly
  ellipse(512, 690, 118, 150, CREAM, 10, 1.0, 0.96);
  // chest fluff
  ellipse(512, 560, 90, 70, FUR_L, 10);

  // back paws / haunches at the base
  ellipse(380, 800, 78, 52, FUR, 6);
  ellipse(644, 800, 78, 52, FUR, 6);
  // front paws together in front
  ellipse(462, 806, 52, 44, FUR, 5);
  ellipse(562, 806, 52, 44, FUR, 5);
  // toe lines
  stroke(462, 812, 462, 842, 3, FUR_D);
  stroke(562, 812, 562, 842, 3, FUR_D);
  // paw pads (tiny pink)
  ellipse(462, 836, 12, 8, PINK, 3);
  ellipse(562, 836, 12, 8, PINK, 3);

  // ---- head ----
  // ears first (behind head)
  triangle(386, 420, 330, 268, 452, 330, FUR_D);
  triangle(638, 420, 694, 268, 572, 330, FUR_D);
  triangle(392, 400, 350, 292, 440, 336, PINK);
  triangle(632, 400, 674, 292, 584, 336, PINK);

  // head: wide round
  ellipse(512, 452, 168, 152, FUR, 6, 1.05, 0.94);
  // cheek fluff
  ellipse(392, 520, 52, 40, FUR_L, 8);
  ellipse(632, 520, 52, 40, FUR_L, 8);
  // forehead stripes: small and soft
  for (let i = -1; i <= 1; i++) {
    ellipse(512 + i * 40, 322, 9, 24, FUR_D, 6);
  }
  // muzzle: cream patch
  ellipse(512, 540, 92, 62, CREAM, 8);
  // nose
  triangle(492, 512, 532, 512, 512, 534, PINK_D);
  ellipse(512, 516, 18, 10, PINK, 4);
  // mouth: tiny w shape
  stroke(512, 534, 492, 552, 4, [150, 90, 70]);
  stroke(512, 534, 532, 552, 4, [150, 90, 70]);

  // ---- eyes: big round amber, looking slightly up ----
  drawEye(448, 452);
  drawEye(576, 452);

  // fur texture strokes on the body: few, short, soft, and never
  // on the cream belly
  for (let i = 0; i < 30; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 70 + rnd() * 100;
    const x = 512 + Math.cos(a) * r * 0.9;
    const y = 640 + Math.sin(a) * r * 1.05;
    const inBelly =
      ((x - 512) / 118) ** 2 + ((y - 690) / 150) ** 2 < 1;
    if (inBelly) continue;
    const len = 6 + rnd() * 7;
    stroke(x, y, x + (rnd() - 0.5) * 5, y + len, 2, FUR_D);
  }
  // a few pale strokes on the head
  for (let i = 0; i < 12; i++) {
    const x = 400 + rnd() * 224;
    const y = 340 + rnd() * 90;
    stroke(x, y, x + (rnd() - 0.5) * 4, y + 6 + rnd() * 6, 2, FUR_L);
  }

  // whiskers last so nothing covers them
  for (const s of [-1, 1]) {
    stroke(512 + s * 82, 540, 512 + s * 198, 510, 4, [255, 244, 220]);
    stroke(512 + s * 82, 552, 512 + s * 198, 552, 4, [255, 244, 220]);
    stroke(512 + s * 82, 564, 512 + s * 198, 594, 4, [255, 244, 220]);
  }
}

function drawEye(cx: number, cy: number): void {
  // white of eye (barely visible — big amber iris fills it)
  circle(cx, cy, 40, [255, 250, 235], 4);
  // amber iris
  circle(cx, cy - 2, 34, AMBER, 3);
  circle(cx, cy - 2, 26, [232, 150, 40], 2);
  // pupil: tall oval, looking slightly up
  ellipse(cx, cy - 6, 11, 22, [30, 20, 14], 2);
  // iris spokes
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    stroke(
      cx + Math.cos(a) * 12,
      cy - 2 + Math.sin(a) * 12,
      cx + Math.cos(a) * 26,
      cy - 2 + Math.sin(a) * 26,
      2,
      AMBER_D,
    );
  }
  // big highlight — the melt factor
  circle(cx - 12, cy - 14, 10, [255, 255, 255], 3);
  circle(cx + 8, cy + 8, 5, [255, 255, 255], 2);
}

// ---- finishing ----
function vignette(): void {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.hypot((x - 512) / 512, (y - 512) / 512);
      if (d > 0.72) {
        const a = Math.min(0.22, (d - 0.72) * 0.55);
        blendPx(x, y, [90, 50, 30], a);
      }
    }
  }
}

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR;
  if (!outDir) {
    throw new Error("MAKEFUN_OUTPUT_DIR is not set");
  }
  const here = dirname(fileURLToPath(import.meta.url));
  void here;
  drawBackground();
  drawRug();
  drawBasket();
  drawBlanket();
  drawYarn();
  drawKitten();
  vignette();
  const png = encodePNG();
  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, "entry.png");
  writeFileSync(outPath, png);
  try {
    chmodSync(outPath, 0o644);
  } catch {
    // chmod is best-effort only
  }
}

main();

function encodePNG(): Uint8Array {
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, W);
  dv.setUint32(4, H);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  // raw scanlines: filter byte 0 + RGB rows
  const raw = new Uint8Array(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0;
    raw.set(px.subarray(y * W * 3, (y + 1) * W * 3), y * (1 + W * 3) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  const parts = [chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))];
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const total = sig.length + parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  out.set(sig, o);
  o += sig.length;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
