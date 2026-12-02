import './style.css';
import { showEndgame, hideEndgame } from './endgame.js';
import { RummyGame, isValidMeld, findMeldsInHand } from './rummy-engine.js';
import { RummyRenderer } from './renderer.js';
import { TABLE_THEMES, CARD_BACKS, getTableTheme, getCardBack, loadThemePrefs, saveThemePrefs } from './themes.js';

const $ = (id) => document.getElementById(id);
const game = new RummyGame();
const selectedIds = new Set();
let toastTimer = null;
let endgameShown = false;

function showToast(msg, { success = false } = {}) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.toggle('success', success);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

const renderer = new RummyRenderer($('board'), {
  onStockClick: () => { if (game.turn === 0 && game.phase === 'draw') { game.drawStock(); updateUI(); } },
  onDiscardClick: () => { if (game.turn === 0 && game.phase === 'draw') { game.drawDiscard(); updateUI(); } },
  onCardClick: (cardId) => {
    if (game.turn !== 0 || game.phase !== 'play') return;
    if (selectedIds.has(cardId)) selectedIds.delete(cardId);
    else selectedIds.add(cardId);
    updateUI();
  },
});
renderer.renderLoop();
window.addEventListener('resize', () => renderer.resize());

function updateUI() {
  renderer.sync(game, selectedIds);
  const canDraw = game.turn === 0 && game.phase === 'draw' && game.winner === null;
  const canPlay = game.turn === 0 && game.phase === 'play' && game.winner === null;

  $('btn-draw-stock').disabled = !canDraw;
  $('btn-draw-discard').disabled = !canDraw || game.discard.length === 0;

  const selCards = game.hands[0].filter((c) => selectedIds.has(c.id));
  $('btn-meld').disabled = !canPlay || !isValidMeld(selCards);
  $('btn-discard').disabled = !canPlay || selCards.length !== 1 || (game.hands[0].length > 1 && selCards[0].id === game.justDrewDiscardId);

  $('stock-pill').textContent = `Stock: ${game.stock.length}`;
  $('deadwood-pill').textContent = `Deadwood: ${findMeldsInHand(game.hands[0]).deadwoodPoints}`;
  $('score-pill').textContent = `You ${game.scores[0]} – ${game.scores[1]} AI`;

  if (game.winner !== null) {
    $('status-pill').textContent = game.winner === 0 ? 'You win the hand!' : 'AI wins the hand!';
    if (!endgameShown) {
      endgameShown = true;
      const humanWon = game.winner === 0;
      showEndgame({
        container: $('board').parentElement,
        outcome: humanWon ? 'win' : 'loss',
        title: humanWon ? 'You Win the Hand!' : 'AI Wins the Hand',
        subtitle: humanWon ? 'You melded and went out first!' : 'AI went out first.',
        stats: [
          { label: 'Your Score', value: String(game.scores[0]) },
          { label: 'AI Score', value: String(game.scores[1]) },
        ],
        onPlayAgain: () => $('btn-new-game').click(),
        playAgainLabel: 'Next Hand',
      });
    }
  } else if (game.turn === 0) {
    endgameShown = false;
    $('status-pill').textContent = game.phase === 'draw' ? 'Your turn · Draw a card' : 'Your turn · Meld or Discard 1 card';
  } else {
    endgameShown = false;
    $('status-pill').textContent = 'AI thinking…';
  }

  $('log').replaceChildren();
  game.history.slice(-20).forEach((txt, i) => {
    const li = document.createElement('li');
    li.textContent = `${i + 1}. ${txt}`;
    $('log').appendChild(li);
  });
}

$('btn-draw-stock').addEventListener('click', () => { game.drawStock(); updateUI(); });
$('btn-draw-discard').addEventListener('click', () => { game.drawDiscard(); updateUI(); });
$('btn-meld').addEventListener('click', () => {
  const res = game.layMeld([...selectedIds]);
  if (res) {
    selectedIds.clear();
    updateUI();
    if (game.winner === 0) showToast('You went out and won!', { success: true });
  }
});
$('btn-discard').addEventListener('click', () => {
  const [id] = [...selectedIds];
  if (!game.discardCard(id)) return;
  selectedIds.clear();
  updateUI();
  if (game.winner === 0) { showToast('You went out and won!', { success: true }); return; }
  if (game.turn === 1 && game.winner === null) {
    setTimeout(() => {
      game.playAiTurn();
      updateUI();
      if (game.winner === 1) showToast('AI went out!');
    }, 500);
  }
});
$('btn-sort').addEventListener('click', () => {
  game.hands[0].sort((a, b) => a.rank - b.rank || a.suit.localeCompare(b.suit));
  updateUI();
});
$('btn-new-game').addEventListener('click', () => {
  hideEndgame($('board').parentElement);
  endgameShown = false;
  const s = [...game.scores];
  game.reset();
  game.scores = s;
  selectedIds.clear();
  updateUI();
});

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
