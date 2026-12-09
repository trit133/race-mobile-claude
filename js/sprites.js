// Procedural pixel art. Karts are tiny voxel models rendered from 16 angles;
// everything else is drawn pixel-by-pixel and given a dark cartoon outline.
import { makeCanvas, hexToRgb, clamp } from './util.js';
import { WHEELS, RAINBOW as RB } from './data.js';

export const KART_FRAMES = 16;
export const KART_SPR = 44; // sprite canvas size
const KCX = 22, KCY = 31;   // ground-center anchor inside the kart sprite
const OUTLINE = [26, 16, 32];

/* ---------- low level pixel helpers ---------- */

function pixCtx(w, h) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const api = {
    c, w, h,
    px(x, y, col) {
      x |= 0; y |= 0;
      if (x < 0 || y < 0 || x >= w || y >= h || !col) return;
      const [r, g, b] = typeof col === 'string' ? hexToRgb(col) : col;
      const i = (y * w + x) * 4;
      d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
    },
    rect(x, y, rw, rh, col) { for (let j = 0; j < rh; j++) for (let i = 0; i < rw; i++) api.px(x + i, y + j, col); },
    disc(cx, cy, r, col) {
      for (let y = Math.floor(cy - r); y <= cy + r; y++)
        for (let x = Math.floor(cx - r); x <= cx + r; x++)
          if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r + 0.3) api.px(x, y, col);
    },
    ellipse(cx, cy, rx, ry, col) {
      for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
        for (let x = Math.floor(cx - rx); x <= cx + rx; x++)
          if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.05) api.px(x, y, col);
    },
    tri(x0, y0, x1, y1, x2, y2, col) {
      const minx = Math.min(x0, x1, x2), maxx = Math.max(x0, x1, x2);
      const miny = Math.min(y0, y1, y2), maxy = Math.max(y0, y1, y2);
      const e = (ax, ay, bx, by, px, py) => (bx - ax) * (py - ay) - (by - ay) * (px - ax);
      for (let y = Math.floor(miny); y <= maxy; y++)
        for (let x = Math.floor(minx); x <= maxx; x++) {
          const a = e(x0, y0, x1, y1, x + 0.5, y + 0.5), b = e(x1, y1, x2, y2, x + 0.5, y + 0.5), cc = e(x2, y2, x0, y0, x + 0.5, y + 0.5);
          if ((a >= 0 && b >= 0 && cc >= 0) || (a <= 0 && b <= 0 && cc <= 0)) api.px(x, y, col);
        }
    },
    line(x0, y0, x1, y1, col) {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
      for (let i = 0; i <= n; i++) api.px(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), col);
    },
    rows(x, y, rows, pal) {
      rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (pal[row[i]]) api.px(x + i, y + j, pal[row[i]]); });
    },
    data: d,
    finish(outline = true) {
      if (outline) addOutline(d, w, h);
      ctx.putImageData(img, 0, 0);
      return c;
    },
  };
  return api;
}

function addOutline(d, w, h) {
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) solid[i] = d[i * 4 + 3] > 0 ? 1 : 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (solid[i]) continue;
      if ((x > 0 && solid[i - 1]) || (x < w - 1 && solid[i + 1]) || (y > 0 && solid[i - w]) || (y < h - 1 && solid[i + w])) {
        d[i * 4] = OUTLINE[0]; d[i * 4 + 1] = OUTLINE[1]; d[i * 4 + 2] = OUTLINE[2]; d[i * 4 + 3] = 255;
      }
    }
}

const lighten = (hex, f) => hexToRgb(hex).map((v) => clamp(Math.round(v * f + (f > 1 ? 18 : 0)), 0, 255));

/* ---------- voxel karts ---------- */

class Vox {
  constructor() { this.m = new Map(); }
  set(x, y, z, c) { this.m.set(`${x},${y},${z}`, { x, y, z, c }); }
  box(x0, x1, y0, y1, z0, z1, c) {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) this.set(x, y, z, c);
  }
  has(x, y, z) { return this.m.has(`${x},${y},${z}`); }
  get(x, y, z) { return this.m.get(`${x},${y},${z}`); }
}

function addWheel(v, xc, yc, r, side, wheel) {
  for (let y = -r; y <= r; y++)
    for (let z = -r; z <= r; z++) {
      if (y * y + z * z > r * r + 0.5) continue;
      for (let k = 0; k < 2; k++) {
        const x = xc + k * side;
        const hub = Math.abs(y) <= 0 && Math.abs(z) <= 0 && k === 1;
        v.set(x, yc + y, r + z, hub ? wheel.hub : wheel.color);
      }
    }
}

function addHead(v, ch, big = false) {
  const s = big ? 1 : 0;
  const z0 = 8;
  const skin = { blaze: '#ff7a1a', frost: '#bfefff', zippy: '#ffe23b', rocky: '#9a948c', marco: '#ffcf9e', dj: '#c68642', whiskers: '#ff9a3b', luna: '#6a4cc8',
    magma: '#ff4a1a', yeti: '#f0f6ff', mecha: '#8a8aa8', kraken: '#b04aff' }[ch] || '#ffcc99';
  // torso
  const shirt = { marco: '#ffffff', dj: '#222222', whiskers: '#c62828', luna: '#2a1d5c', rocky: '#7a746c' }[ch] || '#3355cc';
  v.box(-2, 2, -3, -1, 4, 7, shirt);
  // head cube
  const hx0 = -3 - s, hx1 = 3 + s, hy0 = -4 - s, hy1 = 1 + s, hz1 = z0 + 6 + s * 2;
  v.box(hx0, hx1, hy0, hy1, z0, hz1, skin);
  // face (front = max y)
  const fy = hy1;
  const eyeZ = z0 + 3 + s;
  v.set(-2, fy, eyeZ, '#ffffff'); v.set(-1, fy, eyeZ, '#111111');
  v.set(2, fy, eyeZ, '#ffffff'); v.set(1, fy, eyeZ, '#111111');
  const top = hz1 + 1;
  switch (ch) {
    case 'blaze':
      v.box(-2, 2, -3, 0, top, top, '#ffd23b');
      v.box(-1, 1, -2, -1, top + 1, top + 2, '#ff3b1a');
      v.set(0, -2, top + 3, '#ffd23b'); v.set(-2, -3, top + 1, '#ff3b1a'); v.set(2, 0, top + 1, '#ff3b1a');
      break;
    case 'frost':
      for (const [x, y, hgt] of [[-2, -3, 3], [0, -1, 4], [2, -3, 2], [-2, 0, 2], [2, 0, 3]])
        for (let z = 0; z < hgt; z++) v.set(x, y, top + z, z === hgt - 1 ? '#ffffff' : '#6fd0ff');
      break;
    case 'zippy':
      v.box(-3, 3, -4, 1, eyeZ, eyeZ, '#333333'); // goggle strap
      v.set(-2, fy, eyeZ, '#5ff0ff'); v.set(2, fy, eyeZ, '#5ff0ff');
      for (let z = 0; z < 3; z++) v.set(0, -1, top + z, '#333333');
      v.set(0, -1, top + 3, '#ff3b3b');
      break;
    case 'rocky':
      v.box(hx0, hx1, hy0, hy1, top, top, '#837d75');
      v.set(-3, -2, z0 + 2, '#6e6860'); v.set(3, -1, z0 + 4, '#6e6860'); v.set(0, -4, z0 + 3, '#6e6860');
      v.box(-3, 3, fy, fy, eyeZ + 1, eyeZ + 1, '#5e5850'); // brow
      break;
    case 'marco':
      v.box(-2, 2, -3, 0, top, top + 2, '#ffffff');
      v.box(-3, 3, -4, 1, top + 3, top + 4, '#ffffff');
      v.box(-2, 2, fy, fy, eyeZ - 2, eyeZ - 2, '#2a1a10'); // mustache
      break;
    case 'dj':
      v.box(hx0, hx1, hy0, hy1, top, top, '#ff4fb8');
      v.box(-4, -4, -2, 0, eyeZ - 1, eyeZ + 1, '#111111'); v.box(4, 4, -2, 0, eyeZ - 1, eyeZ + 1, '#111111');
      v.set(-4, -1, eyeZ, '#ff4fb8'); v.set(4, -1, eyeZ, '#ff4fb8');
      v.box(-4, 4, -1, -1, top + 1, top + 1, '#111111');
      break;
    case 'whiskers':
      v.box(-3, -2, -2, -1, top, top + 2, '#ff9a3b'); v.box(2, 3, -2, -1, top, top + 2, '#ff9a3b');
      v.box(-3, 3, -4, 1, top, top, '#111111');
      v.box(-2, 2, -3, 0, top + 1, top + 1, '#111111'); v.set(0, 1, top + 1, '#ffffff');
      v.set(-2, fy, eyeZ, '#111111'); v.set(-1, fy, eyeZ, '#111111'); // eyepatch
      v.set(-3, fy, eyeZ - 1, '#ffffff'); v.set(3, fy, eyeZ - 1, '#ffffff');
      break;
    case 'luna':
      v.box(hx0, hx1, fy, fy, eyeZ - 1, eyeZ + 1, '#5ff0ff'); // visor
      for (let z = 0; z < 3; z++) v.set(0, -2, top + z, '#d8d0ff');
      v.set(1, -2, top + 3, '#ffe95c'); v.set(0, -2, top + 3, '#ffe95c'); v.set(-1, -2, top + 2, '#ffe95c');
      break;
    case 'magma':
      v.box(hx0, hx1, hy0, hy1, top, top, '#ffd23b');
      for (let i = -4; i <= 4; i += 2) v.box(i, i, -2, -1, top + 1, top + 2, '#ffd23b');
      v.box(-4, 4, fy, fy, eyeZ - 2, eyeZ - 2, '#2a0a0a');
      break;
    case 'yeti':
      v.box(hx0 - 1, hx1 + 1, hy0, hy1, top, top + 1, '#ffffff');
      v.box(-4, -4, -2, -2, top + 2, top + 4, '#9fb4c8'); v.box(4, 4, -2, -2, top + 2, top + 4, '#9fb4c8');
      v.box(-2, 2, fy, fy, eyeZ - 2, eyeZ - 2, '#4a7ab8');
      break;
    case 'mecha':
      v.box(hx0, hx1, hy0, hy1, top, top, '#5a5a78');
      v.set(-2, fy, eyeZ, '#ff2fd6'); v.set(2, fy, eyeZ, '#ff2fd6');
      for (let z = 0; z < 4; z++) v.set(3, -3, top + z, '#5a5a78');
      v.set(3, -3, top + 4, '#ff2fd6');
      break;
    case 'kraken':
      v.box(-4, 4, -5, 2, top, top + 1, '#111111');
      v.box(-2, 2, -3, 0, top + 2, top + 3, '#111111'); v.set(0, 2, top + 1, '#ffd23b');
      for (const x of [-4, -2, 2, 4]) v.box(x, x, -6, -6, 3, 8, '#9a3ae0');
      break;
  }
}

export function buildKartModel(cfg) {
  const v = new Vox();
  const paint = cfg.paint || '#e8381c';
  const dark = '#2a2a33';
  const chassis = cfg.chassis || 'standard';
  const wheel = WHEELS.find((w) => w.id === cfg.wheels) || WHEELS[0];
  let half = 5, z0 = 2, z1 = 3, len = 8;
  if (chassis === 'heavy') { half = 6; z1 = 4; len = 9; }
  if (chassis === 'light') { half = 4; z1 = 2; len = 7; }
  if (chassis === 'hover') { z0 = 3; z1 = 4; }
  if (chassis === 'offroad') { z0 = 4; z1 = 5; }
  const wr = chassis === 'offroad' ? 4 : wheel.r;

  v.box(-half, half, -len, len - 1, z0, z1, paint);
  v.box(-half + 1, half - 1, len, len + 1, z0, z0, paint); // nose
  v.box(-half, half, len + 1, len + 1, z0 - 1, z0 - 1, dark); // bumper
  v.box(-3, 3, -len, -len + 2, z1 + 1, z1 + 2, '#888899'); // engine
  v.set(-2, -len - 1, z1, '#555566'); v.set(2, -len - 1, z1, '#555566'); // exhausts
  v.box(-1, 1, 3, 3, z1 + 2, z1 + 2, '#222222'); // steering wheel
  v.box(-3, 3, -5, -4, z1 + 1, z1 + 3, dark); // seat
  if (chassis === 'standard' || chassis === 'light') {
    v.box(-half - 1, half + 1, -len - 1, -len - 1, z1 + 3, z1 + 3, paint); // spoiler
    v.set(-3, -len - 1, z1 + 2, dark); v.set(3, -len - 1, z1 + 2, dark);
  }
  if (chassis === 'heavy' || chassis === 'offroad') {
    for (const x of [-half, half]) v.box(x, x, -5, -5, z1 + 1, z1 + 5, '#444455');
    v.box(-half, half, -5, -5, z1 + 6, z1 + 6, '#444455');
  }
  if (chassis === 'hover') {
    for (const [x, y] of [[-half, -len], [half, -len], [-half, len - 1], [half, len - 1]]) {
      v.box(x, x, y, y, 1, 2, '#5ff0ff');
    }
    v.box(-half - 1, -half - 1, -len, -len + 4, z0, z1 + 1, '#5ff0ff');
    v.box(half + 1, half + 1, -len, -len + 4, z0, z1 + 1, '#5ff0ff');
  } else {
    addWheel(v, -half - 1, len - 3, wr, -1, wheel);
    addWheel(v, half + 1, len - 3, wr, 1, wheel);
    addWheel(v, -half - 1, -len + 2, wr, -1, wheel);
    addWheel(v, half + 1, -len + 2, wr, 1, wheel);
  }
  // decals on the top surface
  const d = cfg.decal;
  for (let x = -half; x <= half; x++)
    for (let y = -len; y < len; y++) {
      if (!v.has(x, y, z1)) continue;
      let c = null;
      if (d === 'stripes' && (x === -1 || x === 1)) c = '#ffffff';
      if (d === 'checker' && ((x + y) & 1) && y > 0) c = '#111111';
      if (d === 'flames' && y > 0 && Math.abs(x) <= 3 - ((y * 3 + x * 5) % 3)) c = y > 4 ? '#ffd23b' : '#ff7a1a';
      if (d === 'stars' && ((x * 7 + y * 13) % 11 === 0)) c = '#ffe95c';
      if (c) v.set(x, y, z1, c);
    }
  if (cfg.character) addHead(v, cfg.character, !!cfg.big);
  return v;
}

export function renderVoxels(v, angle, size = KART_SPR, cx = KCX, cy = KCY) {
  const p = pixCtx(size, size);
  const cs = Math.cos(angle), sn = Math.sin(angle);
  const list = [];
  for (const vx of v.m.values()) {
    const X = vx.x * cs + vx.y * sn;
    const Y = -vx.x * sn + vx.y * cs;
    list.push({ vx, X, Y });
  }
  list.sort((a, b) => (b.Y - a.Y) || (a.vx.z - b.vx.z));
  for (const { vx, X, Y } of list) {
    const sx = Math.round(cx + X * 0.92);
    const sy = Math.round(cy - vx.z * 0.9 - Y * 0.42);
    const topOpen = !v.has(vx.x, vx.y, vx.z + 1);
    const base = hexToRgb(vx.c);
    const top = topOpen ? lighten(vx.c, 1.15) : base;
    const low = base.map((c) => Math.round(c * 0.82));
    p.px(sx, sy, top); p.px(sx + 1, sy, top);
    p.px(sx, sy + 1, low); p.px(sx + 1, sy + 1, base);
  }
  return p.finish(true);
}

export function buildKartSprites(cfg) {
  const model = buildKartModel(cfg);
  const frames = [];
  for (let i = 0; i < KART_FRAMES; i++) frames.push(renderVoxels(model, (i / KART_FRAMES) * Math.PI * 2));
  return { frames, anchorX: KCX, anchorY: KCY, size: KART_SPR };
}

/* ---------- 2D sprites ---------- */

function spr(c, worldH, ax = 0.5, ay = 1) { return { c, w: c.width, h: c.height, worldH, ax, ay }; }

function itemBoxFrames() {
  const out = [];
  for (let f = 0; f < 6; f++) {
    const p = pixCtx(16, 16);
    for (let y = 1; y < 15; y++)
      for (let x = 1; x < 15; x++) {
        const edge = x < 3 || y < 3 || x > 12 || y > 12;
        const col = edge ? RB[(Math.floor((x + y) / 3) + f) % RB.length] : [255, 255, 255].map((v, i) => [80, 160, 255][i] * 0.6 + 60);
        p.px(x, y, col);
      }
    p.rows(5, 4, ['.###.', '#...#', '...#.', '..#..', '.....', '..#..'], { '#': '#ffffff' });
    p.px(4, 4, '#ffffff'); p.px(11, 11, '#ffffff');
    out.push(spr(p.finish(), 11));
  }
  return out;
}

function coinFrames(big = false) {
  const out = [];
  const widths = big ? [6, 4, 1, 4] : [4, 3, 1, 3];
  const R = big ? 7 : 5;
  for (const rw of widths) {
    const s = R * 2 + 2;
    const p = pixCtx(s, s);
    p.ellipse(s / 2 - 0.5, s / 2 - 0.5, Math.max(rw, 0.6), R, big ? '#ffd23b' : '#ffcc22');
    if (rw > 2) p.ellipse(s / 2 - 0.5, s / 2 - 0.5, rw - 2, R - 2, big ? '#fff3a0' : '#ffe680');
    if (rw > 1) p.rect(Math.round(s / 2 - 1), 3, 1, s - 6, '#c98a00');
    if (big) p.px(s / 2 - 1, s / 2 - 1, '#ffffff');
    out.push(spr(p.finish(), big ? 9 : 6));
  }
  return out;
}

function starCoin() {
  const p = pixCtx(20, 20);
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 4 : 9;
    pts.push([10 + Math.cos(a) * r, 10 + Math.sin(a) * r]);
  }
  for (let i = 0; i < 10; i++) p.tri(10, 10, pts[i][0], pts[i][1], pts[(i + 1) % 10][0], pts[(i + 1) % 10][1], '#ffe95c');
  p.disc(10, 10, 3, '#fff8c8');
  p.px(8, 9, '#222'); p.px(12, 9, '#222');
  return spr(p.finish(), 12);
}

function tree(col = '#2f9e44', trunk = '#7a4a22', h = 28) {
  const p = pixCtx(20, h);
  p.rect(8, h - 9, 4, 9, trunk);
  p.disc(10, h - 16, 8, col);
  p.disc(7, h - 19, 4, lighten(col, 1.25));
  p.disc(13, h - 13, 4, lighten(col, 0.8));
  return spr(p.finish(), 28);
}

function pine(snow = true) {
  const p = pixCtx(18, 30);
  p.rect(7, 24, 4, 6, '#6a4022');
  for (let i = 0; i < 3; i++) {
    const y = 4 + i * 7;
    p.tri(9, y - 4, 1 + i, y + 8, 17 - i, y + 8, '#1f6e4a');
    if (snow) p.tri(9, y - 4, 5 + i, y + 2, 13 - i, y + 2, '#f4fbff');
  }
  return spr(p.finish(), 30);
}

function palm() {
  const p = pixCtx(26, 34);
  for (let y = 10; y < 34; y++) p.rect(12 + Math.round(Math.sin(y / 6) * 2), y, 3, 1, y % 4 ? '#9a6a3a' : '#7a4a22');
  const leaf = (dx, dy) => { for (let i = 0; i < 11; i++) p.rect(13 + Math.round(dx * i), 9 + Math.round(dy * i + i * i * 0.06), 2, 2, i % 3 ? '#35b04a' : '#2a8f3c'); };
  leaf(1, -0.4); leaf(-1, -0.4); leaf(0.9, 0.3); leaf(-0.9, 0.3); leaf(0.2, -0.8);
  p.disc(12, 11, 2, '#7a4a22'); p.disc(15, 11, 2, '#7a4a22');
  return spr(p.finish(), 34);
}

function simple(kind) {
  switch (kind) {
    case 'bush': { const p = pixCtx(18, 12); p.disc(5, 7, 5, '#3aa63a'); p.disc(12, 7, 5, '#2f9e44'); p.disc(9, 5, 5, '#4cc44c'); p.px(6, 4, '#ff6b9a'); p.px(12, 6, '#ffe95c'); return spr(p.finish(), 10); }
    case 'flower': { const p = pixCtx(9, 12); p.rect(4, 5, 1, 7, '#2f9e44'); p.px(5, 8, '#4cc44c'); p.disc(4, 3, 2.5, ['#ff6b9a', '#ffe95c', '#ffffff', '#b18cff'][Math.floor(Math.random() * 4)]); p.px(4, 3, '#ff9a2e'); return spr(p.finish(), 7); }
    case 'mushroom': { const p = pixCtx(14, 14); p.rect(5, 7, 4, 7, '#fff2d8'); p.ellipse(6.5, 6, 6.5, 5, '#e8381c'); p.disc(4, 4, 1, '#ffffff'); p.disc(9, 5, 1.2, '#ffffff'); p.px(6, 2, '#ffffff'); return spr(p.finish(), 12); }
    case 'lavarock': { const p = pixCtx(18, 14); p.ellipse(9, 8, 8, 6, '#3b2b28'); p.ellipse(7, 6, 4, 3, '#55403b'); p.line(4, 10, 9, 8, '#ff7a1a'); p.line(9, 8, 13, 11, '#ffb000'); return spr(p.finish(), 12); }
    case 'vent': { const p = pixCtx(16, 20); p.tri(8, 6, 0, 20, 16, 20, '#3b2b28'); p.rect(5, 6, 6, 2, '#ff5a00'); p.rect(6, 3, 4, 3, '#ffb000'); p.px(7, 1, '#ffd23b'); return spr(p.finish(), 18); }
    case 'crystal': { const p = pixCtx(14, 22); p.tri(7, 0, 2, 16, 12, 16, '#8fe3ff'); p.tri(7, 0, 7, 16, 12, 16, '#5fc0f0'); p.tri(3, 8, 0, 20, 6, 20, '#bfefff'); p.tri(11, 10, 9, 21, 14, 21, '#5fc0f0'); p.line(6, 3, 4, 12, '#ffffff'); return spr(p.finish(), 18); }
    case 'snowman': { const p = pixCtx(14, 22); p.disc(7, 16, 5, '#ffffff'); p.disc(7, 8, 4, '#ffffff'); p.rect(4, 1, 6, 3, '#222233'); p.rect(3, 4, 8, 1, '#222233'); p.px(5, 7, '#111'); p.px(8, 7, '#111'); p.rect(7, 9, 3, 1, '#ff8a1e'); p.rect(3, 12, 8, 1, '#e8381c'); return spr(p.finish(), 16); }
    case 'sign': {
      const cols = ['#ff2fd6', '#00f0ff', '#ffe95c', '#5cff8a'];
      const col = cols[Math.floor(Math.random() * cols.length)];
      const p = pixCtx(26, 30); p.rect(12, 14, 2, 16, '#333344'); p.rect(1, 1, 24, 14, '#14142a');
      p.rect(1, 1, 24, 1, col); p.rect(1, 14, 24, 1, col); p.rect(1, 1, 1, 14, col); p.rect(24, 1, 1, 14, col);
      for (let i = 0; i < 4; i++) p.rect(4 + i * 5, 5 + (i % 2) * 2, 3, 5, col);
      return spr(p.finish(), 30);
    }
    case 'lamp': { const p = pixCtx(10, 30); p.rect(4, 4, 2, 26, '#555566'); p.rect(1, 2, 8, 3, '#333344'); p.rect(2, 5, 6, 1, '#fff3a0'); return spr(p.finish(), 30); }
    case 'tower': { const p = pixCtx(18, 40); p.rect(2, 4, 14, 36, '#1d1d36'); for (let y = 7; y < 38; y += 4) for (let x = 4; x < 15; x += 3) if (Math.random() < 0.6) p.rect(x, y, 2, 2, Math.random() < 0.5 ? '#ffe95c' : '#00f0ff'); p.rect(8, 0, 2, 4, '#ff2fd6'); return spr(p.finish(), 44); }
    case 'fern': { const p = pixCtx(18, 12); for (let i = 0; i < 5; i++) p.line(9, 12, 1 + i * 4, 1 + Math.abs(2 - i) * 2, i % 2 ? '#3aa63a' : '#2a8f3c'); return spr(p.finish(), 9); }
    case 'totem': { const p = pixCtx(12, 30); const c = ['#c0392b', '#e8a23b', '#2e86c1']; for (let i = 0; i < 3; i++) { p.rect(1, 2 + i * 9, 10, 9, c[i]); p.rect(3, 4 + i * 9, 2, 2, '#ffffff'); p.rect(7, 4 + i * 9, 2, 2, '#ffffff'); p.rect(4, 8 + i * 9, 4, 1, '#111'); } return spr(p.finish(), 26); }
    case 'windmill': { const p = pixCtx(26, 34); p.tri(13, 8, 7, 34, 19, 34, '#f4f4f4'); p.rect(11, 26, 4, 8, '#8a5a2e'); p.line(13, 9, 2, 0, '#c0392b'); p.line(13, 9, 24, 0, '#c0392b'); p.line(13, 9, 2, 18, '#c0392b'); p.line(13, 9, 24, 18, '#c0392b'); return spr(p.finish(), 30); }
    case 'balloon': { const p = pixCtx(16, 26); p.ellipse(8, 7, 7, 7, '#ff6b9a'); p.rect(4, 3, 2, 8, '#ffe95c'); p.rect(10, 3, 2, 8, '#ffe95c'); p.line(3, 12, 6, 20, '#5a3a1a'); p.line(13, 12, 10, 20, '#5a3a1a'); p.rect(5, 20, 6, 5, '#8a5a2e'); return spr(p.finish(), 30); }
    case 'barrel': { const p = pixCtx(12, 14); p.ellipse(6, 7, 5.5, 6.5, '#8a5a2e'); p.rect(1, 3, 11, 1, '#444'); p.rect(1, 10, 11, 1, '#444'); p.rect(4, 1, 1, 12, '#a87040'); return spr(p.finish(), 10); }
    case 'crate': { const p = pixCtx(14, 14); p.rect(1, 1, 12, 12, '#b07a45'); p.line(1, 1, 12, 12, '#7a4a22'); p.line(12, 1, 1, 12, '#7a4a22'); p.rect(1, 1, 12, 1, '#7a4a22'); p.rect(1, 12, 12, 1, '#7a4a22'); return spr(p.finish(), 11); }
    case 'anchor': { const p = pixCtx(16, 18); p.rect(7, 2, 2, 14, '#55606e'); p.disc(8, 2, 2, '#55606e'); p.rect(4, 5, 8, 2, '#55606e'); p.line(2, 11, 7, 16, '#55606e'); p.line(14, 11, 9, 16, '#55606e'); p.rect(1, 10, 2, 2, '#55606e'); p.rect(13, 10, 2, 2, '#55606e'); return spr(p.finish(), 14); }
  }
  return null;
}

function decorSet(kind) {
  if (kind === 'tree') return [tree(), tree('#3aa63a'), tree('#58c24a')];
  if (kind === 'pine') return [pine(true), pine(false)];
  if (kind === 'palm') return [palm()];
  if (kind === 'sign' || kind === 'flower' || kind === 'tower') return [0, 1, 2, 3].map(() => simple(kind));
  return [simple(kind)];
}

function hazardSprites() {
  const H = {};
  // cow (meadow, 2 frames)
  H.cow = [0, 1].map((f) => { const p = pixCtx(22, 16); p.rect(2, 4, 16, 8, '#ffffff'); p.rect(5, 5, 4, 3, '#222'); p.rect(12, 7, 3, 3, '#222'); p.rect(16, 2, 6, 6, '#ffffff'); p.rect(20, 5, 2, 2, '#ffb3c1'); p.px(18, 3, '#111'); p.rect(3 + f, 12, 2, 4, '#ffffff'); p.rect(14 - f, 12, 2, 4, '#ffffff'); return spr(p.finish(), 12); });
  H.rock = [(() => { const p = pixCtx(18, 16); p.ellipse(9, 8, 8, 7, '#6e5a52'); p.ellipse(7, 6, 4, 3, '#8a766c'); p.px(12, 10, '#4a3a34'); p.px(5, 11, '#ff7a1a'); return spr(p.finish(), 14); })()];
  H.penguin = [0, 1].map((f) => { const p = pixCtx(12, 16); p.ellipse(6, 9, 5, 6, '#222233'); p.ellipse(6, 10, 3, 4, '#ffffff'); p.px(4, 5, '#111'); p.px(7, 5, '#111'); p.px(4, 4, '#fff'); p.rect(5, 6, 2, 1, '#ff9a2e'); p.rect(3 + f, 15, 2, 1, '#ff9a2e'); p.rect(7 - f, 15, 2, 1, '#ff9a2e'); return spr(p.finish(), 11); });
  H.car = [0, 1].map((f) => { const p = pixCtx(26, 14); p.rect(2, 5, 22, 6, '#2c2c50'); p.rect(6, 1, 14, 5, '#3a3a6a'); p.rect(8, 2, 10, 3, '#5ff0ff'); p.rect(2, 11, 22, 1, f ? '#ff2fd6' : '#00f0ff'); p.rect(2, 7, 3, 2, '#ffe95c'); p.rect(21, 7, 3, 2, '#ff3b3b'); return spr(p.finish(), 12); });
  H.animal = [0, 1].map((f) => { const p = pixCtx(20, 14); p.ellipse(9, 7, 8, 5, '#7a4a22'); p.rect(14, 4, 6, 6, '#7a4a22'); p.rect(18, 8, 2, 2, '#ffb3c1'); p.px(16, 5, '#111'); p.rect(17, 9, 1, 2, '#ffffff'); p.rect(3 + f, 11, 2, 3, '#5a3a1a'); p.rect(13 - f, 11, 2, 3, '#5a3a1a'); p.rect(2, 3, 12, 1, '#5a3a1a'); return spr(p.finish(), 11); });
  H.cannon = [(() => { const p = pixCtx(12, 12); p.disc(6, 6, 5, '#222233'); p.disc(4, 4, 1.5, '#55556a'); return spr(p.finish(), 8); })()];
  H.meteor = [(() => { const p = pixCtx(16, 16); p.disc(8, 8, 6, '#ff6b1a'); p.disc(8, 8, 4, '#ffd23b'); p.disc(7, 7, 2, '#ffffff'); return spr(p.finish(), 12); })()];
  H.wind = [(() => { const p = pixCtx(20, 12); for (let i = 0; i < 3; i++) p.line(2, 3 + i * 3, 17, 2 + i * 3, '#ffffff'); return spr(p.finish(false), 8); })()];
  H.butterfly = [0, 1].map((f) => { const p = pixCtx(9, 7); const c = '#ff9ad5'; if (f) { p.rect(1, 1, 3, 3, c); p.rect(5, 1, 3, 3, c); } else { p.rect(2, 1, 2, 4, c); p.rect(5, 1, 2, 4, c); } p.rect(4, 1, 1, 5, '#222'); return spr(p.finish(false), 4); });
  H.gull = [0, 1].map((f) => { const p = pixCtx(12, 6); if (f) { p.line(0, 1, 5, 4, '#ffffff'); p.line(11, 1, 6, 4, '#ffffff'); } else { p.line(0, 4, 5, 3, '#ffffff'); p.line(11, 4, 6, 3, '#ffffff'); } return spr(p.finish(false), 4); });
  return H;
}

function projectileSprites() {
  const P = {};
  P.missile = (() => { const p = pixCtx(10, 16); p.rect(3, 3, 4, 10, '#e8381c'); p.tri(5, 0, 3, 3, 7, 3, '#ffffff'); p.rect(1, 11, 2, 3, '#aaaaaa'); p.rect(7, 11, 2, 3, '#aaaaaa'); p.rect(4, 14, 2, 2, '#ffd23b'); return spr(p.finish(), 10); })();
  P.bomb = [0, 1].map((f) => { const p = pixCtx(14, 16); p.disc(7, 9, 6, f ? '#3a1a1a' : '#222233'); p.disc(5, 7, 1.5, '#66667a'); p.rect(6, 1, 2, 3, '#8a6a3a'); p.px(7, 0, f ? '#ffd23b' : '#ff3b1a'); return spr(p.finish(), 10); });
  P.pasta = (() => { const p = pixCtx(12, 12); p.disc(6, 6, 5, '#7a3a1a'); p.disc(5, 5, 2, '#a85a2a'); p.line(1, 9, 11, 3, '#ffe08a'); p.line(1, 3, 10, 10, '#ffe08a'); p.px(8, 4, '#e8381c'); return spr(p.finish(), 8); })();
  return P;
}

/* ---------- HUD item icons (18x18) ---------- */

export function buildItemIcons() {
  const I = {};
  const mk = (fn) => { const p = pixCtx(18, 18); fn(p); return p.finish(); };
  I.boost = mk((p) => { p.rect(7, 3, 4, 9, '#e8381c'); p.tri(9, 0, 6, 4, 12, 4, '#ffffff'); p.tri(6, 9, 3, 13, 7, 12, '#3a8fe0'); p.tri(12, 9, 15, 13, 11, 12, '#3a8fe0'); p.rect(8, 13, 2, 2, '#ffd23b'); p.rect(7, 15, 4, 2, '#ff7a1a'); });
  I.coins = mk((p) => { for (const [x, y] of [[4, 11], [13, 11], [9, 5]]) { p.ellipse(x, y, 3.5, 4.5, '#ffcc22'); p.rect(x, y - 2, 1, 5, '#c98a00'); } });
  I.shield = mk((p) => { p.disc(9, 9, 7.5, '#3bb6ff'); p.disc(9, 9, 5.5, '#9fe4ff'); p.disc(6, 6, 1.5, '#ffffff'); });
  I.missile = mk((p) => { p.rect(6, 4, 6, 10, '#e8381c'); p.tri(9, 0, 6, 4, 12, 4, '#ffffff'); p.rect(3, 11, 3, 4, '#aaaaaa'); p.rect(12, 11, 3, 4, '#aaaaaa'); p.rect(7, 7, 4, 2, '#ffffff'); });
  I.bomb = mk((p) => { p.disc(9, 11, 6.5, '#222233'); p.disc(7, 9, 1.5, '#66667a'); p.rect(8, 2, 2, 3, '#8a6a3a'); p.px(10, 1, '#ffd23b'); p.px(11, 0, '#ff3b1a'); });
  I.freeze = mk((p) => { const c = '#5ff0ff'; p.line(9, 1, 9, 17, c); p.line(2, 5, 16, 13, c); p.line(2, 13, 16, 5, c); p.disc(9, 9, 2, '#ffffff'); for (const [x, y] of [[9, 3], [9, 15], [4, 6], [14, 12], [4, 12], [14, 6]]) p.px(x, y, '#ffffff'); });
  I.giant = mk((p) => { p.ellipse(9, 7, 8, 6, '#ff7a1a'); p.disc(5, 5, 1.6, '#ffffff'); p.disc(12, 6, 2, '#ffffff'); p.rect(6, 11, 6, 6, '#fff2d8'); p.px(7, 13, '#111'); p.px(10, 13, '#111'); });
  I.mini = mk((p) => { p.ellipse(9, 10, 5, 4, '#3a8fe0'); p.disc(7, 9, 1, '#ffffff'); p.rect(7, 13, 4, 4, '#fff2d8'); });
  I.lightning = mk((p) => { const c = '#ffe95c'; p.tri(11, 0, 4, 10, 9, 10, c); p.tri(9, 8, 14, 8, 6, 18, c); p.line(10, 2, 6, 9, '#ffffff'); });
  I.magnet = mk((p) => { const c = '#e8381c'; p.rect(3, 4, 4, 8, c); p.rect(11, 4, 4, 8, c); for (let y = 10; y < 17; y++) for (let x = 3; x < 15; x++) { const dx = x - 8.5, dy = y - 10; const r = Math.sqrt(dx * dx + dy * dy); if (r <= 6 && r >= 2.2) p.px(x, y, c); } p.rect(3, 1, 4, 3, '#dddddd'); p.rect(11, 1, 4, 3, '#dddddd'); });
  I.pasta = mk((p) => { p.disc(9, 9, 6, '#7a3a1a'); p.disc(7, 7, 2, '#a85a2a'); p.line(2, 13, 16, 5, '#ffe08a'); p.line(2, 5, 15, 14, '#ffe08a'); p.px(11, 7, '#e8381c'); });
  return I;
}

/* ---------- asset bundle ---------- */

let ASSETS = null;
export function getAssets() {
  if (ASSETS) return ASSETS;
  const decor = {};
  for (const k of ['tree', 'bush', 'flower', 'mushroom', 'lavarock', 'vent', 'pine', 'crystal', 'snowman', 'sign', 'lamp', 'tower', 'palm', 'fern', 'totem', 'windmill', 'balloon', 'barrel', 'crate', 'anchor'])
    decor[k] = decorSet(k);
  ASSETS = {
    itemBox: itemBoxFrames(),
    coin: coinFrames(false),
    starCoin: starCoin(),
    decor,
    hazard: hazardSprites(),
    proj: projectileSprites(),
    icons: buildItemIcons(),
  };
  return ASSETS;
}

// A large preview canvas of a kart for menus.
export function kartPreview(cfg, angle, scale = 4) {
  const c = renderVoxels(buildKartModel(cfg), angle);
  const out = makeCanvas(c.width * scale, c.height * scale);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(c, 0, 0, out.width, out.height);
  return out;
}

export function gliderSprite(color) {
  const p = pixCtx(30, 12);
  p.tri(15, 2, 0, 9, 15, 7, color);
  p.tri(15, 2, 30, 9, 15, 7, color);
  p.rect(14, 2, 2, 9, '#444455');
  p.line(3, 8, 13, 4, '#ffffff');
  return { c: p.finish(), worldH: 10 };
}
