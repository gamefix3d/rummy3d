// Shared GameFix3D sound effects: tiny synthesised one-shots (no audio files), a global mute persisted in
// localStorage ('gf3d.sound') and a header toggle. `sfx.play('name')` is all a game needs.
// Recipes are plain data (see `recipe`) so they can be unit-tested without an AudioContext.

const STORE_KEY = 'gf3d.sound';
const MAX_VOICES = 24;

const jit = (rng, base, pct) => base * (1 + (rng() * 2 - 1) * pct);

const tone = (at, dur, f0, { f1 = null, wave = 'sine', gain = 0.3, attack = 0.004, lp = 0 } = {}) => ({ kind: 'tone', at, dur, f0, f1, wave, gain, attack, lp });
const noise = (at, dur, f0, { f1 = null, type = 'bandpass', q = 1, gain = 0.3, attack = 0.002 } = {}) => ({ kind: 'noise', at, dur, f0, f1, type, q, gain, attack });

const woodTok = (rng, at, { body = 220, snap = 900, vol = 1 } = {}) => [
  noise(at, 0.05, jit(rng, snap, 0.12), { q: 1.4, gain: 0.55 * vol }),
  tone(at, 0.1, jit(rng, body, 0.06), { f1: body * 0.55, gain: 0.45 * vol }),
];

const cardSwish = (rng, at, vol = 1) => [
  noise(at, 0.09, jit(rng, 5200, 0.1), { f1: 1800, type: 'highpass', q: 0.7, gain: 0.35 * vol, attack: 0.004 }),
  noise(at + 0.07, 0.025, 3000, { q: 2, gain: 0.18 * vol }),
];

const chipClick = (rng, at, vol = 1) => [
  noise(at, 0.03, jit(rng, 4200, 0.1), { q: 3, gain: 0.5 * vol }),
  tone(at, 0.16, jit(rng, 2600, 0.04), { gain: 0.1 * vol, wave: 'triangle' }),
  tone(at, 0.07, jit(rng, 1200, 0.05), { f1: 700, gain: 0.25 * vol }),
];

const diceClack = (rng, at, vol = 1) => [
  noise(at, 0.035, jit(rng, 2600, 0.25), { q: 2.2, gain: 0.5 * vol }),
  tone(at, 0.05, jit(rng, 1500, 0.2), { f1: 800, gain: 0.22 * vol, wave: 'triangle' }),
];

const bell = (at, f, dur, gain) => [
  tone(at, dur, f, { gain, wave: 'sine', attack: 0.003 }),
  tone(at, dur * 0.7, f * 2.01, { gain: gain * 0.3, wave: 'sine' }),
];

const RECIPES = {
  click: (r) => [noise(0, 0.025, jit(r, 3200, 0.1), { q: 3, gain: 0.35 }), tone(0, 0.04, jit(r, 1700, 0.05), { gain: 0.15, wave: 'triangle' })],
  select: (r) => [tone(0, 0.08, jit(r, 660, 0.03), { gain: 0.22 }), tone(0.055, 0.1, jit(r, 880, 0.03), { gain: 0.22 })],
  deselect: (r) => [tone(0, 0.07, jit(r, 700, 0.03), { f1: 480, gain: 0.18 })],
  move: (r) => woodTok(r, 0, { body: 210, snap: 850 }),
  place: (r) => woodTok(r, 0, { body: 150, snap: 600, vol: 1.15 }),
  stone: (r) => [noise(0, 0.03, jit(r, 1900, 0.1), { q: 2.5, gain: 0.45 }), tone(0, 0.09, jit(r, 520, 0.05), { f1: 380, gain: 0.3, wave: 'triangle' })],
  slide: (r) => [noise(0, 0.2, jit(r, 700, 0.1), { f1: 2200, type: 'lowpass', q: 0.8, gain: 0.22, attack: 0.03 })],
  capture: (r) => [
    ...woodTok(r, 0, { body: 140, snap: 700, vol: 1.2 }),
    noise(0.02, 0.1, 3400, { type: 'highpass', q: 0.8, gain: 0.3 }),
    tone(0.03, 0.22, 110, { f1: 55, gain: 0.35 }),
  ],
  clack: (r) => diceClack(r, 0),
  flip: (r) => [noise(0, 0.07, jit(r, 3500, 0.1), { f1: 6000, q: 1.2, gain: 0.3 }), tone(0.05, 0.04, 900, { gain: 0.1, wave: 'triangle' })],
  deal: (r) => cardSwish(r, 0),
  shuffle: (r) => Array.from({ length: 7 }, (_, i) => cardSwish(r, i * 0.07, 0.8)).flat(),
  chip: (r) => chipClick(r, 0),
  chips: (r) => Array.from({ length: 4 }, (_, i) => chipClick(r, i * 0.055, 0.8)).flat(),
  dice: (r) => {
    const v = [];
    let t = 0;
    for (let i = 0; i < 9; i++) {
      v.push(...diceClack(r, t, 0.9 - i * 0.05));
      t += 0.045 + i * 0.012 + r() * 0.02;
    }
    return v;
  },
  bounce: (r) => [tone(0, 0.16, jit(r, 190, 0.08), { f1: 70, gain: 0.5 }), noise(0, 0.04, 800, { q: 1, gain: 0.3 })],
  hit: (r) => [noise(0, 0.08, jit(r, 500, 0.15), { type: 'lowpass', q: 0.9, gain: 0.5 }), tone(0, 0.2, jit(r, 120, 0.1), { f1: 50, gain: 0.55 })],
  pop: (r) => [tone(0, 0.07, jit(r, 500, 0.08), { f1: 950, gain: 0.3 })],
  good: (r) => [tone(0, 0.12, 523, { wave: 'triangle', gain: 0.22 }), tone(0.08, 0.12, 659, { wave: 'triangle', gain: 0.22 }), tone(0.16, 0.22, 784, { wave: 'triangle', gain: 0.24 })],
  bad: (r) => [tone(0, 0.14, jit(r, 150, 0.04), { f1: 110, wave: 'sawtooth', gain: 0.22, lp: 700 }), tone(0.11, 0.2, 120, { f1: 80, wave: 'sawtooth', gain: 0.22, lp: 600 })],
  error: (r) => [tone(0, 0.09, 180, { wave: 'square', gain: 0.12, lp: 900 }), tone(0.1, 0.09, 150, { wave: 'square', gain: 0.12, lp: 900 })],
  turn: (r) => [tone(0, 0.1, 740, { gain: 0.15, wave: 'triangle' }), tone(0.07, 0.14, 988, { gain: 0.15, wave: 'triangle' })],
  check: (r) => [tone(0, 0.1, 880, { wave: 'square', gain: 0.1, lp: 2400 }), tone(0.12, 0.14, 1175, { wave: 'square', gain: 0.1, lp: 2400 })],
  chime: (r) => [...bell(0, 659, 0.35, 0.2), ...bell(0.09, 830, 0.35, 0.2), ...bell(0.18, 988, 0.5, 0.22)],
  cash: (r) => [...bell(0, 1568, 0.3, 0.2), ...bell(0.09, 2093, 0.55, 0.22), noise(0.09, 0.25, 7000, { type: 'highpass', q: 0.6, gain: 0.08 })],
  coin: (r) => [tone(0, 0.08, 1319, { gain: 0.2, wave: 'square', lp: 3500 }), tone(0.07, 0.3, 1760, { gain: 0.2, wave: 'square', lp: 3500 })],
  tick: (r) => [tone(0, 0.018, jit(r, 1300, 0.04), { gain: 0.2, wave: 'square', lp: 2500 })],
  flag: (r) => [tone(0, 0.05, 900, { gain: 0.2, wave: 'triangle' }), tone(0.04, 0.12, 640, { gain: 0.2, wave: 'triangle' }), noise(0, 0.03, 2400, { q: 2, gain: 0.2 })],
  reveal: (r) => [noise(0, 0.14, 400, { f1: 1600, q: 1, gain: 0.22, attack: 0.02 }), tone(0.02, 0.1, 600, { f1: 900, gain: 0.1 })],
  whoosh: (r) => [noise(0, 0.3, jit(r, 500, 0.1), { f1: 2600, q: 0.9, gain: 0.3, attack: 0.08 })],
  explode: (r) => [noise(0, 0.9, 900, { f1: 120, type: 'lowpass', q: 0.8, gain: 0.7, attack: 0.005 }), tone(0, 0.7, 90, { f1: 28, gain: 0.6, wave: 'sine' }), noise(0.02, 0.18, 4000, { type: 'highpass', gain: 0.25 })],
  wheel: (r) => {
    const v = [];
    let t = 0;
    let gap = 0.06;
    while (t < 2.2) {
      v.push(noise(t, 0.02, jit(r, 3000, 0.1), { q: 4, gain: 0.3 }), tone(t, 0.03, 1900, { gain: 0.12, wave: 'triangle' }));
      t += gap;
      gap *= 1.09;
    }
    v.push(noise(t, 0.05, 1400, { q: 2, gain: 0.45 }), tone(t, 0.14, 260, { f1: 140, gain: 0.35 }));
    return v;
  },
  ratchet: (r) => Array.from({ length: 3 }, (_, i) => noise(i * 0.025, 0.02, jit(r, 2800, 0.1), { q: 3, gain: 0.3 })).concat([tone(0.075, 0.09, 190, { f1: 100, gain: 0.35 })]),
  twist: (r) => [noise(0, 0.12, 1500, { f1: 800, q: 1.8, gain: 0.25, attack: 0.01 }), ...woodTok(r, 0.1, { body: 240, snap: 1400, vol: 0.9 })],
  buy: (r) => [...chipClick(r, 0), ...bell(0.1, 1175, 0.3, 0.16)],
  jail: (r) => [tone(0, 0.2, 140, { wave: 'square', gain: 0.14, lp: 600 }), noise(0.02, 0.25, 700, { q: 3, gain: 0.3 }), tone(0.2, 0.3, 100, { f1: 70, wave: 'square', gain: 0.14, lp: 500 })],
  lock: (r) => [noise(0, 0.04, 1800, { q: 3, gain: 0.4 }), tone(0.05, 0.12, 320, { f1: 200, gain: 0.35, wave: 'triangle' })],
  puck: (r) => [noise(0, 0.03, 2200, { q: 2.5, gain: 0.45 }), tone(0, 0.08, 420, { f1: 300, gain: 0.3, wave: 'triangle' })],
  goal: (r) => [tone(0, 0.5, 110, { f1: 60, gain: 0.5 }), ...bell(0.05, 784, 0.5, 0.18), ...bell(0.15, 1047, 0.6, 0.2)],
  pocket: (r) => [tone(0, 0.12, 260, { f1: 90, gain: 0.5 }), noise(0, 0.06, 600, { type: 'lowpass', gain: 0.3 }), tone(0.16, 0.05, 700, { f1: 500, gain: 0.15, wave: 'triangle' })],
  strike: (r) => [noise(0, 0.5, 1200, { f1: 300, type: 'lowpass', gain: 0.6, attack: 0.003 }), ...Array.from({ length: 8 }, (_, i) => woodTok(r, 0.02 + i * 0.04 + r() * 0.03, { body: 300 + i * 25, snap: 1500, vol: 0.7 })).flat()],
};

export const SFX_NAMES = Object.keys(RECIPES);

// Pure description of a sound: [{kind:'tone'|'noise', at, dur, f0, f1, gain, ...}]
export function recipe(name, rng = Math.random) {
  const make = RECIPES[name];
  return make ? make(rng) : null;
}

export class SFX {
  constructor({ ctxFactory, storage, now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()), rng = Math.random, log = false } = {}) {
    this.ctxFactory = ctxFactory || (() => {
      const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
      return AC ? new AC() : null;
    });
    this.storage = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    this.now = now;
    this.rng = rng;
    this.log = log;
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.last = new Map();
    this.voices = 0;
    this.listeners = new Set();
    let stored = null;
    try { stored = this.storage?.getItem(STORE_KEY); } catch { /* private mode */ }
    this.enabled = stored !== 'off';
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setEnabled(on) {
    this.enabled = !!on;
    try { this.storage?.setItem(STORE_KEY, this.enabled ? 'on' : 'off'); } catch { /* ignore */ }
    for (const fn of this.listeners) fn(this.enabled);
    return this.enabled;
  }

  toggle() {
    const on = this.setEnabled(!this.enabled);
    if (on) this.play('select');
    return on;
  }

  // Browsers only start audio after a user gesture; call from a pointer/key handler.
  unlock() {
    if (!this.enabled) return;
    const ctx = this._ctx();
    if (ctx && ctx.state === 'suspended') ctx.resume?.().catch?.(() => {});
  }

  _ctx() {
    if (this.ctx) return this.ctx;
    try {
      this.ctx = this.ctxFactory();
    } catch {
      this.ctx = null;
    }
    if (!this.ctx) return null;
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = 0.7;
    const comp = c.createDynamicsCompressor?.();
    if (comp) { this.master.connect(comp); comp.connect(c.destination); } else this.master.connect(c.destination);
    const len = Math.floor(c.sampleRate ? c.sampleRate * 1.2 : 44100);
    this.noiseBuf = c.createBuffer(1, len, c.sampleRate || 44100);
    const data = this.noiseBuf.getChannelData?.(0);
    if (data) for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return c;
  }

  play(name, { vol = 1, rate = 1, delay = 0, throttleMs = 30 } = {}) {
    if (this.log && typeof window !== 'undefined') (window.__sfxLog ||= []).push({ name, t: Date.now() });
    if (!this.enabled) return false;
    const rec = recipe(name, this.rng);
    if (!rec) return false;
    const t = this.now();
    if (t - (this.last.get(name) ?? -1e9) < throttleMs) return false;
    this.last.set(name, t);
    const ctx = this._ctx();
    if (!ctx) return false;
    if (ctx.state === 'suspended') ctx.resume?.().catch?.(() => {});
    const v = Math.min(1.5, Math.max(0, vol));
    const base = ctx.currentTime + 0.005 + delay;
    for (const voice of rec) {
      if (this.voices >= MAX_VOICES) break;
      this._voice(ctx, voice, base, v, rate);
    }
    return true;
  }

  _voice(ctx, v, base, vol, rate) {
    const at = base + v.at / rate;
    const dur = v.dur / rate;
    const end = at + dur;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, v.gain * vol), at + Math.min(v.attack, dur * 0.5));
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    let src;
    let chain;
    if (v.kind === 'tone') {
      src = ctx.createOscillator();
      src.type = v.wave;
      src.frequency.setValueAtTime(v.f0 * rate, at);
      if (v.f1) src.frequency.exponentialRampToValueAtTime(Math.max(10, v.f1 * rate), end);
      chain = src;
      if (v.lp) {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = v.lp;
        src.connect(lp);
        chain = lp;
      }
    } else {
      src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = v.type;
      f.Q.value = v.q;
      f.frequency.setValueAtTime(v.f0 * rate, at);
      if (v.f1) f.frequency.exponentialRampToValueAtTime(Math.max(20, v.f1 * rate), end);
      src.connect(f);
      chain = f;
    }
    chain.connect(g);
    g.connect(this.master);
    this.voices += 1;
    src.onended = () => { this.voices = Math.max(0, this.voices - 1); };
    if (v.kind === 'noise') src.start(at, this.rng() * 0.8, dur + 0.02);
    else src.start(at);
    if (v.kind === 'tone') src.stop(end + 0.02);
  }
}

const E2E = typeof location !== 'undefined' && /[?&]e2e\b/.test(location.search);
export const sfx = new SFX({ log: E2E });

// Header "Sound" toggle, next to the Focus button when there is one.
function mountToggle() {
  const header = document.querySelector('body > header');
  if (!header || header.querySelector('[data-sfx="toggle"]')) return;
  if (!document.getElementById('gf3d-sfx-styles')) {
    const st = document.createElement('style');
    st.id = 'gf3d-sfx-styles';
    st.textContent = `.gf3d-sfx-btn{display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:12px;font-size:.75rem;font-weight:600;color:#d4d4d8;cursor:pointer;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);transition:background .15s,color .15s;white-space:nowrap}.gf3d-sfx-btn:hover{background:rgba(255,255,255,.1);color:#fff}.gf3d-sfx-btn[aria-pressed="false"]{color:#71717a}.gf3d-sfx-btn:focus-visible{outline:2px solid #34d399;outline-offset:2px}.gf3d-header-right{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}`;
    document.head.appendChild(st);
  }
  let right = header.querySelector('.gf3d-header-right');
  if (!right) {
    right = document.createElement('div');
    right.className = 'gf3d-header-right';
    [...header.children].slice(1).forEach((n) => right.appendChild(n));
    header.appendChild(right);
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'gf3d-sfx-btn';
  btn.dataset.sfx = 'toggle';
  const paint = (on) => {
    btn.setAttribute('aria-pressed', String(on));
    btn.title = on ? 'Sound effects on (click to mute)' : 'Sound effects muted (click to unmute)';
    btn.textContent = on ? '🔊 Sound' : '🔇 Muted';
  };
  paint(sfx.enabled);
  sfx.onChange(paint);
  btn.addEventListener('click', () => sfx.toggle());
  right.insertBefore(btn, right.firstChild);
}

if (typeof document !== 'undefined') {
  const boot = () => {
    mountToggle();
    const unlock = () => sfx.unlock();
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true, passive: true });
    // Every ordinary button gets a soft click; games add data-sfx="off" to a button that plays its own sound.
    document.addEventListener('click', (e) => {
      const el = e.target.closest?.('button, [role="button"], [role="tab"], select');
      if (!el || el.disabled || el.closest('[data-sfx="off"]') || el.dataset.sfx === 'toggle') return;
      sfx.play('click', { vol: 0.55 });
    }, true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
  if (E2E) window.__sfx = sfx;
}
