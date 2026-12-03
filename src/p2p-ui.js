// Shared GameFix3D "Online" panel. Renders into a container and mirrors a P2PSession's state.
// Two transports: Internet (room code via the PeerJS broker) and Same network (QR / copy-paste codes, no server).
import { buildInviteUrl, buildLanInviteUrl, normalizeRoomCode } from './p2p-core.js';
import { extractLanCode } from './p2p-lan.js';
import { qrSvg } from './qr.js';
import { openScanner } from './p2p-scan.js';

const STYLE_ID = 'gf3d-p2p-ui-styles';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = `
    [data-p2p-panel] .gf3d-tabs { display: flex; gap: 4px; padding: 3px; border-radius: 10px; background: rgba(255,255,255,.05); }
    [data-p2p-panel] .gf3d-tabs.hidden { display: none; }
    [data-p2p-panel] .gf3d-tab { flex: 1; padding: 5px 8px; border-radius: 8px; font-size: .72rem; font-weight: 600; color: #a1a1aa; cursor: pointer; border: 1px solid transparent; transition: background .15s, color .15s; }
    [data-p2p-panel] .gf3d-tab:hover { color: #e4e4e7; }
    [data-p2p-panel] .gf3d-tab[aria-pressed="true"] { color: #6ee7b7; background: rgba(16,185,129,.16); border-color: rgba(52,211,153,.35); }
    [data-p2p-panel] .gf3d-area { width: 100%; resize: none; border-radius: 8px; border: 1px solid rgba(255,255,255,.1); background: rgba(255,255,255,.05); padding: 6px 9px; font-size: .68rem; line-height: 1.3; color: #e4e4e7; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; word-break: break-all; }
    [data-p2p-panel] .gf3d-area:focus { outline: none; border-color: rgba(52,211,153,.6); }
    .gf3d-qr-layer { position: fixed; inset: 0; z-index: 110; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(4,7,15,.78); backdrop-filter: blur(6px); animation: gf3dQrIn .2s ease-out; }
    .gf3d-qr-card { width: min(440px, 100%); max-height: 100%; overflow: auto; text-align: center; border-radius: 20px; padding: 18px 18px 16px; color: #f8fafc; background: linear-gradient(165deg, rgba(17,24,39,.96), rgba(9,13,24,.98)); border: 1px solid rgba(255,255,255,.14); box-shadow: 0 24px 64px rgba(0,0,0,.65); }
    .gf3d-qr-card h3 { font-size: 1rem; font-weight: 800; margin: 0 0 4px; }
    .gf3d-qr-card p { font-size: .78rem; color: #94a3b8; margin: 0 0 12px; line-height: 1.4; }
    .gf3d-qr-img { width: min(100%, 360px); margin: 0 auto; border-radius: 14px; overflow: hidden; background: #fff; padding: 6px; }
    .gf3d-qr-img svg { display: block; width: 100%; height: auto; }
    .gf3d-qr-text { margin-top: 10px; font-family: ui-monospace, Menlo, monospace; font-size: .85rem; letter-spacing: .25em; color: #a7f3d0; word-break: break-all; }
    .gf3d-qr-actions { margin-top: 14px; display: flex; gap: 8px; }
    .gf3d-qr-actions button { flex: 1; padding: 9px 12px; border-radius: 11px; font-size: .82rem; font-weight: 600; cursor: pointer; color: #e2e8f0; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.14); }
    .gf3d-qr-actions button:hover { background: rgba(255,255,255,.14); }
    .gf3d-qr-actions button[data-primary] { color: #fff; border-color: rgba(52,211,153,.5); background: linear-gradient(135deg, #10b981, #059669); }
    @keyframes gf3dQrIn { from { opacity: 0 } to { opacity: 1 } }
  `;
  document.head.appendChild(st);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove();
    return ok;
  }
}

// On-demand QR modal. `payload` is what gets encoded; `copy` is what the Copy button puts on the clipboard.
export function showQrModal({ title, caption = '', payload, copy = payload, shownText = '', ecl = 'M', copyLabel = 'Copy' } = {}) {
  ensureStyles();
  const layer = document.createElement('div');
  layer.className = 'gf3d-qr-layer';
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-modal', 'true');
  layer.setAttribute('aria-label', title);
  let svg;
  try {
    svg = qrSvg(payload, { ecl });
  } catch {
    svg = '<p style="color:#fda4af;padding:20px">This code is too long for a QR code. Use Copy instead.</p>';
  }
  layer.innerHTML = `
    <div class="gf3d-qr-card">
      <h3></h3>
      <p></p>
      <div class="gf3d-qr-img" data-p2p="qr-svg">${svg}</div>
      ${shownText ? '<div class="gf3d-qr-text"></div>' : ''}
      <div class="gf3d-qr-actions">
        <button type="button" data-qr="copy"></button>
        <button type="button" data-qr="close" data-primary>Done</button>
      </div>
    </div>`;
  layer.dataset.p2p = 'qr-modal';
  layer.dataset.qrPayload = payload;
  layer.querySelector('h3').textContent = title;
  layer.querySelector('p').textContent = caption;
  const textEl = layer.querySelector('.gf3d-qr-text');
  if (textEl) textEl.textContent = shownText;
  const copyBtn = layer.querySelector('[data-qr="copy"]');
  copyBtn.textContent = copyLabel;
  document.body.appendChild(layer);

  const close = () => {
    window.removeEventListener('keydown', onKey, true);
    layer.remove();
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey, true);
  layer.addEventListener('click', (e) => { if (e.target === layer) close(); });
  layer.querySelector('[data-qr="close"]').addEventListener('click', close);
  copyBtn.addEventListener('click', async () => {
    copyBtn.textContent = (await copyText(copy)) ? 'Copied!' : 'Copy failed';
    setTimeout(() => { copyBtn.textContent = copyLabel; }, 1400);
  });
  return { close, el: layer };
}

export function mountP2PPanel(container, session, { title = 'Online Play', hostLabel = 'You are the host', guestLabel = 'You joined as guest', roleHint = null } = {}) {
  if (!container) return { setVisible() {}, destroy() {}, el: null };
  ensureStyles();

  const root = document.createElement('section');
  root.className = 'card compact space-y-2.5 hidden';
  root.dataset.p2pPanel = '';
  root.innerHTML = `
    <h2 class="card-title">${title}</h2>
    <p class="text-[11px] leading-snug text-zinc-400" data-p2p="hint"></p>
    <div class="gf3d-tabs" data-p2p="tabs" role="group" aria-label="Connection type">
      <button type="button" class="gf3d-tab" data-p2p="tab-net" aria-pressed="true">Internet</button>
      <button type="button" class="gf3d-tab" data-p2p="tab-lan" aria-pressed="false">Same network</button>
    </div>

    <div data-p2p="idle-net" class="space-y-2">
      <button type="button" data-p2p="host" class="btn-primary btn-xs w-full">Host a game</button>
      <div class="flex items-center gap-2 text-[10px] uppercase tracking-wider text-zinc-500"><span class="h-px flex-1 bg-white/10"></span>or join<span class="h-px flex-1 bg-white/10"></span></div>
      <div class="flex gap-2">
        <input data-p2p="code-input" type="text" inputmode="text" autocomplete="off" spellcheck="false" maxlength="200" placeholder="Room code or link" aria-label="Room code" class="min-w-0 flex-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs uppercase tracking-widest mono text-zinc-100 placeholder:normal-case placeholder:tracking-normal placeholder:text-zinc-500 focus:border-emerald-400/60 focus:outline-none" />
        <button type="button" data-p2p="join" class="btn-ghost btn-xs">Join</button>
      </div>
    </div>

    <div data-p2p="idle-lan" class="hidden space-y-2">
      <button type="button" data-p2p="host-lan" class="btn-primary btn-xs w-full">Host on this network</button>
      <div class="flex items-center gap-2 text-[10px] uppercase tracking-wider text-zinc-500"><span class="h-px flex-1 bg-white/10"></span>or join<span class="h-px flex-1 bg-white/10"></span></div>
      <textarea data-p2p="lan-join-input" class="gf3d-area" rows="2" spellcheck="false" autocomplete="off" placeholder="Paste the host's link or code" aria-label="Host connection code"></textarea>
      <div class="flex gap-2">
        <button type="button" data-p2p="lan-scan-join" class="btn-ghost btn-xs flex-1">Scan QR</button>
        <button type="button" data-p2p="lan-join" class="btn-ghost btn-xs flex-1">Join</button>
      </div>
      <p class="text-[10px] leading-snug text-zinc-500">No relay server: both devices must be on the same Wi-Fi / LAN. The game page itself still has to be loaded.</p>
    </div>

    <div data-p2p="room" class="hidden space-y-2">
      <div class="rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-center">
        <div class="text-[10px] uppercase tracking-widest text-emerald-300/80">Room code</div>
        <div data-p2p="code" class="mono text-2xl font-extrabold tracking-[0.3em] text-emerald-200">······</div>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <button type="button" data-p2p="copy-code" class="btn-ghost btn-xs">Copy code</button>
        <button type="button" data-p2p="copy-link" class="btn-ghost btn-xs">Copy link</button>
        <button type="button" data-p2p="qr-net" class="btn-ghost btn-xs">Show QR</button>
      </div>
    </div>

    <div data-p2p="lan-share" class="hidden space-y-2">
      <div class="text-[11px] leading-snug text-zinc-300" data-p2p="lan-share-label"></div>
      <div class="grid grid-cols-3 gap-2">
        <button type="button" data-p2p="lan-qr" class="btn-primary btn-xs">Show QR</button>
        <button type="button" data-p2p="lan-copy-link" class="btn-ghost btn-xs">Copy link</button>
        <button type="button" data-p2p="lan-copy-code" class="btn-ghost btn-xs">Copy code</button>
      </div>
    </div>

    <div data-p2p="lan-reply" class="hidden space-y-2">
      <div class="text-[11px] leading-snug text-zinc-300">Step 2 · Enter your friend's reply code</div>
      <textarea data-p2p="lan-answer-input" class="gf3d-area" rows="2" spellcheck="false" autocomplete="off" placeholder="Paste or scan the reply code" aria-label="Guest reply code"></textarea>
      <div class="flex gap-2">
        <button type="button" data-p2p="lan-scan-answer" class="btn-ghost btn-xs flex-1">Scan QR</button>
        <button type="button" data-p2p="lan-connect" class="btn-primary btn-xs flex-1">Connect</button>
      </div>
      <p class="hidden text-[11px] text-rose-300" data-p2p="lan-error" role="alert"></p>
    </div>

    <div class="flex items-center gap-2 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-xs" aria-live="polite">
      <span data-p2p="dot" class="h-2 w-2 shrink-0 rounded-full bg-zinc-500"></span>
      <span data-p2p="status" class="min-w-0 flex-1 text-zinc-300">Not connected</span>
    </div>
    <button type="button" data-p2p="leave" class="btn-ghost btn-xs hidden w-full">Disconnect</button>
  `;
  container.appendChild(root);

  const q = (name) => root.querySelector(`[data-p2p="${name}"]`);
  const el = Object.fromEntries(['hint', 'tabs', 'tab-net', 'tab-lan', 'idle-net', 'idle-lan', 'room', 'code', 'lan-share', 'lan-share-label', 'lan-reply', 'lan-error', 'lan-answer-input', 'lan-join-input', 'dot', 'status', 'leave', 'code-input'].map((n) => [n, q(n)]));
  let tab = 'net';
  let modal = null;
  let autoShownFor = '';

  const hintText = {
    net: 'Play a friend over the internet. One player hosts and shares the code; the other joins.',
    lan: 'Play a friend on the same Wi-Fi / network without any server. Takes two quick code swaps (QR or paste).',
  };

  const closeModal = () => { modal?.close(); modal = null; };

  const lanLink = () => buildLanInviteUrl(window.location, session.lanCode);
  const openLanModal = () => {
    if (!session.lanCode) return;
    const offer = session.role === 'host';
    closeModal();
    modal = showQrModal({
      title: offer ? 'Step 1 · Friend scans this' : 'Step 2 · Host scans this',
      caption: offer
        ? 'Scan with a phone camera (opens this game and joins). Then enter their reply code.'
        : 'The host scans this reply code with “Scan QR” in their Connect step.',
      payload: offer ? lanLink() : session.lanCode,
      copy: offer ? lanLink() : session.lanCode,
      ecl: 'L',
      copyLabel: offer ? 'Copy link' : 'Copy reply',
    });
  };

  const paint = (snap) => {
    const { state, role, code, error, transport, lanStep } = snap;
    const active = state === 'hosting' || state === 'joining' || state === 'connected';
    const lanActive = active && transport === 'lan';
    const showLan = active ? lanActive : tab === 'lan';

    el.tabs.classList.toggle('hidden', active);
    el['tab-net'].setAttribute('aria-pressed', String(!showLan));
    el['tab-lan'].setAttribute('aria-pressed', String(showLan));
    el['idle-net'].classList.toggle('hidden', active || showLan);
    el['idle-lan'].classList.toggle('hidden', active || !showLan);
    el.hint.classList.toggle('hidden', state === 'connected');
    el.hint.textContent = hintText[showLan ? 'lan' : 'net'];

    const showRoom = !lanActive && ((state === 'hosting' && code) || (state === 'connected' && role === 'host'));
    el.room.classList.toggle('hidden', !showRoom);
    el.code.textContent = code || '······';

    const shareOffer = lanActive && role === 'host' && state === 'hosting' && lanStep === 'offer';
    const shareAnswer = lanActive && role === 'guest' && state === 'joining' && lanStep === 'answer';
    el['lan-share'].classList.toggle('hidden', !(shareOffer || shareAnswer));
    el['lan-share-label'].textContent = shareOffer
      ? 'Step 1 · Let your friend scan this QR code (or send them the link). It opens this game and joins automatically.'
      : 'Step 2 · Show this reply code to the host (QR) or send it to them. They enter it under "Connect".';
    q('lan-copy-link').classList.toggle('hidden', !shareOffer);
    q('lan-copy-code').textContent = shareOffer ? 'Copy code' : 'Copy reply';
    el['lan-reply'].classList.toggle('hidden', !shareOffer);
    if (!shareOffer) {
      el['lan-error'].classList.add('hidden');
      el['lan-answer-input'].value = '';
    }

    el.leave.classList.toggle('hidden', !active);
    el.leave.textContent = state === 'connected' ? 'Disconnect' : 'Cancel';
    if (!active || state === 'connected') closeModal();
    if (!shareAnswer) autoShownFor = '';
    // The guest's reply code is the one thing they must show the host, so surface it right away.
    else if (autoShownFor !== snap.lanCode) {
      autoShownFor = snap.lanCode;
      openLanModal();
    }

    const colors = {
      idle: 'bg-zinc-500',
      hosting: 'bg-amber-400 animate-pulse',
      joining: 'bg-amber-400 animate-pulse',
      connected: 'bg-emerald-400',
      closed: 'bg-rose-400',
      error: 'bg-rose-400',
    };
    el.dot.className = `h-2 w-2 shrink-0 rounded-full ${colors[state] || colors.idle}`;

    let text = 'Not connected';
    if (state === 'hosting') {
      if (lanActive) text = lanStep === 'connecting' ? 'Connecting…' : lanStep === 'offer' ? 'Waiting for your friend to join…' : 'Preparing connection…';
      else text = code ? 'Waiting for your opponent to join…' : 'Creating room…';
    } else if (state === 'joining') {
      if (lanActive) text = lanStep === 'answer' ? 'Waiting for the host to enter your reply code…' : 'Preparing connection…';
      else text = `Connecting to room ${code}…`;
    } else if (state === 'connected') {
      const base = role === 'host' ? hostLabel : guestLabel;
      const via = transport === 'lan' ? ' · same network' : '';
      text = roleHint ? `Connected · ${roleHint(role)}${via}` : `Connected · ${base}${via}`;
    } else if (state === 'closed' || state === 'error') text = error || 'Disconnected';
    el.status.textContent = text;
  };

  const flash = (btn, label) => {
    const prev = btn.textContent;
    btn.textContent = label;
    setTimeout(() => { btn.textContent = prev; }, 1400);
  };
  const warn = (msg) => {
    el.status.textContent = msg;
    el.dot.className = 'h-2 w-2 shrink-0 rounded-full bg-rose-400';
  };
  [el['code-input'], el['lan-join-input'], el['lan-answer-input']].forEach((n) => n.addEventListener('keydown', (e) => e.stopPropagation()));

  // ---- Internet ----
  q('host').addEventListener('click', () => session.host());
  q('join').addEventListener('click', () => {
    const raw = el['code-input'].value;
    if (!normalizeRoomCode(raw) && !extractLanCode(raw)) return warn('Enter the 6-character room code (or paste the invite link).');
    session.join(raw);
  });
  el['code-input'].addEventListener('keydown', (e) => { if (e.key === 'Enter') q('join').click(); });
  q('copy-code').addEventListener('click', async (e) => {
    if (session.code) flash(e.currentTarget, (await copyText(session.code)) ? 'Copied!' : 'Copy failed');
  });
  q('copy-link').addEventListener('click', async (e) => {
    if (session.code) flash(e.currentTarget, (await copyText(buildInviteUrl(window.location, session.code))) ? 'Link copied!' : 'Copy failed');
  });
  q('qr-net').addEventListener('click', () => {
    if (!session.code) return;
    const url = buildInviteUrl(window.location, session.code);
    closeModal();
    modal = showQrModal({
      title: 'Scan to join',
      caption: 'Point a phone camera at this code to open the game and join automatically.',
      payload: url,
      copy: url,
      shownText: session.code,
      copyLabel: 'Copy link',
    });
  });

  // ---- Same network ----
  el['tab-net'].addEventListener('click', () => { tab = 'net'; paint(session.snapshot()); });
  el['tab-lan'].addEventListener('click', () => { tab = 'lan'; paint(session.snapshot()); });
  q('host-lan').addEventListener('click', () => session.hostLan());

  const joinLanFrom = (raw) => {
    if (!extractLanCode(raw)) return warn("That doesn't look like a connection code. Paste the host's whole link or code.");
    session.join(raw);
  };
  q('lan-join').addEventListener('click', () => joinLanFrom(el['lan-join-input'].value));
  q('lan-scan-join').addEventListener('click', () => {
    openScanner({
      title: "Scan the host's QR code",
      accept: (text) => !!extractLanCode(text),
      onCode: (text) => { el['lan-join-input'].value = text; joinLanFrom(text); },
    });
  });

  const submitAnswer = async (raw) => {
    const res = await session.submitLanAnswer(raw);
    el['lan-error'].textContent = res.ok ? '' : res.error;
    el['lan-error'].classList.toggle('hidden', res.ok);
  };
  q('lan-connect').addEventListener('click', () => submitAnswer(el['lan-answer-input'].value));
  q('lan-scan-answer').addEventListener('click', () => {
    openScanner({
      title: "Scan your friend's reply QR",
      accept: (text) => !!extractLanCode(text),
      onCode: (text) => { el['lan-answer-input'].value = text; submitAnswer(text); },
    });
  });

  q('lan-qr').addEventListener('click', openLanModal);
  q('lan-copy-link').addEventListener('click', async (e) => {
    if (session.lanCode) flash(e.currentTarget, (await copyText(lanLink())) ? 'Link copied!' : 'Copy failed');
  });
  q('lan-copy-code').addEventListener('click', async (e) => {
    if (session.lanCode) flash(e.currentTarget, (await copyText(session.lanCode)) ? 'Copied!' : 'Copy failed');
  });

  el.leave.addEventListener('click', () => session.close());

  const off = session.on('state', paint);
  paint(session.snapshot());

  return {
    el: root,
    setVisible(visible) { root.classList.toggle('hidden', !visible); },
    destroy() { off(); closeModal(); root.remove(); },
  };
}
