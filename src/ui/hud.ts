import { modeHud } from '../sim/modes';
import {
  activeSupplySharesFor,
  factionColorWord,
  pendingDealOffersTo,
  pendingOffersTo,
  treatyPartners,
} from '../sim/treaties';
import {
  findNearestOwnedIsland,
  getIslandUpgrades,
  ISLAND_UPGRADES,
} from '../sim/islandUpgrades';
import { computeMatchMedals, ensureMatchStats } from '../sim/medals';
import { getFactionHiddenGoals } from '../sim/hiddenGoals';
import { LOCK_SVG, renderMedalSvg } from './medalSvg';
import { CARRIER_JET_CAP, SHIP_FUEL_MAX, UNIT_STATS } from '../sim/constants';
import { unitDisplayName } from '../sim/labels';
import type { ControlGroups } from '../sim/controlGroups';
import { tankCapFor, tanksAboard } from '../sim/embark';
import { dockTargetFor, isDocked } from '../sim/shipfuel';
import { findSeekerLock, seekerCapacity, seekersOnly } from '../sim/seekers';
import { jetFuelCap } from '../sim/veterancy';
import { getControlled, summarizeFactions } from '../sim/sim';
import { KILL_DAMAGE_PER, KILL_SPEED_PER, killBonusKills } from '../sim/powers/stats';
import type { IslandUpgradeKind, UnitState, WorldState } from '../sim/types';
import type { Camera } from '../render/camera';
import type { Rect } from '../render/strategic';
import { drawMinimap, sizeMinimap } from './minimap';

function cargoLabel(unit: UnitState, world: WorldState): string {
  if (unit.branch === 'sea' && isDocked(unit)) {
    const where =
      unit.shipDock > 0
        ? world.territories[unit.shipDock - 1]?.name ?? 'the dock'
        : world.units.find((h) => h.id === -unit.shipDock)?.name ?? 'a carrier';
    return `Docked at <b>${where}</b> · Tanks <b>${tanksAboard(world, unit.id).length}/${tankCapFor(unit.kind)}</b>`;
  }
  if (unit.kind === 'fighter' && unit.embarkedOn > 0) {
    return 'Parked on deck';
  }
  if (unit.kind === 'fighter' && unit.runwayId >= 0) {
    const pad = world.territories[unit.runwayId];
    return pad ? `Parked at <b>${pad.name}</b>` : 'Parked on runway';
  }
  if (unit.kind === 'tank' && unit.embarkedOn > 0) {
    const host = world.units.find((u) => u.id === unit.embarkedOn);
    return host ? `Aboard <b>${host.name}</b>` : 'Aboard ship';
  }
  if (unit.kind === 'carrier') {
    return `Jets <b>${unit.cargo}/${CARRIER_JET_CAP}</b>`;
  }
  if (unit.branch === 'sea') {
    const cap = tankCapFor(unit.kind);
    if (cap <= 0) return '';
    return `Tanks <b>${unit.cargo}/${cap}</b>`;
  }
  return '';
}

export interface StickState {
  active: boolean;
  ox: number;
  oy: number;
  x: number;
  y: number;
}

export interface HudApi {
  root: HTMLElement;
  update(world: WorldState, cam: Camera, viewW: number, viewH: number, groups?: ControlGroups): void;
  setPaused(v: boolean): void;
  setTouch(v: boolean): void;
  setStick(s: StickState, viewH: number): void;
  /** Screen rectangles currently covered by HUD panels. */
  rects(): Rect[];
  /** Player kills this match (ships + jets + tanks). Set from main. */
  kills: number;
  /** Clear one-shot alerts between matches. */
  resetAlerts(): void;
  onJump: (() => void) | null;
  /** Jump to a random owned jet (J). */
  onJetJump: (() => void) | null;
  /** Claim a cleared island (Shift+C). */
  onCapture: (() => void) | null;
  onMap: (() => void) | null;
  onResume: (() => void) | null;
  onMenu: (() => void) | null;
  onPause: (() => void) | null;
  /** Tap a control-group slot (1..9). */
  onGroupSelect: ((slot: number) => void) | null;
  /** Open local slash command bar. */
  onCommand: (() => void) | null;
  /** Buy an upgrade on an owned island. */
  onBuyUpgrade: ((territoryId: number, kind: IslandUpgradeKind) => void) | null;
  /** Select a specific owned island in the upgrade bar (e.g. from strategic map click). */
  selectUpgradeIsland(territoryId: number | null): void;
  /** True while touch Fire is held. */
  fireHeld: boolean;
  /** One-shot Board / land / unload from the touch key strip. */
  interactPending: boolean;
  setChips(labels: string[]): void;
  setChallenges(rows: Array<{ text: string; done: boolean; progress: string }>): void;
  /** Corner net badge: ping + direct/relay. Pass null to hide. */
  setNet(info: { rttMs: number; path: 'direct' | 'relay' | 'none' } | null): void;
}

const BRANCH_MARK: Record<UnitState['branch'], string> = {
  sea: 'S',
  air: 'A',
  land: 'T',
};

const BRANCH_TAG = { sea: 'Ship', air: 'Air', land: 'Tank' } as const;

function branchTagFor(u: UnitState): string {
  if (u.kind === 'soldier') return 'Infantry';
  return BRANCH_TAG[u.branch];
}

const RESUPPLY_LABEL: Record<UnitState['resupply'], string> = {
  none: '',
  rearming: 'Rearming',
  refueling: 'Refueling',
  repairing: 'Repairing',
};

const $ = <T extends HTMLElement>(root: ParentNode, sel: string): T => root.querySelector(sel) as T;

function setBar(el: HTMLElement, frac: number, low: number): void {
  const f = Math.max(0, Math.min(1, frac));
  el.style.setProperty('--p', f.toFixed(3));
  el.classList.toggle('low', f <= low);
}

export function mountHud(parent: HTMLElement): HudApi {
  const root = document.createElement('div');
  root.id = 'hud';
  root.className = 'hidden';
  root.innerHTML = `
    <section class="panel" id="unit" aria-label="Unit">
      <div class="p-head">Unit<span class="tag" id="u-branch">Ship</span></div>
      <div class="u-body">
        <div class="u-name" id="u-name">-</div>
        <div class="u-class" id="u-class">-</div>
        <div class="stat"><label>Hull</label><div class="bar hull" id="b-hull"><i></i></div><span class="v" id="v-hull"></span></div>
        <div class="stat"><label>Ammo</label><div class="bar ammo" id="b-ammo"><i></i></div><span class="v" id="v-ammo"></span></div>
        <div class="stat" id="row-fuel"><label>Fuel</label><div class="bar fuel" id="b-fuel"><i></i></div><span class="v" id="v-fuel"></span></div>
        <div class="u-pad hidden" id="u-pad">Rearming</div>
        <div class="u-vet hidden" id="u-vet"></div>
        <div class="u-seek hidden" id="u-seek"></div>
        <div class="u-read"><span>Speed <b id="r-spd">0</b></span><span>Hdg <b id="r-hdg">000</b></span><span id="r-extra"></span></div>
        <div class="u-kills idle" id="u-kills"><span>Kills <b id="k-n">0</b></span><span class="kb" id="k-bonus"></span></div>
        <div class="u-hold"><span>Held <b id="h-own">0/0</b></span><span>Supply <b id="h-cash">0</b></span></div>
      </div>
    </section>
    <div id="toast" class="hidden"></div>
    <section class="panel" id="theater" aria-label="Score">
      <div class="p-head">Score<span class="r" id="t-clock">00:00</span></div>
      <div class="t-win">
        <div class="row"><span id="t-win-label">Hold 37 of 61</span><b id="t-need">0 / 0</b></div>
        <div class="t-track"><i id="t-fill"></i></div>
      </div>
      <div class="t-cols"><span></span><span>Navy</span><span>Held</span><span>Units</span><span>Supply</span></div>
      <div id="t-rows"></div>
    </section>
    <section class="panel" id="mini" aria-label="Map">
      <div class="p-head"><span id="m-title">Map</span><span class="r" id="m-pos">---</span></div>
      <canvas id="minimap"></canvas>
      <div class="m-keys">
        <button type="button" id="m-jump"><kbd>Tab</kbd>Next</button>
        <button type="button" id="m-jet"><kbd>J</kbd>Jet</button>
        <button type="button" id="m-interact"><kbd>E</kbd>Board</button>
        <button type="button" id="m-capture"><kbd>Shift+C</kbd>Claim</button>
        <button type="button" id="m-map"><kbd>M</kbd>Map</button>
      </div>
    </section>
    <div id="groups" class="panel" aria-label="Groups">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9]
        .map(
          (n) =>
            `<button type="button" class="g-slot empty" data-slot="${n}" aria-label="Group ${n}"><b>${n}</b><i>·</i></button>`,
        )
        .join('')}
    </div>
    <div id="power-chips" aria-live="polite"></div>
    <div id="challenge-panel" class="panel" aria-label="Secret Orders">
      <div class="p-head">Secret Orders<span class="r secret-tag">${LOCK_SVG} Private</span></div>
      <div id="ch-rows"></div>
    </div>
    <div id="upgrade-bar" class="panel hidden" aria-label="Island Upgrades">
      <div class="p-head"><span id="ub-name">Island Upgrades</span><span class="r" id="ub-sub">Supply</span></div>
      <div class="ub-btns">
        <button type="button" class="ub-btn" data-up="battery"><b>Coastal Battery</b><span>140</span></button>
        <button type="button" class="ub-btn" data-up="repairDock"><b>Repair Dock</b><span>120</span></button>
        <button type="button" class="ub-btn" data-up="radar"><b>Radar Tower</b><span>100</span></button>
      </div>
    </div>
    <div class="panel" id="hints">
      <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>Helm</span>
      <span><kbd>Mouse</kbd>Aim</span>
      <span><kbd>/</kbd>Cmd</span>
      <span><kbd>E</kbd>Board</span>
      <span><kbd>F</kbd>Heat seeker</span>
      <span><kbd>J</kbd>Jet</span>
      <span><kbd>Shift</kbd><kbd>C</kbd>Claim</span>
      <span><kbd>/</kbd><kbd>spawn</kbd>Spawn map</span>
      <span><kbd>1-9</kbd>Group</span>
      <span><kbd>Ctrl</kbd><kbd>#</kbd>Bind</span>
      <span><kbd>Esc</kbd>Pause</span>
    </div>
    <div id="treaty-prompt" class="hidden" aria-live="polite"></div>
    <div id="capture-prompt" class="hidden" aria-live="polite">This island is clear. Press Shift+C to claim it.</div>
    <div id="dock-prompt" class="hidden" aria-live="polite"></div>
    <div id="net-badge" class="hidden" aria-live="polite"><span id="net-path">…</span><span id="net-rtt"></span></div>
    <button type="button" class="hud-cmd-btn" id="btn-cmd" aria-label="Command">/</button>
    <div id="touch" class="hidden">
      <div class="stick idle" id="stick"><div class="knob" id="knob"></div></div>
      <button type="button" class="t-btn" id="btn-pause">Pause</button>
      <button type="button" class="t-btn" id="btn-map">Map</button>
      <button type="button" class="t-btn" id="btn-jump">Next</button>
      <button type="button" class="t-btn" id="btn-fire">Fire</button>
    </div>
    <div id="pause-sheet" class="sheet hidden">
      <div class="dialog">
        <div class="p-head">Paused</div>
        <div class="d-body">
          <h2>Paused</h2>
          <p class="sub">The match is paused.</p>
          <button type="button" class="btn primary" id="btn-resume">Resume</button>
          <button type="button" class="btn" id="btn-menu">Quit</button>
        </div>
      </div>
    </div>
    <div id="end-sheet" class="sheet hidden">
      <div class="dialog end-dialog">
        <div class="p-head" id="end-head">Result</div>
        <div class="d-body">
          <h2 id="end-title">Over</h2>
          <p class="sub" id="end-body"></p>
          <div class="stats">
            <div><small>Held</small><b id="e-sec">0</b></div>
            <div><small>Units</small><b id="e-units">0</b></div>
            <div><small>Time</small><b id="e-time">0:00</b></div>
          </div>
          <div id="end-medals" class="end-medals"></div>
          <div id="end-extra-stats" class="end-extra-stats"></div>
          <button type="button" class="btn primary" id="btn-end-menu">Menu</button>
        </div>
      </div>
    </div>
  `;
  parent.appendChild(root);

  const el = {
    name: $(root, '#u-name'),
    cls: $(root, '#u-class'),
    branch: $(root, '#u-branch'),
    bHull: $(root, '#b-hull'),
    vHull: $(root, '#v-hull'),
    bAmmo: $(root, '#b-ammo'),
    vAmmo: $(root, '#v-ammo'),
    rowFuel: $(root, '#row-fuel'),
    bFuel: $(root, '#b-fuel'),
    vFuel: $(root, '#v-fuel'),
    pad: $(root, '#u-pad'),
    vet: $(root, '#u-vet'),
    seek: $(root, '#u-seek'),
    spd: $(root, '#r-spd'),
    hdg: $(root, '#r-hdg'),
    extra: $(root, '#r-extra'),
    hOwn: $(root, '#h-own'),
    killsRow: $(root, '#u-kills'),
    kN: $(root, '#k-n'),
    kBonus: $(root, '#k-bonus'),
    hCash: $(root, '#h-cash'),
    toast: $(root, '#toast'),
    mTitle: $(root, '#m-title'),
    clock: $(root, '#t-clock'),
    need: $(root, '#t-need'),
    winLabel: $(root, '#t-win-label'),
    fill: $(root, '#t-fill'),
    rows: $(root, '#t-rows'),
    mini: $(root, '#minimap') as HTMLCanvasElement,
    pos: $(root, '#m-pos'),
    stick: $(root, '#stick'),
    knob: $(root, '#knob'),
    touch: $(root, '#touch'),
    unit: $(root, '#unit'),
    theater: $(root, '#theater'),
    miniPanel: $(root, '#mini'),
    hints: $(root, '#hints'),
    capturePrompt: $(root, '#capture-prompt'),
    dockPrompt: $(root, '#dock-prompt'),
    groups: $(root, '#groups'),
    chips: $(root, '#power-chips'),
    chRows: $(root, '#ch-rows'),
    challenges: $(root, '#challenge-panel'),
    upgradeBar: $(root, '#upgrade-bar'),
    ubName: $(root, '#ub-name'),
    ubSub: $(root, '#ub-sub'),
    netBadge: $(root, '#net-badge'),
    netPath: $(root, '#net-path'),
    netRtt: $(root, '#net-rtt'),
  };

  const groupSlots = Array.from(root.querySelectorAll('.g-slot')) as HTMLButtonElement[];
  const upgradeBtns = Array.from(root.querySelectorAll('.ub-btn')) as HTMLButtonElement[];
  let selectedUpgradeTid: number | null = null;
  let activeUpgradeTid = -1;
  let lastHiddenSig = '';

  let rowCount = 0;
  let touchOn = false;
  let frameN = 0;
  let sized = '';
  let hullAlertId = -1;
  let fuelAlertId = -1;
  let localAlert = '';
  let localAlertT = 0;

  const clock = (t: number): string => {
    const s = Math.floor(t);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  const api: HudApi = {
    root,
    kills: 0,
    resetAlerts() {
      hullAlertId = -1;
      fuelAlertId = -1;
      localAlert = '';
      localAlertT = 0;
    },
    onJump: null,
    onJetJump: null,
    onCapture: null,
    onMap: null,
    onResume: null,
    onMenu: null,
    onPause: null,
    onGroupSelect: null,
    onCommand: null,
    onBuyUpgrade: null,
    selectUpgradeIsland(tid) {
      selectedUpgradeTid = tid;
    },
    fireHeld: false,
    interactPending: false,
    setChips(labels) {
      el.chips.innerHTML = labels.map((l) => `<span>${l}</span>`).join('');
    },
    setChallenges(_rows) {
      // Hidden side goals drive #challenge-panel live inside update().
    },
    setNet(info) {
      if (!info || info.path === 'none') {
        el.netBadge.classList.add('hidden');
        return;
      }
      el.netBadge.classList.remove('hidden');
      el.netPath.textContent = info.path === 'direct' ? 'Direct' : 'Relay';
      el.netRtt.textContent = info.rttMs > 0 ? `${Math.round(info.rttMs)} ms` : '';
    },
    update(world, cam, viewW, viewH, groups) {
      frameN++;
      const unit = getControlled(world);
      if (unit) {
        const st = UNIT_STATS[unit.kind];
        el.name.textContent = unitDisplayName(world, unit);
        el.cls.textContent = `${unit.name}-class ${st.label.toLowerCase()}`;
        el.branch.textContent = branchTagFor(unit);
        const hullFrac = unit.hp / unit.maxHp;
        setBar(el.bHull, hullFrac, 0.3);
        el.vHull.textContent = `${Math.ceil(unit.hp)}/${unit.maxHp}`;
        setBar(el.bAmmo, unit.ammo / unit.maxAmmo, 0.2);
        el.vAmmo.textContent = `${Math.floor(unit.ammo)}/${unit.maxAmmo}`;
        const air = unit.branch === 'air';
        const sea = unit.branch === 'sea';
        el.rowFuel.style.display = air || sea ? '' : 'none';
        if (sea) {
          setBar(el.bFuel, unit.fuel / SHIP_FUEL_MAX, 0.2);
          const secs = Math.ceil(unit.fuel);
          el.vFuel.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
          if (unit.fuel < 60 && fuelAlertId !== unit.id) {
            fuelAlertId = unit.id;
            localAlert =
              unit.fuel <= 0
                ? 'You are out of fuel. Dock somewhere friendly and press E to refuel.'
                : 'You are running low on fuel.';
            localAlertT = 2.8;
          }
        } else if (air) {
          setBar(el.bFuel, unit.fuel / jetFuelCap(unit), 0.2);
          el.vFuel.textContent = `${Math.ceil(unit.fuel)}s`;
          if (unit.fuel < 8 && fuelAlertId !== unit.id) {
            fuelAlertId = unit.id;
            localAlert = "You're almost out of fuel.";
            localAlertT = 2.8;
          }
        }
        const padLabel = RESUPPLY_LABEL[unit.resupply];
        el.pad.textContent = padLabel;
        el.pad.classList.toggle('hidden', !padLabel);
        const vet = unit.kind === 'fighter' ? unit.vetLevel || 0 : 0;
        el.vet.classList.toggle('hidden', vet <= 0);
        if (vet > 0) {
          const txt = `Upgrade level ${vet}`;
          if (el.vet.textContent !== txt) el.vet.textContent = txt;
        }
        const isJet = unit.kind === 'fighter';
        el.seek.classList.toggle('hidden', !isJet);
        if (isJet) {
          const cap = seekerCapacity(unit);
          const lock = unit.embarkedOn > 0 || unit.runwayId >= 0 ? null : findSeekerLock(world, unit);
          const txt = `Heat seekers ${Math.floor(unit.seekers || 0)}/${cap}${seekersOnly(unit) ? ', and that is all this jet carries now' : ''}. ${
            lock ? `Locked onto ${lock.name}.` : 'No lock yet, so point your nose at a target.'
          } Press F to launch.`;
          if (el.seek.textContent !== txt) el.seek.textContent = txt;
          el.seek.classList.toggle('locked', !!lock);
        }
        if (hullFrac > 0 && hullFrac <= 0.3 && hullAlertId !== unit.id) {
          hullAlertId = unit.id;
          localAlert =
            unit.branch === 'sea'
              ? 'Your hull is badly damaged.'
              : unit.branch === 'air'
                ? 'Your jet is badly damaged.'
                : 'Your tank is badly damaged.';
          localAlertT = 2.8;
        }
        const spd = Math.hypot(unit.vx, unit.vy);
        el.spd.textContent = String(Math.round(spd / 2));
        const hdg = (((unit.angle * 180) / Math.PI + 90) % 360 + 360) % 360;
        el.hdg.textContent = String(Math.round(hdg) % 360).padStart(3, '0');
        el.extra.innerHTML = cargoLabel(unit, world);
        const kn = unit.kills | 0;
        const kb = killBonusKills(unit);
        el.kN.textContent = String(kn);
        el.killsRow.classList.toggle('idle', kb === 0);
        el.kBonus.textContent =
          kb > 0
            ? `+${Math.round(kb * KILL_SPEED_PER * 100)}% speed, +${Math.round(kb * KILL_DAMAGE_PER * 100)}% damage`
            : 'No bonus yet';
        el.pos.textContent = `${String(Math.round(unit.x / 10)).padStart(3, '0')}.${String(Math.round(unit.y / 10)).padStart(3, '0')}`;
      } else {
        el.name.textContent = 'None';
        el.cls.textContent = 'You have no units left.';
        setBar(el.bHull, 0, 1);
        setBar(el.bAmmo, 0, 1);
        el.vHull.textContent = '0';
        el.vAmmo.textContent = '0';
        el.rowFuel.style.display = 'none';
        el.pad.classList.add('hidden');
        el.kN.textContent = '0';
        el.kBonus.textContent = '';
      }

      if (localAlertT > 0) {
        localAlertT -= 1 / 60;
        if (el.toast.textContent !== localAlert) el.toast.textContent = localAlert;
        el.toast.classList.remove('hidden');
        el.toast.classList.add('urgent');
      } else if (world.messageT > 0 && world.message) {
        el.toast.classList.remove('urgent');
        if (el.toast.textContent !== world.message) el.toast.textContent = world.message;
        el.toast.classList.remove('hidden');
      } else {
        el.toast.classList.remove('urgent');
        el.toast.classList.add('hidden');
      }

      if (frameN % 15 === 0) {
        const mapLabel = world.config.mapName || 'Map';
        if (el.mTitle.textContent !== mapLabel) el.mTitle.textContent = mapLabel;
      }

      if (frameN % 6 === 1 || rowCount === 0) {
        const rows = summarizeFactions(world).sort(
          (a, b) => b.territories - a.territories || b.units - a.units,
        );
        const total = world.territories.length;
        const need = Math.ceil(total * world.config.winShare);
        const me = rows.find((r) => r.id === world.playerFaction) ?? rows.find((r) => r.isPlayer)!;
        const mh = modeHud(world, me.id);
        if (mh) {
          el.winLabel.textContent = mh.label;
          el.need.textContent = mh.value;
          el.fill.style.width = `${Math.min(100, Math.max(0, mh.frac) * 100)}%`;
        } else {
          el.winLabel.textContent = `Hold ${need} of ${total}`;
          el.need.textContent = `${me.territories} / ${need}`;
          el.fill.style.width = `${Math.min(100, (me.territories / need) * 100)}%`;
        }
        updateTreatyPrompt(root, world);
        // Update private Secret Orders (Hidden Side Goals) dossier for the local player's navy.
        const hidden = getFactionHiddenGoals(world, world.playerFaction);
        const hSig = hidden.map((g) => `${g.id}:${g.progress}:${g.done ? 1 : 0}`).join('|');
        if (hSig !== lastHiddenSig) {
          lastHiddenSig = hSig;
          el.challenges.classList.toggle('hidden', hidden.length === 0);
          el.chRows.innerHTML = hidden
            .map((g) => {
              const pct = Math.max(0, Math.min(100, Math.round((g.progress / Math.max(1, g.target)) * 100)));
              const progText = g.done ? 'Done' : `${g.progress}/${g.target}`;
              return `<div class="hg-item${g.done ? ' done' : ''}">
                <div class="hg-top">
                  <span class="hg-title">${g.title}</span>
                  <span class="hg-prog">${progText}</span>
                </div>
                <div class="hg-detail">${g.detail}</div>
                <div class="hg-bar"><i style="width:${pct}%"></i></div>
                <div class="hg-reward">+${g.coins} coins · ${g.rewardLabel}</div>
              </div>`;
            })
            .join('');
        }

        // Update quick Island Upgrade Bar when near an owned island or when one is clicked on the strategic map.
        const myTreasury = world.factions[world.playerFaction]?.treasury ?? 0;
        let showTid = -1;
        if (
          selectedUpgradeTid !== null &&
          world.ownership[selectedUpgradeTid] === world.playerFaction
        ) {
          showTid = selectedUpgradeTid;
        } else if (unit && world.phase === 'playing') {
          showTid = findNearestOwnedIsland(world, world.playerFaction, unit.x, unit.y, 290);
        }
        activeUpgradeTid = showTid;
        if (showTid >= 0 && world.phase === 'playing') {
          const terr = world.territories[showTid]!;
          const up = getIslandUpgrades(world, showTid);
          el.upgradeBar.classList.remove('hidden');
          el.ubName.textContent = `Upgrade ${terr.name}`;
          el.ubSub.textContent = `${Math.floor(myTreasury)} supply`;
          for (const btn of upgradeBtns) {
            const k = btn.dataset.up as IslandUpgradeKind;
            const def = ISLAND_UPGRADES[k];
            const owned = up[k];
            const canAfford = myTreasury >= def.cost;
            btn.classList.toggle('built', owned);
            btn.disabled = owned || !canAfford;
            const span = btn.querySelector('span');
            if (span) span.textContent = owned ? 'Built' : String(def.cost);
          }
        } else {
          el.upgradeBar.classList.add('hidden');
        }
        el.clock.textContent = clock(world.time);
        el.hOwn.textContent = `${me.territories}/${need}`;
        el.hCash.textContent = String(me.treasury);
        const canClaim = world.capturePromptId >= 0;
        el.capturePrompt.classList.toggle('hidden', !canClaim);
        if (canClaim) {
          const nm = world.territories[world.capturePromptId]?.name ?? 'this island';
          el.capturePrompt.textContent = `${nm} is clear. Press Shift+C to claim it.`;
        }
        let dockText = '';
        if (unit && unit.branch === 'sea') {
          if (isDocked(unit)) {
            dockText =
              tanksAboard(world, unit.id).length > 0
                ? 'You are docked. Press E to unload a tank, or throttle up to undock with your tanks aboard.'
                : 'You are docked and being serviced. Throttle up or press E to undock.';
          } else {
            const target = dockTargetFor(world, unit);
            if (target) dockText = `You are close to ${target.name}. Press E to dock and refuel.`;
          }
        } else if (unit && unit.kind === 'tank' && unit.embarkedOn <= 0) {
          const ship = world.units.find(
            (sh) =>
              sh.alive &&
              sh.branch === 'sea' &&
              isDocked(sh) &&
              sh.faction === unit.faction &&
              Math.hypot(sh.x - unit.x, sh.y - unit.y) < 260,
          );
          if (ship) dockText = `Drive up to ${ship.name} at the dock to load aboard.`;
        }
        el.dockPrompt.classList.toggle('hidden', !dockText || world.capturePromptId >= 0);
        if (el.dockPrompt.textContent !== dockText) el.dockPrompt.textContent = dockText;
        if (rowCount !== rows.length) {
          el.rows.innerHTML = rows
            .map(
              () =>
                `<div class="t-row"><i></i><span class="n"></span><span class="m"></span><span class="m d"></span><span class="m"></span></div>`,
            )
            .join('');
          rowCount = rows.length;
        }
        const nodes = el.rows.children;
        rows.forEach((r, i) => {
          const n = nodes[i] as HTMLElement;
          n.className = `t-row${r.id === world.playerFaction ? ' you' : ''}${r.alive ? '' : ' out'}`;
          n.style.setProperty('--c', r.color);
          const c = n.children;
          const partners = treatyPartners(world, r.id);
          const chip = c[0] as HTMLElement;
          if (partners.length) {
            const cols = [r.color, ...partners.map((p) => world.factions[p]?.color ?? r.color)];
            chip.style.background = checkerCss(cols);
          } else {
            chip.style.background = '';
          }
          (c[1] as HTMLElement).textContent = r.name;
          (c[2] as HTMLElement).textContent = String(r.territories);
          (c[3] as HTMLElement).textContent = String(r.units);
          (c[4] as HTMLElement).textContent = String(r.treasury);
        });

        const end = $(root, '#end-sheet');
        if (world.phase === 'victory' || world.phase === 'defeat') {
          if (end.classList.contains('hidden')) {
            end.classList.remove('hidden');
            document.body.classList.add('sheet-open');
            const won = world.phase === 'victory';
            const kills = api.kills;
            const foe = rows.find((r) => r.id === world.winner)?.name ?? 'Them';
            $(root, '#end-head').textContent = won ? 'Win' : 'Loss';
            $(root, '#end-title').textContent = won ? 'You win' : 'Defeat';
            const modeMsg = world.config.mode && world.config.mode !== 'standard' ? world.message : '';
            $(root, '#end-body').textContent = modeMsg
              ? modeMsg
              : won
              ? kills > 0
                ? `You control enough of the map to win. You sank ${kills}.`
                : 'You control enough of the map to win.'
              : me.units === 0
                ? 'You lost your last unit.'
                : `${foe} took control of the map.`;
            $(root, '#e-sec').textContent = String(me.territories);
            $(root, '#e-units').textContent = String(me.units);
            $(root, '#e-time').textContent = clock(world.time);

            // Render end-of-match medals and match statistics.
            const medals = computeMatchMedals(world);
            const medalsEl = $(root, '#end-medals');
            if (medals.length > 0) {
              medalsEl.innerHTML =
                '<div class="end-sec-head">Match Medals</div><div class="medal-grid">' +
                medals
                  .map(
                    (m) => `<div class="medal-card${m.isPlayer ? ' mine' : ''}">
                      ${renderMedalSvg(m.icon, m.tier)}
                      <div class="medal-info">
                        <div class="medal-name">${m.name}</div>
                        <div class="medal-who"><i style="background:${m.factionColor}"></i>${m.factionName} · <b>${m.valueLabel}</b></div>
                        <div class="medal-desc">${m.detail}</div>
                      </div>
                    </div>`,
                  )
                  .join('') +
                '</div>';
            } else {
              medalsEl.innerHTML = '';
            }

            const myStats = ensureMatchStats(world)[world.playerFaction];
            const extraEl = $(root, '#end-extra-stats');
            if (myStats) {
              const tSec = Math.round(myStats.longestTreatySec);
              const tFmt = tSec >= 60 ? `${Math.floor(tSec / 60)}m ${tSec % 60}s` : `${tSec}s`;
              extraEl.innerHTML = `<div class="end-sec-head">Your Match Stats</div>
                <div class="extra-grid">
                  <div><small>Islands Claimed</small><b>${myStats.islandsClaimed}</b></div>
                  <div><small>Units Destroyed</small><b>${myStats.unitsDestroyed}</b></div>
                  <div><small>Supply Drops</small><b>${myStats.supplyDropsCollected}</b></div>
                  <div><small>Upgrades Built</small><b>${myStats.upgradesBuilt}</b></div>
                  <div><small>Pirates Sunk</small><b>${myStats.piratesSunk}</b></div>
                  <div><small>Secret Goals</small><b>${myStats.hiddenGoalsDone}</b></div>
                  <div><small>Longest Treaty</small><b>${tFmt}</b></div>
                  <div><small>Treaty Deals</small><b>${myStats.treatyDealsMade}</b></div>
                </div>`;
            }
          }
        } else if (!end.classList.contains('hidden')) {
          end.classList.add('hidden');
          if ($(root, '#pause-sheet').classList.contains('hidden')) {
            document.body.classList.remove('sheet-open');
          }
        }
      }

      const key = `${el.mini.clientWidth}x${el.mini.clientHeight}`;
      if (key !== sized) {
        sized = key;
        sizeMinimap(el.mini);
      }
      if (frameN % 3 === 0) drawMinimap(el.mini, world, { cam, w: viewW, h: viewH });
      document.body.classList.toggle('map-open', world.strategicView);

      if (groups) {
        for (let s = 1; s <= 9; s++) {
          const btn = groupSlots[s - 1]!;
          const id = groups[s] ?? 0;
          const u = id
            ? world.units.find((x) => x.id === id && x.alive && x.faction === world.playerFaction)
            : null;
          const empty = !u;
          btn.classList.toggle('empty', empty);
          btn.classList.toggle('on', !!u && u.id === world.controlId);
          btn.disabled = empty;
          const mark = btn.querySelector('i')!;
          mark.textContent = u ? BRANCH_MARK[u.branch] : '·';
          mark.className = u ? u.branch : '';
        }
      }
    },
    setPaused(v) {
      $(root, '#pause-sheet').classList.toggle('hidden', !v);
      if (v) document.body.classList.add('sheet-open');
      else if ($(root, '#end-sheet').classList.contains('hidden')) {
        document.body.classList.remove('sheet-open');
      }
    },
    setTouch(v) {
      if (v === touchOn) return;
      touchOn = v;
      el.touch.classList.toggle('hidden', !v);
      el.hints.classList.toggle('hidden', v);
      $(root, '.m-keys').classList.toggle('hidden', v);
    },
    setStick(s, viewH) {
      if (!touchOn) return;
      const idle = !s.active;
      el.stick.classList.toggle('idle', idle);
      const x = idle ? 92 : s.ox;
      const y = idle ? viewH - 108 : s.oy;
      el.stick.style.left = `${x}px`;
      el.stick.style.top = `${y}px`;
      el.knob.style.transform = idle ? '' : `translate(${s.x}px, ${s.y}px)`;
    },
    rects() {
      const out: Rect[] = [];
      for (const n of [el.unit, el.theater, el.miniPanel, el.hints, el.groups, el.challenges]) {
        const r = n.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        out.push({ x: r.left - 6, y: r.top - 6, w: r.width + 12, h: r.height + 12 });
      }
      return out;
    },
  };

  const press = (id: string, fn: () => void) => $(root, id).addEventListener('click', fn);
  press('#btn-jump', () => api.onJump?.());
  press('#m-jump', () => api.onJump?.());
  press('#m-jet', () => api.onJetJump?.());
  press('#m-capture', () => api.onCapture?.());
  press('#m-interact', () => {
    api.interactPending = true;
  });
  press('#btn-map', () => api.onMap?.());
  press('#m-map', () => api.onMap?.());
  press('#btn-pause', () => api.onPause?.());
  const fireBtn = $(root, '#btn-fire');
  fireBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    api.fireHeld = true;
  });
  const release = () => {
    api.fireHeld = false;
  };
  fireBtn.addEventListener('pointerup', release);
  fireBtn.addEventListener('pointerleave', release);
  fireBtn.addEventListener('pointercancel', release);
  press('#btn-resume', () => api.onResume?.());
  press('#btn-menu', () => api.onMenu?.());
  press('#btn-end-menu', () => api.onMenu?.());
  press('#btn-cmd', () => api.onCommand?.());
  for (const btn of upgradeBtns) {
    btn.addEventListener('click', () => {
      if (activeUpgradeTid < 0 || btn.disabled) return;
      const k = btn.dataset.up as IslandUpgradeKind;
      api.onBuyUpgrade?.(activeUpgradeTid, k);
    });
  }
  el.groups.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-slot]') as HTMLButtonElement | null;
    if (!btn || btn.disabled) return;
    const slot = Number(btn.dataset.slot);
    if (slot >= 1 && slot <= 9) api.onGroupSelect?.(slot);
  });

  return api;
}

function checkerCss(cols: string[]): string {
  const a = cols[0]!;
  const b = cols[1] ?? a;
  return `repeating-conic-gradient(${a} 0% 25%, ${b} 0% 50%) 0 0 / 6px 6px`;
}

function updateTreatyPrompt(root: HTMLElement, world: WorldState): void {
  const el = root.querySelector('#treaty-prompt') as HTMLElement | null;
  if (!el) return;
  if (world.phase !== 'playing') {
    el.classList.add('hidden');
    return;
  }
  const offers = pendingOffersTo(world, world.playerFaction);
  if (offers.length) {
    const from = offers[0]!;
    const nm = world.factions[from]?.name ?? 'Another navy';
    const color = factionColorWord(from);
    const text = `${nm} offered you a treaty. Type /accept ${color} to agree, or /decline ${color} to say no.`;
    if (el.textContent !== text) el.textContent = text;
    el.classList.remove('hidden');
    return;
  }
  const deals = pendingDealOffersTo(world, world.playerFaction);
  if (deals.length) {
    const d = deals[0]!;
    const nm = world.factions[d.from]?.name ?? 'Another navy';
    const color = factionColorWord(d.from);
    let text = '';
    if (d.kind === 'shareSupply') {
      text = `${nm} offered to share ${d.percent ?? 20}% of supply income. Type /acceptdeal ${color} or /declinedeal ${color}.`;
    } else {
      const giveName = d.giveTerritoryId !== undefined ? world.territories[d.giveTerritoryId]?.name ?? 'an island' : 'an island';
      const wantName = d.wantTerritoryId !== undefined && d.wantTerritoryId >= 0 ? world.territories[d.wantTerritoryId]?.name : null;
      text = wantName
        ? `${nm} offered to trade ${giveName} for your ${wantName}. Type /acceptdeal ${color} or /declinedeal ${color}.`
        : `${nm} offered to hand over ${giveName}. Type /acceptdeal ${color} or /declinedeal ${color}.`;
    }
    if (el.textContent !== text) el.textContent = text;
    el.classList.remove('hidden');
    return;
  }
  const shares = activeSupplySharesFor(world, world.playerFaction);
  if (shares.length && world.strategicView) {
    const parts = shares.map((s) => `${s.percent}% with ${world.factions[s.to]?.name ?? 'ally'}`);
    const text = `Active supply sharing: ${parts.join(', ')}.`;
    if (el.textContent !== text) el.textContent = text;
    el.classList.remove('hidden');
    return;
  }
  el.classList.add('hidden');
}
