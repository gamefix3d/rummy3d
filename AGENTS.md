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

## Documentation Maintenance
- See [FEATURES.md](./FEATURES.md) for all currently implemented features.
- See [BACKLOG.md](./BACKLOG.md) for prioritized unimplemented features and improvements.
- **Always update `FEATURES.md` and `BACKLOG.md` whenever a backlog item is implemented or a new feature is added**, and ensure `npm test` passes with full coverage of the new behavior.
