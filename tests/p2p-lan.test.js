import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { P2PSession, buildLanInviteUrl, readJoinCodeFromUrl } from '../src/p2p-core.js';
import { LanLink, decodeLanCode, encodeLanCode, extractLanCode, isLanCode, lanCodeKind, slimSdp } from '../src/p2p-lan.js';

// ---- Fake WebRTC: just enough RTCPeerConnection / RTCDataChannel to wire two peers together ----
function makeRtc() {
  const registry = new Map();
  let n = 0;
  const tick = () => new Promise((r) => setTimeout(r, 0));

  class FakeDC {
    constructor() { this.readyState = 'connecting'; this.partner = null; }
    send(data) {
      if (this.readyState !== 'open') throw new Error('not open');
      const p = this.partner;
      queueMicrotask(() => p.onmessage?.({ data }));
    }
    open() { this.readyState = 'open'; this.onopen?.(); }
    close() {
      if (this.readyState === 'closed') return;
      this.readyState = 'closed';
      const p = this.partner;
      this.onclose?.();
      if (p && p.readyState !== 'closed') queueMicrotask(() => p.close());
    }
  }

  class FakeRTC {
    constructor(config) {
      this.config = config;
      this.id = ++n;
      registry.set(this.id, this);
      this.iceGatheringState = 'new';
      this.connectionState = 'new';
      this.listeners = {};
      this.dc = null;
      this.localDescription = null;
    }
    addEventListener(ev, fn) { (this.listeners[ev] ||= new Set()).add(fn); }
    removeEventListener(ev, fn) { this.listeners[ev]?.delete(fn); }
    fire(ev, arg = {}) { for (const fn of [...(this.listeners[ev] || [])]) fn(arg); }
    createDataChannel() { this.dc = new FakeDC(); return this.dc; }
    sdp() {
      return `v=0\r\ns=fake-${this.id}\r\na=candidate:1 1 udp 2122260223 192.168.1.5 5000 typ host\r\na=candidate:2 1 tcp 1518280447 192.168.1.5 9 typ host\r\na=candidate:3 1 udp 1 fe80::1 5001 typ host\r\n`;
    }
    async createOffer() { return { type: 'offer', sdp: this.sdp() }; }
    async createAnswer() { return { type: 'answer', sdp: this.sdp() }; }
    async setLocalDescription(d) {
      this.localDescription = d;
      queueMicrotask(() => { this.iceGatheringState = 'complete'; this.fire('icegatheringstatechange'); });
    }
    async setRemoteDescription({ type, sdp }) {
      const m = /s=fake-(\d+)/.exec(sdp);
      const remote = m && registry.get(Number(m[1]));
      if (!remote) throw new Error('bad sdp');
      this.remote = remote;
      if (type === 'answer') {
        const guestDc = new FakeDC();
        guestDc.partner = this.dc;
        this.dc.partner = guestDc;
        remote.ondatachannel?.({ channel: guestDc });
        this.connectionState = remote.connectionState = 'connected';
        queueMicrotask(() => { this.dc.open(); guestDc.open(); });
      }
    }
    close() {
      this.connectionState = 'closed';
      this.fire('connectionstatechange');
    }
  }
  return { FakeRTC, registry, tick: async () => { for (let i = 0; i < 8; i++) await tick(); } };
}

const SDP = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\na=candidate:1 1 udp 2122260223 192.168.1.5 5000 typ host\r\n';

// ---- Codes -----------------------------------------------------------------------
test('encode/decode roundtrip keeps kind, game id and sdp (compressed and raw)', async () => {
  for (const compress of [true, false]) {
    const offer = await encodeLanCode('offer', 'chess3d', SDP, { compress });
    assert.equal(lanCodeKind(offer), 'offer');
    assert.match(offer, compress ? /^GFOz/ : /^GFOr/);
    const dec = await decodeLanCode(offer);
    assert.deepEqual({ kind: dec.kind, gameId: dec.gameId, sdp: dec.sdp }, { kind: 'offer', gameId: 'chess3d', sdp: SDP });
    const answer = await encodeLanCode('answer', 'go3d', SDP, { compress });
    assert.equal(lanCodeKind(answer), 'answer');
    assert.equal((await decodeLanCode(answer)).gameId, 'go3d');
  }
});

test('codes only use URL-safe characters and compression shrinks large sdp', async () => {
  const big = `${SDP}${'a=candidate:9 1 udp 2122260223 192.168.1.5 5000 typ host\r\n'.repeat(10)}`;
  const z = await encodeLanCode('offer', 'chess3d', big);
  const r = await encodeLanCode('offer', 'chess3d', big, { compress: false });
  assert.match(z, /^[A-Za-z0-9_-]+$/);
  assert.ok(z.length < r.length);
});

test('encodeLanCode rejects an unknown kind; decodeLanCode rejects junk and corruption', async () => {
  await assert.rejects(() => encodeLanCode('nope', 'chess3d', SDP));
  await assert.rejects(() => decodeLanCode('hello world'));
  await assert.rejects(() => decodeLanCode(''));
  await assert.rejects(() => decodeLanCode(null));
  const raw = `GFOr${Buffer.from('no-newline-here-and-long-enough-to-pass-the-length-check').toString('base64url')}`;
  await assert.rejects(() => decodeLanCode(raw), /corrupt/i);
  const notSdp = `GFOr${Buffer.from('chess3d\nhello this is not an sdp document at all').toString('base64url')}`;
  await assert.rejects(() => decodeLanCode(notSdp), /corrupt/i);
  const badZ = `GFOz${'A'.repeat(60)}`;
  await assert.rejects(() => decodeLanCode(badZ));
});

test('extractLanCode finds codes in links, wrapped text and quotes; ignores room codes', async () => {
  const code = await encodeLanCode('offer', 'chess3d', SDP);
  assert.equal(extractLanCode(code), code);
  assert.equal(extractLanCode(`  "${code}"  `), code);
  assert.equal(extractLanCode(`https://x.test/chess3d/?e2e&lan=${code}#top`), code);
  const wrapped = code.replace(/(.{20})/g, '$1\n  ');
  assert.equal(extractLanCode(wrapped), code);
  assert.equal(extractLanCode('ABC234'), '');
  assert.equal(extractLanCode('GFOz'), '');
  assert.equal(extractLanCode(undefined), '');
  assert.ok(isLanCode(code));
  assert.ok(!isLanCode(`${code}!`));
  assert.ok(!isLanCode('ABC234'));
  assert.equal(lanCodeKind('ABC234'), null);
});

test('slimSdp drops tcp and link-local candidates but keeps everything else', () => {
  const out = slimSdp(`v=0\r\n\r\ns=-\r\na=candidate:1 1 udp 1 192.168.1.5 5000 typ host\r\na=candidate:2 1 tcp 1 192.168.1.5 9 typ host\r\na=candidate:3 1 udp 1 fe80::1 5001 typ host\r\na=candidate:4 1 UDP 1 2001:db8::1 5002 typ host\r\na=fingerprint:sha-256 AA\r\n`);
  const lines = out.split('\r\n');
  assert.deepEqual(lines, ['v=0', 's=-', 'a=candidate:1 1 udp 1 192.168.1.5 5000 typ host', 'a=candidate:4 1 UDP 1 2001:db8::1 5002 typ host', 'a=fingerprint:sha-256 AA', '']);
});

test('invite links: build and read back the LAN code; room codes still win nothing from ?lan', async () => {
  const code = await encodeLanCode('offer', 'chess3d', SDP);
  const url = buildLanInviteUrl({ origin: 'https://h.io', pathname: '/chess3d/' }, code);
  assert.equal(url, `https://h.io/chess3d/?lan=${code}`);
  assert.equal(readJoinCodeFromUrl(new URL(url).search), code);
  assert.equal(readJoinCodeFromUrl(`?lan=${code}`), code);
  assert.equal(readJoinCodeFromUrl('?lan=short'), '');
  assert.equal(readJoinCodeFromUrl('?join=abc234&lan=nope'), 'ABC234');
});

// ---- LanLink ---------------------------------------------------------------------
test('LanLink configures host-only ICE and exchanges JSON messages', async () => {
  const rtc = makeRtc();
  const a = new LanLink({ RTCCtor: rtc.FakeRTC, gatherTimeoutMs: 50 });
  const b = new LanLink({ RTCCtor: rtc.FakeRTC, gatherTimeoutMs: 50 });
  const got = [];
  const opened = [];
  a.on('open', () => opened.push('a'));
  b.on('open', () => opened.push('b'));
  b.on('data', (m) => got.push(m));
  const offer = await a.createOffer();
  const answer = await b.acceptOffer(offer);
  assert.deepEqual(a.pc.config.iceServers, []);
  assert.throws(() => a.send({ x: 1 }), /not open/);
  await a.acceptAnswer(answer);
  await rtc.tick();
  assert.deepEqual(opened.sort(), ['a', 'b']);
  a.send({ t: 'ping', d: { n: 1 } });
  await rtc.tick();
  assert.deepEqual(got, [{ t: 'ping', d: { n: 1 } }]);
});

test('LanLink ignores malformed frames and emits close exactly once', async () => {
  const rtc = makeRtc();
  const a = new LanLink({ RTCCtor: rtc.FakeRTC, gatherTimeoutMs: 50 });
  const b = new LanLink({ RTCCtor: rtc.FakeRTC, gatherTimeoutMs: 50 });
  const data = [];
  let closes = 0;
  b.on('data', (m) => data.push(m));
  b.on('close', () => closes++);
  await a.acceptAnswer(await b.acceptOffer(await a.createOffer()));
  await rtc.tick();
  a.dc.partner.onmessage({ data: '{not json' });
  b.dc.onmessage({ data: '{not json' });
  b.dc.onmessage({ data: '{"ok":1}' });
  assert.deepEqual(data, [{ ok: 1 }]);
  b.close();
  b.close();
  await rtc.tick();
  assert.equal(closes, 1);
});

test('LanLink fails clearly without WebRTC support', async () => {
  const link = new LanLink({ RTCCtor: undefined });
  await assert.rejects(() => link.createOffer(), /does not support/i);
});

test('LanLink stops waiting for ICE candidates after the gather timeout', async () => {
  const rtc = makeRtc();
  class SlowRTC extends rtc.FakeRTC {
    async setLocalDescription(d) { this.localDescription = d; } // never completes gathering
  }
  const link = new LanLink({ RTCCtor: SlowRTC, gatherTimeoutMs: 20 });
  const started = Date.now();
  const sdp = await link.createOffer();
  assert.ok(sdp.startsWith('v=0'));
  assert.ok(Date.now() - started >= 15);
});

// ---- Session ---------------------------------------------------------------------
const sessions = [];
const track = (s) => { sessions.push(s); return s; };
afterEach(() => { while (sessions.length) sessions.pop().close(); });

function lanPair(opts = {}) {
  const rtc = makeRtc();
  const mk = (extra = {}) => track(new P2PSession({ gameId: 'chess3d', PeerCtor: class {}, RTCCtor: rtc.FakeRTC, heartbeatMs: 0, lanGatherMs: 50, connectTimeoutMs: 5000, ...opts, ...extra }));
  return { rtc, mk };
}

async function hostAndJoin(rtc, host, guest) {
  await host.hostLan();
  assert.equal(host.lanStep, 'offer');
  await guest.join(host.lanCode);
  assert.equal(guest.lanStep, 'answer');
  const res = await host.submitLanAnswer(guest.lanCode);
  await rtc.tick();
  return res;
}

test('LAN host and guest connect through the two-code exchange', async () => {
  const { rtc, mk } = lanPair();
  const host = mk();
  const guest = mk();
  const roles = [];
  host.on('connect', (e) => roles.push(['host', e.role]));
  guest.on('connect', (e) => roles.push(['guest', e.role]));
  const res = await hostAndJoin(rtc, host, guest);
  assert.deepEqual(res, { ok: true });
  assert.equal(host.state, 'connected');
  assert.equal(guest.state, 'connected');
  assert.equal(host.transport, 'lan');
  assert.equal(guest.transport, 'lan');
  assert.deepEqual(roles.sort(), [['guest', 'guest'], ['host', 'host']]);
  assert.equal(host.snapshot().transport, 'lan');
});

test('LAN sessions pass game messages both ways', async () => {
  const { rtc, mk } = lanPair();
  const host = mk();
  const guest = mk();
  const got = { host: [], guest: [] };
  host.on('message', (m) => got.host.push(m));
  guest.on('message', (m) => got.guest.push(m));
  await hostAndJoin(rtc, host, guest);
  assert.equal(host.send('move', { from: [6, 4], to: [4, 4] }), true);
  assert.equal(guest.send('move', { from: [1, 4], to: [3, 4] }), true);
  await rtc.tick();
  assert.deepEqual(got.guest, [{ t: 'move', d: { from: [6, 4], to: [4, 4] } }]);
  assert.deepEqual(got.host, [{ t: 'move', d: { from: [1, 4], to: [3, 4] } }]);
});

test('host code is shown only after local candidates are gathered; state walks creating -> offer', async () => {
  const { mk } = lanPair();
  const host = mk();
  const steps = [];
  host.on('state', (s) => steps.push(`${s.state}:${s.lanStep}`));
  const p = host.hostLan();
  assert.equal(host.lanStep, 'creating');
  assert.equal(host.lanCode, '');
  await p;
  assert.deepEqual(steps, ['hosting:creating', 'hosting:offer']);
  assert.equal(lanCodeKind(host.lanCode), 'offer');
  assert.equal(host.role, 'host');
});

test('a guest accepts a host link pasted as a full URL', async () => {
  const { rtc, mk } = lanPair();
  const host = mk();
  const guest = mk();
  await host.hostLan();
  await guest.join(`  ${buildLanInviteUrl({ origin: 'https://h.io', pathname: '/chess3d/' }, host.lanCode)}  `);
  assert.equal(guest.lanStep, 'answer');
  assert.equal(guest.state, 'joining');
  assert.deepEqual(await host.submitLanAnswer(`reply: ${guest.lanCode}`), { ok: true });
  await rtc.tick();
  assert.equal(guest.state, 'connected');
});

test('join() with a LAN code takes the LAN path, with a room code the internet path', async () => {
  const { mk } = lanPair();
  const host = mk();
  await host.hostLan();
  const g1 = mk();
  await g1.join(host.lanCode);
  assert.equal(g1.transport, 'lan');
  const net = { Peer: class { on() {} destroy() {} } };
  const g2 = mk({ PeerCtor: net.Peer });
  g2.join('ABC234');
  assert.equal(g2.transport, 'internet');
});

test('guest rejects reply codes, other games, and garbage — without losing the session', async () => {
  const { mk } = lanPair();
  const host = mk();
  await host.hostLan();

  const reply = mk();
  await reply.join(host.lanCode);
  const answerCode = reply.lanCode;

  const g = mk();
  await g.join(answerCode);
  assert.equal(g.state, 'error');
  assert.match(g.error, /reply code/i);

  const g2 = mk();
  await g2.join('hello');
  assert.equal(g2.state, 'error');
  assert.match(g2.error, /not valid/i);

  const other = mk({ gameId: 'go3d' });
  await other.join(host.lanCode);
  assert.equal(other.state, 'error');
  assert.match(other.error, /different game/i);
});

test('host rejects bad replies but keeps waiting and accepts a good one afterwards', async () => {
  const { rtc, mk } = lanPair();
  const host = mk();
  const guest = mk();
  await host.hostLan();
  await guest.join(host.lanCode);

  assert.match((await host.submitLanAnswer('nonsense')).error, /not a valid reply/i);
  assert.match((await host.submitLanAnswer(host.lanCode)).error, /host code/i);

  const foreign = mk({ gameId: 'go3d' });
  await foreign.hostLan();
  const foreignGuest = mk({ gameId: 'go3d' });
  await foreignGuest.join(foreign.lanCode);
  assert.match((await host.submitLanAnswer(foreignGuest.lanCode)).error, /different game/i);

  assert.equal(host.state, 'hosting');
  assert.equal(host.lanStep, 'offer');
  assert.deepEqual(await host.submitLanAnswer(guest.lanCode), { ok: true });
  await rtc.tick();
  assert.equal(host.state, 'connected');
});

test('submitLanAnswer needs an open host offer', async () => {
  const { mk } = lanPair();
  const s = mk();
  assert.equal((await s.submitLanAnswer('x')).ok, false);
  const guest = mk();
  const host = mk();
  await host.hostLan();
  await guest.join(host.lanCode);
  assert.equal((await guest.submitLanAnswer(host.lanCode)).ok, false);
});

test('a reply that does not match this offer reports a friendly error', async () => {
  const { mk } = lanPair();
  const host = mk();
  await host.hostLan();
  const mkReply = mk();
  const unrelated = mk();
  await unrelated.hostLan();
  await mkReply.join(unrelated.lanCode);
  // a stale/unrelated reply is still a well-formed code; the fake rtc accepts it, so force a failure instead
  host.conn.acceptAnswer = async () => { throw new Error('InvalidStateError'); };
  const res = await host.submitLanAnswer(mkReply.lanCode);
  assert.equal(res.ok, false);
  assert.match(res.error, /does not match/i);
  assert.equal(host.state, 'hosting');
});

test('cancelling during setup invalidates stale async work', async () => {
  const { mk } = lanPair();
  const host = mk();
  const p = host.hostLan();
  host.close();
  await p;
  assert.equal(host.state, 'idle');
  assert.equal(host.lanCode, '');
  assert.equal(host.lanStep, '');
});

test('hostLan and joinLan are ignored while a session is active', async () => {
  const { mk } = lanPair();
  const host = mk();
  await host.hostLan();
  const code = host.lanCode;
  await host.hostLan();
  assert.equal(host.lanCode, code);
  await host.joinLan(code);
  assert.equal(host.role, 'host');
});

test('closing a connected LAN session returns to idle and the peer sees a disconnect', async () => {
  const { rtc, mk } = lanPair();
  const host = mk();
  const guest = mk();
  const drops = [];
  guest.on('disconnect', (e) => drops.push(e.reason));
  await hostAndJoin(rtc, host, guest);
  host.close();
  await rtc.tick();
  assert.equal(host.state, 'idle');
  assert.equal(host.transport, 'internet');
  assert.equal(host.lanCode, '');
  assert.equal(drops.length, 1);
  assert.notEqual(guest.state, 'connected');
});

test('the guest gives up when the host never enters the reply code', async () => {
  const { mk } = lanPair({ lanWaitMs: 30 });
  const host = mk();
  const guest = mk();
  await host.hostLan();
  await guest.join(host.lanCode);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(guest.state, 'error');
  assert.match(guest.error, /did not enter/i);
});

test('the host reports a network problem when the connection never opens', async () => {
  const rtc = makeRtc();
  class NeverOpens extends rtc.FakeRTC {
    async setRemoteDescription(d) {
      if (d.type === 'answer') return; // answer accepted, but ICE never connects
      return super.setRemoteDescription(d);
    }
  }
  const mk = () => track(new P2PSession({ gameId: 'chess3d', PeerCtor: class {}, RTCCtor: NeverOpens, heartbeatMs: 0, lanGatherMs: 50, connectTimeoutMs: 30 }));
  const host = mk();
  const guest = mk();
  await host.hostLan();
  await guest.join(host.lanCode);
  assert.deepEqual(await host.submitLanAnswer(guest.lanCode), { ok: true });
  assert.equal(host.lanStep, 'connecting');
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(host.state, 'error');
  assert.match(host.error, /same network/i);
});

test('a WebRTC failure while setting up surfaces as an error', async () => {
  const rtc = makeRtc();
  class Broken extends rtc.FakeRTC {
    async createOffer() { throw new Error('no network interfaces'); }
  }
  const host = new P2PSession({ gameId: 'chess3d', PeerCtor: class {}, RTCCtor: Broken, heartbeatMs: 0 });
  await host.hostLan();
  assert.equal(host.state, 'error');
  assert.match(host.error, /no network interfaces/);
  const none = new P2PSession({ gameId: 'chess3d', PeerCtor: class {}, heartbeatMs: 0, RTCCtor: null });
  await none.hostLan();
  assert.equal(none.state, 'error');
  assert.match(none.error, /does not support/i);
});
