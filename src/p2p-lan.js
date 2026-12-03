// Same-network ("LAN") transport for GameFix3D P2P: a bare WebRTC data channel with NO signalling server.
// Both players swap one short code each (by QR or copy/paste); with no ICE servers configured the browsers
// only use local-network (host) candidates, so the connection stays on the LAN.

export const LAN_OFFER = 'GFO';
export const LAN_ANSWER = 'GFA';
// Real codes are hundreds of characters; the minimum keeps short room codes from ever matching.
const CODE_RE = /GF([OA])([zr])([A-Za-z0-9_-]{40,})/;

export function lanCodeKind(code) {
  const m = typeof code === 'string' ? code.match(new RegExp(`^${CODE_RE.source}$`)) : null;
  if (!m) return null;
  return m[1] === 'O' ? 'offer' : 'answer';
}

export function isLanCode(code) {
  return lanCodeKind(code) !== null;
}

// Finds a LAN code inside whatever the user pasted (bare code, full invite link, wrapped lines, quotes...).
export function extractLanCode(input) {
  if (typeof input !== 'string') return '';
  const compact = input.replace(/\s+/g, '');
  const m = compact.match(CODE_RE);
  return m ? m[0] : '';
}

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const pad = text.length % 4 === 0 ? '' : '='.repeat(4 - (text.length % 4));
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes, stream) {
  const writer = stream.writable.getWriter();
  // A corrupt stream also rejects the writer side; the reader below reports the real error.
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

const hasCompression = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

// Drops everything a data-channel-only handshake does not need so the QR code stays small.
export function slimSdp(sdp) {
  const lines = String(sdp).split(/\r?\n/).filter((l) => l.trim() !== '');
  const kept = lines.filter((l) => {
    if (!l.startsWith('a=candidate:')) return true;
    const parts = l.split(' ');
    if ((parts[2] || '').toLowerCase() !== 'udp') return false; // TCP candidates are never used for data channels here
    if ((parts[4] || '').toLowerCase().startsWith('fe80')) return false; // link-local IPv6 is unusable without a zone id
    return true;
  });
  return `${kept.join('\r\n')}\r\n`;
}

// kind: 'offer' | 'answer'. The payload also carries the game id so a wrong-game link fails with a clear message.
export async function encodeLanCode(kind, gameId, sdp, { compress = true } = {}) {
  if (kind !== 'offer' && kind !== 'answer') throw new Error('Bad LAN code kind');
  const raw = new TextEncoder().encode(`${gameId}\n${slimSdp(sdp)}`);
  const useZ = compress && hasCompression();
  const body = useZ ? await pipe(raw, new CompressionStream('deflate-raw')) : raw;
  return `${kind === 'offer' ? LAN_OFFER : LAN_ANSWER}${useZ ? 'z' : 'r'}${toBase64Url(body)}`;
}

export async function decodeLanCode(input) {
  const code = extractLanCode(input);
  const m = code.match(new RegExp(`^${CODE_RE.source}$`));
  if (!m) throw new Error('Not a connection code');
  const kind = m[1] === 'O' ? 'offer' : 'answer';
  let bytes = fromBase64Url(m[3]);
  if (m[2] === 'z') {
    if (!hasCompression()) throw new Error('This browser cannot read compressed codes');
    bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
  }
  const text = new TextDecoder().decode(bytes);
  const nl = text.indexOf('\n');
  if (nl <= 0) throw new Error('Corrupt connection code');
  const sdp = text.slice(nl + 1);
  if (!sdp.startsWith('v=0')) throw new Error('Corrupt connection code');
  return { kind, gameId: text.slice(0, nl), sdp };
}

// conn-shaped wrapper (on/send/close) around RTCPeerConnection + one RTCDataChannel, JSON on the wire.
export class LanLink {
  constructor({ RTCCtor = globalThis.RTCPeerConnection, gatherTimeoutMs = 4000, configuration = {} } = {}) {
    this.RTCCtor = RTCCtor;
    this.gatherTimeoutMs = gatherTimeoutMs;
    this.configuration = { iceServers: [], ...configuration };
    this.handlers = {};
    this.pc = null;
    this.dc = null;
    this._closed = false;
    this._closeEmitted = false;
  }

  on(event, fn) {
    (this.handlers[event] ||= []).push(fn);
  }

  _emit(event, arg) {
    for (const fn of this.handlers[event] || []) {
      try { fn(arg); } catch (err) { console.error('[p2p-lan] handler error', err); }
    }
  }

  _newPc() {
    if (typeof this.RTCCtor !== 'function') throw new Error('This browser does not support peer-to-peer connections.');
    const pc = new this.RTCCtor(this.configuration);
    this.pc = pc;
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this._emitClose();
    });
    return pc;
  }

  _emitClose() {
    if (this._closeEmitted) return;
    this._closeEmitted = true;
    this._emit('close');
  }

  _wire(dc) {
    this.dc = dc;
    dc.onopen = () => this._emit('open');
    dc.onclose = () => this._emitClose();
    dc.onerror = () => this._emit('error');
    dc.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      this._emit('data', msg);
    };
    if (dc.readyState === 'open') queueMicrotask(() => this._emit('open'));
  }

  _gathered(pc) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => { clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', onState); pc.removeEventListener('icecandidate', onCand); resolve(); };
      const onState = () => { if (pc.iceGatheringState === 'complete') done(); };
      const onCand = (e) => { if (!e.candidate) done(); };
      const timer = setTimeout(done, this.gatherTimeoutMs);
      pc.addEventListener('icegatheringstatechange', onState);
      pc.addEventListener('icecandidate', onCand);
    });
  }

  async createOffer() {
    const pc = this._newPc();
    this._wire(pc.createDataChannel('gf3d', { ordered: true }));
    await pc.setLocalDescription(await pc.createOffer());
    await this._gathered(pc);
    return pc.localDescription.sdp;
  }

  async acceptOffer(sdp) {
    const pc = this._newPc();
    pc.ondatachannel = (e) => this._wire(e.channel);
    await pc.setRemoteDescription({ type: 'offer', sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await this._gathered(pc);
    return pc.localDescription.sdp;
  }

  async acceptAnswer(sdp) {
    await this.pc.setRemoteDescription({ type: 'answer', sdp });
  }

  send(obj) {
    if (!this.dc || this.dc.readyState !== 'open') throw new Error('channel not open');
    this.dc.send(JSON.stringify(obj));
  }

  close() {
    if (this._closed) return;
    this._closed = true;
    try { this.dc?.close(); } catch { /* ignore */ }
    try { this.pc?.close(); } catch { /* ignore */ }
    this._emitClose();
  }
}
