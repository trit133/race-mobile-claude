// Procedural track builder. Produces a 1024x1024 terrain map (type + color +
// nearest-centerline index) that the Mode-7 renderer samples directly.
import { mulberry32, hashStr, hash2, hexTo32, shade32, mix32, rgb, TAU, clamp, angDiff } from './util.js';
import { WORLDS, RAINBOW, trackInfo } from './data.js';

export const MAP = 1024;
export const T = { OFF: 0, ROAD: 1, CURB: 2, BOOST: 3, ICE: 4, MUD: 5, FALL: 6, RAMP: 7, SHOULDER: 8 };
const SPACING = 4;

const KIND_PARAMS = [
  { n: 8, var: 0.2, width: 98, hz: 0.5, boosts: 2 },
  { n: 11, var: 0.32, width: 86, hz: 1, boosts: 3 },
  { n: 14, var: 0.42, width: 76, hz: 1.5, boosts: 4 },
  { n: 12, var: 0.36, width: 88, hz: 1, boosts: 3 },
];

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function splineLoop(ctrl, per = 24) {
  const out = [];
  const n = ctrl.length;
  for (let i = 0; i < n; i++) {
    const a = ctrl[(i - 1 + n) % n], b = ctrl[i], c = ctrl[(i + 1) % n], d = ctrl[(i + 2) % n];
    for (let k = 0; k < per; k++) {
      const t = k / per;
      out.push({ x: catmull(a.x, b.x, c.x, d.x, t), y: catmull(a.y, b.y, c.y, d.y, t) });
    }
  }
  return out;
}

function resample(poly, step) {
  const out = [];
  const n = poly.length;
  let carry = 0;
  out.push({ x: poly[0].x, y: poly[0].y });
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    let d = step - carry;
    while (d <= len) {
      const t = d / len;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      d += step;
    }
    carry = len - (d - step);
  }
  // drop a tail point that crowds the first
  const last = out[out.length - 1];
  if (Math.hypot(last.x - out[0].x, last.y - out[0].y) < step * 0.5) out.pop();
  return out;
}

function makeCenterline(rng, p, world) {
  // Radius = 1 + a few low-frequency harmonics -> kidneys, triangles, clovers.
  const R = 360;
  const n = 30;
  const amps = [0, 0, (0.35 + rng() * 0.65) * p.var, rng() * p.var * 0.8, rng() * p.var * 0.55];
  const phs = amps.map(() => rng() * TAU);
  const asp = (rng() - 0.5) * 0.35;
  const square = world.id === 'neon';
  if (square) {
    // city blocks: square corners with notched-in sides
    amps[2] = (0.3 + rng() * 0.7) * p.var * 0.6; amps[3] = rng() * p.var * 0.5; amps[4] = (0.45 + rng() * 0.4) * p.var;
    phs[4] = -Math.PI / 2;
  }
  const rot = square ? Math.floor(rng() * 4) * (Math.PI / 2) : rng() * TAU;
  const ctrl = [];
  for (let i = 0; i < n; i++) {
    const th = (i / n) * TAU;
    let m = 1;
    for (let f = 2; f <= 4; f++) m += amps[f] * Math.sin(f * th + phs[f]);
    let cx = Math.cos(th), cy = Math.sin(th);
    if (square) { const e = 2 / 4.5; cx = Math.sign(cx) * Math.abs(cx) ** e; cy = Math.sign(cy) * Math.abs(cy) ** e; } // city blocks
    const x = cx * R * m * (1 + asp), y = cy * R * m * (1 - asp);
    ctrl.push({ x: x * Math.cos(rot) - y * Math.sin(rot), y: x * Math.sin(rot) + y * Math.cos(rot) });
  }
  const ctrl2 = ctrl;
  let pts = resample(splineLoop(ctrl2, 12), SPACING);
  // fit to map
  let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
  for (const q of pts) { minx = Math.min(minx, q.x); maxx = Math.max(maxx, q.x); miny = Math.min(miny, q.y); maxy = Math.max(maxy, q.y); }
  const margin = 150;
  const s = Math.min((MAP - margin * 2) / (maxx - minx), (MAP - margin * 2) / (maxy - miny), 1.15);
  const ox = MAP / 2 - ((minx + maxx) / 2) * s, oy = MAP / 2 - ((miny + maxy) / 2) * s;
  pts = pts.map((q) => ({ x: q.x * s + ox, y: q.y * s + oy }));
  return resample(pts, SPACING);
}

function tooClose(pts, width) {
  const n = pts.length;
  const skip = Math.ceil((width * 2.2) / SPACING);
  const lim2 = (width * 1.35) ** 2;
  for (let i = 0; i < n; i += 2)
    for (let j = i + skip; j < n; j += 2) {
      if (n - (j - i) < skip) continue;
      const dx = pts[i].x - pts[j].x, dy = pts[i].y - pts[j].y;
      if (dx * dx + dy * dy < lim2) return true;
    }
  return false;
}

// Max curvature (1/radius) along the loop, measured over 16-unit windows.
function maxCurv(pts) {
  const n = pts.length;
  let m = 0;
  for (let i = 0; i < n; i++) {
    const k = Math.abs(angDiff(angAt(pts, i, 2), angAt(pts, (i + 4) % n, 2))) / (SPACING * 4);
    if (k > m) m = k;
  }
  return m;
}

function curvatureAt(pts, i, w = 10) {
  const n = pts.length;
  let total = 0;
  for (let k = -w; k < w; k++) total += Math.abs(angAt(pts, (i + k + n) % n, 1) - angAt(pts, (i + k + 1 + n) % n, 1)) % Math.PI;
  return total;
}

function angAt(pts, i, k = 2) {
  const n = pts.length;
  const a = pts[(i - k + n) % n], b = pts[(i + k) % n];
  return Math.atan2(b.y - a.y, b.x - a.x);
}

function tile(fn, size = 64) {
  const t = new Uint32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) t[y * size + x] = fn(x, y);
  return t;
}

export function buildTrack(worldIdx, kind, overrides = {}) {
  const world = WORLDS[worldIdx];
  const info = trackInfo(worldIdx, kind);
  const p = { ...KIND_PARAMS[kind] };
  if (world.id === 'rainbow') p.width *= 0.84;
  if (world.id === 'neon') p.width *= 0.92;
  const seedBase = hashStr(info.id);
  const T0 = performance.now();

  let pts = null, attempt = 0;
  for (; attempt < 60; attempt++) {
    const rng = mulberry32(seedBase + attempt * 7919);
    const cand = makeCenterline(rng, p, world);
    const minR = kind === 0 ? 72 : 58;
    if ((!tooClose(cand, p.width) && maxCurv(cand) < 1 / minR) || attempt === 59) { pts = cand; break; }
    if (attempt > 25) p.var *= 0.94;
  }
  const rng = mulberry32(seedBase ^ 0xabcdef);

  // Start on the straightest stretch.
  let best = 0, bestC = 1e9;
  for (let i = 0; i < pts.length; i += 3) { const c = curvatureAt(pts, i); if (c < bestC) { bestC = c; best = i; } }
  pts = pts.slice(best).concat(pts.slice(0, best));
  const N = pts.length;
  for (let i = 0; i < N; i++) pts[i].a = angAt(pts, i);
  // curvature per point (1/radius), smoothed, used by the AI to pick corner speeds
  const kraw = pts.map((q, i) => Math.abs(angDiff(q.a, pts[(i + 2) % N].a)) / (SPACING * 2));
  for (let i = 0; i < N; i++) {
    let m = 0;
    for (let j = -2; j <= 2; j++) m = Math.max(m, kraw[(i + j + N) % N]);
    pts[i].k = m;
  }

  const halfW = p.width / 2;
  const shoulderW = { lava: 26, sky: 18, pirate: 40 }[world.id] ?? 16;
  const curbW = world.curb ? 5 : 0;
  const reach = halfW + curbW + shoulderW;

  // Feature ranges along the track (index ranges).
  const feats = [];
  const freeRange = (len, lo = 0.12, hi = 0.92) => {
    for (let tries = 0; tries < 40; tries++) {
      const s = Math.floor(N * (lo + rng() * (hi - lo)));
      const e = s + len;
      if (feats.every((f) => e + 8 < f.s || s > f.e + 8)) return [s, e];
    }
    return null;
  };
  const addFeat = (type, len, extra = {}) => { const r = freeRange(len); if (r) feats.push({ type, s: r[0], e: r[1], ...extra }); };

  for (let i = 0; i < p.boosts + (world.id === 'rainbow' ? 4 : 0); i++) addFeat('boost', 5, { lat: (rng() - 0.5) * halfW * 1.0 });
  if (world.id === 'frozen') for (let i = 0; i < 2 + kind; i++) addFeat('ice', 22 + Math.floor(rng() * 20));
  if (world.id === 'jungle') for (let i = 0; i < 1 + kind; i++) {
    const r = freeRange(26);
    if (r) { feats.push({ type: 'ramp', s: r[0], e: r[0] + 3, vine: true }); feats.push({ type: 'mud', s: r[0] + 6, e: r[1], side: rng() < 0.5 ? -1 : 1 }); }
  }
  if (world.id === 'sky' || (world.id === 'rainbow' && kind >= 1)) for (let i = 0; i < (kind === 0 ? 1 : 2); i++) {
    const r = freeRange(17, 0.15, 0.85);
    if (r) { feats.push({ type: 'ramp', s: r[0], e: r[0] + 3 }); feats.push({ type: 'gap', s: r[0] + 5, e: r[1] }); }
  }
  if (world.id === 'lava') for (let i = 0; i < 1 + (kind > 0 ? 1 : 0); i++) addFeat('bridge', 30);
  if (world.id === 'pirate') for (let i = 0; i < 2; i++) addFeat('deck', 40);
  const featTab = new Array(N).fill(null);
  for (const f of feats) for (let i = f.s; i <= f.e; i++) featTab[i % N] = f;
  const featAt = (idx) => featTab[((idx % N) + N) % N];

  const T1 = performance.now();
  // Distance field.
  const size = MAP * MAP;
  const sd = new Float32Array(size).fill(1e9);
  const idxBuf = new Uint16Array(size).fill(65535);
  const alongBuf = new Float32Array(size);
  const best2 = new Float32Array(size).fill(1e18);
  for (let i = 0; i < N; i++) {
    const a = pts[i], b = pts[(i + 1) % N];
    const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - reach - 2)), x1 = Math.min(MAP - 1, Math.ceil(Math.max(a.x, b.x) + reach + 2));
    const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - reach - 2)), y1 = Math.min(MAP - 1, Math.ceil(Math.max(a.y, b.y) + reach + 2));
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5 - a.x, py = y + 0.5 - a.y;
        let t = (px * dx + py * dy) / L2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - dx * t, ey = py - dy * t;
        const d2 = ex * ex + ey * ey;
        const k = y * MAP + x;
        if (d2 < best2[k]) {
          best2[k] = d2;
          const d = Math.sqrt(d2);
          sd[k] = (dx * ey - dy * ex) >= 0 ? d : -d;
          idxBuf[k] = i;
          alongBuf[k] = i + t;
        }
      }
  }

  const T2 = performance.now();
  // Paint.
  const type = new Uint8Array(size);
  const color = new Uint32Array(size);
  const cmemo = new Map();
  const C = (h) => { let v = cmemo.get(h); if (v === undefined) cmemo.set(h, (v = hexTo32(h))); return v; };
  const road = C(world.road), road2 = C(world.road2), line = C(world.line);
  const off = C(world.off), off2 = C(world.off2);
  const curbA = world.curb ? C(world.curb[0]) : 0, curbB = world.curb ? C(world.curb[1]) : 0;
  const shoulder = world.shoulder ? C(world.shoulder) : 0;
  const rainbow = RAINBOW.map(C);
  const boostA = C('#ffb000'), boostB = C('#ff5a00');
  const ice = world.ice ? C(world.ice) : 0, mud = world.mud ? C(world.mud) : 0;
  const plankA = C(world.id === 'lava' ? world.bridge : '#b07a45'), plankB = C(world.id === 'lava' ? '#6a4220' : '#8f5f33');
  const fallWorld = !!world.fall;

  // Repeating ground tile: used for far-off ground in the map and outside it.
  const offTile = world.id === 'neon'
    ? tile((x, y) => (x < 6 || y < 6 ? C('#26263c') : hash2(x >> 3, y >> 3, 1) < 0.15 ? C(['#ff2fd6', '#00f0ff', '#ffe95c'][((x >> 3) ^ (y >> 3)) % 3]) : off))
    : tile((x, y) => (hash2(x >> 2, y >> 2, 9) < 0.04 ? shade32(off, 1.18) : hash2(x >> 1, y >> 1, 3) < 0.5 ? off : off2));

  for (let y = 0; y < MAP; y++)
    for (let x = 0; x < MAP; x++) {
      const k = y * MAP + x;
      const idx = idxBuf[k];
      if (idx === 65535) { // fast path: nowhere near the track
        type[k] = fallWorld ? T.FALL : T.OFF;
        color[k] = fallWorld ? 0 : offTile[((y & 63) << 6) | (x & 63)];
        continue;
      }
      const s = sd[k], d = Math.abs(s);
      const along = alongBuf[k];
      const n2 = hash2(x >> 1, y >> 1, 3);
      const f = idx !== 65535 ? featAt(idx) : null;
      let ty, col;
      if (d <= halfW) {
        ty = T.ROAD;
        col = n2 < 0.5 ? road : road2;
        if (world.id === 'rainbow') {
          col = rainbow[Math.floor((s + halfW) / (p.width / rainbow.length)) % rainbow.length];
          if ((Math.floor(along / 3) & 1) === 0) col = shade32(col, 1.12);
        } else if (world.id === 'pirate' || (f && f.type === 'bridge') || (f && f.type === 'deck')) {
          const fr = along - Math.floor(along);
          col = fr < 0.2 ? shade32(plankB, 0.7) : (Math.floor(along) & 1 ? plankA : plankB);
          if (f && f.type === 'deck') col = shade32(col, 0.85);
          if ((x + y * 3) % 23 === 0) col = shade32(col, 0.6);
        } else if (world.id === 'neon') {
          if ((x & 15) === 0 || (y & 15) === 0) col = shade32(col, 1.15);
        } else if (world.id === 'jungle' || world.id === 'sky') {
          if (n2 < 0.12) col = shade32(col, 0.85);
        }
        if (world.id !== 'pirate' && world.id !== 'jungle' && world.id !== 'frozen' && world.id !== 'rainbow' && Math.abs(s) < 1.4 && (Math.floor(along) % 6) < 3) col = line;
        // start line checker
        if (along < 2.5 || along > N - 0.5) col = ((Math.floor(s / 4) + Math.floor(along * 1.6)) & 1) ? C('#ffffff') : C('#111111');
        if (f) {
          if (f.type === 'boost' && Math.abs(s - f.lat) < 11) {
            ty = T.BOOST;
            const ch = (along - f.s) * 1.3 - Math.abs(s - f.lat) * 0.12;
            col = (Math.floor(ch) & 1) ? boostA : boostB;
          } else if (f.type === 'ice') { ty = T.ICE; col = n2 < 0.3 ? C('#ffffff') : ice; }
          else if (f.type === 'mud' && s * f.side > -halfW * 0.25) { ty = T.MUD; col = n2 < 0.4 ? shade32(mud, 0.8) : mud; }
          else if (f.type === 'ramp') { ty = T.RAMP; col = (Math.floor((along - f.s) * 2) & 1) ? C('#ffe95c') : C('#5a3a1a'); }
          else if (f.type === 'gap') { ty = T.FALL; col = 0; }
        }
      } else if (d <= halfW + curbW) {
        const gap = f && (f.type === 'gap' || f.type === 'bridge');
        ty = gap ? T.FALL : T.CURB;
        col = gap ? 0 : (Math.floor(along / 2) & 1) ? curbA : curbB;
        if (f && f.type === 'bridge') { ty = T.CURB; col = shade32(plankB, 0.6); if (d > halfW + 2) { ty = T.FALL; col = 0; } }
      } else if (world.shoulder && d <= reach) {
        if (f && (f.type === 'gap' || f.type === 'bridge')) { ty = T.FALL; col = 0; }
        else {
          ty = fallWorld ? T.SHOULDER : T.SHOULDER;
          col = n2 < 0.5 ? shoulder : shade32(shoulder, 0.9);
          if (world.id === 'sky' && d > reach - 3) col = shade32(C('#8a6a4a'), n2 < 0.5 ? 1 : 0.85);
          if (!fallWorld && d > halfW + curbW + 10) { ty = T.OFF; col = offTile[((y & 63) << 6) | (x & 63)]; }
        }
      } else if (world.id === 'rainbow' && d <= halfW + 2) {
        ty = T.ROAD; col = C('#ffffff');
      } else {
        ty = fallWorld ? T.FALL : T.OFF;
        col = fallWorld ? 0 : offTile[((y & 63) << 6) | (x & 63)];
      }
      type[k] = ty;
      color[k] = col;
    }

  const T3 = performance.now();
  // Tiles for out-of-bounds ground and animated fall surfaces.
  let fallTile = null;
  if (world.fall === 'lava') fallTile = tile((x, y) => { const v = Math.sin(x * 0.2 + Math.sin(y * 0.15) * 2) + Math.sin(y * 0.1 * Math.PI * 2 / 6.4); return v > 1.1 ? C('#ffd23b') : v > 0.2 ? C('#ff7a00') : C('#d63a00'); });
  if (world.fall === 'water') fallTile = tile((x, y) => { const v = Math.sin((x + Math.sin(y * 0.2) * 4) * 0.3); return v > 0.9 ? C('#bfe8ff') : (hash2(x >> 1, y >> 1) < 0.5 ? C('#1f7fd1') : C('#2a8fe0')); });
  if (world.fall === 'void') fallTile = world.id === 'rainbow'
    ? tile((x, y) => { const h = hash2(x, y, 5); return h < 0.012 ? C('#ffffff') : h < 0.02 ? C('#ffe95c') : (hash2(x >> 3, y >> 3) < 0.5 ? C('#050018') : C('#0a0428')); })
    : tile((x, y) => { const v = Math.sin(x * 0.098) + Math.sin(y * 0.098 + 1.3) + Math.sin((x + y) * 0.049); return v > 1.2 ? C('#ffffff') : v > 0.1 ? C('#e4f2ff') : C('#b8dcff'); });

  // Objects along the track.
  const at = (i, lat) => {
    const q = pts[((i % N) + N) % N];
    return { x: q.x - Math.sin(q.a) * lat, y: q.y + Math.cos(q.a) * lat, a: q.a };
  };
  const boxes = [];
  const rows = kind === 0 ? [0.22, 0.52, 0.8] : [0.2, 0.45, 0.68, 0.88];
  for (const r of rows) {
    const i = Math.floor(N * r);
    const fi = featAt(i);
    if (fi && (fi.type === 'gap' || fi.type === 'ramp')) continue;
    for (let l = -2; l <= 2; l++) boxes.push({ ...at(i, l * halfW * 0.34), t: 0, i });
  }
  const coins = [];
  for (let c = 0; c < 7 + kind * 2; c++) {
    const i0 = Math.floor(rng() * N);
    const lat = (rng() - 0.5) * halfW * 1.2;
    for (let k = 0; k < 5; k++) {
      const fi = featAt(i0 + k * 3);
      if (fi && fi.type === 'gap') continue;
      coins.push({ ...at(i0 + k * 3, lat), taken: false, t: 0 });
    }
  }
  // Hidden star coin, tucked off the racing line.
  let star = null;
  for (let tries = 0; tries < 50 && !star; tries++) {
    const i = Math.floor(N * (0.3 + rng() * 0.5));
    const side = rng() < 0.5 ? -1 : 1;
    const lat = side * (fallWorld ? halfW + curbW + shoulderW * 0.55 : halfW + 48);
    const q = at(i, lat);
    const k = Math.floor(q.y) * MAP + Math.floor(q.x);
    if (q.x > 10 && q.y > 10 && q.x < MAP - 10 && q.y < MAP - 10 && type[k] !== T.FALL) star = { ...q, taken: false };
  }

  // Decorations.
  const decor = [];
  if (world.decor.length) {
    let tries = 0;
    while (decor.length < 140 && tries++ < 4000) {
      const x = 20 + rng() * (MAP - 40), y = 20 + rng() * (MAP - 40);
      const k = Math.floor(y) * MAP + Math.floor(x);
      const d = Math.abs(sd[k]);
      const kindD = world.decor[Math.floor(rng() * world.decor.length)];
      const floating = kindD === 'balloon';
      if (!floating && type[k] === T.FALL) continue;
      if (d < halfW + curbW + 6) continue;
      if (world.id === 'sky' && !floating && d > reach) continue;
      if (fallWorld && !floating && type[k] !== T.SHOULDER) continue;
      decor.push({ x, y, kind: kindD, v: Math.floor(rng() * 4), z: floating ? 20 + rng() * 30 : 0 });
    }
  }
  for (const f of feats) if (f.vine) { const q = at(f.s, -halfW - 4); decor.push({ x: q.x, y: q.y, kind: 'palm', v: 0, z: 0 }); }

  // Hazards.
  const hazards = [];
  const hzN = Math.round((world.id === 'meadow' ? (kind >= 2 ? 2 : 0) : 3) * p.hz);
  for (let h = 0; h < hzN + (world.id === 'neon' ? 1 : 0); h++) {
    const i = Math.floor(N * (0.15 + (h + rng() * 0.6) / Math.max(hzN, 1) * 0.75));
    hazards.push({ kind: world.hazard, i, seed: rng(), phase: rng() * 10 });
  }

  return {
    id: info.id, info, world, worldIdx, kind, retro: kind === 3,
    pts, N, halfW, width: p.width, laps: N > 680 ? 2 : 3, reach, curbW, shoulderW, feats,
    type, color, idx: idxBuf, sd, along: alongBuf, offTile, fallTile,
    boxes, coins, star, decor, hazards, at, featAt,
    buildMs: { shape: Math.round(T1 - T0), attempts: attempt + 1, field: Math.round(T2 - T1), paint: Math.round(T3 - T2) },
  };
}

// Terrain lookup used by physics.
export function terrainAt(track, x, y) {
  const xi = x | 0, yi = y | 0;
  if (xi < 0 || yi < 0 || xi >= MAP || yi >= MAP) return track.world.fall ? T.FALL : T.OFF;
  return track.type[yi * MAP + xi];
}

export function trackIdxAt(track, x, y) {
  const xi = x | 0, yi = y | 0;
  if (xi < 0 || yi < 0 || xi >= MAP || yi >= MAP) return 65535;
  return track.idx[yi * MAP + xi];
}

export function signedDistAt(track, x, y) {
  const xi = x | 0, yi = y | 0;
  if (xi < 0 || yi < 0 || xi >= MAP || yi >= MAP) return 1e9;
  return track.sd[yi * MAP + xi];
}

export { clamp, mix32, rgb };
