import test from 'node:test';
import assert from 'node:assert/strict';
import {
  P2PSession,
  PROTOCOL_VERSION,
  buildInviteUrl,
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
  peerIdFor,
  readJoinCodeFromUrl,
} from '../src/p2p-core.js';

// ---- In-memory PeerJS stand-in -------------------------------------------------
function makeNetwork() {
  const peers = new Map();
  let anon = 0;
  const tick = () => new Promise((r) => setTimeout(r, 0));

  class FakeConn {
    constructor(owner) { this.owner = owner; this.handlers = {}; this.partner = null; this.open = false; }
    on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
    emit(ev, arg) { for (const fn of this.handlers[ev] || []) fn(arg); }
    send(data) {
      if (!this.open || !this.partner) throw new Error('not open');
      const copy = JSON.parse(JSON.stringify(data));
      const target = this.partner;
      queueMicrotask(() => target.emit('data', copy));
    }
    close() {
      if (this.closed) return;
      this.closed = true;
      this.open = false;
      const p = this.partner;
      this.partner = null;
      this.emit('close');
      if (p) { p.open = false; p.partner = null; p.closed = true; queueMicrotask(() => p.emit('close')); }
    }
  }

  class FakePeer {
    constructor(id) {
      this.handlers = {};
      this.destroyed = false;
      this.id = id ?? `anon-${anon++}`;
      queueMicrotask(() => {
        if (peers.has(this.id)) { this.emit('error', { type: 'unavailable-id' }); return; }
        peers.set(this.id, this);
        this.registered = true;
        this.emit('open', this.id);
      });
    }
    on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
    emit(ev, arg) { for (const fn of this.handlers[ev] || []) fn(arg); }
    connect(remoteId) {
      const local = new FakeConn(this);
      queueMicrotask(() => {
        const remote = peers.get(remoteId);
        if (!remote) { this.emit('error', { type: 'peer-unavailable' }); return; }
        const far = new FakeConn(remote);
        local.partner = far; far.partner = local;
        remote.emit('connection', far);
        if (far.closed) { local.closed = true; local.emit('close'); return; } // host refused the connection
        local.open = true; far.open = true;
        local.emit('open'); far.emit('open');
      });
      return local;
    }
    reconnect() {}
    destroy() {
      this.destroyed = true;
      if (this.registered) peers.delete(this.id);
    }
  }
  return { FakePeer, peers, tick: async () => { for (let i = 0; i < 6; i++) await tick(); } };
}

function pair(opts = {}) {
  const net = makeNetwork();
  const mk = (extra = {}) => new P2PSession({ gameId: 'chess3d', PeerCtor: net.FakePeer, heartbeatMs: 0, connectTimeoutMs: 5000, ...opts, ...extra });
  return { net, mk };
}

async function connect(net, host, guest) {
  host.host();
  await net.tick();
  guest.join(host.code);
  await net.tick();
}

// ---- Helpers --------------------------------------------------------------------
test('generateRoomCode produces 6 unambiguous characters', () => {
  for (let i = 0; i < 200; i++) {
    const code = generateRoomCode();
    assert.equal(code.length, 6);
    assert.ok(isValidRoomCode(code), code);
    assert.ok(!/[01OI]/.test(code), `ambiguous char in ${code}`);
  }
  assert.equal(generateRoomCode(() => 0), 'AAAAAA');
});

test('normalizeRoomCode accepts codes, spacing, dashes and invite links', () => {
  assert.equal(normalizeRoomCode('abc234'), 'ABC234');
  assert.equal(normalizeRoomCode(' abc-234 '), 'ABC234');
  assert.equal(normalizeRoomCode('https://gamefix3d.github.io/chess3d/?join=ABC234'), 'ABC234');
  assert.equal(normalizeRoomCode('https://x.test/chess3d/?e2e&join=abc234#top'), 'ABC234');
  assert.equal(normalizeRoomCode('ABC23'), '');
  assert.equal(normalizeRoomCode('ABC2345'), '');
  assert.equal(normalizeRoomCode('ABC10O'), '', 'ambiguous characters are not part of the alphabet');
  assert.equal(normalizeRoomCode(null), '');
});

test('peer ids, invite links and URL parsing', () => {
  assert.equal(peerIdFor('chess3d', 'ABC234'), 'gf3d-chess3d-ABC234');
  assert.equal(buildInviteUrl({ origin: 'https://h.io', pathname: '/chess3d/' }, 'ABC234'), 'https://h.io/chess3d/?join=ABC234');
  assert.equal(readJoinCodeFromUrl('?join=abc234'), 'ABC234');
  assert.equal(readJoinCodeFromUrl('?join=nope'), '');
  assert.equal(readJoinCodeFromUrl(''), '');
});

// ---- Session --------------------------------------------------------------------
test('host and guest connect and learn their roles', async () => {
  const { net, mk } = pair();
  const host = mk();
  const guest = mk();
  const events = [];
  host.on('connect', (e) => events.push(['host', e.role]));
  guest.on('connect', (e) => events.push(['guest', e.role]));
  await connect(net, host, guest);
  assert.ok(isValidRoomCode(host.code));
  assert.equal(host.state, 'connected');
  assert.equal(guest.state, 'connected');
  assert.ok(host.isHost && guest.isGuest);
  assert.deepEqual(events.sort(), [['guest', 'guest'], ['host', 'host']]);
});

test('messages flow both ways and are tagged with their type', async () => {
  const { net, mk } = pair();
  const host = mk();
  const guest = mk();
  const got = { host: [], guest: [] };
  host.on('message', (m) => got.host.push(m));
  guest.on('message', (m) => got.guest.push(m));
  await connect(net, host, guest);
  assert.equal(host.send('move', { from: [6, 4], to: [4, 4] }), true);
  assert.equal(guest.send('move', { from: [1, 4], to: [3, 4] }), true);
  assert.equal(host.send('newgame', null), true);
  await net.tick();
  assert.deepEqual(got.guest, [{ t: 'move', d: { from: [6, 4], to: [4, 4] } }, { t: 'newgame', d: null }]);
  assert.deepEqual(got.host, [{ t: 'move', d: { from: [1, 4], to: [3, 4] } }]);
});

test('send returns false while not connected', async () => {
  const { mk } = pair();
  const s = mk();
  assert.equal(s.send('move', {}), false);
  s.host();
  assert.equal(s.send('move', {}), false);
});

test('joining an unknown room reports a friendly error', async () => {
  const { net, mk } = pair();
  const guest = mk();
  guest.join('ZZZZZZ');
  await net.tick();
  assert.equal(guest.state, 'error');
  assert.match(guest.error, /room not found/i);
});

test('joining with a malformed code fails without touching the network', async () => {
  const { net, mk } = pair();
  const guest = mk();
  guest.join('12');
  assert.equal(guest.state, 'error');
  assert.match(guest.error, /not valid/i);
  assert.equal(net.peers.size, 0);
});

test('a code collision on the broker is retried with a fresh code', async () => {
  const { net, mk } = pair();
  net.peers.set(peerIdFor('chess3d', 'AAAAAA'), {});
  const seq = [0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
  let i = 0;
  const host = mk({ rng: () => seq[i++ % seq.length] });
  host.host();
  await net.tick();
  assert.equal(host.state, 'hosting');
  assert.notEqual(host.code, 'AAAAAA');
  assert.ok(isValidRoomCode(host.code));
});

test('a game id mismatch is rejected', async () => {
  const net = makeNetwork();
  const host = new P2PSession({ gameId: 'chess3d', PeerCtor: net.FakePeer, heartbeatMs: 0 });
  host.host();
  await net.tick();
  const guest = new P2PSession({ gameId: 'checkers3d', PeerCtor: net.FakePeer, heartbeatMs: 0 });
  // Same code, but the peer id embeds the game id so the guest cannot even find the room.
  guest.join(host.code);
  await net.tick();
  assert.equal(guest.state, 'error');
  assert.equal(host.state, 'hosting');
});

test('messages from another game on an open channel are refused', async () => {
  const { net, mk } = pair();
  const host = mk();
  const guest = mk();
  await connect(net, host, guest);
  host.conn.partner.emit('data', { g: 'other3d', t: 'move', d: {} });
  assert.equal(guest.state, 'error');
  assert.match(guest.error, /different game/i);
});

test('an incompatible protocol version is refused', async () => {
  const { net, mk } = pair();
  const host = mk();
  host.host();
  await net.tick();
  const guest = mk();
  guest.join(host.code);
  guest._bind = function (conn) { // force a bad hello from the guest side
    this.conn = conn;
    conn.on('open', () => conn.send({ g: 'chess3d', t: 'hello', d: { v: PROTOCOL_VERSION + 1 } }));
    conn.on('data', () => {});
  };
  await net.tick();
  assert.equal(host.state, 'error');
  assert.match(host.error, /incompatible/i);
  guest.close();
});

test('only one opponent may join a room', async () => {
  const { net, mk } = pair();
  const host = mk();
  const guest = mk();
  await connect(net, host, guest);
  const intruder = mk();
  intruder.join(host.code);
  await net.tick();
  assert.equal(host.state, 'connected');
  assert.notEqual(intruder.state, 'connected');
  const got = [];
  host.on('message', (m) => got.push(m));
  guest.send('move', { ok: true });
  await net.tick();
  assert.equal(got.length, 1);
});

test('guest leaving notifies the host, who can host again', async () => {
  const { net, mk } = pair();
  const host = mk();
  const guest = mk();
  const reasons = [];
  host.on('disconnect', (e) => reasons.push(e.reason));
  await connect(net, host, guest);
  guest.close();
  await net.tick();
  assert.deepEqual(reasons, ['remote']);
  assert.equal(host.state, 'closed');
  assert.match(host.error, /disconnected/i);
  assert.equal(guest.state, 'idle');
  host.close();
  host.host();
  await net.tick();
  assert.equal(host.state, 'hosting');
});

test('close() on a connected session reports a local disconnect and drops the peer', async () => {
  const { net, mk } = pair();
  const host = mk();
  const guest = mk();
  const reasons = [];
  host.on('disconnect', (e) => reasons.push(e.reason));
  await connect(net, host, guest);
  host.close();
  await net.tick();
  assert.deepEqual(reasons, ['local']);
  assert.equal(host.state, 'idle');
  assert.equal(guest.state, 'closed');
  assert.equal(host.send('move', {}), false);
});

test('a silent peer is dropped by the heartbeat', async () => {
  const net = makeNetwork();
  let clock = 1000;
  const mk = () => new P2PSession({ gameId: 'chess3d', PeerCtor: net.FakePeer, heartbeatMs: 0, timeoutMs: 12000, now: () => clock });
  const host = mk();
  const guest = mk();
  const reasons = [];
  host.on('disconnect', (e) => reasons.push(e.reason));
  await connect(net, host, guest);
  clock += 5000;
  host.checkHeartbeat(); // within tolerance: sends a ping, stays connected
  await net.tick();
  assert.equal(host.state, 'connected');
  clock += 20000;
  guest.conn.send = () => {}; // the guest goes silent
  host.checkHeartbeat();
  assert.equal(host.state, 'closed');
  assert.deepEqual(reasons, ['timeout']);
  assert.match(host.error, /stopped responding/i);
});

test('pings keep the connection alive and never reach game listeners', async () => {
  const net = makeNetwork();
  let clock = 0;
  const mk = () => new P2PSession({ gameId: 'chess3d', PeerCtor: net.FakePeer, heartbeatMs: 0, timeoutMs: 12000, now: () => clock });
  const host = mk();
  const guest = mk();
  const seen = [];
  guest.on('message', (m) => seen.push(m));
  await connect(net, host, guest);
  for (let i = 0; i < 6; i++) {
    clock += 5000;
    host.checkHeartbeat();
    guest.checkHeartbeat();
    await net.tick();
  }
  assert.equal(host.state, 'connected');
  assert.equal(guest.state, 'connected');
  assert.deepEqual(seen, []);
});

test('guests that never reach the host time out', async () => {
  const net = makeNetwork();
  const host = new P2PSession({ gameId: 'chess3d', PeerCtor: net.FakePeer, heartbeatMs: 0 });
  host.host();
  await net.tick();
  const guest = new P2PSession({ gameId: 'chess3d', PeerCtor: net.FakePeer, heartbeatMs: 0, connectTimeoutMs: 20 });
  // Make the host ignore the connection so the handshake never completes.
  host.peer.handlers.connection = [];
  guest.join(host.code);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(guest.state, 'error');
  assert.match(guest.error, /could not reach the host/i);
});

test('state events are emitted for the UI', async () => {
  const { net, mk } = pair();
  const host = mk();
  const states = [];
  host.on('state', (s) => states.push(s.state));
  host.host();
  await net.tick();
  host.close();
  assert.deepEqual(states, ['hosting', 'hosting', 'idle']);
});

test('a listener that throws does not break the session', async () => {
  const { net, mk } = pair();
  const host = mk();
  const guest = mk();
  guest.on('message', () => { throw new Error('boom'); });
  const ok = [];
  guest.on('message', (m) => ok.push(m.t));
  const orig = console.error;
  console.error = () => {};
  try {
    await connect(net, host, guest);
    host.send('move', {});
    await net.tick();
  } finally {
    console.error = orig;
  }
  assert.deepEqual(ok, ['move']);
  assert.equal(guest.state, 'connected');
});
