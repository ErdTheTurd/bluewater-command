/**
 * Maps typed slash tokens to local cheats or deterministic WorldCmd.
 */
import {
  grantCoins,
  loadCoins,
  parseGiveCoins,
  consumeIcbmUse,
} from '../sim/powers/coins';
import {
  formatMultiplier,
  parseAngelArgs,
  parseAutoDriveArgs,
  parseBossArgs,
  parseFriendlyArgs,
  parseGhostArgs,
  parseGodModeArgs,
  parseGunsCount,
  parseMinesArgs,
  parseMultiplier,
  parseSwapArgs,
  parseToggleArgs,
  parseTpArgs,
  parseWeather,
  parseWindArgs,
} from '../sim/powers/parse';
import type { WorldCmd } from '../sim/types';
import type { CommandResult } from './commandBar';

export type CommandAction =
  | { kind: 'notice'; res: CommandResult }
  | { kind: 'world'; cmd: WorldCmd; res: CommandResult }
  | { kind: 'prompt'; res: CommandResult }
  | { kind: 'openTp' }
  | { kind: 'openIcbm' }
  | { kind: 'help' };

export function resolveSlash(
  cmd: string,
  args: string[],
  flags: {
    god: boolean;
    angel: boolean;
    ghost: boolean;
    friendly: boolean;
    autoDrive: boolean;
    magnet: boolean;
    fleet: boolean;
  },
): CommandAction {
  if (cmd === 'help' || cmd === '?') return { kind: 'help' };

  if (cmd === 'god-mode' || cmd === 'godmode' || cmd === 'god') {
    const on = parseGodModeArgs(args, flags.god);
    if (on === null) return { kind: 'notice', res: { ok: false, message: 'Use /god-mode [on|off]' } };
    return { kind: 'world', cmd: { k: 'god', on }, res: { ok: true, message: on ? 'God mode on' : 'God mode off' } };
  }
  if (cmd === 'angel') {
    const on = parseAngelArgs(args, flags.angel);
    if (on === null) return { kind: 'notice', res: { ok: false, message: 'Use /angel [on|off]' } };
    return { kind: 'world', cmd: { k: 'angel', on }, res: { ok: true, message: on ? 'Angel on' : 'Angel off' } };
  }
  if (cmd === 'autodrive' || cmd === 'auto-drive') {
    const on = parseAutoDriveArgs(args, flags.autoDrive);
    if (on === null) return { kind: 'notice', res: { ok: false, message: 'Use /autodrive [on|off]' } };
    if (on && !flags.god) return { kind: 'notice', res: { ok: false, message: 'Needs god mode' } };
    return { kind: 'world', cmd: { k: 'autodrive', on }, res: { ok: true, message: on ? 'Autodrive on' : 'Autodrive off' } };
  }
  if (cmd === 'friendly') {
    const on = parseFriendlyArgs(args, flags.friendly);
    if (on === null) return { kind: 'notice', res: { ok: false, message: 'Use /friendly [on|off]' } };
    return { kind: 'world', cmd: { k: 'friendly', on }, res: { ok: true, message: on ? 'Friendly fire off' : 'Friendly fire on' } };
  }
  if (cmd === 'ghost') {
    const on = parseGhostArgs(args, flags.ghost);
    if (on === null) return { kind: 'notice', res: { ok: false, message: 'Use /ghost [on|off]' } };
    return { kind: 'world', cmd: { k: 'ghost', on }, res: { ok: true, message: on ? 'Ghost on' : 'Ghost off' } };
  }
  if (cmd === 'speed') {
    const p = parseMultiplier(args, 'speed');
    if (p.kind === 'prompt') return { kind: 'prompt', res: { ok: true, message: '', prompt: 'speed' } };
    if (p.kind === 'invalid') return { kind: 'notice', res: { ok: false, message: 'Bad speed' } };
    return {
      kind: 'world',
      cmd: { k: 'speed', v: p.value },
      res: { ok: true, message: 'Speed ' + formatMultiplier(p.value) },
    };
  }
  if (cmd === 'size') {
    const p = parseMultiplier(args, 'size');
    if (p.kind === 'prompt') return { kind: 'prompt', res: { ok: true, message: '', prompt: 'size' } };
    if (p.kind === 'invalid') return { kind: 'notice', res: { ok: false, message: 'Bad size' } };
    return {
      kind: 'world',
      cmd: { k: 'size', v: p.value },
      res: { ok: true, message: 'Size ' + formatMultiplier(p.value) },
    };
  }

  const give = parseGiveCoins([cmd, ...args]);
  if (give.kind === 'prompt') return { kind: 'prompt', res: { ok: true, message: '', prompt: 'deposit' } };
  if (give.kind === 'invalid') return { kind: 'notice', res: { ok: false, message: 'Bad amount' } };
  if (give.kind === 'amount') {
    grantCoins(give.amount);
    return { kind: 'notice', res: { ok: true, message: 'Coins +' + give.amount } };
  }

  if (cmd === 'tp' || cmd === 'teleport') {
    const p = parseTpArgs(args);
    if (p.kind === 'chart') return { kind: 'openTp' };
    if (p.kind === 'error') return { kind: 'notice', res: { ok: false, message: p.message } };
    if (p.kind === 'leader') return { kind: 'world', cmd: { k: 'tpLeader' }, res: { ok: true, message: 'Warping' } };
    if (p.kind === 'here') return { kind: 'world', cmd: { k: 'tpHere' }, res: { ok: true, message: 'Pulling' } };
    return { kind: 'world', cmd: { k: 'tpHereNamed', name: p.name }, res: { ok: true, message: 'Pulling' } };
  }
  if (cmd === 'magnet') {
    const on = parseToggleArgs(args, flags.magnet);
    if (on === null) return { kind: 'notice', res: { ok: false, message: 'Use /magnet [on|off]' } };
    return { kind: 'world', cmd: { k: 'magnet', on }, res: { ok: true, message: on ? 'Magnet on' : 'Magnet off' } };
  }
  if (cmd === 'freeze') return { kind: 'world', cmd: { k: 'freeze' }, res: { ok: true, message: 'Freeze' } };
  if (cmd === 'fleet' || cmd === 'clone') {
    const on = parseToggleArgs(args, flags.fleet);
    if (on === null) return { kind: 'notice', res: { ok: false, message: 'Use /fleet [on|off]' } };
    return { kind: 'world', cmd: { k: 'fleet', on }, res: { ok: true, message: on ? 'Fleet on' : 'Fleet off' } };
  }
  if (cmd === 'weather') {
    if (!args.length) return { kind: 'prompt', res: { ok: true, message: '', prompt: 'weather' } };
    const w = parseWeather(args.join(' '));
    if (!w) return { kind: 'notice', res: { ok: false, message: 'calm, storm, or whirlpool' } };
    return { kind: 'world', cmd: { k: 'weather', kind: w }, res: { ok: true, message: 'Weather set' } };
  }
  if (cmd === 'wind') {
    const p = parseWindArgs(args);
    if (p.kind === 'error') return { kind: 'notice', res: { ok: false, message: p.message } };
    return { kind: 'world', cmd: { k: 'wind', w: p.value }, res: { ok: true, message: 'Wind set' } };
  }
  if (cmd === 'nuke' || cmd === 'nukeall' || cmd === 'nuke-all') {
    return { kind: 'world', cmd: { k: 'nuke' }, res: { ok: true, message: 'Nuke' } };
  }
  if (cmd === 'icbm') return { kind: 'openIcbm' };
  if (cmd === 'mines' || cmd === 'mine') {
    const p = parseMinesArgs(args);
    if (p.kind === 'error') return { kind: 'notice', res: { ok: false, message: p.message } };
    if (p.value === 'clear') return { kind: 'world', cmd: { k: 'minesClear' }, res: { ok: true, message: 'Clear mines' } };
    return { kind: 'world', cmd: { k: 'mines', n: p.value.n }, res: { ok: true, message: 'Mines' } };
  }
  if (cmd === 'swap') {
    const p = parseSwapArgs(args);
    if (p.kind === 'error') return { kind: 'notice', res: { ok: false, message: p.message } };
    if (p.value.name) {
      return { kind: 'world', cmd: { k: 'swapNamed', name: p.value.name }, res: { ok: true, message: 'Swap' } };
    }
    return { kind: 'world', cmd: { k: 'swap' }, res: { ok: true, message: 'Swap' } };
  }
  if (cmd === 'boss' || cmd === 'kraken') {
    const p = parseBossArgs(args);
    if (p.kind === 'error') return { kind: 'notice', res: { ok: false, message: p.message } };
    return { kind: 'world', cmd: { k: 'boss', on: p.value }, res: { ok: true, message: p.value ? 'Boss' : 'Boss clear' } };
  }
  if (cmd === 'guns' || cmd === 'cannon' || cmd === 'cannons') {
    if (!args.length) return { kind: 'prompt', res: { ok: true, message: '', prompt: 'guns' } };
    const n = parseGunsCount(args.join(' '));
    if (n === null) return { kind: 'notice', res: { ok: false, message: 'Use 1-20 or reset' } };
    return { kind: 'world', cmd: { k: 'guns', n }, res: { ok: true, message: n ? n + ' guns' : 'Guns reset' } };
  }

  void loadCoins;
  void consumeIcbmUse;
  return { kind: 'notice', res: { ok: false, message: 'Unknown command' } };
}
