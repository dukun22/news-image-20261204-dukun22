// The World Today — Friday 4 December 2026.
// Fresh poster renderer for the News Image 4 Dec bounty (news-image-20261204).
// Written from scratch: reads stories.json in this folder and draws a
// 1024x1024 PNG to entry.png. Only Node built-ins are used; the PNG is
// encoded by hand (zlib deflate) and all lettering comes from a small
// 5x7 bitmap font defined below. No clock, no randomness, no network —
// two runs produce identical bytes.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = JSON.parse(readFileSync(join(HERE, "stories.json"), "utf8"));

const W = 1024;
const H = 1024;

// ---- palette: [r, g, b] ----
const PAPER = [247, 242, 231];
const PAPER2 = [242, 232, 205];
const INK = [18, 18, 18];
const RED = [176, 32, 32];
const GOLD = [198, 158, 38];
const GREEN = [28, 118, 52];
const BLUE = [30, 90, 190];
const AMBER = [206, 116, 8];
const SEA = [165, 198, 230];
const LAND = [168, 188, 126];
const NIGHT = [24, 32, 62];
const WHITE = [255, 255, 255];
const BROWN = [139, 90, 43];
const DARKGREY = [52, 52, 52];
const SKY = [188, 214, 247];
const ORANGE = [243, 156, 18];
const NAVY = [31, 42, 68];
const TAN = [217, 196, 154];

const BADGE_FILL = {
  CONFIRMED: GREEN,
  OFFICIAL: BLUE,
  REPORTED: AMBER,
  CLAIM: RED,
};

// ---- PNG encoder (hand-rolled, deterministic) ----
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePng(rgba, w, h) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0; // filter: none
    raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (1 + w * 4) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---- drawing board: an RGBA pixel buffer with flat-shape helpers ----
class Board {
  constructor(w, h, fill) {
    this.w = w;
    this.h = h;
    this.px = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      this.px[i * 4] = fill[0];
      this.px[i * 4 + 1] = fill[1];
      this.px[i * 4 + 2] = fill[2];
      this.px[i * 4 + 3] = 255;
    }
  }
  dot(x, y, c) {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.px[i] = c[0];
    this.px[i + 1] = c[1];
    this.px[i + 2] = c[2];
  }
  fill(x, y, w, h, c) {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.w, Math.ceil(x + w));
    const y1 = Math.min(this.h, Math.ceil(y + h));
    for (let yy = y0; yy < y1; yy++) {
      let i = (yy * this.w + x0) * 4;
      for (let xx = x0; xx < x1; xx++) {
        this.px[i] = c[0];
        this.px[i + 1] = c[1];
        this.px[i + 2] = c[2];
        i += 4;
      }
    }
  }
  frame(x, y, w, h, c, t = 1) {
    this.fill(x, y, w, t, c);
    this.fill(x, y + h - t, w, t, c);
    this.fill(x, y, t, h, c);
    this.fill(x + w - t, y, t, h, c);
  }
  line(x0, y0, x1, y1, c) {
    // Bresenham needs integer endpoints; callers pass fractional geometry.
    x0 = Math.round(x0);
    y0 = Math.round(y0);
    x1 = Math.round(x1);
    y1 = Math.round(y1);
    let dx = Math.abs(x1 - x0);
    let dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.dot(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
  }
  disc(cx, cy, r, c) {
    for (let y = -r; y <= r; y++) {
      const half = Math.floor(Math.sqrt(r * r - y * y));
      for (let x = -half; x <= half; x++) this.dot(cx + x, cy + y, c);
    }
  }
  ring(cx, cy, r, c, t = 1) {
    for (let a = 0; a < 360; a += 1) {
      const rad = (a * Math.PI) / 180;
      for (let k = 0; k < t; k++) {
        this.dot(Math.round(cx + (r + k) * Math.cos(rad)), Math.round(cy + (r + k) * Math.sin(rad)), c);
      }
    }
  }
  ellipse(cx, cy, rx, ry, c) {
    for (let y = -ry; y <= ry; y++) {
      const half = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry))));
      for (let x = -half; x <= half; x++) this.dot(cx + x, cy + y, c);
    }
  }
  poly(points, c) {
    // scanline fill for a simple polygon given as [[x,y], ...]
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of points) {
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      const xs = [];
      for (let i = 0; i < points.length; i++) {
        const [ax, ay] = points[i];
        const [bx, by] = points[(i + 1) % points.length];
        if ((ay <= y && by > y) || (by <= y && ay > y)) {
          xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.floor(xs[k]); x <= Math.ceil(xs[k + 1]); x++) this.dot(x, y, c);
      }
    }
  }
  tri(x0, y0, x1, y1, x2, y2, c) {
    this.poly([[x0, y0], [x1, y1], [x2, y2]], c);
  }
}

// ---- 5x7 bitmap font: each glyph is 7 rows of 5 cells, '#' = ink ----
// Only capitals, digits and punctuation are needed: every string on the
// poster is upper-cased before drawing.
const GLYPHS = {
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".####", "#....", "#....", "#....", "#....", "#....", ".####"],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".####", "#....", "#....", "#.###", "#...#", "#...#", ".###."],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "##..#", "#.#.#", "#..##", "#..##", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  "0": [".###.", "#..##", "#.#.#", "##..#", "#...#", "#...#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  "3": ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": [".###.", "#....", "#....", "####.", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "...#.", "..#..", "..#..", "..#.."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "....#", ".###."],
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
  ".": [".....", ".....", ".....", ".....", ".....", ".##..", ".##.."],
  ",": [".....", ".....", ".....", ".....", ".##..", ".##..", ".#..."],
  ":": [".....", ".##..", ".##..", ".....", ".##..", ".##..", "....."],
  ";": [".....", ".##..", ".##..", ".....", ".##..", ".##..", ".#..."],
  "!": ["..#..", "..#..", "..#..", "..#..", "..#..", ".....", "..#.."],
  "?": [".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."],
  "-": [".....", ".....", ".....", "#####", ".....", ".....", "....."],
  "(": ["...#.", "..#..", ".#...", ".#...", ".#...", "..#..", "...#."],
  ")": [".#...", "..#..", "...#.", "...#.", "...#.", "..#..", ".#..."],
  "/": ["....#", "....#", "...#.", "..#..", ".#...", "#....", "#...."],
  "%": ["##..#", "##.#.", "...#.", "..#..", ".#...", "#.###", "#..##"],
  $: ["..#..", ".####", "#.#.#", ".###.", "..#.#", "####.", "..#.."],
  "&": [".##..", "#..#.", "#.#..", ".#...", "#.#.#", "#..#.", ".##.#"],
  "+": [".....", "..#..", "..#..", "#####", "..#..", "..#..", "....."],
  "=": [".....", ".....", "#####", ".....", "#####", ".....", "....."],
  "*": [".....", ".#.#.", ".###.", "#####", ".###.", ".#.#.", "....."],
  "#": [".#.#.", ".#.#.", "#####", ".#.#.", "#####", ".#.#.", ".#.#."],
  "@": [".###.", "#...#", "#.###", "#.#.#", "#.###", "#....", ".####"],
  _: [".....", ".....", ".....", ".....", ".....", ".....", "#####"],
  '"': [".#.#.", ".#.#.", ".#.#.", ".....", ".....", ".....", "....."],
  "'": ["..#..", "..#..", ".#...", ".....", ".....", ".....", "....."],
  "<": ["...#.", "..#..", ".#...", "#....", ".#...", "..#..", "...#."],
  ">": [".#...", "..#..", "...#.", "....#", "...#.", "..#..", ".#..."],
  "[": [".###.", ".#...", ".#...", ".#...", ".#...", ".#...", ".###."],
  "]": [".###.", "...#.", "...#.", "...#.", "...#.", "...#.", ".###."],
  "\\": ["#....", "#....", ".#...", "..#..", "...#.", "....#", "....#"],
  "|": ["..#..", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  "^": ["..#..", ".#.#.", ".....", ".....", ".....", ".....", "....."],
  "~": [".....", ".....", ".##.#", "#.#.#", ".....", ".....", "....."],
  "`": ["..#..", ".#...", ".....", ".....", ".....", ".....", "....."],
  "{": ["...##", "..#..", "..#..", ".##..", "..#..", "..#..", "...##"],
  "}": ["##...", "..#..", "..#..", "..##.", "..#..", "..#..", "##..."],
};

const BLANK = [".....", ".....", ".....", ".....", ".....", ".....", "....."];

// Normalise stray punctuation to what the font can draw, then upper-case.
function clean(s) {
  return String(s)
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/×/g, "x")
    .replace(/°/g, "C")
    .toUpperCase();
}

function glyphOf(ch) {
  return GLYPHS[ch] || BLANK;
}

// ---- text engine (methods on Board) ----
// sx / sy = pixels per font cell, horizontally / vertically (may be fractional).
// advance per character = 6*sx + track. bold re-draws the glyph shifted right.
Board.prototype.advance = function (sx, track = 0) {
  return 6 * sx + track;
};

Board.prototype.textWidth = function (s, sx, track = 0, bold = false) {
  const w = clean(s).length * this.advance(sx, track);
  return bold ? w + Math.max(1, Math.round(sx * 0.25)) : w;
};

Board.prototype.drawGlyph = function (ch, x, y, sx, sy, c) {
  const g = glyphOf(ch);
  for (let r = 0; r < 7; r++) {
    const row = g[r];
    const y0 = Math.floor(y + r * sy);
    const y1 = Math.ceil(y + (r + 1) * sy);
    for (let col = 0; col < 5; col++) {
      if (row[col] !== "#") continue;
      const x0 = Math.floor(x + col * sx);
      const x1 = Math.ceil(x + (col + 1) * sx);
      this.fill(x0, y0, x1 - x0, y1 - y0, c);
    }
  }
};

// Draw a string. opts: sx, sy, c, bold, align ("left"|"center"|"right"),
// track (extra px between characters, may be negative). Returns width drawn.
Board.prototype.txt = function (s, x, y, opts = {}) {
  const sx = opts.sx ?? 1;
  const sy = opts.sy ?? 1;
  const c = opts.c ?? INK;
  const bold = !!opts.bold;
  const track = opts.track ?? 0;
  const str = clean(s);
  const w = this.textWidth(str, sx, track, bold);
  let px = x;
  if (opts.align === "center") px = x - w / 2;
  if (opts.align === "right") px = x - w;
  const adv = this.advance(sx, track);
  const boldDx = bold ? Math.max(1, Math.round(sx * 0.25)) : 0;
  for (let i = 0; i < str.length; i++) {
    const gx = px + i * adv;
    this.drawGlyph(str[i], gx, y, sx, sy, c);
    if (bold) this.drawGlyph(str[i], gx + boldDx, y, sx, sy, c);
  }
  return w;
};

// Greedy word wrap on the cleaned string; returns an array of lines.
Board.prototype.wrap = function (s, maxW, sx, track = 0, bold = false) {
  const str = clean(s);
  const adv = this.advance(sx, track);
  const words = str.split(" ");
  const lines = [];
  let cur = "";
  const push = () => {
    if (cur) lines.push(cur);
    cur = "";
  };
  for (const word of words) {
    const trial = cur ? cur + " " + word : word;
    if (trial.length * adv <= maxW || !cur) {
      cur = trial;
    } else {
      push();
      // a single over-long word is hard-split by characters
      let w = word;
      while (w.length * adv > maxW) {
        const n = Math.max(1, Math.floor(maxW / adv));
        lines.push(w.slice(0, n));
        w = w.slice(n);
      }
      cur = w;
    }
  }
  push();
  return lines;
};

// A status badge: coloured pill with white capital text. Returns pill width.
Board.prototype.badge = function (x, y, label) {
  const fill = BADGE_FILL[label] || GREY;
  const w = label.length * 6 + 6;
  const h = 11;
  this.fill(x, y, w, h, fill);
  this.txt(label, x + 3, y + 2, { sx: 1, sy: 1, c: WHITE });
  return w;
};

// Kicker line: bold kicker text followed by a status badge. Returns width.
Board.prototype.kicker = function (x, y, kick, badgeLabel) {
  const w = this.txt(kick, x, y, { sx: 1, sy: 1, c: INK, bold: true });
  this.badge(x + w + 4, y - 1, badgeLabel);
  return w + 4 + badgeLabel.length * 6 + 6;
};

// ---- flat-code illustrations: one small scene per story ----
// Each painter fills the rectangle (x, y, w, h) with simple shapes.
// All coordinates are fractions of the rectangle, so the same painter
// works at feature-card size and at lead-panel size.
const SCENES = {
  heat(b, x, y, w, h) {
    b.fill(x, y, w, h * 0.62, [245, 166, 35]); // hot orange sky
    b.fill(x, y + h * 0.62, w, h * 0.38, [43, 43, 43]); // scorched ground
    b.disc(x + w * 0.76, y + h * 0.3, h * 0.26, [255, 217, 59]); // sun
    b.disc(x + w * 0.76, y + h * 0.3, h * 0.18, [255, 240, 150]);
    // thermometer, left
    b.fill(x + w * 0.1, y + h * 0.12, w * 0.09, h * 0.62, WHITE);
    b.fill(x + w * 0.115, y + h * 0.16, w * 0.06, h * 0.5, RED);
    b.disc(x + w * 0.145, y + h * 0.78, h * 0.11, RED);
    // distant rooftops
    b.fill(x + w * 0.45, y + h * 0.5, w * 0.2, h * 0.12, INK);
    b.fill(x + w * 0.68, y + h * 0.44, w * 0.16, h * 0.18, INK);
  },
  chip(b, x, y, w, h) {
    b.fill(x, y, w, h, NAVY);
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const s = Math.min(w, h) * 0.62;
    // pins
    for (let i = 0; i < 4; i++) {
      const py = cy - s * 0.36 + i * s * 0.24;
      b.fill(cx - s * 0.72, py, s * 0.22, s * 0.08, GOLD);
      b.fill(cx + s * 0.5, py, s * 0.22, s * 0.08, GOLD);
    }
    b.fill(cx - s / 2, cy - s / 2, s, s, GOLD); // chip body
    b.fill(cx - s * 0.3, cy - s * 0.3, s * 0.6, s * 0.6, NAVY); // die
    b.txt("AI", cx, cy - 4, { sx: 1, sy: 1, c: WHITE, bold: true, align: "center" });
  },
  capitol(b, x, y, w, h) {
    b.fill(x, y, w, h, SKY);
    const cx = x + w * 0.5;
    // dome
    b.disc(cx, y + h * 0.42, h * 0.24, WHITE);
    b.fill(cx - h * 0.24, y + h * 0.42, h * 0.48, h * 0.1, WHITE);
    // flag on top
    b.fill(cx, y + h * 0.04, 2, h * 0.16, INK);
    b.fill(cx + 2, y + h * 0.04, w * 0.08, h * 0.1, RED);
    // colonnade
    b.fill(x + w * 0.12, y + h * 0.52, w * 0.76, h * 0.3, WHITE);
    for (let i = 0; i < 5; i++) {
      b.fill(x + w * (0.16 + i * 0.15), y + h * 0.56, w * 0.03, h * 0.22, [200, 210, 225]);
    }
    b.fill(x, y + h * 0.82, w, h * 0.18, [120, 130, 145]); // steps
    b.fill(x, y + h * 0.88, w, h * 0.12, [100, 110, 125]);
  },
  tanker(b, x, y, w, h) {
    b.fill(x, y, w, h * 0.55, [207, 227, 245]); // pale sky
    b.fill(x, y + h * 0.55, w, h * 0.45, [46, 111, 183]); // sea
    // containers
    const cols = [RED, GOLD, BLUE, GREEN, ORANGE];
    for (let i = 0; i < 5; i++) {
      b.fill(x + w * (0.1 + i * 0.13), y + h * 0.38, w * 0.11, h * 0.17, cols[i]);
    }
    // bridge tower
    b.fill(x + w * 0.8, y + h * 0.3, w * 0.1, h * 0.25, WHITE);
    b.fill(x + w * 0.82, y + h * 0.33, w * 0.06, h * 0.05, NAVY);
    // hull
    b.fill(x + w * 0.05, y + h * 0.55, w * 0.9, h * 0.18, INK);
    b.fill(x + w * 0.05, y + h * 0.7, w * 0.9, h * 0.05, RED);
    // bow + waves
    b.tri(x + w * 0.95, y + h * 0.55, x + w * 0.95, y + h * 0.73, x + w * 0.99, y + h * 0.64, INK);
    b.fill(x + w * 0.1, y + h * 0.82, w * 0.2, 2, WHITE);
    b.fill(x + w * 0.55, y + h * 0.86, w * 0.25, 2, WHITE);
  },
  knesset(b, x, y, w, h) {
    b.fill(x, y, w, h, [223, 233, 245]);
    const cx = x + w * 0.5;
    // pediment + hall
    b.tri(x + w * 0.18, y + h * 0.38, x + w * 0.82, y + h * 0.38, cx, y + h * 0.14, TAN);
    b.fill(x + w * 0.18, y + h * 0.38, w * 0.64, h * 0.44, TAN);
    for (let i = 0; i < 5; i++) {
      b.fill(x + w * (0.23 + i * 0.12), y + h * 0.44, w * 0.045, h * 0.32, WHITE);
    }
    b.fill(x + w * 0.18, y + h * 0.82, w * 0.64, h * 0.06, [160, 140, 110]);
    b.fill(x, y + h * 0.88, w, h * 0.12, [140, 170, 110]); // lawn
    // flag
    b.fill(cx, y + h * 0.02, 2, h * 0.14, INK);
    b.fill(cx + 2, y + h * 0.02, w * 0.09, h * 0.09, WHITE);
    b.fill(cx + 2, y + h * 0.05, w * 0.09, 2, BLUE);
  },
  flags(b, x, y, w, h) {
    b.fill(x, y, w, h, [232, 238, 247]);
    b.fill(x, y + h * 0.85, w, h * 0.15, [140, 170, 110]); // ground
    // Korea flag (left)
    const kx = x + w * 0.08;
    const kw = w * 0.36;
    b.fill(kx, y + h * 0.16, 2, h * 0.7, INK);
    b.fill(kx + 2, y + h * 0.16, kw, h * 0.34, WHITE);
    b.disc(kx + 2 + kw / 2, y + h * 0.28, h * 0.09, RED);
    b.disc(kx + 2 + kw / 2, y + h * 0.36, h * 0.07, BLUE);
    // Japan flag (right)
    const jx = x + w * 0.56;
    const jw = w * 0.36;
    b.fill(jx, y + h * 0.16, 2, h * 0.7, INK);
    b.fill(jx + 2, y + h * 0.16, jw, h * 0.34, WHITE);
    b.disc(jx + 2 + jw / 2, y + h * 0.33, h * 0.11, RED);
  },
  jobs(b, x, y, w, h) {
    b.fill(x, y, w, h, [242, 237, 224]);
    const base = y + h * 0.85;
    const heights = [0.22, 0.34, 0.46, 0.58, 0.72];
    const cols = [BLUE, BLUE, GREEN, BLUE, GOLD];
    for (let i = 0; i < 5; i++) {
      const bw = w * 0.13;
      const bx = x + w * (0.08 + i * 0.18);
      b.fill(bx, base - h * heights[i], bw, h * heights[i], cols[i]);
    }
    b.fill(x + w * 0.04, base, w * 0.92, 2, INK); // axis
    b.fill(x + w * 0.04, y + h * 0.08, 2, h * 0.78, INK);
    // trend arrow
    b.line(x + w * 0.1, base - h * 0.2, x + w * 0.9, base - h * 0.68, RED);
    b.tri(x + w * 0.9, base - h * 0.68, x + w * 0.84, base - h * 0.68, x + w * 0.9, base - h * 0.6, RED);
  },
  screen(b, x, y, w, h) {
    b.fill(x, y, w, h, [20, 20, 20]);
    b.fill(x + w * 0.08, y + h * 0.12, w * 0.84, h * 0.68, [42, 42, 48]);
    b.frame(x + w * 0.08, y + h * 0.12, w * 0.84, h * 0.68, [90, 90, 95], 1);
    // play triangle
    b.tri(
      x + w * 0.44, y + h * 0.26,
      x + w * 0.44, y + h * 0.66,
      x + w * 0.62, y + h * 0.46,
      WHITE,
    );
    b.fill(x + w * 0.08, y + h * 0.86, w * 0.84, h * 0.06, RED); // progress bar
    b.fill(x + w * 0.08, y + h * 0.86, w * 0.3, h * 0.06, WHITE);
  },
  court(b, x, y, w, h) {
    b.fill(x, y, w, h, [232, 220, 200]);
    // side columns
    b.fill(x + w * 0.06, y + h * 0.1, w * 0.08, h * 0.7, [200, 185, 160]);
    b.fill(x + w * 0.86, y + h * 0.1, w * 0.08, h * 0.7, [200, 185, 160]);
    // judge bench
    b.fill(x + w * 0.18, y + h * 0.52, w * 0.64, h * 0.3, [120, 82, 40]);
    b.fill(x + w * 0.18, y + h * 0.52, w * 0.64, h * 0.05, [90, 60, 28]);
    // gavel + papers
    b.fill(x + w * 0.3, y + h * 0.44, w * 0.14, h * 0.07, [90, 60, 28]);
    b.line(x + w * 0.37, y + h * 0.47, x + w * 0.48, y + h * 0.42, [90, 60, 28]);
    b.fill(x + w * 0.58, y + h * 0.46, w * 0.16, h * 0.05, WHITE);
    b.fill(x, y + h * 0.82, w, h * 0.18, [150, 125, 95]); // floor
  },
  medal(b, x, y, w, h) {
    b.fill(x, y, w, h, [233, 228, 216]);
    const cx = x + w * 0.5;
    // ribbon
    b.tri(cx - w * 0.03, y, cx + w * 0.1, y, cx, y + h * 0.42, RED);
    b.tri(cx + w * 0.03, y, cx - w * 0.1, y, cx, y + h * 0.42, BLUE);
    // medal
    b.disc(cx, y + h * 0.62, h * 0.28, GOLD);
    b.ring(cx, y + h * 0.62, h * 0.24, [160, 120, 25], 2);
    b.txt("N", cx, y + h * 0.62 - 4, { sx: 1, sy: 1, c: [120, 85, 15], bold: true, align: "center" });
  },
  pump(b, x, y, w, h) {
    b.fill(x, y, w, h, [223, 232, 242]);
    b.fill(x, y + h * 0.82, w, h * 0.18, [150, 155, 160]); // forecourt
    // pump body
    const px = x + w * 0.28;
    const pw = w * 0.36;
    b.fill(px, y + h * 0.12, pw, h * 0.7, WHITE);
    b.fill(px, y + h * 0.12, pw, h * 0.12, RED);
    b.fill(px + pw * 0.12, y + h * 0.3, pw * 0.76, h * 0.2, NAVY); // display
    b.txt("155.69", px + pw / 2, y + h * 0.34, { sx: 1, sy: 1, c: WHITE, align: "center" });
    b.fill(px + pw * 0.2, y + h * 0.58, pw * 0.6, h * 0.08, GOLD); // nozzle slot
    // hose
    b.line(px + pw, y + h * 0.3, x + w * 0.82, y + h * 0.4, INK);
    b.line(x + w * 0.82, y + h * 0.4, x + w * 0.82, y + h * 0.72, INK);
    b.fill(x + w * 0.79, y + h * 0.7, w * 0.06, h * 0.1, RED);
    // canopy post
    b.fill(x + w * 0.06, y + h * 0.05, w * 0.04, h * 0.77, [120, 125, 130]);
  },
  hospital(b, x, y, w, h) {
    b.fill(x, y, w, h, [238, 244, 248]);
    b.fill(x, y + h * 0.82, w, h * 0.18, [170, 200, 170]); // floor
    // wall cross
    b.disc(x + w * 0.16, y + h * 0.24, h * 0.2, WHITE);
    b.fill(x + w * 0.13, y + h * 0.18, w * 0.06, h * 0.12, RED);
    b.fill(x + w * 0.1, y + h * 0.21, w * 0.12, h * 0.06, RED);
    // bed
    b.fill(x + w * 0.3, y + h * 0.5, w * 0.62, h * 0.1, WHITE); // mattress
    b.fill(x + w * 0.3, y + h * 0.42, w * 0.18, h * 0.1, WHITE); // pillow
    b.fill(x + w * 0.48, y + h * 0.5, w * 0.44, h * 0.1, [46, 111, 183]); // blanket
    b.fill(x + w * 0.32, y + h * 0.6, w * 0.03, h * 0.22, INK); // legs
    b.fill(x + w * 0.87, y + h * 0.6, w * 0.03, h * 0.22, INK);
    // drip stand
    b.fill(x + w * 0.24, y + h * 0.18, 2, h * 0.5, INK);
    b.fill(x + w * 0.2, y + h * 0.14, w * 0.08, h * 0.1, [200, 220, 240]);
  },
  beijing(b, x, y, w, h) {
    b.fill(x, y, w, h, [192, 57, 43]); // red hall
    const cx = x + w * 0.5;
    // golden roof
    b.poly(
      [
        [x + w * 0.06, y + h * 0.5],
        [x + w * 0.94, y + h * 0.5],
        [cx + w * 0.22, y + h * 0.14],
        [cx - w * 0.22, y + h * 0.14],
      ],
      [242, 194, 0],
    );
    b.fill(x + w * 0.06, y + h * 0.5, w * 0.88, h * 0.04, [200, 160, 0]);
    // columns
    for (let i = 0; i < 5; i++) {
      b.fill(x + w * (0.14 + i * 0.18), y + h * 0.54, w * 0.045, h * 0.3, [242, 194, 0]);
    }
    // dark doorway + base
    b.fill(cx - w * 0.07, y + h * 0.6, w * 0.14, h * 0.24, [90, 20, 16]);
    b.fill(x, y + h * 0.84, w, h * 0.16, [120, 30, 24]);
    // lanterns
    b.disc(x + w * 0.05, y + h * 0.2, h * 0.05, [242, 194, 0]);
    b.disc(x + w * 0.95, y + h * 0.2, h * 0.05, [242, 194, 0]);
  },
  kyiv(b, x, y, w, h) {
    b.fill(x, y, w, h, NIGHT);
    // stars (fixed positions, deterministic)
    const stars = [
      [0.08, 0.12], [0.2, 0.08], [0.34, 0.16], [0.47, 0.07], [0.6, 0.14],
      [0.72, 0.09], [0.85, 0.15], [0.93, 0.07], [0.55, 0.24], [0.15, 0.26],
      [0.78, 0.3], [0.4, 0.3], [0.28, 0.05], [0.66, 0.05],
    ];
    for (const [fx, fy] of stars) b.dot(x + w * fx, y + h * fy, WHITE);
    // moon
    b.disc(x + w * 0.88, y + h * 0.18, h * 0.08, [240, 235, 210]);
    // skyline silhouettes
    const blocks = [
      [0.02, 0.5, 0.16, 0.5], [0.2, 0.38, 0.14, 0.62], [0.36, 0.55, 0.18, 0.45],
      [0.56, 0.42, 0.12, 0.58], [0.7, 0.52, 0.16, 0.48], [0.88, 0.45, 0.12, 0.55],
    ];
    for (const [fx, fy, fw, fh] of blocks) {
      b.fill(x + w * fx, y + h * fy, w * fw, h * fh, [8, 10, 22]);
    }
    // two lit windows
    b.fill(x + w * 0.23, y + h * 0.5, w * 0.05, h * 0.12, ORANGE);
    b.fill(x + w * 0.74, y + h * 0.62, w * 0.05, h * 0.12, ORANGE);
    b.fill(x, y + h * 0.95, w, h * 0.05, [5, 6, 14]);
  },
};

// ---- wire lines: rich text with per-character colours ----
// Region in red, story + outlet in ink, status badge in its badge colour.
function wireChars(wire) {
  const badgeCol = BADGE_FILL[wire.badge] || [90, 90, 90];
  const segs = [
    { s: wire.region, c: RED },
    { s: " - " + wire.text + " (" + wire.outlet + ") ", c: INK },
    { s: "[" + wire.badge + "]", c: badgeCol },
  ];
  const chars = [];
  for (const seg of segs) {
    for (const ch of clean(seg.s)) chars.push({ ch, c: seg.c });
  }
  return chars;
}

// Wrap a coloured char array into lines of at most maxChars characters.
function wireWrap(chars, maxChars) {
  const words = [];
  let cur = [];
  for (const cc of chars) {
    if (cc.ch === " ") {
      if (cur.length) words.push(cur);
      cur = [];
    } else {
      cur.push(cc);
    }
  }
  if (cur.length) words.push(cur);
  const lines = [];
  let line = [];
  for (const w of words) {
    const trial = line.length ? line.length + 1 + w.length : w.length;
    if (trial <= maxChars) {
      if (line.length) line.push({ ch: " ", c: INK });
      line.push(...w);
    } else {
      if (line.length) lines.push(line);
      line = [...w];
    }
  }
  if (line.length) lines.push(line);
  return lines;
}

// ---- one feature card: scene, kicker + badge, headline, summary ----
function featureCard(b, f, x, y) {
  const scene = SCENES[f.scene];
  if (scene) scene(b, x, y, 158, 50);
  b.frame(x, y, 158, 50, INK, 1);
  b.kicker(x, y + 54, f.kicker, f.badge);
  const hl = b.wrap(f.headline, 158, 1.35, 0, true).slice(0, 2);
  hl.forEach((ln, i) =>
    b.txt(ln, x, y + 68 + i * 14, { sx: 1.35, sy: 1.85, c: INK, bold: true }),
  );
  const sm = b.wrap(f.summary, 158, 1, -1).slice(0, 3);
  sm.forEach((ln, i) =>
    b.txt(ln, x, y + 100 + i * 9, { sx: 1, sy: 1, c: INK, track: -1 }),
  );
}

// ---- assemble the poster ----
function build() {
  const b = new Board(W, H, PAPER);
  b.frame(5, 5, W - 10, H - 10, INK, 2);

  // masthead
  b.txt(DATA.date, W / 2, 11, { sx: 1, sy: 1, c: INK, bold: true, align: "center" });
  b.txt(DATA.masthead, W / 2, 23, { sx: 10, sy: 10, c: INK, bold: true, align: "center" });
  b.fill(16, 97, 992, 2, INK);

  // region chips
  DATA.regions.forEach((region, i) => {
    const cx = 20 + i * 76;
    b.frame(cx, 103, 72, 18, INK, 1);
    b.txt(region, cx + 36, 108, { sx: 1, sy: 1, c: INK, track: -1, align: "center" });
  });

  // stats band
  const bandY = 127;
  const bandH = 44;
  b.fill(16, bandY, 992, bandH, INK);
  DATA.stats.forEach((st, i) => {
    const cx = 16 + (i + 0.5) * (992 / 6);
    const vc = st.label === "KIM TRIPS" ? GOLD : WHITE;
    b.txt(st.value, cx, bandY + 4, { sx: 2, sy: 3, c: vc, bold: true, align: "center" });
    b.txt(st.label, cx, bandY + 29, { sx: 1, sy: 1, c: GOLD, align: "center" });
    if (i > 0) b.fill(16 + Math.round((i * 992) / 6), bandY, 1, bandH, GOLD);
  });

  // legend
  b.txt(DATA.legend, W / 2, 177, { sx: 1, sy: 1, c: INK, align: "center" });

  // ---- lead row ----
  const colX = [16, 351, 686];
  const colW = 322;
  const lead = DATA.lead;

  // left: data chart + big headline
  b.txt(lead.chartTitle, colX[0], 191, { sx: 1, sy: 1, c: INK, bold: true });
  const barColors = { brown: BROWN, dark: DARKGREY, red: RED, gold: GOLD, blue: BLUE };
  lead.chart.forEach((bar, i) => {
    const by = 202 + i * 10;
    const bw = (bar.value / 60) * 180;
    b.txt(bar.label, colX[0], by, { sx: 1, sy: 1, c: INK });
    b.fill(colX[0] + 50, by, bw, 7, barColors[bar.color] || INK);
    b.txt("-" + bar.value + "%", colX[0] + 50 + bw + 4, by, { sx: 1, sy: 1, c: INK });
  });
  b.txt(lead.chartNote, colX[0], 252, { sx: 1, sy: 1, c: INK });
  b.kicker(colX[0], 263, lead.kicker, lead.badge);
  const leadHead = b.wrap(lead.headline, colW, 2.4, 0, true);
  leadHead.forEach((ln, i) =>
    b.txt(ln, colX[0], 278 + i * 27, { sx: 2.4, sy: 3.6, c: INK, bold: true }),
  );
  const leadSum = b.wrap(lead.summary, colW, 1, 0).slice(0, 2);
  leadSum.forEach((ln, i) => b.txt(ln, colX[0], 336 + i * 9, { sx: 1, sy: 1, c: INK }));
  b.txt(lead.numbers, colX[0], 358, { sx: 1, sy: 1, c: RED, bold: true });

  // middle + right: illustrated leads
  DATA.leads2.forEach((ld, k) => {
    const x = colX[1 + k];
    const scene = SCENES[ld.scene];
    if (scene) scene(b, x, 192, colW, 90);
    b.frame(x, 192, colW, 90, INK, 1);
    b.kicker(x, 288, ld.kicker, ld.badge);
    const hl = b.wrap(ld.headline, colW, 1.85, 0, true);
    hl.forEach((ln, i) =>
      b.txt(ln, x, 303 + i * 20, { sx: 1.85, sy: 2.7, c: INK, bold: true }),
    );
    const sm = b.wrap(ld.summary, colW, 1, 0).slice(0, 3);
    sm.forEach((ln, i) => b.txt(ln, x, 326 + i * 9, { sx: 1, sy: 1, c: INK }));
  });

  // ---- feature cards: two rows of six ----
  DATA.features.forEach((f, i) => {
    const row = Math.floor(i / 6);
    const col = i % 6;
    featureCard(b, f, 16 + col * 166, 376 + row * 138);
  });

  // ---- bottom left: 30 more dated stories ----
  b.txt(DATA.wires.length + " MORE DATED STORIES", 16, 652, {
    sx: 2,
    sy: 2.6,
    c: INK,
    bold: true,
  });
  b.fill(16, 672, 624, 2, INK);
  const wireCols = [16, 330];
  DATA.wires.forEach((wire, i) => {
    const col = Math.floor(i / 15);
    const row = i % 15;
    const lines = wireWrap(wireChars(wire), 60);
    if (lines.length > 2) console.warn("wire needs 3 lines:", wire.region, wire.text.slice(0, 40));
    const y0 = 680 + row * 18;
    lines.slice(0, 2).forEach((line, li) => {
      line.forEach((cc, ci) => b.drawGlyph(cc.ch, wireCols[col] + ci * 5, y0 + li * 8, 1, 1, cc.c));
    });
  });

  // ---- bottom right: world map, pin legend, timeline ----
  b.txt("THE WORLD IN ONE LOOK", 648, 652, { sx: 2, sy: 2.6, c: INK, bold: true });
  b.fill(648, 672, 360, 2, INK);
  const mapX = 648;
  const mapY = 680;
  const mapW = 360;
  const mapH = 140;
  b.fill(mapX, mapY, mapW, mapH, SEA);
  b.frame(mapX, mapY, mapW, mapH, INK, 1);
  // soft green land blobs (stylised continents)
  const blobs = [
    [0.17, 0.36, 0.13, 0.28], // N. America
    [0.25, 0.72, 0.055, 0.16], // S. America
    [0.47, 0.3, 0.055, 0.16], // Europe
    [0.52, 0.58, 0.075, 0.2], // Africa
    [0.72, 0.34, 0.15, 0.24], // Asia
    [0.8, 0.58, 0.05, 0.07], // S.E. Asia
    [0.86, 0.74, 0.055, 0.09], // Australia
    [0.44, 0.22, 0.02, 0.05], // Britain
    [0.86, 0.38, 0.02, 0.05], // Japan
  ];
  for (const [fx, fy, frx, fry] of blobs) {
    b.ellipse(mapX + fx * mapW, mapY + fy * mapH, frx * mapW, fry * mapH, LAND);
  }
  for (const pin of DATA.mapPins) {
    const px = mapX + pin.x * mapW;
    const py = mapY + pin.y * mapH;
    b.disc(px, py, 8, RED);
    b.txt(String(pin.n), px, py - 4, { sx: 1, sy: 1, c: WHITE, bold: true, align: "center" });
  }
  DATA.pinLegend.forEach((entry, i) => {
    const cx = 648 + Math.floor(i / 5) * 120;
    const cy = 826 + (i % 5) * 12;
    b.txt(entry, cx, cy, { sx: 1, sy: 1, c: INK });
  });

  b.txt("THE DAY IN UTC", 648, 886, { sx: 2, sy: 2.6, c: INK, bold: true });
  b.fill(648, 905, 360, 2, INK);
  DATA.timeline.forEach((t, i) => {
    const ty = 909 + i * 9;
    b.txt(t.time, 648, ty, { sx: 1, sy: 1, c: RED, bold: true });
    b.txt(t.text, 648 + 42, ty, { sx: 1, sy: 1, c: INK });
  });

  // ---- date-check box + footer ----
  b.fill(16, 964, 992, 24, PAPER2);
  b.frame(16, 964, 992, 24, RED, 2);
  b.txt(DATA.datecheck, W / 2, 972, { sx: 1, sy: 1, c: INK, align: "center" });
  b.txt(DATA.footer, W / 2, 994, { sx: 1, sy: 1, c: INK, align: "center" });

  return b;
}

const poster = build();
const png = encodePng(poster.px, W, H);
writeFileSync(join(HERE, "entry.png"), png);
console.log("wrote entry.png:", png.length, "bytes,", W + "x" + H);
