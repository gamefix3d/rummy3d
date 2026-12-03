export const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
export const SUIT_SYMBOL = { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' };
export const RANK_LABEL = {
  1: 'A', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7',
  8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K',
};

export function cardPoints(card) {
  if (card.rank >= 10) return 10;
  return card.rank;
}

export function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 13; rank++) {
      deck.push({ rank, suit, id: `${rank}-${suit}` });
    }
  }
  return deck;
}

export function shuffleDeck(deck) {
  const arr = deck.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Placeholder for a card whose identity is unknown (the opponent's hand / the stock in online play).
let stubCounter = 0;
export function makeStub() {
  stubCounter += 1;
  return { rank: 0, suit: 'hidden', id: `hidden-${stubCounter}`, hidden: true };
}
export function makeStubs(n) {
  return Array.from({ length: n }, makeStub);
}

export function isValidMeld(cards) {
  if (!Array.isArray(cards) || cards.length < 3) return false;
  // Set: 3 or 4 cards of same rank, distinct suits
  if (cards.length <= 4 && cards.every((c) => c.rank === cards[0].rank)) {
    const suits = new Set(cards.map((c) => c.suit));
    if (suits.size === cards.length) return 'set';
  }
  // Run: 3+ cards of same suit in consecutive rank order
  if (cards.every((c) => c.suit === cards[0].suit)) {
    const sorted = cards.slice().sort((a, b) => a.rank - b.rank);
    let ok = true;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].rank !== sorted[i - 1].rank + 1) {
        ok = false;
        break;
      }
    }
    if (ok) return 'run';
  }
  return false;
}

export function findMeldsInHand(hand) {
  // Greedy + backtracking search for max-point melds in a 10-card hand
  const n = hand.length;
  const candidates = [];

  // Sets by rank
  const byRank = new Map();
  for (const c of hand) {
    if (!byRank.has(c.rank)) byRank.set(c.rank, []);
    byRank.get(c.rank).push(c);
  }
  for (const group of byRank.values()) {
    if (group.length >= 3) {
      if (group.length === 3) candidates.push(group);
      else {
        candidates.push(group);
        for (let skip = 0; skip < 4; skip++) {
          candidates.push(group.filter((_, idx) => idx !== skip));
        }
      }
    }
  }

  // Runs by suit
  const bySuit = new Map();
  for (const c of hand) {
    if (!bySuit.has(c.suit)) bySuit.set(c.suit, []);
    bySuit.get(c.suit).push(c);
  }
  for (const group of bySuit.values()) {
    const sorted = group.slice().sort((a, b) => a.rank - b.rank);
    for (let i = 0; i < sorted.length; i++) {
      const run = [sorted[i]];
      for (let j = i + 1; j < sorted.length; j++) {
        if (sorted[j].rank === run[run.length - 1].rank + 1) {
          run.push(sorted[j]);
          if (run.length >= 3) candidates.push(run.slice());
        } else {
          break;
        }
      }
    }
  }

  let bestScore = 0;
  let bestMelds = [];

  function dfs(idx, usedIds, chosen, score) {
    if (score > bestScore) {
      bestScore = score;
      bestMelds = chosen.slice();
    }
    for (let i = idx; i < candidates.length; i++) {
      const meld = candidates[i];
      if (meld.some((c) => usedIds.has(c.id))) continue;
      for (const c of meld) usedIds.add(c.id);
      chosen.push(meld);
      const pts = meld.reduce((s, c) => s + cardPoints(c), 0);
      dfs(i + 1, usedIds, chosen, score + pts);
      chosen.pop();
      for (const c of meld) usedIds.delete(c.id);
    }
  }

  dfs(0, new Set(), [], 0);
  const used = new Set(bestMelds.flat().map((c) => c.id));
  const deadwood = hand.filter((c) => !used.has(c.id));
  const deadwoodPoints = deadwood.reduce((s, c) => s + cardPoints(c), 0);
  return { melds: bestMelds, deadwood, deadwoodPoints };
}

export class RummyGame {
  constructor() {
    this.opponentName = 'AI';
    this.reset();
  }

  reset(shuffledDeck = null) {
    const deck = shuffledDeck ? shuffledDeck.slice() : shuffleDeck(createDeck());
    this.hands = [deck.slice(0, 10), deck.slice(10, 20)];
    this.discard = [deck[20]];
    this.stock = deck.slice(21);
    this.tableMelds = []; // { owner, type, cards }
    this.turn = 0; // 0 = Player, 1 = AI
    this.phase = 'draw'; // 'draw' | 'play' | 'over'
    this.winner = null;
    this.scores = [0, 0];
    this.history = [];
    this.justDrewDiscardId = null;
    // Online guest view: the opponent's hand and the stock are placeholders, scoring waits for a reveal.
    this.hiddenOpponent = false;
    this.pendingSettlement = false;
    this.tieWinner = 0; // seat that wins a deck-exhaustion tie (the host's seat in both views)
  }

  _who() {
    return this.turn === 0 ? 'You' : this.opponentName;
  }

  _reshuffleIfNeeded() {
    if (this.stock.length === 0 && this.discard.length > 1) {
      const top = this.discard.pop();
      this.stock = this.hiddenOpponent ? makeStubs(this.discard.length) : shuffleDeck(this.discard);
      this.discard = [top];
    }
  }

  // `revealed` is only used in the online guest view: the host sent the real card for my own stock draw.
  drawStock(revealed = null) {
    if (this.phase !== 'draw' || this.winner !== null) return null;
    if (this.hiddenOpponent && this.turn === 0 && !revealed) return null;
    this._reshuffleIfNeeded();
    if (this.stock.length === 0) {
      if (this.hiddenOpponent) return null; // the host announces the end of the hand with a reveal
      this._finishByDeckExhausted();
      return null;
    }
    const popped = this.stock.pop();
    const card = this.hiddenOpponent && this.turn === 0 ? revealed : popped;
    this.hands[this.turn].push(card);
    this.phase = 'play';
    this.justDrewDiscardId = null;
    this.history.push(`${this._who()} drew from stock`);
    return card;
  }

  drawDiscard() {
    if (this.phase !== 'draw' || this.discard.length === 0 || this.winner !== null) return null;
    const card = this.discard.pop();
    this.hands[this.turn].push(card);
    this.phase = 'play';
    this.justDrewDiscardId = card.id;
    this.history.push(`${this._who()} took ${RANK_LABEL[card.rank]}${SUIT_SYMBOL[card.suit]}`);
    return card;
  }

  layMeld(cardIds) {
    if (this.phase !== 'play' || this.winner !== null) return null;
    const hand = this.hands[this.turn];
    const cards = cardIds.map((id) => hand.find((c) => c.id === id)).filter(Boolean);
    if (cards.length !== cardIds.length) return null;
    const type = isValidMeld(cards);
    if (!type) return null;

    const sorted = type === 'run' ? cards.slice().sort((a, b) => a.rank - b.rank) : cards;
    this.hands[this.turn] = hand.filter((c) => !cardIds.includes(c.id));
    this.tableMelds.push({ owner: this.turn, type, cards: sorted });
    this.history.push(`${this._who()} melded ${sorted.map((c) => RANK_LABEL[c.rank] + SUIT_SYMBOL[c.suit]).join(' ')}`);

    if (this.hands[this.turn].length === 0) {
      this._finishRound(this.turn);
    }
    return { type, cards: sorted };
  }

  discardCard(cardId) {
    if (this.phase !== 'play' || this.winner !== null) return null;
    const hand = this.hands[this.turn];
    if (hand.length > 1 && cardId === this.justDrewDiscardId) return null; // cannot immediately re-discard card just taken from discard
    const idx = hand.findIndex((c) => c.id === cardId);
    if (idx === -1) return null;

    const [card] = hand.splice(idx, 1);
    this.discard.push(card);
    this.justDrewDiscardId = null;
    this.history.push(`${this._who()} discarded ${RANK_LABEL[card.rank]}${SUIT_SYMBOL[card.suit]}`);

    if (hand.length === 0) {
      this._finishRound(this.turn);
      return card;
    }

    this.turn = 1 - this.turn;
    this.phase = 'draw';
    return card;
  }

  // Online guest view: the remote opponent (seat 1) lays a public meld taken from its hidden hand.
  layOpponentMeld(cards) {
    if (!this.hiddenOpponent || this.turn !== 1 || this.phase !== 'play' || this.winner !== null) return null;
    const type = isValidMeld(cards);
    if (!type) return null;
    const hand = this.hands[1];
    if (cards.length > hand.length) return null;
    const sorted = type === 'run' ? cards.slice().sort((a, b) => a.rank - b.rank) : cards.slice();
    for (const card of sorted) this._takeFromOpponentHand(card.id);
    this.tableMelds.push({ owner: 1, type, cards: sorted });
    this.history.push(`${this._who()} melded ${sorted.map((c) => RANK_LABEL[c.rank] + SUIT_SYMBOL[c.suit]).join(' ')}`);
    if (this.hands[1].length === 0) this._finishRound(1);
    return { type, cards: sorted };
  }

  // Online guest view: the remote opponent discards a (now public) card.
  discardOpponentCard(card) {
    if (!this.hiddenOpponent || this.turn !== 1 || this.phase !== 'play' || this.winner !== null) return null;
    const hand = this.hands[1];
    if (hand.length === 0) return null;
    if (hand.length > 1 && card.id === this.justDrewDiscardId) return null;
    this._takeFromOpponentHand(card.id);
    this.discard.push(card);
    this.justDrewDiscardId = null;
    this.history.push(`${this._who()} discarded ${RANK_LABEL[card.rank]}${SUIT_SYMBOL[card.suit]}`);
    if (this.hands[1].length === 0) {
      this._finishRound(1);
      return card;
    }
    this.turn = 0;
    this.phase = 'draw';
    return card;
  }

  // A card with a known id (taken from the discard pile earlier) is removed by id, otherwise a placeholder goes.
  _takeFromOpponentHand(cardId) {
    const hand = this.hands[1];
    let idx = hand.findIndex((c) => c.id === cardId);
    if (idx === -1) idx = hand.findIndex((c) => c.hidden);
    hand.splice(idx, 1);
  }

  // Online guest view of a fresh deal: my own hand and the public discard are real, everything else is a placeholder.
  resetHiddenView({ hand, discard, stockCount, handCount = 10 }) {
    this.hands = [hand.slice(), makeStubs(handCount)];
    this.discard = [discard];
    this.stock = makeStubs(stockCount);
    this.tableMelds = [];
    this.turn = 1; // the host plays first
    this.phase = 'draw';
    this.winner = null;
    this.history = [];
    this.justDrewDiscardId = null;
    this.hiddenOpponent = true;
    this.pendingSettlement = false;
    this.tieWinner = 1;
  }

  // Online guest view: the host revealed its remaining hand at the end of the hand, so scoring can finish.
  settleHidden(opponentHand) {
    if (!this.hiddenOpponent) return false;
    this.hands[1] = opponentHand.slice();
    if (this.winner !== null) {
      this._scoreRound();
    } else {
      this._finishByDeckExhausted();
    }
    this.pendingSettlement = false;
    return true;
  }

  _finishRound(winnerIdx) {
    this.winner = winnerIdx;
    this.phase = 'over';
    if (this.hiddenOpponent) {
      this.pendingSettlement = true;
      return;
    }
    this._scoreRound();
  }

  _scoreRound() {
    const loser = 1 - this.winner;
    const loserPts = this.hands[loser].reduce((s, c) => s + cardPoints(c), 0);
    this.scores[this.winner] += loserPts;
  }

  _finishByDeckExhausted() {
    const p0 = findMeldsInHand(this.hands[0]).deadwoodPoints;
    const p1 = findMeldsInHand(this.hands[1]).deadwoodPoints;
    if (p0 === p1) this.winner = this.tieWinner;
    else this.winner = p0 < p1 ? 0 : 1;
    this.phase = 'over';
    this.scores[this.winner] += Math.abs(p0 - p1);
  }

  playAiTurn() {
    if (this.turn !== 1 || this.winner !== null) return null;
    const topDiscard = this.discard[this.discard.length - 1];
    const current = findMeldsInHand(this.hands[1]);
    let drewDiscard = false;

    if (topDiscard) {
      const withDiscard = findMeldsInHand([...this.hands[1], topDiscard]);
      if (withDiscard.melds.length > current.melds.length || withDiscard.deadwoodPoints < current.deadwoodPoints) {
        this.drawDiscard();
        drewDiscard = true;
      }
    }
    if (!drewDiscard) this.drawStock();
    if (this.phase === 'over') return { over: true };

    // Lay down any complete melds
    const after = findMeldsInHand(this.hands[1]);
    for (const meld of after.melds) {
      if (this.hands[1].length - meld.length >= 1 || this.hands[1].length === meld.length) {
        this.layMeld(meld.map((c) => c.id));
        if (this.phase === 'over') return { over: true };
      }
    }

    // Discard highest deadwood card (not justDrewDiscardId if alternatives exist)
    const hand = this.hands[1];
    const candidates = hand.filter((c) => hand.length === 1 || c.id !== this.justDrewDiscardId);
    candidates.sort((a, b) => cardPoints(b) - cardPoints(a));
    if (candidates[0]) this.discardCard(candidates[0].id);
    return { over: this.phase === 'over' };
  }
}
