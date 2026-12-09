// In-canvas HUD drawn with a hand-made 5x7 pixel font.
import { makeCanvas, fmtTime, ordinal, TAU } from './util.js';
import { getAssets } from './sprites.js';

const G = {
  A: '.###.#...##...#######...##...##...#', B: '####.#...##...#####.#...##...#####.', C: '.###.#...##....#....#....#...#.###.',
  D: '####.#...##...##...##...##...#####.', E: '######....#....####.#....#....#####', F: '######....#....####.#....#....#....',
  G: '.###.#...##....#.####...##...#.####', H: '#...##...##...#######...##...##...#', I: '.###...#....#....#....#....#...###.',
  J: '..###...#....#....#.#..#.#..#..##..', K: '#...##..#.#.#..##...#.#..#..#.#...#', L: '#....#....#....#....#....#....#####',
  M: '#...###.###.#.##.#.##...##...##...#', N: '#...##...###..##.#.##..###...##...#', O: '.###.#...##...##...##...##...#.###.',
  P: '####.#...##...#####.#....#....#....', Q: '.###.#...##...##...##.#.##..#..##.#', R: '####.#...##...#####.#.#..#..#.#...#',
  S: '.#####....#.....###.....#....#####.', T: '#####..#....#....#....#....#....#..', U: '#...##...##...##...##...##...#.###.',
  V: '#...##...##...##...##...#.#.#...#..', W: '#...##...##...##.#.##.#.##.#.#.#.#.', X: '#...##...#.#.#...#...#.#.#...##...#',
  Y: '#...##...#.#.#...#....#....#....#..', Z: '#####....#...#...#...#...#....#####',
  0: '.###.#...##..###.#.###..##...#.###.', 1: '..#...##....#....#....#....#...###.', 2: '.###.#...#....#...#...#...#...#####',
  3: '#####...#...#.....#.....##...#.###.', 4: '...#...##..#.#.#..#.#####...#....#.', 5: '######....####.....#....##...#.###.',
  6: '..##..#...#....####.#...##...#.###.', 7: '#####....#...#...#...#....#....#...', 8: '.###.#...##...#.###.#...##...#.###.',
  9: '.###.#...##...#.####....#...#..##..', ':': '.......#....#.........#....#.......', '.': '..............................#....',
  '!': '..#....#....#....#....#.........#..', '?': '.###.#...#...#...#....#.........#..', '/': '....#....#...#...#...#...#....#....',
  '-': '...............#####...............', '+': '.......#....#..#####..#....#.......', "'": '..#....#...........................',
  x: '..........#...#.#.#...#...#.#.#...#', ' ': '...................................', '%': '##..###..#...#...#...#...#..###..##',
};

const glyphCache = new Map();
function glyph(ch, color) {
  const key = ch + color;
  if (glyphCache.has(key)) return glyphCache.get(key);
  const g = G[ch] || G[' '];
  const c = makeCanvas(5, 7);
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  for (let i = 0; i < 35; i++) if (g[i] === '#') ctx.fillRect(i % 5, Math.floor(i / 5), 1, 1);
  glyphCache.set(key, c);
  return c;
}

export function textWidth(s, scale = 1) { return s.length * 6 * scale - scale; }

export function drawText(ctx, s, x, y, { scale = 1, color = '#ffffff', shadow = '#1a1020', align = 'left' } = {}) {
  s = String(s).toUpperCase();
  const w = textWidth(s, scale);
  if (align === 'center') x -= w / 2; else if (align === 'right') x -= w;
  x = Math.round(x); y = Math.round(y);
  for (let pass = 0; pass < (shadow ? 2 : 1); pass++) {
    const col = pass === 0 && shadow ? shadow : color;
    const off = pass === 0 && shadow ? scale : 0;
    for (let i = 0; i < s.length; i++) {
      const g = glyph(s[i], col);
      if (pass === 0 && shadow) {
        for (const [dx, dy] of [[off, 0], [0, off], [off, off], [-off, 0], [0, -off]]) ctx.drawImage(g, x + i * 6 * scale + dx, y + dy, 5 * scale, 7 * scale);
      } else ctx.drawImage(g, x + i * 6 * scale, y, 5 * scale, 7 * scale);
    }
  }
  return w;
}

const PLACE_COL = ['#ffd23b', '#d8e4f0', '#e0904a'];

export class Hud {
  constructor() { this.mini = null; this.assets = getAssets(); }

  setTrack(track) {
    const S = 64;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    const sc = S / 1024;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(26,16,32,0.85)'; ctx.lineWidth = 6;
    const path = () => { ctx.beginPath(); track.pts.forEach((p, i) => (i ? ctx.lineTo(p.x * sc, p.y * sc) : ctx.moveTo(p.x * sc, p.y * sc))); ctx.closePath(); };
    path(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3; path(); ctx.stroke();
    const s0 = track.pts[0];
    ctx.fillStyle = '#ff3b3b'; ctx.fillRect(s0.x * sc - 1, s0.y * sc - 1, 3, 3);
    this.mini = c; this.miniScale = sc;
  }

  draw(ctx, race, r, vx, vw, H, opts = {}) {
    const small = vw < 260;
    const S = small ? 1 : 2;
    const t = race.t;
    const left = vx + 4, right = vx + vw - 4;

    if (opts.replay) {
      drawText(ctx, 'REPLAY', left, 4, { scale: S, color: Math.floor(t * 2) % 2 ? '#ff3b3b' : '#ffffff' });
      return;
    }

    // countdown
    if (race.state === 'countdown') {
      const n = Math.ceil(race.countdown - 0.6);
      const txt = n > 0 ? String(n) : 'GO!';
      const pulse = 1 - ((race.countdown - 0.6) % 1);
      drawText(ctx, txt, vx + vw / 2, H * 0.28, { scale: (small ? 3 : 5) + Math.round(pulse), color: n > 0 ? '#ffe95c' : '#4cd94c', align: 'center' });
      if (r.player != null && n <= 3 && n >= 1) drawText(ctx, 'HOLD DRIFT AT 2 FOR ROCKET START', vx + vw / 2, H * 0.28 + 50, { scale: 1, align: 'center', color: '#ffffff' });
    } else if (race.time < 1 && race.state === 'race') {
      drawText(ctx, 'GO!', vx + vw / 2, H * 0.28, { scale: small ? 3 : 5, color: '#4cd94c', align: 'center' });
    }

    // lap / time
    const mode = race.mode;
    if (mode === 'coindash') {
      const rem = Math.max(0, race.duration - race.time);
      drawText(ctx, `TIME ${Math.ceil(rem)}`, left, 4, { scale: S, color: rem < 10 ? '#ff3b3b' : '#ffffff' });
    } else {
      const lap = Math.min(race.laps, Math.max(1, Math.floor(r.prog / race.track.N) + 1));
      drawText(ctx, `LAP ${lap}/${race.laps}`, left, 4, { scale: S });
    }
    drawText(ctx, fmtTime(r.finished ? r.finishTime * 1000 : race.time * 1000), right, 4, { scale: S, align: 'right' });
    if (mode === 'tt' && opts.best != null) drawText(ctx, 'BEST ' + fmtTime(opts.best), right, 6 + 8 * S, { scale: 1, align: 'right', color: '#ffe95c' });

    // coins (under the lap counter, clear of the touch buttons)
    const coinImg = this.assets.coin[0].c;
    const cy = 6 + 8 * S;
    ctx.drawImage(coinImg, left, cy - 1, Math.round(8 * S), Math.round(8 * S));
    drawText(ctx, (mode === 'coindash' ? r.coinsTotal : r.coins) + '', left + 10 * S, cy, { scale: S, color: '#ffe95c' });

    // item slot
    const box = small ? 22 : 30;
    const bx = Math.round(vx + vw / 2 - box / 2), by = 3;
    ctx.fillStyle = 'rgba(26,16,32,0.6)'; ctx.fillRect(bx, by, box, box);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, by + 0.5, box - 1, box - 1);
    const icons = this.assets.icons;
    let icon = null;
    if (r.rollT > 0) { const keys = Object.keys(icons); icon = icons[keys[Math.floor(t * 18) % keys.length]]; }
    else if (r.item) icon = icons[r.item];
    if (icon) ctx.drawImage(icon, bx + (box - 18 * (box / 30)) / 2, by + (box - 18 * (box / 30)) / 2, 18 * (box / 30), 18 * (box / 30));
    if (r.item && r.itemCount > 1) drawText(ctx, 'x' + r.itemCount, bx + box + 2, by + box - 8, { scale: 1 });

    // place (right edge, below the clock and above the drift/brake buttons)
    if (mode !== 'tt' && mode !== 'coindash') {
      const pl = r.place;
      const ps = small ? 2 : 4;
      const py = Math.round(small ? 16 : H * 0.17);
      const col = PLACE_COL[pl - 1] || '#ffffff';
      drawText(ctx, String(pl), right - textWidth('ST', 1) - 2, py, { scale: ps, color: col, align: 'right' });
      drawText(ctx, ordinal(pl).slice(-2), right, py, { scale: 1, color: col, align: 'right' });
    }

    // DJ Beat metronome
    if (r.char?.id === 'dj' && race.state === 'race' && opts.beat != null) {
      const b = opts.beat;
      const size = 3 + Math.round((1 - b) * 4);
      ctx.fillStyle = b < 0.15 || b > 0.85 ? '#ff4fb8' : '#7a3cff';
      ctx.fillRect(bx - 10 - size / 2, by + box / 2 - size / 2, size, size);
    }

    // drift charge pips
    if (r.drift) {
      const tiers = [0.85, 1.8, 2.9];
      const cols = race.sparkColors();
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = r.driftCharge >= tiers[i] ? cols[i] : 'rgba(255,255,255,0.25)';
        ctx.fillRect(Math.round(vx + vw / 2 - 13 + i * 9), H - 12, 7, 4);
      }
    }

    // minimap
    if (this.mini && !small && opts.minimap !== false) {
      const mx = left, my = Math.round(H / 2 - 32);
      ctx.globalAlpha = 0.85; ctx.drawImage(this.mini, mx, my); ctx.globalAlpha = 1;
      const sc = this.miniScale;
      const sorted = [...race.racers].sort((a, b) => b.place - a.place);
      for (const o of sorted) {
        const col = o.player != null ? (o.player === 0 ? '#ff3b3b' : '#3bb6ff') : o.boss ? '#b04aff' : '#ffe95c';
        const sz = o.player != null || o.boss ? 4 : 3;
        ctx.fillStyle = '#1a1020'; ctx.fillRect(Math.round(mx + o.x * sc - sz / 2) - 1, Math.round(my + o.y * sc - sz / 2) - 1, sz + 2, sz + 2);
        ctx.fillStyle = col; ctx.fillRect(Math.round(mx + o.x * sc - sz / 2), Math.round(my + o.y * sc - sz / 2), sz, sz);
      }
    }

    // messages
    if (r.msg && r.msgT > 0) {
      const sc = small ? 2 : 3;
      drawText(ctx, r.msg.text, vx + vw / 2, H * 0.4, { scale: sc, color: r.msg.color, align: 'center' });
    }

    // speed lines when boosting
    if (r.boostT > 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + t * 3;
        const yy = H * 0.55 + Math.sin(a * 3.7 + i) * H * 0.35;
        const side = i % 2 ? vx + 4 + (t * 300 + i * 40) % 30 : vx + vw - 34 + (t * 300 + i * 40) % 30;
        ctx.fillRect(Math.round(side), Math.round(yy), 12, 1);
      }
    }

    // lightning flash
    if (race.flash > 0) { ctx.fillStyle = `rgba(255,255,200,${race.flash})`; ctx.fillRect(vx, 0, vw, H); }
  }
}

export const hud = new Hud();
