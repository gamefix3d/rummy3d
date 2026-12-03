import './style.css';
import './focus.js';
import Peer from 'peerjs';
import { showEndgame, hideEndgame } from './endgame.js';
import { RummyGame, isValidMeld, findMeldsInHand } from './rummy-engine.js';
import { RummyRenderer } from './renderer.js';
import { TABLE_THEMES, CARD_BACKS, getTableTheme, getCardBack, loadThemePrefs, saveThemePrefs } from './themes.js';
import { P2PSession, readJoinCodeFromUrl } from './p2p-core.js';
import { mountP2PPanel } from './p2p-ui.js';
import { RummyOnline } from './online.js';
import { sfx } from './sfx.js';

const $ = (id) => document.getElementById(id);
const game = new RummyGame();
const selectedIds = new Set();
let toastTimer = null;
let endgameShown = false;

// Play mode: 'ai' or 'p2p'. `online` is the protocol controller of the current online session (null before connect).
let playMode = 'ai';
let online = null;
const isOnline = () => playMode === 'p2p';

function showToast(msg, { success = false } = {}) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.toggle('success', success);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

const renderer = new RummyRenderer($('board'), {
  onStockClick: () => actDrawStock(),
  onDiscardClick: () => actDrawDiscard(),
  onCardClick: (cardId) => {
    if (!canPlay()) {
      if (myTurn() && game.phase === 'draw') sfx.play('error', { vol: 0.5 });
      return;
    }
    if (selectedIds.has(cardId)) { selectedIds.delete(cardId); sfx.play('deselect'); }
    else { selectedIds.add(cardId); sfx.play('select'); }
    updateUI();
  },
});
renderer.renderLoop();
window.addEventListener('resize', () => renderer.resize());

// Whether the local player may act right now (AI mode, or online with a live connection and my turn).
function myTurn() {
  if (isOnline()) return Boolean(online) && p2p.connected && online.canAct;
  return game.turn === 0 && game.winner === null;
}
const canDraw = () => myTurn() && game.phase === 'draw';
const canPlay = () => myTurn() && game.phase === 'play';

function statusText() {
  if (isOnline()) {
    if (!online) return 'Online · host or join a game to begin';
    if (game.winner === null && game.phase === 'over') return 'Counting cards…';
    if (online.awaitingDeal) return p2p.connected ? 'Waiting for the host to deal…' : 'Opponent disconnected';
    if (game.winner !== null) return game.winner === 0 ? 'You win the hand!' : 'Opponent wins the hand!';
    if (!p2p.connected) return 'Opponent disconnected · table is read-only';
    if (online.pendingDraw) return 'Waiting for the host to send your card…';
    if (game.turn === 1) return "Opponent's turn…";
    return game.phase === 'draw' ? 'Your turn · Draw a card' : 'Your turn · Meld or Discard 1 card';
  }
  if (game.winner !== null) return game.winner === 0 ? 'You win the hand!' : 'AI wins the hand!';
  if (game.turn === 0) return game.phase === 'draw' ? 'Your turn · Draw a card' : 'Your turn · Meld or Discard 1 card';
  return 'AI thinking…';
}

function updateUI() {
  renderer.sync(game, selectedIds);
  const drawOk = canDraw();
  const playOk = canPlay();

  $('btn-draw-stock').disabled = !drawOk;
  $('btn-draw-discard').disabled = !drawOk || game.discard.length === 0;

  const selCards = game.hands[0].filter((c) => selectedIds.has(c.id));
  $('btn-meld').disabled = !playOk || !isValidMeld(selCards);
  $('btn-discard').disabled = !playOk || selCards.length !== 1 || (game.hands[0].length > 1 && selCards[0].id === game.justDrewDiscardId);

  $('stock-pill').textContent = `Stock: ${game.stock.length}`;
  $('deadwood-pill').textContent = `Deadwood: ${findMeldsInHand(game.hands[0]).deadwoodPoints}`;
  $('score-pill').textContent = `You ${game.scores[0]} – ${game.scores[1]} ${game.opponentName}`;
  $('status-pill').textContent = statusText();

  const settled = game.winner !== null && !game.pendingSettlement;
  if (settled) {
    if (!endgameShown) {
      endgameShown = true;
      const humanWon = game.winner === 0;
      showEndgame({
        container: $('board').parentElement,
        outcome: humanWon ? 'win' : 'loss',
        title: humanWon ? 'You Win the Hand!' : `${game.opponentName} Wins the Hand`,
        subtitle: humanWon ? 'You melded and went out first!' : `${game.opponentName} went out first.`,
        stats: [
          { label: 'Your Score', value: String(game.scores[0]) },
          { label: `${game.opponentName} Score`, value: String(game.scores[1]) },
        ],
        onPlayAgain: () => $('btn-new-game').click(),
        playAgainLabel: 'Next Hand',
      });
    }
  } else {
    endgameShown = false;
  }

  $('log').replaceChildren();
  game.history.slice(-20).forEach((txt, i) => {
    const li = document.createElement('li');
    li.textContent = `${i + 1}. ${txt}`;
    $('log').appendChild(li);
  });
}

// ---- player actions (shared by buttons, 3D clicks and the e2e hook) -------------------------------------------------

function sendAll(messages) {
  for (const m of messages) p2p.send(m.t, m.d);
}

function announceWin() {
  if (game.winner === 0 && !game.pendingSettlement) showToast('You went out and won!', { success: true });
}

function actDrawStock() {
  if (!canDraw()) return;
  if (isOnline()) {
    const r = online.localDrawStock();
    if (!r.ok) return;
    sendAll(r.messages);
  } else {
    game.drawStock();
  }
  sfx.play('flip');
  updateUI();
}

function actDrawDiscard() {
  if (!canDraw() || game.discard.length === 0) return;
  if (isOnline()) {
    const r = online.localDrawDiscard();
    if (!r.ok) return;
    sendAll(r.messages);
  } else {
    game.drawDiscard();
  }
  sfx.play('flip', { rate: 1.15 });
  updateUI();
}

function actMeld(ids) {
  if (!canPlay()) return false;
  if (isOnline()) {
    const r = online.localMeld(ids);
    if (!r.ok) return false;
    sendAll(r.messages);
  } else if (!game.layMeld(ids)) {
    return false;
  }
  selectedIds.clear();
  sfx.play('chime');
  updateUI();
  announceWin();
  return true;
}

function actDiscard(id) {
  if (!canPlay()) return false;
  if (isOnline()) {
    const r = online.localDiscard(id);
    if (!r.ok) return false;
    sendAll(r.messages);
  } else if (!game.discardCard(id)) {
    return false;
  }
  selectedIds.clear();
  sfx.play('deal');
  updateUI();
  if (game.winner === 0) {
    announceWin();
    return true;
  }
  if (!isOnline() && game.turn === 1 && game.winner === null) {
    setTimeout(() => {
      const meldsBefore = game.tableMelds.length;
      game.playAiTurn();
      sfx.play('flip', { vol: 0.8 });
      if (game.tableMelds.length > meldsBefore) sfx.play('chime', { vol: 0.7, delay: 0.25 });
      sfx.play('deal', { vol: 0.8, delay: 0.45 });
      if (game.winner === null) sfx.play('turn', { delay: 0.85 });
      updateUI();
      if (game.winner === 1) showToast('AI went out!');
    }, 500);
  }
  return true;
}

$('btn-draw-stock').addEventListener('click', actDrawStock);
$('btn-draw-discard').addEventListener('click', actDrawDiscard);
$('btn-meld').addEventListener('click', () => actMeld([...selectedIds]));
$('btn-discard').addEventListener('click', () => {
  const [id] = [...selectedIds];
  actDiscard(id);
});
$('btn-sort').addEventListener('click', () => {
  game.hands[0].sort((a, b) => a.rank - b.rank || a.suit.localeCompare(b.suit));
  sfx.play('shuffle', { vol: 0.8 });
  updateUI();
});

function resetHandUi() {
  hideEndgame($('board').parentElement);
  endgameShown = false;
  selectedIds.clear();
}

// Empty table shown before an online deal exists (the guest never invents cards of its own).
function blankTable() {
  game.reset();
  game.hands = [[], []];
  game.discard = [];
  game.stock = [];
  game.scores = [0, 0];
}

$('btn-new-game').addEventListener('click', () => {
  if (isOnline()) {
    if (!online || !p2p.connected) {
      showToast('Host or join a game first');
      return;
    }
    const r = online.requestNewHand();
    sendAll(r.messages);
    resetHandUi();
    if (online.isHost) sfx.play('deal');
    if (!online.isHost) showToast('Asked the host to deal a new hand…');
    updateUI();
    return;
  }
  resetHandUi();
  const s = [...game.scores];
  game.reset();
  game.scores = s;
  sfx.play('deal');
  updateUI();
});

// ---- Online (P2P) -------------------------------------------------------------------------------------------------

const p2p = new P2PSession({ gameId: 'rummy3d', PeerCtor: Peer });
const p2pPanel = mountP2PPanel($('p2p-panel'), p2p, {
  roleHint: (role) => (role === 'host' ? 'You are the host · you play first' : 'Opponent plays first'),
});
const modeAiBtn = $('mode-ai');
const modeP2pBtn = $('mode-p2p');

p2p.on('connect', ({ role }) => {
  if (!isOnline()) return;
  resetHandUi();
  online = new RummyOnline(game, role);
  blankTable();
  if (role === 'host') {
    sendAll(online.dealNewHand({ resetScores: true }).messages);
    sfx.play('deal');
    showToast('Connected — you are the host and play first', { success: true });
  } else {
    showToast('Connected — waiting for the host to deal', { success: true });
  }
  updateUI();
});

p2p.on('message', ({ t, d }) => {
  if (!isOnline() || !online) return;
  const r = online.receive(t, d);
  if (!r.ok) return;
  sendAll(r.messages);
  if (r.event === 'opponent-draw') sfx.play('flip', { vol: 0.8 });
  else if (r.event === 'opponent-meld') sfx.play('chime', { vol: 0.7 });
  else if (r.event === 'opponent-discard') { sfx.play('deal', { vol: 0.8 }); sfx.play('turn', { delay: 0.3 }); }
  else if (r.event === 'deal') sfx.play('deal');
  if (r.event === 'deal') {
    resetHandUi();
    showToast('New hand dealt', { success: true });
  }
  updateUI();
});

p2p.on('disconnect', ({ reason }) => {
  if (!isOnline()) return;
  if (reason !== 'local') showToast('Opponent disconnected');
  updateUI();
});

p2p.on('state', () => {
  if (isOnline()) updateUI();
});

function setPlayMode(mode, { toast } = {}) {
  if (mode === playMode) return;
  if (isOnline() && p2p.active) p2p.close();
  playMode = mode;
  online = null;
  game.opponentName = mode === 'p2p' ? 'Opponent' : 'AI';
  modeAiBtn.setAttribute('aria-pressed', String(mode === 'ai'));
  modeP2pBtn.setAttribute('aria-pressed', String(mode === 'p2p'));
  p2pPanel.setVisible(mode === 'p2p');
  resetHandUi();
  if (mode === 'p2p') {
    blankTable();
  } else {
    game.reset();
  }
  game.opponentName = mode === 'p2p' ? 'Opponent' : 'AI';
  if (toast) showToast(toast);
  updateUI();
}

modeAiBtn.addEventListener('click', () => setPlayMode('ai', { toast: 'Switched to vs AI' }));
modeP2pBtn.addEventListener('click', () => setPlayMode('p2p', { toast: 'Online mode — host a game or join with a code' }));

document.querySelectorAll('.tab-btn').forEach((b) =>
  b.addEventListener('click', () => {
    const t = b.dataset.tab;
    document.querySelectorAll('.tab-btn').forEach((x) => x.setAttribute('aria-selected', String(x.dataset.tab === t)));
    $('panel-play').classList.toggle('hidden', t !== 'play');
    $('panel-play').classList.toggle('flex', t === 'play');
    $('panel-learn').classList.toggle('hidden', t !== 'learn');
    $('panel-learn').classList.toggle('flex', t === 'learn');
  })
);

let prefs = loadThemePrefs();
for (const t of TABLE_THEMES) {
  const o = document.createElement('option'); o.value = t.id; o.textContent = t.name; $('table-theme').appendChild(o);
}
for (const b of CARD_BACKS) {
  const o = document.createElement('option'); o.value = b.id; o.textContent = b.name; $('back-theme').appendChild(o);
}
$('table-theme').value = prefs.tableId;
$('back-theme').value = prefs.backId;
renderer.setTableTheme(getTableTheme(prefs.tableId));
renderer.setCardBack(getCardBack(prefs.backId));

$('table-theme').addEventListener('change', () => {
  prefs = { ...prefs, tableId: $('table-theme').value };
  renderer.setTableTheme(getTableTheme(prefs.tableId));
  saveThemePrefs(prefs);
});
$('back-theme').addEventListener('change', () => {
  prefs = { ...prefs, backId: $('back-theme').value };
  renderer.setCardBack(getCardBack(prefs.backId));
  saveThemePrefs(prefs);
});

updateUI();

// Automation hook used by end-to-end tests (only active with ?e2e in the URL).
if (new URLSearchParams(window.location.search).has('e2e')) {
  window.__gf3d = {
    p2p,
    get game() {
      return game;
    },
    get online() {
      return online;
    },
    getMode: () => playMode,
    getRole: () => p2p.role,
    drawStock: actDrawStock,
    drawDiscard: actDrawDiscard,
    meld: (ids) => actMeld(ids),
    discard: (id) => actDiscard(id),
    newHand: () => $('btn-new-game').click(),
  };
}

const initialJoinCode = readJoinCodeFromUrl(window.location.search);
if (initialJoinCode) {
  setPlayMode('p2p');
  p2p.join(initialJoinCode);
}
