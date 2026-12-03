// Shared GameFix3D "Focus mode": only the game field stays on screen, the side panel and header are hidden.
// Gameplay controls that live in the side panel are marked with `data-focus-keep` in index.html; while focused they
// are MOVED (not cloned, so ids and listeners survive) into a compact dock under the field and put back on exit.
// Self-initialising: `import './focus.js'` is all a game needs.

const STORE_KEY = 'gf3d.focus';
const STYLE_ID = 'gf3d-focus-styles';

// Keeps only outermost nodes (a kept card that contains kept buttons must move once, as a whole).
export function pickTopLevel(nodes, contains = (a, b) => a.contains(b)) {
  return nodes.filter((n) => !nodes.some((o) => o !== n && contains(o, n)));
}

// Alt+F toggles; Escape leaves. Plain letters stay free for the games' own shortcuts.
export function focusKeyAction(e, active) {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey) return null;
  const t = e.target;
  const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));
  if (typing) return null;
  if (e.altKey && e.code === 'KeyF') return 'toggle';
  if (e.key === 'Escape' && active) return 'exit';
  return null;
}

const CSS = `
  .gf3d-focus-btn { display: inline-flex; align-items: center; gap: 6px; padding: 7px 12px; border-radius: 12px; font-size: .75rem; font-weight: 600; color: #d4d4d8; cursor: pointer; background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.12); transition: background .15s, color .15s, border-color .15s; white-space: nowrap; }
  .gf3d-focus-btn:hover { background: rgba(255,255,255,.1); color: #fff; }
  .gf3d-focus-btn:focus-visible { outline: 2px solid #34d399; outline-offset: 2px; }
  .gf3d-focus-btn svg { width: 14px; height: 14px; }
  .gf3d-header-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
  #gf3d-focus-bar, #gf3d-focus-dock { display: none; }
  body.gf3d-focus > header { display: none !important; }
  body.gf3d-focus main { grid-template-columns: minmax(0, 1fr) !important; max-width: none !important; padding: 0 10px 8px !important; gap: 8px !important; }
  body.gf3d-focus main > section:first-child { min-height: 0 !important; }
  body.gf3d-focus main aside { display: none !important; }
  body.gf3d-focus #gf3d-focus-bar { position: relative; z-index: 20; display: flex; align-items: center; gap: 10px; flex-shrink: 0; padding: 8px 12px 6px; }
  #gf3d-focus-bar .gf3d-fb-title { font-weight: 800; font-size: .9rem; letter-spacing: -.01em; color: #f4f4f5; text-decoration: none; display: inline-flex; align-items: center; gap: 8px; }
  #gf3d-focus-bar .gf3d-fb-title img, #gf3d-focus-bar .gf3d-fb-title svg { width: 22px; height: 22px; }
  #gf3d-focus-bar .gf3d-fb-chip { min-width: 0; flex: 1; font-size: .72rem; color: #a1a1aa; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  body.gf3d-focus #gf3d-focus-dock.gf3d-has-items { position: relative; z-index: 20; display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: center; gap: 10px; flex-shrink: 0; max-height: 36vh; overflow-y: auto; padding: 8px 12px 10px; margin: 0 10px 8px; border-radius: 16px; background: rgba(9,12,22,.82); border: 1px solid rgba(255,255,255,.1); backdrop-filter: blur(8px); }
  body.gf3d-focus #gf3d-focus-dock.gf3d-collapsed { display: none; }
  #gf3d-focus-dock > * { margin: 0 !important; max-width: 100%; }
  #gf3d-focus-dock .card { padding: 8px 10px; }
  #gf3d-focus-dock .card-title { margin-bottom: 4px; }
  #gf3d-focus-dock .hidden { display: none !important; }
  #gf3d-focus-dock .w-full { width: auto !important; min-width: 9rem; }
`;

const ICON_IN = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4"/></svg>';
const ICON_OUT = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4"/></svg>';

function init() {
  const main = document.querySelector('body > main');
  const header = document.querySelector('body > header');
  if (!main || !header || document.getElementById('gf3d-focus-bar')) return null;

  if (!document.getElementById(STYLE_ID)) {
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  // Header toggle: wrap everything right of the logo so the header's two-column layout is unchanged.
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'gf3d-focus-btn';
  toggle.dataset.focus = 'toggle';
  toggle.title = 'Focus mode: show only the game field (Alt+F)';
  toggle.setAttribute('aria-pressed', 'false');
  toggle.innerHTML = `${ICON_IN}<span>Focus</span>`;
  let right = header.querySelector('.gf3d-header-right');
  if (!right) {
    right = document.createElement('div');
    right.className = 'gf3d-header-right';
    [...header.children].slice(1).forEach((n) => right.appendChild(n));
    header.appendChild(right);
  }
  right.appendChild(toggle);

  // Slim bar shown instead of the header while focused.
  const bar = document.createElement('div');
  bar.id = 'gf3d-focus-bar';
  const title = header.querySelector('h1')?.textContent?.trim() || document.title.split('·')[0].trim();
  const home = document.createElement('a');
  home.className = 'gf3d-fb-title';
  home.href = header.querySelector('a[href]')?.getAttribute('href') || '/';
  home.title = 'Back to GameFix3D';
  home.textContent = title;
  const chip = document.createElement('span');
  chip.className = 'gf3d-fb-chip';
  chip.dataset.focus = 'chip';
  const dockBtn = document.createElement('button');
  dockBtn.type = 'button';
  dockBtn.className = 'gf3d-focus-btn';
  dockBtn.dataset.focus = 'dock-toggle';
  dockBtn.setAttribute('aria-expanded', 'true');
  dockBtn.textContent = 'Controls';
  dockBtn.hidden = true;
  const exit = document.createElement('button');
  exit.type = 'button';
  exit.className = 'gf3d-focus-btn';
  exit.dataset.focus = 'exit';
  exit.title = 'Show the side panel again (Esc)';
  exit.innerHTML = `${ICON_OUT}<span>Exit focus</span>`;
  const soundBtn = document.createElement('button');
  soundBtn.type = 'button';
  soundBtn.className = 'gf3d-focus-btn';
  soundBtn.dataset.focus = 'sound';
  soundBtn.hidden = true;
  bar.append(home, chip, soundBtn, dockBtn, exit);
  document.body.insertBefore(bar, main);

  const dock = document.createElement('div');
  dock.id = 'gf3d-focus-dock';
  dock.dataset.focus = 'dock';
  dock.setAttribute('role', 'group');
  dock.setAttribute('aria-label', 'Game controls');
  main.after(dock);

  let active = false;
  let moved = []; // [{ el, marker }]

  const relayout = () => {
    // Canvas sizing is driven by window resize in most games (ResizeObserver in the rest); nudge both.
    requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    });
  };

  const activeTabToPlay = () => {
    const play = header.querySelector('[data-tab="play"]');
    if (play && play.getAttribute('aria-selected') === 'false') play.click();
  };

  const mirrorP2P = () => {
    const s = document.querySelector('[data-p2p="status"]');
    chip.textContent = s && s.closest('[data-p2p-panel]') && !/^Not connected$/i.test(s.textContent.trim()) ? s.textContent.trim() : '';
  };
  let mo = null;

  const enter = () => {
    if (active) return;
    active = true;
    activeTabToPlay();
    const nodes = pickTopLevel([...document.querySelectorAll('main [data-focus-keep]')]);
    moved = nodes.map((el) => {
      const marker = document.createComment('gf3d-focus');
      el.before(marker);
      dock.appendChild(el);
      return { el, marker };
    });
    dock.classList.toggle('gf3d-has-items', moved.length > 0);
    dock.classList.remove('gf3d-collapsed');
    dockBtn.hidden = moved.length === 0;
    dockBtn.setAttribute('aria-expanded', 'true');
    const headerSound = header.querySelector('[data-sfx="toggle"]');
    soundBtn.hidden = !headerSound;
    if (headerSound) soundBtn.textContent = headerSound.textContent;
    document.body.classList.add('gf3d-focus');
    toggle.setAttribute('aria-pressed', 'true');
    try { localStorage.setItem(STORE_KEY, '1'); } catch { /* private mode */ }
    const status = document.querySelector('[data-p2p="status"]');
    mirrorP2P();
    if (status) { mo = new MutationObserver(mirrorP2P); mo.observe(status, { childList: true, characterData: true, subtree: true }); }
    document.dispatchEvent(new CustomEvent('gf3d:focus', { detail: { active: true } }));
    relayout();
  };

  const leave = () => {
    if (!active) return;
    active = false;
    mo?.disconnect();
    mo = null;
    for (const { el, marker } of moved.reverse()) {
      marker.replaceWith(el);
    }
    moved = [];
    dock.classList.remove('gf3d-has-items');
    document.body.classList.remove('gf3d-focus');
    toggle.setAttribute('aria-pressed', 'false');
    try { localStorage.removeItem(STORE_KEY); } catch { /* ignore */ }
    document.dispatchEvent(new CustomEvent('gf3d:focus', { detail: { active: false } }));
    relayout();
  };

  const set = (on) => (on ? enter() : leave());
  toggle.addEventListener('click', () => set(!active));
  exit.addEventListener('click', leave);
  soundBtn.addEventListener('click', () => {
    const hs = header.querySelector('[data-sfx="toggle"]');
    hs?.click();
    soundBtn.textContent = hs?.textContent || '';
  });
  dockBtn.addEventListener('click', () => {
    const collapsed = dock.classList.toggle('gf3d-collapsed');
    dockBtn.setAttribute('aria-expanded', String(!collapsed));
    relayout();
  });
  window.addEventListener('keydown', (e) => {
    const action = focusKeyAction(e, active);
    if (action === 'toggle') { e.preventDefault(); set(!active); }
    else if (action === 'exit' && !document.querySelector('[role="dialog"], .gf3d-qr-layer, .gf3d-scan-layer')) leave();
  });

  const api = { enter, leave, toggle: () => set(!active), get active() { return active; } };
  let want = false;
  try { want = new URLSearchParams(location.search).has('focus') || localStorage.getItem(STORE_KEY) === '1'; } catch { /* ignore */ }
  if (want) requestAnimationFrame(enter);
  return api;
}

let instance = null;
const boot = () => { instance = init(); if (instance) window.__gf3dFocus = instance; };
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
export const focusMode = () => instance;
