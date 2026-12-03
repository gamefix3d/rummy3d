// Shared GameFix3D "Online (P2P)" panel. Renders into a container and mirrors a P2PSession's state.
import { buildInviteUrl, normalizeRoomCode } from './p2p-core.js';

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

export function mountP2PPanel(container, session, { title = 'Online Play (P2P)', hostLabel = 'You are the host', guestLabel = 'You joined as guest', roleHint = null } = {}) {
  if (!container) return { setVisible() {}, destroy() {}, el: null };

  const root = document.createElement('section');
  root.className = 'card compact space-y-2.5 hidden';
  root.dataset.p2pPanel = '';
  root.innerHTML = `
    <h2 class="card-title">${title}</h2>
    <p class="text-[11px] leading-snug text-zinc-400" data-p2p="hint">Play a friend directly browser-to-browser. One player hosts and shares the code; the other joins.</p>
    <div data-p2p="idle" class="space-y-2">
      <button type="button" data-p2p="host" class="btn-primary btn-xs w-full">Host a game</button>
      <div class="flex items-center gap-2 text-[10px] uppercase tracking-wider text-zinc-500"><span class="h-px flex-1 bg-white/10"></span>or join<span class="h-px flex-1 bg-white/10"></span></div>
      <div class="flex gap-2">
        <input data-p2p="code-input" type="text" inputmode="text" autocomplete="off" spellcheck="false" maxlength="40" placeholder="Room code" aria-label="Room code" class="min-w-0 flex-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs uppercase tracking-widest mono text-zinc-100 placeholder:normal-case placeholder:tracking-normal placeholder:text-zinc-500 focus:border-emerald-400/60 focus:outline-none" />
        <button type="button" data-p2p="join" class="btn-ghost btn-xs">Join</button>
      </div>
    </div>
    <div data-p2p="room" class="hidden space-y-2">
      <div class="rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-center">
        <div class="text-[10px] uppercase tracking-widest text-emerald-300/80">Room code</div>
        <div data-p2p="code" class="mono text-2xl font-extrabold tracking-[0.3em] text-emerald-200">······</div>
      </div>
      <div class="flex gap-2">
        <button type="button" data-p2p="copy-code" class="btn-ghost btn-xs flex-1">Copy code</button>
        <button type="button" data-p2p="copy-link" class="btn-ghost btn-xs flex-1">Copy invite link</button>
      </div>
    </div>
    <div class="flex items-center gap-2 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-xs" aria-live="polite">
      <span data-p2p="dot" class="h-2 w-2 shrink-0 rounded-full bg-zinc-500"></span>
      <span data-p2p="status" class="min-w-0 flex-1 text-zinc-300">Not connected</span>
    </div>
    <button type="button" data-p2p="leave" class="btn-ghost btn-xs hidden w-full">Disconnect</button>
  `;
  container.appendChild(root);

  const q = (name) => root.querySelector(`[data-p2p="${name}"]`);
  const idle = q('idle');
  const room = q('room');
  const codeEl = q('code');
  const dot = q('dot');
  const status = q('status');
  const leave = q('leave');
  const hint = q('hint');
  const input = q('code-input');

  const paint = (snap) => {
    const { state, role, code, error } = snap;
    idle.classList.toggle('hidden', state === 'hosting' || state === 'joining' || state === 'connected');
    const showRoom = (state === 'hosting' && code) || (state === 'connected' && role === 'host');
    room.classList.toggle('hidden', !showRoom);
    codeEl.textContent = code || '······';
    leave.classList.toggle('hidden', !(state === 'hosting' || state === 'joining' || state === 'connected'));
    leave.textContent = state === 'connected' ? 'Disconnect' : 'Cancel';

    const colors = {
      idle: 'bg-zinc-500',
      hosting: 'bg-amber-400 animate-pulse',
      joining: 'bg-amber-400 animate-pulse',
      connected: 'bg-emerald-400',
      closed: 'bg-rose-400',
      error: 'bg-rose-400',
    };
    dot.className = `h-2 w-2 shrink-0 rounded-full ${colors[state] || colors.idle}`;

    let text = 'Not connected';
    if (state === 'hosting') text = code ? 'Waiting for your opponent to join…' : 'Creating room…';
    else if (state === 'joining') text = `Connecting to room ${code}…`;
    else if (state === 'connected') {
      const base = role === 'host' ? hostLabel : guestLabel;
      text = roleHint ? `Connected · ${roleHint(role)}` : `Connected · ${base}`;
    } else if (state === 'closed' || state === 'error') text = error || 'Disconnected';
    status.textContent = text;
    hint.classList.toggle('hidden', state === 'connected');
  };

  const flash = (btn, label) => {
    const prev = btn.textContent;
    btn.textContent = label;
    setTimeout(() => { btn.textContent = prev; }, 1400);
  };

  q('host').addEventListener('click', () => session.host());
  q('join').addEventListener('click', () => {
    const code = normalizeRoomCode(input.value);
    if (!code) {
      status.textContent = 'Enter the 6-character room code (or paste the invite link).';
      dot.className = 'h-2 w-2 shrink-0 rounded-full bg-rose-400';
      return;
    }
    session.join(code);
  });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // keep typing from triggering game hotkeys
    if (e.key === 'Enter') q('join').click();
  });
  q('copy-code').addEventListener('click', async (e) => {
    if (session.code) flash(e.currentTarget, (await copyText(session.code)) ? 'Copied!' : 'Copy failed');
  });
  q('copy-link').addEventListener('click', async (e) => {
    if (session.code) flash(e.currentTarget, (await copyText(buildInviteUrl(window.location, session.code))) ? 'Link copied!' : 'Copy failed');
  });
  leave.addEventListener('click', () => session.close());

  const off = session.on('state', paint);
  paint(session.snapshot());

  return {
    el: root,
    setVisible(visible) { root.classList.toggle('hidden', !visible); },
    destroy() { off(); root.remove(); },
  };
}
