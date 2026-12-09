// Race simulation: kart physics, drifting, AI, items, hazards, laps, recording.
import { clamp, lerp, angDiff, TAU, mulberry32, wrapAng } from './util.js';
import { CHARACTERS, CHASSIS, WHEELS, GLIDERS, ITEM_ODDS, DIFFICULTIES } from './data.js';
import { T, terrainAt, MAP } from './track.js';
import { buildKartSprites, getAssets, gliderSprite, KART_FRAMES } from './sprites.js';
import { audio } from './audio.js';

export const KART_H = 26;
const GRAV = 320;
const DRIFT_TIERS = [0.85, 1.8, 2.9];
const SPRITE_CACHE = new Map();

function kartSprites(cfg) {
  const key = JSON.stringify(cfg);
  if (!SPRITE_CACHE.has(key)) {
    if (SPRITE_CACHE.size > 40) SPRITE_CACHE.clear();
    SPRITE_CACHE.set(key, buildKartSprites(cfg));
  }
  return SPRITE_CACHE.get(key);
}

export function computeStats(cfg, diff = 1) {
  const ch = CHARACTERS.find((c) => c.id === cfg.character) || CHARACTERS[0];
  const cs = CHASSIS.find((c) => c.id === cfg.chassis) || CHASSIS[0];
  const wh = WHEELS.find((w) => w.id === cfg.wheels) || WHEELS[0];
  const s = {};
  for (const k of ['speed', 'accel', 'weight', 'handling']) s[k] = clamp((ch.stats[k] || 3) + cs.mod[k] + wh.mod[k], 1, 6);
  const d = DIFFICULTIES[diff];
  return {
    raw: s,
    top: (148 + 9 * s.speed) * d.speed,
    accel: (52 + 17 * s.accel) * (0.85 + d.speed * 0.15),
    turn: 1.7 + 0.15 * s.handling,
    mass: 0.7 + 0.2 * s.weight,
    offroad: cs.perk === 'offroad' || wh.perk === 'offroad' || ch.id === 'luna',
    ice: ch.id === 'frost' || wh.perk === 'ice',
    smash: ch.id === 'rocky',
    glide: (GLIDERS.find((g) => g.id === cfg.glider) || GLIDERS[0]).glide,
  };
}

let NEXT_ID = 1;

export class Race {
  /**
   * opts: { track, mode: 'gp'|'vs'|'tt'|'coindash'|'boss', difficulty, laps,
   *         entrants: [{ cfg, name, player: 0|1|null, boss }], ghost, duration }
   */
  constructor(opts) {
    this.o = opts;
    this.track = opts.track;
    this.mode = opts.mode;
    this.diff = opts.difficulty ?? 1;
    this.laps = opts.laps ?? 3;
    this.time = 0;          // race clock (starts at GO)
    this.t = 0;             // wall clock since start
    this.countdown = 3.6;
    this.state = 'countdown';
    this.rng = mulberry32((Math.random() * 1e9) | 0);
    this.particles = [];
    this.projectiles = [];
    this.bombs = [];
    this.messages = [];
    this.finishOrder = [];
    this.assets = getAssets();
    this.boxes = this.track.boxes.map((b) => ({ ...b, t: 0 }));
    this.coins = this.track.coins.map((c) => ({ ...c, taken: false, t: 0 }));
    if (this.mode === 'coindash') this.addDashCoins();
    this.star = this.track.star ? { ...this.track.star } : null;
    this.hazards = this.track.hazards.map((h, i) => ({ ...h, id: i, hidden: 0, lat: 0, x: 0, y: 0, z: 0, state: 0, cycle: -1 }));
    this.duration = opts.duration || 60;
    this.recording = [];
    this.recT = 0;
    this.stats = { turbos: 0, hits: 0 };
    this.racers = opts.entrants.map((e, i) => this.makeRacer(e, i));
    this.players = this.racers.filter((r) => r.player != null).sort((a, b) => a.player - b.player);
    this.ghost = opts.ghost ? this.prepGhost(opts.ghost) : null;
    this.updatePositions();
  }

  addDashCoins() {
    const tr = this.track;
    for (let i = 0; i < tr.N; i += 9) {
      const f = tr.featAt(i);
      if (f && f.type === 'gap') continue;
      const lat = Math.sin(i * 0.05) * tr.halfW * 0.55;
      this.coins.push({ ...tr.at(i, lat), taken: false, t: 0 });
    }
  }

  makeRacer(e, slot) {
    const tr = this.track;
    const row = Math.floor(slot / 2), side = slot % 2 ? 1 : -1;
    const back = 6 + row * 5 + (slot % 2) * 2;
    const solo = this.o.entrants.length === 1;
    const p = tr.at(tr.N - back, solo ? 0 : side * tr.halfW * 0.38);
    const ch = CHARACTERS.find((c) => c.id === e.cfg.character);
    const stats = computeStats(e.cfg, this.diff);
    if (e.boss) { stats.mass = 4; stats.accel *= 0.9; stats.smash = true; }
    const spr = kartSprites({ ...e.cfg, big: !!e.boss });
    const r = {
      id: NEXT_ID++, slot, name: e.name || ch?.name || 'Boss', cfg: e.cfg, char: ch, boss: e.boss || null,
      player: e.player ?? null, ai: e.player == null, stats, spr,
      x: p.x, y: p.y, z: 0, vz: 0, angle: p.a, vx: 0, vy: 0, speed: 0,
      steer: 0, drift: 0, driftCharge: 0, driftHeld: false, hopT: 0, air: 0, gliding: false, trick: false,
      boostT: 0, spinT: 0, spinA: 0, invT: 0, shieldT: 0, giantT: 0, miniT: 0, frozenT: 0, slowT: 0, magnetT: 0,
      item: null, itemCount: 0, rollT: 0, rollShow: null, coins: 0, coinsTotal: 0,
      prog: -back, lastAlong: tr.N - back, lap: 0, lapTimes: [], lapStart: 0, finished: false, finishTime: 0, place: slot + 1,
      fallT: 0, respawnIdx: tr.N - back, wrongT: 0, offCourseT: 0, msg: null, msgT: 0,
      grapple: null, shake: 0, rocketCharge: 0, scale: e.boss ? 2 : 1,
      camA: p.a, ai_lane: (this.rng() - 0.5) * 0.8, ai_skill: 1, ai_itemT: 0, ai_driftT: 0, bossT: 4,
      hits: 0, turbos: 0,
    };
    if (r.ai) {
      const d = DIFFICULTIES[this.diff];
      r.ai_skill = d.ai * (0.95 + this.rng() * 0.08) * (e.boss ? 1.08 : 1);
    }
    if (this.mode === 'tt' && r.player != null) { r.item = 'boost'; r.itemCount = 3; }
    return r;
  }

  prepGhost(b64) {
    try {
      const bin = atob(b64);
      const a = new Int16Array(bin.length / 2);
      for (let i = 0; i < a.length; i++) a[i] = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8);
      return { data: a, n: a.length / 3, spr: this.players[0]?.spr };
    } catch { return null; }
  }

  sfx(name, arg) { if (!this.passive) audio.sfx(name, arg); }

  msg(r, text, color = '#ffffff', dur = 1.4) {
    if (r.player == null) return;
    r.msg = { text, color }; r.msgT = dur;
  }

  /* ================= main update ================= */

  update(dt, inputs) {
    this.t += dt;
    if (this.state === 'countdown') {
      const prev = Math.ceil(this.countdown - 0.6);
      this.countdown -= dt;
      const now = Math.ceil(this.countdown - 0.6);
      if (now !== prev && now >= 0 && now <= 3) this.sfx('count', now === 0);
      // rocket start: hold drift after "2"
      for (const r of this.players) {
        const inp = inputs[r.player];
        if (inp && inp.drift && this.countdown < 2.6) r.rocketCharge += dt; else if (inp && !inp.drift) r.rocketCharge = 0;
      }
      if (this.countdown <= 0.6) {
        this.state = 'race';
        for (const r of this.racers) {
          if (r.ai && this.rng() < 0.5 * r.ai_skill) this.applyBoost(r, 0.8, false);
          if (r.player != null && r.rocketCharge > 0.3 && r.rocketCharge < 2.4) { this.applyBoost(r, 1.1, true); this.msg(r, 'ROCKET START!', '#ffe95c'); }
          r.lapStart = 0;
        }
      }
      this.updateWorld(dt);
      return;
    }
    if (this.state !== 'done') this.time += dt;
    for (const r of this.racers) {
      let inp;
      if (r.player != null) inp = r.finished || r.autopilot ? this.aiInput(r, dt) : inputs[r.player] || { steer: 0, drift: false, brake: false };
      else inp = this.aiInput(r, dt);
      this.physics(r, inp, dt);
      this.updateRacer(r, dt);
    }
    this.collideKarts();
    this.updateWorld(dt);
    this.updatePositions();
    this.record(dt);
    this.checkEnd(dt);
  }

  checkEnd(dt) {
    if (this.state === 'done') return;
    if (this.mode === 'coindash') {
      if (this.time >= this.duration) { this.state = 'done'; this.sfx('finish'); }
      return;
    }
    const humans = this.players;
    if (humans.length && humans.every((r) => r.finished)) {
      this.endTimer = (this.endTimer ?? 2.5) - dt;
      if (this.endTimer <= 0) this.finalize();
    }
  }

  finalize() {
    // Place unfinished racers by progress, estimating their finish times.
    const rest = this.racers.filter((r) => !r.finished).sort((a, b) => b.prog - a.prog);
    let prev = this.finishOrder.length ? this.finishOrder[this.finishOrder.length - 1].finishTime : this.time;
    for (const r of rest) {
      const remain = this.laps * this.track.N - r.prog;
      r.finished = true;
      r.finishTime = Math.max(prev + 0.3, this.time + (remain * 4) / Math.max(80, r.stats.top * 0.85));
      prev = r.finishTime;
      this.finishOrder.push(r);
    }
    this.finishOrder.forEach((r, i) => (r.place = i + 1));
    this.state = 'done';
  }

  /* ================= physics ================= */

  physics(r, inp, dt) {
    const tr = this.track;
    const st = r.stats;
    const grounded = r.z <= 0.01 && r.fallT <= 0;
    let ter = grounded ? terrainAt(tr, r.x, r.y) : T.ROAD;

    if (r.fallT > 0) {
      r.fallT -= dt;
      r.z -= 60 * dt;
      r.speed *= 0.9;
      if (r.fallT <= 0) this.respawn(r);
      return;
    }
    if (grounded && ter === T.FALL && r.invT <= 0.5) { this.fall(r); return; }
    if (grounded && ter === T.FALL) ter = T.ROAD; // grace while respawning

    let steer = clamp(inp.steer, -1, 1);
    if (r.spinT > 0) steer = 0;

    // terrain speed factor
    let tf = 1;
    if (r.giantT <= 0 && grounded) {
      if (ter === T.OFF) tf = st.offroad ? 0.8 : 0.5;
      else if (ter === T.SHOULDER) tf = st.offroad ? 0.94 : 0.8;
      else if (ter === T.MUD) tf = st.offroad ? 0.75 : 0.42;
    }
    let max = st.top * tf * (1 + Math.min(r.coins, 10) * 0.005);
    if (r.giantT > 0) max *= 1.1;
    if (r.miniT > 0) max *= 0.94;
    if (r.frozenT > 0) max *= 0.45;
    if (r.slowT > 0) max *= 0.62;
    if (r.ai) max *= this.aiSpeedFactor(r);
    if (inp.coast) max *= inp.coast;
    if (r.boostT > 0 && !(inp.coast < 1)) max = Math.max(max, st.top * 1.38);
    if (grounded && ter === T.BOOST) { this.applyBoost(r, 1.2, r.player != null); }

    // throttle / brake
    const accel = st.accel * (r.miniT > 0 ? 1.3 : 1) * (r.boostT > 0 ? 3 : 1);
    if (r.spinT > 0) r.speed *= Math.pow(0.15, dt);
    else if (inp.brake) r.speed = Math.max(-45, r.speed - 260 * dt);
    else if (r.speed < max) r.speed = Math.min(max, r.speed + accel * dt * (1.25 - Math.max(0, r.speed) / max));
    else r.speed = Math.max(max, r.speed - 140 * dt);

    // drifting
    const canDrift = grounded && r.speed > 70 && r.spinT <= 0 && r.frozenT <= 0;
    if (inp.drift && !r.driftHeld && grounded && r.spinT <= 0) { r.hopT = 0.18; r.vz = 55; r.z = 0.5; }
    if (inp.drift && !r.drift && Math.abs(steer) > 0.3 && (canDrift || r.hopT > 0) && r.speed > 70) {
      r.drift = Math.sign(steer); r.driftCharge = 0;
    }
    if (r.drift && (!inp.drift || r.speed < 50 || r.spinT > 0)) {
      const tier = DRIFT_TIERS.filter((t) => r.driftCharge >= t).length;
      if (tier && r.spinT <= 0) {
        let dur = [0, 0.55, 0.95, 1.4][tier];
        if (r.char?.id === 'dj' && audio.beatCloseness() > 0.45) { dur *= 1.6; this.msg(r, 'ON BEAT!', '#ff4fb8'); this.sfx('beat'); }
        this.applyBoost(r, dur, false);
        if (r.player != null) this.sfx('mini-turbo', tier);
        r.turbos++;
      }
      r.drift = 0; r.driftCharge = 0;
    }
    r.driftHeld = inp.drift;
    r.hopT -= dt;

    let angVel;
    const spdF = clamp(Math.abs(r.speed) / 55, 0, 1) * (r.speed < 0 ? -1 : 1);
    if (r.drift) {
      const k = 0.62 + 0.48 * steer * r.drift;
      angVel = r.drift * k * st.turn * 1.18;
      const prevTier = DRIFT_TIERS.filter((t) => r.driftCharge >= t).length;
      r.driftCharge += dt * (1 + 0.7 * Math.max(0, steer * r.drift));
      const tier = DRIFT_TIERS.filter((t) => r.driftCharge >= t).length;
      if (tier > prevTier && r.player != null) this.sfx('spark', tier);
    } else {
      angVel = steer * st.turn * spdF * (r.boostT > 0 ? 0.85 : 1);
    }
    if (!grounded && r.air > 0.15) angVel = steer * st.turn * (r.gliding ? 0.9 : 0.5);
    r.angle = wrapAng(r.angle + angVel * dt);
    r.steer = steer;

    // grip
    let grip = 10;
    if (r.drift) grip = 3.2;
    if (grounded && ter === T.ICE && !st.ice) grip = 1.3;
    if (!grounded) grip = r.gliding ? 2.6 : 0.8; // gliders give real air control
    const fx = Math.cos(r.angle), fy = Math.sin(r.angle);
    const g = 1 - Math.exp(-grip * dt);
    r.vx += (fx * r.speed - r.vx) * g;
    r.vy += (fy * r.speed - r.vy) * g;
    if (grounded && ter === T.ICE && !st.ice) r.speed *= 1 - 0.05 * dt;

    // wind gusts (Sky Islands)
    for (const h of this.hazards) {
      if (h.kind !== 'wind') continue;
      const di = this.idxDist(r.respawnIdx, h.i);
      if (Math.abs(di) < 28) {
        const dir = Math.sin(this.t * 0.6 + h.phase) > 0 ? 1 : -1;
        const q = this.track.pts[h.i];
        const push = (r.giantT > 0 ? 15 : 45) / r.stats.mass;
        r.vx += -Math.sin(q.a) * dir * push * dt;
        r.vy += Math.cos(q.a) * dir * push * dt;
      }
    }

    r.x += r.vx * dt;
    r.y += r.vy * dt;
    r.x = clamp(r.x, -200, MAP + 200); r.y = clamp(r.y, -200, MAP + 200);

    // vertical
    if (r.z > 0 || r.vz > 0) {
      r.air += dt;
      let gr = GRAV;
      if (r.gliding) gr *= 0.55 / r.stats.glide;
      if (r.gliding && r.vz < -70) r.vz = -70;
      r.vz -= gr * dt;
      r.z += r.vz * dt;
      if (r.z <= 0) {
        r.z = 0; r.vz = 0;
        if (r.air > 0.5) {
          if (r.player != null) this.sfx('land');
          this.dust(r, 6, '#ffffff');
          if (r.trick) { this.applyBoost(r, 0.7, r.player != null); }
        }
        r.air = 0; r.gliding = false; r.trick = false;
      }
    } else if (grounded && ter === T.RAMP) {
      this.applyBoost(r, 0.6, false); // ramps are dash-jumps, so you always clear the gap
      r.vz = 125 + r.speed * 0.22; r.z = 0.5; r.air = 0;
      r.gliding = false; r.trick = false; r.bigJump = true;
      if (r.player != null) this.sfx('jump');
    }
    if (r.bigJump && r.air > 0.35 && r.z > 0) r.gliding = true;
    if (r.z <= 0) r.bigJump = false;
    if (r.air > 0.05 && r.bigJump && inp.drift && !r.trick) { r.trick = true; if (r.player != null) { this.sfx('spark', 3); this.msg(r, 'TRICK!', '#5ff0ff', 0.8); } }

    // particles
    if (r.drift && grounded) {
      const tier = DRIFT_TIERS.filter((t) => r.driftCharge >= t).length;
      if (tier) {
        const cols = this.sparkColors();
        for (const side of [-1, 1]) this.spawn(r.x - fx * 6 + -fy * side * 5, r.y - fy * 6 + fx * side * 5, 1, cols[tier - 1], 1.6 + tier * 0.4, 0.25, 30);
      } else if (this.rng() < 0.5) this.dust(r, 1, '#dddddd');
    }
    if (r.boostT > 0 && this.rng() < 0.8) this.spawn(r.x - fx * 9, r.y - fy * 9, 3, this.rng() < 0.5 ? '#ffd23b' : '#ff5a00', 2.2, 0.25, 20);
    if (grounded && (ter === T.OFF || ter === T.MUD) && r.speed > 40 && this.rng() < 0.4) this.dust(r, 1, ter === T.MUD ? '#5c3b1c' : this.track.world.off2);
  }

  sparkColors() {
    const cb = this.o.colorblind;
    if (cb && cb !== 'off') return ['#ffffff', '#ffd23b', '#3b6bff'];
    return ['#5ff0ff', '#ff9a2e', '#c65cff'];
  }

  applyBoost(r, dur, sound) {
    if (r.boostT < dur) r.boostT = dur;
    r.speed = Math.max(r.speed, r.stats.top * 1.15);
    if (sound) this.sfx('boost');
  }

  fall(r) {
    r.fallT = 1.1; r.drift = 0; r.boostT = 0; r.vz = 0;
    const kind = this.track.world.fall;
    if (r.player != null) {
      this.sfx(kind === 'water' ? 'splash' : 'fall');
      if (r.char) audio.say(r.char.voice.lines[2], r.char.voice.pitch);
    }
    const col = kind === 'lava' ? '#ff7a00' : kind === 'water' ? '#bfe8ff' : '#ffffff';
    for (let i = 0; i < 14; i++) this.spawn(r.x, r.y, 2, col, 2.5, 0.7, 70);
    r.coins = Math.max(0, r.coins - 2);
  }

  respawn(r) {
    let i = (r.respawnIdx - 4 + this.track.N) % this.track.N;
    // never drop a kart right before a jump: give it a run-up
    for (const f of this.track.feats) {
      if (f.type !== 'ramp' && f.type !== 'gap') continue;
      const d = this.idxDist(i, f.s);
      if (d >= -14 && d < 22) i = (f.s - 22 + this.track.N) % this.track.N;
    }
    let p = this.track.at(i, 0);
    // step forward until on solid ground (gaps)
    for (let k = 0; k < 40 && terrainAt(this.track, p.x, p.y) === T.FALL; k++) p = this.track.at(i - k * 2, 0);
    r.x = p.x; r.y = p.y; r.angle = p.a; r.camA = p.a;
    r.vx = r.vy = r.speed = 0; r.z = 18; r.vz = 0; r.invT = 2; r.spinT = 0;
    r.lastAlong = this.track.along[(p.y | 0) * MAP + (p.x | 0)] || i;
  }

  aiSpeedFactor(r) {
    // gentle rubber-banding toward the human players
    const lead = this.players.length ? Math.max(...this.players.map((p) => p.prog)) : r.prog;
    const gap = (r.prog - lead) * 4;
    let f = r.ai_skill;
    if (this.players.length && this.mode !== 'tt') {
      if (gap < -350) f *= 1.06; else if (gap > 300) f *= 0.92;
    }
    if (r.finished) f *= 0.9;
    return f;
  }

  aiInput(r, dt) {
    const tr = this.track;
    const risky = !!tr.world.fall;
    const idx = r.respawnIdx;
    let look = Math.floor((risky ? 5 : 7) + Math.abs(r.speed) * (risky ? 0.032 : 0.045));
    let lane = clamp(r.ai_lane + Math.sin(this.t * 0.3 + r.slot) * 0.15, -0.7, 0.7) * (risky ? 0.5 : 1);
    // stay central through gaps / bridges
    const f = tr.featAt((idx + look) % tr.N);
    if (f && (f.type === 'gap' || f.type === 'ramp' || f.type === 'bridge')) lane *= 0.2;
    // avoid mud / hazards loosely
    if (f && f.type === 'mud') lane = -f.side * 0.6;
    // Shorten the aim point until the straight line to it stays over solid road,
    // so CPUs don't cut hairpins across the void.
    let tgt = tr.at(idx + look, lane * tr.halfW);
    for (let tries = 0; tries < 6 && look > 3; tries++) {
      let bad = false;
      for (let s = 1; s <= 4 && !bad; s++) {
        const ty = terrainAt(tr, r.x + (tgt.x - r.x) * s / 4, r.y + (tgt.y - r.y) * s / 4);
        bad = ty === T.FALL || ty === T.OFF || ty === T.MUD;
      }
      if (!bad || r.z > 0) break;
      look -= 2; lane *= 0.5;
      tgt = tr.at(idx + look, lane * tr.halfW);
    }
    const want = Math.atan2(tgt.y - r.y, tgt.x - r.x);
    const d = angDiff(r.angle, want);
    let steer = clamp(d * 3, -1, 1);
    // dodge solid hazards and bombs in our path (skill-dependent)
    if (!r.stats.smash && r.giantT <= 0) {
      const fx = Math.cos(r.angle), fy = Math.sin(r.angle);
      const dodge = (ox, oy, w) => {
        const dx = ox - r.x, dy = oy - r.y;
        const fwd = dx * fx + dy * fy, lat = dx * -fy + dy * fx;
        if (fwd > 6 && fwd < 110 && Math.abs(lat) < w) steer -= Math.sign(lat || 1) * (1 - fwd / 130) * 1.6 * r.ai_skill;
      };
      for (const h of this.hazards) if (h.solid || (h.warn && h.kind !== 'wind')) dodge(h.x, h.y, h.warn ? 26 : 16);
      for (const b of this.bombs) if (b.owner !== r || b.t > 1) dodge(b.x, b.y, 15);
      steer = clamp(steer, -1, 1);
    }
    // ease off before sharp bends (only matters where you can fall off)
    // corner speed from the tightest curvature in the next ~100 units
    let kmax = 0;
    for (let j = 2; j < 26; j += 2) kmax = Math.max(kmax, tr.pts[(idx + j) % tr.N].k);
    const vCorner = (r.stats.turn * (risky ? 1.15 : 1.45)) / Math.max(kmax, 1e-4);
    const coast = clamp(vCorner / (r.stats.top * 1.05), risky ? 0.5 : 0.7, 1);
    // drift through long bends
    let drift = false;
    const driftOk = r.ai_skill > 0.85 && (!risky || (r.ai_skill > 0.97 && tr.halfW > 36));
    if (Math.abs(d) > 0.38 && r.speed > 110 && driftOk) r.ai_driftT += dt; else r.ai_driftT = Math.max(0, r.ai_driftT - dt * 2);
    if (r.drift) drift = Math.abs(d) > 0.12 || r.driftCharge < 1;
    else if (r.ai_driftT > 0.25) drift = true;
    if (r.drift && Math.sign(d) !== r.drift && Math.abs(d) > 0.3) drift = false;
    // items
    if (r.item && r.rollT <= 0) {
      r.ai_itemT -= dt;
      if (r.ai_itemT <= 0) this.aiUseItem(r);
    }
    if (r.boss) this.bossAttack(r, dt);
    return { steer, drift, brake: false, coast };
  }

  aiUseItem(r) {
    const it = r.item;
    const ahead = this.racers.find((o) => o.place === r.place - 1);
    const behind = this.racers.find((o) => o.place === r.place + 1);
    const near = (o, d) => o && Math.hypot(o.x - r.x, o.y - r.y) < d;
    let use = false;
    switch (it) {
      case 'missile': case 'pasta': use = !!ahead && near(ahead, 420); break;
      case 'bomb': use = (behind && near(behind, 220)) || this.rng() < 0.3; break;
      case 'freeze': use = this.racers.some((o) => o !== r && near(o, 200)); break;
      case 'boost': use = Math.abs(r.steer) < 0.3; break;
      case 'shield': use = true; break;
      default: use = true;
    }
    if (use) this.useItem(r); else r.ai_itemT = 0.5 + this.rng();
  }

  bossAttack(r, dt) {
    if (this.state !== 'race') return;
    r.bossT -= dt;
    if (r.bossT > 0) return;
    const target = this.players[0];
    if (!target || target.finished) return;
    const dist = Math.hypot(target.x - r.x, target.y - r.y);
    if (dist > 320) { r.bossT = 1; return; } // only fight when you're close
    r.bossT = [10, 8, 6][this.diff] + this.rng() * 2;
    const atk = r.boss.attack;
    const playerAhead = target.prog > r.prog;
    if (atk === 'missile' && playerAhead) this.fireMissile(r, target);
    else if (atk === 'freeze' && dist < 220) this.useFreeze(r);
    else if (!playerAhead) {
      const lanes = [[0], [-1, 1], [-1, 0, 1]][this.diff];
      for (const k of lanes) this.dropBomb(r, k * 16);
    } else r.bossT = 2;
  }

  idxDist(a, b) {
    const N = this.track.N;
    let d = b - a;
    if (d > N / 2) d -= N; if (d < -N / 2) d += N;
    return d;
  }

  /* ================= per-racer upkeep ================= */

  updateRacer(r, dt) {
    const tr = this.track;
    for (const k of ['boostT', 'spinT', 'invT', 'shieldT', 'giantT', 'miniT', 'frozenT', 'slowT', 'magnetT', 'msgT', 'shake']) if (r[k] > 0) r[k] = Math.max(0, r[k] - dt);
    if (r.spinT > 0) r.spinA += dt * 14; else r.spinA = 0;
    r.scale = lerp(r.scale, (r.boss ? 2 : 1) * (r.giantT > 0 ? 1.8 : r.miniT > 0 ? 0.55 : 1), 1 - Math.exp(-8 * dt));

    // item roulette
    if (r.rollT > 0) {
      r.rollT -= dt;
      if (r.player != null && Math.floor(r.rollT * 14) !== Math.floor((r.rollT + dt) * 14)) this.sfx('tick');
      if (r.rollT <= 0) {
        r.item = r.rollPick; r.itemCount = 1; r.rollPick = null;
        r.ai_itemT = 0.8 + this.rng() * 3;
        if (r.player != null) this.sfx('got');
      }
    }

    // progress tracking
    const xi = r.x | 0, yi = r.y | 0;
    if (xi >= 0 && yi >= 0 && xi < MAP && yi < MAP && r.fallT <= 0) {
      const k = yi * MAP + xi;
      const idx = tr.idx[k];
      if (idx !== 65535) {
        const al = tr.along[k];
        let d = al - r.lastAlong;
        if (d > tr.N / 2) d -= tr.N;
        if (d < -tr.N / 2) d += tr.N;
        if (d > -20 && d < 40) {
          const before = Math.floor(r.prog / tr.N);
          r.prog += d; r.lastAlong = al;
          if (terrainAt(tr, r.x, r.y) !== T.FALL && Math.abs(tr.sd[k]) < tr.halfW + tr.curbW + tr.shoulderW) r.respawnIdx = idx;
          const after = Math.floor(r.prog / tr.N);
          if (after > before && after >= 1 && !r.finished) this.lapDone(r, after);
          r.offCourseT = 0;
        } else r.offCourseT += dt;
        // wrong way
        const ta = tr.pts[idx].a;
        if (Math.abs(angDiff(ta, r.angle)) > 2.0 && r.speed > 30 && r.player != null) { r.wrongT += dt; if (r.wrongT > 1.2) this.msg(r, 'WRONG WAY!', '#ff3b3b', 0.3); } else r.wrongT = 0;
      } else r.offCourseT += dt;
    }
    if (r.offCourseT > 4) { r.offCourseT = 0; this.fall(r); }

    // pickups
    const rad = 7 * r.scale;
    if (r.fallT <= 0) {
      for (const b of this.boxes) {
        if (b.t > 0 || r.z > 14) continue;
        if (Math.abs(b.x - r.x) < rad + 6 && Math.abs(b.y - r.y) < rad + 6) {
          b.t = 3;
          for (let i = 0; i < 6; i++) this.spawn(b.x, b.y, 6, ['#ff3b3b', '#ffe93b', '#3bb6ff', '#4cd94c'][i % 4], 2, 0.5, 50);
          if (!r.item && r.rollT <= 0) { r.rollT = r.ai ? 0.6 : 1.1; r.rollPick = this.pickItem(r); if (r.player != null) this.sfx('box'); }
        }
      }
      const mag = r.magnetT > 0 ? 95 : 0;
      for (const c of this.coins) {
        if (c.taken) continue;
        const dx = c.x - r.x, dy = c.y - r.y;
        const d2 = dx * dx + dy * dy;
        if (mag && d2 < mag * mag) { c.x -= dx * 6 * dt; c.y -= dy * 6 * dt; }
        if (d2 < (rad + 5) ** 2 && r.z < 14) {
          c.taken = true; c.t = this.mode === 'coindash' ? 14 : 9;
          this.gainCoins(r, 1);
        }
      }
      if (this.star && !this.star.taken && r.player != null && Math.hypot(this.star.x - r.x, this.star.y - r.y) < rad + 8) {
        this.star.taken = true; r.gotStar = true;
        this.sfx('star'); this.msg(r, 'STAR COIN!', '#ffe95c', 2);
        for (let i = 0; i < 20; i++) this.spawn(this.star.x, this.star.y, 8, '#ffe95c', 2.5, 0.8, 70);
      }
    }

    // Captain Whiskers grapple: latch onto a close rival ahead and get reeled in
    if (r.char?.id === 'whiskers' && this.state === 'race' && r.spinT <= 0) {
      const fx = Math.cos(r.angle), fy = Math.sin(r.angle);
      let best = null, bd = 1e9;
      for (const o of this.racers) {
        if (o === r) continue;
        const dx = o.x - r.x, dy = o.y - r.y;
        const fwd = dx * fx + dy * fy, d = Math.hypot(dx, dy);
        if (fwd > 20 && d < 90 && Math.abs(dx * -fy + dy * fx) < 22 && d < bd) { best = o; bd = d; }
      }
      r.grapple = best;
      if (best) r.speed = Math.min(r.speed + 55 * dt, r.stats.top * 1.12);
    }

    // sim of player messages
    if (r.player != null && r.msgT <= 0) r.msg = null;
  }

  gainCoins(r, n) {
    r.coins = Math.min(10, r.coins + n);
    r.coinsTotal += n;
    if (r.player != null) this.sfx('coin');
    this.spawn(r.x, r.y, 10, '#ffe95c', 1.6, 0.4, 30);
  }

  lapDone(r, lapsDone) {
    const lt = this.time - r.lapStart;
    r.lapTimes.push(lt); r.lapStart = this.time;
    if (lapsDone >= this.laps) {
      r.finished = true; r.finishTime = this.time;
      this.finishOrder.push(r);
      r.place = this.finishOrder.length;
      if (r.player != null) {
        this.sfx(r.place <= 3 || this.mode === 'tt' ? 'finish' : 'lose');
        this.msg(r, 'FINISH!', '#ffffff', 3);
        if (r.char && r.place <= 3) audio.say(r.char.voice.lines[0], r.char.voice.pitch);
      }
      return;
    }
    if (r.player != null) {
      if (lapsDone === this.laps - 1) { this.msg(r, 'FINAL LAP!', '#ffe95c', 2); this.sfx('lap'); }
      else { this.msg(r, `LAP ${lapsDone + 1}`, '#ffffff', 1.2); this.sfx('lap'); }
    }
  }

  updatePositions() {
    if (this.mode === 'tt' || this.mode === 'coindash') { this.racers.forEach((r) => (r.place = 1)); return; }
    const active = this.racers.filter((r) => !r.finished).sort((a, b) => b.prog - a.prog);
    const n = this.finishOrder.length;
    active.forEach((r, i) => (r.place = n + i + 1));
  }

  /* ================= items ================= */

  pickItem(r) {
    if (this.mode === 'coindash') return ['magnet', 'boost', 'coins'][Math.floor(this.rng() * 3)];
    const n = this.racers.length;
    const bucket = n <= 2 ? (r.place === 1 ? 0 : 2) : r.place <= Math.ceil(n * 0.25) ? 0 : r.place <= Math.ceil(n * 0.65) ? 1 : 2;
    const table = ITEM_ODDS[bucket];
    let total = 0;
    for (const k in table) total += table[k];
    let x = this.rng() * total, pick = 'coins';
    for (const k in table) { x -= table[k]; if (x <= 0) { pick = k; break; } }
    if (r.char?.id === 'marco' && ['missile', 'bomb', 'coins'].includes(pick) && this.rng() < 0.55) pick = 'pasta';
    return pick;
  }

  useItem(r) {
    if (!r.item || r.rollT > 0 || this.state !== 'race' || r.fallT > 0) return;
    const it = r.item;
    r.itemCount--;
    if (r.itemCount <= 0) { r.item = null; r.itemCount = 0; }
    const pl = r.player != null;
    switch (it) {
      case 'boost': this.applyBoost(r, 1.6, true); if (pl && r.char) audio.say('Whoosh!', r.char.voice.pitch); break;
      case 'coins': this.gainCoins(r, 3); break;
      case 'shield': r.shieldT = 14; if (pl) this.sfx('shield'); break;
      case 'missile': this.fireMissile(r, this.racers.find((o) => o.place === r.place - 1) || null); break;
      case 'pasta': this.firePasta(r); break;
      case 'bomb': this.dropBomb(r, 0); break;
      case 'freeze': this.useFreeze(r); break;
      case 'giant': r.giantT = 7; r.miniT = 0; this.sfx('giant'); if (pl && r.char) audio.say(r.char.voice.lines[1], r.char.voice.pitch * 0.7); break;
      case 'mini': r.miniT = 7; r.giantT = 0; this.sfx('mini'); break;
      case 'lightning':
        this.sfx('lightning');
        this.flash = 0.35;
        for (const o of this.racers) if (o !== r && !this.blocks(o)) { o.slowT = 4; o.spinT = Math.max(o.spinT, 0.6); o.drift = 0; if (o.item && o.rollT <= 0 && this.rng() < 0.5) { o.item = null; } }
        r.hits++;
        break;
      case 'magnet': r.magnetT = 8; this.sfx('magnet'); break;
    }
    if (it !== 'boost' && pl) this.sfx('use');
  }

  blocks(o) {
    if (o.giantT > 0 || o.invT > 0) return true;
    if (o.shieldT > 0) { o.shieldT = 0; this.sfx('shield'); return true; }
    return false;
  }

  fireMissile(r, target) {
    const fx = Math.cos(r.angle), fy = Math.sin(r.angle);
    this.projectiles.push({ type: 'missile', x: r.x + fx * 12, y: r.y + fy * 12, a: r.angle, speed: Math.max(260, r.speed + 120), owner: r, target, life: 7, idx: r.respawnIdx });
    this.sfx('missile');
  }

  firePasta(r) {
    const fx = Math.cos(r.angle), fy = Math.sin(r.angle);
    for (const off of [-0.08, 0.08]) this.projectiles.push({ type: 'pasta', x: r.x + fx * 12, y: r.y + fy * 12, a: r.angle + off, speed: Math.max(300, r.speed + 150), owner: r, life: 2.2 });
    if (r.player != null && r.char) audio.say(r.char.voice.lines[1], r.char.voice.pitch);
  }

  dropBomb(r, lat) {
    const fx = Math.cos(r.angle), fy = Math.sin(r.angle);
    this.bombs.push({ x: r.x - fx * 14 * r.scale - fy * lat, y: r.y - fy * 14 * r.scale + fx * lat, t: 0, owner: r });
  }

  useFreeze(r) {
    this.sfx('freeze');
    for (const o of this.racers) {
      if (o === r) continue;
      if (Math.hypot(o.x - r.x, o.y - r.y) < 220 && !this.blocks(o)) { o.frozenT = 2.4; o.drift = 0; r.hits++; }
    }
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * TAU;
      this.particles.push({ x: r.x, y: r.y, z: 4, vx: Math.cos(a) * 160, vy: Math.sin(a) * 160, vz: 0, life: 0.7, max: 0.7, color: '#bdf2ff', size: 3, grav: 0 });
    }
  }

  hit(o, by, kind = 'spin') {
    if (this.passive || this.blocks(o)) return false;
    o.spinT = kind === 'bump' ? 0.6 : 1.1;
    o.drift = 0; o.boostT = 0;
    o.speed *= kind === 'bump' ? 0.6 : 0.25;
    o.coins = Math.max(0, o.coins - (kind === 'bump' ? 1 : 2));
    o.shake = 0.4;
    if (o.player != null) {
      this.sfx('hit');
      if (o.char) audio.say(o.char.voice.lines[2], o.char.voice.pitch);
      if (navigator.vibrate && this.o.vibrate) navigator.vibrate(60);
    }
    if (by && by !== o) by.hits++;
    for (let i = 0; i < 8; i++) this.spawn(o.x, o.y, 6, '#ffe95c', 2, 0.5, 60);
    return true;
  }

  explode(x, y, owner) {
    this.sfx('explode');
    for (let i = 0; i < 26; i++) this.spawn(x, y, 4, ['#ffd23b', '#ff5a00', '#ffffff', '#555555'][i % 4], 3.5, 0.8, 110);
    for (const o of this.racers) if (Math.hypot(o.x - x, o.y - y) < 30 + 6 * o.scale && o.z < 20) this.hit(o, owner);
  }

  /* ================= world objects ================= */

  updateWorld(dt) {
    const tr = this.track;
    for (const b of this.boxes) if (b.t > 0) b.t -= dt;
    for (const c of this.coins) if (c.taken && (c.t -= dt) <= 0) c.taken = false;
    if (this.flash > 0) this.flash -= dt;

    // projectiles
    for (const p of this.projectiles) {
      p.life -= dt;
      if (p.type === 'missile') {
        const tgt = p.target && !p.target.finished ? p.target : null;
        let want;
        if (tgt && Math.hypot(tgt.x - p.x, tgt.y - p.y) < 160) want = Math.atan2(tgt.y - p.y, tgt.x - p.x);
        else {
          const xi = p.x | 0, yi = p.y | 0;
          if (xi >= 0 && yi >= 0 && xi < MAP && yi < MAP && tr.idx[yi * MAP + xi] !== 65535) p.idx = tr.idx[yi * MAP + xi];
          const q = tr.at(p.idx + 12, 0);
          want = Math.atan2(q.y - p.y, q.x - p.x);
        }
        p.a += clamp(angDiff(p.a, want), -5 * dt, 5 * dt);
        if (this.rng() < 0.7) this.spawn(p.x, p.y, 5, '#dddddd', 2, 0.4, 10);
      }
      p.x += Math.cos(p.a) * p.speed * dt;
      p.y += Math.sin(p.a) * p.speed * dt;
      for (const o of this.racers) {
        if (o === p.owner && p.life > (p.type === 'missile' ? 6.6 : 1.9)) continue;
        if (o.fallT > 0) continue;
        const rad = 6 + 6 * o.scale;
        if (Math.hypot(o.x - p.x, o.y - p.y) < rad && o.z < 16) {
          if (o.miniT > 0 && this.rng() < 0.5) continue; // mini racers dodge
          if (p.type === 'missile') this.explode(p.x, p.y, p.owner); else this.hit(o, p.owner);
          p.life = 0;
          break;
        }
      }
      if (p.type === 'pasta' && terrainAt(tr, p.x, p.y) === T.OFF && this.rng() < 0.1) p.life = 0;
    }
    this.projectiles = this.projectiles.filter((p) => p.life > 0);

    // bombs
    for (const b of this.bombs) {
      b.t += dt;
      if (b.t > 18) { b.dead = true; continue; }
      if (b.t < 0.35) continue;
      for (const o of this.racers) {
        if (o.fallT > 0 || o.z > 14) continue;
        if (Math.hypot(o.x - b.x, o.y - b.y) < 8 + 6 * o.scale) { this.explode(b.x, b.y, b.owner); b.dead = true; break; }
      }
    }
    this.bombs = this.bombs.filter((b) => !b.dead);

    this.updateHazards(dt);

    // particles
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vz -= (p.grav ?? 200) * dt;
      if (p.z < 0) { p.z = 0; p.vz *= -0.3; p.vx *= 0.7; p.vy *= 0.7; }
      p.alpha = Math.min(1, p.life / p.max * 2);
    }
    if (this.particles.length > 380) this.particles.splice(0, this.particles.length - 380);
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  updateHazards(dt) {
    const tr = this.track;
    for (const h of this.hazards) {
      const q = tr.pts[h.i];
      const t = this.t + h.phase;
      h.hidden = Math.max(0, h.hidden - dt);
      switch (h.kind) {
        case 'penguin': case 'cow': case 'animal': {
          const speed = h.kind === 'cow' ? 0.25 : h.kind === 'animal' ? 0.7 : 0.45;
          const tri = (2 / Math.PI) * Math.asin(Math.sin(t * speed));
          h.lat = tri * tr.halfW * (h.kind === 'animal' ? 1.3 : 0.85);
          const p = tr.at(h.i, h.lat);
          h.x = p.x; h.y = p.y; h.z = h.kind === 'penguin' ? Math.abs(Math.sin(t * 8)) * 2 : 0;
          h.flip = Math.cos(t * speed) < 0;
          h.solid = !h.hidden;
          break;
        }
        case 'car': {
          h.prog = (h.prog ?? h.i) + (85 / 4) * dt;
          const lane = (h.seed < 0.5 ? -0.35 : 0.35) * tr.halfW;
          const p = tr.at(Math.floor(h.prog), lane);
          h.x = p.x; h.y = p.y; h.z = 2 + Math.sin(t * 3); h.a = p.a; h.solid = !h.hidden;
          break;
        }
        case 'rock': case 'meteor': case 'cannon': {
          const period = h.kind === 'cannon' ? 4.2 : 5.5;
          const cyc = Math.floor(t / period), ph = t - cyc * period;
          if (cyc !== h.cycle) {
            h.cycle = cyc;
            const rr = mulberry32(cyc * 977 + h.id * 31);
            const p = tr.at(h.i + Math.floor((rr() - 0.5) * 30), (rr() - 0.5) * tr.halfW * 1.4);
            h.x = p.x; h.y = p.y; h.landed = false; h.hidden = 0;
          }
          h.warn = ph < 1.3;
          h.z = ph < 1.3 ? 240 * (1 - ph / 1.3) + 0 : 0;
          if (ph < 0.2) h.z = 260;
          if (!h.landed && ph >= 1.3) {
            h.landed = true;
            if (h.kind === 'cannon') { this.sfx('splash'); for (let i = 0; i < 10; i++) this.spawn(h.x, h.y, 2, '#bfe8ff', 2.5, 0.6, 80); }
            else { for (let i = 0; i < 10; i++) this.spawn(h.x, h.y, 2, h.kind === 'meteor' ? '#ffd23b' : '#8a766c', 2.5, 0.6, 80); }
            for (const o of this.racers) if (Math.hypot(o.x - h.x, o.y - h.y) < 20 + 5 * o.scale && o.z < 10) {
              if (o.stats.smash && h.kind === 'rock') continue;
              this.hit(o, null);
            }
          }
          h.solid = h.kind === 'rock' && h.landed && ph < 4.2 && !h.hidden;
          h.visible = h.kind === 'rock' ? ph < 4.2 && !h.hidden : ph < 1.4;
          break;
        }
        case 'wind': {
          const p = tr.at(h.i, 0); h.x = p.x; h.y = p.y;
          break;
        }
      }
      if (h.solid) {
        for (const o of this.racers) {
          if (o.fallT > 0 || o.z > 8) continue;
          if (Math.hypot(o.x - h.x, o.y - h.y) < 8 + 5 * o.scale) {
            if (o.stats.smash || o.giantT > 0) {
              h.hidden = 3;
              this.sfx('bump');
              for (let i = 0; i < 8; i++) this.spawn(h.x, h.y, 4, '#ffffff', 2, 0.5, 70);
              if (o.player != null) this.msg(o, 'SMASH!', '#ff9a2e', 0.8);
            } else if (o.spinT <= 0) {
              this.hit(o, null, 'bump');
              h.hidden = h.kind === 'car' ? 0 : 2;
            }
          }
        }
      }
    }
  }

  collideKarts() {
    const rs = this.racers;
    for (let i = 0; i < rs.length; i++)
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i], b = rs[j];
        if (a.fallT > 0 || b.fallT > 0 || Math.abs(a.z - b.z) > 10) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy), min = 6 * a.scale + 6 * b.scale;
        if (d >= min || d < 0.001) continue;
        const nx = dx / d, ny = dy / d;
        const ma = a.stats.mass * a.scale * a.scale, mb = b.stats.mass * b.scale * b.scale;
        const overlap = min - d;
        a.x -= nx * overlap * (mb / (ma + mb)); a.y -= ny * overlap * (mb / (ma + mb));
        b.x += nx * overlap * (ma / (ma + mb)); b.y += ny * overlap * (ma / (ma + mb));
        const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rel < 0) {
          const imp = (-1.4 * rel) / (1 / ma + 1 / mb);
          a.vx -= (imp / ma) * nx; a.vy -= (imp / ma) * ny;
          b.vx += (imp / mb) * nx; b.vy += (imp / mb) * ny;
          if ((a.player != null || b.player != null) && Math.abs(rel) > 30) this.sfx('bump');
        }
        if (a.giantT > 0 && b.giantT <= 0) this.hit(b, a);
        if (b.giantT > 0 && a.giantT <= 0) this.hit(a, b);
      }
  }

  spawn(x, y, z, color, size, life, spd) {
    const a = this.rng() * TAU, s = this.rng() * spd;
    this.particles.push({ x, y, z, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 20 + this.rng() * spd, life, max: life, color, size });
  }

  dust(r, n, color) {
    for (let i = 0; i < n; i++) this.spawn(r.x - Math.cos(r.angle) * 7, r.y - Math.sin(r.angle) * 7, 1, color, 2.2, 0.4, 25);
  }

  /* ================= recording (ghost + replay) ================= */

  record(dt) {
    this.recT += dt;
    if (this.recT < 0.05) return;
    this.recT -= 0.05;
    if (this.state === 'done' || this.recording.length > 20 * 60 * 6) return;
    const frame = [];
    for (const r of this.racers) frame.push(Math.round(r.x * 16), Math.round(r.y * 16), Math.round(wrapAng(r.angle + r.spinA) * 1000), Math.round(r.z * 8) + (r.boostT > 0 ? 4096 : 0));
    this.recording.push(frame);
  }

  ghostData(racer) {
    const i = this.racers.indexOf(racer);
    const arr = new Int16Array(this.recording.length * 3);
    this.recording.forEach((f, k) => { arr[k * 3] = f[i * 4]; arr[k * 3 + 1] = f[i * 4 + 1]; arr[k * 3 + 2] = f[i * 4 + 2]; });
    return int16ToB64(arr);
  }

  replayData() {
    const n = this.racers.length;
    const arr = new Int16Array(this.recording.length * n * 4);
    this.recording.forEach((f, k) => arr.set(f, k * n * 4));
    return {
      track: [this.track.worldIdx, this.track.kind],
      racers: this.racers.map((r) => ({ cfg: r.cfg, name: r.name, boss: !!r.boss, player: r.player })),
      frames: this.recording.length,
      data: int16ToB64(arr),
    };
  }

  ghostAt(time) {
    const g = this.ghost;
    if (!g || !g.n) return null;
    const f = clamp(time / 0.05, 0, g.n - 1.001);
    const i = Math.floor(f), t = f - i;
    const a = g.data;
    const j = Math.min(i + 1, g.n - 1);
    return {
      x: lerp(a[i * 3], a[j * 3], t) / 16, y: lerp(a[i * 3 + 1], a[j * 3 + 1], t) / 16,
      angle: a[i * 3 + 2] / 1000 + angDiff(a[i * 3 + 2] / 1000, a[j * 3 + 2] / 1000) * t,
    };
  }

  /* ================= view helpers ================= */

  camera(r, dt, photo) {
    const target = r.angle + (r.drift ? r.drift * 0.25 : 0);
    if (r.fallT <= 0) r.camA += angDiff(r.camA, target) * (1 - Math.exp(-(r.drift ? 4 : 6) * dt));
    const a = r.camA + (photo ? photo.yaw : 0);
    const dist = (photo ? photo.dist : 50) * (0.75 + r.scale * 0.25);
    const h = (photo ? photo.h : 21) * (0.8 + r.scale * 0.2) + r.z * 0.5;
    const sh = r.shake > 0 ? (Math.random() - 0.5) * r.shake * 8 : 0;
    const storm = this.track.world.ambient === 'snow' ? 0.5 + 0.5 * Math.sin(this.t * 0.15) : 1;
    return { x: r.x - Math.cos(a) * dist, y: r.y - Math.sin(a) * dist, angle: a + sh * 0.01, h, pitch: sh, storm };
  }

  sprites(cam, viewer) {
    const A = this.assets;
    const out = [];
    const t = this.t;
    for (const r of this.racers) {
      const visA = r.angle + r.spinA + (r.drift ? r.drift * 0.38 : 0) + r.steer * 0.12;
      const rel = wrapAng(visA - cam.angle);
      const frame = Math.round((rel / TAU) * KART_FRAMES) % KART_FRAMES;
      const bob = r.z <= 0 && r.speed > 30 && terrainAt(this.track, r.x, r.y) === T.OFF ? (Math.sin(t * 40 + r.slot) > 0 ? 0.6 : 0) : 0;
      const flash = r.invT > 0 && Math.floor(t * 16) % 2 === 0;
      const z = r.fallT > 0 ? r.z : r.z + bob;
      out.push({
        x: r.x, y: r.y, z, img: r.spr.frames[frame], worldH: KART_H * r.scale,
        ax: r.spr.anchorX / r.spr.size, ay: r.spr.anchorY / r.spr.size,
        shadow: r.z > 1 ? 12 * r.scale : 0, alpha: flash ? 0.4 : r.fallT > 0 ? Math.max(0, r.fallT) : null,
        tint: r.frozenT > 0 ? '#9fe8ff' : r.slowT > 0 && Math.floor(t * 10) % 2 ? '#ffe95c' : r.boostT > 0 && Math.floor(t * 20) % 2 && r.giantT <= 0 ? '#ffffff' : null,
        tintA: r.frozenT > 0 ? 0.55 : 0.3,
        bubble: r.shieldT > 0 ? '#5ff0ff' : null,
        rope: r.grapple ? { x: r.grapple.x, y: r.grapple.y } : null,
        label: viewer != null && r.player != null && r.player !== viewer, labelColor: r.player === 0 ? '#ff3b3b' : '#3bb6ff',
      });
      if (r.gliding) {
        if (!r.gliderSpr) { const g = GLIDERS.find((x) => x.id === r.cfg.glider) || GLIDERS[0]; r.gliderSpr = gliderSprite(g.color); }
        out.push({ x: r.x, y: r.y, z: z + 20 * r.scale, img: r.gliderSpr.c, worldH: r.gliderSpr.worldH * r.scale });
      }
    }
    if (this.ghost && this.state !== 'countdown') {
      const g = this.ghostAt(this.time);
      if (g) {
        const rel = wrapAng(g.angle - cam.angle);
        const frame = Math.round((rel / TAU) * KART_FRAMES) % KART_FRAMES;
        out.push({ x: g.x, y: g.y, z: 0, img: this.ghost.spr.frames[frame], worldH: KART_H, ax: 0.5, ay: this.ghost.spr.anchorY / this.ghost.spr.size, alpha: 0.45, tint: '#ffffff', tintA: 0.5 });
      }
    }
    const boxF = Math.floor(t * 8) % A.itemBox.length;
    for (const b of this.boxes) if (b.t <= 0) out.push({ x: b.x, y: b.y, z: 4 + Math.sin(t * 3 + b.x) * 1.5, img: A.itemBox[boxF].c, worldH: A.itemBox[0].worldH, ay: 0.5, shadow: 8 });
    const coinF = Math.floor(t * 8) % A.coin.length;
    for (const c of this.coins) if (!c.taken) out.push({ x: c.x, y: c.y, z: 3, img: A.coin[coinF].c, worldH: A.coin[0].worldH, ay: 0.5 });
    if (this.star && !this.star.taken) out.push({ x: this.star.x, y: this.star.y, z: 5 + Math.sin(t * 2) * 2, img: A.starCoin.c, worldH: A.starCoin.worldH, ay: 0.5, alpha: this.o.starOwned ? 0.45 : null });
    for (const d of this.track.decor) {
      const set = A.decor[d.kind];
      if (!set) continue;
      const s = set[d.v % set.length];
      out.push({ x: d.x, y: d.y, z: d.z, img: s.c, worldH: s.worldH });
    }
    for (const h of this.hazards) {
      const hs = A.hazard[h.kind];
      if (!hs) continue;
      if (h.kind === 'wind') {
        for (let k = 0; k < 3; k++) {
          const dir = Math.sin(this.t * 0.6 + h.phase) > 0 ? 1 : -1;
          const p = this.track.at(h.i + k * 8 - 8, (((t * 60 * dir + k * 40) % 120) + 120) % 120 - 60);
          out.push({ x: p.x, y: p.y, z: 8 + k * 4, img: hs[0].c, worldH: hs[0].worldH, alpha: 0.6 });
        }
        continue;
      }
      if (h.hidden > 0) continue;
      if (['rock', 'meteor', 'cannon'].includes(h.kind)) {
        if (!h.visible) continue;
        if (h.warn) this.particlesWarn = true;
        out.push({ x: h.x, y: h.y, z: h.z, img: hs[0].c, worldH: hs[0].worldH * (h.kind === 'rock' ? 1.4 : 1), shadow: 16 });
        continue;
      }
      const fr = hs[Math.floor(t * 6) % hs.length];
      out.push({ x: h.x, y: h.y, z: h.z || 0, img: fr.c, worldH: fr.worldH, flipX: h.flip });
    }
    // ambient critters
    if (this.track.world.ambient === 'butterflies' || this.track.world.ambient === 'gulls') {
      const hs = A.hazard[this.track.world.ambient === 'gulls' ? 'gull' : 'butterfly'];
      for (let k = 0; k < 10; k++) {
        const p = this.track.at(Math.floor(k * this.track.N / 10 + Math.sin(t * 0.2 + k) * 10), Math.sin(t * 0.7 + k * 2) * this.track.halfW * 1.3);
        out.push({ x: p.x, y: p.y, z: 10 + Math.sin(t * 2 + k) * 4 + (hs === A.hazard.gull ? 25 : 0), img: hs[Math.floor(t * 8 + k) % 2].c, worldH: hs[0].worldH });
      }
    }
    for (const p of this.projectiles) {
      const img = p.type === 'missile' ? A.proj.missile : A.proj.pasta;
      out.push({ x: p.x, y: p.y, z: 4, img: img.c, worldH: img.worldH, shadow: 6 });
    }
    for (const b of this.bombs) {
      const fr = A.proj.bomb[Math.floor(t * (b.t > 15 ? 12 : 4)) % 2];
      out.push({ x: b.x, y: b.y, z: 0, img: fr.c, worldH: fr.worldH });
    }
    return out;
  }

  // Ground markers rendered as particles (cannon / meteor / rock warnings).
  markers() {
    const out = [];
    for (const h of this.hazards) {
      if (!h.warn || !['rock', 'meteor', 'cannon'].includes(h.kind)) continue;
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * TAU + this.t * 2;
        const col = this.o.colorblind && this.o.colorblind !== 'off' ? '#ffffff' : '#ff3b3b';
        out.push({ x: h.x + Math.cos(a) * 18, y: h.y + Math.sin(a) * 18, z: 0.5, size: 2.4, color: Math.floor(this.t * 8) % 2 ? col : '#ffe95c' });
      }
    }
    return out;
  }
}

export function int16ToB64(arr) {
  const u8 = new Uint8Array(arr.buffer);
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

export function b64ToInt16(b64) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Int16Array(u8.buffer);
}
