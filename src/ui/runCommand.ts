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
import type { IslandUpgradeKind, WorldCmd, WorldState } from '../sim/types';
import { factionByColorWord, factionColorWord, parseTreatyCommand, pendingDealOffersTo, pendingOffersTo } from '../sim/treaties';
import { findNearestOwnedIsland, ISLAND_UPGRADES } from '../sim/islandUpgrades';
import { isLandKind } from '../sim/map';
import type { CommandResult } from './commandBar';

export type CommandAction =
  | { kind: 'notice'; res: CommandResult }
  | { kind: 'world'; cmd: WorldCmd; res: CommandResult }
  | { kind: 'prompt'; res: CommandResult }
  | { kind: 'openTp' }
  | { kind: 'openIcbm' }
  | { kind: 'icbmDirect'; targetId: number; island: boolean }
  | { kind: 'placeGrow' }
  | { kind: 'openSpawn' }
  | { kind: 'placeIsland' }
  | { kind: 'help' };

function matchTerritoryByName(world: WorldState, query: string, ownerFilter?: number): number {
  const q = query.trim().toLowerCase();
  if (!q) return -1;
  // Exact match first, then substring match.
  for (const t of world.territories) {
    if (!isLandKind(t.kind)) continue;
    if (ownerFilter !== undefined && world.ownership[t.id] !== ownerFilter) continue;
    if (t.name.toLowerCase() === q) return t.id;
  }
  for (const t of world.territories) {
    if (!isLandKind(t.kind)) continue;
    if (ownerFilter !== undefined && world.ownership[t.id] !== ownerFilter) continue;
    if (t.name.toLowerCase().includes(q)) return t.id;
  }
  return -1;
}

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
  world?: WorldState,
): CommandAction {
  if (cmd === 'help' || cmd === '?') return { kind: 'help' };

  // Island upgrades: /upgrade battery|dock|radar [island], or /battery, /repairdock, /radar
  if (cmd === 'upgrade' || cmd === 'battery' || cmd === 'repairdock' || cmd === 'dock' || cmd === 'radar') {
    const rawKind = cmd === 'upgrade' ? (args[0] ?? '').toLowerCase() : cmd;
    const islandArgs = cmd === 'upgrade' ? args.slice(1) : args;
    let kind: IslandUpgradeKind | null = null;
    if (rawKind === 'battery' || rawKind === 'coastal' || rawKind === 'turret') kind = 'battery';
    else if (rawKind === 'dock' || rawKind === 'repairdock' || rawKind === 'repair') kind = 'repairDock';
    else if (rawKind === 'radar' || rawKind === 'tower') kind = 'radar';
    if (!kind) {
      return {
        kind: 'notice',
        res: {
          ok: false,
          message: 'Use /upgrade battery, /upgrade dock, or /upgrade radar, optionally followed by an island name.',
        },
      };
    }
    if (!world) {
      return { kind: 'notice', res: { ok: false, message: 'Start a match before upgrading an island.' } };
    }
    let tid = -1;
    if (islandArgs.length > 0) {
      tid = matchTerritoryByName(world, islandArgs.join(' '), world.playerFaction);
    } else {
      const u = world.units.find((x) => x.id === world.controlId && x.alive);
      if (u) tid = findNearestOwnedIsland(world, world.playerFaction, u.x, u.y, 1200);
      if (tid < 0) {
        const anyOwned = world.territories.find(
          (t) => isLandKind(t.kind) && world.ownership[t.id] === world.playerFaction,
        );
        if (anyOwned) tid = anyOwned.id;
      }
    }
    if (tid < 0) {
      return {
        kind: 'notice',
        res: { ok: false, message: 'Could not find an owned island matching that name.' },
      };
    }
    const def = ISLAND_UPGRADES[kind];
    return {
      kind: 'world',
      cmd: { k: 'upgradeIsland', territoryId: tid, upgrade: kind },
      res: { ok: true, message: `Building a ${def.name} on ${world.territories[tid]!.name}.` },
    };
  }

  // Treaty deals: /giveisland <color> <island>, /tradeisland <color> <yours> [for <theirs>]
  if (cmd === 'giveisland' || cmd === 'tradeisland') {
    if (!world) {
      return { kind: 'notice', res: { ok: false, message: 'Start a match before trading islands.' } };
    }
    const target = args[0] ? factionByColorWord(args[0]) : null;
    if (target === null) {
      return {
        kind: 'notice',
        res: {
          ok: false,
          message: 'Try /giveisland green <island> or /tradeisland green <your island> for <their island>.',
        },
      };
    }
    const rest = args.slice(1).join(' ').trim();
    const parts = rest.split(/\s+for\s+/i);
    const giveName = (parts[0] ?? '').trim();
    const wantName = (parts[1] ?? '').trim();
    const giveId = giveName
      ? matchTerritoryByName(world, giveName, world.playerFaction)
      : (() => {
          const u = world.units.find((x) => x.id === world.controlId && x.alive);
          return u ? findNearestOwnedIsland(world, world.playerFaction, u.x, u.y, 1200) : -1;
        })();
    if (giveId < 0) {
      return { kind: 'notice', res: { ok: false, message: 'Could not find an island you own with that name.' } };
    }
    let wantId: number | undefined;
    if (wantName) {
      const found = matchTerritoryByName(world, wantName, target);
      if (found < 0) {
        return { kind: 'notice', res: { ok: false, message: 'That navy does not own an island with that name.' } };
      }
      wantId = found;
    }
    return {
      kind: 'world',
      cmd: { k: 'tradeIsland', target, giveTerritoryId: giveId, wantTerritoryId: wantId },
      res: {
        ok: true,
        message: wantId !== undefined
          ? `Offering to trade ${world.territories[giveId]!.name} for ${world.territories[wantId]!.name}.`
          : `Offering ${world.territories[giveId]!.name} to the ${factionColorWord(target)} navy.`,
      },
    };
  }

  // Supply sharing: /sharesupply <color> [percent]
  if (cmd === 'sharesupply' || cmd === 'share') {
    const target = args[0] ? factionByColorWord(args[0]) : null;
    if (target === null) {
      return {
        kind: 'notice',
        res: { ok: false, message: 'Try /sharesupply green 20 to share 20% of your supply income with an ally.' },
      };
    }
    const rawPct = args[1] ? Number(args[1].replace('%', '')) : 20;
    const pct = Number.isFinite(rawPct) ? Math.max(5, Math.min(50, Math.round(rawPct))) : 20;
    return {
      kind: 'world',
      cmd: { k: 'shareSupply', target, percent: pct },
      res: { ok: true, message: `Proposing a ${pct}% supply sharing pact with the ${factionColorWord(target)} navy.` },
    };
  }

  // Accept/decline treaty deals: /acceptdeal <color> or /declinedeal <color>
  if (cmd === 'acceptdeal' || cmd === 'declinedeal') {
    const target = args[0] ? factionByColorWord(args[0]) : null;
    if (target === null) {
      return { kind: 'notice', res: { ok: false, message: 'Add the color of the navy, like /acceptdeal green.' } };
    }
    const accept = cmd === 'acceptdeal';
    return {
      kind: 'world',
      cmd: { k: 'dealResponse', target, accept },
      res: { ok: true, message: accept ? 'Accepting the treaty deal.' : 'Turning down the treaty deal.' },
    };
  }

  const treaty = parseTreatyCommand(cmd, args);
  if (treaty) {
    // If /accept <color> or /decline <color> is typed when a deal offer (not a treaty offer) is pending, answer the deal.
    if (
      !('error' in treaty) &&
      treaty.target !== null &&
      (treaty.action === 'accept' || treaty.action === 'decline') &&
      world &&
      !pendingOffersTo(world, world.playerFaction).includes(treaty.target) &&
      pendingDealOffersTo(world, world.playerFaction).some((o) => o.from === treaty.target)
    ) {
      const accept = treaty.action === 'accept';
      return {
        kind: 'world',
        cmd: { k: 'dealResponse', target: treaty.target, accept },
        res: { ok: true, message: accept ? 'Accepting the treaty deal.' : 'Turning down the treaty deal.' },
      };
    }
    if ('error' in treaty) return { kind: 'notice', res: { ok: false, message: treaty.error } };
    if (treaty.target === null) {
      return {
        kind: 'notice',
        res: {
          ok: false,
          message: 'Add the color of the navy you want a treaty with, like /?treaty green or /treatyred. You can also use /accept green, /decline green or /?breaktreaty green.',
        },
      };
    }
    const color = factionColorWord(treaty.target);
    const said =
      treaty.action === 'offer'
        ? 'Sending a treaty offer to the ' + color + ' navy.'
        : treaty.action === 'accept'
          ? 'Accepting the treaty with the ' + color + ' navy.'
          : treaty.action === 'decline'
            ? 'Turning down the treaty with the ' + color + ' navy.'
            : 'Ending the treaty with the ' + color + ' navy.';
    return {
      kind: 'world',
      cmd: { k: 'treaty', action: treaty.action, target: treaty.target },
      res: { ok: true, message: said },
    };
  }

  if (cmd === 'god-mode' || cmd === 'godmode' || cmd === 'god') {
    const on = parseGodModeArgs(args, flags.god);
    if (on === null) return { kind: 'notice', res: { ok: false, message: 'Try /god-mode on or /god-mode off.' } };
    return { kind: 'world', cmd: { k: 'god', on }, res: { ok: true, message: on ? 'God mode is on.' : 'God mode is off.' } };
  }
  if (cmd === 'all-god-mode' || cmd === 'all-godmode' || cmd === 'all-god') {
    const on = parseGodModeArgs(args, flags.god);
    if (on === null) {
      return {
        kind: 'notice',
        res: { ok: false, message: 'Try /all-god-mode on or /all-god-mode off.' },
      };
    }
    return {
      kind: 'world',
      cmd: { k: 'allGod', on },
      res: {
        ok: true,
        message: on
          ? 'God mode is on for your whole team.'
          : 'God mode is off for your whole team.',
      },
    };
  }
  if (cmd === 'angel') {
    const on = parseAngelArgs(args, flags.angel);
    if (on === null) return { kind: 'notice', res: { ok: false, message: 'Try /angel on or /angel off.' } };
    return { kind: 'world', cmd: { k: 'angel', on }, res: { ok: true, message: on ? 'Angel mode is on.' : 'Angel mode is off.' } };
  }
  if (cmd === 'autodrive' || cmd === 'auto-drive') {
    const on = parseAutoDriveArgs(args, flags.autoDrive);
    if (on === null) return { kind: 'notice', res: { ok: false, message: 'Try /autodrive on or /autodrive off.' } };
    return {
      kind: 'world',
      cmd: { k: 'autodrive', on },
      res: {
        ok: true,
        message: on
          ? 'Autodrive is on. Your unit will keep going until you turn it off.'
          : 'Autodrive is off.',
      },
    };
  }
  if (cmd === 'all-autodrive' || cmd === 'all-auto-drive') {
    const on = parseAutoDriveArgs(args, flags.autoDrive);
    if (on === null) {
      return {
        kind: 'notice',
        res: { ok: false, message: 'Try /all-auto-drive on or /all-auto-drive off.' },
      };
    }
    return {
      kind: 'world',
      cmd: { k: 'allAutodrive', on },
      res: {
        ok: true,
        message: on
          ? 'Autodrive is on for your whole team.'
          : 'Autodrive is off for your whole team.',
      },
    };
  }
  if (cmd === 'friendly') {
    const on = parseFriendlyArgs(args, flags.friendly);
    if (on === null) return { kind: 'notice', res: { ok: false, message: 'Try /friendly on or /friendly off.' } };
    return {
      kind: 'world',
      cmd: { k: 'friendly', on },
      res: {
        ok: true,
        message: 'Friendly fire stays off. Your weapons will not hurt your own side.',
      },
    };
  }
  if (cmd === 'ghost') {
    const on = parseGhostArgs(args, flags.ghost);
    if (on === null) return { kind: 'notice', res: { ok: false, message: 'Try /ghost on or /ghost off.' } };
    return { kind: 'world', cmd: { k: 'ghost', on }, res: { ok: true, message: on ? 'Ghost mode is on.' : 'Ghost mode is off.' } };
  }
  if (cmd === 'speed') {
    const p = parseMultiplier(args, 'speed');
    if (p.kind === 'prompt') return { kind: 'prompt', res: { ok: true, message: '', prompt: 'speed' } };
    if (p.kind === 'invalid') return { kind: 'notice', res: { ok: false, message: "That speed value isn't valid." } };
    return {
      kind: 'world',
      cmd: { k: 'speed', v: p.value },
      res: { ok: true, message: 'Speed set to ' + formatMultiplier(p.value) + '.' },
    };
  }
  if (cmd === 'size') {
    const p = parseMultiplier(args, 'size');
    if (p.kind === 'prompt') return { kind: 'prompt', res: { ok: true, message: '', prompt: 'size' } };
    if (p.kind === 'invalid') return { kind: 'notice', res: { ok: false, message: "That size value isn't valid." } };
    return {
      kind: 'world',
      cmd: { k: 'size', v: p.value },
      res: { ok: true, message: 'Size set to ' + formatMultiplier(p.value) + '.' },
    };
  }

  const give = parseGiveCoins([cmd, ...args]);
  if (give.kind === 'prompt') return { kind: 'prompt', res: { ok: true, message: '', prompt: 'deposit' } };
  if (give.kind === 'invalid') return { kind: 'notice', res: { ok: false, message: "That coin amount isn't valid." } };
  if (give.kind === 'amount') {
    grantCoins(give.amount);
    return { kind: 'notice', res: { ok: true, message: 'Added ' + give.amount + ' coins.' } };
  }

  if (cmd === 'tp' || cmd === 'teleport') {
    const p = parseTpArgs(args);
    if (p.kind === 'chart') return { kind: 'openTp' };
    if (p.kind === 'error') return { kind: 'notice', res: { ok: false, message: p.message } };
    if (p.kind === 'leader') return { kind: 'world', cmd: { k: 'tpLeader' }, res: { ok: true, message: 'Warping near the leader.' } };
    if (p.kind === 'here') return { kind: 'world', cmd: { k: 'tpHere' }, res: { ok: true, message: 'Pulling units over to you.' } };
    return { kind: 'world', cmd: { k: 'tpHereNamed', name: p.name }, res: { ok: true, message: 'Pulling that unit over to you.' } };
  }
  if (cmd === 'magnet') {
    const on = parseToggleArgs(args, flags.magnet);
    if (on === null) return { kind: 'notice', res: { ok: false, message: 'Try /magnet on or /magnet off.' } };
    return { kind: 'world', cmd: { k: 'magnet', on }, res: { ok: true, message: on ? 'Supply magnet is on.' : 'Supply magnet is off.' } };
  }
  if (cmd === 'freeze') return { kind: 'world', cmd: { k: 'freeze' }, res: { ok: true, message: 'Freezing enemies.' } };
  if (cmd === 'fleet' || cmd === 'clone') {
    const on = parseToggleArgs(args, flags.fleet);
    if (on === null) return { kind: 'notice', res: { ok: false, message: 'Try /fleet on or /fleet off.' } };
    return { kind: 'world', cmd: { k: 'fleet', on }, res: { ok: true, message: on ? 'Your escort fleet is on.' : 'Your escort fleet is off.' } };
  }
  if (cmd === 'weather') {
    if (!args.length) return { kind: 'prompt', res: { ok: true, message: '', prompt: 'weather' } };
    const w = parseWeather(args.join(' '));
    if (!w) return { kind: 'notice', res: { ok: false, message: 'Use calm, storm, or whirlpool.' } };
    return { kind: 'world', cmd: { k: 'weather', kind: w }, res: { ok: true, message: 'Weather updated.' } };
  }
  if (cmd === 'wind') {
    const p = parseWindArgs(args);
    if (p.kind === 'error') return { kind: 'notice', res: { ok: false, message: p.message } };
    return { kind: 'world', cmd: { k: 'wind', w: p.value }, res: { ok: true, message: 'Wind updated.' } };
  }
  if (cmd === 'nuke' || cmd === 'nukeall' || cmd === 'nuke-all') {
    return { kind: 'world', cmd: { k: 'nuke' }, res: { ok: true, message: 'Nuke launched.' } };
  }
  if (cmd === 'all-nuke' || cmd === 'all-nukeall' || cmd === 'all-nuke-all') {
    return {
      kind: 'world',
      cmd: { k: 'allNuke' },
      res: {
        ok: true,
        message: 'Every ready teammate is launching a nuke.',
      },
    };
  }
  if (cmd === 'icbm') {
    if (!args.length) return { kind: 'openIcbm' };
    const islandWord = args[0] === 'island' || args[0] === 'isle';
    const id = Number(islandWord ? args[1] : args[0]);
    if (!Number.isInteger(id) || id < 0 || (!islandWord && id < 1)) {
      return {
        kind: 'notice',
        res: { ok: false, message: 'Use /icbm to open the chart, or /icbm <id> or /icbm island <id> to strike by id.' },
      };
    }
    return { kind: 'icbmDirect', targetId: id, island: islandWord };
  }
  if (cmd === 'mines' || cmd === 'mine') {
    const p = parseMinesArgs(args);
    if (p.kind === 'error') return { kind: 'notice', res: { ok: false, message: p.message } };
    if (p.value === 'clear') return { kind: 'world', cmd: { k: 'minesClear' }, res: { ok: true, message: 'Clearing your mines.' } };
    return { kind: 'world', cmd: { k: 'mines', n: p.value.n }, res: { ok: true, message: 'Laying mines.' } };
  }
  if (cmd === 'swap') {
    const p = parseSwapArgs(args);
    if (p.kind === 'error') return { kind: 'notice', res: { ok: false, message: p.message } };
    if (p.value.name) {
      return { kind: 'world', cmd: { k: 'swapNamed', name: p.value.name }, res: { ok: true, message: 'Swapping places.' } };
    }
    return { kind: 'world', cmd: { k: 'swap' }, res: { ok: true, message: 'Swapping places.' } };
  }
  if (cmd === 'boss' || cmd === 'kraken') {
    const p = parseBossArgs(args);
    if (p.kind === 'error') return { kind: 'notice', res: { ok: false, message: p.message } };
    return {
      kind: 'world',
      cmd: { k: 'boss', on: p.value },
      res: { ok: true, message: p.value ? 'Calling in the boss group.' : 'Clearing the boss group.' },
    };
  }
  if (cmd === 'guns' || cmd === 'cannon' || cmd === 'cannons') {
    if (!args.length) return { kind: 'prompt', res: { ok: true, message: '', prompt: 'guns' } };
    const n = parseGunsCount(args.join(' '));
    if (n === null) return { kind: 'notice', res: { ok: false, message: 'Use a number from 1 to 20, or reset.' } };
    return {
      kind: 'world',
      cmd: { k: 'guns', n },
      res: { ok: true, message: n ? 'Firing ' + n + ' rounds per salvo.' : 'Guns are back to the default salvo.' },
    };
  }
  if (cmd === 'spawn' || cmd === 'redeploy') {
    return { kind: 'openSpawn' };
  }
  if (cmd === 'grow' || cmd === 'fill' || cmd === 'coast') {
    return { kind: 'placeGrow' };
  }
  if (cmd === 'island' || cmd === 'cay' || cmd === 'newisland') {
    return { kind: 'placeIsland' };
  }

  void loadCoins;
  void consumeIcbmUse;
  return { kind: 'notice', res: { ok: false, message: "That command isn't recognized." } };
}
