// Pure protocol logic for Rummy online (P2P) play.
//
// Hidden information: the host is the authority for the deck. The host's local game holds the real stock and both
// hands (it dealt them); the guest's local game (see RummyGame.resetHiddenView) only holds its own hand plus
// placeholders for the opponent's hand and the stock. Both views use seat 0 = "me", seat 1 = "opponent".
//
// Messages (P2PSession.send(type, data)):
//   newgame  host -> guest {hand, discard, stockCount, handCount, scores:[host,guest]}   a fresh deal (guest's own hand only)
//   newgame  guest -> host null                                                           request a new hand
//   draw     guest -> host {source:'stock'}            request; host answers with `drawn`
//   draw     either -> other {source:'stock'|'discard'} notice (discard draw is public; host stock draw is a count change)
//   drawn    host -> guest {card}                      the card for the guest's stock request
//   meld     either -> other {cards:[card...]}         public meld, validated with isValidMeld
//   discard  either -> other {card}                    public discard
//   over     host -> guest {hand:[card...]}            the hand ended; the host reveals its remaining cards for scoring
import { SUITS, isValidMeld } from './rummy-engine.js';

const HAND_SIZE = 10;
const DECK_SIZE = 52;

export function cardPayload(card) {
  return { rank: card.rank, suit: card.suit, id: card.id };
}

// Returns a clean {rank,suit,id} or null for anything that is not a real deck card.
export function parseCard(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const { rank, suit } = raw;
  if (!Number.isInteger(rank) || rank < 1 || rank > 13 || !SUITS.includes(suit)) return null;
  if (raw.id !== `${rank}-${suit}`) return null;
  return { rank, suit, id: raw.id };
}

// Returns an array of distinct cards or null.
export function parseCards(raw, { min = 0, max = 13 } = {}) {
  if (!Array.isArray(raw) || raw.length < min || raw.length > max) return null;
  const cards = [];
  const ids = new Set();
  for (const item of raw) {
    const card = parseCard(item);
    if (!card || ids.has(card.id)) return null;
    ids.add(card.id);
    cards.push(card);
  }
  return cards;
}

// Cards the guest can see: its own hand, the discard pile and the table melds.
function visibleIds(game) {
  const ids = new Set();
  for (const c of game.hands[0]) ids.add(c.id);
  for (const c of game.discard) ids.add(c.id);
  for (const meld of game.tableMelds) for (const c of meld.cards) ids.add(c.id);
  return ids;
}

function allUnseen(game, cards, { includeOpponentKnown = false } = {}) {
  const seen = visibleIds(game);
  if (includeOpponentKnown) for (const c of game.hands[1]) if (!c.hidden) seen.add(c.id);
  return cards.every((c) => !seen.has(c.id));
}

function fail(reason) {
  return { ok: false, reason, messages: [] };
}

export class RummyOnline {
  constructor(game, role) {
    this.game = game;
    this.role = role; // 'host' | 'guest'
    this.pendingDraw = false; // guest: waiting for the host's `drawn` reply
    this.awaitingDeal = role === 'guest'; // guest: waiting for the first deal
    this.game.opponentName = 'Opponent';
  }

  get isHost() {
    return this.role === 'host';
  }

  // Seat 0 acts when it is my turn, the hand is live and I am not waiting on the host.
  get canAct() {
    const g = this.game;
    return !this.awaitingDeal && !this.pendingDraw && g.turn === 0 && g.phase !== 'over' && g.winner === null;
  }

  // ---- dealing (host is the only party that shuffles) ------------------------------------------------------------

  dealNewHand({ resetScores = false, deck = null } = {}) {
    if (!this.isHost) return fail('not-host');
    const g = this.game;
    const scores = resetScores ? [0, 0] : [...g.scores];
    g.reset(deck);
    g.scores = scores;
    g.opponentName = 'Opponent';
    this.pendingDraw = false;
    return {
      ok: true,
      messages: [{
        t: 'newgame',
        d: {
          hand: g.hands[1].map(cardPayload),
          discard: cardPayload(g.discard[0]),
          stockCount: g.stock.length,
          handCount: g.hands[0].length,
          scores: [g.scores[0], g.scores[1]],
        },
      }],
    };
  }

  // Either player may start a new hand: the host deals directly, the guest asks the host.
  requestNewHand() {
    if (this.isHost) return this.dealNewHand();
    return { ok: true, messages: [{ t: 'newgame', d: null }] };
  }

  _applyDeal(d) {
    if (this.isHost || !d || typeof d !== 'object') return fail('bad-deal');
    const hand = parseCards(d.hand, { min: HAND_SIZE, max: HAND_SIZE });
    const discard = parseCard(d.discard);
    if (!hand || !discard || hand.some((c) => c.id === discard.id)) return fail('bad-deal');
    if (d.handCount !== HAND_SIZE || d.stockCount !== DECK_SIZE - 2 * HAND_SIZE - 1) return fail('bad-deal');
    if (!Array.isArray(d.scores) || d.scores.length !== 2 || !d.scores.every((n) => Number.isInteger(n) && n >= 0)) {
      return fail('bad-deal');
    }
    const g = this.game;
    g.resetHiddenView({ hand, discard, stockCount: d.stockCount, handCount: d.handCount });
    g.scores = [d.scores[1], d.scores[0]];
    g.opponentName = 'Opponent';
    this.awaitingDeal = false;
    this.pendingDraw = false;
    return { ok: true, event: 'deal', messages: [] };
  }

  // ---- local actions: apply to my view, return the messages to send ---------------------------------------------

  _overMessages() {
    const g = this.game;
    if (!this.isHost || g.phase !== 'over') return [];
    return [{ t: 'over', d: { hand: g.hands[0].map(cardPayload) } }];
  }

  localDrawStock() {
    const g = this.game;
    if (!this.canAct || g.phase !== 'draw') return fail('not-allowed');
    if (!this.isHost) {
      this.pendingDraw = true;
      return { ok: true, pending: true, messages: [{ t: 'draw', d: { source: 'stock' } }] };
    }
    const card = g.drawStock();
    if (card) return { ok: true, card, messages: [{ t: 'draw', d: { source: 'stock' } }] };
    if (g.phase === 'over') return { ok: true, over: true, messages: this._overMessages() };
    return fail('not-allowed');
  }

  localDrawDiscard() {
    const g = this.game;
    if (!this.canAct || g.phase !== 'draw') return fail('not-allowed');
    const card = g.drawDiscard();
    if (!card) return fail('not-allowed');
    return { ok: true, card, messages: [{ t: 'draw', d: { source: 'discard' } }] };
  }

  localMeld(ids) {
    const g = this.game;
    if (!this.canAct || g.phase !== 'play' || !Array.isArray(ids)) return fail('not-allowed');
    const res = g.layMeld(ids);
    if (!res) return fail('invalid-meld');
    return {
      ok: true,
      res,
      messages: [{ t: 'meld', d: { cards: res.cards.map(cardPayload) } }, ...this._overMessages()],
    };
  }

  localDiscard(id) {
    const g = this.game;
    if (!this.canAct || g.phase !== 'play') return fail('not-allowed');
    const card = g.discardCard(id);
    if (!card) return fail('invalid-discard');
    return {
      ok: true,
      card,
      messages: [{ t: 'discard', d: { card: cardPayload(card) } }, ...this._overMessages()],
    };
  }

  // ---- remote messages ---------------------------------------------------------------------------------------------

  // Never throws. Returns {ok, messages, event?}; ok=false means the payload was ignored.
  receive(t, d) {
    try {
      return this.isHost ? this._receiveAsHost(t, d) : this._receiveAsGuest(t, d);
    } catch {
      return fail('error');
    }
  }

  _remoteCanAct() {
    const g = this.game;
    return g.turn === 1 && g.winner === null && g.phase !== 'over';
  }

  _receiveAsHost(t, d) {
    const g = this.game;
    if (t === 'newgame') {
      const out = this.dealNewHand();
      return { ...out, event: 'deal' };
    }
    if (!this._remoteCanAct()) return fail('out-of-turn');

    if (t === 'draw') {
      if (!d || g.phase !== 'draw') return fail('bad-phase');
      if (d.source === 'discard') {
        return g.drawDiscard() ? { ok: true, event: 'opponent-draw', messages: [] } : fail('bad-draw');
      }
      if (d.source === 'stock') {
        const card = g.drawStock();
        if (card) return { ok: true, event: 'opponent-draw', messages: [{ t: 'drawn', d: { card: cardPayload(card) } }] };
        if (g.phase === 'over') return { ok: true, event: 'over', messages: this._overMessages() };
        return fail('bad-draw');
      }
      return fail('bad-draw');
    }

    if (t === 'meld') {
      const cards = d && parseCards(d.cards, { min: 3 });
      if (!cards || g.phase !== 'play') return fail('bad-meld');
      const res = g.layMeld(cards.map((c) => c.id));
      if (!res) return fail('bad-meld');
      return { ok: true, event: 'opponent-meld', messages: this._overMessages() };
    }

    if (t === 'discard') {
      const card = d && parseCard(d.card);
      if (!card || g.phase !== 'play') return fail('bad-discard');
      if (!g.discardCard(card.id)) return fail('bad-discard');
      return { ok: true, event: 'opponent-discard', messages: this._overMessages() };
    }
    return fail('unknown');
  }

  _receiveAsGuest(t, d) {
    const g = this.game;
    if (t === 'newgame') return this._applyDeal(d);
    if (this.awaitingDeal) return fail('no-deal');

    if (t === 'drawn') {
      const card = d && parseCard(d.card);
      if (!this.pendingDraw || !card || g.turn !== 0 || g.phase !== 'draw') return fail('unexpected');
      // The host may have just reshuffled the discard pile into the stock; mirror that before checking the card.
      g._reshuffleIfNeeded();
      if (!allUnseen(g, [card], { includeOpponentKnown: true })) return fail('duplicate-card');
      if (!g.drawStock(card)) return fail('unexpected');
      this.pendingDraw = false;
      return { ok: true, event: 'drawn', card, messages: [] };
    }

    if (t === 'over') return this._guestOver(d);

    if (!this._remoteCanAct()) return fail('out-of-turn');

    if (t === 'draw') {
      if (!d || g.phase !== 'draw') return fail('bad-phase');
      if (d.source === 'discard') {
        return g.drawDiscard() ? { ok: true, event: 'opponent-draw', messages: [] } : fail('bad-draw');
      }
      if (d.source === 'stock') {
        if (g.drawStock()) return { ok: true, event: 'opponent-draw', messages: [] };
        // An exhausted stock ends the hand: the host follows up with `over`.
        return g.stock.length === 0 && g.discard.length <= 1 ? { ok: true, event: 'exhausted', messages: [] } : fail('bad-draw');
      }
      return fail('bad-draw');
    }

    if (t === 'meld') {
      const cards = d && parseCards(d.cards, { min: 3 });
      if (!cards || g.phase !== 'play' || !allUnseen(g, cards)) return fail('bad-meld');
      return g.layOpponentMeld(cards) ? { ok: true, event: 'opponent-meld', messages: [] } : fail('bad-meld');
    }

    if (t === 'discard') {
      const card = d && parseCard(d.card);
      if (!card || g.phase !== 'play' || !allUnseen(g, [card])) return fail('bad-discard');
      return g.discardOpponentCard(card) ? { ok: true, event: 'opponent-discard', messages: [] } : fail('bad-discard');
    }
    return fail('unknown');
  }

  // The host ended the hand and reveals its remaining cards so both sides can score identically.
  _guestOver(d) {
    const g = this.game;
    const hand = d && parseCards(d.hand, { max: 13 });
    if (!hand || !allUnseen(g, hand)) return fail('bad-over');
    const roundEnded = g.phase === 'over' && g.winner !== null && g.pendingSettlement;
    const exhausted = g.winner === null && g.phase === 'draw' && g.stock.length === 0 && g.discard.length <= 1;
    if (!roundEnded && !exhausted) return fail('unexpected');
    if (hand.length !== g.hands[1].length) return fail('bad-over');
    const revealed = new Set(hand.map((c) => c.id));
    if (g.hands[1].some((c) => !c.hidden && !revealed.has(c.id))) return fail('bad-over');
    g.settleHidden(hand);
    this.pendingDraw = false;
    return { ok: true, event: 'over', messages: [] };
  }
}
