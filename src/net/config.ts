/**
 * Shared erd-games Supabase project (read from ErdTheTurd/torpedo-riptide).
 * Never create a new project. Namespace every channel with bluewater:.
 */

/** Public browser-safe project URL. */
export const SUPABASE_URL = 'https://qhiddojozadcdafzaptx.supabase.co';

/** Publishable key only — never a service-role key. */
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_CLr8K1b9RJwGGDkqMtnQYg__fYYarZa';

/** Channel namespace for this game only. Never use torpedo:. */
export const CHANNEL_PREFIX = 'bluewater:';

/** Hosted rooms: bluewater:room:<CODE> */
export const ROOM_CHANNEL_PREFIX = `${CHANNEL_PREFIX}room:`;

/** Quick-match lobby pool. */
export const QUICK_CHANNEL_PREFIX = `${CHANNEL_PREFIX}quick:v1:`;

export const ROOM_CAPACITY = 4;
export const QUICK_POOL_SIZE = 12;
export const JOIN_TIMEOUT_MS = 8000;
export const LOBBY_MS = 45_000;

/** Public STUN for ICE. TURN is not required for the free P2P path. */
export const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export const NET = {
  /** Host snapshot rate (60 / 4 = 15 Hz). */
  ticksPerSnapshot: 4,
  /** Full resync for late joiners. */
  fullResyncMs: 12_000,
  /** Client render delay behind newest host tick. */
  interpDelayMs: 100,
  /** How long to wait for WebRTC before falling back to Realtime relay. */
  webrtcTimeoutMs: 6_000,
  /** Input send cadence. */
  inputMinIntervalMs: 50,
  inputHeartbeatMs: 200,
  /** Drop stale remote inputs and treat the peer as idle. */
  inputStaleMs: 4_000,
  /** Ping interval. */
  pingMs: 2_000,
} as const;

/** Short room codes players can read aloud. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function makeRoomCode(len = 5): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) out += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length]!;
  return out;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}
