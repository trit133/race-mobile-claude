// WebAudio chiptune: procedural per-world songs, retro SFX, crunchy engines.
import { mulberry32 } from './util.js';

const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10], lydian: [0, 2, 4, 6, 7, 9, 11],
};
const PROGS = [[0, 5, 3, 4], [0, 3, 4, 0], [5, 3, 0, 4], [0, 4, 5, 3], [0, 6, 5, 4], [0, 3, 0, 4]];
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.musicVol = 0.6; this.sfxVol = 0.8; this.voices = true;
    this.song = null; this.step = 0; this.nextTime = 0; this.timer = null;
    this.engines = [];
    this.beatListeners = [];
    this.lastVoice = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const c = this.ctx;
      this.master = c.createGain(); this.master.gain.value = 0.9; this.master.connect(c.destination);
      this.mGain = c.createGain(); this.mGain.gain.value = this.musicVol * 0.5; this.mGain.connect(this.master);
      this.sGain = c.createGain(); this.sGain.gain.value = this.sfxVol; this.sGain.connect(this.master);
      const len = c.sampleRate;
      this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      // stepped curve -> "pixel" distortion for engines
      this.crush = new Float32Array(256);
      for (let i = 0; i < 256; i++) { const x = i / 128 - 1; this.crush[i] = Math.round(x * 4) / 4; }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    // iOS: play a silent buffer inside the gesture
    const b = this.ctx.createBufferSource(); b.buffer = this.ctx.createBuffer(1, 1, 22050); b.connect(this.ctx.destination); b.start();
  }

  setVolumes(music, sfx, voices) {
    this.musicVol = music; this.sfxVol = sfx; this.voices = voices;
    if (this.ctx) { this.mGain.gain.value = music * 0.5; this.sGain.gain.value = sfx; }
  }

  /* ----- music ----- */

  makeSong(spec) {
    const rng = mulberry32(spec.seed * 991);
    const scale = SCALES[spec.scale] || SCALES.major;
    const prog = PROGS[Math.floor(rng() * PROGS.length)];
    const note = (deg, oct = 0) => spec.root + scale[((deg % 7) + 7) % 7] + 12 * (oct + Math.floor(deg / 7));
    const bars = 8, steps = 16;
    const lead = [], bass = [], arp = [], drum = [];
    const motifs = [0, 1].map(() => {
      const m = [];
      for (let s = 0; s < steps; s++) {
        const strong = s % 4 === 0;
        if (!strong && rng() < 0.45) { m.push(null); continue; }
        m.push({ deg: strong ? [0, 2, 4][Math.floor(rng() * 3)] : Math.floor(rng() * 7), len: rng() < 0.3 ? 2 : 1, oct: rng() < 0.2 ? 1 : 0 });
      }
      return m;
    });
    for (let b = 0; b < bars; b++) {
      const chord = prog[b % 4];
      const mot = motifs[(b >> 1) & 1];
      for (let s = 0; s < steps; s++) {
        const m = mot[s];
        lead.push(m && !(b === bars - 1 && s > 11) ? note(chord + m.deg, 1 + m.oct) : null);
        bass.push(s % 4 === 0 ? note(chord, -1) : s % 4 === 2 ? note(chord, -1) + 12 : null);
        arp.push(note(chord + [0, 2, 4, 7][s % 4], 0));
        let dr = 0;
        if (s === 0 || s === 8 || (s === 10 && rng() < 0.5)) dr |= 1;
        if (s === 4 || s === 12) dr |= 2;
        if (s % 2 === 0) dr |= 4;
        drum.push(dr);
      }
    }
    return { bpm: spec.bpm, lead, bass, arp, drum, len: bars * steps };
  }

  playMusic(spec) {
    if (!this.ctx) return;
    this.stopMusic();
    this.song = this.makeSong(spec);
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.songStart = this.nextTime;
    this.timer = setInterval(() => this.schedule(), 25);
  }

  stopMusic() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null; this.song = null;
  }

  get stepDur() { return this.song ? 60 / this.song.bpm / 4 : 0.1; }

  // Fraction (0..1) of how close "now" is to a quarter-note beat. 1 = on the beat.
  beatCloseness() {
    if (!this.song || !this.ctx) return 0;
    const beat = this.stepDur * 4;
    const t = (((this.ctx.currentTime - this.songStart) % beat) + beat) % beat;
    const d = Math.min(t, beat - t) / beat;
    return Math.max(0, 1 - d * 5);
  }

  beatPhase() {
    if (!this.song || !this.ctx) return 0;
    const beat = this.stepDur * 4;
    return ((((this.ctx.currentTime - this.songStart) % beat) + beat) % beat) / beat;
  }

  schedule() {
    const c = this.ctx, s = this.song;
    if (!s) return;
    while (this.nextTime < c.currentTime + 0.12) {
      const i = this.step % s.len, t = this.nextTime, sd = this.stepDur;
      if (s.lead[i] != null) this.voice('square', mtof(s.lead[i]), t, sd * 1.7, 0.09, this.mGain, 0.125);
      if (s.bass[i] != null) this.voice('triangle', mtof(s.bass[i]), t, sd * 1.6, 0.28, this.mGain);
      this.voice('square', mtof(s.arp[i]), t, sd * 0.6, 0.025, this.mGain, 0.25);
      const dr = s.drum[i];
      if (dr & 1) this.kick(t);
      if (dr & 2) this.noiseHit(t, 0.12, 0.18, 1800, this.mGain);
      if (dr & 4) this.noiseHit(t, 0.03, 0.05, 7000, this.mGain);
      this.nextTime += sd;
      this.step++;
    }
  }

  voice(type, freq, t, dur, vol, dest, duty) {
    const c = this.ctx;
    const o = c.createOscillator();
    if (type === 'square' && duty && duty !== 0.5) o.setPeriodicWave(this.pulse(duty));
    else o.type = type;
    o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.setValueAtTime(vol, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.02);
  }

  pulse(duty) {
    this.pulses = this.pulses || {};
    if (this.pulses[duty]) return this.pulses[duty];
    const n = 32, re = new Float32Array(n), im = new Float32Array(n);
    for (let k = 1; k < n; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
    return (this.pulses[duty] = this.ctx.createPeriodicWave(re, im));
  }

  kick(t) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
    const g = c.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    o.connect(g); g.connect(this.mGain); o.start(t); o.stop(t + 0.16);
  }

  noiseHit(t, dur, vol, freq, dest, sweepTo) {
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = freq > 3000 ? 'highpass' : 'bandpass'; f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest || this.sGain);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
  }

  /* ----- sfx ----- */

  tone(freq, dur, type = 'square', vol = 0.2, slideTo = null, delay = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.sGain); o.start(t); o.stop(t + dur + 0.02);
  }

  sfx(name, arg) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    switch (name) {
      case 'coin': this.tone(988, 0.06, 'square', 0.12); this.tone(1319, 0.18, 'square', 0.12, null, 0.06); break;
      case 'box': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.08, 'square', 0.1, null, i * 0.04)); break;
      case 'tick': this.tone(1400 + Math.random() * 400, 0.03, 'square', 0.05); break;
      case 'got': this.tone(784, 0.08, 'square', 0.12); this.tone(1175, 0.15, 'square', 0.12, null, 0.08); break;
      case 'use': this.noiseHit(t, 0.25, 0.25, 800, null, 4000); break;
      case 'boost': this.noiseHit(t, 0.5, 0.3, 400, null, 3000); this.tone(220, 0.4, 'sawtooth', 0.08, 880); break;
      case 'mini-turbo': this.tone(arg === 3 ? 660 : arg === 2 ? 520 : 400, 0.25, 'square', 0.12, 1200); this.noiseHit(t, 0.3, 0.15, 900, null, 3000); break;
      case 'spark': this.tone(arg === 3 ? 1568 : arg === 2 ? 1175 : 880, 0.06, 'square', 0.07); break;
      case 'hit': this.tone(600, 0.4, 'square', 0.18, 80); this.noiseHit(t, 0.2, 0.2, 1200); break;
      case 'bump': this.tone(180, 0.08, 'square', 0.12, 90); break;
      case 'explode': this.noiseHit(t, 0.7, 0.5, 1200, null, 60); this.tone(120, 0.5, 'sawtooth', 0.2, 30); break;
      case 'missile': this.tone(300, 0.6, 'sawtooth', 0.08, 900); break;
      case 'freeze': for (let i = 0; i < 6; i++) this.tone(1800 + i * 300, 0.12, 'triangle', 0.08, null, i * 0.04); break;
      case 'lightning': this.noiseHit(t, 0.6, 0.5, 3000, null, 200); this.tone(80, 0.6, 'sawtooth', 0.2, 40); break;
      case 'shield': this.tone(400, 0.3, 'triangle', 0.15, 1200); break;
      case 'giant': this.tone(110, 0.8, 'square', 0.15, 220); break;
      case 'mini': this.tone(1200, 0.3, 'square', 0.1, 2400); break;
      case 'magnet': this.tone(300, 0.4, 'triangle', 0.15, 600); this.tone(450, 0.4, 'triangle', 0.1, 900, 0.05); break;
      case 'jump': this.tone(300, 0.15, 'square', 0.1, 700); break;
      case 'land': this.noiseHit(t, 0.1, 0.15, 500); break;
      case 'splash': this.noiseHit(t, 0.6, 0.35, 1500, null, 300); break;
      case 'fall': this.tone(900, 0.8, 'square', 0.12, 100); break;
      case 'count': this.tone(arg ? 880 : 440, arg ? 0.6 : 0.2, 'square', 0.18); break;
      case 'lap': [659, 784, 988].forEach((f, i) => this.tone(f, 0.1, 'square', 0.13, null, i * 0.08)); break;
      case 'finish': [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, i === 5 ? 0.5 : 0.12, 'square', 0.15, null, i * 0.11)); break;
      case 'lose': [392, 370, 349, 330].forEach((f, i) => this.tone(f, 0.25, 'square', 0.13, null, i * 0.2)); break;
      case 'click': this.tone(1200, 0.04, 'square', 0.08); break;
      case 'buy': [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.1, 'square', 0.12, null, i * 0.06)); break;
      case 'deny': this.tone(200, 0.2, 'square', 0.12, 150); break;
      case 'star': [1047, 1319, 1568, 2093, 1568, 2093].forEach((f, i) => this.tone(f, 0.12, 'square', 0.12, null, i * 0.07)); break;
      case 'beat': this.tone(2093, 0.05, 'square', 0.08); break;
      case 'horn': this.horn(arg); break;
    }
  }

  horn(kind) {
    switch (kind) {
      case 'beep': this.tone(880, 0.1, 'square', 0.15); this.tone(880, 0.12, 'square', 0.15, null, 0.15); break;
      case 'duck': this.tone(700, 0.25, 'square', 0.15, 450); this.tone(800, 0.2, 'square', 0.12, 500, 0.25); break;
      case 'airhorn': [233, 277, 311].forEach((f) => this.tone(f, 0.7, 'sawtooth', 0.09)); break;
      case 'meow': this.tone(600, 0.15, 'square', 0.12, 900); this.tone(900, 0.3, 'square', 0.12, 500, 0.15); break;
      default: this.tone(330, 0.3, 'square', 0.12); this.tone(392, 0.3, 'square', 0.1);
    }
  }

  say(text, pitch = 1.3) {
    if (!this.voices || !window.speechSynthesis) return;
    const now = performance.now();
    if (now - this.lastVoice < 1500) return;
    this.lastVoice = now;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.pitch = Math.min(2, pitch); u.rate = 1.25; u.volume = this.sfxVol;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch { /* speech unavailable */ }
  }

  /* ----- engines ----- */

  startEngines(n) {
    this.stopEngines();
    if (!this.ctx) return;
    const c = this.ctx;
    for (let i = 0; i < n; i++) {
      const o1 = c.createOscillator(); o1.type = 'sawtooth';
      const o2 = c.createOscillator(); o2.type = 'square';
      const sh = c.createWaveShaper(); sh.curve = this.crush;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
      const g = c.createGain(); g.gain.value = 0;
      const pan = c.createStereoPanner ? c.createStereoPanner() : null;
      o1.connect(sh); o2.connect(sh); sh.connect(f); f.connect(g);
      if (pan) { pan.pan.value = n > 1 ? (i ? 0.6 : -0.6) : 0; g.connect(pan); pan.connect(this.sGain); } else g.connect(this.sGain);
      o1.start(); o2.start();
      this.engines.push({ o1, o2, g, f });
    }
  }

  setEngine(i, speed, throttle, boosting) {
    const e = this.engines[i];
    if (!e) return;
    const t = this.ctx.currentTime;
    const f = 45 + speed * 0.55 + (boosting ? 40 : 0);
    e.o1.frequency.setTargetAtTime(f, t, 0.05);
    e.o2.frequency.setTargetAtTime(f * 0.5 + 3, t, 0.05);
    e.f.frequency.setTargetAtTime(500 + speed * 6, t, 0.08);
    e.g.gain.setTargetAtTime((0.035 + throttle * 0.035) * (this.engines.length > 1 ? 0.7 : 1), t, 0.05);
  }

  stopEngines() {
    for (const e of this.engines) { try { e.o1.stop(); e.o2.stop(); } catch { /* already stopped */ } e.g.disconnect(); }
    this.engines = [];
  }
}

export const audio = new AudioEngine();
