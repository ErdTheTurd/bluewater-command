# Bluewater Command

Hand-inked combined-arms theater: ships, jets, and tanks contest a finite archipelago. Hold land, ports, and airbases; income funds reinforcements. Win by securing enough of the map or eliminating rivals.

**Solo vs AI in v1.** Online multiplayer (WebRTC + Supabase Realtime signaling/relay) is architected under `src/net/` but not wired yet.

## Play

```bash
npm install
npm run dev
```

- **WASD** helm · **Mouse** aim · **Click / Space** fire  
- **Tab** / **Shift+Tab** jump between friendly units  
- **Shift** afterburner (fighters) · **M** strategic map · **Esc** pause  

## Scripts

| Command | Purpose |
|---|---|
| `npm test` | Headless sim tests (capture, income, AI, jump, protocol) |
| `npm run build` | Production build (`base: /bluewater-command/`) |
| `npm run build:preview` | Relative-base build into `preview/` |
| `npm run test:smoke` | Playwright desktop + phone screenshots |

## Stack

Vanilla TypeScript (strict), Vite, Canvas 2D. Pure 60 Hz sim in `src/sim/`. No game engine. Static hosting via GitHub Pages workflow on `main`.
