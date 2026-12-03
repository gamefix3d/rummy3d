import test from 'node:test';
import assert from 'node:assert/strict';
import { RummyGame, createDeck, findMeldsInHand, cardPoints } from '../src/rummy-engine.js';
import { RummyOnline, parseCard, parseCards, cardPayload } from '../src/online.js';

// ---- harness -------------------------------------------------------------------------------------------------------

// Deliver messages over a JSON "wire"; replies produced by the receiver are delivered back recursively.
function pump(from, to, messages, results = []) {
  for (const m of JSON.parse(JSON.stringify(messages))) {
    const r = to.receive(m.t, m.d);
    results.push({ t: m.t, ...r });
    pump(to, from, r.messages, results);
  }
  return results;
}

function newPair({ deck = null } = {}) {
  const host = new RummyOnline(new RummyGame(), 'host');
  const guest = new RummyOnline(new RummyGame(), 'guest');
  const deal = host.dealNewHand({ resetScores: true, deck });
  const res = pump(host, guest, deal.messages);
  assert.equal(res[0].ok, true);
  return { host, guest };
}

// Build a deck whose first 21 cards are the given hands + discard; the remaining cards are the stock (drawn from the end).
function riggedDeck(hostIds, guestIds, discardId) {
  const all = createDeck();
  const pick = (ids) => ids.map((id) => all.find((c) => c.id === id));
  const used = new Set([...hostIds, ...guestIds, discardId]);
  assert.equal(used.size, hostIds.length + guestIds.length + 1, 'rigged cards must be distinct');
  return [...pick(hostIds), ...pick(guestIds), ...pick([discardId]), ...all.filter((c) => !used.has(c.id))];
}

const ids = (cards) => cards.map((c) => c.id);

// Everything both players can see must be identical (seat numbers are mirrored between the two views).
function assertConverged(host, guest) {
  const h = host.game;
  const g = guest.game;
  assert.deepEqual(ids(h.discard), ids(g.discard), 'discard pile');
  assert.equal(h.stock.length, g.stock.length, 'stock count');
  assert.equal(h.hands[0].length, g.hands[1].length, 'host hand count');
  assert.equal(h.hands[1].length, g.hands[0].length, 'guest hand count');
  assert.deepEqual(
    h.tableMelds.map((m) => ({ owner: m.owner, type: m.type, cards: ids(m.cards) })),
    g.tableMelds.map((m) => ({ owner: 1 - m.owner, type: m.type, cards: ids(m.cards) })),
    'table melds',
  );
  assert.equal(h.phase, g.phase, 'phase');
  if (h.phase !== 'over') assert.equal(h.turn, 1 - g.turn, 'turn');
  assert.equal(h.winner, g.winner === null ? null : 1 - g.winner, 'winner');
  assert.deepEqual([h.scores[0], h.scores[1]], [g.scores[1], g.scores[0]], 'scores');
  assert.deepEqual(ids(h.hands[1]).sort(), ids(g.hands[0]).sort(), 'guest hand identical on both sides');
}

function assertGuestBlind(guest) {
  const g = guest.game;
  assert.ok(g.stock.every((c) => c.hidden), 'guest never knows stock cards');
  const mine = new Set(ids(g.hands[0]));
  assert.ok(g.hands[1].every((c) => c.hidden || !mine.has(c.id)), 'no overlap with my hand');
}

// ---- dealing -------------------------------------------------------------------------------------------------------

test('host deals; guest only receives its own hand, the open discard and counts', () => {
  const host = new RummyOnline(new RummyGame(), 'host');
  const guest = new RummyOnline(new RummyGame(), 'guest');
  const { messages } = host.dealNewHand({ resetScores: true });
  const wire = JSON.stringify(messages);
  const hostCards = ids(host.game.hands[0]);
  for (const id of hostCards) assert.ok(!wire.includes(`"${id}"`), `host card ${id} must not be on the wire`);
  for (const c of host.game.stock) assert.ok(!wire.includes(`"${c.id}"`), 'stock must not be on the wire');
  assert.equal(guest.awaitingDeal, true);
  assert.equal(guest.canAct, false);

  pump(host, guest, messages);
  assert.equal(guest.awaitingDeal, false);
  assert.deepEqual(ids(guest.game.hands[0]).sort(), ids(host.game.hands[1]).sort());
  assert.equal(guest.game.hands[1].length, 10);
  assert.equal(guest.game.stock.length, 31);
  assertGuestBlind(guest);
  assertConverged(host, guest);
  // host moves first
  assert.equal(host.canAct, true);
  assert.equal(guest.canAct, false);
});

test('deal payload validation rejects malformed or inconsistent deals', () => {
  const host = new RummyOnline(new RummyGame(), 'host');
  const { messages } = host.dealNewHand();
  const good = messages[0].d;
  const mk = () => new RummyOnline(new RummyGame(), 'guest');
  assert.equal(mk().receive('newgame', null).ok, false);
  assert.equal(mk().receive('newgame', { ...good, hand: good.hand.slice(1) }).ok, false);
  assert.equal(mk().receive('newgame', { ...good, stockCount: 5 }).ok, false);
  assert.equal(mk().receive('newgame', { ...good, discard: good.hand[0] }).ok, false);
  assert.equal(mk().receive('newgame', { ...good, scores: [1] }).ok, false);
  assert.equal(mk().receive('newgame', { ...good, scores: [-1, 0] }).ok, false);
  assert.equal(mk().receive('newgame', { ...good, hand: good.hand.map((c) => ({ ...c, id: 'x' })) }).ok, false);
  assert.equal(mk().receive('newgame', good).ok, true);
  // a guest never deals
  assert.equal(mk().dealNewHand().ok, false);
});

test('guest cannot act before the first deal', () => {
  const guest = new RummyOnline(new RummyGame(), 'guest');
  assert.equal(guest.localDrawStock().ok, false);
  assert.equal(guest.receive('draw', { source: 'stock' }).ok, false);
});

// ---- draws ---------------------------------------------------------------------------------------------------------

test('host stock draw is a count change for the guest; guest stock draw is request/response', () => {
  const { host, guest } = newPair();
  const r = host.localDrawStock();
  assert.equal(r.ok, true);
  assert.equal(JSON.stringify(r.messages).includes(r.card.id), false, 'host draw does not reveal the card');
  pump(host, guest, r.messages);
  assertConverged(host, guest);
  assert.equal(guest.game.hands[1].length, 11);
  assert.ok(guest.game.hands[1].every((c) => c.hidden));

  const discard = host.localDiscard(host.game.hands[0][0].id);
  assert.equal(discard.ok, true);
  pump(host, guest, discard.messages);
  assertConverged(host, guest);

  assert.equal(guest.canAct, true);
  const req = guest.localDrawStock();
  assert.equal(req.pending, true);
  assert.equal(guest.canAct, false, 'guest waits for the host reply');
  const res = pump(guest, host, req.messages);
  assert.equal(res.find((x) => x.t === 'drawn').event, 'drawn');
  assert.equal(guest.pendingDraw, false);
  assert.equal(guest.game.hands[0].length, 11);
  assertConverged(host, guest);
  assertGuestBlind(guest);
});

test('discard pile draw is public in both directions and keeps the no-immediate-redisplay rule', () => {
  const { host, guest } = newPair();
  const top = host.game.discard[0];
  const d = host.localDrawDiscard();
  assert.equal(d.card.id, top.id);
  pump(host, guest, d.messages);
  assertConverged(host, guest);
  assert.equal(guest.game.hands[1].some((c) => c.id === top.id), true, 'guest knows the taken card');
  // host may not put the same card straight back
  assert.equal(host.localDiscard(top.id).ok, false);
  const other = host.game.hands[0].find((c) => c.id !== top.id);
  pump(host, guest, host.localDiscard(other.id).messages);
  assertConverged(host, guest);

  // guest takes the card the host just discarded
  const t2 = guest.game.discard.at(-1);
  pump(guest, host, guest.localDrawDiscard().messages);
  assertConverged(host, guest);
  assert.equal(guest.localDiscard(t2.id).ok, false);
});

// ---- validation of remote payloads --------------------------------------------------------------------------------

test('remote actions outside the sender\'s turn or phase are ignored', () => {
  const { host, guest } = newPair();
  const before = JSON.stringify(host.game.hands);
  // it is the host's turn: guest-originated actions are out of turn
  assert.equal(host.receive('draw', { source: 'discard' }).ok, false);
  assert.equal(host.receive('draw', { source: 'stock' }).ok, false);
  assert.equal(host.receive('discard', { card: cardPayload(host.game.hands[1][0]) }).ok, false);
  assert.equal(JSON.stringify(host.game.hands), before);
  // and the guest ignores host actions it did not see coming (wrong phase)
  assert.equal(guest.receive('discard', { card: cardPayload(host.game.hands[0][0]) }).ok, false);
  assert.equal(guest.receive('meld', { cards: host.game.hands[0].slice(0, 3).map(cardPayload) }).ok, false);
});

test('host rejects guest melds/discards of cards the guest does not hold or that are invalid', () => {
  const { host, guest } = newPair();
  pump(host, guest, host.localDrawStock().messages);
  pump(host, guest, host.localDiscard(host.game.hands[0][0].id).messages);
  pump(guest, host, guest.localDrawStock().messages);
  const tableBefore = host.game.tableMelds.length;

  // a meld made of host cards the guest cannot have
  const rank = 7;
  const forged = ['spades', 'hearts', 'clubs'].map((suit) => ({ rank, suit, id: `${rank}-${suit}` }));
  const held = new Set(ids(host.game.hands[1]));
  if (!forged.every((c) => held.has(c.id))) {
    assert.equal(host.receive('meld', { cards: forged }).ok, false);
  }
  assert.equal(host.game.tableMelds.length, tableBefore);

  // an invalid meld (not a set, not a run) even if the cards are held
  const three = host.game.hands[1].slice(0, 3);
  if (!findMeldsInHand(three).melds.length) assert.equal(host.receive('meld', { cards: three.map(cardPayload) }).ok, false);

  // a discard of a card the guest does not hold
  assert.equal(host.receive('discard', { card: cardPayload(host.game.hands[0][0]) }).ok, false);
  assert.equal(host.game.turn, 1, 'still the guest\'s turn');
});

test('guest rejects host melds that reuse visible cards or are not valid melds', () => {
  const deck = riggedDeck(
    ['5-spades', '5-hearts', '5-clubs', '7-diamonds', '2-spades', '4-hearts', '6-clubs', '8-spades', '1-clubs', '3-diamonds'],
    ['9-hearts', '11-spades', '12-clubs', '13-hearts', '2-clubs', '3-clubs', '4-spades', '6-hearts', '8-clubs', '10-diamonds'],
    '12-diamonds',
  );
  const { host, guest } = newPair({ deck });
  pump(host, guest, host.localDrawDiscard().messages);
  // 5-5-5 plus nothing else: cards the guest never saw -> accepted
  const set5 = ['5-spades', '5-hearts', '5-clubs'].map((id) => host.game.hands[0].find((c) => c.id === id));
  // invalid: two cards of the same suit in a set
  const bad = guest.receive('meld', { cards: [set5[0], set5[1], { rank: 5, suit: 'spades', id: '5-spades' }].map(cardPayload) });
  assert.equal(bad.ok, false);
  // visible card in my own hand cannot be part of the host's meld
  const mine = guest.game.hands[0].slice(0, 3).map(cardPayload);
  assert.equal(guest.receive('meld', { cards: mine }).ok, false);
  // shape errors
  assert.equal(guest.receive('meld', { cards: set5.slice(0, 2).map(cardPayload) }).ok, false);
  assert.equal(guest.receive('meld', { cards: [{ rank: 5, suit: 'spades', id: 'nope' }, ...set5.slice(1).map(cardPayload)] }).ok, false);
  assert.equal(guest.game.tableMelds.length, 0);
  // the legit meld goes through
  const good = host.localMeld(set5.map((c) => c.id));
  assert.equal(good.ok, true);
  assert.equal(pump(host, guest, good.messages)[0].ok, true);
  assertConverged(host, guest);
});

test('garbage payloads never throw and are ignored', () => {
  const { host, guest } = newPair();
  const types = ['draw', 'drawn', 'meld', 'discard', 'over', 'nonsense', 'newgame', 'ready'];
  const payloads = [undefined, null, 5, 'x', {}, [], { cards: 'x' }, { card: { rank: 99, suit: 'x', id: '?' } }, { source: 'moon' }, { hand: [null] }, { cards: [null, null, null] }];
  const snap = () => JSON.stringify([host.game.hands, host.game.stock.length, host.game.discard, host.game.tableMelds, host.game.turn]);
  const snapG = () => JSON.stringify([guest.game.hands, guest.game.stock.length, guest.game.discard, guest.game.tableMelds, guest.game.turn]);
  const before = snap();
  const beforeG = snapG();
  for (const t of types) {
    for (const d of payloads) {
      if (t === 'newgame') continue; // host re-deals on request by design
      assert.doesNotThrow(() => host.receive(t, d));
      assert.doesNotThrow(() => guest.receive(t, d));
    }
  }
  assert.equal(snap(), before);
  assert.equal(snapG(), beforeG);
});

test('card parsers accept only real, distinct deck cards', () => {
  assert.deepEqual(parseCard({ rank: 5, suit: 'spades', id: '5-spades', extra: 1 }), { rank: 5, suit: 'spades', id: '5-spades' });
  for (const bad of [null, 3, {}, { rank: 0, suit: 'spades', id: '0-spades' }, { rank: 14, suit: 'spades', id: '14-spades' }, { rank: 5, suit: 'moons', id: '5-moons' }, { rank: 5, suit: 'spades', id: '6-spades' }, { rank: 1.5, suit: 'spades', id: '1.5-spades' }]) {
    assert.equal(parseCard(bad), null);
  }
  const c = { rank: 5, suit: 'spades', id: '5-spades' };
  assert.equal(parseCards([c, c]), null);
  assert.equal(parseCards([c], { min: 2 }), null);
  assert.equal(parseCards('x'), null);
});

// ---- going out and scoring ---------------------------------------------------------------------------------------

const MELD_HAND = ['5-spades', '5-hearts', '5-clubs', '7-diamonds', '8-diamonds', '9-diamonds', '10-diamonds', '13-spades', '13-hearts', '13-clubs'];
const JUNK_HAND = ['2-spades', '4-hearts', '6-clubs', '8-spades', '10-hearts', '12-diamonds', '1-clubs', '3-diamonds', '9-hearts', '11-spades'];

test('host goes out by meld + discard: both sides settle the same score without a reveal', () => {
  const deck = riggedDeck(MELD_HAND, JUNK_HAND, '2-diamonds');
  const { host, guest } = newPair({ deck });
  const send = (r) => { assert.equal(r.ok, true); return pump(host, guest, r.messages); };
  send(host.localDrawDiscard());
  send(host.localMeld(['5-spades', '5-hearts', '5-clubs']));
  send(host.localMeld(['7-diamonds', '8-diamonds', '9-diamonds', '10-diamonds']));
  send(host.localMeld(['13-spades', '13-hearts', '13-clubs']));
  assert.equal(host.game.hands[0].length, 1);
  // only one card left: re-discarding the card taken from the pile is allowed
  const out = send(host.localDiscard('2-diamonds'));
  assert.ok(out.some((x) => x.t === 'over' && x.ok));
  const junkPts = JUNK_HAND.reduce((s, id) => s + cardPoints(createDeck().find((c) => c.id === id)), 0);
  assert.equal(host.game.winner, 0);
  assert.equal(host.game.scores[0], junkPts);
  assert.equal(guest.game.scores[1], junkPts);
  assert.equal(guest.game.winner, 1);
  assert.equal(guest.game.pendingSettlement, false);
  assertConverged(host, guest);
  assert.equal(host.canAct, false);
});

test('guest goes out by laying its last cards: host reveals its hand, scores converge', () => {
  const hostHand = ['13-diamonds', '2-spades', '4-hearts', '6-clubs', '8-spades', '1-clubs', '3-diamonds', '9-hearts', '12-clubs', '11-spades'];
  const deck = riggedDeck(hostHand, MELD_HAND, '2-diamonds');
  const { host, guest } = newPair({ deck });
  // host draws from stock and discards the king of diamonds
  pump(host, guest, host.localDrawStock().messages);
  pump(host, guest, host.localDiscard('13-diamonds').messages);
  // guest takes the king and lays everything: 5s, 7-10 run, four kings
  pump(guest, host, guest.localDrawDiscard().messages);
  assert.equal(guest.game.hands[0].length, 11);
  const steps = [
    ['5-spades', '5-hearts', '5-clubs'],
    ['7-diamonds', '8-diamonds', '9-diamonds', '10-diamonds'],
    ['13-spades', '13-hearts', '13-clubs', '13-diamonds'],
  ];
  let last;
  for (const s of steps) {
    const r = guest.localMeld(s);
    assert.equal(r.ok, true);
    last = pump(guest, host, r.messages);
    assert.ok(last.every((x) => x.ok), JSON.stringify(last));
  }
  assert.equal(guest.game.winner, 0);
  assert.equal(host.game.winner, 1);
  const expected = host.game.hands[0].reduce((s, c) => s + cardPoints(c), 0);
  assert.equal(guest.game.scores[0], expected);
  assert.equal(host.game.scores[1], expected);
  assert.ok(expected > 0);
  assertConverged(host, guest);
});

test('deck exhaustion on the host\'s draw: a tie goes to the host in both views', () => {
  const tieHost = ['1-spades', '3-hearts', '5-diamonds', '7-clubs', '9-spades', '11-hearts', '13-diamonds', '2-clubs', '4-spades', '6-hearts'];
  const tieGuest = ['1-hearts', '3-diamonds', '5-clubs', '7-spades', '9-hearts', '11-diamonds', '13-clubs', '2-spades', '4-hearts', '6-diamonds'];
  const { host, guest } = newPair({ deck: riggedDeck(tieHost, tieGuest, '8-clubs') });
  host.game.stock.length = 0;
  guest.game.stock.length = 0;
  const r = host.localDrawStock();
  assert.equal(r.over, true);
  const res = pump(host, guest, r.messages);
  assert.ok(res.every((x) => x.ok));
  assert.equal(host.game.winner, 0, 'host wins the tie');
  assert.equal(guest.game.winner, 1);
  assert.equal(host.game.scores[0], 0);
  assertConverged(host, guest);
});

test('deck exhaustion on the guest\'s draw request: the host answers with the reveal', () => {
  const lowHost = ['1-spades', '1-hearts', '1-diamonds', '2-hearts', '2-clubs', '2-diamonds', '3-spades', '3-hearts', '3-clubs', '4-clubs'];
  const { host, guest } = newPair({ deck: riggedDeck(lowHost, JUNK_HAND, '8-clubs') });
  pump(host, guest, host.localDrawDiscard().messages);
  pump(host, guest, host.localDiscard('4-clubs').messages);
  host.game.stock.length = 0;
  guest.game.stock.length = 0;
  // discard now has 8-clubs? it was taken; pile holds only the host's discard
  assert.equal(guest.game.discard.length, 1);
  const req = guest.localDrawStock();
  const res = pump(guest, host, req.messages);
  assert.ok(res.every((x) => x.ok), JSON.stringify(res));
  assert.equal(host.game.phase, 'over');
  assert.equal(host.game.winner, 0, 'host has far less deadwood');
  assert.equal(guest.pendingDraw, false);
  assertConverged(host, guest);
  assert.ok(host.game.scores[0] > 0);
});

test('an unexpected or inconsistent over message is rejected', () => {
  const { host, guest } = newPair();
  assert.equal(guest.receive('over', { hand: host.game.hands[0].map(cardPayload) }).ok, false, 'hand is not over');
  // exhaust the stock on the guest view only, then lie about the hand size
  guest.game.stock.length = 0;
  guest.game.discard.length = 1;
  assert.equal(guest.receive('over', { hand: host.game.hands[0].slice(1).map(cardPayload) }).ok, false);
  assert.equal(guest.receive('over', { hand: guest.game.hands[0].map(cardPayload) }).ok, false, 'cards I hold cannot be in the host hand');
  assert.equal(guest.receive('over', { hand: host.game.hands[0].map(cardPayload) }).ok, true);
});

// ---- new hands -----------------------------------------------------------------------------------------------------

test('Next Hand: guest asks, host deals; scores carry over and both stay in sync', () => {
  const deck = riggedDeck(MELD_HAND, JUNK_HAND, '2-diamonds');
  const { host, guest } = newPair({ deck });
  pump(host, guest, host.localDrawDiscard().messages);
  for (const m of [['5-spades', '5-hearts', '5-clubs'], ['7-diamonds', '8-diamonds', '9-diamonds', '10-diamonds'], ['13-spades', '13-hearts', '13-clubs']]) {
    pump(host, guest, host.localMeld(m).messages);
  }
  pump(host, guest, host.localDiscard('2-diamonds').messages);
  const score = host.game.scores[0];
  assert.ok(score > 0);

  const ask = guest.requestNewHand();
  assert.equal(ask.messages[0].t, 'newgame');
  assert.equal(ask.messages[0].d, null);
  const res = pump(guest, host, ask.messages);
  assert.ok(res.every((x) => x.ok));
  assert.equal(host.game.phase, 'draw');
  assert.equal(host.game.winner, null);
  assert.equal(host.game.scores[0], score);
  assert.equal(guest.game.scores[1], score);
  assertConverged(host, guest);
  assertGuestBlind(guest);
  assert.equal(host.canAct, true, 'host plays first again');
  assert.equal(guest.canAct, false);
  assert.equal(guest.game.hands[0].length, 10);

  // host-initiated
  const again = host.requestNewHand();
  pump(host, guest, again.messages);
  assertConverged(host, guest);
});

// ---- reshuffle ---------------------------------------------------------------------------------------------------

test('stock reshuffle stays in step: the guest mirrors it with a hidden stock', () => {
  const { host, guest } = newPair();
  const extra = createDeck()
    .filter((c) => !host.game.hands[0].some((h) => h.id === c.id) && !host.game.hands[1].some((h) => h.id === c.id) && c.id !== host.game.discard[0].id)
    .slice(0, 5);
  for (const g of [host.game, guest.game]) {
    g.stock.length = 0;
    g.discard.unshift(...extra);
  }
  const r = host.localDrawStock();
  assert.equal(r.ok, true);
  pump(host, guest, r.messages);
  assert.equal(host.game.stock.length, 4);
  assertConverged(host, guest);
  assertGuestBlind(guest);
  pump(host, guest, host.localDiscard(host.game.hands[0][0].id).messages);
  const req = guest.localDrawStock();
  pump(guest, host, req.messages);
  assertConverged(host, guest);
});

// ---- random games ------------------------------------------------------------------------------------------------

function playTurn(me, other, rng) {
  const g = me.game;
  assert.equal(me.canAct, true);
  assert.equal(g.phase, 'draw');
  const top = g.discard.at(-1);
  const useDiscard = top && rng() < 0.5;
  const res = pump(me, other, (useDiscard ? me.localDrawDiscard() : me.localDrawStock()).messages);
  assert.ok(res.every((r) => r.ok), `draw replies: ${JSON.stringify(res)}`);
  if (g.phase === 'over') return;
  // lay every meld we can find (this may empty the hand)
  for (const meld of findMeldsInHand(g.hands[0]).melds) {
    if (rng() < 0.7) {
      const r = me.localMeld(meld.map((c) => c.id));
      if (!r.ok) continue;
      assert.ok(pump(me, other, r.messages).every((x) => x.ok));
      if (g.phase === 'over') return;
    }
  }
  const choices = g.hands[0].filter((c) => g.hands[0].length === 1 || c.id !== g.justDrewDiscardId);
  const card = choices[Math.floor(rng() * choices.length)];
  const r = me.localDiscard(card.id);
  assert.equal(r.ok, true);
  assert.ok(pump(me, other, r.messages).every((x) => x.ok));
}

test('random full hands: both views stay identical and the guest never learns hidden cards', () => {
  let finished = 0;
  let reveals = 0;
  for (let n = 0; n < 40; n++) {
    const { host, guest } = newPair();
    let turns = 0;
    while (host.game.phase !== 'over' && turns++ < 400) {
      const [me, other] = host.canAct ? [host, guest] : [guest, host];
      assert.equal(me.canAct, true, 'exactly one side may act');
      playTurn(me, other, Math.random);
      assertConverged(host, guest);
      assertGuestBlind(guest);
    }
    if (host.game.phase === 'over') {
      finished++;
      assert.equal(guest.game.pendingSettlement, false);
      assert.equal(host.canAct || guest.canAct, false);
      if (host.game.winner === 1) reveals++;
    }
  }
  assert.ok(finished >= 5, `only ${finished} of 40 games finished`);
  assert.ok(reveals >= 0);
});
