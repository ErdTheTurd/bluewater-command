import { createSfx } from './audio/sfx';
import { createInputManager } from './input/inputManager';
import { LocalTransport, MatchSession } from './net';
import type { SessionStatus } from './net/session';
import { addShake, createCamera, strategicRot, strategicZoom, tacticalZoom, updateCamera } from './render/camera';
import { createQuality, noteFps, setQualityLevel } from './render/quality';
import { renderWorld, resizeRenderer, type RenderContext } from './render/renderer';
import { bakeNewIsland, buildTerrain, clearTerrain, getTerrain, rebakeIsland } from './render/terrain';
import { clearTheaterChart } from './render/theaterChart';
import { clearTrails } from './render/trails';
import { clearSpriteCache } from './render/unitArt';
import { DEFAULT_MAP_ID, isLandKind } from './sim/map';
import { wrapDist } from './sim/wrap';
import {
  assignGroup,
  emptyControlGroups,
  fillDefaultGroups,
  groupUnit,
  pruneControlGroups,
  type ControlGroups,
} from './sim/controlGroups';
import {
  challengeById,
  emptyTrack,
  makeChallengeProgress,
  payChallenge,
  rollNextChallengeIds,
  tickChallenges,
  type ChallengeProgress,
  type ChallengeTrack,
} from './sim/powers/challenges';
import {
  consumeIcbmUse,
  grantCoins,
  loadCoins,
  materialsFromSave,
  parseCoinAmount,
} from './sim/powers/coins';
import { parseGunsCount, parseMultiplierText, parseWeather } from './sim/powers/parse';
import { DT, createWorld, getControlled, queueWorldCmd, stepWorld } from './sim/sim';
import { UNIT_STATS } from './sim/constants';
import type { DifficultyId, GameModeId, UnitCommand, WorldCmd, WorldState } from './sim/types';
import { ownedJets, pickRandomOwnedJet } from './sim/units';
import { CommandBar } from './ui/commandBar';
import { mountHelpPanel } from './ui/helpPanel';
import { mountHud } from './ui/hud';
import { mountIcbmChart } from './ui/icbmChart';
import { mountMenu } from './ui/menu';
import { resolveSlash } from './ui/runCommand';
import { clearMinimapLandCache } from './ui/minimap';
import { mountShop } from './ui/shop';
import { mountTpChart } from './ui/tpChart';
import { mountSpawnPick } from './ui/spawnPick';
import { setCosmeticFaction } from './render/cosmetics';
import { spawnKindFor } from './sim/spawnPick';
import { landAt } from './sim/map';

async function loadFonts(): Promise<void> {
  if (!('fonts' in document)) return;
  try {
    await Promise.all([
      document.fonts.load('700 40px "Barlow Condensed"'),
      document.fonts.load('600 16px "Barlow Condensed"'),
      document.fonts.load('500 16px "Barlow Condensed"'),
      document.fonts.load('500 16px "Barlow"'),
      document.fonts.load('500 12px "IBM Plex Mono"'),
    ]);
  } catch {
    /* continue with fallbacks */
  }
}

function main(): void {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui-root') as HTMLElement;
  const ctx = canvas.getContext('2d')!;
  const quality = createQuality();
  const cam = createCamera();
  const input = createInputManager(canvas);
  const sfx = createSfx();
  const transport = new LocalTransport();
  void transport.connect('solo');

  const rc: RenderContext = { canvas, ctx, cam, quality, w: 0, h: 0, dpr: 1, avoid: [] };
  resizeRenderer(rc);

  let world: WorldState | null = null;
  let demo: WorldState | null = null;
  let demoFocus = 0;
  let demoPickT = 0;
  let running = false;
  let paused = false;
  let online: MatchSession | null = null;
  let onlineHost = false;
  let lastNetStatus: SessionStatus | null = null;
  let acc = 0;
  let last = performance.now();
  let fpsFrames = 0;
  let fpsT = 0;
  let frameN = 0;
  let fpsDisplay = 0;
  let lastFrameMs = 0;
  let simMsAcc = 0;
  let renderMsAcc = 0;
  const fpsEl = document.createElement('div');
  fpsEl.id = 'fps-readout';
  fpsEl.setAttribute('aria-hidden', 'true');
  uiRoot.appendChild(fpsEl);
  let pendingJump = false;
  let pendingGroupJump = 0;
  /** Pending jumpId for J / group select; 0 = none. */
  let pendingJumpId = 0;
  /** Click-to-place mode after /grow or /island. */
  let placeMode: null | 'grow' | 'island' = null;
  /** Strategic view state to restore after the spawn picker closes. */
  let spawnPrevStrategic = false;
  let spawnPausedByPicker = false;
  /** The unit we last drove, so we can notice when it dies. */
  let watchedControlId = 0;
  let spawnHoverId = -1;
  /** Why the picker opened, so the default button knows if this is a respawn after a loss. */
  let spawnReason: 'start' | 'lost' | 'manual' = 'start';
  /** Kind of the unit that was lost, for the respawn text. */
  let lostKindLabel = '';
  /** Kind this player last drove while it was alive. Clients don't run the sim, so they track it here for the respawn text. */
  let lastDrivenKind: import('./sim/types').UnitKind | null = null;
  let groups: ControlGroups = emptyControlGroups();
  let freeCam = false;
  let challengeList: ChallengeProgress[] = [];
  let challengeTrack: ChallengeTrack = emptyTrack();
  const coarsePointer = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

  const shop = mountShop(uiRoot);
  const help = mountHelpPanel(uiRoot);
  const tpChart = mountTpChart(uiRoot);
  const icbmChart = mountIcbmChart(uiRoot);
  const cmdBar = new CommandBar(uiRoot);
  const spawnPick = mountSpawnPick(uiRoot);

  const menu = mountMenu(uiRoot, quality.level, {
    onStartAi: (diff, mode) => {
      void closeOnline();
      startGame(diff, undefined, mode);
    },
    onHost: (diff, name, mode) => void beginHost(diff, name, mode),
    onJoin: (code, name) => void beginJoin(code, name),
    onQuick: (diff, name, mode) => void beginQuick(diff, name, mode),
    onGameMode: (mode) => online?.setGameMode(mode),
    onLobbyStart: () => online?.startMatch(),
    onLobbyCancel: () => void closeOnline(),
    onToggleCheats: (on) => online?.setCheats(on),
    onToggleHumansTeam: (on) => online?.setAllHumansOneTeam(on),
    onQuality: (q) => {
      setQualityLevel(quality, q);
      clearSpriteCache();
      resizeRenderer(rc);
    },
    onShop: () => shop.open(),
  });
  menu.setProgress(0);

  const hud = mountHud(uiRoot);
  hud.onJump = () => {
    pendingJump = true;
  };
  hud.onJetJump = () => requestJetJump();
  hud.onCapture = () => requestCapture();
  hud.onGroupSelect = (slot) => {
    pendingGroupJump = slot;
  };
  hud.onMap = () => {
    if (world) world.strategicView = !world.strategicView;
  };
  hud.onResume = () => {
    paused = false;
    hud.setPaused(false);
  };
  hud.onMenu = () => endToMenu();
  hud.onPause = () => {
    if (!world || world.phase !== 'playing') return;
    paused = !paused;
    hud.setPaused(paused);
  };
  hud.onCommand = () => openCommand('/');
  hud.onBuyUpgrade = (territoryId, upgrade) => {
    if (!world || world.phase !== 'playing') return;
    const u = getControlled(world);
    if (!u) return;
    const cmd = { k: 'upgradeIsland' as const, territoryId, upgrade };
    if (online && lastNetStatus?.phase === 'playing') {
      online.requestWorldCmd(u.id, cmd);
    } else {
      queueWorldCmd(u.id, cmd);
    }
  };

  shop.onChange = (s) => {
    if (world) {
      world.shopHoming = s.homing;
      world.shopPathing = s.pathing;
      world.shopTankPlate = Math.max(0, Math.min(3, Math.floor(s.upgrades?.tankPlate ?? 0)));
      world.shopRockets = Math.max(0, Math.min(2, Math.floor(s.upgrades?.rockets ?? 0)));
      world.shopJetStock = Math.max(0, Math.min(4, Math.floor(s.upgrades?.jetStock ?? 0)));
      world.materials = materialsFromSave(s);
    }
  };

  help.onPick = (fill) => {
    cmdBar.fill(fill);
  };

  tpChart.onPick = (x, y) => {
    const u = world && getControlled(world);
    if (!u) return;
    queueWorldCmd(u.id, { k: 'tp', x, y });
    if (world) {
      world.message = 'Warping to that spot.';
      world.messageT = 1.4;
    }
  };
  tpChart.onLeader = () => {
    const u = world && getControlled(world);
    if (!u) return;
    queueWorldCmd(u.id, { k: 'tpLeader' });
  };

  const sendWorld = (unitId: number, cmd: WorldCmd): void => {
    if (online && lastNetStatus?.phase === 'playing') online.requestWorldCmd(unitId, cmd);
    else queueWorldCmd(unitId, cmd);
  };

  icbmChart.onLaunch = (target) => {
    const u = world && getControlled(world);
    if (!u || !world) return;
    if (!u.godMode) {
      if (!consumeIcbmUse()) {
        world.message = "You're out of ICBM launches.";
        world.messageT = 1.8;
        return;
      }
    }
    sendWorld(u.id, { k: 'icbm', targetId: target.id, island: target.island });
  };

  /**
   * Keep the sim told about this player's stored ICBM launches and god mode, so
   * autodrive jets on the host spend the same launches /icbm would. When an
   * autodrive jet fires one, pay for it here and acknowledge it.
   */
  let lastStockKey = '';
  /** Autodrive launches already paid for locally whose ack the host has not confirmed yet. */
  let autoPaidPending = 0;
  let stockWorld: WorldState | null = null;
  const syncAutodriveIcbm = (): void => {
    if (!world || world.phase !== 'playing') {
      lastStockKey = '';
      return;
    }
    if (stockWorld !== world) {
      // A new match starts with fresh faction state, so report the stock again.
      stockWorld = world;
      lastStockKey = '';
      autoPaidPending = 0;
    }
    const u = getControlled(world);
    if (!u) return;
    const fac = world.factions[u.faction];
    if (!fac) return;
    const net = !!(online && lastNetStatus?.phase === 'playing');
    const owed = fac.icbmAutoUsed || 0;
    if (owed < autoPaidPending) autoPaidPending = owed;
    const unpaid = owed - autoPaidPending;
    if (unpaid > 0) {
      for (let i = 0; i < unpaid; i++) consumeIcbmUse();
      autoPaidPending = owed;
      if (net && !onlineHost) {
        for (let i = 0; i < unpaid; i++) online!.requestWorldCmd(u.id, { k: 'icbmAutoAck' });
      } else {
        fac.icbmAutoUsed = 0;
      }
      lastStockKey = '';
    }
    const uses = loadCoins().icbmUses;
    const god = !!u.godMode;
    const key = `${world.tick > 0 ? 1 : 0}:${u.faction}:${uses}:${god ? 1 : 0}`;
    if (key === lastStockKey) return;
    lastStockKey = key;
    if (net && !onlineHost) online!.requestWorldCmd(u.id, { k: 'icbmStock', n: uses, god });
    else {
      fac.icbmStock = uses;
      fac.icbmGod = god;
    }
  };

  cmdBar.onOpenChange = (open) => {
    document.body.classList.toggle('cmd-open', open);
  };
  cmdBar.onNotice = (msg) => {
    if (world) {
      world.message = msg;
      world.messageT = 2;
    }
  };
  cmdBar.onHelp = () => help.open();
  cmdBar.onDeposit = (text) => {
    const amount = parseCoinAmount(text);
    if (amount === null) return { ok: false, message: "That coin amount isn't valid." };
    grantCoins(amount);
    return { ok: true, message: 'Added ' + amount + ' coins.' };
  };
  cmdBar.onMultiplier = (kind, text) => {
    const p = parseMultiplierText(text, kind);
    if (p.kind !== 'value') return { ok: false, message: "That value isn't valid." };
    const u = world && getControlled(world);
    if (!u) return { ok: false, message: 'You need a unit for that.' };
    queueWorldCmd(u.id, kind === 'speed' ? { k: 'speed', v: p.value } : { k: 'size', v: p.value });
    return { ok: true, message: kind === 'speed' ? 'Speed updated.' : 'Size updated.' };
  };
  cmdBar.onPromptSubmit = (mode, text) => {
    const u = world && getControlled(world);
    if (!u) return { ok: false, message: 'You need a unit for that.' };
    if (mode === 'guns') {
      const n = parseGunsCount(text);
      if (n === null) return { ok: false, message: 'Use a number from 1 to 20, or reset.' };
      queueWorldCmd(u.id, { k: 'guns', n });
      return {
        ok: true,
        message: n ? 'Firing ' + n + ' rounds per salvo.' : 'Guns are back to the default salvo.',
      };
    }
    const w = parseWeather(text);
    if (!w) return { ok: false, message: 'Use calm, storm, or whirlpool.' };
    queueWorldCmd(u.id, { k: 'weather', kind: w });
    return { ok: true, message: 'Weather updated.' };
  };
  cmdBar.onCommand = (cmd, args) => {
    const u = world && getControlled(world);
    const flags = {
      god: !!u?.godMode,
      angel: !!u?.angel,
      ghost: !!u?.ghost,
      friendly: !!u?.friendly,
      autoDrive: !!u?.autoDrive,
      magnet: !!u?.cmdMagnet,
      fleet: !!u?.fleetOn,
    };
    const action = resolveSlash(cmd, args, flags, world ?? undefined);
    if (action.kind === 'help') return { ok: true, message: '', prompt: 'help' };
    if (action.kind === 'prompt') return action.res;
    if (action.kind === 'openTp') {
      if (!world) return { ok: false, message: 'Start a match first.' };
      tpChart.open(world);
      return { ok: true, message: 'Opened the warp map.' };
    }
    if (action.kind === 'openIcbm') {
      if (!world || !u) return { ok: false, message: 'Start a match first.' };
      const save = loadCoins();
      if (!u.godMode && save.icbmUses < 1) return { ok: false, message: 'Buy ICBM packs in the shop first.' };
      icbmChart.open(world, save.icbmUses, !!u.godMode);
      return { ok: true, message: 'Opened the strike map.' };
    }
    if (action.kind === 'openSpawn') {
      if (!world || world.phase !== 'playing') return { ok: false, message: 'Start a match first.' };
      openSpawnPicker('manual');
      return { ok: true, message: 'Opened the spawn map.' };
    }
    if (action.kind === 'placeGrow') {
      if (!world) return { ok: false, message: 'Start a match first.' };
      placeMode = 'grow';
      return {
        ok: true,
        message: 'Click shallow water next to an island you own to push the coast out.',
      };
    }
    if (action.kind === 'placeIsland') {
      if (!world) return { ok: false, message: 'Start a match first.' };
      placeMode = 'island';
      return {
        ok: true,
        message: 'Click a wide stretch of open sea to raise a small new cay.',
      };
    }
    if (action.kind === 'world') {
      if (!u) return { ok: false, message: 'You need a unit for that.' };
      if (online && lastNetStatus?.phase === 'playing') {
        const r = online.requestWorldCmd(u.id, action.cmd);
        return { ok: r.ok, message: r.message || action.res.message };
      }
      queueWorldCmd(u.id, action.cmd);
      return action.res;
    }
    if (action.kind === 'icbmDirect') {
      if (!world || !u) return { ok: false, message: 'Start a match first.' };
      if (!u.godMode && loadCoins().icbmUses < 1) {
        return { ok: false, message: 'Buy ICBM packs in the shop first.' };
      }
      let island = action.island;
      if (!island) {
        const unit = world.units.find((x) => x.id === action.targetId && x.alive);
        const t = world.territories[action.targetId];
        if (!unit && t) island = true;
      }
      if (!u.godMode && !consumeIcbmUse()) {
        return { ok: false, message: "You're out of ICBM launches." };
      }
      sendWorld(u.id, { k: 'icbm', targetId: action.targetId, island });
      return { ok: true, message: 'ICBM launch ordered.' };
    }
    return action.res;
  };

  function openCommand(prefill = '/'): void {
    if (help.isOpen()) help.close();
    if (shop.isOpen()) shop.close();
    input.clearKeys();
    cmdBar.open(prefill);
  }

  window.addEventListener(
    'keydown',
    (e) => {
      if (cmdBar.isOpen() || help.isOpen() || shop.isOpen() || tpChart.isOpen() || icbmChart.isOpen()) return;
      if (e.key === '/' || (e.key === 'Enter' && running && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault();
        openCommand(e.key === '/' ? '/' : '/');
      }
    },
    true,
  );

  const menuCmd = document.getElementById('btn-menu-cmd');
  menuCmd?.addEventListener('click', () => openCommand('/'));

  input.attach();
  function spawnTargetAt(x: number, y: number): number {
    if (!world) return -1;
    const t = landAt(world.territories, x, y);
    if (t) return t.id;
    // Clicks just off the beach still count for the nearest island.
    let best = -1;
    let bestD = 140;
    for (const o of world.territories) {
      if (o.kind === 'sea') continue;
      const d = Math.hypot(o.depot.x - x, o.depot.y - y);
      const reach = Math.max(o.bbox.x1 - o.bbox.x0, o.bbox.y1 - o.bbox.y0) * 0.5 + 60;
      if (d < Math.min(bestD + reach, reach) && d - reach < bestD) {
        bestD = d - reach;
        best = o.id;
      }
    }
    return best;
  }

  function openSpawnPicker(reason: 'start' | 'lost' | 'manual'): void {
    if (!world || world.phase !== 'playing' || spawnPick.isOpen()) return;
    if (!getControlled(world)) return;
    spawnPrevStrategic = world.strategicView;
    world.strategicView = true;
    input.clearKeys();
    spawnPick.open(world, reason, lostKindLabel);
    spawnReason = reason;
    spawnHoverId = -1;
    if (!online && !paused) {
      paused = true;
      spawnPausedByPicker = true;
    }
  }

  function closeSpawnPicker(): void {
    if (!world) return;
    spawnPick.close();
    world.strategicView = spawnPrevStrategic;
    if (spawnPausedByPicker) {
      paused = false;
      spawnPausedByPicker = false;
    }
  }

  function sendSpawnAt(territoryId: number): void {
    if (!world) return;
    const u = getControlled(world);
    if (!u) return;
    const cmd = { k: 'spawnAt' as const, territoryId };
    if (online && lastNetStatus?.phase === 'playing') online.requestWorldCmd(u.id, cmd);
    else queueWorldCmd(u.id, cmd);
  }

  function sendRespawnHome(): void {
    if (!world) return;
    const u = getControlled(world);
    if (!u) return;
    const cmd = { k: 'respawnHome' as const };
    if (online && lastNetStatus?.phase === 'playing') online.requestWorldCmd(u.id, cmd);
    else queueWorldCmd(u.id, cmd);
  }

  spawnPick.onDefault = () => {
    if (spawnReason === 'lost') sendRespawnHome();
    closeSpawnPicker();
    watchedControlId = world?.controlId ?? 0;
  };

  function pickSpawnAtPointer(): void {
    if (!world || !spawnPick.isOpen()) return;
    const id = spawnTargetAt(input.pointerWorld.x, input.pointerWorld.y);
    const t = id >= 0 ? world.territories[id] : null;
    const u = getControlled(world);
    if (!t || !u) return;
    const kind = spawnKindFor(world, u.faction, t);
    if (!kind) {
      world.message = `${t.name} is neutral, so you cannot spawn there. Pick one of your islands or an enemy island.`;
      world.messageT = 2.6;
      return;
    }
    sendSpawnAt(id);
    closeSpawnPicker();
    watchedControlId = u.id;
  }

  canvas.addEventListener('pointermove', () => {
    if (!world || !spawnPick.isOpen()) return;
    const id = spawnTargetAt(input.pointerWorld.x, input.pointerWorld.y);
    if (id === spawnHoverId) return;
    spawnHoverId = id;
    const t = id >= 0 ? world.territories[id] : null;
    const u = getControlled(world);
    if (!t || !u) {
      spawnPick.setHover(-1, 'Move over an island to see where you would land.');
      return;
    }
    const kind = spawnKindFor(world, u.faction, t);
    spawnPick.setHover(
      id,
      kind === 'own'
        ? `${t.name} is yours. You would get a short shield after spawning.`
        : kind === 'enemy'
          ? `${t.name} is held by the enemy. You would get no shield and they would fire right away.`
          : `${t.name} is neutral, so you cannot spawn there.`,
    );
  });

  canvas.addEventListener('click', () => {
    if (spawnPick.isOpen()) {
      pickSpawnAtPointer();
      return;
    }
    if (!world || paused || cmdBar.isOpen()) return;
    if (placeMode) {
      applyPlaceAt(input.pointerWorld.x, input.pointerWorld.y);
      return;
    }
    if (world.strategicView && world.phase === 'playing') {
      const hit = spawnTargetAt(input.pointerWorld.x, input.pointerWorld.y);
      if (hit >= 0 && world.ownership[hit] === world.playerFaction) {
        hud.selectUpgradeIsland(hit);
      } else {
        hud.selectUpgradeIsland(null);
      }
    }
  });

  let bakedMapId = DEFAULT_MAP_ID;
  let terrainBuildPromise: Promise<void> | null = null;

  async function ensureMapTerrain(w: WorldState): Promise<void> {
    const nextId = w.config.mapId ?? DEFAULT_MAP_ID;
    if (getTerrain() && bakedMapId === nextId) return;
    if (terrainBuildPromise) await terrainBuildPromise;
    if (getTerrain() && bakedMapId === nextId) return;
    bakedMapId = nextId;
    clearTerrain();
    clearTheaterChart();
    clearMinimapLandCache();
    terrainBuildPromise = buildTerrain(w.territories).then(() => {
      terrainBuildPromise = null;
    });
    await terrainBuildPromise;
  }

  function newDemo(): void {
    demo = createWorld((Math.random() * 0xffffffff) >>> 0, 'war', 2, 'standard', bakedMapId);
    clearTrails();
    demoFocus = 0;
    demoPickT = 0;
    const u = demo.units.find((x) => x.alive && x.id !== demo!.controlId);
    if (u) {
      cam.x = cam.targetX = u.x;
      cam.y = cam.targetY = u.y;
    }
  }

  void buildTerrain(createWorld(1, 'fleet', 2, 'standard', DEFAULT_MAP_ID).territories, (f) => menu.setProgress(f)).then(() => {
    menu.setProgress(1);
    newDemo();
  });

  function applyShopToWorld(w: WorldState): void {
    const coins = loadCoins();
    w.shopHoming = coins.homing;
    w.shopPathing = coins.pathing;
    w.shopTankPlate = Math.max(0, Math.min(3, Math.floor(coins.upgrades?.tankPlate ?? 0)));
    w.shopRockets = Math.max(0, Math.min(2, Math.floor(coins.upgrades?.rockets ?? 0)));
    w.shopJetStock = Math.max(0, Math.min(4, Math.floor(coins.upgrades?.jetStock ?? 0)));
    w.materials = materialsFromSave(coins);
  }

  function requestCapture(): void {
    if (!world || world.phase !== 'playing') return;
    const u = getControlled(world);
    if (!u) return;
    const tid = world.capturePromptId;
    if (tid < 0) {
      world.message = 'No clear island is close enough to claim yet.';
      world.messageT = 2.2;
      return;
    }
    const cmd = { k: 'capture' as const, territoryId: tid };
    if (online && lastNetStatus?.phase === 'playing') {
      online.requestWorldCmd(u.id, cmd);
    } else {
      queueWorldCmd(u.id, cmd);
    }
  }

  function applyPlaceAt(x: number, y: number): void {
    if (!world || !placeMode) return;
    const u = getControlled(world);
    if (!u) {
      world.message = 'You need a unit before you shape the coast.';
      world.messageT = 2;
      placeMode = null;
      return;
    }
    if (placeMode === 'island') {
      const cmd = { k: 'newIsland' as const, x, y };
      if (online && lastNetStatus?.phase === 'playing') online.requestWorldCmd(u.id, cmd);
      else queueWorldCmd(u.id, cmd);
      placeMode = null;
      return;
    }
    // Grow: pick nearest owned land island to the click.
    let bestId = -1;
    let bestD = Infinity;
    for (const t of world.territories) {
      if (!isLandKind(t.kind)) continue;
      if (world.ownership[t.id] !== world.playerFaction) continue;
      const d = wrapDist(x, y, t.depot.x, t.depot.y);
      if (d < bestD) {
        bestD = d;
        bestId = t.id;
      }
    }
    if (bestId < 0) {
      world.message = 'You do not own any land to extend yet.';
      world.messageT = 2.2;
      placeMode = null;
      return;
    }
    const cmd = { k: 'growLand' as const, territoryId: bestId, x, y };
    if (online && lastNetStatus?.phase === 'playing') online.requestWorldCmd(u.id, cmd);
    else queueWorldCmd(u.id, cmd);
    placeMode = null;
  }

  function syncLandVisuals(w: WorldState, territoryId: number): void {
    const t = w.territories[territoryId];
    if (!t || t.kind === 'sea') return;
    if (getTerrain()?.islands.some((a) => a.t.id === t.id)) rebakeIsland(t);
    else bakeNewIsland(t);
    clearTheaterChart();
    clearMinimapLandCache();
  }

  function enterMatch(w: WorldState): void {
    world = w;
    setCosmeticFaction(w.playerFaction);
    applyShopToWorld(w);
    challengeList = makeChallengeProgress(w.challengeIds);
    challengeTrack = emptyTrack();
    groups = fillDefaultGroups(w);
    input.consumeGroupAssign();
    input.consumeGroupSelect();
    input.consumeJetJump();
    pendingGroupJump = 0;
    pendingJumpId = 0;
    pendingJump = false;
    freeCam = false;
    spawnPick.close();
    spawnPausedByPicker = false;
    spawnPrevStrategic = false;
    watchedControlId = w.controlId;
    hud.kills = 0;
    hud.resetAlerts();
    running = true;
    paused = false;
    acc = 0;
    menu.setVisible(false);
    menu.setNetStatus(null);
    hud.root.classList.remove('hidden');
    hud.setPaused(false);
    updateChallengeHud();
    openSpawnPicker('start');
    const u = getControlled(w);
    const z = tacticalZoom(rc.w, rc.h);
    cam.zoom = cam.targetZoom = z;
    cam.rot = cam.targetRot = 0;
    if (u) {
      cam.x = cam.targetX = u.x;
      cam.y = cam.targetY = u.y;
    }
  }

  function syncSoloLabels(w: WorldState): void {
    const nameInput = document.getElementById('player-name') as HTMLInputElement | null;
    const name = (nameInput?.value.trim() || w.playerName || 'Commander').slice(0, 24);
    w.playerName = name;
    w.humanDrivers = w.controlId > 0 ? { [w.controlId]: name } : {};
    w.factionHumans = { [w.playerFaction]: [name] };
  }

  function startGame(
    difficulty: DifficultyId,
    seedOverride?: number,
    mode: GameModeId = 'standard',
    mapIdOverride?: string,
  ): void {
    if (!getTerrain()) return;
    sfx.resume();
    clearTrails();
    onlineHost = false;
    hud.setNet(null);
    const seed =
      seedOverride !== undefined ? seedOverride >>> 0 : (Math.random() * 0xffffffff) >>> 0;
    const w = createWorld(seed, difficulty, 2, mode, mapIdOverride);
    syncSoloLabels(w);
    if (w.config.mapId && w.config.mapId !== bakedMapId) {
      menu.setBusy(true, `Charting ${w.config.mapName ?? 'theater'}...`);
      void ensureMapTerrain(w).then(() => {
        menu.setBusy(false);
        enterMatch(w);
      });
      return;
    }
    enterMatch(w);
  }

  function makeSession(): MatchSession {
    return new MatchSession({
      onStatus: (s) => {
        lastNetStatus = s;
        menu.setNetStatus(s.phase === 'lobby' ? s : null);
        if (running && s.phase === 'playing') {
          hud.setNet({ rttMs: s.rttMs, path: s.path });
        }
      },
      onStart: (w) => {
        sfx.resume();
        clearTrails();
        if (w.config.mapId && w.config.mapId !== bakedMapId) {
          menu.setBusy(true, `Charting ${w.config.mapName ?? 'theater'}...`);
          void ensureMapTerrain(w).then(() => {
            enterMatch(w);
            menu.setBusy(false);
            menu.setError(null);
          });
          return;
        }
        enterMatch(w);
        menu.setBusy(false);
        menu.setError(null);
      },
      onWorld: (w) => {
        if (!onlineHost && running) world = w;
      },
      onError: (message) => {
        menu.setBusy(false);
        menu.setError(message);
      },
    });
  }

  async function beginHost(diff: DifficultyId, name: string, mode: GameModeId = 'standard'): Promise<void> {
    if (!getTerrain()) return;
    menu.setError(null);
    menu.setBusy(true, 'Opening lobby…');
    try {
      online = makeSession();
      onlineHost = true;
      await online.host(name, diff);
      online.setGameMode(mode);
      menu.setBusy(false);
      menu.setNetStatus(online.status);
    } catch (e) {
      menu.setBusy(false);
      menu.setError(e instanceof Error ? e.message : 'Could not host a lobby.');
      await closeOnline();
    }
  }

  async function beginJoin(code: string, name: string): Promise<void> {
    if (!getTerrain()) return;
    if (!code.trim()) {
      menu.setError('Enter a room code first.');
      return;
    }
    menu.setError(null);
    menu.setBusy(true, 'Joining room…');
    try {
      online = makeSession();
      onlineHost = false;
      await online.join(code, name);
      online.setReady(true);
      menu.setBusy(false);
      menu.setNetStatus(online.status);
    } catch (e) {
      menu.setBusy(false);
      menu.setError(e instanceof Error ? e.message : 'Could not join that room.');
      await closeOnline();
    }
  }

  async function beginQuick(diff: DifficultyId, name: string, mode: GameModeId = 'standard'): Promise<void> {
    if (!getTerrain()) return;
    menu.setError(null);
    menu.setBusy(true, 'Looking for a match…');
    try {
      online = makeSession();
      const room = await online.quickMatch(name, diff);
      onlineHost = online.status.isHost;
      if (onlineHost) online.setGameMode(mode);
      if (!onlineHost) online.setReady(true);
      menu.setBusy(false);
      menu.setNetStatus(online.status);
      if (onlineHost) {
        /* lobby UI shows room */
        void room;
      }
    } catch (e) {
      menu.setBusy(false);
      menu.setError(e instanceof Error ? e.message : 'Quick match failed.');
      await closeOnline();
    }
  }

  async function closeOnline(): Promise<void> {
    const s = online;
    online = null;
    onlineHost = false;
    lastNetStatus = null;
    hud.setNet(null);
    menu.setNetStatus(null);
    menu.setBusy(false);
    if (s) await s.close();
  }

  function endToMenu(): void {
    running = false;
    world = null;
    groups = emptyControlGroups();
    pendingGroupJump = 0;
    pendingJumpId = 0;
    rollNextChallengeIds();
    document.body.classList.remove('map-open', 'sheet-open');
    hud.root.classList.add('hidden');
    hud.setPaused(false);
    hud.setNet(null);
    cmdBar.close();
    help.close();
    tpChart.close();
    icbmChart.close();
    void closeOnline();
    menu.setVisible(true);
    newDemo();
  }

  function updateChallengeHud(): void {
    hud.setChallenges(
      challengeList.map((c) => {
        const def = challengeById(c.id)!;
        return {
          text: def.text,
          done: c.done,
          progress: c.done ? 'Done' : `${Math.floor(c.progress)}/${def.target}`,
        };
      }),
    );
  }

  function updateChips(): void {
    const u = world && getControlled(world);
    if (!u) {
      hud.setChips([]);
      return;
    }
    const chips: string[] = [];
    if (u.godMode) chips.push('God');
    if (u.angel) chips.push('Angel');
    if (u.ghost) chips.push('Ghost');
    if (u.friendly) chips.push('Friendly');
    if (u.autoDrive) chips.push('Auto');
    if (u.cmdMagnet) chips.push('Magnet');
    if (u.fleetOn) chips.push('Fleet');
    if (u.cmdSpeed !== 1) chips.push(u.cmdSpeed + 'x');
    if (u.cmdSize !== 1) chips.push('Sz ' + u.cmdSize);
    if (u.gunsOverride) chips.push(u.gunsOverride + ' guns');
    if (world?.weather !== 'calm') chips.push(world!.weather);
    hud.setChips(chips);
  }

  function bindOrSelectGroup(slot: number, assign: boolean): void {
    if (!world || slot < 1 || slot > 9) return;
    if (assign) {
      const u = getControlled(world);
      if (!u) return;
      assignGroup(groups, slot, u.id);
      world.message = `Group ${slot} is now ${u.name}.`;
      world.messageT = 1.6;
      return;
    }
    const u = groupUnit(groups, slot, world);
    if (!u) {
      world.message = `Group ${slot} is empty.`;
      world.messageT = 1.2;
      return;
    }
    pendingGroupJump = slot;
  }

  /** Queue a jumpId to a random owned jet, or toast if none. */
  function requestJetJump(): void {
    if (!world) return;
    if (ownedJets(world, world.playerFaction).length === 0) {
      world.message = "You don't have any jets right now.";
      world.messageT = 2;
      return;
    }
    const target = pickRandomOwnedJet(world, world.playerFaction, world.controlId);
    if (!target || target.id === world.controlId) return;
    pendingJumpId = target.id;
  }

  window.addEventListener('resize', () => resizeRenderer(rc));

  window.__BWC = {
    world: () => (running ? world : demo),
    start: (d: DifficultyId = 'fleet', seed?: number, mode: GameModeId = 'standard', mapId?: string) => startGame(d, seed, mode, mapId),
    setQuality: (q) => {
      setQualityLevel(quality, q);
      clearSpriteCache();
      resizeRenderer(rc);
    },
    ready: () => !!getTerrain(),
    camera: () => cam,
    focus: (x, y, zoom) => {
      cam.x = cam.targetX = x;
      cam.y = cam.targetY = y;
      if (zoom) cam.zoom = cam.targetZoom = zoom;
      demoPickT = 1e9;
      freeCam = true;
    },
    cmd: (raw: string) => {
      const text = raw.trim().replace(/^\/+/, '');
      const [c = '', ...a] = text.toLowerCase().split(/\s+/);
      return cmdBar.onCommand?.(c, a);
    },
    /** Queue a WorldCmd on the controlled unit (local / screenshot helpers). */
    queue: (cmd) => {
      if (!world || world.phase !== 'playing') return { ok: false, message: 'No match.' };
      const u = getControlled(world);
      if (!u) return { ok: false, message: 'No unit.' };
      queueWorldCmd(u.id, cmd);
      return { ok: true, message: '' };
    },
    openCmd: () => openCommand('/'),
    openShop: () => shop.open(),
    openHelp: () => help.open(),
    openSpawn: () => openSpawnPicker('manual'),
    spawnOpen: () => spawnPick.isOpen(),
    perf: () => ({
      fps: fpsDisplay,
      frameMs: lastFrameMs,
      simMs: simMsAcc,
      renderMs: renderMsAcc,
      quality: quality.effective,
    }),
  };

  /** Chart marks on islands you can spawn at, drawn over the strategic map while picking. */
  function drawSpawnHints(): void {
    if (!world) return;
    const u = getControlled(world);
    const terrain = getTerrain();
    if (!u || !terrain) return;
    ctx.save();
    ctx.setTransform(rc.dpr, 0, 0, rc.dpr, 0, 0);
    ctx.translate(rc.w / 2, rc.h / 2);
    if (cam.rot !== 0) ctx.rotate(cam.rot);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-(cam.x + cam.shakeX / cam.zoom), -(cam.y + cam.shakeY / cam.zoom));
    const px = 1 / cam.zoom;
    ctx.lineJoin = 'round';
    for (const a of terrain.islands) {
      const t = a.t;
      const kind = spawnKindFor(world, u.faction, t);
      if (!kind) continue;
      const hover = t.id === spawnHoverId;
      // Trace the coast itself, a little offshore, so long islands keep their shape.
      ctx.save();
      ctx.translate(t.depot.x, t.depot.y);
      ctx.scale(1.16, 1.16);
      ctx.translate(-t.depot.x, -t.depot.y);
      if (kind === 'own') {
        ctx.setLineDash([]);
        ctx.lineWidth = (hover ? 3.4 : 2) * px;
        ctx.strokeStyle = hover ? '#ffe2a3' : 'rgba(240, 246, 242, 0.85)';
      } else {
        ctx.setLineDash([7 * px, 6 * px]);
        ctx.lineWidth = (hover ? 3.2 : 1.8) * px;
        ctx.strokeStyle = hover ? '#ffe2a3' : 'rgba(240, 246, 242, 0.62)';
      }
      ctx.stroke(a.path);
      ctx.restore();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  function handleEvents(w: WorldState): void {
    const me = getControlled(w);
    for (const ev of w.events) {
      const near = me ? Math.hypot(ev.x - me.x, ev.y - me.y) : 1e9;
      if (ev.type === 'fire') {
        const u = w.units.find((x) => x.id === ev.unitId);
        if (running) {
          if (ev.weapon === 3) sfx.seeker();
          else sfx.fire(u?.branch ?? 'sea');
        }
        if (u && u.id === w.controlId) addShake(cam, u.kind === 'destroyer' || u.kind === 'cruiser' ? 1.1 : 0.5);
      } else if (ev.type === 'hit') {
        if (running) sfx.hit();
        if (ev.otherId === w.controlId) addShake(cam, 3);
        else if (near < 260) addShake(cam, 0.7);
      } else if (ev.type === 'kill') {
        if (running && ev.faction === w.playerFaction) {
          hud.kills += 1;
        }
        if (near < 700) addShake(cam, near < 220 ? 5 : 2.4);
      } else if (ev.type === 'capture') {
        if (running) sfx.capture();
        clearTheaterChart();
        clearMinimapLandCache();
      } else if (ev.type === 'landgrow' || ev.type === 'landnew') {
        if (ev.territoryId != null) syncLandVisuals(w, ev.territoryId);
      } else if (ev.type === 'jump') {
        if (running) sfx.jump();
      } else if (ev.type === 'splash') {
        if (running) sfx.splash();
      }
    }

    if (running && world === w) {
      const done = tickChallenges(w, challengeTrack, challengeList, w.events);
      for (const id of done) {
        const c = challengeList.find((x) => x.id === id);
        if (c && !c.paid) {
          c.paid = true;
          const coins = payChallenge(id);
          w.message = 'Goal complete. You earned ' + coins + ' coins.';
          w.messageT = 2.5;
        }
      }
      if (frameN % 30 === 0) updateChallengeHud();
    }
  }

  function updateDemo(dt: number): void {
    if (!demo) return;
    if (demo.phase !== 'playing') {
      newDemo();
      return;
    }
    acc += dt;
    let steps = 0;
    while (acc >= DT && steps < 4) {
      stepWorld(demo, null);
      acc -= DT;
      steps++;
    }
    demoPickT -= dt;
    const cur = demo.units.find((u) => u.id === demoFocus && u.alive);
    if (!cur || demoPickT <= 0) {
      let best = -1;
      let bestU = cur ?? null;
      for (const u of demo.units) {
        if (!u.alive || u.faction === demo.playerFaction || u.branch === 'air') continue;
        let n = 0;
        for (const o of demo.units) {
          if (o.alive && o.faction !== u.faction && wrapDist(u.x, u.y, o.x, o.y) < 420) n++;
        }
        const score = n * 3 + (u.kind === 'carrier' ? 2 : 0) + Math.random();
        if (score > best && u.id !== demoFocus) {
          best = score;
          bestU = u;
        }
      }
      if (bestU) demoFocus = bestU.id;
      demoPickT = 14;
    }
    const f = demo.units.find((u) => u.id === demoFocus && u.alive);
    const z = 1.05;
    cam.targetZoom = z;
    if (f) {
      const narrow = rc.w <= 760;
      cam.targetX = f.x - (narrow ? 0 : 240 / z);
      cam.targetY = f.y + (narrow ? (rc.h * 0.38) / z : 0);
    }
    handleEvents(demo);
    updateCamera(cam, dt, quality.reducedMotion);
    renderWorld(rc, demo, { chrome: false, overlays: false });
  }

  function frame(now: number): void {
    const frameStart = performance.now();
    const rawDt = Math.min(0.05, (now - last) / 1000);
    last = now;
    frameN++;
    fpsFrames++;
    fpsT += rawDt;
    if (fpsT >= 0.5) {
      // rAF cadence (display-limited) and work budget (sim+render) for the readout.
      const rafFps = fpsFrames / fpsT;
      noteFps(quality, rafFps);
      fpsFrames = 0;
      fpsT = 0;
    }
    // Prefer work-time FPS so the readout reflects headroom (not a headless rAF cap).
    if (lastFrameMs > 0.5) {
      fpsDisplay = Math.min(120, 1000 / lastFrameMs);
      fpsEl.textContent = `${Math.round(fpsDisplay)} FPS · ${lastFrameMs.toFixed(1)}ms`;
    }

    let simMs = 0;
    let renderMs = 0;

    if (running && world) {
      if (!cmdBar.isOpen() && input.consumePause() && world.phase === 'playing') {
        if (spawnPick.isOpen()) {
          // Esc while picking just keeps the default spawn.
          closeSpawnPicker();
        } else paused = !paused;
        hud.setPaused(paused);
      }
      if (!cmdBar.isOpen() && input.consumeStrategicToggle() && !spawnPick.isOpen())
        world.strategicView = !world.strategicView;


      if (!cmdBar.isOpen()) {
        const assignSlot = input.consumeGroupAssign();
        if (assignSlot) bindOrSelectGroup(assignSlot, true);
        const selectSlot = input.consumeGroupSelect();
        if (selectSlot) bindOrSelectGroup(selectSlot, false);
        if (input.consumeJetJump()) requestJetJump();
        if (input.consumeCapture()) requestCapture();
      }

      const touch = input.touchActive || coarsePointer;
      hud.setTouch(touch);

      if (!paused && world.phase === 'playing') {
        acc += rawDt;
        let steps = 0;
        // Cap catch-up so a slow frame cannot spiral into multi-tick storms.
        const maxSteps = lastFrameMs > 28 ? 2 : 4;
        const sim0 = performance.now();
        while (acc >= DT && steps < maxSteps) {
          let cmd: UnitCommand = input.sample(cam, rc.w, rc.h, world.controlId);
          if (cmdBar.isOpen()) {
            cmd = { ...cmd, throttle: 0, steer: 0, fire: false, jumpNext: false, jumpPrev: false, jumpId: 0 };
          }
          if (hud.fireHeld && !cmdBar.isOpen()) cmd = { ...cmd, fire: true };
          if (hud.interactPending && !cmdBar.isOpen()) {
            cmd = { ...cmd, interact: true };
            hud.interactPending = false;
          }
          if (pendingJump) {
            cmd = { ...cmd, jumpNext: true };
            pendingJump = false;
          }
          if (pendingGroupJump) {
            const target = groupUnit(groups, pendingGroupJump, world);
            if (target) cmd = { ...cmd, jumpId: target.id, jumpNext: false, jumpPrev: false };
            pendingGroupJump = 0;
          }
          if (pendingJumpId) {
            cmd = { ...cmd, jumpId: pendingJumpId, jumpNext: false, jumpPrev: false };
            pendingJumpId = 0;
          }
          if (online && lastNetStatus?.phase === 'playing') {
            if (onlineHost) {
              online.hostStep(cmd);
              world = online.getWorld() ?? world;
            } else {
              online.sendInput(cmd);
              online.clientStep(DT, cmd);
              world = online.getWorld() ?? world;
            }
          } else {
            stepWorld(world, cmd);
            syncSoloLabels(world);
          }
          pruneControlGroups(groups, world);
          syncAutodriveIcbm();
          handleEvents(world);
          acc -= DT;
          steps++;
        }
        // Drop excess backlog rather than melting the next frame.
        if (acc > DT * 2) acc = DT;
        simMs = performance.now() - sim0;
      } else {
        input.sample(cam, rc.w, rc.h, world.controlId);
        pruneControlGroups(groups, world);
      }

      if (running && world.phase === 'playing' && !spawnPick.isOpen()) {
        const prev = watchedControlId
          ? world.units.find((x) => x.id === watchedControlId && x.alive)
          : null;
        const now = getControlled(world);
        const watchedUnit = watchedControlId ? world.units.find((x) => x.id === watchedControlId) : null;
        if (watchedUnit?.alive && watchedUnit.kind !== 'soldier') lastDrivenKind = watchedUnit.kind;
        if (watchedControlId && !prev && now && !now.autoDrive) {
          const lost = world.factions[world.playerFaction]?.respawnKind ?? (online && !onlineHost ? lastDrivenKind : null);
          lostKindLabel = lost ? UNIT_STATS[lost].label.toLowerCase() : '';
          openSpawnPicker('lost');
        }
        watchedControlId = now?.id ?? 0;
      } else if (spawnPick.isOpen() && world.phase !== 'playing') {
        closeSpawnPicker();
      }

      const u = getControlled(world);
      if (freeCam) {
        /* screenshot tooling holds the camera */
      } else if (world.strategicView) {
        cam.targetX = world.config.mapWidth / 2;
        cam.targetY = world.config.mapHeight / 2;
        cam.targetZoom = strategicZoom(rc.w, rc.h);
        cam.targetRot = strategicRot(rc.w, rc.h);
      } else if (u) {
        cam.targetX = u.x;
        cam.targetY = u.y;
        cam.targetZoom = tacticalZoom(rc.w, rc.h);
        cam.targetRot = 0;
      }
      updateCamera(cam, rawDt, quality.reducedMotion);
      if (frameN % 20 === 0) rc.avoid = hud.rects();
      const r0 = performance.now();
      renderWorld(rc, world, {
        aim: touch || cmdBar.isOpen() ? null : input.pointerWorld,
        chrome: true,
        overlays: true,
      });
      if (spawnPick.isOpen()) drawSpawnHints();
      renderMs = performance.now() - r0;
      hud.update(world, cam, rc.w, rc.h, groups);
      hud.setStick(input.stick, rc.h);
      if (frameN % 15 === 0) updateChips();
      if (frameN % 30 === 0 && online && lastNetStatus) {
        hud.setNet({ rttMs: lastNetStatus.rttMs, path: lastNetStatus.path });
      }
    } else if (getTerrain() && demo) {
      updateDemo(rawDt);
    } else {
      ctx.setTransform(rc.dpr, 0, 0, rc.dpr, 0, 0);
      ctx.fillStyle = '#0a2a44';
      ctx.fillRect(0, 0, rc.w, rc.h);
    }

    lastFrameMs = performance.now() - frameStart;
    simMsAcc = simMs;
    renderMsAcc = renderMs;
    requestAnimationFrame(frame);
  }

  void loadFonts().then(() => requestAnimationFrame(frame));
}

main();
