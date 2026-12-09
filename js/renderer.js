// SNES-style Mode 7 renderer onto a low-res canvas that CSS scales up crisply.
import { makeCanvas, hexToRgb, hexTo32, shade32, hash2, TAU, clamp, mulberry32 } from './util.js';
import { MAP, T } from './track.js';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.track = null;
    this.pano = null;
    this.ambient = [];
  }

  resize(w, h) {
    this.W = w; this.H = h;
    this.canvas.width = w; this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.ctx.imageSmoothingEnabled = false;
    this.img = this.ctx.createImageData(w, h);
    this.buf = new Uint32Array(this.img.data.buffer);
    this.horizon = Math.round(h * 0.36);
    this.focal = h * 1.25;
    this.sky = null;
    if (this.track) this.buildSky();
  }

  setTrack(track) {
    this.track = track;
    const w = track.world;
    this.pano = buildPanorama(w);
    this.fogC = hexToRgb(w.fog);
    this.buildSky();
    const rng = mulberry32(7);
    this.ambient = Array.from({ length: 70 }, () => ({ x: rng(), y: rng(), s: rng(), p: rng() * 10 }));
    this.retroPal = w.retroPal.map(hexToRgb);
  }

  buildSky() {
    const w = this.track.world;
    const h = this.horizon;
    const c = makeCanvas(1, h);
    const ctx = c.getContext('2d');
    const [a, b] = [hexToRgb(w.sky[0]), hexToRgb(w.sky[1])];
    const bands = 10;
    for (let y = 0; y < h; y++) {
      let t = y / h;
      t = Math.floor(t * bands + ((y & 1) ? 0.25 : 0)) / bands; // banded + dithered
      const col = a.map((v, i) => Math.round(v + (b[i] - v) * t));
      ctx.fillStyle = `rgb(${col})`;
      ctx.fillRect(0, y, 1, 1);
    }
    this.sky = c;
  }

  // Draw a full camera view into viewport [vx, vx+vw).
  renderView(vx, vw, cam, sprites, particles, time, opts = {}) {
    const { W, H, buf } = this;
    const tr = this.track;
    const hz = this.horizon + Math.round(cam.pitch || 0);
    const focal = this.focal;
    const fx = Math.cos(cam.angle), fy = Math.sin(cam.angle);
    const rx = -fy, ry = fx;
    const camH = cam.h;
    const type = tr.type, color = tr.color;
    const offTile = tr.offTile, fallTile = tr.fallTile || tr.offTile;
    const fallWorld = !!tr.world.fall;
    const fo = (time * (tr.world.fall === 'void' ? 6 : 10)) | 0;
    const fogR = this.fogC[0], fogG = this.fogC[1], fogB = this.fogC[2];
    const fogStart = opts.fogStart ?? 340, fogEnd = opts.fogEnd ?? 900;
    const half = vw / 2;

    for (let y = Math.max(hz + 1, 0); y < H; y++) {
      const dist = (camH * focal) / (y - hz);
      let wx = cam.x + fx * dist - rx * half * dist / focal;
      let wy = cam.y + fy * dist - ry * half * dist / focal;
      const sx = rx * dist / focal, sy = ry * dist / focal;
      const fog = clamp((dist - fogStart) / (fogEnd - fogStart), 0, 1);
      const fr = fogR * fog, fg = fogG * fog, fb = fogB * fog, inv = 1 - fog;
      let o = y * W + vx;
      for (let x = 0; x < vw; x++, o++, wx += sx, wy += sy) {
        let c;
        if (wx >= 0 && wy >= 0 && wx < MAP && wy < MAP) {
          const k = (wy | 0) * MAP + (wx | 0);
          c = type[k] === 6 ? fallTile[((((wy | 0) + fo) & 63) << 6) | (((wx | 0) + (fo >> 1)) & 63)] : color[k];
        } else {
          const tx = Math.floor(wx), ty = Math.floor(wy);
          c = fallWorld ? fallTile[(((ty + fo) & 63) << 6) | (((tx + (fo >> 1)) & 63))] : offTile[((ty & 63) << 6) | (tx & 63)];
        }
        if (fog > 0) {
          c = 0xff000000 | ((((c >> 16) & 255) * inv + fb) << 16) | ((((c >> 8) & 255) * inv + fg) << 8) | (((c & 255) * inv + fr) | 0);
        }
        buf[o] = c;
      }
    }
  }

  // After all ground views are written, blit and overlay sky/sprites per view.
  present(views, time) {
    const ctx = this.ctx;
    ctx.putImageData(this.img, 0, 0);
    for (const v of views) {
      ctx.save();
      ctx.beginPath(); ctx.rect(v.vx, 0, v.vw, this.H); ctx.clip();
      this.drawSky(v.vx, v.vw, v.cam, time);
      this.drawSprites(v.vx, v.vw, v.cam, v.sprites, v.particles, time);
      this.drawAmbient(v.vx, v.vw, time, v.cam);
      if (v.overlay) v.overlay(ctx, v.vx, v.vw, this.H);
      ctx.restore();
      if (this.track.retro && !v.noRetro) this.retroFilter(v.vx, v.vw);
    }
  }

  drawSky(vx, vw, cam, time) {
    const ctx = this.ctx;
    const hz = this.horizon + Math.round(cam.pitch || 0);
    ctx.drawImage(this.sky, vx, 0, vw, Math.max(hz + 1, 1));
    if (cam.pitch) { ctx.fillStyle = this.track.world.sky[0]; ctx.fillRect(vx, 0, vw, Math.max(0, cam.pitch)); }
    const P = this.pano;
    const layer = (img, speed, yOff) => {
      const pw = img.width;
      let off = -((cam.angle / TAU) * pw * speed) % pw;
      if (off > 0) off -= pw;
      for (let x = vx + off; x < vx + vw; x += pw) ctx.drawImage(img, Math.round(x), hz - img.height + 1 + yOff);
    };
    layer(P.far, 1, 0);
    layer(P.near, 1.6, 1);
  }

  project(cam, x, y, z, vw) {
    const dx = x - cam.x, dy = y - cam.y;
    const fx = Math.cos(cam.angle), fy = Math.sin(cam.angle);
    const depth = dx * fx + dy * fy;
    if (depth < 3) return null;
    const lat = dx * -fy + dy * fx;
    const s = this.focal / depth;
    return { sx: vw / 2 + lat * s, sy: this.horizon + Math.round(cam.pitch || 0) + (cam.h - z) * s, s, depth };
  }

  drawSprites(vx, vw, cam, sprites, particles, time) {
    const ctx = this.ctx;
    const list = [];
    for (const sp of sprites) {
      const p = this.project(cam, sp.x, sp.y, sp.z || 0, vw);
      if (!p || p.depth < 16 || p.depth > 1300) continue;
      p.sp = sp;
      list.push(p);
    }
    for (const pt of particles) {
      const p = this.project(cam, pt.x, pt.y, pt.z || 0, vw);
      if (!p || p.depth < 14 || p.depth > 700) continue;
      p.pt = pt;
      list.push(p);
    }
    list.sort((a, b) => b.depth - a.depth);
    const fogStart = 340, fogEnd = 900;
    for (const p of list) {
      if (p.pt) {
        const pt = p.pt;
        const sz = Math.min(7, Math.max(1, Math.round(pt.size * p.s)));
        ctx.globalAlpha = pt.alpha ?? 1;
        ctx.fillStyle = pt.color;
        ctx.fillRect(Math.round(vx + p.sx - sz / 2), Math.round(p.sy - sz / 2), sz, sz);
        ctx.globalAlpha = 1;
        continue;
      }
      const sp = p.sp;
      if (sp.shadow) {
        const gp = this.project(cam, sp.x, sp.y, 0, vw);
        if (gp) {
          const w = Math.max(2, Math.round(sp.shadow * gp.s));
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.fillRect(Math.round(vx + gp.sx - w / 2), Math.round(gp.sy - w / 6), w, Math.max(1, Math.round(w / 3)));
        }
      }
      const img = sp.img;
      const h = Math.max(1, Math.round(sp.worldH * p.s));
      const w = Math.max(1, Math.round(img.width * h / img.height));
      const dx = Math.round(vx + p.sx - w * (sp.ax ?? 0.5));
      const dy = Math.round(p.sy - h * (sp.ay ?? 1));
      if (dx > vx + vw || dx + w < vx || dy > this.H || dy + h < 0) continue;
      if (sp.alpha != null) ctx.globalAlpha = sp.alpha;
      if (sp.flipX) {
        ctx.save(); ctx.translate(dx + w, dy); ctx.scale(-1, 1); ctx.drawImage(img, 0, 0, w, h); ctx.restore();
      } else ctx.drawImage(img, dx, dy, w, h);
      if (sp.tint) {
        ctx.globalAlpha = sp.tintA ?? 0.45;
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = sp.tint;
        ctx.fillRect(dx, dy, w, h);
        ctx.globalCompositeOperation = 'source-over';
      }
      const fog = clamp((p.depth - fogStart) / (fogEnd - fogStart), 0, 1);
      if (fog > 0.05) {
        ctx.globalAlpha = fog * 0.85;
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = this.track.world.fog;
        ctx.fillRect(dx, dy, w, h);
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.globalAlpha = 1;
      if (sp.bubble && p.depth > 16) {
        ctx.strokeStyle = sp.bubble;
        ctx.lineWidth = Math.max(1, Math.round(p.s * 0.8));
        ctx.globalAlpha = 0.7 + Math.sin(time * 10) * 0.2;
        ctx.beginPath();
        ctx.arc(vx + p.sx, p.sy - h * 0.3, h * 0.34, 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (sp.label) {
        ctx.fillStyle = sp.labelColor || '#fff';
        ctx.fillRect(Math.round(vx + p.sx - 1), dy - 4, 3, 3);
      }
      if (sp.rope) {
        const q = this.project(cam, sp.rope.x, sp.rope.y, 6, vw);
        if (q) {
          ctx.strokeStyle = '#d8b878'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(vx + p.sx, p.sy - h * 0.6); ctx.lineTo(vx + q.sx, q.sy); ctx.stroke();
        }
      }
    }
  }

  drawAmbient(vx, vw, time, cam) {
    const ctx = this.ctx;
    const kind = this.track.world.ambient;
    const H = this.H;
    const pan = (cam.angle / TAU) * vw * 3;
    for (const a of this.ambient) {
      let x, y, col, s = 1;
      switch (kind) {
        case 'snow': {
          const storm = cam.storm ?? 1;
          if (a.s > 0.35 + 0.6 * (1 - storm)) continue;
          x = (a.x * vw + time * (30 + a.s * 60) * storm - pan) % vw; y = (a.y * H + time * (40 + a.s * 50)) % H;
          col = '#ffffff'; s = a.s > 0.6 ? 2 : 1; break;
        }
        case 'rain':
          x = (a.x * vw - pan) % vw; y = (a.y * H + time * 260 * (0.6 + a.s)) % H;
          ctx.fillStyle = a.s > 0.5 ? 'rgba(0,240,255,0.5)' : 'rgba(255,47,214,0.4)';
          ctx.fillRect(vx + ((x + vw) % vw) | 0, y | 0, 1, 4); continue;
        case 'embers':
          x = (a.x * vw + Math.sin(time + a.p) * 8 - pan) % vw; y = H - ((a.y * H + time * (20 + a.s * 30)) % H);
          col = a.s > 0.5 ? '#ffb000' : '#ff5a00'; break;
        case 'fireflies':
          if (a.s > 0.4) continue;
          x = (a.x * vw + Math.sin(time * 0.7 + a.p) * 20 - pan) % vw; y = this.horizon * 0.4 + a.y * H * 0.6 + Math.cos(time + a.p) * 6;
          col = Math.sin(time * 3 + a.p * 5) > 0 ? '#eaff7a' : null; break;
        case 'stars':
          x = (a.x * vw - pan * 0.3) % vw; y = a.y * this.horizon;
          col = Math.sin(time * 4 + a.p * 7) > 0.3 ? '#ffffff' : '#7a5cff'; break;
        case 'clouds':
          if (a.s > 0.15) continue;
          x = (a.x * vw - time * 40 - pan) % vw; y = this.horizon + 10 + a.y * (H - this.horizon - 20);
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          ctx.fillRect(vx + ((x + vw) % vw) | 0, y | 0, 18, 3); continue;
        default: continue;
      }
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(vx + (((x % vw) + vw) % vw) | 0, y | 0, s, s);
    }
  }

  retroFilter(vx, vw) {
    const ctx = this.ctx;
    const im = ctx.getImageData(vx, 0, vw, this.H);
    const d = im.data;
    const pal = this.retroPal;
    const bayer = [0, 0.5, 0.75, 0.25];
    for (let y = 0; y < this.H; y++)
      for (let x = 0; x < vw; x++) {
        const i = (y * vw + x) * 4;
        const l = (d[i] * 0.3 + d[i + 1] * 0.55 + d[i + 2] * 0.15) / 255;
        const t = bayer[(x & 1) + ((y & 1) << 1)] * 0.33 - 0.12;
        const k = clamp(Math.floor((l + t) * 4), 0, 3);
        const c = pal[k];
        const sc = (y & 1) ? 0.86 : 1;
        d[i] = c[0] * sc; d[i + 1] = c[1] * sc; d[i + 2] = c[2] * sc;
      }
    ctx.putImageData(im, vx, 0);
  }
}

/* ---------- parallax panoramas ---------- */

function pixLayer(w, h, fn) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const buf = new Uint32Array(img.data.buffer);
  fn(buf, w, h);
  ctx.putImageData(img, 0, 0);
  return c;
}

function ridge(w, x, base, amps) {
  let v = base;
  for (const [a, f, ph] of amps) v += a * Math.sin((x / w) * TAU * f + ph);
  return v;
}

function fillCols(buf, w, h, heightFn, colorFn) {
  for (let x = 0; x < w; x++) {
    const top = Math.round(h - heightFn(x));
    for (let y = Math.max(0, top); y < h; y++) buf[y * w + x] = colorFn(x, y, y - top);
  }
}

export function buildPanorama(world) {
  const W = 1024;
  const C = hexTo32;
  let far, near;
  switch (world.pano) {
    case 'volcano':
      far = pixLayer(W, 70, (b, w, h) => {
        fillCols(b, w, h, (x) => {
          const v = Math.max(0, 62 - Math.abs(((x % 512) - 256)) * 0.45);
          return Math.max(ridge(w, x, 18, [[8, 5, 1], [4, 13, 2]]), v > 50 ? 50 + (x % 7 === 0 ? 3 : 0) : v);
        }, (x, y, d) => (d < 2 && y < 30 ? C('#ff7a1a') : d < 3 ? C('#5a2a22') : C('#3b1a18')));
        for (let i = 0; i < 40; i++) { const x = 256 + Math.round(Math.sin(i) * 6) + (i % 2) * 512; const y = 20 - i * 0.4; if (y > 0) b[Math.round(y) * w + x] = C('#ffb000'); }
      });
      near = pixLayer(W, 34, (b, w, h) => fillCols(b, w, h, (x) => ridge(w, x, 14, [[6, 9, 0], [3, 23, 1]]), (x, y, d) => (d < 1 ? C('#ff5a00') : C('#241010'))));
      break;
    case 'peaks':
      far = pixLayer(W, 72, (b, w, h) => fillCols(b, w, h, (x) => {
        const saw = (f, a) => a * (1 - Math.abs(((x * f / w) % 1) * 2 - 1));
        return 18 + saw(7, 46) * 0.8 + saw(13, 14);
      }, (x, y, d) => (d < 8 + (x % 3) ? C('#ffffff') : C('#6f8fc8'))));
      near = pixLayer(W, 36, (b, w, h) => fillCols(b, w, h, (x) => ridge(w, x, 12, [[6, 11, 0.5], [3, 29, 2]]), (x, y, d) => (d < 2 ? C('#ffffff') : C('#9ab8e0'))));
      break;
    case 'city':
      far = pixLayer(W, 80, (b, w, h) => {
        const rng = mulberry32(4);
        let x = 0;
        while (x < w) {
          const bw = 10 + Math.floor(rng() * 22), bh = 20 + Math.floor(rng() * 58);
          const col = rng() < 0.5 ? C('#1d1238') : C('#2a1850');
          for (let i = x; i < Math.min(w, x + bw); i++)
            for (let y = h - bh; y < h; y++) {
              let c = col;
              if ((i - x) % 4 === 2 && (y - (h - bh)) % 5 === 2 && hash2(i, y) < 0.55) c = hash2(i, y, 2) < 0.5 ? C('#ffe95c') : C('#00f0ff');
              b[y * w + i] = c;
            }
          if (rng() < 0.3) for (let i = x; i < x + bw && i < w; i++) b[(h - bh) * w + i] = C('#ff2fd6');
          x += bw + Math.floor(rng() * 3);
        }
      });
      near = pixLayer(W, 30, (b, w, h) => fillCols(b, w, h, (x) => 10 + ((x >> 4) % 3) * 6, (x, y, d) => (d === 0 ? C('#ff2fd6') : C('#0e0a20'))));
      break;
    case 'jungle':
      far = pixLayer(W, 70, (b, w, h) => fillCols(b, w, h, (x) => ridge(w, x, 40, [[10, 6, 0], [6, 17, 1], [3, 41, 2]]), (x, y, d) => (hash2(x >> 1, y >> 1) < 0.5 ? C('#1f6e2f') : C('#185a26'))));
      near = pixLayer(W, 44, (b, w, h) => fillCols(b, w, h, (x) => ridge(w, x, 24, [[9, 13, 1], [5, 37, 0]]) + (x % 61 < 3 ? 18 : 0), (x, y, d) => (d < 2 ? C('#4cc44c') : C('#2a8f3c'))));
      break;
    case 'clouds':
      far = pixLayer(W, 60, (b, w, h) => {
        fillCols(b, w, h, (x) => ridge(w, x, 22, [[10, 5, 0], [6, 11, 2], [3, 27, 1]]), (x, y, d) => (d < 3 ? C('#ffffff') : C('#e4f2ff')));
        for (let x = 0; x < w; x++) if (x % 300 > 260) for (let y = 4; y < 14; y++) if (Math.abs(x % 300 - 280) < 14 - y) b[(y + 6) * w + x] = C('#8bd36a');
      });
      near = pixLayer(W, 30, (b, w, h) => fillCols(b, w, h, (x) => ridge(w, x, 12, [[6, 9, 1], [4, 21, 0]]), () => C('#ffffff')));
      break;
    case 'sea':
      far = pixLayer(W, 50, (b, w, h) => {
        fillCols(b, w, h, (x) => (x % 400 < 120 ? ridge(w, x, 14, [[9, 8, 0]]) + 10 : 4), (x, y, d) => (y > h - 5 ? C('#1f7fd1') : d < 2 ? C('#35b04a') : C('#2a8f3c')));
        // a ship
        for (let x = 600; x < 640; x++) for (let y = h - 12; y < h - 4; y++) b[y * w + x] = C('#5a3a1a');
        for (let y = h - 36; y < h - 12; y++) b[y * w + 620] = C('#3a2a1a');
        for (let y = h - 34; y < h - 16; y++) for (let x = 606; x < 618 + ((y % 2)); x++) b[y * w + x] = C('#f4f4f4');
        for (let x = 618; x < 624; x++) b[(h - 38) * w + x] = C('#111111');
      });
      near = pixLayer(W, 10, (b, w, h) => fillCols(b, w, h, (x) => 3 + (Math.sin(x * 0.3) > 0.7 ? 1 : 0), (x, y, d) => (d === 0 ? C('#ffffff') : C('#2a8fe0'))));
      break;
    case 'space':
      far = pixLayer(W, 80, (b, w, h) => {
        for (let i = 0; i < 300; i++) { const x = Math.floor(hash2(i, 1) * w), y = Math.floor(hash2(i, 2) * h); b[y * w + x] = hash2(i, 3) < 0.7 ? C('#ffffff') : C('#ffe95c'); }
        const planet = (cx, cy, r, c1, c2) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) b[(cy + y) * w + (cx + x + w) % w] = (x + y < -r * 0.4) ? c2 : c1; };
        planet(200, 30, 18, C('#7a5cff'), C('#b8a8ff'));
        planet(700, 50, 9, C('#ff6b9a'), C('#ffc0d8'));
        for (let x = 175; x < 226; x++) b[33 * w + x] = C('#ffe95c');
      });
      near = pixLayer(W, 20, (b, w, h) => {
        for (let x = 0; x < w; x++) { const y = Math.round(h - 4 - Math.sin(x * 0.02) * 3); for (let k = 0; k < 7; k++) { const yy = y - k; if (yy >= 0) b[yy * w + x] = hexTo32(['#ff3b3b', '#ff9a2e', '#ffe93b', '#4cd94c', '#3bb6ff', '#7a5cff', '#d65cff'][k]) & 0x88ffffff | 0x88000000; } }
      });
      break;
    default: // hills
      far = pixLayer(W, 60, (b, w, h) => fillCols(b, w, h, (x) => ridge(w, x, 30, [[12, 4, 0], [7, 9, 1.4], [3, 23, 0.3]]), (x, y, d) => (d < 3 ? C('#ffffff') : C('#6f9de8'))));
      near = pixLayer(W, 34, (b, w, h) => {
        fillCols(b, w, h, (x) => ridge(w, x, 16, [[6, 7, 0], [4, 17, 2]]), (x, y, d) => (d < 2 ? C('#7ee06a') : C('#3aa63a')));
        for (let i = 0; i < 30; i++) { const x = Math.floor(hash2(i, 7) * w); for (let y = 6; y < 14; y++) for (let k = -3; k <= 3; k++) if (Math.abs(k) < (y - 4) * 0.6) b[(h - 30 + y) * w + (x + k + w) % w] = C('#2f8a3a'); }
      });
  }
  return { far, near };
}

export { shade32, T };
