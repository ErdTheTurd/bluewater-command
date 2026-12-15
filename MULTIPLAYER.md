# Multiplayer

Bluewater Command online play is **host-authoritative**. The host runs the simulation; clients send helm inputs (and optional world commands) and render the host’s snapshots.

## Stack

| Layer | Choice |
|---|---|
| Preferred data path | WebRTC data channel (`bwc-game`) |
| Signaling | Supabase Realtime on the shared **erd-games** project |
| Fallback | Same Realtime channel as a full-message **relay** when ICE never connects |
| Channel namespace | `bluewater:room:<CODE>` (never `torpedo:`) |

Direct peer-to-peer is free for the project and usually lowest latency. The relay path only carries game messages when NAT or firewalls block a direct connection; it shares the erd-games Realtime quota with other ERD titles, so keep rooms small (2–4 humans).

Keys live in `src/net/config.ts` (publishable key only). Do not create a new Supabase project for this game.

## Modes

- **Play vs AI** — local solo, no network.
- **Host game** — opens a short room code; start when ready (or when the lobby timer ends).
- **Join game** — enter that code.
- **Quick match** — joins a shared pool room (`QM0`…`QM11`), or hosts it if empty.

Empty navy slots stay AI-controlled. If a human disconnects mid-match, their faction flips to AI.

## Cheats

Slash cheat commands (`/god`, `/ghost`, teleports, weather, and similar) are **off by default** in multiplayer. Only the host can enable “Allow host cheats” in the lobby, and only the host may use those commands while they are on.

## HUD

While online, a small corner badge shows **Direct** or **Relay** and the latest ping.

## Local checks

```bash
npm test          # includes tests/net.test.ts
npm run build
```

Browser WebRTC needs a secure context (HTTPS or localhost). GitHub Pages and raw.githack previews qualify.
