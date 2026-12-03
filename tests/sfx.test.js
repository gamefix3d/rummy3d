import test from 'node:test';
import assert from 'node:assert/strict';
import { SFX, SFX_NAMES, recipe } from '../src/sfx.js';

const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };

function fakeCtx() {
  const created = { osc: 0, buf: 0, gain: 0, filter: 0 };
  const node = () => ({ connect() { return this; }, disconnect() {}, gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, frequency: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, Q: { value: 0 }, start() {}, stop() {}, set onended(f) { this._e = f; } });
  const ctx = {
    state: 'running', currentTime: 0, sampleRate: 8000, destination: {}, resumed: 0,
    resume() { this.resumed++; return Promise.resolve(); },
    createGain() { created.gain++; return node(); },
    createOscillator() { created.osc++; return node(); },
    createBiquadFilter() { created.filter++; return node(); },
    createBufferSource() { created.buf++; return node(); },
    createDynamicsCompressor() { return node(); },
    createBuffer(_c, len) { return { getChannelData: () => new Float32Array(len) }; },
  };
  return { ctx, created };
}
const memStore = (init = {}) => { const m = { ...init }; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; }, m }; };
const make = (extra = {}) => { const f = fakeCtx(); let t = 0; const s = new SFX({ ctxFactory: () => f.ctx, storage: memStore(), now: () => (t += 1000), rng: Math.random, ...extra }); return { s, ...f }; };

test('every named recipe is well-formed, bounded and deterministic for a fixed rng', () => {
  assert.ok(SFX_NAMES.length >= 30);
  for (const name of SFX_NAMES) {
    const a = recipe(name, seq([0.1, 0.9, 0.4, 0.6]));
    const b = recipe(name, seq([0.1, 0.9, 0.4, 0.6]));
    assert.deepEqual(a, b, name);
    assert.ok(a.length >= 1 && a.length < 80, `${name} voice count`);
    for (const v of a) {
      assert.ok(v.kind === 'tone' || v.kind === 'noise', name);
      assert.ok(v.at >= 0 && v.dur > 0 && v.at + v.dur <= 3, `${name} timing ${v.at}+${v.dur}`);
      assert.ok(v.gain > 0 && v.gain <= 0.8, `${name} gain ${v.gain}`);
      assert.ok(v.f0 >= 20 && v.f0 <= 12000, `${name} f0 ${v.f0}`);
      if (v.f1) assert.ok(v.f1 >= 20 && v.f1 <= 12000, `${name} f1`);
    }
  }
  assert.equal(recipe('nope'), null);
});

test('rattles and rolls really are several hits; one-shots stay short', () => {
  assert.ok(recipe('dice', () => 0.5).length >= 18);
  assert.ok(recipe('wheel', () => 0.5).length >= 20);
  assert.ok(recipe('shuffle', () => 0.5).length >= 10);
  const end = (n) => Math.max(...recipe(n, () => 0.5).map((v) => v.at + v.dur));
  for (const n of ['click', 'move', 'place', 'flip', 'deal', 'chip', 'tick']) assert.ok(end(n) < 0.4, n);
});

test('play() builds voices for known sounds and returns false for unknown ones', () => {
  const { s, created } = make();
  assert.equal(s.play('move'), true);
  assert.ok(created.osc >= 1 && created.buf >= 1);
  assert.equal(s.play('definitely-not-a-sound'), false);
});

test('muting silences everything, persists, and notifies listeners', () => {
  const storage = memStore();
  const f = fakeCtx();
  const s = new SFX({ ctxFactory: () => f.ctx, storage, now: () => 1e6 });
  const seen = [];
  s.onChange((on) => seen.push(on));
  s.setEnabled(false);
  assert.equal(storage.m['gf3d.sound'], 'off');
  assert.equal(s.play('move'), false);
  assert.equal(f.created.osc + f.created.buf, 0);
  s.setEnabled(true);
  assert.equal(storage.m['gf3d.sound'], 'on');
  assert.equal(s.play('move'), true);
  assert.deepEqual(seen, [false, true]);
  const again = new SFX({ ctxFactory: () => f.ctx, storage: memStore({ 'gf3d.sound': 'off' }) });
  assert.equal(again.enabled, false, 'a stored mute survives reloads');
});

test('identical sounds inside the throttle window are dropped, others are not', () => {
  const f = fakeCtx();
  let t = 0;
  const s = new SFX({ ctxFactory: () => f.ctx, storage: memStore(), now: () => t });
  assert.equal(s.play('click'), true);
  t = 10;
  assert.equal(s.play('click'), false);
  assert.equal(s.play('move'), true);
  t = 100;
  assert.equal(s.play('click'), true);
  t = 101;
  assert.equal(s.play('click', { throttleMs: 0 }), true);
});

test('no audio support degrades silently', () => {
  const s = new SFX({ ctxFactory: () => null, storage: memStore() });
  assert.equal(s.play('move'), false);
  const boom = new SFX({ ctxFactory: () => { throw new Error('blocked'); }, storage: memStore() });
  assert.equal(boom.play('move'), false);
});

test('a suspended context is resumed on play and on unlock', () => {
  const f = fakeCtx();
  f.ctx.state = 'suspended';
  const s = new SFX({ ctxFactory: () => f.ctx, storage: memStore(), now: () => 1e6 });
  s.unlock();
  assert.ok(f.ctx.resumed >= 1);
  s.play('move');
  assert.ok(f.ctx.resumed >= 2);
});

test('volume is clamped and the voice cap protects against floods', () => {
  const { s, created } = make();
  assert.equal(s.play('click', { vol: -5 }), true);
  s.voices = 24;
  const before = created.osc + created.buf;
  s.play('chips');
  assert.equal(created.osc + created.buf, before, 'no voices past the cap');
});

test('toggle flips the state and confirms audibly when turning on', () => {
  const { s } = make();
  assert.equal(s.toggle(), false);
  assert.equal(s.toggle(), true);
});

test('click recipe is subtle compared with gameplay sounds', () => {
  const peak = (n) => Math.max(...recipe(n, () => 0.5).map((v) => v.gain));
  assert.ok(peak('click') < peak('capture'));
});
