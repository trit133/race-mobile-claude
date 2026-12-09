// Boot, main loop, and game-session flow (Grand Prix, Time Trial, Versus, Coin Dash, Boss Rush).
import { Renderer } from './renderer.js';
import { buildTrack } from './track.js';
import { Race, b64ToInt16 } from './race.js';
import { hud, drawText } from './hud.js';
import { input } from './input.js';
import { audio } from './audio.js';
import { save } from './save.js';
import { ui } from './ui.js';
import { WORLDS, CHARACTERS, CHASSIS, WHEELS, GLIDERS, PAINTS, BOSSES, GP_POINTS, PLACE_COINS, trackInfo } from './data.js';
import { makeCanvas, mulberry32, lerp, TAU, angDiff } from './util.js';

const STEP = 1 / 60;
const QUALITY_H = { high: 216, auto: 180, low: 132 };

class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.renderer = new Renderer(this.canvas);
    this.scene = 'boot';
    this.race = null;
    this.session = null;
    this.paused = false;
    this.acc = 0;
    this.last = performance.now();
    this.trackCache = new Map();
    this.perf = { sum: 0, n: 0, t: 0 };
    this.resH = 180;
    this.photo = null;
    this.replay = null;
  }

  boot() {
    save.load();
    this.applySettings();
    input.onPause = () => { if (this.scene === 'race' && this.race?.state !== 'done') this.pause(); };
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { if (this.scene === 'race' && this.race?.state !== 'done') this.pause(); audio.ctx?.suspend(); }
      else audio.ctx?.resume();
    });
    this.resize();
    ui.init(this);
    this.startAttract();
    ui.show('title');
    requestAnimationFrame((t) => this.frame(t));
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  applySettings() {
    const s = save.s;
    document.documentElement.style.setProperty('--ui', s.uiScale);
    audio.setVolumes(s.music, s.sfx, s.voices);
    input.tiltOn = s.control === 'tilt';
    input.tiltSens = s.tiltSens;
    input.invertTilt = s.invertTilt;
    input.vibrate = s.vibrate;
    const h = QUALITY_H[s.quality] || 180;
    if (h !== this.qualityH) { this.qualityH = h; this.resH = h; this.resize(); }
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const aspect = Math.max(1.2, w / h);
    const H = this.resH;
    const W = Math.min(520, Math.round(H * aspect));
    if (W !== this.renderer.W || H !== this.renderer.H) this.renderer.resize(W, H);
    if (this.race) ui.buildControls(this.race);
  }

  getTrack(world, kind) {
    const key = world + ':' + kind;
    if (!this.trackCache.has(key)) {
      if (this.trackCache.size >= 2) this.trackCache.delete(this.trackCache.keys().next().value);
      this.trackCache.set(key, buildTrack(world, kind));
    }
    const t = this.trackCache.get(key);
    // refresh LRU order
    this.trackCache.delete(key); this.trackCache.set(key, t);
    return t;
  }

  /* ---------------- attract mode (menu backdrop) ---------------- */

  startAttract() {
    const w = Math.floor(Math.random() * 7);
    const track = this.getTrack(w, 0);
    const pool = [...CHARACTERS].sort(() => Math.random() - 0.5).slice(0, 6);
    this.race = new Race({ track, mode: 'gp', difficulty: 1, laps: 99, entrants: pool.map((c) => ({ cfg: aiCfg(c, Math.random), name: c.name })) });
    this.race.countdown = 0.7;
    this.race.passive = true;
    this.attractCam = 0; this.attractT = 0;
    this.renderer.setTrack(track);
    hud.setTrack(track);
    this.scene = 'attract';
    if (audio.ctx) audio.playMusic({ root: 60, scale: 'major', bpm: 152, seed: 5 });
  }

  /* ---------------- sessions ---------------- */

  playerEntrant(player = 0, cfgOverride) {
    const cfg = cfgOverride || { ...save.data.kart };
    const ch = CHARACTERS.find((c) => c.id === cfg.character);
    return { cfg, name: player === 1 ? 'P2 ' + ch.name : ch.name, player };
  }

  startGP(world, diff) {
    const rng = mulberry32(world * 131 + diff * 7 + Date.now());
    const me = this.playerEntrant();
    const ai = CHARACTERS.filter((c) => c.id !== me.cfg.character).map((c) => ({ cfg: aiCfg(c, rng), name: c.name }));
    const entrants = [...ai, me];
    this.session = { type: 'gp', world, diff, race: 0, entrants, points: entrants.map(() => 0), history: [] };
    this.launch(world, 0);
  }

  startSingle(mode, world, kind, opts = {}) {
    const me = this.playerEntrant();
    let entrants = [me];
    const diff = opts.diff ?? 1;
    if (mode === 'vs') {
      const p2cfg = opts.p2cfg || { ...aiCfg(CHARACTERS.find((c) => c.id !== me.cfg.character), Math.random) };
      const p2 = this.playerEntrant(1, p2cfg);
      const used = new Set([me.cfg.character, p2cfg.character]);
      const ai = CHARACTERS.filter((c) => !used.has(c.id)).slice(0, opts.ai ?? 4).map((c) => ({ cfg: aiCfg(c, Math.random), name: c.name }));
      entrants = [...ai, p2, me];
    }
    this.session = { type: 'single', mode, world, kind, diff, entrants, opts };
    this.launch(world, kind);
  }

  startBossRush(diff) {
    const me = this.playerEntrant();
    this.session = { type: 'boss', diff, stage: 0, entrants: [me], wins: 0 };
    this.launchBoss();
  }

  launchBoss() {
    const b = BOSSES[this.session.stage];
    const boss = { cfg: { character: b.id, chassis: 'heavy', wheels: 'offroad', paint: b.paint, decal: 'flames', glider: 'bat' }, name: b.name, boss: b };
    this.session.entrants = [boss, this.playerEntrant()];
    ui.show('bossIntro', { boss: b, stage: this.session.stage });
    setTimeout(() => this.launch(b.world, 1), 1600);
  }

  launch(world, kind) {
    ui.show('loading');
    setTimeout(() => {
      const track = this.getTrack(world, kind);
      const s = this.session;
      const mode = s.type === 'gp' ? 'gp' : s.type === 'boss' ? 'boss' : s.mode;
      let entrants = s.entrants;
      if (s.type === 'gp') {
        // grid: leaders start at the back
        const order = entrants.map((e, i) => i).sort((a, b) => s.points[a] - s.points[b] || (entrants[a].player != null ? 1 : -1));
        entrants = order.map((i) => entrants[i]);
        s.gridOrder = order;
      }
      const info = trackInfo(world, kind);
      this.race = new Race({
        track, mode, difficulty: s.diff ?? 1, laps: track.laps, entrants,
        ghost: mode === 'tt' ? save.ghost(info.id) : null,
        duration: 60, colorblind: save.s.colorblind, vibrate: save.s.vibrate,
        starOwned: !!save.data.stars[info.id],
      });
      this.trackInfo = info;
      this.renderer.setTrack(track);
      hud.setTrack(track);
      this.scene = 'race';
      this.paused = false;
      this.acc = 0;
      this.ended = false;
      input.versus = mode === 'vs';
      input.reset();
      input.tiltBase = null;
      ui.show('race');
      ui.buildControls(this.race);
      audio.playMusic(WORLDS[world].music);
      audio.startEngines(this.race.players.length);
    }, 60);
  }

  restart() {
    const s = this.session;
    if (s.type === 'gp') this.launch(s.world, s.race);
    else if (s.type === 'boss') this.launchBoss();
    else this.launch(s.world, s.kind);
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    audio.stopEngines();
    ui.show('pause');
  }

  resume() {
    this.paused = false;
    this.last = performance.now();
    input.reset();
    ui.show('race');
    ui.buildControls(this.race);
    audio.startEngines(this.race.players.length);
  }

  quit() {
    audio.stopEngines();
    ui.buildControls(null);
    this.session = null; this.photo = null; this.replay = null;
    input.versus = false;
    this.startAttract();
    ui.show('main');
  }

  /* ---------------- results ---------------- */

  onRaceEnd() {
    const race = this.race, s = this.session, info = this.trackInfo;
    audio.stopEngines();
    ui.buildControls(null);
    const me = race.players[0];
    const sum = { mode: race.mode, track: info, rows: [], coins: 0, notes: [] };
    const placeOf = (r) => r.place;
    const sorted = [...race.racers].sort((a, b) => placeOf(a) - placeOf(b));

    if (me.gotStar && !save.data.stars[info.id]) {
      save.data.stars[info.id] = true; save.write();
      sum.coins += 25; sum.notes.push('⭐ Hidden star coin found! +25');
      if (save.starCount() >= 10 && save.achieve('stars-10')) sum.notes.push('🏅 Achievement: Star Hunter');
    }
    if (race.track.world.id === 'rainbow' && me.finished && race.mode !== 'coindash' && save.achieve('rainbow-clear')) sum.notes.push('🌙 Luna unlocked!');

    if (race.mode === 'gp') {
      s.race++;
      sorted.forEach((r) => {
        const ei = s.gridOrder[race.racers.indexOf(r)];
        const pts = GP_POINTS[r.place - 1] || 0;
        s.points[ei] += pts;
        sum.rows.push({ place: r.place, name: r.name, time: r.finishTime, pts, me: r === me });
      });
      sum.coins += (PLACE_COINS[me.place - 1] || 0) + me.coinsTotal;
      sum.place = me.place;
      if (me.place === 1 && save.achieve('first-win')) sum.notes.push('🏅 Achievement: First Victory');
      sum.gp = { race: s.race, of: 4, final: s.race >= 4 };
      if (sum.gp.final) {
        const stand = s.entrants.map((e, i) => ({ name: e.name, pts: s.points[i], me: e.player === 0 })).sort((a, b) => b.pts - a.pts);
        const pos = stand.findIndex((x) => x.me) + 1;
        const trophy = pos <= 3 ? 4 - pos : 0;
        sum.gp.standings = stand; sum.gp.pos = pos; sum.gp.trophy = trophy;
        if (trophy) {
          const w = WORLDS[s.world];
          const prevDiff = save.data.diffUnlocked;
          save.setTrophy(w.id, s.diff, trophy);
          sum.coins += [0, 50, 75, 100][trophy];
          if (save.achieve('cup-any')) sum.notes.push('🏅 Achievement: Cup Winner');
          if (w.id === 'pirate' && pos === 1 && save.achieve('cup-pirate')) sum.notes.push('🐱 Captain Whiskers unlocked!');
          if (save.data.diffUnlocked > prevDiff) sum.notes.push(`🔓 ${['', 'Normal (100cc)', 'Hard (150cc)'][save.data.diffUnlocked]} difficulty unlocked!`);
          if (save.rainbowUnlocked() && !save.data.ach['rainbow-open']) { save.data.ach['rainbow-open'] = Date.now(); sum.notes.push('🌈 Rainbow Road unlocked!'); }
        }
      } else {
        sum.gp.standings = s.entrants.map((e, i) => ({ name: e.name, pts: s.points[i], me: e.player === 0 })).sort((a, b) => b.pts - a.pts);
      }
      save.dailyEvent({ kind: 'race', place: me.place, world: race.track.world.id, track: info.id, coins: me.coinsTotal, turbos: me.turbos, hits: me.hits, finished: true });
    } else if (race.mode === 'boss') {
      const win = me.place === 1;
      sum.place = me.place;
      sorted.forEach((r) => sum.rows.push({ place: r.place, name: r.name, time: r.finishTime, me: r === me }));
      sum.boss = { win, stage: s.stage, boss: BOSSES[s.stage] };
      if (win) {
        sum.coins += 40 + me.coinsTotal;
        s.stage++;
        if (s.stage >= BOSSES.length) {
          sum.boss.cleared = true; sum.coins += 300;
          if (save.achieve('boss-rush')) sum.notes.push('🏅 Achievement: Boss Buster');
        }
      }
      save.dailyEvent({ kind: 'race', place: me.place, world: race.track.world.id, track: info.id, coins: me.coinsTotal, turbos: me.turbos, hits: me.hits, finished: true });
    } else if (race.mode === 'tt') {
      const ms = Math.round(me.finishTime * 1000);
      sum.time = ms; sum.laps = me.lapTimes;
      sum.prev = save.bestTime(info.id);
      if (save.setBestTime(info.id, ms, race.ghostData(me))) { sum.newRecord = true; sum.coins += 10; }
      save.dailyEvent({ kind: 'tt', track: info.id, turbos: me.turbos, finished: true });
    } else if (race.mode === 'coindash') {
      // the grab count is the score; the wallet payout is capped to protect the unlock economy
      sum.coins += Math.min(75, Math.round(me.coinsTotal / 3)); sum.dash = me.coinsTotal;
      if (me.coinsTotal >= 150 && save.achieve('coin-dash-50')) sum.notes.push('🏅 Achievement: Coin Collector');
      save.dailyEvent({ kind: 'coindash', coins: me.coinsTotal, turbos: me.turbos, finished: true });
    } else if (race.mode === 'vs') {
      sorted.forEach((r) => sum.rows.push({ place: r.place, name: r.name, time: r.finishTime, me: r.player === 0, p2: r.player === 1 }));
      save.dailyEvent({ kind: 'vs', turbos: me.turbos, hits: me.hits, finished: true });
    }
    save.data.stats.races++;
    if (sum.place === 1) save.data.stats.wins++;
    if (sum.coins) save.addCoins(sum.coins); else save.write();
    this.lastReplay = race.replayData();
    this.lastReplayName = `${info.name} · ${race.mode.toUpperCase()}`;
    this.lastSummary = sum;
    ui.show('results', sum);
  }

  next() {
    const s = this.session;
    if (s.type === 'gp') {
      if (s.race >= 4) { this.quit(); return; }
      this.launch(s.world, s.race);
    } else if (s.type === 'boss') {
      const last = this.lastSummary.boss;
      if (last.cleared) { this.quit(); return; }
      this.launchBoss();
    } else this.restart();
  }

  /* ---------------- replays ---------------- */

  saveReplay() {
    if (!this.lastReplay) return false;
    return save.saveReplay({ id: Date.now(), name: this.lastReplayName, date: Date.now(), ...this.lastReplay });
  }

  watchReplay(rep, back = 'results') {
    rep = rep || { ...this.lastReplay, name: this.lastReplayName };
    ui.show('loading');
    setTimeout(() => {
      const [world, kind] = rep.track;
      const track = this.getTrack(world, kind);
      const entrants = rep.racers.map((r) => ({ cfg: r.cfg, name: r.name, boss: r.boss ? BOSSES.find((b) => b.id === r.cfg.character) || { attack: 'none' } : null }));
      const race = new Race({ track, mode: 'replay', laps: 99, entrants });
      race.passive = true; race.state = 'race'; race.countdown = 0;
      const follow = Math.max(0, rep.racers.findIndex((r) => r.player === 0));
      this.replay = { race, arr: b64ToInt16(rep.data), n: rep.racers.length, frames: rep.frames, t: 0, follow, speed: 1, back, prevRace: this.race, prevScene: this.scene };
      this.renderer.setTrack(track);
      hud.setTrack(track);
      this.scene = 'replay';
      ui.show('replay');
      audio.playMusic(WORLDS[world].music);
    }, 50);
  }

  updateReplay(dt) {
    const R = this.replay;
    R.t += dt * R.speed;
    const f = R.t / 0.05;
    if (f >= R.frames - 1) R.t = 0;
    const i = Math.floor(f), k = f - i, j = Math.min(i + 1, R.frames - 1);
    const a = R.arr, n = R.n;
    R.race.racers.forEach((r, ri) => {
      const o1 = (i * n + ri) * 4, o2 = (j * n + ri) * 4;
      if (o2 + 3 >= a.length) return;
      r.x = lerp(a[o1], a[o2], k) / 16; r.y = lerp(a[o1 + 1], a[o2 + 1], k) / 16;
      const a1 = a[o1 + 2] / 1000, a2 = a[o2 + 2] / 1000;
      const na = a1 + angDiff(a1, a2) * k;
      r.vx = Math.cos(na) * 100; r.vy = Math.sin(na) * 100;
      r.angle = na; r.camA = r.camA ?? na;
      const zf = a[o1 + 3];
      r.boostT = zf >= 4096 ? 0.1 : 0;
      r.z = (zf >= 4096 ? zf - 4096 : zf) / 8;
      r.speed = 100;
      if (r.boostT > 0 && Math.random() < 0.6) R.race.spawn(r.x - Math.cos(na) * 9, r.y - Math.sin(na) * 9, 3, Math.random() < 0.5 ? '#ffd23b' : '#ff5a00', 2.2, 0.25, 20);
    });
    R.race.t += dt;
    R.race.updateWorld(dt);
  }

  exitReplay() {
    const R = this.replay;
    this.replay = null;
    if (R.back === 'results' && R.prevRace) {
      this.race = R.prevRace;
      this.renderer.setTrack(this.race.track); hud.setTrack(this.race.track);
      this.scene = 'race';
      ui.show('results', this.lastSummary);
    } else { this.startAttract(); ui.show('replays'); }
  }

  /* ---------------- photo mode ---------------- */

  enterPhoto(from) {
    this.photo = { yaw: 0.6, dist: 44, h: 21, filter: 'none', from };
    ui.show('photo');
  }

  exitPhoto() {
    const from = this.photo.from;
    this.photo = null;
    if (from === 'results') ui.show('results', this.lastSummary); else ui.show('pause');
  }

  snapPhoto() {
    this.renderFrame(0, { noHud: true });
    const src = this.canvas;
    const sc = 4;
    const out = makeCanvas(src.width * sc, src.height * sc);
    const ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const f = this.photo.filter;
    ctx.filter = f === 'sepia' ? 'sepia(0.85) contrast(1.1)' : f === 'vivid' ? 'saturate(1.7) contrast(1.15)' : f === 'mono' ? 'grayscale(1) contrast(1.2)' : 'none';
    ctx.drawImage(src, 0, 0, out.width, out.height);
    ctx.filter = 'none';
    const tag = makeCanvas(120, 12);
    drawText(tag.getContext('2d'), 'PIXEL KART', 2, 2, { color: '#ffd23b' });
    ctx.drawImage(tag, out.width - 120 * 3 - 8, out.height - 12 * 3 - 6, 120 * 3, 12 * 3);
    return out.toDataURL('image/png');
  }

  /* ---------------- loop ---------------- */

  frame(ts) {
    requestAnimationFrame((t) => this.frame(t));
    let dt = (ts - this.last) / 1000;
    this.last = ts;
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    this.trackPerf(dt);
    const portrait = window.innerHeight > window.innerWidth && window.innerWidth < 900;
    if (portrait && this.scene === 'race' && !this.paused && this.race?.state !== 'done') this.pause();

    if (this.scene === 'attract') this.updateAttract(dt);
    else if (this.scene === 'replay') this.updateReplay(dt);
    else if (this.scene === 'race' && !this.paused && !this.photo) {
      this.acc += dt;
      let steps = 0;
      while (this.acc >= STEP && steps < 6) {
        input.update(STEP);
        const inputs = [input.get(0), input.get(1)];
        for (const r of this.race.players) {
          if (input.consumeItem(r.player)) this.race.useItem(r);
          if (input.consumeHorn(r.player)) audio.sfx('horn', r.cfg.horn);
        }
        this.race.update(STEP, inputs);
        this.acc -= STEP; steps++;
      }
      if (steps === 6) this.acc = 0;
      this.race.players.forEach((r, i) => audio.setEngine(i, Math.abs(r.speed), r.finished ? 0.3 : 1, r.boostT > 0));
      if (this.race.state === 'done' && !this.ended) { this.ended = true; setTimeout(() => this.onRaceEnd(), 400); }
    }
    this.renderFrame(dt);
  }

  updateAttract(dt) {
    const race = this.race;
    race.update(dt, []);
    this.attractT += dt;
    if (this.attractT > 9) { this.attractT = 0; this.attractCam = (this.attractCam + 1) % race.racers.length; }
  }

  trackPerf(dt) {
    if (save.s.quality !== 'auto' || this.scene === 'boot') return;
    const p = this.perf;
    p.sum += dt; p.n++; p.t += dt;
    if (p.t < 3) return;
    const avg = p.sum / p.n;
    p.sum = 0; p.n = 0; p.t = 0;
    if (avg > 0.024 && this.resH > 120) { this.resH = Math.max(120, this.resH - 24); this.resize(); }
    else if (avg < 0.0175 && this.resH < 180) { this.resH = Math.min(180, this.resH + 12); this.resize(); }
  }

  renderFrame(dt, opts = {}) {
    const R = this.renderer;
    if (!R.track) return;
    const race = this.scene === 'replay' ? this.replay.race : this.race;
    if (!race) return;
    const W = R.W, H = R.H;
    let followers;
    if (this.scene === 'attract') followers = [race.racers[this.attractCam % race.racers.length]];
    else if (this.scene === 'replay') followers = [race.racers[this.replay.follow % race.racers.length]];
    else followers = race.players.length ? race.players : [race.racers[0]];
    const split = followers.length > 1;
    const views = followers.map((r, i) => {
      const vw = split ? Math.floor(W / 2) - (i === 0 ? 1 : 0) : W;
      const vx = split && i === 1 ? Math.ceil(W / 2) + 1 : 0;
      const cam = race.camera(r, Math.max(dt, 0.0001), this.photo && i === 0 ? this.photo : null);
      return { vx, vw: split ? Math.floor(W / 2) - 1 : W, cam, r, i };
    });
    for (const v of views) {
      v.sprites = race.sprites(v.cam, split ? v.i : null);
      v.particles = race.particles.concat(race.markers());
      R.renderView(v.vx, v.vw, v.cam, v.sprites, v.particles, race.t);
    }
    R.present(views, race.t);
    const ctx = R.ctx;
    if (split) { ctx.fillStyle = '#1a1020'; ctx.fillRect(Math.floor(W / 2) - 1, 0, 3, H); }
    if (opts.noHud || (this.photo && this.photo.hideHud !== false) || this.scene === 'attract') return;
    for (const v of views) {
      ctx.save();
      ctx.beginPath(); ctx.rect(v.vx, 0, v.vw, H); ctx.clip();
      hud.draw(ctx, race, v.r, v.vx, v.vw, H, {
        replay: this.scene === 'replay',
        best: race.mode === 'tt' ? save.bestTime(this.trackInfo?.id) : null,
        beat: v.r.char?.id === 'dj' ? audio.beatPhase() : null,
        minimap: !split,
      });
      ctx.restore();
    }
  }
}

export function aiCfg(ch, rng) {
  const pick = (a) => a[Math.floor(rng() * a.length)];
  return {
    character: ch.id, chassis: pick(CHASSIS).id, wheels: pick(WHEELS).id, glider: pick(GLIDERS).id,
    paint: rng() < 0.6 ? ch.paint : pick(PAINTS), decal: pick(['none', 'stripes', 'flames', 'stars', 'checker']), horn: 'honk',
  };
}

export const game = new Game();
window.__game = game; // handy for debugging in devtools
game.boot();
