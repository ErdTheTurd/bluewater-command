import { UNIT_STATS } from '../sim/constants';
import { getControlled, summarizeFactions } from '../sim/sim';
import type { WorldState } from '../sim/types';
import type { Camera } from '../render/camera';
import type { Rect } from '../render/strategic';
import { drawMinimap, sizeMinimap } from './minimap';

export interface StickState {
  active: boolean;
  ox: number;
  oy: number;
  x: number;
  y: number;
}

export interface HudApi {
  root: HTMLElement;
  update(world: WorldState, cam: Camera, viewW: number, viewH: number): void;
  setPaused(v: boolean): void;
  setTouch(v: boolean): void;
  setStick(s: StickState, viewH: number): void;
  /** Screen rectangles currently covered by HUD panels. */
  rects(): Rect[];
  onJump: (() => void) | null;
  onMap: (() => void) | null;
  onResume: (() => void) | null;
  onMenu: (() => void) | null;
  onPause: (() => void) | null;
  /** True while touch Fire is held. */
  fireHeld: boolean;
}

const BRANCH_TAG = { sea: 'Naval', air: 'Air', land: 'Armor' } as const;
const MAX_FUEL = 45;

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
    <section class="panel" id="unit" aria-label="Active unit">
      <div class="p-head">Active unit<span class="tag" id="u-branch">Naval</span></div>
      <div class="u-body">
        <div class="u-name" id="u-name">-</div>
        <div class="u-class" id="u-class">-</div>
        <div class="stat"><label>HULL</label><div class="bar hull" id="b-hull"><i></i></div><span class="v" id="v-hull"></span></div>
        <div class="stat"><label>AMMO</label><div class="bar ammo" id="b-ammo"><i></i></div><span class="v" id="v-ammo"></span></div>
        <div class="stat" id="row-fuel"><label>FUEL</label><div class="bar fuel" id="b-fuel"><i></i></div><span class="v" id="v-fuel"></span></div>
        <div class="u-read"><span>SPD <b id="r-spd">0</b></span><span>HDG <b id="r-hdg">000</b></span><span id="r-extra"></span></div>
        <div class="u-hold"><span>HOLD <b id="h-own">0/0</b></span><span>FUNDS <b id="h-cash">0</b></span></div>
      </div>
    </section>
    <div id="toast" class="hidden"></div>
    <section class="panel" id="theater" aria-label="Theater status">
      <div class="p-head">Theater<span class="r" id="t-clock">00:00</span></div>
      <div class="t-win">
        <div class="row"><span>Hold to win</span><b id="t-need">0 / 0</b></div>
        <div class="t-track"><i id="t-fill"></i></div>
      </div>
      <div class="t-cols"><span></span><span>FACTION</span><span>SEC</span><span>UNT</span><span>FUNDS</span></div>
      <div id="t-rows"></div>
    </section>
    <section class="panel" id="mini" aria-label="Tactical map">
      <div class="p-head">Tactical<span class="r" id="m-pos">---</span></div>
      <canvas id="minimap"></canvas>
      <div class="m-keys">
        <button type="button" id="m-jump"><kbd>Tab</kbd>Unit</button>
        <button type="button" id="m-map"><kbd>M</kbd>Theater</button>
      </div>
    </section>
    <div class="panel" id="hints">
      <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>Helm</span>
      <span><kbd>Mouse</kbd>Aim</span>
      <span><kbd>Click</kbd>Fire</span>
      <span><kbd>Shift</kbd>Boost</span>
      <span><kbd>Esc</kbd>Pause</span>
    </div>
    <div id="touch" class="hidden">
      <div class="stick idle" id="stick"><div class="knob" id="knob"></div></div>
      <button type="button" class="t-btn" id="btn-pause">Pause</button>
      <button type="button" class="t-btn" id="btn-map">Map</button>
      <button type="button" class="t-btn" id="btn-jump">Unit</button>
      <button type="button" class="t-btn" id="btn-fire">Fire</button>
    </div>
    <div id="pause-sheet" class="sheet hidden">
      <div class="dialog">
        <div class="p-head">Operation</div>
        <div class="d-body">
          <h2>Paused</h2>
          <p class="sub">Simulation is held. Your forces will not move until you resume.</p>
          <button type="button" class="btn primary" id="btn-resume">Resume</button>
          <button type="button" class="btn" id="btn-menu">Abort to menu</button>
        </div>
      </div>
    </div>
    <div id="end-sheet" class="sheet hidden">
      <div class="dialog">
        <div class="p-head" id="end-head">Debrief</div>
        <div class="d-body">
          <h2 id="end-title">Theater closed</h2>
          <p class="sub" id="end-body"></p>
          <div class="stats">
            <div><small>SECTORS</small><b id="e-sec">0</b></div>
            <div><small>FORCES</small><b id="e-units">0</b></div>
            <div><small>ELAPSED</small><b id="e-time">0:00</b></div>
          </div>
          <button type="button" class="btn primary" id="btn-end-menu">Return to menu</button>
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
    spd: $(root, '#r-spd'),
    hdg: $(root, '#r-hdg'),
    extra: $(root, '#r-extra'),
    hOwn: $(root, '#h-own'),
    hCash: $(root, '#h-cash'),
    toast: $(root, '#toast'),
    clock: $(root, '#t-clock'),
    need: $(root, '#t-need'),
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
  };

  let rowCount = 0;
  let touchOn = false;
  let frameN = 0;
  let sized = '';

  const clock = (t: number): string => {
    const s = Math.floor(t);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  const api: HudApi = {
    root,
    onJump: null,
    onMap: null,
    onResume: null,
    onMenu: null,
    onPause: null,
    fireHeld: false,
    update(world, cam, viewW, viewH) {
      frameN++;
      const unit = getControlled(world);
      if (unit) {
        const st = UNIT_STATS[unit.kind];
        el.name.textContent = unit.name;
        el.cls.textContent = st.label;
        el.branch.textContent = BRANCH_TAG[unit.branch];
        setBar(el.bHull, unit.hp / unit.maxHp, 0.3);
        el.vHull.textContent = `${Math.ceil(unit.hp)}/${unit.maxHp}`;
        setBar(el.bAmmo, unit.ammo / unit.maxAmmo, 0.2);
        el.vAmmo.textContent = `${Math.floor(unit.ammo)}/${unit.maxAmmo}`;
        const air = unit.branch === 'air';
        el.rowFuel.style.display = air ? '' : 'none';
        if (air) {
          setBar(el.bFuel, unit.fuel / MAX_FUEL, 0.2);
          el.vFuel.textContent = `${Math.ceil(unit.fuel)}s`;
        }
        const spd = Math.hypot(unit.vx, unit.vy);
        el.spd.textContent = String(Math.round(spd / 2));
        const hdg = (((unit.angle * 180) / Math.PI + 90) % 360 + 360) % 360;
        el.hdg.textContent = String(Math.round(hdg) % 360).padStart(3, '0');
        el.extra.innerHTML = unit.kind === 'amphib' || unit.kind === 'carrier' ? `CARGO <b>${unit.cargo}</b>` : '';
        el.pos.textContent = `${String(Math.round(unit.x / 10)).padStart(3, '0')}.${String(Math.round(unit.y / 10)).padStart(3, '0')}`;
      } else {
        el.name.textContent = 'No unit';
        el.cls.textContent = 'All forces lost';
        setBar(el.bHull, 0, 1);
        setBar(el.bAmmo, 0, 1);
        el.vHull.textContent = '0';
        el.vAmmo.textContent = '0';
        el.rowFuel.style.display = 'none';
      }

      if (world.messageT > 0 && world.message) {
        if (el.toast.textContent !== world.message) el.toast.textContent = world.message;
        el.toast.classList.remove('hidden');
      } else {
        el.toast.classList.add('hidden');
      }

      if (frameN % 6 === 1 || rowCount === 0) {
        const rows = summarizeFactions(world).sort(
          (a, b) => b.territories - a.territories || b.units - a.units,
        );
        const need = Math.ceil(world.territories.length * world.config.winShare);
        const me = rows.find((r) => r.isPlayer)!;
        el.need.textContent = `${me.territories} / ${need}`;
        el.fill.style.width = `${Math.min(100, (me.territories / need) * 100)}%`;
        el.clock.textContent = clock(world.time);
        el.hOwn.textContent = `${me.territories}/${need}`;
        el.hCash.textContent = String(me.treasury);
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
          n.className = `t-row${r.isPlayer ? ' you' : ''}${r.alive ? '' : ' out'}`;
          n.style.setProperty('--c', r.color);
          const c = n.children;
          (c[1] as HTMLElement).textContent = r.name;
          (c[2] as HTMLElement).textContent = String(r.territories);
          (c[3] as HTMLElement).textContent = String(r.units);
          (c[4] as HTMLElement).textContent = String(r.treasury);
        });

        const end = $(root, '#end-sheet');
        if (world.phase === 'victory' || world.phase === 'defeat') {
          if (end.classList.contains('hidden')) {
            end.classList.remove('hidden');
            const won = world.phase === 'victory';
            $(root, '#end-head').textContent = won ? 'Debrief - Victory' : 'Debrief - Defeat';
            $(root, '#end-title').textContent = won ? 'Theater secured' : 'Command lost';
            $(root, '#end-body').textContent = won
              ? 'Bluewater holds the required share of the archipelago.'
              : 'Rival forces control the theater. Regroup and try another briefing.';
            $(root, '#e-sec').textContent = String(me.territories);
            $(root, '#e-units').textContent = String(me.units);
            $(root, '#e-time').textContent = clock(world.time);
          }
        } else {
          end.classList.add('hidden');
        }
      }

      const key = `${el.mini.clientWidth}x${el.mini.clientHeight}`;
      if (key !== sized) {
        sized = key;
        sizeMinimap(el.mini);
      }
      if (frameN % 2 === 0) drawMinimap(el.mini, world, { cam, w: viewW, h: viewH });
      document.body.classList.toggle('map-open', world.strategicView);
    },
    setPaused(v) {
      $(root, '#pause-sheet').classList.toggle('hidden', !v);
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
      for (const n of [el.unit, el.theater, el.miniPanel, el.hints]) {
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
  press('#btn-map', () => api.onMap?.());
  press('#btn-pause', () => api.onPause?.());
  press('#m-map', () => api.onMap?.());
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

  return api;
}
