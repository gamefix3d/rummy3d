import test from 'node:test';
import assert from 'node:assert/strict';
import { RummyGame, isValidMeld, findMeldsInHand } from '../src/rummy-engine.js';

test('initial deal gives 10 cards each, 1 discard, 31 stock', () => {
  const g = new RummyGame();
  assert.equal(g.hands[0].length, 10);
  assert.equal(g.hands[1].length, 10);
  assert.equal(g.discard.length, 1);
  assert.equal(g.stock.length, 31);
  assert.equal(g.phase, 'draw');
});

test('validates sets and runs accurately', () => {
  assert.equal(isValidMeld([
    { rank: 7, suit: 'spades', id: '7-spades' },
    { rank: 7, suit: 'hearts', id: '7-hearts' },
    { rank: 7, suit: 'clubs', id: '7-clubs' },
  ]), 'set');
  assert.equal(isValidMeld([
    { rank: 4, suit: 'hearts', id: '4-hearts' },
    { rank: 5, suit: 'hearts', id: '5-hearts' },
    { rank: 6, suit: 'hearts', id: '6-hearts' },
  ]), 'run');
  assert.equal(isValidMeld([
    { rank: 4, suit: 'hearts', id: '4-hearts' },
    { rank: 5, suit: 'spades', id: '5-spades' },
    { rank: 6, suit: 'hearts', id: '6-hearts' },
  ]), false);
});

test('draw, meld, and discard flow advances turn and detects win when hand empties', () => {
  const g = new RummyGame();
  g.hands[0] = [
    { rank: 5, suit: 'spades', id: '5-spades' },
    { rank: 5, suit: 'hearts', id: '5-hearts' },
    { rank: 5, suit: 'clubs', id: '5-clubs' },
  ];
  // keep the deck free of duplicates of the rigged hand so the stock draw cannot collide with the meld
  g.stock = g.stock.filter((c) => !['5-spades', '5-hearts', '5-clubs'].includes(c.id));
  g.drawStock();
  assert.equal(g.phase, 'play');
  const m = g.layMeld(['5-spades', '5-hearts', '5-clubs']);
  assert.ok(m);
  assert.equal(g.hands[0].length, 1);
  g.discardCard(g.hands[0][0].id);
  assert.equal(g.winner, 0);
  assert.equal(g.phase, 'over');
});

test('AI completes a full turn cleanly', () => {
  const g = new RummyGame();
  g.drawStock();
  g.discardCard(g.hands[0][0].id);
  assert.equal(g.turn, 1);
  g.playAiTurn();
  assert.equal(g.turn, 0);
});

test('cannot immediately re-discard card just drawn from discard pile', () => {
  const g = new RummyGame();
  const top = g.discard[g.discard.length - 1];
  g.drawDiscard();
  assert.equal(g.discardCard(top.id), null);
  assert.ok(g.discardCard(g.hands[0][0].id));
});

test('findMeldsInHand computes optimal melds and deadwood points', () => {
  const hand = [
    { rank: 10, suit: 'spades', id: '10-spades' },
    { rank: 10, suit: 'hearts', id: '10-hearts' },
    { rank: 10, suit: 'clubs', id: '10-clubs' },
    { rank: 1, suit: 'diamonds', id: '1-diamonds' },
    { rank: 5, suit: 'diamonds', id: '5-diamonds' },
  ];
  const res = findMeldsInHand(hand);
  assert.equal(res.melds.length, 1);
  assert.equal(res.deadwoodPoints, 6);
});

test('reshuffles discard into stock when stock runs empty', () => {
  const g = new RummyGame();
  g.discard.push(...g.stock.splice(0, g.stock.length));
  assert.equal(g.stock.length, 0);
  const drawn = g.drawStock();
  assert.ok(drawn);
  assert.equal(g.discard.length, 1);
});
