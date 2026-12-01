import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RANK_LABEL, SUIT_SYMBOL } from './rummy-engine.js';

function drawCardFace(card) {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 268;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fafaf9';
  ctx.fillRect(0, 0, 192, 268);
  ctx.strokeStyle = '#d4d4d8';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 188, 264);

  const isRed = card.suit === 'hearts' || card.suit === 'diamonds';
  ctx.fillStyle = isRed ? '#dc2626' : '#18181b';
  const r = RANK_LABEL[card.rank];
  const s = SUIT_SYMBOL[card.suit];

  ctx.font = '800 32px Inter, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(r, 14, 38);
  ctx.font = '700 28px Inter, sans-serif';
  ctx.fillText(s, 14, 68);

  ctx.font = '700 68px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(s, 96, 138);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawCardBack(canvas, style = { primary: '#4c1d95', accent: '#c4b5fd' }) {
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 192, 268);
  ctx.fillStyle = style.primary;
  ctx.fillRect(10, 10, 172, 248);
  ctx.strokeStyle = style.accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, 156, 232);
  ctx.fillStyle = style.accent;
  ctx.font = '800 44px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('♦', 96, 134);
}

export class RummyRenderer {
  constructor(canvas, { onCardClick, onStockClick, onDiscardClick } = {}) {
    this.canvas = canvas;
    this.onCardClick = onCardClick;
    this.onStockClick = onStockClick;
    this.onDiscardClick = onDiscardClick;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    this.camera.position.set(0, 7.4, 6.2);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.minDistance = 4.5;
    this.controls.maxDistance = 14;
    this.controls.maxPolarAngle = Math.PI / 2.25;

    this.scene.add(new THREE.HemisphereLight(0xfef3c7, 0x0f172a, 0.85));
    const key = new THREE.DirectionalLight(0xfffbeb, 1.7);
    key.position.set(4, 10, 6);
    key.castShadow = true;
    this.scene.add(key);

    this.backCanvas = document.createElement('canvas');
    this.backCanvas.width = 192;
    this.backCanvas.height = 268;
    drawCardBack(this.backCanvas);
    this.backTex = new THREE.CanvasTexture(this.backCanvas);
    this.backTex.colorSpace = THREE.SRGBColorSpace;
    this.faceCache = new Map();

    this.cardsGroup = new THREE.Group();
    this.scene.add(this.cardsGroup);
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = null;

    this._buildTable();
    this._bindEvents();
    this.resize();
  }

  _buildTable() {
    this.feltMat = new THREE.MeshStandardMaterial({ color: 0x2e1065, roughness: 0.85 });
    this.railMat = new THREE.MeshStandardMaterial({ color: 0x18102b, roughness: 0.45 });
    this.trimMat = new THREE.MeshStandardMaterial({ color: 0xa78bfa, roughness: 0.3, metalness: 0.65 });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(4.8, 4.9, 0.3, 48), this.railMat);
    base.position.y = -0.18;
    base.receiveShadow = true;
    this.scene.add(base);

    const trim = new THREE.Mesh(new THREE.TorusGeometry(4.55, 0.06, 12, 48), this.trimMat);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = -0.02;
    this.scene.add(trim);

    const felt = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, 0.06, 48), this.feltMat);
    felt.position.y = -0.03;
    felt.receiveShadow = true;
    this.scene.add(felt);
  }

  setTableTheme(theme) {
    if (!theme) return;
    this.feltMat.color.setHex(theme.felt);
    this.railMat.color.setHex(theme.rail);
    this.trimMat.color.setHex(theme.trim);
  }

  setCardBack(style) {
    if (!style) return;
    drawCardBack(this.backCanvas, style);
    this.backTex.needsUpdate = true;
  }

  _getFace(card) {
    if (!this.faceCache.has(card.id)) this.faceCache.set(card.id, drawCardFace(card));
    return this.faceCache.get(card.id);
  }

  _makeCardMesh(card, faceUp, userData = {}) {
    const geo = new THREE.BoxGeometry(0.68, 0.015, 0.96);
    const sideMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0 });
    const topMat = new THREE.MeshStandardMaterial({ map: faceUp && card ? this._getFace(card) : this.backTex, roughness: 0.35 });
    const botMat = new THREE.MeshStandardMaterial({ map: this.backTex, roughness: 0.35 });
    const mesh = new THREE.Mesh(geo, [sideMat, sideMat, topMat, botMat, sideMat, sideMat]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = userData;
    return mesh;
  }

  sync(game, selectedIds = new Set()) {
    this.cardsGroup.clear();

    // AI hand (top, face down)
    const aiN = game.hands[1].length;
    game.hands[1].forEach((c, i) => {
      const m = this._makeCardMesh(c, false);
      m.position.set((i - (aiN - 1) / 2) * 0.45, 0.02 + i * 0.002, -2.5);
      this.cardsGroup.add(m);
    });

    // Stock pile (center left)
    if (game.stock.length > 0) {
      const m = this._makeCardMesh(null, false, { kind: 'stock' });
      m.position.set(-0.65, 0.04, -0.35);
      this.cardsGroup.add(m);
    }

    // Discard pile (center right)
    const topDiscard = game.discard[game.discard.length - 1];
    if (topDiscard) {
      const m = this._makeCardMesh(topDiscard, true, { kind: 'discard' });
      m.position.set(0.65, 0.04, -0.35);
      this.cardsGroup.add(m);
    }

    // Table melds (left/right mid)
    game.tableMelds.forEach((meld, mIdx) => {
      const row = Math.floor(mIdx / 2);
      const colSide = mIdx % 2 === 0 ? -2.4 : 2.4;
      meld.cards.forEach((c, ci) => {
        const m = this._makeCardMesh(c, true);
        m.scale.setScalar(0.75);
        m.position.set(colSide + (ci - (meld.cards.length - 1) / 2) * 0.36, 0.02 + ci * 0.002, -1.1 + row * 0.9);
        this.cardsGroup.add(m);
      });
    });

    // Player hand (bottom, face up, clickable)
    const pN = game.hands[0].length;
    game.hands[0].forEach((c, i) => {
      const isSel = selectedIds.has(c.id);
      const m = this._makeCardMesh(c, true, { kind: 'hand', cardId: c.id });
      m.position.set((i - (pN - 1) / 2) * 0.56, (isSel ? 0.24 : 0.03) + i * 0.002, 2.25 - (isSel ? 0.18 : 0));
      this.cardsGroup.add(m);
    });
  }

  _bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => { this.pointerDownPos = { x: e.clientX, y: e.clientY }; });
    this.canvas.addEventListener('pointerup', (e) => {
      if (!this.pointerDownPos) return;
      const d = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      this.pointerDownPos = null;
      if (d > 6) return;
      const rect = this.canvas.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.cardsGroup.children, false);
      if (!hits.length) return;
      const ud = hits[0].object.userData;
      if (ud.kind === 'stock') this.onStockClick?.();
      else if (ud.kind === 'discard') this.onDiscardClick?.();
      else if (ud.kind === 'hand') this.onCardClick?.(ud.cardId);
    });
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent || !parent.clientWidth || !parent.clientHeight) return;
    this.camera.aspect = parent.clientWidth / parent.clientHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(parent.clientWidth, parent.clientHeight, false);
  }

  renderLoop() {
    const tick = () => {
      requestAnimationFrame(tick);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(tick);
  }
}
