# Bluewater Command

Fight across a large wrapping ocean with sixty-one zones, long land strips, channels, and island chains. Ships, jets, and tanks share the theater. Take ports for supply, and hold thirty-seven zones to win.

The map wraps like Asteroids: cross any edge and you continue onto the other side with no teleport flash. Online multiplayer (WebRTC + Supabase Realtime) is sketched under `src/net/` but not fully wired yet.

## Play

```bash
npm install
npm run dev
```

- **WASD** helm · **Mouse** aim · **Click / Space** fire
- **Tab** / **Shift+Tab** next friendly unit
- **1-9** jump to group · **Ctrl/Cmd+1-9** bind current unit
- **/** or **Enter** local command bar · **Shift** boost (jets) · **M** map · **Esc** pause

Local slash commands (`/help` for the list) cover god mode, shop coins, warp, fleet escorts, weather, mines, boss strike group, and more. World-changing commands go through the sim as deterministic `WorldCmd`s for a future host path. Online multiplayer is still planned separately.

## Scripts

| Command | Purpose |
|---|---|
| `npm test` | Headless sim tests |
| `npm run build` | Production build (`base: /bluewater-command/`) |
| `npm run build:preview` | Relative-base build into `preview/` |
| `npm run test:smoke` | Playwright desktop + phone screenshots |

## Stack

Vanilla TypeScript (strict), Vite, Canvas 2D. Pure 60 Hz sim in `src/sim/`. No game engine. Static hosting via GitHub Pages workflow on `main`.
