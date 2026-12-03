// Shared GameFix3D peer-to-peer session core (WebRTC data channel through a PeerJS broker).
// Identical in every game. The broker is only used for the initial handshake; game traffic is direct.

import { LanLink, decodeLanCode, encodeLanCode, extractLanCode } from './p2p-lan.js';

export const PROTOCOL_VERSION = 1;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;

export function generateRoomCode(rng = Math.random, length = ROOM_CODE_LENGTH) {
  let code = '';
  for (let i = 0; i < length; i++) code += ROOM_ALPHABET[Math.floor(rng() * ROOM_ALPHABET.length) % ROOM_ALPHABET.length];
  return code;
}

export function isValidRoomCode(code) {
  return typeof code === 'string' && code.length === ROOM_CODE_LENGTH && [...code].every((ch) => ROOM_ALPHABET.includes(ch));
}

// Accepts a bare code ("abc-234"), or a full invite link containing ?join=CODE.
export function normalizeRoomCode(input) {
  if (typeof input !== 'string') return '';
  let raw = input.trim();
  const fromLink = raw.match(/[?&]join=([^&#\s]+)/i);
  if (fromLink) raw = fromLink[1];
  const code = raw.replace(/[\s-]/g, '').toUpperCase();
  return isValidRoomCode(code) ? code : '';
}

export function peerIdFor(gameId, code) {
  return `gf3d-${gameId}-${code}`;
}

export function buildInviteUrl(loc, code) {
  return `${loc.origin}${loc.pathname}?join=${code}`;
}

// Returns an internet room code (?join=) or a same-network offer code (?lan=); session.join() accepts both.
export function readJoinCodeFromUrl(search) {
  const text = String(search || '');
  const m = text.match(/[?&]join=([^&#]+)/i);
  if (m) {
    const code = normalizeRoomCode(m[1]);
    if (code) return code;
  }
  const lan = text.match(/[?&]lan=([^&#]+)/i);
  if (lan) {
    let raw = lan[1];
    try { raw = decodeURIComponent(raw); } catch { /* keep raw */ }
    return extractLanCode(raw);
  }
  return '';
}

export function buildLanInviteUrl(loc, code) {
  return `${loc.origin}${loc.pathname}?lan=${code}`;
}

export class P2PSession {
  /**
   * @param {object} opts
   * @param {string} opts.gameId        unique game id; both sides must match
   * @param {Function} opts.PeerCtor    PeerJS `Peer` constructor (injected for tests)
   * @param {object}  [opts.peerOptions] extra options forwarded to the Peer constructor
   * @param {Function} [opts.rng]
   * @param {Function} [opts.now]
   * @param {number}  [opts.heartbeatMs] 0 disables the heartbeat timer
   * @param {number}  [opts.timeoutMs]   silence tolerated before the peer is dropped
   * @param {number}  [opts.connectTimeoutMs]
   * @param {Function} [opts.RTCCtor]    RTCPeerConnection constructor for same-network mode (injected for tests)
   * @param {number}  [opts.lanGatherMs]   max time to wait for local ICE candidates
   * @param {number}  [opts.lanWaitMs]     how long a guest waits for the host to enter its reply code
   */
  constructor({ gameId, PeerCtor, peerOptions = {}, rng = Math.random, now = Date.now, heartbeatMs = 3000, timeoutMs = 12000, connectTimeoutMs = 15000, RTCCtor, lanGatherMs = 4000, lanWaitMs = 180000 } = {}) {
    if (!gameId) throw new Error('P2PSession requires a gameId');
    this.gameId = gameId;
    this.PeerCtor = PeerCtor;
    this.peerOptions = peerOptions;
    this.rng = rng;
    this.now = now;
    this.heartbeatMs = heartbeatMs;
    this.timeoutMs = timeoutMs;
    this.connectTimeoutMs = connectTimeoutMs;
    this.RTCCtor = RTCCtor;
    this.lanGatherMs = lanGatherMs;
    this.lanWaitMs = lanWaitMs;
    this._op = 0;
    this.listeners = new Map();
    this._resetFields();
    this.state = 'idle'; // idle | hosting | joining | connected | closed | error
  }

  _resetFields() {
    this.role = null; // 'host' | 'guest'
    this.code = '';
    this.error = '';
    this.peer = null;
    this.conn = null;
    this.lastSeen = 0;
    this._heartbeat = null;
    this._connectTimer = null;
    this._hostAttempts = 0;
    this.transport = 'internet'; // 'internet' (PeerJS broker) | 'lan' (manual code exchange)
    this.lanStep = ''; // '' | 'creating' | 'offer' | 'answer' | 'connecting'
    this.lanCode = '';
  }

  get isHost() { return this.role === 'host'; }
  get isGuest() { return this.role === 'guest'; }
  get connected() { return this.state === 'connected'; }
  get active() { return this.state === 'hosting' || this.state === 'joining' || this.state === 'connected'; }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }

  _emit(event, payload) {
    for (const fn of [...(this.listeners.get(event) || [])]) {
      try { fn(payload); } catch (err) { console.error('[p2p] listener error', err); }
    }
  }

  snapshot() {
    return { state: this.state, role: this.role, code: this.code, error: this.error, transport: this.transport, lanStep: this.lanStep, lanCode: this.lanCode };
  }

  _setState(state, error = '') {
    this.state = state;
    this.error = error;
    this._emit('state', this.snapshot());
  }

  host() {
    if (this.active) return;
    this._teardown();
    this._resetFields();
    this.role = 'host';
    this._setState('hosting');
    this._openHostPeer();
  }

  _openHostPeer() {
    const code = generateRoomCode(this.rng);
    let peer;
    try {
      peer = new this.PeerCtor(peerIdFor(this.gameId, code), this.peerOptions);
    } catch (err) {
      this._fail(`Could not start networking (${err?.message || err})`);
      return;
    }
    this.peer = peer;
    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.code = code;
      this._setState('hosting');
    });
    peer.on('connection', (conn) => {
      if (this.peer !== peer) return;
      if (this.conn) { // one opponent only
        try { conn.close(); } catch { /* ignore */ }
        return;
      }
      this._bind(conn);
    });
    peer.on('disconnected', () => {
      if (this.peer !== peer || this.state === 'closed' || this.state === 'idle') return;
      try { peer.reconnect(); } catch { /* ignore */ }
    });
    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (err?.type === 'unavailable-id' && this._hostAttempts < 5 && !this.conn) {
        this._hostAttempts += 1;
        try { peer.destroy(); } catch { /* ignore */ }
        this.peer = null;
        this._openHostPeer();
        return;
      }
      this._fail(this._describeError(err));
    });
  }

  join(rawCode) {
    if (this.active) return;
    if (extractLanCode(rawCode)) {
      return this.joinLan(rawCode);
    }
    const code = normalizeRoomCode(rawCode);
    this._teardown();
    this._resetFields();
    this.role = 'guest';
    if (!code) {
      this._fail('That room code is not valid. Codes have 6 letters/digits.');
      return;
    }
    this.code = code;
    this._setState('joining');
    let peer;
    try {
      peer = new this.PeerCtor(undefined, this.peerOptions);
    } catch (err) {
      this._fail(`Could not start networking (${err?.message || err})`);
      return;
    }
    this.peer = peer;
    this._connectTimer = setTimeout(() => {
      if (this.state === 'joining') this._fail('Could not reach the host. Check the code and try again.');
    }, this.connectTimeoutMs);
    peer.on('open', () => {
      if (this.peer !== peer) return;
      let conn;
      try {
        conn = peer.connect(peerIdFor(this.gameId, code), { reliable: true });
      } catch (err) {
        this._fail(this._describeError(err));
        return;
      }
      this._bind(conn);
    });
    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      this._fail(this._describeError(err));
    });
  }

  _describeError(err) {
    const type = err?.type;
    if (type === 'peer-unavailable') return 'Room not found. Check the code, or ask the host to start a game first.';
    if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') return 'Could not reach the matchmaking server. Check your connection.';
    if (type === 'browser-incompatible') return 'This browser does not support peer-to-peer connections.';
    return `Connection error${err?.message ? `: ${err.message}` : ''}`;
  }

  _bind(conn) {
    this.conn = conn;
    conn.on('open', () => {
      if (this.conn !== conn) return;
      this.lastSeen = this.now();
      this._rawSend({ t: 'hello', d: { v: PROTOCOL_VERSION } });
    });
    conn.on('data', (msg) => {
      if (this.conn !== conn) return;
      this._onData(msg);
    });
    conn.on('close', () => {
      if (this.conn !== conn) return;
      this._drop('remote');
    });
    conn.on('error', () => {
      if (this.conn !== conn) return;
      this._drop('error');
    });
  }

  _rawSend(obj) {
    if (!this.conn) return false;
    try {
      this.conn.send({ g: this.gameId, ...obj });
      return true;
    } catch {
      return false;
    }
  }

  _onData(msg) {
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
    if (msg.g !== this.gameId) {
      this._fail('The other player is running a different game.');
      return;
    }
    this.lastSeen = this.now();
    if (msg.t === 'hello') {
      if (msg.d?.v !== PROTOCOL_VERSION) {
        this._fail('The other player is running an incompatible version. Both players should reload.');
        return;
      }
      if (this.state !== 'connected') {
        clearTimeout(this._connectTimer);
        this._connectTimer = null;
        this._setState('connected');
        this._startHeartbeat();
        this._emit('connect', { role: this.role });
      }
      return;
    }
    if (msg.t === 'ping') return;
    if (this.state !== 'connected') return;
    this._emit('message', { t: msg.t, d: msg.d });
  }

  _startHeartbeat() {
    this._stopHeartbeat();
    if (!this.heartbeatMs) return;
    this._heartbeat = setInterval(() => this.checkHeartbeat(), this.heartbeatMs);
  }

  _stopHeartbeat() {
    if (this._heartbeat) clearInterval(this._heartbeat);
    this._heartbeat = null;
  }

  // Exposed so tests (and the interval) share one code path.
  checkHeartbeat() {
    if (this.state !== 'connected') return;
    if (this.now() - this.lastSeen > this.timeoutMs) {
      this._drop('timeout');
      return;
    }
    this._rawSend({ t: 'ping' });
  }

  send(type, data) {
    if (this.state !== 'connected') return false;
    return this._rawSend({ t: type, d: data });
  }

  _drop(reason) {
    const wasConnected = this.state === 'connected';
    if (!wasConnected && this.transport === 'lan') {
      this._fail('The connection could not be established. Both devices must be on the same network.');
      return;
    }
    if (!wasConnected && this.state === 'hosting') {
      // A guest dropped before the handshake finished: keep the room open for the next one.
      try { this.conn?.close(); } catch { /* ignore */ }
      this.conn = null;
      return;
    }
    this._teardown();
    if (wasConnected) {
      this._setState('closed', reason === 'timeout' ? 'The opponent stopped responding.' : 'The opponent disconnected.');
      this._emit('disconnect', { reason });
    } else if (this.state === 'hosting' || this.state === 'joining') {
      this._setState('error', 'The connection could not be established.');
    }
  }

  _fail(message) {
    this._teardown();
    this._setState('error', message);
  }

  _teardown() {
    this._op += 1;
    clearTimeout(this._connectTimer);
    this._connectTimer = null;
    this._stopHeartbeat();
    const { conn, peer } = this;
    this.conn = null;
    this.peer = null;
    try { conn?.close(); } catch { /* ignore */ }
    try { peer?.destroy(); } catch { /* ignore */ }
  }

  // ---- Same-network (LAN) mode: no server, two codes are exchanged out of band (QR / copy-paste) ----
  _newLink() {
    return new LanLink({ RTCCtor: this.RTCCtor, gatherTimeoutMs: this.lanGatherMs });
  }

  async hostLan() {
    if (this.active) return;
    this._teardown();
    this._resetFields();
    this.role = 'host';
    this.transport = 'lan';
    this.lanStep = 'creating';
    this._setState('hosting');
    const op = this._op;
    try {
      const link = this._newLink();
      this._bind(link);
      const sdp = await link.createOffer();
      if (op !== this._op) return;
      const code = await encodeLanCode('offer', this.gameId, sdp);
      if (op !== this._op) return;
      this.lanCode = code;
      this.lanStep = 'offer';
      this._setState('hosting');
    } catch (err) {
      if (op === this._op) this._fail(err?.message || 'Could not start a same-network game.');
    }
  }

  // The host feeds in the guest's reply code. Returns {ok, error?}; a wrong code does not end the session.
  async submitLanAnswer(input) {
    if (!(this.transport === 'lan' && this.role === 'host' && this.state === 'hosting' && this.lanStep === 'offer' && this.conn)) {
      return { ok: false, error: 'Create a host code first.' };
    }
    const op = this._op;
    let decoded;
    try {
      decoded = await decodeLanCode(input);
    } catch {
      return { ok: false, error: 'That is not a valid reply code. Ask your friend to show it again.' };
    }
    if (decoded.kind !== 'answer') return { ok: false, error: 'That is the host code. Enter the reply code your friend generated.' };
    if (decoded.gameId !== this.gameId) return { ok: false, error: 'That code belongs to a different game.' };
    try {
      await this.conn.acceptAnswer(decoded.sdp);
    } catch {
      return { ok: false, error: 'That reply code does not match this host code. Start again.' };
    }
    if (op !== this._op) return { ok: false, error: 'Cancelled.' };
    if (this.state !== 'hosting') return { ok: true }; // the channel can open before this continuation runs
    this.lanStep = 'connecting';
    this._setState('hosting');
    this._connectTimer = setTimeout(() => {
      if (this.state === 'hosting') this._fail('Could not connect. Both devices must be on the same network (and not on a guest/isolated Wi-Fi).');
    }, this.connectTimeoutMs);
    return { ok: true };
  }

  async joinLan(input) {
    if (this.active) return;
    this._teardown();
    this._resetFields();
    this.role = 'guest';
    this.transport = 'lan';
    let decoded;
    try {
      decoded = await decodeLanCode(input);
    } catch {
      this._fail('That connection code is not valid. Scan or paste the whole code from the host.');
      return;
    }
    if (decoded.kind !== 'offer') {
      this._fail('That is a reply code. Join with the code your friend (the host) shows.');
      return;
    }
    if (decoded.gameId !== this.gameId) {
      this._fail('That code is for a different game.');
      return;
    }
    this.lanStep = 'creating';
    this._setState('joining');
    const op = this._op;
    try {
      const link = this._newLink();
      this._bind(link);
      const answerSdp = await link.acceptOffer(decoded.sdp);
      if (op !== this._op) return;
      const code = await encodeLanCode('answer', this.gameId, answerSdp);
      if (op !== this._op) return;
      this.lanCode = code;
      this.lanStep = 'answer';
      this._setState('joining');
      this._connectTimer = setTimeout(() => {
        if (this.state === 'joining') this._fail('The host did not enter your reply code in time. Try again.');
      }, this.lanWaitMs);
    } catch (err) {
      if (op === this._op) this._fail(err?.message || 'Could not join the same-network game.');
    }
  }

  // User-initiated disconnect; returns to idle so the panel offers Host/Join again.
  close() {
    const wasConnected = this.state === 'connected';
    this._teardown();
    this._resetFields();
    this._setState('idle');
    if (wasConnected) this._emit('disconnect', { reason: 'local' });
  }
}
