# AGENTS.md — Rummy 3D

## Project Overview
- **Game ID**: `rummy3d`
- **Tech Stack**: Three.js (`three`), Tailwind CSS v4 (`@tailwindcss/vite`), Vite, ES Modules, Node built-in test runner (`node --test`)
- **Core Engine**: `src/rummy-engine.js`
- **3D Renderer**: `src/renderer.js`
- **UI & Entry**: `index.html`, `src/style.css`, `src/main.js`
- **Tests**: `tests/*.test.js`

## Common Commands
```bash
npm install
npm test
npm run dev
VITE_BASE=/rummy3d/ npm run build
```

## Architecture & UX Conventions
- Pure game logic lives in `src/*-engine.js` (no DOM or Three.js dependencies) so it can be thoroughly unit-tested with `node --test`.
- Top-left header logo links back to the GameFix3D app shell (`<a href="/">`) with a 44×44px `.logo-mark`.
- Board/table/figure color customization lives in `src/themes.js` and is exposed in the right-hand control panel, persisted in `localStorage`.
- `vite.config.js` reads `process.env.VITE_BASE ?? "/"` so the app shell can embed the game at `/rummy3d/`.

## Online (P2P) mode
- Mode selector: `vs AI` / `Online` (`#mode-ai`, `#mode-p2p`) in the Controls card; `#p2p-panel` holds the shared panel. `p2p-core.js`/`p2p-ui.js` are identical across GameFix3D games; keep them game-agnostic.
- Files: `src/online.js` (`RummyOnline` protocol controller + payload parsers, pure/unit-testable), engine support in `src/rummy-engine.js` (guest "hidden view": `resetHiddenView`, `layOpponentMeld`, `discardOpponentCard`, `settleHidden`, `hiddenOpponent`, `pendingSettlement`, `tieWinner`, placeholder cards via `makeStubs`), wiring in `src/main.js`.
- Views: both clients use seat 0 = me, seat 1 = opponent. The **host's** local game is the full authoritative game (real stock, both hands). The **guest's** local game holds only its own hand and the open discard/table; the opponent's hand and the stock are `{hidden:true}` placeholders. Host plays first; the host seat wins deck-exhaustion ties in both views.
- Protocol (`P2PSession.send(type, data)`):

| type | payload | direction / meaning |
| --- | --- | --- |
| `newgame` | `{hand, discard, stockCount, handCount, scores:[host,guest]}` | host → guest: a fresh deal containing only the guest's own hand |
| `newgame` | `null` | guest → host: request a new hand (host deals and replies with the deal above) |
| `draw` | `{source:'stock'}` | guest → host: request (host replies `drawn`); host → guest: notice (count only) |
| `draw` | `{source:'discard'}` | either way: public draw of the top discard |
| `drawn` | `{card}` | host → guest: the card for the guest's stock request |
| `meld` | `{cards:[card…]}` | either way: public meld, validated with `isValidMeld` and ownership/visibility checks |
| `discard` | `{card}` | either way: public discard |
| `over` | `{hand:[card…]}` | host → guest: the hand ended (went out or stock exhausted), host reveals its remaining cards so both sides score identically |

- Authority: only the host shuffles (including reshuffling the discard pile into the stock; the guest mirrors it with placeholders). Everything is validated on receipt (turn, phase, card shape, no duplicates of visible cards, hand counts); invalid payloads are ignored and never throw.
- Test hook: `?e2e` exposes `window.__gf3d = { p2p, game (getter), online (getter), getMode, getRole, drawStock, drawDiscard, meld(ids), discard(id), newHand }`.
- Unit tests: `tests/p2p-core.test.js` (fake network) and `tests/online.test.js`. Two-browser check: from the shell repo run `node e2e/p2p/rummy3d.mjs http://localhost:5662/rummy3d/` against `VITE_BASE=/rummy3d/ npx vite preview --port 5662 --strictPort`.
- **Same-network (LAN) mode + QR**: serverless WebRTC with `iceServers: []` (host candidates only) and a manual two-code exchange. `src/p2p-lan.js` (code format `GFO|GFA` + `z|r` + base64url of `gameId\n` + slimmed SDP, `LanLink`), `src/qr.js` (QR matrix/SVG/RGBA via `qrcode-generator`), `src/p2p-scan.js` (camera scanner; `jsqr` loaded lazily). `P2PSession` gained `hostLan()`, `joinLan(code)`, `submitLanAnswer(code)` → `{ok, error?}`, and snapshot fields `transport` (`internet|lan`), `lanStep`, `lanCode`; `join()` auto-routes LAN codes, and `readJoinCodeFromUrl` also reads `?lan=` so each game's existing `?join=` handler works unchanged. These files are identical across games; keep them game-agnostic.
- UI hooks (`data-p2p`): `tab-net`, `tab-lan`, `host-lan`, `lan-qr`, `lan-copy-link`, `lan-copy-code`, `lan-answer-input`, `lan-scan-answer`, `lan-connect`, `lan-error`, `lan-join-input`, `lan-scan-join`, `lan-join`, `qr-net`, plus `qr-modal` (with `data-qr-payload`) / `qr-svg`. The QR modal closes on connect/leave/ESC and never blocks the board.
- Tests: `tests/qr.test.js`, `tests/p2p-lan.test.js` (fake RTCPeerConnection pair). Browser check: `node e2e/p2p/lan.mjs <id> http://localhost:<port>/<id>/` from the shell repo (real Chrome pair, faked camera).

## Documentation Maintenance
- See [FEATURES.md](./FEATURES.md) for all currently implemented features.
- See [BACKLOG.md](./BACKLOG.md) for prioritized unimplemented features and improvements.
- **Always update `FEATURES.md` and `BACKLOG.md` whenever a backlog item is implemented or a new feature is added**, and ensure `npm test` passes with full coverage of the new behavior.
