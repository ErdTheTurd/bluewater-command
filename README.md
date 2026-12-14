# Bluewater Command

Solo fight for 22 islands with ships, jets, and tanks. Take ports for cash. Hold 14 to win.

Online multiplayer (WebRTC + Supabase Realtime) is sketched under `src/net/` but not wired yet.

## Play

```bash
npm install
npm run dev
```

- **WASD** move · **Mouse** aim · **Click / Space** fire
- **Tab** / **Shift+Tab** next friendly unit
- **Shift** afterburner (jets) · **M** map · **Esc** pause

## Scripts

| Command | Purpose |
|---|---|
| `npm test` | Headless sim tests |
| `npm run build` | Production build (`base: /bluewater-command/`) |
| `npm run build:preview` | Relative-base build into `preview/` |
| `npm run test:smoke` | Playwright desktop + phone screenshots |

## Stack

Vanilla TypeScript (strict), Vite, Canvas 2D. Pure 60 Hz sim in `src/sim/`. No game engine. Static hosting via GitHub Pages workflow on `main`.
