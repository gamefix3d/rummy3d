// Shared GameFix3D QR helpers: encode text to a module matrix / SVG / RGBA pixels (no DOM needed).
import qrcode from 'qrcode-generator';

// 'L' keeps dense payloads (LAN connection codes) as small as possible; 'M' is friendlier for short links.
export function qrMatrix(text, ecl = 'M') {
  const qr = qrcode(0, ecl);
  qr.addData(String(text), 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const rows = [];
  for (let r = 0; r < n; r++) {
    const row = [];
    for (let c = 0; c < n; c++) row.push(qr.isDark(r, c));
    rows.push(row);
  }
  return rows;
}

export function qrSvg(text, { ecl = 'M', margin = 4, dark = '#0b1020', light = '#ffffff' } = {}) {
  const m = qrMatrix(text, ecl);
  const n = m.length;
  const size = n + margin * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!m[r][c]) { c++; continue; }
      let end = c;
      while (end < n && m[r][end]) end++;
      d += `M${c + margin} ${r + margin}h${end - c}v1h-${end - c}z`;
      c = end;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${size}" height="${size}" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}

// Raw RGBA pixels (used by tests and by anything that wants to rasterise without a canvas).
export function qrToRgba(text, { ecl = 'M', scale = 4, margin = 4 } = {}) {
  const m = qrMatrix(text, ecl);
  const n = m.length;
  const dim = (n + margin * 2) * scale;
  const data = new Uint8ClampedArray(dim * dim * 4).fill(255);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!m[r][c]) continue;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const x = (c + margin) * scale + dx;
          const y = (r + margin) * scale + dy;
          const i = (y * dim + x) * 4;
          data[i] = 11; data[i + 1] = 16; data[i + 2] = 32; data[i + 3] = 255;
        }
      }
    }
  }
  return { data, width: dim, height: dim };
}
