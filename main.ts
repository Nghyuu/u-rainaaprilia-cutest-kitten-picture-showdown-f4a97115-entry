// Cream Kitten in a Teacup — procedural 1024x1024 PNG, Node 22 stdlib only.
// A tiny cream kitten with big round blue eyes sits inside a large pale-blue
// teacup on a kitchen table: warm morning light, soft steam curls, a small
// red yarn ball beside the cup on a gingham cloth. Every pixel is computed
// in code — shapes, gradients and soft shading. PNG encoding is hand-rolled.
import { mkdirSync, writeFileSync, chmodSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
void SCRIPT_DIR;

const W = 1024;
const H = 1024;
const MAX_BYTES = 1048576;

// ---------- PNG encoding (hand-rolled CRC32 + zlib) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePNG(rgb: Uint8Array, w: number, h: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter: none
    raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (1 + w * 3) + 1);
  }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- Canvas ----------
type RGB = [number, number, number];
const buf = new Uint8Array(W * H * 3);

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mix(c1: RGB, c2: RGB, t: number): RGB {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}

// Smoothstep: 0 at/below a, 1 at/above b.
function sstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Blend colour c over pixel (x,y) with coverage a (0..1).
function px(x: number, y: number, c: RGB, a: number): void {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  if (xi < 0 || yi < 0 || xi >= W || yi >= H || a <= 0) return;
  if (a > 1) a = 1;
  const i = (yi * W + xi) * 3;
  buf[i] = clamp255(buf[i] * (1 - a) + c[0] * a);
  buf[i + 1] = clamp255(buf[i + 1] * (1 - a) + c[1] * a);
  buf[i + 2] = clamp255(buf[i + 2] * (1 - a) + c[2] * a);
}

// Coverage of a point at signed distance d (px) outside a shape edge:
// 1 well inside, fading to 0 over ~1.5 px outside.
function edgeCov(dPx: number): number {
  return 1 - sstep(0, 1.5, dPx);
}

// Filled ellipse with a soft anti-aliased rim.
function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1): void {
  const x0 = Math.max(0, Math.floor(cx - rx - 2));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx + 2));
  const y0 = Math.max(0, Math.floor(cy - ry - 2));
  const y1 = Math.min(H - 1, Math.ceil(cy + ry + 2));
  const rMin = Math.min(rx, ry);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      const d = Math.sqrt(dx * dx + dy * dy) - 1;
      px(x, y, c, a * edgeCov(d * rMin));
    }
  }
}

function circle(cx: number, cy: number, r: number, c: RGB, a = 1): void {
  ellipse(cx, cy, r, r, c, a);
}

// Filled triangle with a soft edge (barycentric coverage).
function tri(p1: [number, number], p2: [number, number], p3: [number, number], c: RGB, a = 1): void {
  const x0 = Math.max(0, Math.floor(Math.min(p1[0], p2[0], p3[0]) - 2));
  const x1 = Math.min(W - 1, Math.ceil(Math.max(p1[0], p2[0], p3[0]) + 2));
  const y0 = Math.max(0, Math.floor(Math.min(p1[1], p2[1], p3[1]) - 2));
  const y1 = Math.min(H - 1, Math.ceil(Math.max(p1[1], p2[1], p3[1]) + 2));
  const d = (p2[1] - p3[1]) * (p1[0] - p3[0]) + (p3[0] - p2[0]) * (p1[1] - p3[1]);
  if (Math.abs(d) < 1e-9) return;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const fx = x + 0.5, fy = y + 0.5;
      const w1 = ((p2[1] - p3[1]) * (fx - p3[0]) + (p3[0] - p2[0]) * (fy - p3[1])) / d;
      const w2 = ((p3[1] - p1[1]) * (fx - p3[0]) + (p1[0] - p3[0]) * (fy - p3[1])) / d;
      const w3 = 1 - w1 - w2;
      const m = Math.min(w1, w2, w3);
      px(x, y, c, a * edgeCov(-m * 260));
    }
  }
}

// Thick soft line (a capsule) between two points.
function thickLine(x1: number, y1: number, x2: number, y2: number, wdt: number, c: RGB, a = 1): void {
  const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1)) + 1;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    circle(lerp(x1, x2, t), lerp(y1, y2, t), wdt / 2, c, a);
  }
}

// Distance from a point to a line segment.
function segDist(x: number, y: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((x - x1) * dx + (y - y1) * dy) / len2;
  t = Math.min(1, Math.max(0, t));
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

// Point-in-triangle test.
function inTri(x: number, y: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
  const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by);
  const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy);
  const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

// ---------- Background: warm wall, morning sun, wooden table, gingham cloth ----------
const TABLE_Y = 640; // where the wooden tabletop begins

function paintBackground(): void {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (y < TABLE_Y) {
        // Wall: pale honey at the top, deeper warm cream lower down.
        const t = y / TABLE_Y;
        let c: RGB = mix([252, 236, 205], [240, 208, 168], t);
        // Soft round glow of morning sun through a window, upper left.
        const gd = Math.hypot(x - 180, y - 120);
        const glow = 1 - sstep(60, 420, gd);
        c = mix(c, [255, 248, 220], glow * 0.55);
        // Gentle vignette so the centre stays brightest.
        const vig = Math.hypot((x - 512) / 780, (y - 460) / 660);
        const v = 1 - 0.09 * sstep(0.8, 1.2, vig);
        px(x, y, [c[0] * v, c[1] * v, c[2] * v], 1);
      } else {
        // Wooden table: warm honey-brown planks, darker toward the bottom.
        const t = (y - TABLE_Y) / (H - TABLE_Y);
        let c: RGB = mix([196, 148, 96], [168, 118, 72], t);
        // Faint plank seams.
        const seam = 1 - 0.10 * (1 - sstep(0, 3, Math.abs(((y - TABLE_Y) % 96) - 48) - 45));
        c = [c[0] * seam, c[1] * seam, c[2] * seam];
        px(x, y, c, 1);
      }
    }
  }
  // Gingham cloth on the table: pale blue and white checks, soft and light.
  const clothTop = 700;
  for (let y = clothTop; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const cx = Math.floor(x / 64) % 2;
      const cy = Math.floor((y - clothTop) / 64) % 2;
      const blue = cx === cy; // checkerboard
      const base: RGB = blue ? [196, 216, 236] : [248, 250, 252];
      // Fade the cloth in at its top edge and shade it under the cup.
      const fade = sstep(clothTop, clothTop + 26, y);
      px(x, y, base, 0.85 * fade);
    }
  }
  // Soft shadow the cup casts on the cloth.
  ellipse(512, 912, 330, 42, [120, 92, 60], 0.20);
  // Wavy top edge of the cloth where it meets the bare wood.
  for (let x = 0; x < W; x++) {
    const edge = 700 + 6 * Math.sin(x / 110) + 3 * Math.sin(x / 41 + 1.3);
    for (let y = Math.floor(edge) - 2; y <= Math.floor(edge) + 2; y++) {
      px(x, y, [236, 242, 248], 0.5);
    }
  }
}

// ---------- Teacup and saucer ----------
const CUP_CX = 512;
const CUP_RIM_Y = 560; // top rim of the cup
const CUP_BOT_Y = 872; // bottom of the cup body
const CUP_RX = 218; // half-width at the rim

function paintSaucer(): void {
  // Saucer: a wide pale-blue ellipse under the cup, with a thin rim ring.
  ellipse(CUP_CX, 892, 300, 46, [178, 206, 232], 1);
  ellipse(CUP_CX, 888, 300, 42, [196, 220, 240], 1);
  ellipse(CUP_CX, 888, 236, 30, [160, 192, 224], 1);
  ellipse(CUP_CX, 886, 236, 26, [188, 214, 238], 1);
}

function paintTeacup(): void {
  // Cup body: a soft trapezoid with rounded bottom, pale blue, lit from the left.
  // Draw as stacked ellipses narrowing toward the base.
  for (let y = CUP_RIM_Y; y <= CUP_BOT_Y; y++) {
    const t = (y - CUP_RIM_Y) / (CUP_BOT_Y - CUP_RIM_Y);
    const halfW = lerp(CUP_RX, 128, Math.pow(t, 0.8));
    const cy = y;
    const light = 1.06 - 0.18 * t - 0.10 * 0; // slightly darker toward the base
    const c: RGB = [186 * light, 212 * light, 234 * light];
    for (let x = Math.floor(CUP_CX - halfW); x <= Math.ceil(CUP_CX + halfW); x++) {
      const d = Math.abs(x + 0.5 - CUP_CX) / halfW;
      px(x, cy, c, edgeCov(d - 1 > 0 ? (d - 1) * halfW : -1) * 1);
    }
  }
  // Rounded bottom of the cup.
  ellipse(CUP_CX, CUP_BOT_Y - 4, 130, 34, [178, 206, 230], 1);
  // A thin darker band just under the rim, and a delicate gold rim line.
  for (let x = Math.floor(CUP_CX - CUP_RX); x <= Math.ceil(CUP_CX + CUP_RX); x++) {
    const d = Math.abs(x + 0.5 - CUP_CX) / CUP_RX;
    if (d <= 1) {
      px(x, CUP_RIM_Y + 12, [168, 196, 222], 0.8);
      px(x, CUP_RIM_Y + 2, [226, 190, 120], 0.9);
    }
  }
  // Handle: a thick pale-blue arc on the right side, its ends tucked
  // into the cup body so it reads as attached.
  for (let a = -1.45; a <= 1.45; a += 0.03) {
    const hx = CUP_CX + 176 + Math.cos(a) * 58;
    const hy = 700 + Math.sin(a) * 58;
    circle(hx, hy, 13, [182, 210, 234], 1);
  }
  // The dark tea surface inside the rim, behind the kitten.
  ellipse(CUP_CX, CUP_RIM_Y + 6, CUP_RX - 8, 26, [96, 66, 44], 1);
  ellipse(CUP_CX, CUP_RIM_Y + 4, CUP_RX - 14, 20, [122, 86, 58], 1);
  // A tiny flower painted on the cup front.
  circle(CUP_CX - 40, 770, 10, [240, 150, 170], 0.9);
  circle(CUP_CX - 28, 758, 10, [240, 150, 170], 0.9);
  circle(CUP_CX - 52, 758, 10, [240, 150, 170], 0.9);
  circle(CUP_CX - 40, 752, 10, [240, 150, 170], 0.9);
  circle(CUP_CX - 40, 762, 6, [250, 214, 90], 0.95);
}

// ---------- Steam curls ----------
function paintSteam(): void {
  // Three soft S-shaped curls rising from the cup, drawn as fading dots.
  const curls: Array<[number, number, number]> = [
    [452, 470, 46],
    [512, 452, 58],
    [572, 470, 46],
  ];
  for (const [bx, baseY, amp] of curls) {
    for (let s = 0; s <= 1.0001; s += 0.004) {
      const y = baseY - s * 210;
      const x = bx + Math.sin(s * Math.PI * 2.2) * amp * s;
      const fade = (1 - s) * 0.34;
      circle(x, y, 13 + s * 16, [255, 252, 246], fade);
    }
  }
}

// ---------- The cream kitten ----------
const HEAD_CX = 512;
const HEAD_CY = 400;
const HEAD_RX = 168;
const HEAD_RY = 150;

function paintEar(left: boolean): void {
  const s = left ? -1 : 1;
  // Outer ear: a soft triangle rising from the head, warm golden-cream
  // so it stands out against the pale wall behind it.
  tri(
    [HEAD_CX + s * 138, HEAD_CY - 118],
    [HEAD_CX + s * 186, HEAD_CY - 244],
    [HEAD_CX + s * 44, HEAD_CY - 168],
    [234, 202, 160],
    1
  );
  // Inner ear: a smaller pink triangle tucked inside.
  tri(
    [HEAD_CX + s * 136, HEAD_CY - 138],
    [HEAD_CX + s * 170, HEAD_CY - 214],
    [HEAD_CX + s * 74, HEAD_CY - 164],
    [238, 168, 176],
    1
  );
}

function paintEye(cx: number, cy: number): void {
  // Big round blue eye, looking straight at the viewer.
  circle(cx, cy, 40, [250, 248, 240], 1);
  circle(cx, cy, 35, [66, 134, 196], 1);
  // Iris: deeper blue at the rim, bright sky-blue near the pupil.
  circle(cx, cy, 26, [86, 158, 216], 1);
  circle(cx, cy, 17, [110, 182, 232], 1);
  // Fine radial fibres in the iris.
  for (let a = 0; a < Math.PI * 2; a += 0.22) {
    thickLine(cx + Math.cos(a) * 10, cy + Math.sin(a) * 10, cx + Math.cos(a) * 26, cy + Math.sin(a) * 26, 1.6, [70, 140, 205], 0.5);
  }
  // Round dark pupil.
  circle(cx, cy, 12, [24, 24, 30], 1);
  // Two catch-lights, upper left — the eyes sparkle.
  circle(cx - 12, cy - 13, 8, [255, 255, 255], 1);
  circle(cx + 11, cy + 11, 3.5, [255, 255, 255], 0.85);
}

function paintKitten(): void {
  paintEar(true);
  paintEar(false);

  // Head: a big soft cream circle, slightly tilted by drawing it a touch
  // wider on the left — the tilt reads in the ears, eyes and whiskers.
  ellipse(HEAD_CX, HEAD_CY, HEAD_RX, HEAD_RY, [250, 232, 200], 1);
  // Warm shading: golden light from the upper left, softer cream low down.
  for (let y = HEAD_CY - HEAD_RY; y <= HEAD_CY + HEAD_RY; y++) {
    for (let x = HEAD_CX - HEAD_RX; x <= HEAD_CX + HEAD_RX; x++) {
      const dx = (x + 0.5 - HEAD_CX) / HEAD_RX;
      const dy = (y + 0.5 - HEAD_CY) / HEAD_RY;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 1) continue;
      const light = 1.05 - 0.10 * dx - 0.08 * dy;
      const c: RGB = [250 * light, 232 * light, 200 * light];
      // Faint cream fur streaks, smooth so the PNG stays small.
      const streak = 0.5 + 0.5 * Math.sin(x * 0.8 + y * 0.3);
      const sf = 1 - 0.02 * streak;
      px(x, y, [c[0] * sf, c[1] * sf, c[2] * sf], 1);
    }
  }
  // Pale forehead patch and cheek fluff.
  ellipse(HEAD_CX, HEAD_CY - 96, 74, 34, [254, 242, 216], 0.7);
  ellipse(HEAD_CX - 128, HEAD_CY + 52, 46, 30, [254, 242, 216], 0.6);
  ellipse(HEAD_CX + 128, HEAD_CY + 52, 46, 30, [254, 242, 216], 0.6);
  // Rosy blush on both cheeks.
  circle(HEAD_CX - 104, HEAD_CY + 66, 24, [240, 180, 176], 0.35);
  circle(HEAD_CX + 104, HEAD_CY + 66, 24, [240, 180, 176], 0.35);

  // The eyes — big, round, blue, straight at you.
  paintEye(HEAD_CX - 64, HEAD_CY - 12);
  paintEye(HEAD_CX + 64, HEAD_CY - 12);

  // Pink nose: a soft little triangle.
  tri(
    [HEAD_CX - 18, HEAD_CY + 56],
    [HEAD_CX + 18, HEAD_CY + 56],
    [HEAD_CX, HEAD_CY + 82],
    [232, 140, 154],
    1
  );
  // Mouth: a tiny "w" curve under the nose.
  thickLine(HEAD_CX, HEAD_CY + 82, HEAD_CX - 15, HEAD_CY + 97, 3, [120, 88, 80], 0.9);
  thickLine(HEAD_CX, HEAD_CY + 82, HEAD_CX + 15, HEAD_CY + 97, 3, [120, 88, 80], 0.9);
  // Chin fluff.
  ellipse(HEAD_CX, HEAD_CY + 112, 40, 18, [254, 244, 222], 0.8);

  // Long white whiskers fanning from both cheeks.
  const whiskers: Array<[number, number, number, number]> = [
    [HEAD_CX - 76, HEAD_CY + 58, HEAD_CX - 216, HEAD_CY + 26],
    [HEAD_CX - 78, HEAD_CY + 72, HEAD_CX - 212, HEAD_CY + 68],
    [HEAD_CX - 74, HEAD_CY + 86, HEAD_CX - 198, HEAD_CY + 112],
    [HEAD_CX + 76, HEAD_CY + 58, HEAD_CX + 216, HEAD_CY + 26],
    [HEAD_CX + 78, HEAD_CY + 72, HEAD_CX + 212, HEAD_CY + 68],
    [HEAD_CX + 74, HEAD_CY + 86, HEAD_CX + 198, HEAD_CY + 112],
  ];
  for (const [x1, y1, x2, y2] of whiskers) {
    thickLine(x1, y1, x2, y2, 2.4, [252, 248, 240], 0.9);
  }
}

// Little paws draped over the cup rim, pink pads showing.
function paintPaw(cx: number, cy: number): void {
  ellipse(cx, cy, 56, 30, [250, 232, 200], 1);
  // Three little toe beans and one main pad, all pink.
  const toes: Array<[number, number, number, number]> = [
    [cx - 27, cy + 12, 11, 8],
    [cx, cy + 16, 11, 8],
    [cx + 27, cy + 12, 11, 8],
    [cx, cy - 3, 18, 11],
  ];
  for (const [tx, ty, trx, try_] of toes) {
    ellipse(tx, ty, trx, try_, [238, 160, 170], 0.95);
  }
  // A soft shadow under each paw on the cup.
  ellipse(cx, cy + 30, 52, 10, [120, 140, 168], 0.25);
}

// ---------- Red yarn ball beside the cup ----------
const YARN_CX = 812;
const YARN_CY = 836;
const YARN_R = 76;

function paintYarn(): void {
  // Loose strand curving from the ball toward the cup.
  thickLine(742, 872, 672, 900, 6, [178, 52, 44], 0.95);
  thickLine(672, 900, 600, 884, 6, [178, 52, 44], 0.95);
  // The ball itself: deep red, lit from the upper left.
  ellipse(YARN_CX, YARN_CY, YARN_R, YARN_R, [198, 62, 48], 1);
  for (let y = YARN_CY - YARN_R; y <= YARN_CY + YARN_R; y++) {
    for (let x = YARN_CX - YARN_R; x <= YARN_CX + YARN_R; x++) {
      const dx = (x + 0.5 - YARN_CX) / YARN_R;
      const dy = (y + 0.5 - YARN_CY) / YARN_R;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 1) continue;
      const light = 1.12 - 0.34 * dx - 0.26 * dy;
      let c: RGB = [198 * light, 62 * light, 48 * light];
      // Wound-yarn arcs: darker curved bands wrapping around the ball.
      const band = Math.sin((x - YARN_CX) * 0.16 + (y - YARN_CY) * 0.10);
      const band2 = Math.sin((x - YARN_CX) * 0.05 - (y - YARN_CY) * 0.14 + 2.0);
      const shade = 1 - 0.20 * Math.max(0, band) - 0.16 * Math.max(0, band2);
      c = [c[0] * shade, c[1] * shade, c[2] * shade];
      px(x, y, c, 1);
    }
  }
  // Soft contact shadow under the ball.
  ellipse(YARN_CX, YARN_CY + YARN_R + 6, YARN_R + 6, 12, [120, 92, 58], 0.22);
}

// ---------- Render + entry point ----------
function render(): void {
  paintBackground();
  paintSaucer();
  paintTeacup();
  paintSteam(); // behind the kitten: curls frame her, never cover her face
  paintKitten();
  paintPaw(392, 566);
  paintPaw(632, 566);
  paintYarn();
}

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR;
  if (!outDir) {
    throw new Error("MAKEFUN_OUTPUT_DIR is not set — refusing to write anywhere else");
  }
  mkdirSync(outDir, { recursive: true });
  render();
  const png = encodePNG(buf, W, H);
  if (png.length > MAX_BYTES) {
    throw new Error(`entry.png is ${png.length} bytes, over the 1 MiB cap`);
  }
  const outPath = join(outDir, "entry.png");
  writeFileSync(outPath, png);
  try {
    chmodSync(outPath, 0o644);
  } catch {
    // File readability is best-effort; the bytes are already written.
  }
  console.log(`wrote ${outPath} (${png.length} bytes, ${W}x${H})`);
}

main();
