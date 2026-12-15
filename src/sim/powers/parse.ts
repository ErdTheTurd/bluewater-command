/**
 * Slash-command argument parsers (UI + tests). Pure; no world mutation.
 */
import { parseCoinAmount, parseGiveCoins } from './coins';

export const CMD_SPEED_MIN = 0.5;
export const CMD_SPEED_MAX = 5;
export const CMD_SIZE_MIN = 0.4;
export const CMD_SIZE_MAX = 3;
export const MINE_MAX_DROP = 8;
export const GUNS_MAX = 20;

export function clampCmdSpeed(n: number): number {
  const snapped = Math.round(n / 0.05) * 0.05;
  return Math.max(CMD_SPEED_MIN, Math.min(CMD_SPEED_MAX, Number(snapped.toFixed(2))));
}

export function clampCmdSize(n: number): number {
  const snapped = Math.round(n / 0.05) * 0.05;
  return Math.max(CMD_SIZE_MIN, Math.min(CMD_SIZE_MAX, Number(snapped.toFixed(2))));
}

export function parseToggleArgs(args: string[], current: boolean): boolean | null {
  const a = args[0];
  if (a === undefined || a === 'toggle') return !current;
  if (a === 'on' || a === '1' || a === 'true') return true;
  if (a === 'off' || a === '0' || a === 'false') return false;
  return null;
}

export const parseGodModeArgs = parseToggleArgs;
export const parseFriendlyArgs = parseToggleArgs;
export const parseAutoDriveArgs = parseToggleArgs;
export const parseGhostArgs = parseToggleArgs;
export const parseAngelArgs = parseToggleArgs;

export type MultiplierParse =
  | { kind: 'prompt' }
  | { kind: 'value'; value: number }
  | { kind: 'invalid' };

export function parseMultiplier(args: string[], kind: 'speed' | 'size'): MultiplierParse {
  const raw = args.join(' ').trim().toLowerCase();
  if (!raw) return { kind: 'prompt' };
  return parseMultiplierText(raw, kind);
}

export function parseMultiplierText(text: string, kind: 'speed' | 'size'): MultiplierParse {
  const raw = text.trim().toLowerCase();
  if (!raw) return { kind: 'value', value: 1 };
  if (raw === 'reset' || raw === 'default' || raw === 'normal' || raw === 'off') {
    return { kind: 'value', value: 1 };
  }
  const m = /^(\d+(?:\.\d+)?|\.\d+)\s*x?$/.exec(raw);
  if (!m) return { kind: 'invalid' };
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return { kind: 'invalid' };
  return { kind: 'value', value: kind === 'speed' ? clampCmdSpeed(n) : clampCmdSize(n) };
}

export function formatMultiplier(v: number): string {
  return String(Number(v.toFixed(2))) + 'x';
}

export function parseGunsCount(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (s === 'reset' || s === 'default' || s === 'off' || s === '0') return 0;
  if (!/^\d{1,3}$/.test(s)) return null;
  const n = Number(s);
  if (n < 1) return null;
  return Math.min(GUNS_MAX, n);
}

export type WeatherKind = 'calm' | 'storm' | 'whirlpool';

export function parseWeather(raw: string): WeatherKind | null {
  const s = raw.trim().toLowerCase();
  if (s === 'calm' || s === 'clear') return 'calm';
  if (s === 'storm' || s === 'rain') return 'storm';
  if (s === 'whirlpool' || s === 'whirlpools') return 'whirlpool';
  return null;
}

export type WindChoice =
  | 'flip'
  | 'calm'
  | 'gale'
  | 'auto'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w'
  | 'nw';

export const WIND_HEADINGS: Record<string, number> = {
  n: -Math.PI / 2,
  ne: -Math.PI / 4,
  e: 0,
  se: Math.PI / 4,
  s: Math.PI / 2,
  sw: (Math.PI * 3) / 4,
  w: Math.PI,
  nw: (-Math.PI * 3) / 4,
};

export const WIND_CHOICES: WindChoice[] = [
  'flip',
  'calm',
  'gale',
  'auto',
  'n',
  'ne',
  'e',
  'se',
  's',
  'sw',
  'w',
  'nw',
];

export const WIND_CALM = 0.25;
export const WIND_GALE = 2.4;

const WIND_WORDS: Record<string, WindChoice> = {
  flip: 'flip',
  reverse: 'flip',
  turn: 'flip',
  calm: 'calm',
  still: 'calm',
  gale: 'gale',
  strong: 'gale',
  auto: 'auto',
  reset: 'auto',
  normal: 'auto',
  north: 'n',
  northeast: 'ne',
  east: 'e',
  southeast: 'se',
  south: 's',
  southwest: 'sw',
  west: 'w',
  northwest: 'nw',
};

export type ArgParse<T> = { kind: 'ok'; value: T } | { kind: 'error'; message: string };

/** /wind flip|n|ne|… — Object.hasOwn so __proto__ cannot slip through. */
export function parseWindArgs(args: string[]): ArgParse<WindChoice> {
  const a = (args[0] ?? 'flip').trim().toLowerCase();
  const word = Object.hasOwn(WIND_WORDS, a)
    ? WIND_WORDS[a]
    : Object.hasOwn(WIND_HEADINGS, a)
      ? (a as WindChoice)
      : undefined;
  const w = word !== undefined && WIND_CHOICES.includes(word) ? word : null;
  if (!w) return { kind: 'error', message: 'Try /wind flip, a compass heading, calm, or gale.' };
  return { kind: 'ok', value: w };
}

export type TpParse =
  | { kind: 'chart' }
  | { kind: 'leader' }
  | { kind: 'here' }
  | { kind: 'hereNamed'; name: string }
  | { kind: 'error'; message: string };

const HERE_WORDS = new Set(['here', 'me']);

export function parseTpArgs(args: string[]): TpParse {
  const a = args.map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!a.length) return { kind: 'chart' };
  if (a[0] === 'leader' || a[0] === 'bounty' || a[0] === 'b' || a[0] === 'l') return { kind: 'leader' };

  const allForms =
    (a.length === 1 && (a[0] === 'here' || a[0] === 'me' || a[0] === 'all')) ||
    (a.length === 2 && a[0] === 'all' && (HERE_WORDS.has(a[1]!) || a[1] === 'all')) ||
    (a.length === 2 && HERE_WORDS.has(a[0]!) && a[1] === 'all');
  if (allForms) return { kind: 'here' };

  if (a[0] === 'pull') {
    const name = a.slice(1).join(' ').trim();
    if (!name) return { kind: 'error', message: 'Try /tp pull followed by a unit name.' };
    if (name === 'all' || name === 'here' || name === 'me') return { kind: 'here' };
    return { kind: 'hereNamed', name };
  }

  if (HERE_WORDS.has(a[0]!)) {
    const name = a.slice(1).join(' ').trim();
    if (!name) return { kind: 'here' };
    return { kind: 'hereNamed', name };
  }

  if (a.length >= 2 && HERE_WORDS.has(a[a.length - 1]!)) {
    const name = a.slice(0, -1).join(' ').trim();
    if (!name || name === 'all') return { kind: 'here' };
    return { kind: 'hereNamed', name };
  }

  return { kind: 'error', message: 'Try /tp, /tp leader, /tp here, or /tp here with a name.' };
}

export function parseMinesArgs(args: string[]): ArgParse<{ n: number } | 'clear'> {
  const a = args.map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!a.length) return { kind: 'ok', value: { n: 3 } };
  if (a[0] === 'clear' || a[0] === 'off' || a[0] === 'remove') return { kind: 'ok', value: 'clear' };
  if (!/^\d{1,3}$/.test(a[0]!)) return { kind: 'error', message: 'Try /mines, /mines 1-8, or /mines clear.' };
  const n = Math.min(MINE_MAX_DROP, Number(a[0]));
  if (n < 1) return { kind: 'error', message: 'Try /mines, /mines 1-8, or /mines clear.' };
  return { kind: 'ok', value: { n } };
}

export function parseSwapArgs(args: string[]): ArgParse<{ name?: string }> {
  const name = args.map((s) => s.trim()).filter(Boolean).join(' ').trim();
  if (!name) return { kind: 'ok', value: {} };
  return { kind: 'ok', value: { name } };
}

export function parseBossArgs(args: string[]): ArgParse<boolean> {
  const a = (args[0] ?? 'on').trim().toLowerCase();
  if (a === 'off' || a === '0' || a === 'false' || a === 'dismiss') return { kind: 'ok', value: false };
  if (a === 'on' || a === '1' || a === 'true' || a === 'summon') return { kind: 'ok', value: true };
  if (!args.length) return { kind: 'ok', value: true };
  return { kind: 'error', message: 'Try /boss or /boss off.' };
}

export { parseCoinAmount, parseGiveCoins };
