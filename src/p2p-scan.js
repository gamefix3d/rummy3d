// Camera QR scanner modal (BarcodeDetector when available, jsQR otherwise) with an "open image" fallback.
const STYLE_ID = 'gf3d-p2p-scan-styles';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = `
    .gf3d-scan-layer { position: fixed; inset: 0; z-index: 120; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4,7,15,.78); backdrop-filter: blur(6px); animation: gf3dScanIn .2s ease-out; }
    .gf3d-scan-card { width: min(440px, 100%); border-radius: 20px; padding: 18px; color: #f8fafc; background: linear-gradient(165deg, rgba(17,24,39,.96), rgba(9,13,24,.98)); border: 1px solid rgba(255,255,255,.14); box-shadow: 0 24px 64px rgba(0,0,0,.65); }
    .gf3d-scan-video { position: relative; overflow: hidden; border-radius: 14px; background: #000; aspect-ratio: 1 / 1; }
    .gf3d-scan-video video { width: 100%; height: 100%; object-fit: cover; }
    .gf3d-scan-frame { position: absolute; inset: 14%; border: 2px solid rgba(52,211,153,.9); border-radius: 18px; box-shadow: 0 0 0 999px rgba(0,0,0,.35); pointer-events: none; }
    .gf3d-scan-msg { margin-top: 10px; font-size: .8rem; color: #cbd5e1; line-height: 1.4; min-height: 2.2em; }
    .gf3d-scan-actions { margin-top: 12px; display: flex; gap: 8px; }
    .gf3d-scan-actions button, .gf3d-scan-actions label { flex: 1; text-align: center; padding: 9px 12px; border-radius: 11px; font-size: .82rem; font-weight: 600; cursor: pointer; color: #e2e8f0; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.14); }
    .gf3d-scan-actions button:hover, .gf3d-scan-actions label:hover { background: rgba(255,255,255,.14); }
    @keyframes gf3dScanIn { from { opacity: 0 } to { opacity: 1 } }
  `;
  document.head.appendChild(st);
}

export const cameraSupported = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

let jsqrPromise = null;
const loadJsQR = () => (jsqrPromise ||= import('jsqr').then((m) => m.default || m));

async function decodeImageData(imageData) {
  const jsQR = await loadJsQR();
  const hit = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'attemptBoth' });
  return hit?.data || '';
}

export async function decodeQrFromBlob(blob) {
  const bmp = await createImageBitmap(blob);
  const max = 1400;
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k));
  const h = Math.max(1, Math.round(bmp.height * k));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  return decodeImageData(ctx.getImageData(0, 0, w, h));
}

// Opens the scanner; calls onCode(text) once with the first QR payload accepted by `accept` (default: any).
export function openScanner({ title = 'Scan QR code', onCode, accept = () => true } = {}) {
  ensureStyles();
  const layer = document.createElement('div');
  layer.className = 'gf3d-scan-layer';
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-modal', 'true');
  layer.setAttribute('aria-label', title);
  layer.innerHTML = `
    <div class="gf3d-scan-card">
      <div style="font-weight:700;margin-bottom:10px">${title}</div>
      <div class="gf3d-scan-video"><video playsinline muted></video><div class="gf3d-scan-frame"></div></div>
      <div class="gf3d-scan-msg" data-scan="msg">Starting camera…</div>
      <div class="gf3d-scan-actions">
        <label>Open image<input data-scan="file" type="file" accept="image/*" hidden /></label>
        <button type="button" data-scan="close">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(layer);
  const video = layer.querySelector('video');
  const msg = layer.querySelector('[data-scan="msg"]');
  let stream = null;
  let stopped = false;
  let timer = 0;

  const close = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop());
    window.removeEventListener('keydown', onKey, true);
    layer.remove();
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey, true);
  layer.querySelector('[data-scan="close"]').addEventListener('click', close);
  layer.addEventListener('click', (e) => { if (e.target === layer) close(); });

  const deliver = (text) => {
    if (!text || !accept(text)) return false;
    close();
    onCode?.(text);
    return true;
  };

  layer.querySelector('[data-scan="file"]').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    msg.textContent = 'Reading image…';
    try {
      const text = await decodeQrFromBlob(f);
      if (!deliver(text)) msg.textContent = text ? 'That QR code is not a GameFix3D connection code.' : 'No QR code found in that image.';
    } catch {
      msg.textContent = 'Could not read that image.';
    }
  });

  (async () => {
    if (!cameraSupported()) {
      msg.textContent = 'Camera access is not available here (it needs HTTPS and permission). Open an image of the QR code or paste the code instead.';
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
    } catch {
      msg.textContent = 'Could not use the camera (permission denied?). Open an image of the QR code or paste the code instead.';
      return;
    }
    if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
    video.srcObject = stream;
    try { await video.play(); } catch { /* autoplay quirks: frames still flow */ }
    msg.textContent = 'Point the camera at the QR code.';
    const detector = typeof BarcodeDetector === 'function' ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const tick = async () => {
      if (stopped) return;
      try {
        if (video.readyState >= 2 && video.videoWidth) {
          let text = '';
          if (detector) {
            const found = await detector.detect(video);
            text = found[0]?.rawValue || '';
          }
          if (!text) {
            const k = Math.min(1, 900 / Math.max(video.videoWidth, video.videoHeight));
            canvas.width = Math.round(video.videoWidth * k);
            canvas.height = Math.round(video.videoHeight * k);
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            text = await decodeImageData(ctx.getImageData(0, 0, canvas.width, canvas.height));
          }
          if (deliver(text)) return;
        }
      } catch { /* keep scanning */ }
      timer = setTimeout(tick, 160);
    };
    tick();
  })();

  return { close };
}
