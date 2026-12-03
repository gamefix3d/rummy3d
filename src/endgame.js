// Shared premium end-game celebration & result overlay for GameFix3D
const STYLE_ID = 'gf3d-endgame-styles';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .gf3d-eg-layer {
      position: absolute;
      inset: 0;
      z-index: 40;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      pointer-events: auto;
      background: radial-gradient(circle at center, rgba(6, 10, 20, 0.42) 0%, rgba(4, 7, 15, 0.68) 100%);
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
      animation: gf3dEgFadeIn 280ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }
    .gf3d-eg-layer.is-floating {
      align-items: flex-start;
      padding-top: 20px;
      background: transparent;
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
      pointer-events: none;
    }
    .gf3d-eg-layer.is-closing {
      animation: gf3dEgFadeOut 220ms ease-in forwards;
    }
    .gf3d-eg-canvas {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: 1;
    }
    .gf3d-eg-card {
      position: relative;
      z-index: 2;
      width: min(390px, 100%);
      border-radius: 20px;
      padding: 24px 24px 20px;
      text-align: center;
      color: #f8fafc;
      background: linear-gradient(165deg, rgba(17, 24, 39, 0.92) 0%, rgba(9, 13, 24, 0.95) 100%);
      border: 1px solid rgba(255, 255, 255, 0.14);
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.14);
      animation: gf3dEgPop 380ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
      overflow: hidden;
    }
    .gf3d-eg-layer.is-floating .gf3d-eg-card {
      width: min(340px, 92%);
      padding: 14px 18px;
      border-radius: 16px;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.14);
    }
    .gf3d-eg-glow {
      position: absolute;
      top: -60px;
      left: 50%;
      transform: translateX(-50%);
      width: 240px;
      height: 160px;
      border-radius: 999px;
      filter: blur(36px);
      opacity: 0.42;
      pointer-events: none;
      animation: gf3dEgPulse 2.6s ease-in-out infinite;
    }
    .gf3d-eg-card[data-outcome="win"] { border-color: rgba(250, 204, 21, 0.38); }
    .gf3d-eg-card[data-outcome="win"] .gf3d-eg-glow { background: radial-gradient(circle, #fbbf24 0%, #10b981 60%, transparent 100%); }
    .gf3d-eg-card[data-outcome="loss"] { border-color: rgba(244, 63, 94, 0.34); }
    .gf3d-eg-card[data-outcome="loss"] .gf3d-eg-glow { background: radial-gradient(circle, #f43f5e 0%, #64748b 70%, transparent 100%); opacity: 0.28; }
    .gf3d-eg-card[data-outcome="draw"] { border-color: rgba(56, 189, 248, 0.35); }
    .gf3d-eg-card[data-outcome="draw"] .gf3d-eg-glow { background: radial-gradient(circle, #38bdf8 0%, #94a3b8 70%, transparent 100%); opacity: 0.3; }
    .gf3d-eg-card[data-outcome="round"] { border-color: rgba(52, 211, 153, 0.42); }
    .gf3d-eg-card[data-outcome="round"] .gf3d-eg-glow { background: radial-gradient(circle, #34d399 0%, #fbbf24 70%, transparent 100%); opacity: 0.35; }

    .gf3d-eg-badge {
      position: relative;
      width: 58px;
      height: 58px;
      margin: 0 auto 12px;
      border-radius: 16px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.14);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
      animation: gf3dEgBadge 520ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .gf3d-eg-layer.is-floating .gf3d-eg-badge {
      width: 40px;
      height: 40px;
      margin-bottom: 8px;
      border-radius: 12px;
    }
    .gf3d-eg-title {
      position: relative;
      margin: 0;
      font-size: 1.5rem;
      font-weight: 800;
      letter-spacing: -0.02em;
      line-height: 1.15;
    }
    .gf3d-eg-layer.is-floating .gf3d-eg-title {
      font-size: 1.18rem;
    }
    .gf3d-eg-card[data-outcome="win"] .gf3d-eg-title {
      background: linear-gradient(135deg, #fef08a 0%, #fbbf24 45%, #34d399 100%);
      -webkit-background-clip: text;
      background-clip: text;
      color: transparent;
    }
    .gf3d-eg-card[data-outcome="loss"] .gf3d-eg-title {
      background: linear-gradient(135deg, #fda4af 0%, #f43f5e 65%, #e2e8f0 100%);
      -webkit-background-clip: text;
      background-clip: text;
      color: transparent;
    }
    .gf3d-eg-card[data-outcome="draw"] .gf3d-eg-title {
      background: linear-gradient(135deg, #bae6fd 0%, #38bdf8 55%, #e2e8f0 100%);
      -webkit-background-clip: text;
      background-clip: text;
      color: transparent;
    }
    .gf3d-eg-card[data-outcome="round"] .gf3d-eg-title {
      background: linear-gradient(135deg, #a7f3d0 0%, #34d399 50%, #fde68a 100%);
      -webkit-background-clip: text;
      background-clip: text;
      color: transparent;
    }
    .gf3d-eg-sub {
      position: relative;
      margin: 6px 0 0;
      font-size: 0.9rem;
      color: #cbd5e1;
      line-height: 1.4;
    }
    .gf3d-eg-stats {
      position: relative;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 8px;
      margin-top: 14px;
    }
    .gf3d-eg-stat {
      padding: 6px 12px;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.09);
      font-size: 0.78rem;
      color: #94a3b8;
    }
    .gf3d-eg-stat strong {
      display: block;
      font-size: 0.95rem;
      color: #f8fafc;
      font-weight: 700;
      margin-top: 1px;
    }
    .gf3d-eg-actions {
      position: relative;
      display: flex;
      gap: 10px;
      margin-top: 18px;
      justify-content: center;
    }
    .gf3d-eg-btn {
      flex: 1;
      padding: 10px 14px;
      border-radius: 11px;
      font-size: 0.85rem;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid rgba(255, 255, 255, 0.14);
      transition: transform 120ms ease, background 150ms ease, border-color 150ms ease;
    }
    .gf3d-eg-btn:hover { transform: translateY(-1px); }
    .gf3d-eg-btn:active { transform: translateY(0); }
    .gf3d-eg-btn-primary {
      background: linear-gradient(135deg, #10b981 0%, #059669 100%);
      color: #ffffff;
      border-color: rgba(52, 211, 153, 0.5);
      box-shadow: 0 6px 20px rgba(16, 185, 129, 0.35);
    }
    .gf3d-eg-btn-primary:hover {
      background: linear-gradient(135deg, #34d399 0%, #10b981 100%);
    }
    .gf3d-eg-btn-secondary {
      background: rgba(255, 255, 255, 0.07);
      color: #e2e8f0;
    }
    .gf3d-eg-btn-secondary:hover {
      background: rgba(255, 255, 255, 0.12);
    }
    @keyframes gf3dEgFadeIn { from { opacity: 0; } to { opacity: 1; } }
    @keyframes gf3dEgFadeOut { from { opacity: 1; } to { opacity: 0; } }
    @keyframes gf3dEgPop {
      from { opacity: 0; transform: translateY(14px) scale(0.92); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes gf3dEgBadge {
      0% { opacity: 0; transform: scale(0.5) rotate(-12deg); }
      70% { transform: scale(1.08) rotate(3deg); }
      100% { opacity: 1; transform: scale(1) rotate(0deg); }
    }
    @keyframes gf3dEgPulse {
      0%, 100% { opacity: 0.36; transform: translateX(-50%) scale(1); }
      50% { opacity: 0.56; transform: translateX(-50%) scale(1.08); }
    }
  `;
  document.head.appendChild(style);
}

function getBadgeSvg(outcome) {
  if (outcome === 'win' || outcome === 'round') {
    return `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/>
      <path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/>
      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/>
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>
    </svg>`;
  }
  if (outcome === 'loss') {
    return `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fb7185" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>
      <path d="m14.5 9.5-5 5"/><path d="m9.5 9.5 5 5"/>
    </svg>`;
  }
  return `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
    <path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/>
    <path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/>
    <path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/>
  </svg>`;
}

const soundMuted = () => {
  try { return localStorage.getItem('gf3d.sound') === 'off'; } catch { return false; }
};
let audioCtx = null;
function playEndgameSound(outcome) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});

    const now = audioCtx.currentTime;
    const notes =
      outcome === 'win' ? [523.25, 659.25, 783.99, 987.77, 1174.66]
      : outcome === 'round' ? [523.25, 783.99, 1046.5]
      : outcome === 'draw' ? [392.0, 587.33]
      : [392.0, 329.63, 261.63];

    notes.forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = outcome === 'loss' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.085);
      gain.gain.setValueAtTime(0.0001, now + i * 0.085);
      gain.gain.exponentialRampToValueAtTime(0.075, now + i * 0.085 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.085 + 0.42);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + i * 0.085);
      osc.stop(now + i * 0.085 + 0.45);
    });
  } catch {
    // Ignore audio context errors
  }
}

function startParticles(canvas, outcome) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w: rect.width || 600, h: rect.height || 400 };
  };

  let { w, h } = resize();
  const onResize = () => { ({ w, h } = resize()); };
  window.addEventListener('resize', onResize);

  const particles = [];
  const winColors = ['#fbbf24', '#34d399', '#38bdf8', '#f472b6', '#a78bfa', '#fde047'];
  const drawColors = ['#38bdf8', '#94a3b8', '#bae6fd', '#e2e8f0'];
  const lossColors = ['#fb7185', '#f43f5e', '#64748b', '#94a3b8'];

  const spawnBurst = (cx, cy, count, palette, mode) => {
    for (let i = 0; i < count; i++) {
      const angle = mode === 'ember'
        ? -Math.PI / 2 + (Math.random() - 0.5) * 1.4
        : Math.random() * Math.PI * 2;
      const speed = mode === 'ember'
        ? 0.6 + Math.random() * 1.8
        : 2.5 + Math.random() * 6.5;
      particles.push({
        x: mode === 'ember' ? Math.random() * w : cx,
        y: mode === 'ember' ? h * (0.75 + Math.random() * 0.25) : cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (mode === 'confetti' ? 3.2 : 0),
        w: mode === 'confetti' ? 6 + Math.random() * 5 : 3 + Math.random() * 3,
        h: mode === 'confetti' ? 4 + Math.random() * 4 : 3 + Math.random() * 3,
        color: palette[Math.floor(Math.random() * palette.length)],
        alpha: 1,
        decay: mode === 'ember' ? 0.005 + Math.random() * 0.006 : 0.006 + Math.random() * 0.007,
        gravity: mode === 'confetti' ? 0.14 : mode === 'ember' ? -0.02 : 0.04,
        drag: mode === 'confetti' ? 0.985 : 0.99,
        tilt: Math.random() * Math.PI * 2,
        tiltSpeed: (Math.random() - 0.5) * 0.22,
        mode,
      });
    }
  };

  if (outcome === 'win') {
    spawnBurst(w * 0.25, h * 0.45, 55, winColors, 'confetti');
    spawnBurst(w * 0.75, h * 0.45, 55, winColors, 'confetti');
    setTimeout(() => {
      if (canvas.isConnected) spawnBurst(w * 0.5, h * 0.35, 50, winColors, 'confetti');
    }, 220);
  } else if (outcome === 'round') {
    spawnBurst(w * 0.5, h * 0.2, 42, winColors, 'confetti');
  } else if (outcome === 'draw') {
    spawnBurst(w * 0.5, h * 0.45, 36, drawColors, 'mote');
  } else {
    spawnBurst(w * 0.5, h * 0.8, 36, lossColors, 'ember');
  }

  let rafId = 0;
  const tick = () => {
    ctx.clearRect(0, 0, w, h);
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.vx *= p.drag;
      p.vy = p.vy * p.drag + p.gravity;
      p.x += p.vx;
      p.y += p.vy;
      p.tilt += p.tiltSpeed;
      p.alpha -= p.decay;
      if (p.alpha <= 0.01) {
        particles.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.translate(p.x, p.y);
      if (p.mode === 'confetti') {
        ctx.rotate(p.tilt);
        ctx.scale(1, Math.cos(p.tilt * 1.3));
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.w * 0.65, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();
      }
      ctx.restore();
    }
    if (particles.length > 0) {
      rafId = requestAnimationFrame(tick);
    }
  };
  rafId = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', onResize);
  };
}

const activeOverlays = new WeakMap();

export function hideEndgame(container) {
  const target = container || document.body;
  const current = activeOverlays.get(target);
  if (!current) return;
  activeOverlays.delete(target);
  if (current.timer) clearTimeout(current.timer);
  if (current.escHandler) window.removeEventListener('keydown', current.escHandler);
  if (current.stopParticles) current.stopParticles();
  if (current.el && current.el.isConnected) {
    current.el.classList.add('is-closing');
    setTimeout(() => current.el?.remove(), 220);
  }
}

export function showEndgame({
  container,
  outcome = 'win',
  title = 'Game Over',
  subtitle = '',
  stats = [],
  onPlayAgain = null,
  playAgainLabel = 'Play Again',
  viewBoardLabel = 'View Board',
  autoHideMs = 0,
  sound = true,
} = {}) {
  ensureStyles();
  const target = container || document.body;
  hideEndgame(target);

  if (target !== document.body && getComputedStyle(target).position === 'static') {
    target.style.position = 'relative';
  }

  const isFloating = outcome === 'round' || autoHideMs > 0;
  const layer = document.createElement('div');
  layer.className = `gf3d-eg-layer${isFloating ? ' is-floating' : ''}`;
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-live', 'polite');

  const canvas = document.createElement('canvas');
  canvas.className = 'gf3d-eg-canvas';
  layer.appendChild(canvas);

  const card = document.createElement('div');
  card.className = 'gf3d-eg-card';
  card.dataset.outcome = outcome;

  const glow = document.createElement('div');
  glow.className = 'gf3d-eg-glow';
  card.appendChild(glow);

  const badge = document.createElement('div');
  badge.className = 'gf3d-eg-badge';
  badge.innerHTML = getBadgeSvg(outcome);
  card.appendChild(badge);

  const h2 = document.createElement('h2');
  h2.className = 'gf3d-eg-title';
  h2.textContent = title;
  card.appendChild(h2);

  if (subtitle) {
    const p = document.createElement('p');
    p.className = 'gf3d-eg-sub';
    p.textContent = subtitle;
    card.appendChild(p);
  }

  if (Array.isArray(stats) && stats.length > 0) {
    const statsWrap = document.createElement('div');
    statsWrap.className = 'gf3d-eg-stats';
    for (const s of stats) {
      const box = document.createElement('div');
      box.className = 'gf3d-eg-stat';
      const lbl = document.createTextNode(String(s.label ?? ''));
      const val = document.createElement('strong');
      val.textContent = String(s.value ?? '');
      box.appendChild(lbl);
      box.appendChild(val);
      statsWrap.appendChild(box);
    }
    card.appendChild(statsWrap);
  }

  if (!isFloating) {
    const actions = document.createElement('div');
    actions.className = 'gf3d-eg-actions';
    if (typeof onPlayAgain === 'function') {
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'gf3d-eg-btn gf3d-eg-btn-primary';
      playBtn.textContent = playAgainLabel;
      playBtn.addEventListener('click', () => {
        hideEndgame(target);
        onPlayAgain();
      });
      actions.appendChild(playBtn);
    }
    const viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.className = 'gf3d-eg-btn gf3d-eg-btn-secondary';
    viewBtn.textContent = viewBoardLabel;
    viewBtn.addEventListener('click', () => hideEndgame(target));
    actions.appendChild(viewBtn);
    card.appendChild(actions);
  }

  layer.appendChild(card);
  target.appendChild(layer);

  const stopParticles = startParticles(canvas, outcome);
  if (sound && !soundMuted()) playEndgameSound(outcome);

  const entry = { el: layer, stopParticles, timer: null, escHandler: null };
  if (isFloating) {
    const ms = autoHideMs > 0 ? autoHideMs : 2600;
    entry.timer = setTimeout(() => hideEndgame(target), ms);
  } else {
    entry.escHandler = (e) => {
      if (e.key === 'Escape') hideEndgame(target);
    };
    window.addEventListener('keydown', entry.escHandler);
    layer.addEventListener('click', (e) => {
      if (e.target === layer) hideEndgame(target);
    });
  }

  activeOverlays.set(target, entry);
}
