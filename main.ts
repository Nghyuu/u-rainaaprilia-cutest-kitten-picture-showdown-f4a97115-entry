// Grey tabby kitten peeking out of a cardboard box — procedural picture.
// Draws one 1024x1024 PNG into $MAKEFUN_OUTPUT_DIR/entry.png using only
// the Node standard library. Every pixel is computed in code: warm morning
// light, a cream blanket, a cardboard box, a red yarn ball, and a little
// grey tabby with big green-gold eyes, a pink nose and whiskers.
import { mkdirSync, writeFileSync, chmodSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const W = 1024;
const H = 1024;
const MAX_BYTES = 1048576;

// ---------------------------------------------------------------------------
// Small numeric helpers
// ---------------------------------------------------------------------------
function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
// Smoothstep edge: 0 below a, 1 above b, smooth between.
function sstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
// Deterministic hash noise in [0, 1) for a pixel — stable across runs.
function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >> 13)) | 0;
  h = Math.imul(h, 1274126177);
  h = (h ^ (h >> 16)) >>> 0;
  return h / 4294967296;
}

// ---------------------------------------------------------------------------
// PNG writing (hand-rolled: IHDR, IDAT with zlib deflate, IEND, CRC32)
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(rgb: Uint8Array, width: number, height: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  // Raw scanlines, filter byte 0 (None) at the start of each row.
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 3)] = 0;
    raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (1 + width * 3) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Pixel buffer + blending helpers
// ---------------------------------------------------------------------------
const px = new Uint8Array(W * H * 3);

// "Over" blend of a colour with coverage a (0..1) onto pixel (x, y).
function paint(x: number, y: number, r: number, g: number, b: number, a: number): void {
  if (a <= 0 || x < 0 || x >= W || y < 0 || y >= H) return;
  const i = (y * W + x) * 3;
  if (a >= 1) {
    px[i] = r;
    px[i + 1] = g;
    px[i + 2] = b;
    return;
  }
  px[i] = px[i] + (r - px[i]) * a;
  px[i + 1] = px[i + 1] + (g - px[i + 1]) * a;
  px[i + 2] = px[i + 2] + (b - px[i + 2]) * a;
}

// Normalised distance to an ellipse centre: <= 1 means inside.
function ell(x: number, y: number, cx: number, cy: number, rx: number, ry: number): number {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  return Math.sqrt(dx * dx + dy * dy);
}

// Distance from point (x, y) to segment (x1,y1)-(x2,y2).
function segDist(x: number, y: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((x - x1) * dx + (y - y1) * dy) / len2;
  t = clamp(t, 0, 1);
  const px2 = x1 + t * dx;
  const py2 = y1 + t * dy;
  return Math.hypot(x - px2, y - py2);
}

// Soft disc: 1 inside radius r, fading to 0 at r + feather.
function disc(x: number, y: number, cx: number, cy: number, r: number, feather: number): number {
  const d = Math.hypot(x - cx, y - cy);
  return 1 - sstep(r - feather, r + feather, d);
}

// Soft ellipse mask: 1 well inside, 0 outside, feathered rim.
function ellMask(x: number, y: number, cx: number, cy: number, rx: number, ry: number, feather: number): number {
  const d = ell(x, y, cx, cy, rx, ry);
  return 1 - sstep(1 - feather, 1 + feather, d);
}

// ---------------------------------------------------------------------------
// Scene layer 1: warm wall, morning window light, cream blanket
// ---------------------------------------------------------------------------
function paintWall(x: number, y: number): void {
  // Vertical gradient: pale honey at the top, deeper warm cream lower down.
  const t = y / H;
  let r = lerp(250, 238, t);
  let g = lerp(232, 205, t);
  let b = lerp(198, 164, t);
  // Soft round glow of morning sun through a window, upper left.
  const glow = disc(x, y, 190, 130, 330, 260);
  r = lerp(r, 255, glow * 0.55);
  g = lerp(g, 246, glow * 0.55);
  b = lerp(b, 214, glow * 0.55);
  // Gentle vignette so the middle of the picture stays the brightest part.
  const vig = ell(x, y, W / 2, H * 0.46, 760, 640);
  const v = 1 - 0.10 * sstep(0.75, 1.15, vig);
  paint(x, y, r * v, g * v, b * v, 1);
}

// Wavy top edge of the folded blanket the box sits on.
function blanketTop(x: number): number {
  return 872 + 10 * Math.sin(x / 95) + 5 * Math.sin(x / 37 + 1.7);
}

function paintBlanket(x: number, y: number): void {
  const top = blanketTop(x);
  if (y < top) return;
  const depth = (y - top) / (H - top);
  let r = lerp(246, 228, depth);
  let g = lerp(232, 206, depth);
  let b = lerp(205, 172, depth);
  // Faint woven stripes running across the blanket.
  const weave = 0.5 + 0.5 * Math.sin(y * 0.55);
  const w = 1 - 0.05 * weave;
  // A soft shadow where the blanket meets the wall, right under its fold.
  const foldShade = 1 - 0.16 * (1 - sstep(0, 26, y - top));
  paint(x, y, r * w * foldShade, g * w * foldShade, b * w * foldShade, 1);
}

// ---------------------------------------------------------------------------
// Scene layer 2: the cardboard box (front face, side, open flaps, tape)
// ---------------------------------------------------------------------------
const BOX_L = 176;
const BOX_R = 716;
const BOX_T = 648; // top rim of the front face
const BOX_B = 892; // bottom edge, resting on the blanket

function paintBox(x: number, y: number): void {
  // Soft shadow the box casts on the blanket.
  const sh = ellMask(x, y, 446, 906, 330, 34, 0.25);
  if (sh > 0) paint(x, y, 120, 92, 58, sh * 0.28);

  // Front face: warm kraft brown, a touch lighter toward the top rim
  // where the morning light catches it.
  if (x >= BOX_L && x <= BOX_R && y >= BOX_T && y <= BOX_B) {
    const t = (y - BOX_T) / (BOX_B - BOX_T);
    let r = lerp(196, 172, t);
    let g = lerp(150, 126, t);
    let b = lerp(96, 76, t);
    // Faint vertical corrugation lines in the cardboard.
    const corr = 0.5 + 0.5 * Math.sin(x * 0.35);
    const f = 1 - 0.045 * corr;
    // A strip of packing tape down the middle, slightly glossy.
    if (Math.abs(x - 446) < 26) {
      r = lerp(r, 214, 0.55);
      g = lerp(g, 186, 0.55);
      b = lerp(b, 138, 0.55);
    }
    // Darker rim line along the very top edge of the front face.
    const rim = 1 - 0.35 * (1 - sstep(0, 7, y - BOX_T));
    paint(x, y, r * f * rim, g * f * rim, b * f * rim, 1);
  }

  // Left side panel, a shade darker, catching less light.
  if (x >= BOX_L - 62 && x < BOX_L && y >= BOX_T + 26 && y <= BOX_B - 8) {
    const t = (y - BOX_T) / (BOX_B - BOX_T);
    const r = lerp(168, 146, t);
    const g = lerp(126, 106, t);
    const b = lerp(78, 62, t);
    paint(x, y, r, g, b, 1);
  }

  // Open back flap sticking up behind the kitten, tilted to the left.
  if (y >= 560 && y <= BOX_T + 4 && x >= 196 && x <= 560) {
    const lean = (BOX_T - y) * 0.22;
    if (x >= 196 + lean && x <= 560 + lean) {
      const t = (y - 560) / (BOX_T - 560);
      paint(x, y, lerp(206, 188, t), lerp(162, 142, t), lerp(106, 90, t), 1);
    }
  }
  // Open right flap, folded outward.
  if (y >= BOX_T - 4 && y <= BOX_T + 66 && x >= BOX_R - 8 && x <= BOX_R + 96) {
    const drop = (x - BOX_R) * 0.5;
    if (y >= BOX_T + drop - 4 && y <= BOX_T + drop + 26) {
      paint(x, y, 178, 134, 82, 1);
    }
  }
  // Dark inside of the box, a thin band just under the top rim where the
  // kitten sits — gives the peek-out its depth.
  if (x >= BOX_L + 8 && x <= BOX_R - 8 && y >= BOX_T - 26 && y < BOX_T) {
    const inner = 1 - sstep(BOX_T - 26, BOX_T - 4, y);
    paint(x, y, 96, 68, 40, inner * 0.85);
  }
}

// ---------------------------------------------------------------------------
// Scene layer 3: the red yarn ball beside the box, with a loose strand
// ---------------------------------------------------------------------------
const YARN_CX = 806;
const YARN_CY = 836;
const YARN_R = 78;

function paintYarn(x: number, y: number): void {
  // Loose strand curving from the ball toward the box, drawn first.
  const strand =
    segDist(x, y, 736, 872, 668, 900) < 5 ||
    segDist(x, y, 668, 900, 596, 884) < 5;
  if (strand) paint(x, y, 178, 52, 44, 0.95);

  // The ball itself: deep red, lit from the upper left.
  const d = ell(x, y, YARN_CX, YARN_CY, YARN_R, YARN_R);
  if (d > 1.06) return;
  const m = 1 - sstep(0.92, 1.04, d);
  const lx = (x - YARN_CX) / YARN_R;
  const ly = (y - YARN_CY) / YARN_R;
  const light = clamp(0.72 + 0.38 * (0.7 * (1 - lx) * 0.6 + 0.7 * (1 - ly) * 0.6), 0.55, 1.15);
  let r = 196 * light;
  let g = 62 * light;
  let b = 48 * light;
  // Wound-yarn arcs: darker curved bands wrapping around the ball.
  const band = Math.sin((x - YARN_CX) * 0.16 + (y - YARN_CY) * 0.10);
  const band2 = Math.sin((x - YARN_CX) * 0.05 - (y - YARN_CY) * 0.14 + 2.0);
  const shade = 1 - 0.22 * Math.max(0, band) * 0.5 - 0.18 * Math.max(0, band2) * 0.5;
  r *= shade;
  g *= shade;
  b *= shade;
  // Soft contact shadow under the ball.
  paint(x, y, r, g, b, m);
  const csh = ellMask(x, y, YARN_CX, YARN_CY + YARN_R + 8, YARN_R + 8, 12, 0.3);
  if (csh > 0 && d > 1) paint(x, y, 120, 92, 58, csh * 0.22);
}

// ---------------------------------------------------------------------------
// Scene layer 4: the grey tabby kitten
// ---------------------------------------------------------------------------
const HEAD_CX = 446;
const HEAD_CY = 478;
const HEAD_RX = 174;
const HEAD_RY = 154;

// Point-in-triangle test (sign method).
function inTri(x: number, y: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
  const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by);
  const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy);
  const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

function paintEar(x: number, y: number, left: boolean): void {
  const s = left ? -1 : 1;
  // Outer ear: a soft triangle rising from the head.
  const ax = HEAD_CX + s * 150;
  const ay = HEAD_CY - 128;
  const bx = HEAD_CX + s * 196;
  const by = HEAD_CY - 252;
  const cx = HEAD_CX + s * 52;
  const cy = HEAD_CY - 176;
  if (!inTri(x, y, ax, ay, bx, by, cx, cy)) return;
  // Grey fur, a touch darker than the head, lit from the top.
  const t = clamp((y - (HEAD_CY - 252)) / 130, 0, 1);
  paint(x, y, lerp(150, 128, t), lerp(156, 134, t), lerp(164, 142, t), 1);
  // Inner ear: smaller pink triangle tucked inside.
  const ix = HEAD_CX + s * 148;
  const iy = HEAD_CY - 148;
  const jx = HEAD_CX + s * 182;
  const jy = HEAD_CY - 226;
  const kx = HEAD_CX + s * 82;
  const ky = HEAD_CY - 172;
  if (inTri(x, y, ix, iy, jx, jy, kx, ky)) {
    paint(x, y, 232, 164, 172, 1);
  }
}

function paintEye(x: number, y: number, cx: number, cy: number): void {
  const d = Math.hypot(x - cx, y - cy);
  if (d > 42) return;
  // White of the eye, just a thin rim — the iris fills almost the whole eye.
  paint(x, y, 250, 246, 238, 1);
  if (d > 36) return;
  // Iris: green-gold — golden near the pupil, leaf-green at the rim.
  const t = d / 36;
  const gold = 1 - sstep(0.15, 0.75, t);
  let r = lerp(96, 206, gold);
  let g = lerp(138, 164, gold);
  let b = lerp(62, 62, gold);
  // Fine radial fibres in the iris.
  const ang = Math.atan2(y - cy, x - cx);
  const fibre = 0.5 + 0.5 * Math.sin(ang * 26 + d * 0.4);
  const f = 1 - 0.10 * fibre;
  paint(x, y, r * f, g * f, b * f, 1);
  // Tall dark pupil, the classic kitten stare.
  const pd = ell(x, y, cx, cy, 11, 25);
  if (pd < 1) paint(x, y, 26, 20, 18, 1 - sstep(0.85, 1, pd));
  // Two catch-lights: one big, one tiny, upper left — the eyes sparkle.
  const h1 = disc(x, y, cx - 13, cy - 14, 8, 3);
  if (h1 > 0) paint(x, y, 255, 255, 255, h1);
  const h2 = disc(x, y, cx + 12, cy + 12, 3.5, 2);
  if (h2 > 0) paint(x, y, 255, 255, 255, h2 * 0.8);
}

function paintKitten(x: number, y: number): void {
  paintEar(x, y, true);
  paintEar(x, y, false);

  const d = ell(x, y, HEAD_CX, HEAD_CY, HEAD_RX, HEAD_RY);
  if (d > 1.02) return;
  const m = 1 - sstep(0.94, 1.02, d);

  // Grey fur: silvery at the top where the light falls, warmer low down.
  const lx = (x - HEAD_CX) / HEAD_RX;
  const ly = (y - HEAD_CY) / HEAD_RY;
  const light = clamp(1.02 - 0.16 * lx - 0.14 * ly, 0.8, 1.12);
  let r = 168 * light;
  let g = 174 * light;
  let b = 182 * light;
  // Fine fur streaks: faint, smooth, so the picture stays compressible.
  const streak = 0.5 + 0.5 * Math.sin(x * 0.9 + y * 0.35 + hash2(x >> 3, y >> 3) * 2);
  const sf = 1 - 0.035 * streak;
  r *= sf;
  g *= sf;
  b *= sf;
  // Tabby stripes on the forehead: soft dark bands fanning from the crown.
  if (y < HEAD_CY - 58 && Math.abs(x - HEAD_CX) < 118) {
    const band = Math.sin((x - HEAD_CX) * 0.085);
    const stripe = Math.max(0, band) * (1 - Math.abs(x - HEAD_CX) / 130);
    const depth = 0.30 * stripe * (1 - sstep(HEAD_CY - 130, HEAD_CY - 58, y));
    r *= 1 - depth;
    g *= 1 - depth;
    b *= 1 - depth;
  }
  // Cheek stripes: short diagonal marks on both cheeks.
  for (const s of [-1, 1]) {
    const cxp = HEAD_CX + s * 118;
    const cyp = HEAD_CY + 18;
    const along = (x - cxp) * 0.7 * s + (y - cyp) * 0.7;
    const across = (x - cxp) * 0.7 - (y - cyp) * 0.7 * s;
    if (Math.abs(across) < 34 && along > -8 && along < 66) {
      const stripe = Math.max(0, Math.sin(along * 0.32)) * (1 - Math.abs(across) / 34);
      const depth = 0.22 * stripe;
      r *= 1 - depth;
      g *= 1 - depth;
      b *= 1 - depth;
    }
  }
  paint(x, y, r, g, b, m);

  // Cream muzzle patch under the nose, where the fur turns pale.
  const muz = ellMask(x, y, HEAD_CX, HEAD_CY + 84, 96, 52, 0.25);
  if (muz > 0) paint(x, y, 232, 226, 216, muz * 0.85);

  // Rosy blush on both cheeks.
  for (const s of [-1, 1]) {
    const bl = disc(x, y, HEAD_CX + s * 108, HEAD_CY + 62, 26, 16);
    if (bl > 0) paint(x, y, 238, 178, 176, bl * 0.35);
  }

  // The eyes — big, round, green-gold, looking straight at you.
  paintEye(x, y, HEAD_CX - 68, HEAD_CY - 8);
  paintEye(x, y, HEAD_CX + 68, HEAD_CY - 8);

  // Pink nose: a soft little triangle.
  if (inTri(x, y, HEAD_CX - 17, HEAD_CY + 58, HEAD_CX + 17, HEAD_CY + 58, HEAD_CX, HEAD_CY + 82)) {
    paint(x, y, 228, 138, 152, 1);
  }
  // Mouth: a tiny "w" curve under the nose.
  const m1 = segDist(x, y, HEAD_CX, HEAD_CY + 82, HEAD_CX - 14, HEAD_CY + 96);
  const m2 = segDist(x, y, HEAD_CX, HEAD_CY + 82, HEAD_CX + 14, HEAD_CY + 96);
  const mouth = Math.min(m1, m2);
  if (mouth < 2.4) paint(x, y, 96, 70, 66, 1 - sstep(1.2, 2.4, mouth));

  // Long white whiskers fanning from both cheeks.
  const whiskers: Array<[number, number, number, number]> = [
    [HEAD_CX - 78, HEAD_CY + 62, HEAD_CX - 218, HEAD_CY + 30],
    [HEAD_CX - 80, HEAD_CY + 76, HEAD_CX - 214, HEAD_CY + 72],
    [HEAD_CX - 76, HEAD_CY + 90, HEAD_CX - 200, HEAD_CY + 116],
    [HEAD_CX + 78, HEAD_CY + 62, HEAD_CX + 218, HEAD_CY + 30],
    [HEAD_CX + 80, HEAD_CY + 76, HEAD_CX + 214, HEAD_CY + 72],
    [HEAD_CX + 76, HEAD_CY + 90, HEAD_CX + 200, HEAD_CY + 116],
  ];
  for (const [x1, y1, x2, y2] of whiskers) {
    const wd = segDist(x, y, x1, y1, x2, y2);
    if (wd < 1.6) paint(x, y, 250, 246, 238, (1 - sstep(0.7, 1.6, wd)) * 0.9);
  }
}

// ---------------------------------------------------------------------------
// Scene layer 5: little paws draped over the box rim, pink pads showing
// ---------------------------------------------------------------------------
function paintPaw(x: number, y: number, cx: number, cy: number): void {
  const d = ell(x, y, cx, cy, 54, 30);
  if (d > 1.02) return;
  const m = 1 - sstep(0.9, 1.02, d);
  const light = clamp(1.04 - 0.10 * ((y - cy) / 30), 0.85, 1.1);
  paint(x, y, 158 * light, 164 * light, 172 * light, m);
  // Three little toe beans and one main pad, all pink.
  const toes: Array<[number, number, number, number]> = [
    [cx - 26, cy + 12, 11, 8],
    [cx, cy + 16, 11, 8],
    [cx + 26, cy + 12, 11, 8],
    [cx, cy - 2, 17, 11],
  ];
  for (const [tx, ty, trx, try_] of toes) {
    const td = ellMask(x, y, tx, ty, trx, try_, 0.3);
    if (td > 0) paint(x, y, 236, 158, 168, td * 0.95);
  }
}

// ---------------------------------------------------------------------------
// Render + entry point
// ---------------------------------------------------------------------------
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));

function render(): void {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      paintWall(x, y);
      paintBlanket(x, y);
      paintBox(x, y);
      paintYarn(x, y);
      paintKitten(x, y);
      paintPaw(x, y, 330, 656);
      paintPaw(x, y, 562, 656);
    }
  }
}

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR;
  if (!outDir) {
    throw new Error("MAKEFUN_OUTPUT_DIR is not set — refusing to write anywhere else");
  }
  mkdirSync(outDir, { recursive: true });
  render();
  const png = encodePng(px, W, H);
  if (png.length > MAX_BYTES) {
    throw new Error(`entry.png is ${png.length} bytes, over the 1 MiB cap`);
  }
  const outPath = join(outDir, "entry.png");
  writeFileSync(outPath, png);
  try {
    chmodSync(outPath, 0o644);
  } catch {
    // Readability of the file is best-effort; the bytes are already written.
  }
  console.log(`wrote ${outPath} (${png.length} bytes, ${W}x${H}) from ${SCRIPT_DIR}`);
}

main();
