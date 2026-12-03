import test from 'node:test';
import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import { qrMatrix, qrSvg, qrToRgba } from '../src/qr.js';

const decode = (text, opts) => {
  const img = qrToRgba(text, { scale: 4, ...opts });
  return jsQR(img.data, img.width, img.height)?.data;
};

test('qrMatrix is square, with finder patterns in three corners', () => {
  const m = qrMatrix('hello');
  assert.ok(m.length >= 21);
  assert.ok(m.every((row) => row.length === m.length));
  const n = m.length;
  for (const [r, c] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    assert.ok(m[r][c] && m[r][c + 6] && m[r + 6][c] && m[r + 6][c + 6], 'finder corners are dark');
    assert.ok(m[r + 3][c + 3], 'finder centre is dark');
    assert.ok(!m[r + 1][c + 1], 'finder ring gap is light');
  }
});

test('short invite links survive a QR roundtrip', () => {
  const url = 'https://gamefix3d.github.io/chess3d/?join=ABC234';
  assert.equal(decode(url), url);
  assert.equal(decode(url, { ecl: 'L' }), url);
});

test('long, dense LAN-style payloads survive a QR roundtrip', () => {
  let s = '';
  for (let i = 0; s.length < 900; i++) s += Buffer.from(String(Math.sin(i + 1) * 1e9)).toString('base64url');
  const payload = `https://gamefix3d.github.io/chess3d/?lan=GFOz${s.slice(0, 900)}`;
  assert.equal(decode(payload, { ecl: 'L' }), payload);
});

test('payloads beyond QR capacity throw instead of producing garbage', () => {
  assert.throws(() => qrMatrix('x'.repeat(4000), 'L'));
});

test('qrSvg renders a well-formed, scalable svg with the requested colours', () => {
  const svg = qrSvg('hello', { dark: '#112233', light: '#ffeedd' });
  assert.match(svg, /^<svg [^>]*viewBox="0 0 (\d+) \1"/);
  assert.ok(svg.includes('#112233') && svg.includes('#ffeedd'));
  assert.ok(svg.includes('<path d="M'));
  assert.ok(svg.endsWith('</svg>'));
});

test('qrSvg modules match the matrix exactly', () => {
  const text = 'GameFix3D';
  const m = qrMatrix(text);
  const svg = qrSvg(text, { margin: 2 });
  const d = svg.match(/<path d="([^"]+)"/)[1];
  const dark = new Set();
  for (const [, x, y, w] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    for (let i = 0; i < Number(w); i++) dark.add(`${Number(x) + i - 2},${Number(y) - 2}`);
  }
  let expected = 0;
  m.forEach((row, r) => row.forEach((v, c) => {
    if (v) { expected++; assert.ok(dark.has(`${c},${r}`), `module ${c},${r}`); }
  }));
  assert.equal(dark.size, expected);
});
