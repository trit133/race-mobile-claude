// Touch buttons (multi-touch, slide between buttons), tilt steering and keyboard.
import { clamp } from './util.js';

function newState() {
  return { left: false, right: false, drift: false, brake: false, itemHeld: false, itemPressed: false, hornPressed: false, steer: 0, tilt: 0, kLeft: false, kRight: false, kDrift: false, kBrake: false };
}

export class Input {
  constructor() {
    this.p = [newState(), newState()];
    this.pointers = new Map();
    this.layer = null;
    this.tiltOn = false;
    this.tiltBase = null;
    this.tiltSens = 1;
    this.invertTilt = false;
    this.versus = false;
    this.rawTilt = 0;
    this.onPause = null;
    this._down = (e) => this.ptr(e, true);
    this._move = (e) => this.ptr(e, null);
    this._up = (e) => this.ptr(e, false);
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('deviceorientation', (e) => this.orient(e));
    window.addEventListener('blur', () => this.reset());
  }

  reset() {
    this.p = [newState(), newState()];
    this.pointers.clear();
    if (this.layer) this.layer.querySelectorAll('.pressed').forEach((b) => b.classList.remove('pressed'));
  }

  bindLayer(layer) {
    if (this.layer) {
      for (const [ev, fn] of [['pointerdown', this._down], ['pointermove', this._move], ['pointerup', this._up], ['pointercancel', this._up]]) this.layer.removeEventListener(ev, fn);
    }
    this.layer = layer;
    if (!layer) return;
    for (const [ev, fn] of [['pointerdown', this._down], ['pointermove', this._move], ['pointerup', this._up], ['pointercancel', this._up]]) layer.addEventListener(ev, fn, { passive: false });
  }

  ptr(e, down) {
    if (e.pointerType === 'mouse' && down === null && !(e.buttons & 1)) return;
    e.preventDefault();
    if (down === false) this.pointers.delete(e.pointerId);
    else {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const btn = el && el.closest ? el.closest('[data-act]') : null;
      const prev = this.pointers.get(e.pointerId);
      if (down === true || prev !== undefined) {
        // fresh edge presses for tap-actions
        if (btn && (down === true || prev !== btn)) {
          const pl = this.p[+btn.dataset.p || 0];
          if (btn.dataset.act === 'item') pl.itemPressed = true;
          if (btn.dataset.act === 'horn') pl.hornPressed = true;
          if (btn.dataset.act === 'pause' && this.onPause) this.onPause();
          if (navigator.vibrate && this.vibrate && down === true) navigator.vibrate(8);
        }
        this.pointers.set(e.pointerId, btn);
      }
    }
    this.syncButtons();
  }

  syncButtons() {
    for (const pl of this.p) { pl.left = pl.right = pl.drift = pl.brake = pl.itemHeld = false; }
    const held = new Set(this.pointers.values());
    if (this.layer) this.layer.querySelectorAll('[data-act]').forEach((b) => b.classList.toggle('pressed', held.has(b)));
    for (const b of held) {
      if (!b) continue;
      const pl = this.p[+b.dataset.p || 0];
      const a = b.dataset.act;
      if (a === 'left') pl.left = true;
      else if (a === 'right') pl.right = true;
      else if (a === 'drift') pl.drift = true;
      else if (a === 'brake') pl.brake = true;
      else if (a === 'item') pl.itemHeld = true;
    }
  }

  key(e, down) {
    const k = e.code;
    const P1 = this.p[0], P2 = this.p[1];
    let used = true;
    if (this.versus) {
      switch (k) {
        case 'KeyA': P1.kLeft = down; break;
        case 'KeyD': P1.kRight = down; break;
        case 'KeyS': P1.kBrake = down; break;
        case 'KeyE': P1.kDrift = down; break;
        case 'KeyQ': if (down && !e.repeat) P1.itemPressed = true; break;
        case 'ArrowLeft': P2.kLeft = down; break;
        case 'ArrowRight': P2.kRight = down; break;
        case 'ArrowDown': P2.kBrake = down; break;
        case 'Period': case 'ShiftRight': P2.kDrift = down; break;
        case 'Slash': case 'Enter': if (down && !e.repeat) P2.itemPressed = true; break;
        case 'Escape': case 'KeyP': if (down && this.onPause) this.onPause(); break;
        default: used = false;
      }
    } else {
      switch (k) {
        case 'ArrowLeft': case 'KeyA': P1.kLeft = down; break;
        case 'ArrowRight': case 'KeyD': P1.kRight = down; break;
        case 'ArrowDown': case 'KeyS': P1.kBrake = down; break;
        case 'Space': case 'ShiftLeft': case 'ShiftRight': case 'KeyZ': P1.kDrift = down; break;
        case 'KeyX': case 'ControlLeft': case 'Enter': if (down && !e.repeat) P1.itemPressed = true; break;
        case 'KeyH': if (down && !e.repeat) P1.hornPressed = true; break;
        case 'Escape': case 'KeyP': if (down && this.onPause) this.onPause(); break;
        default: used = false;
      }
    }
    if (used && this.layer) e.preventDefault();
  }

  async requestTilt() {
    const DOE = window.DeviceOrientationEvent;
    if (DOE && typeof DOE.requestPermission === 'function') {
      try { return (await DOE.requestPermission()) === 'granted'; } catch { return false; }
    }
    return !!DOE;
  }

  orient(e) {
    if (e.beta == null) return;
    const ang = (screen.orientation && screen.orientation.angle) ?? window.orientation ?? 90;
    const sign = ang === 90 ? 1 : ang === -90 || ang === 270 ? -1 : 1;
    this.rawTilt = (ang === 0 || ang === 180 ? e.gamma : e.beta * sign);
    this.hasTilt = true;
  }

  calibrate() { this.tiltBase = this.rawTilt; }

  update(dt) {
    for (let i = 0; i < 2; i++) {
      const pl = this.p[i];
      let target = (pl.right || pl.kRight ? 1 : 0) - (pl.left || pl.kLeft ? 1 : 0);
      if (i === 0 && this.tiltOn && !this.versus && this.hasTilt) {
        if (this.tiltBase == null) this.calibrate();
        const deg = (this.rawTilt - this.tiltBase) * (this.invertTilt ? -1 : 1);
        const t = clamp(deg / (22 / this.tiltSens), -1, 1);
        pl.tilt = Math.abs(t) < 0.06 ? 0 : t;
        if (!target) target = pl.tilt;
      }
      const rate = 9;
      pl.steer += clamp(target - pl.steer, -rate * dt, rate * dt);
      if (target === 0 && Math.abs(pl.steer) < 0.05) pl.steer = 0;
    }
  }

  get(i) {
    const pl = this.p[i];
    return { steer: pl.steer, drift: pl.drift || pl.kDrift, brake: pl.brake || pl.kBrake };
  }

  consumeItem(i) { const v = this.p[i].itemPressed; this.p[i].itemPressed = false; return v; }
  consumeHorn(i) { const v = this.p[i].hornPressed; this.p[i].hornPressed = false; return v; }
}

export const input = new Input();
