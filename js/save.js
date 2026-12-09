// Persistent profile (localStorage), daily challenges, friend leaderboards, cloud sync.
import { WORLDS, CHARACTERS, ALL_TRACKS, trackInfo } from './data.js';
import { mulberry32, hashStr, todayKey, fmtTime } from './util.js';

const KEY = 'pixelkart-save-v1';

function defaults() {
  return {
    v: 1, name: 'Racer', coins: 0,
    owned: { chars: ['blaze'], chassis: ['standard'], wheels: ['standard'], gliders: ['classic'], decals: ['none'], horns: ['honk'] },
    kart: { character: 'blaze', chassis: 'standard', wheels: 'standard', glider: 'classic', paint: '#e8381c', decal: 'none', horn: 'honk' },
    cups: {}, diffUnlocked: 0, stars: {}, times: {}, friends: {}, ach: {},
    daily: null,
    settings: { control: 'buttons', tiltSens: 1, invertTilt: false, music: 0.6, sfx: 0.8, voices: true, colorblind: 'off', uiScale: 1, quality: 'auto', syncUrl: '', syncKey: '', vibrate: true },
    stats: { races: 0, wins: 0, coinsEarned: 0 },
    updated: Date.now(),
  };
}

function merge(base, over) {
  for (const k of Object.keys(over || {})) {
    if (over[k] && typeof over[k] === 'object' && !Array.isArray(over[k]) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) merge(base[k], over[k]);
    else base[k] = over[k];
  }
  return base;
}

export const save = {
  data: defaults(),

  load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) this.data = merge(defaults(), JSON.parse(raw));
    } catch { this.data = defaults(); }
    this.ensureDaily();
    return this.data;
  },

  write() {
    this.data.updated = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* storage full or disabled */ }
  },

  get s() { return this.data.settings; },

  addCoins(n) { this.data.coins += n; if (n > 0) this.data.stats.coinsEarned += n; this.write(); },

  spend(n) {
    if (this.data.coins < n) return false;
    this.data.coins -= n; this.write(); return true;
  },

  owns(cat, id) { return this.data.owned[cat].includes(id); },
  grant(cat, id) { if (!this.owns(cat, id)) { this.data.owned[cat].push(id); this.write(); } },

  // Characters with an achievement path unlock for free once earned.
  charUnlocked(ch) { return this.owns('chars', ch.id) || (ch.unlockAch && this.data.ach[ch.unlockAch]); },

  achieve(id) {
    if (this.data.ach[id]) return false;
    this.data.ach[id] = Date.now();
    for (const ch of CHARACTERS) if (ch.unlockAch === id) this.grant('chars', ch.id);
    this.write();
    return true;
  },

  trophy(worldId, diff) { return (this.data.cups[worldId] || [])[diff] || 0; },
  setTrophy(worldId, diff, t) {
    const arr = this.data.cups[worldId] || [0, 0, 0];
    if (t > (arr[diff] || 0)) arr[diff] = t;
    this.data.cups[worldId] = arr;
    if (t > 0 && diff >= this.data.diffUnlocked && diff < 2) this.data.diffUnlocked = diff + 1;
    this.write();
  },

  rainbowUnlocked() {
    const cups = WORLDS.filter((w) => !w.secret).every((w) => (this.data.cups[w.id] || []).some((t) => t > 0));
    return cups || this.starCount() >= 16;
  },

  starCount() { return Object.keys(this.data.stars).length; },

  bestTime(trackId) { return this.data.times[trackId]?.ms ?? null; },
  setBestTime(trackId, ms, ghost) {
    const cur = this.data.times[trackId];
    if (cur && cur.ms <= ms) return false;
    this.data.times[trackId] = { ms, date: Date.now() };
    try { localStorage.setItem('pixelkart-ghost-' + trackId, ghost); } catch { /* ignore */ }
    this.write();
    return true;
  },
  ghost(trackId) { try { return localStorage.getItem('pixelkart-ghost-' + trackId); } catch { return null; } },

  /* ----- replays ----- */
  replays() { try { return JSON.parse(localStorage.getItem('pixelkart-replays') || '[]'); } catch { return []; } },
  saveReplay(rep) {
    const list = this.replays();
    list.unshift(rep);
    while (list.length > 5) list.pop();
    for (;;) {
      try { localStorage.setItem('pixelkart-replays', JSON.stringify(list)); return true; } catch { if (!list.pop()) return false; }
    }
  },
  deleteReplay(id) {
    const list = this.replays().filter((r) => r.id !== id);
    localStorage.setItem('pixelkart-replays', JSON.stringify(list));
  },

  /* ----- daily challenges ----- */
  ensureDaily() {
    const day = todayKey();
    if (this.data.daily && this.data.daily.date === day) return;
    const rng = mulberry32(hashStr(day));
    const pick = (a) => a[Math.floor(rng() * a.length)];
    const worlds = WORLDS.filter((w) => !w.secret);
    const w1 = pick(worlds), wi = WORLDS.indexOf(w1);
    const tr = trackInfo(wi, Math.floor(rng() * 4));
    const templates = [
      () => ({ type: 'win', world: w1.id, target: 1, desc: `Win any race in ${w1.name}`, reward: 60 }),
      () => ({ type: 'top3', track: tr.id, target: 1, desc: `Finish top 3 on ${tr.name}`, reward: 50 }),
      () => ({ type: 'coins', target: 40, desc: 'Collect 40 coins while racing', reward: 40 }),
      () => ({ type: 'coindash', target: 120, desc: 'Grab 120+ coins in one Coin Dash', reward: 60 }),
      () => ({ type: 'turbo', target: 15, desc: 'Land 15 drift mini-turbos', reward: 50 }),
      () => ({ type: 'hits', target: 6, desc: 'Hit rivals with items 6 times', reward: 50 }),
      () => ({ type: 'tt', track: tr.id, target: 1, desc: `Set a Time Trial on ${tr.name}`, reward: 40 }),
      () => ({ type: 'races', target: 3, desc: 'Complete 3 races in any mode', reward: 30 }),
    ];
    const chosen = new Set();
    while (chosen.size < 3) chosen.add(Math.floor(rng() * templates.length));
    this.data.daily = { date: day, list: [...chosen].map((i) => ({ ...templates[i](), progress: 0, claimed: false })) };
    this.write();
  },

  dailyEvent(ev) {
    this.ensureDaily();
    for (const c of this.data.daily.list) {
      if (c.progress >= c.target) continue;
      switch (c.type) {
        case 'win': if (ev.kind === 'race' && ev.place === 1 && ev.world === c.world) c.progress = 1; break;
        case 'top3': if (ev.kind === 'race' && ev.place <= 3 && ev.track === c.track) c.progress = 1; break;
        case 'coins': if (ev.kind === 'race' || ev.kind === 'coindash') c.progress += ev.coins || 0; break;
        case 'coindash': if (ev.kind === 'coindash' && ev.coins >= c.target) c.progress = c.target; break;
        case 'turbo': c.progress += ev.turbos || 0; break;
        case 'hits': c.progress += ev.hits || 0; break;
        case 'tt': if (ev.kind === 'tt' && ev.track === c.track) c.progress = 1; break;
        case 'races': if (ev.finished) c.progress += 1; break;
      }
      c.progress = Math.min(c.progress, c.target);
    }
    this.write();
  },

  claimDaily(i) {
    const c = this.data.daily.list[i];
    if (!c || c.claimed || c.progress < c.target) return 0;
    c.claimed = true;
    this.addCoins(c.reward);
    return c.reward;
  },

  /* ----- friend leaderboards (shareable codes, no server needed) ----- */
  shareCode(trackId) {
    const t = this.data.times[trackId];
    if (!t) return null;
    const body = JSON.stringify({ n: this.data.name.slice(0, 12), t: trackId, ms: t.ms });
    const b64 = btoa(unescape(encodeURIComponent(body)));
    return `PK1-${b64}-${(hashStr(b64) % 9973).toString(36)}`;
  },

  addFriendCode(code) {
    const m = /^PK1-([A-Za-z0-9+/=]+)-([a-z0-9]+)$/.exec(code.trim());
    if (!m || (hashStr(m[1]) % 9973).toString(36) !== m[2]) throw new Error('That code does not look right.');
    const o = JSON.parse(decodeURIComponent(escape(atob(m[1]))));
    if (!ALL_TRACKS.some((t) => t.id === o.t) || !(o.ms > 5000)) throw new Error('Unknown track or time.');
    const list = (this.data.friends[o.t] = this.data.friends[o.t] || []);
    const ex = list.find((f) => f.name === o.n);
    if (ex) ex.ms = Math.min(ex.ms, o.ms); else list.push({ name: String(o.n).slice(0, 12), ms: o.ms });
    this.write();
    return `${o.n}: ${fmtTime(o.ms)} on ${ALL_TRACKS.find((t) => t.id === o.t).name}`;
  },

  board(trackId) {
    const rows = (this.data.friends[trackId] || []).map((f) => ({ ...f, me: false }));
    const mine = this.data.times[trackId];
    if (mine) rows.push({ name: this.data.name + ' (you)', ms: mine.ms, me: true });
    return rows.sort((a, b) => a.ms - b.ms);
  },

  /* ----- cloud sync ----- */
  exportCode() {
    const json = JSON.stringify(this.data);
    return btoa(unescape(encodeURIComponent(json)));
  },

  importCode(code) {
    const obj = JSON.parse(decodeURIComponent(escape(atob(code.trim()))));
    if (!obj || obj.v !== 1) throw new Error('Not a Pixel Kart save.');
    const keepSettings = { ...this.data.settings };
    this.data = merge(defaults(), obj);
    this.data.settings.syncUrl = keepSettings.syncUrl;
    this.data.settings.syncKey = keepSettings.syncKey;
    this.write();
  },

  // Talks to server/sync-server.mjs (or anything with the same tiny REST shape).
  async cloudPush() {
    const { syncUrl, syncKey } = this.s;
    if (!syncUrl || !syncKey) throw new Error('Set a sync server URL and key first.');
    const res = await fetch(`${syncUrl.replace(/\/$/, '')}/save/${encodeURIComponent(syncKey)}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(this.data),
    });
    if (!res.ok) throw new Error('Upload failed: ' + res.status);
  },

  async cloudPull() {
    const { syncUrl, syncKey } = this.s;
    if (!syncUrl || !syncKey) throw new Error('Set a sync server URL and key first.');
    const res = await fetch(`${syncUrl.replace(/\/$/, '')}/save/${encodeURIComponent(syncKey)}`);
    if (res.status === 404) throw new Error('No cloud save for that key yet.');
    if (!res.ok) throw new Error('Download failed: ' + res.status);
    const remote = await res.json();
    if (remote.updated <= this.data.updated) return false;
    const s = { ...this.data.settings };
    this.data = merge(defaults(), remote);
    this.data.settings.syncUrl = s.syncUrl; this.data.settings.syncKey = s.syncKey;
    this.write();
    return true;
  },
};
