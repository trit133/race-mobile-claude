// DOM menus layered over the canvas, plus the on-screen touch controls.
import { WORLDS, CHARACTERS, CHASSIS, WHEELS, GLIDERS, PAINTS, DECALS, HORNS, DIFFICULTIES, ALL_TRACKS, trackInfo, ACHIEVEMENTS, BOSSES } from './data.js';
import { save } from './save.js';
import { audio } from './audio.js';
import { input } from './input.js';
import { kartPreview, getAssets } from './sprites.js';
import { computeStats } from './race.js';
import { fmtTime, ordinal } from './util.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TROPHY = ['·', '🥉', '🥈', '🥇'];

class UI {
  init(game) {
    this.game = game;
    this.root = document.getElementById('ui');
    this.controls = document.getElementById('controls');
    this.toastEl = document.getElementById('toast');
    this.state = { worldTab: 0, garageTab: 'racer', diff: 0, vsAi: 4, vsDiff: 1, recWorld: 0, recKind: 0, setTab: 0, vsP2: null };
    this.root.addEventListener('click', (e) => {
      const el = e.target.closest('[data-a]');
      if (!el || el.disabled) return;
      audio.unlock();
      audio.sfx('click');
      this.act(el.dataset.a, el.dataset, el);
    });
    this.root.addEventListener('input', (e) => this.onInput(e));
    this.root.addEventListener('change', (e) => this.onInput(e));
  }

  toast(msg, ms = 1800) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  show(name, data) {
    this.current = name; this.data = data;
    clearInterval(this.spin);
    const fn = this['s_' + name];
    this.root.innerHTML = fn ? fn.call(this, data) : '';
    if (this['after_' + name]) this['after_' + name](data);
  }

  refresh() { this.show(this.current, this.data); }

  top(title, back = 'main') {
    const d = save.data;
    return `<div class="topbar">${back ? `<button class="back" data-a="go" data-to="${back}" aria-label="Back">◀</button>` : ''}<h2>${title}</h2>
      <span class="pill star">⭐ ${save.starCount()}</span><span class="pill">🪙 ${d.coins}</span></div>`;
  }

  /* =============== screens =============== */

  s_title() {
    return `<div class="screen title" data-a="start">
      <h1 class="logo">PIXEL<small>KART</small></h1>
      <div class="blink">TAP TO START</div>
      <p class="hint" style="margin-top:18px">Best in landscape · Add to Home Screen to play offline</p>
    </div>`;
  }

  s_main() {
    const d = save.data;
    const daily = d.daily?.list.filter((c) => c.progress >= c.target && !c.claimed).length || 0;
    return `<div class="screen">
      ${this.top('Pixel Kart', null)}
      <div class="menu-grid">
        <button class="mode-card red" data-a="go" data-to="gp"><span class="ic">🏆</span>Grand Prix<span class="sub">4-race cups</span></button>
        <button class="mode-card blue" data-a="mode" data-m="tt"><span class="ic">⏱️</span>Time Trial<span class="sub">Beat your ghost</span></button>
        <button class="mode-card green" data-a="mode" data-m="vs"><span class="ic">👥</span>Versus<span class="sub">2P split-screen</span></button>
        <button class="mode-card yellow" data-a="mode" data-m="coindash"><span class="ic">🪙</span>Coin Dash<span class="sub">60 second grab</span></button>
        <button class="mode-card pink" data-a="go" data-to="boss"><span class="ic">👹</span>Boss Rush<span class="sub">Giant rivals</span></button>
      </div>
      <div class="row bottom">
        <button data-a="go" data-to="garage">🔧 Garage</button>
        <button data-a="go" data-to="daily">📅 Daily${daily ? `<span class="badge">${daily}</span>` : ''}</button>
        <button data-a="go" data-to="records">🏁 Records</button>
        <button data-a="go" data-to="replays">🎬 Replays</button>
        <button data-a="go" data-to="settings">⚙️ Settings</button>
      </div>
    </div>`;
  }

  diffTabs(key) {
    const un = save.data.diffUnlocked;
    return `<div class="tabs">${DIFFICULTIES.map((d) => `<button class="${this.state[key] === d.id ? 'on' : ''}" data-a="diff" data-k="${key}" data-v="${d.id}" ${d.id > un ? 'disabled' : ''}>${d.id > un ? '🔒 ' : ''}${d.name} ${d.cc}</button>`).join('')}</div>`;
  }

  s_gp() {
    const diff = this.state.diff;
    const rb = save.rainbowUnlocked();
    return `<div class="screen">${this.top('Grand Prix')}
      ${this.diffTabs('diff')}
      <div class="scroll"><div class="cards">
      ${WORLDS.map((w, i) => {
        const locked = w.secret && !rb;
        const tr = [0, 1, 2].map((d) => TROPHY[save.trophy(w.id, d)]).join(' ');
        return `<button class="card ${locked ? 'locked' : ''}" style="--c:${w.sky[0]}" data-a="gp" data-w="${i}" ${locked ? 'data-locked="1"' : ''}>
          ${locked ? '<span class="lock">🔒</span>' : ''}<span class="big">${w.icon}</span><b>${w.cup}</b><span class="meta">${w.name}</span>
          <span class="trophies" title="Easy / Normal / Hard">${tr}</span></button>`;
      }).join('')}
      </div><p class="hint">Finish top 3 in a cup for a trophy. Trophies unlock harder difficulties. Win every cup (or find 16 hidden ⭐) to open Rainbow Road.</p></div>
    </div>`;
  }

  s_tracks(mode) {
    const titles = { tt: 'Time Trial', vs: 'Versus', coindash: 'Coin Dash' };
    const wi = this.state.worldTab;
    const rb = save.rainbowUnlocked();
    const extra = mode === 'vs' ? `
      <div class="row" style="justify-content:flex-start;margin-bottom:6px">
        <span class="seg">${[0, 2, 4, 6].map((n) => `<button class="${this.state.vsAi === n ? 'on' : ''}" data-a="vsai" data-v="${n}">${n} CPU</button>`).join('')}</span>
        <span class="seg">${DIFFICULTIES.map((d) => `<button class="${this.state.vsDiff === d.id ? 'on' : ''}" data-a="vsdiff" data-v="${d.id}">${d.cc}</button>`).join('')}</span>
        <button class="ghost" data-a="go" data-to="p2">P2: ${esc((CHARACTERS.find((c) => c.id === this.state.vsP2) || CHARACTERS.find((c) => c.id !== save.data.kart.character)).name)} ▸</button>
      </div>` : '';
    return `<div class="screen">${this.top(titles[mode])}
      <div class="tabs">${WORLDS.map((w, i) => `<button class="${i === wi ? 'on' : ''}" data-a="wtab" data-v="${i}">${w.icon} ${w.name}${w.secret && !rb ? ' 🔒' : ''}</button>`).join('')}</div>
      ${extra}
      <div class="scroll"><div class="cards">
      ${[0, 1, 2, 3].map((k) => {
        const t = trackInfo(wi, k);
        const locked = WORLDS[wi].secret && !rb;
        const best = save.bestTime(t.id);
        return `<button class="card ${locked ? 'locked' : ''}" style="--c:${WORLDS[wi].sky[0]}" data-a="track" data-m="${mode}" data-w="${wi}" data-k="${k}" ${locked ? 'data-locked="1"' : ''}>
          ${locked ? '<span class="lock">🔒</span>' : ''}<b>${esc(t.name)}</b><span class="meta">${['Easy', 'Medium', 'Hard', 'Retro 8-bit'][k]}</span>
          <span class="meta">${mode === 'tt' ? '⏱ ' + (best ? fmtTime(best) : 'no record') : ''}${save.data.stars[t.id] ? ' ⭐' : ''}</span></button>`;
      }).join('')}
      </div>${mode === 'vs' ? '<p class="hint">Player 1 uses the left side of the screen, Player 2 the right. Keyboard: P1 A/D/E/Q · P2 ←/→/./Enter</p>' : ''}
      ${mode === 'coindash' ? '<p class="hint">Grab as many coins as you can in 60 seconds. Item boxes only hold Magnets, Boosts and Coins!</p>' : ''}</div>
    </div>`;
  }

  s_p2() {
    return `<div class="screen">${this.top('Player 2 Racer', 'tracks-vs')}
      <div class="scroll"><div class="opt-grid">
      ${CHARACTERS.map((c) => `<button class="opt ${this.state.vsP2 === c.id ? 'eq' : ''}" data-a="p2" data-v="${c.id}" ${c.id === save.data.kart.character ? 'disabled' : ''}><canvas data-prev="${c.id}"></canvas>${esc(c.name)}</button>`).join('')}
      </div></div></div>`;
  }
  after_p2() { this.paintPreviews(); }

  s_boss() {
    return `<div class="screen">${this.top('Boss Rush')}
      ${this.diffTabs('diff')}
      <div class="scroll"><div class="cards">
        ${BOSSES.map((b, i) => `<div class="card" style="--c:${b.paint}"><span class="big">${['🌋', '❄️', '🤖', '🐙'][i]}</span><b>${esc(b.name)}</b><span class="meta">Stage ${i + 1} · ${WORLDS[b.world].name}</span><span class="meta">Attacks: ${b.attack}</span></div>`).join('')}
      </div>
      <p class="hint">Beat four giant bosses back-to-back in 1-on-1 races. Each win pays 40 🪙, clearing the rush pays 300 🪙. ${save.data.ach['boss-rush'] ? '🏅 Cleared!' : ''}</p>
      <div class="row"><button class="red" data-a="bossgo" style="min-width:220px">Start Boss Rush ▶</button></div></div>
    </div>`;
  }

  s_bossIntro({ boss, stage }) {
    return `<div class="screen dim center"><div class="hint">STAGE ${stage + 1} / ${BOSSES.length}</div><div style="font-size:1.4em;font-weight:900">VS</div><div class="boss-card">${esc(boss.name)}</div><div class="hint">${WORLDS[boss.world].name}</div></div>`;
  }

  s_loading() {
    return `<div class="screen dim center"><div class="spinner"></div><div class="loading">Loading track…</div></div>`;
  }

  /* ---------- garage ---------- */

  s_garage() {
    const k = save.data.kart;
    const ch = CHARACTERS.find((c) => c.id === k.character);
    const st = computeStats(k, 1).raw;
    const tab = this.state.garageTab;
    const tabs = [['racer', 'Racer'], ['chassis', 'Chassis'], ['wheels', 'Wheels'], ['glider', 'Glider'], ['paint', 'Paint'], ['decal', 'Decal'], ['horn', 'Horn']];
    const bar = (n) => `<div class="bar"><i style="width:${(n / 6) * 100}%"></i></div>`;
    return `<div class="screen">${this.top('Garage')}
      <div class="garage">
        <div class="preview"><canvas id="kprev" width="176" height="176"></canvas>
          <div class="who">${esc(ch.name)}</div><div class="perk">${esc(ch.perk)}</div>
          <div class="stats"><span>Speed</span>${bar(st.speed)}<span>Accel</span>${bar(st.accel)}<span>Weight</span>${bar(st.weight)}<span>Handling</span>${bar(st.handling)}</div>
          <button class="ghost" data-a="horn" style="min-height:40px">📯 Test horn</button>
        </div>
        <div class="opts">
          <div class="tabs">${tabs.map(([id, n]) => `<button class="${tab === id ? 'on' : ''}" data-a="gtab" data-v="${id}">${n}</button>`).join('')}</div>
          <div class="scroll"><div class="opt-grid">${this.garageOptions(tab)}</div></div>
        </div>
      </div></div>`;
  }

  garageOptions(tab) {
    const k = save.data.kart;
    const price = (p, owned) => (owned ? '' : `<span class="price">🪙 ${p}</span>`);
    switch (tab) {
      case 'racer':
        return CHARACTERS.map((c) => {
          const own = save.charUnlocked(c);
          const alt = c.unlockAch ? `<span class="hint">or: ${esc(ACHIEVEMENTS[c.unlockAch])}</span>` : '';
          return `<button class="opt ${k.character === c.id ? 'eq' : ''}" data-a="buy" data-cat="chars" data-id="${c.id}" data-p="${c.price}"><canvas data-prev="${c.id}"></canvas>${esc(c.name)}${price(c.price, own)}${own ? '' : alt}</button>`;
        }).join('');
      case 'chassis': return CHASSIS.map((c) => `<button class="opt ${k.chassis === c.id ? 'eq' : ''}" data-a="buy" data-cat="chassis" data-id="${c.id}" data-p="${c.price}"><canvas data-prev-part="chassis:${c.id}"></canvas>${c.name}${price(c.price, save.owns('chassis', c.id))}</button>`).join('');
      case 'wheels': return WHEELS.map((c) => `<button class="opt ${k.wheels === c.id ? 'eq' : ''}" data-a="buy" data-cat="wheels" data-id="${c.id}" data-p="${c.price}"><canvas data-prev-part="wheels:${c.id}"></canvas>${c.name}${price(c.price, save.owns('wheels', c.id))}</button>`).join('');
      case 'glider': return GLIDERS.map((c) => `<button class="opt ${k.glider === c.id ? 'eq' : ''}" data-a="buy" data-cat="gliders" data-id="${c.id}" data-p="${c.price}"><span class="swatch" style="background:${c.color}"></span>${c.name}<span class="hint">glide ×${c.glide}</span>${price(c.price, save.owns('gliders', c.id))}</button>`).join('');
      case 'paint': return PAINTS.map((p) => `<button class="opt ${k.paint === p ? 'eq' : ''}" data-a="paint" data-v="${p}"><span class="swatch" style="background:${p}"></span></button>`).join('');
      case 'decal': return DECALS.map((c) => `<button class="opt ${k.decal === c.id ? 'eq' : ''}" data-a="buy" data-cat="decals" data-id="${c.id}" data-p="${c.price}"><canvas data-prev-part="decal:${c.id}"></canvas>${c.name}${price(c.price, save.owns('decals', c.id))}</button>`).join('');
      case 'horn': return HORNS.map((c) => `<button class="opt ${k.horn === c.id ? 'eq' : ''}" data-a="buy" data-cat="horns" data-id="${c.id}" data-p="${c.price}">📯 ${c.name}${price(c.price, save.owns('horns', c.id))}</button>`).join('');
    }
    return '';
  }

  after_garage() {
    const cv = document.getElementById('kprev');
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    let a = 0.5;
    const draw = () => {
      ctx.clearRect(0, 0, cv.width, cv.height);
      const k = save.data.kart;
      ctx.drawImage(kartPreview(k, a, 4), 0, 0);
      a += Math.PI / 8;
    };
    draw();
    this.spin = setInterval(draw, 220);
    this.paintPreviews();
  }

  paintPreviews() {
    const k = save.data.kart;
    // Crop the sprite to its opaque pixels so thumbnails fill their tiles.
    const paintTrimmed = (c, cfg, angle) => {
      const img = kartPreview(cfg, angle, 1);
      const d = img.getContext('2d').getImageData(0, 0, img.width, img.height).data;
      let x0 = img.width, y0 = img.height, x1 = 0, y1 = 0;
      for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (d[(y * img.width + x) * 4 + 3]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const w = x1 - x0 + 1, h = y1 - y0 + 1, side = Math.max(w, h);
      c.width = side; c.height = side;
      c.getContext('2d').drawImage(img, x0, y0, w, h, Math.floor((side - w) / 2), side - h, w, h);
    };
    this.root.querySelectorAll('canvas[data-prev]').forEach((c) => {
      const ch = CHARACTERS.find((x) => x.id === c.dataset.prev);
      paintTrimmed(c, { ...k, character: ch.id, paint: k.character === ch.id ? k.paint : ch.paint }, 2.6);
      if (this.current === 'garage' && !save.charUnlocked(ch)) c.style.filter = 'brightness(0)';
    });
    this.root.querySelectorAll('canvas[data-prev-part]').forEach((c) => {
      const [cat, id] = c.dataset.prevPart.split(':');
      paintTrimmed(c, { ...k, [cat]: id }, 2.4);
    });
  }

  /* ---------- daily / records / replays ---------- */

  s_daily() {
    save.ensureDaily();
    const list = save.data.daily.list;
    return `<div class="screen">${this.top('Daily Challenges')}
      <div class="scroll"><div class="list">
      ${list.map((c, i) => `<div class="item-row"><div class="grow"><b>${esc(c.desc)}</b><div class="progress"><i style="width:${(c.progress / c.target) * 100}%"></i></div><span class="hint">${Math.floor(c.progress)}/${c.target}</span></div>
        ${c.claimed ? '<span class="pill">✔ Claimed</span>' : `<button class="yellow" data-a="claim" data-i="${i}" ${c.progress >= c.target ? '' : 'disabled'}>🪙 ${c.reward}</button>`}</div>`).join('')}
      </div>
      <h3>Achievements</h3><div class="list">
      ${Object.entries(ACHIEVEMENTS).map(([id, d]) => `<div class="item-row ${save.data.ach[id] ? 'me' : ''}"><span>${save.data.ach[id] ? '🏅' : '🔒'}</span><div class="grow">${esc(d)}</div></div>`).join('')}
      </div><p class="hint">New challenges every day at midnight.</p></div></div>`;
  }

  s_records() {
    const wi = this.state.recWorld, k = this.state.recKind;
    const t = trackInfo(wi, k);
    const rows = save.board(t.id);
    return `<div class="screen">${this.top('Friends Leaderboard')}
      <div class="tabs">${WORLDS.map((w, i) => `<button class="${i === wi ? 'on' : ''}" data-a="recw" data-v="${i}">${w.icon} ${w.name}</button>`).join('')}</div>
      <div class="tabs">${[0, 1, 2, 3].map((i) => `<button class="${i === k ? 'on' : ''}" data-a="reck" data-v="${i}">${esc(trackInfo(wi, i).name)}</button>`).join('')}</div>
      <div class="scroll"><div class="list">
        ${rows.length ? rows.map((r, i) => `<div class="item-row ${r.me ? 'me' : ''}"><b>${ordinal(i + 1)}</b><div class="grow">${esc(r.name)}</div><b>${fmtTime(r.ms)}</b></div>`).join('') : '<p class="hint">No times yet. Race a Time Trial on this track, then share your code with friends!</p>'}
      </div>
      <div class="row" style="margin-top:10px"><button class="blue" data-a="share" data-t="${t.id}" ${save.bestTime(t.id) ? '' : 'disabled'}>📤 Share my time</button>
        <button class="green" data-a="friend">➕ Add friend's code</button></div>
      <div id="codebox"></div></div></div>`;
  }

  s_replays() {
    const list = save.replays();
    return `<div class="screen">${this.top('Saved Replays')}
      <div class="scroll"><div class="list">
      ${list.length ? list.map((r) => `<div class="item-row"><div class="grow"><b>${esc(r.name)}</b><div class="hint">${new Date(r.date).toLocaleString()}</div></div>
        <button class="blue" data-a="watch" data-id="${r.id}">▶ Watch</button><button class="red" data-a="delrep" data-id="${r.id}">🗑</button></div>`).join('') : '<p class="hint">Finish a race and tap “Save Replay” to keep your best runs (up to 5).</p>'}
      </div></div></div>`;
  }

  /* ---------- settings ---------- */

  s_settings() {
    const s = save.s;
    const seg = (key, opts) => `<div class="seg">${opts.map(([v, n]) => `<button class="${String(s[key]) === String(v) ? 'on' : ''}" data-a="set" data-k="${key}" data-v="${v}">${n}</button>`).join('')}</div>`;
    return `<div class="screen">${this.top('Settings')}
      <div class="scroll"><div class="set-grid">
        <div class="set"><label>Steering</label>${seg('control', [['buttons', '◀ ▶ Buttons'], ['tilt', '📱 Tilt']])}
          <label>Tilt sensitivity</label><input type="range" min="0.5" max="2" step="0.1" value="${s.tiltSens}" data-k="tiltSens">
          <div class="seg"><button class="${s.invertTilt ? 'on' : ''}" data-a="toggle" data-k="invertTilt">Invert tilt</button><button data-a="calib">Re-center tilt</button></div></div>
        <div class="set"><label>Music</label><input type="range" min="0" max="1" step="0.05" value="${s.music}" data-k="music">
          <label>Sound effects</label><input type="range" min="0" max="1" step="0.05" value="${s.sfx}" data-k="sfx">
          <div class="seg"><button class="${s.voices ? 'on' : ''}" data-a="toggle" data-k="voices">🗣 Voices</button><button class="${s.vibrate ? 'on' : ''}" data-a="toggle" data-k="vibrate">📳 Vibration</button></div></div>
        <div class="set"><label>Colorblind mode</label>${seg('colorblind', [['off', 'Off'], ['deuteranopia', 'Deutan'], ['protanopia', 'Protan'], ['tritanopia', 'Tritan']])}
          <span class="hint">Changes drift-spark and hazard-warning colors to safe contrasts.</span>
          <label>UI scale</label><input type="range" min="0.8" max="1.4" step="0.05" value="${s.uiScale}" data-k="uiScale"></div>
        <div class="set"><label>Graphics</label>${seg('quality', [['auto', 'Auto'], ['high', 'Sharp'], ['low', 'Fast']])}
          <span class="hint">Auto lowers resolution on older phones to keep 30–60 fps.</span>
          <label>Racer name</label><input type="text" maxlength="12" value="${esc(save.data.name)}" data-k="name"></div>
        <div class="set" style="grid-column:1/-1"><label>☁️ Cloud save</label>
          <span class="hint">Sync between devices with a sync server (see README) or copy a save code.</span>
          <div class="seg"><input type="text" placeholder="Sync server URL (https://…)" value="${esc(s.syncUrl)}" data-k="syncUrl" style="flex:2"><input type="text" placeholder="Your secret sync key" value="${esc(s.syncKey)}" data-k="syncKey" style="flex:1"></div>
          <div class="seg"><button data-a="push">⬆ Upload</button><button data-a="pull">⬇ Download</button><button data-a="export">📋 Copy save code</button><button data-a="import">📥 Paste save code</button></div>
          <div id="codebox"></div></div>
      </div></div></div>`;
  }

  onInput(e) {
    const el = e.target;
    const k = el.dataset.k;
    if (!k) return;
    if (k === 'name') { save.data.name = el.value.trim().slice(0, 12) || 'Racer'; save.write(); return; }
    if (el.type === 'range') save.s[k] = parseFloat(el.value);
    else save.s[k] = el.value.trim();
    save.write();
    this.game.applySettings();
  }

  /* ---------- in-race ---------- */

  s_race() { return ''; }

  s_pause() {
    const canPhoto = this.game.race && this.game.race.players.length === 1;
    return `<div class="screen dim center"><h2 class="logo" style="font-size:3em">PAUSED</h2>
      <div class="stack"><button class="green" data-a="resume">▶ Resume</button><button data-a="restart">↺ Restart</button>
      ${canPhoto ? '<button class="blue" data-a="photo" data-from="pause">📸 Photo Mode</button>' : ''}
      <div class="row"><span class="seg" style="flex:1">${[['buttons', '◀▶ Buttons'], ['tilt', '📱 Tilt']].map(([v, n]) => `<button class="${save.s.control === v ? 'on' : ''}" data-a="set" data-k="control" data-v="${v}">${n}</button>`).join('')}</span></div>
      <button class="red" data-a="quit">✖ Quit</button></div></div>`;
  }

  s_results(sum) {
    const g = this.game;
    const actions = [];
    if (sum.gp && !sum.gp.final) actions.push(`<button class="green" data-a="next">Next race ▶</button>`);
    else if (sum.gp && sum.gp.final) actions.push(`<button class="green" data-a="quit">Finish cup ▶</button>`);
    else if (sum.boss) actions.push(sum.boss.win ? (sum.boss.cleared ? `<button class="green" data-a="quit">Victory! ▶</button>` : `<button class="green" data-a="next">Next boss ▶</button>`) : `<button class="green" data-a="restart">↺ Try again</button>`);
    else actions.push(`<button class="green" data-a="restart">↺ Race again</button>`);
    actions.push(`<button class="blue" data-a="replay">🎬 Replay</button><button data-a="savereplay">💾 Save replay</button>`);
    if (g.race?.players.length === 1) actions.push(`<button class="pink" data-a="photo" data-from="results">📸 Photo</button>`);
    if (!(sum.gp && sum.gp.final) && !(sum.boss && sum.boss.cleared)) actions.push(`<button class="red" data-a="quit">Menu</button>`);

    let main = '';
    if (sum.mode === 'tt') {
      main = `<div class="big-place">${fmtTime(sum.time)}</div>
        ${sum.newRecord ? '<div class="reward">★ NEW RECORD! ★</div>' : `<div class="hint" style="text-align:center">Best: ${fmtTime(sum.prev)}</div>`}
        <table>${sum.laps.map((l, i) => `<tr><td>Lap ${i + 1}</td><td>${fmtTime(l * 1000)}</td></tr>`).join('')}</table>`;
    } else if (sum.mode === 'coindash') {
      main = `<div class="big-place">🪙 ${sum.dash}</div><div class="reward">coins grabbed!</div>`;
    } else {
      const showStand = sum.gp;
      main = `<table>${sum.rows.map((r) => `<tr class="${r.me ? 'me' : ''}"><td>${ordinal(r.place)}</td><td>${esc(r.name)}${r.p2 ? ' (P2)' : r.me && sum.mode === 'vs' ? ' (P1)' : ''}</td><td>${fmtTime(r.time * 1000)}</td>${r.pts != null ? `<td>+${r.pts}</td>` : ''}</tr>`).join('')}</table>`;
      if (showStand) main += `<h3 style="margin:8px 0 2px">Standings · race ${sum.gp.race}/4</h3><table>${sum.gp.standings.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td>${ordinal(i + 1)}</td><td>${esc(r.name)}</td><td>${r.pts} pts</td></tr>`).join('')}</table>`;
    }
    let head = '';
    if (sum.gp?.final) head = `<div class="big-place">${sum.gp.trophy ? TROPHY[sum.gp.trophy] : '😢'}</div><div class="reward">${sum.gp.trophy ? `${ordinal(sum.gp.pos)} place — cup complete!` : `${ordinal(sum.gp.pos)} place — no trophy this time`}</div>`;
    else if (sum.boss) head = `<div class="big-place">${sum.boss.win ? (sum.boss.cleared ? '👑' : '💥') : '😵'}</div><div class="reward">${sum.boss.win ? (sum.boss.cleared ? 'BOSS RUSH CLEARED!' : `${esc(sum.boss.boss.name)} defeated!`) : `${esc(sum.boss.boss.name)} wins…`}</div>`;
    else if (sum.place) head = `<div class="big-place" style="color:${['#ffd23b', '#d8e4f0', '#e0904a'][sum.place - 1] || '#fff'}">${ordinal(sum.place)}</div>`;
    else if (sum.mode === 'vs') { const w = sum.rows.find((r) => r.me || r.p2); head = `<div class="big-place">${w?.p2 ? 'P2' : 'P1'} WINS!</div>`; }
    return `<div class="screen dim">
      <div class="topbar"><h2>${esc(sum.track.name)}</h2><span class="pill">🪙 ${save.data.coins}</span></div>
      <div class="results"><div class="scroll" style="flex:1">${main}</div>
        <div class="side">${head}${sum.coins ? `<div class="reward">+${sum.coins} 🪙</div>` : ''}${sum.notes.map((n) => `<div class="hint" style="text-align:center;font-weight:900">${esc(n)}</div>`).join('')}</div></div>
      <div class="row actions">${actions.join('')}</div></div>`;
  }

  s_photo() {
    const p = this.game.photo;
    return `<div class="screen clear">
      <div style="display:flex;justify-content:space-between"><button class="back" data-a="photoexit">◀ Back</button><span class="pill star">📸 Photo Mode</span></div>
      <div class="photo-ui">
        <div class="set"><label>Orbit</label><input type="range" min="-3.14" max="3.14" step="0.02" value="${p.yaw}" data-photo="yaw"></div>
        <div class="set"><label>Zoom</label><input type="range" min="18" max="120" step="1" value="${p.dist}" data-photo="dist"></div>
        <div class="set"><label>Height</label><input type="range" min="6" max="60" step="1" value="${p.h}" data-photo="h"></div>
        <div class="set"><label>Filter</label><div class="seg">${['none', 'vivid', 'sepia', 'mono'].map((f) => `<button class="${p.filter === f ? 'on' : ''}" data-a="pfilter" data-v="${f}">${f}</button>`).join('')}</div></div>
        <button class="yellow" data-a="snap" style="min-width:90px">📸 Snap</button>
      </div></div>`;
  }

  after_photo() {
    this.root.querySelectorAll('[data-photo]').forEach((el) => el.addEventListener('input', () => { this.game.photo[el.dataset.photo] = parseFloat(el.value); }));
  }

  s_shot(url) {
    return `<div class="screen dim center"><img class="shot" src="${url}" alt="Your snapshot">
      <div class="row"><a class="btn green" href="${url}" download="pixel-kart-${Date.now()}.png">💾 Save</a>
      ${navigator.share ? '<button class="blue" data-a="shareshot">📤 Share</button>' : ''}<button data-a="go" data-to="photo">◀ Back</button></div>
      <p class="hint">On iPhone: tap Share → Save Image, or long-press the picture.</p></div>`;
  }

  s_replay() {
    const R = this.game.replay;
    return `<div class="screen clear"><div class="replay-ui">
      <button data-a="rcam">🎥 Next racer</button>
      <button data-a="rspeed">${R.speed}× speed</button>
      <button class="red" data-a="rexit">✖ Exit</button></div></div>`;
  }

  /* =============== actions =============== */

  async act(a, d, el) {
    const g = this.game;
    switch (a) {
      case 'start':
        audio.unlock();
        audio.playMusic({ root: 60, scale: 'major', bpm: 152, seed: 5 });
        try { if (document.documentElement.requestFullscreen && !navigator.standalone) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch { /* not allowed */ }
        try { await screen.orientation?.lock?.('landscape'); } catch { /* not supported (iOS) */ }
        this.show('main');
        break;
      case 'go':
        if (d.to === 'tracks-vs') { this.show('tracks', 'vs'); break; }
        if (d.to === 'photo') { this.show('photo'); break; }
        this.show(d.to);
        break;
      case 'mode': this.show('tracks', d.m); break;
      case 'diff': this.state[d.k] = +d.v; this.refresh(); break;
      case 'wtab': this.state.worldTab = +d.v; this.refresh(); break;
      case 'vsai': this.state.vsAi = +d.v; this.refresh(); break;
      case 'vsdiff': this.state.vsDiff = +d.v; this.refresh(); break;
      case 'p2': this.state.vsP2 = d.v; this.show('tracks', 'vs'); break;
      case 'gp':
        if (d.locked) { audio.sfx('deny'); this.toast('Win all 7 cups or find 16 ⭐ to unlock!'); break; }
        await this.ensureTilt();
        g.startGP(+d.w, this.state.diff);
        break;
      case 'track': {
        if (d.locked) { audio.sfx('deny'); this.toast('Win all 7 cups or find 16 ⭐ to unlock!'); break; }
        await this.ensureTilt();
        const opts = { diff: d.m === 'vs' ? this.state.vsDiff : 1, ai: this.state.vsAi };
        if (d.m === 'vs') {
          const ch = CHARACTERS.find((c) => c.id === this.state.vsP2 && c.id !== save.data.kart.character) || CHARACTERS.find((c) => c.id !== save.data.kart.character);
          opts.p2cfg = { character: ch.id, chassis: 'standard', wheels: 'standard', glider: 'classic', paint: ch.paint, decal: 'stripes', horn: 'beep' };
        }
        g.startSingle(d.m, +d.w, +d.k, opts);
        break;
      }
      case 'bossgo': await this.ensureTilt(); g.startBossRush(this.state.diff); break;
      case 'gtab': this.state.garageTab = d.v; this.refresh(); break;
      case 'buy': this.buy(d.cat, d.id, +d.p); break;
      case 'paint': save.data.kart.paint = d.v; save.write(); this.refresh(); break;
      case 'horn': audio.sfx('horn', save.data.kart.horn); break;
      case 'claim': { const n = save.claimDaily(+d.i); if (n) { audio.sfx('buy'); this.toast(`+${n} coins!`); } this.refresh(); break; }
      case 'recw': this.state.recWorld = +d.v; this.state.recKind = 0; this.refresh(); break;
      case 'reck': this.state.recKind = +d.v; this.refresh(); break;
      case 'share': {
        const code = save.shareCode(d.t);
        document.getElementById('codebox').innerHTML = `<p class="hint">Send this code to a friend:</p><textarea readonly>${esc(code)}</textarea>`;
        try { await navigator.clipboard.writeText(code); this.toast('Code copied!'); } catch { /* clipboard blocked */ }
        break;
      }
      case 'friend': {
        const code = prompt("Paste your friend's Pixel Kart time code:");
        if (!code) break;
        try { this.toast(save.addFriendCode(code), 2600); this.refresh(); } catch (e) { audio.sfx('deny'); this.toast(e.message, 2600); }
        break;
      }
      case 'watch': { const rep = save.replays().find((r) => String(r.id) === d.id); if (rep) g.watchReplay(rep, 'replays'); break; }
      case 'delrep': save.deleteReplay(+d.id); this.refresh(); break;
      case 'set':
        save.s[d.k] = d.v; save.write();
        if (d.k === 'control' && d.v === 'tilt') { const ok = await input.requestTilt(); if (!ok) this.toast('Tilt permission was not granted'); input.tiltBase = null; }
        g.applySettings();
        this.refresh();
        break;
      case 'toggle': save.s[d.k] = !save.s[d.k]; save.write(); g.applySettings(); this.refresh(); break;
      case 'calib': await input.requestTilt(); input.calibrate(); this.toast('Tilt centered'); break;
      case 'export': {
        const code = save.exportCode();
        document.getElementById('codebox').innerHTML = `<textarea readonly>${esc(code)}</textarea>`;
        try { await navigator.clipboard.writeText(code); this.toast('Save code copied!'); } catch { /* ignore */ }
        break;
      }
      case 'import': {
        const code = prompt('Paste a Pixel Kart save code (this replaces your current progress):');
        if (!code) break;
        try { save.importCode(code); g.applySettings(); this.toast('Save loaded!'); this.refresh(); } catch (e) { this.toast('Invalid save code'); }
        break;
      }
      case 'push': try { await save.cloudPush(); this.toast('Uploaded to cloud ☁️'); } catch (e) { this.toast(e.message, 2600); } break;
      case 'pull': try { const changed = await save.cloudPull(); this.toast(changed ? 'Cloud save loaded!' : 'Already up to date'); g.applySettings(); this.refresh(); } catch (e) { this.toast(e.message, 2600); } break;
      case 'resume': g.resume(); break;
      case 'restart': g.restart(); break;
      case 'quit': g.quit(); break;
      case 'next': g.next(); break;
      case 'photo': g.enterPhoto(d.from); break;
      case 'photoexit': g.exitPhoto(); break;
      case 'pfilter': g.photo.filter = d.v; this.refresh(); break;
      case 'snap': { const url = g.snapPhoto(); audio.sfx('star'); this.lastShot = url; this.show('shot', url); break; }
      case 'shareshot': {
        try {
          const blob = await (await fetch(this.lastShot)).blob();
          const file = new File([blob], 'pixel-kart.png', { type: 'image/png' });
          if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: 'Pixel Kart' });
          else await navigator.share({ title: 'Pixel Kart', text: 'Check out my Pixel Kart photo!' });
        } catch { /* user cancelled */ }
        break;
      }
      case 'replay': g.watchReplay(null, 'results'); break;
      case 'savereplay': this.toast(g.saveReplay() ? 'Replay saved 🎬' : 'Could not save (storage full)'); break;
      case 'rcam': g.replay.follow = (g.replay.follow + 1) % g.replay.n; break;
      case 'rspeed': g.replay.speed = g.replay.speed === 1 ? 2 : g.replay.speed === 2 ? 0.5 : 1; this.refresh(); break;
      case 'rexit': g.exitReplay(); break;
    }
  }

  async ensureTilt() {
    if (save.s.control === 'tilt') await input.requestTilt();
  }

  buy(cat, id, price) {
    const k = save.data.kart;
    const field = { chars: 'character', chassis: 'chassis', wheels: 'wheels', gliders: 'glider', decals: 'decal', horns: 'horn' }[cat];
    const owned = cat === 'chars' ? save.charUnlocked(CHARACTERS.find((c) => c.id === id)) : save.owns(cat, id);
    if (!owned) {
      if (!confirm(`Unlock for ${price} coins?`)) return;
      if (!save.spend(price)) { audio.sfx('deny'); this.toast(`Need ${price - save.data.coins} more coins`); return; }
      save.grant(cat, id);
      audio.sfx('buy');
      this.toast('Unlocked!');
    }
    k[field] = id;
    if (cat === 'chars') k.paint = CHARACTERS.find((c) => c.id === id).paint;
    if (cat === 'horns') audio.sfx('horn', id);
    save.write();
    this.refresh();
  }

  /* =============== touch controls =============== */

  buildControls(race) {
    const c = this.controls;
    if (!race || race.mode === 'replay') { c.innerHTML = ''; c.classList.remove('active'); input.bindLayer(null); return; }
    const tilt = save.s.control === 'tilt';
    const L = 'calc(14px + var(--sl))', R = 'calc(14px + var(--sr))', B = 'calc(14px + var(--sb))';
    const btn = (act, p, cls, label, style) => `<div class="tb ${cls}" data-act="${act}" data-p="${p}" style="${style}">${label}</div>`;
    let h = '';
    const u = (n) => `calc(${n}px * var(--ui))`;
    if (race.mode === 'vs') {
      h += btn('left', 0, 'arrow', '◀', `left:${L};bottom:${B}`);
      h += btn('right', 0, 'arrow', '▶', `left:calc(${L} + ${u(88)});bottom:${B}`);
      h += btn('drift', 0, 'drift', 'Drift', `left:calc(${L} + ${u(44)});bottom:calc(${B} + ${u(92)})`);
      h += btn('item', 0, 'item small', '🎁', `left:${L};bottom:calc(${B} + ${u(180)})`);
      h += btn('right', 1, 'arrow', '▶', `right:${R};bottom:${B}`);
      h += btn('left', 1, 'arrow', '◀', `right:calc(${R} + ${u(88)});bottom:${B}`);
      h += btn('drift', 1, 'drift', 'Drift', `right:calc(${R} + ${u(44)});bottom:calc(${B} + ${u(92)})`);
      h += btn('item', 1, 'item small', '🎁', `right:${R};bottom:calc(${B} + ${u(180)})`);
      h += btn('pause', 0, 'small', 'II', `left:50%;top:calc(6px + var(--st));transform:translateX(-50%)`);
    } else {
      if (!tilt) {
        h += btn('left', 0, 'arrow big', '◀', `left:${L};bottom:${B}`);
        h += btn('right', 0, 'arrow big', '▶', `left:calc(${L} + ${u(108)});bottom:${B}`);
        h += btn('item', 0, 'item', 'Item', `right:calc(${R} + ${u(108)});bottom:calc(${B} + ${u(36)})`);
      } else {
        h += btn('item', 0, 'item big', 'Item', `left:${L};bottom:${B}`);
        h += btn('brake', 0, 'brake', 'Brake', `left:calc(${L} + ${u(108)});bottom:${B}`);
      }
      h += btn('drift', 0, 'drift big', 'Drift', `right:${R};bottom:${B}`);
      if (!tilt) h += btn('brake', 0, 'brake', 'Brake', `right:calc(${R} + ${u(20)});bottom:calc(${B} + ${u(108)})`);
      h += btn('pause', 0, 'small', 'II', `left:calc(50% + ${u(44)});top:calc(6px + var(--st))`);
      h += btn('horn', 0, 'small', '📯', `left:calc(50% + ${u(96)});top:calc(6px + var(--st))`);
    }
    c.innerHTML = h;
    c.classList.add('active');
    input.bindLayer(c);
  }
}

export const ui = new UI();
export { getAssets };
