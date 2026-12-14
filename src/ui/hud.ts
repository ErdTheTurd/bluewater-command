import { UNIT_STATS } from '../sim/constants';
import { getControlled, summarizeFactions, territoryShare } from '../sim/sim';
import type { WorldState } from '../sim/types';
import { MAP_H, MAP_W } from '../sim/constants';

export interface HudApi {
  root: HTMLElement;
  update(world: WorldState): void;
  setPaused(v: boolean): void;
  setTouch(v: boolean): void;
  onJump: (() => void) | null;
  onMap: (() => void) | null;
  onFire: (() => void) | null;
  onResume: (() => void) | null;
  onMenu: (() => void) | null;
  /** True while touch Fire is held. */
  fireHeld: boolean;
}

export function mountHud(parent: HTMLElement): HudApi {
  const root = document.createElement('div');
  root.id = 'hud';
  root.className = 'hidden';
  root.innerHTML = `
    <div class="hud-top">
      <div class="hud-plate" id="hud-unit">
        <div class="hud-kicker">ACTIVE UNIT</div>
        <div class="hud-title" id="unit-name">—</div>
        <div class="hud-meta" id="unit-meta">—</div>
        <div class="bar"><div class="bar-fill" id="hp-fill"></div></div>
      </div>
      <div class="hud-plate hud-center" id="hud-msg"></div>
      <div class="hud-plate" id="hud-intel">
        <div class="hud-kicker">THEATER</div>
        <div id="faction-list"></div>
      </div>
    </div>
    <canvas id="minimap" width="180" height="120" aria-label="Minimap"></canvas>
    <div class="hud-bottom">
      <div class="hud-plate hud-hints" id="hud-hints">
        WASD helm · Aim mouse · Fire click/space · Tab jump · M map
      </div>
      <div class="hud-touch hidden" id="hud-touch">
        <button type="button" class="touch-btn" id="btn-jump">Jump</button>
        <button type="button" class="touch-btn" id="btn-map">Map</button>
        <button type="button" class="touch-btn" id="btn-fire">Fire</button>
      </div>
    </div>
    <div id="pause-sheet" class="sheet hidden">
      <div class="sheet-inner narrow">
        <h2>Paused</h2>
        <p class="lede">Briefing held. Resume when ready.</p>
        <button type="button" class="primary" id="btn-resume">Resume</button>
        <button type="button" class="ghost" id="btn-menu">Return to Chart</button>
      </div>
    </div>
    <div id="end-sheet" class="sheet hidden">
      <div class="sheet-inner narrow">
        <h2 id="end-title">Theater Closed</h2>
        <p class="lede" id="end-body"></p>
        <button type="button" class="primary" id="btn-end-menu">Return to Chart</button>
      </div>
    </div>
  `;
  parent.appendChild(root);

  const api: HudApi = {
    root,
    onJump: null,
    onMap: null,
    onFire: null,
    fireHeld: false,
    onResume: null,
    onMenu: null,
    update(world) {
      const unit = getControlled(world);
      const nameEl = root.querySelector('#unit-name')!;
      const metaEl = root.querySelector('#unit-meta')!;
      const hp = root.querySelector('#hp-fill') as HTMLElement;
      if (unit) {
        const st = UNIT_STATS[unit.kind];
        nameEl.textContent = unit.name;
        metaEl.textContent = `${st.label} · ${unit.branch.toUpperCase()}${
          unit.kind === 'fighter' ? ` · fuel ${Math.ceil(unit.fuel)}s` : ''
        }`;
        hp.style.width = `${Math.max(0, (unit.hp / unit.maxHp) * 100)}%`;
      } else {
        nameEl.textContent = 'No unit';
        metaEl.textContent = 'All forces lost';
        hp.style.width = '0%';
      }

      const msg = root.querySelector('#hud-msg')!;
      if (world.messageT > 0 && world.message) {
        msg.textContent = world.message;
        msg.classList.remove('hidden');
      } else {
        msg.classList.add('hidden');
      }

      const list = root.querySelector('#faction-list')!;
      const rows = summarizeFactions(world);
      const need = Math.ceil(world.territories.length * world.config.winShare);
      list.innerHTML = rows
        .map((f) => {
          const pct = Math.round(territoryShare(world, f.id) * 100);
          return `<div class="fac-row${f.isPlayer ? ' you' : ''}" style="--fac:${f.color}">
            <span class="fac-swatch"></span>
            <span class="fac-name">${f.name}</span>
            <span class="fac-stat">${f.territories}/${need} · ${pct}%</span>
            <span class="fac-stat dim">${f.units}u · $${f.treasury}</span>
          </div>`;
        })
        .join('');

      drawMinimap(root.querySelector('#minimap') as HTMLCanvasElement, world);

      // End state
      const end = root.querySelector('#end-sheet')!;
      if (world.phase === 'victory' || world.phase === 'defeat') {
        end.classList.remove('hidden');
        root.querySelector('#end-title')!.textContent =
          world.phase === 'victory' ? 'Theater Secured' : 'Command Lost';
        root.querySelector('#end-body')!.textContent =
          world.phase === 'victory'
            ? 'Bluewater holds the required share of the archipelago.'
            : 'Rival forces control the theater. Regroup and try another briefing.';
      } else {
        end.classList.add('hidden');
      }
    },
    setPaused(v) {
      root.querySelector('#pause-sheet')!.classList.toggle('hidden', !v);
    },
    setTouch(v) {
      root.querySelector('#hud-touch')!.classList.toggle('hidden', !v);
      root.querySelector('#hud-hints')!.classList.toggle('hidden', v);
    },
  };

  root.querySelector('#btn-jump')!.addEventListener('click', () => api.onJump?.());
  root.querySelector('#btn-map')!.addEventListener('click', () => api.onMap?.());
  const fireBtn = root.querySelector('#btn-fire')!;
  fireBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    api.fireHeld = true;
    api.onFire?.();
  });
  fireBtn.addEventListener('pointerup', () => {
    api.fireHeld = false;
  });
  fireBtn.addEventListener('pointerleave', () => {
    api.fireHeld = false;
  });
  root.querySelector('#btn-resume')!.addEventListener('click', () => api.onResume?.());
  root.querySelector('#btn-menu')!.addEventListener('click', () => api.onMenu?.());
  root.querySelector('#btn-end-menu')!.addEventListener('click', () => api.onMenu?.());

  return api;
}

function drawMinimap(canvas: HTMLCanvasElement, world: WorldState): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Chart paper inset
  ctx.fillStyle = '#0b2a3a';
  ctx.fillRect(0, 0, w, h);

  const sx = w / MAP_W;
  const sy = h / MAP_H;

  // Faint graticule
  ctx.strokeStyle = 'rgba(90, 122, 136, 0.35)';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  for (let x = 0; x < MAP_W; x += 400) {
    ctx.moveTo(x * sx, 0);
    ctx.lineTo(x * sx, h);
  }
  for (let y = 0; y < MAP_H; y += 400) {
    ctx.moveTo(0, y * sy);
    ctx.lineTo(w, y * sy);
  }
  ctx.stroke();

  for (const t of world.territories) {
    const owner = world.factions[world.ownership[t.id]!];
    ctx.beginPath();
    t.poly.forEach((p, i) => {
      const x = p.x * sx;
      const y = p.y * sy;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    if (t.kind === 'sea') {
      ctx.fillStyle = owner?.color ?? '#143849';
      ctx.globalAlpha = 0.12;
      ctx.fill();
      ctx.globalAlpha = 1;
      continue;
    }
    ctx.fillStyle = '#c4b392';
    ctx.globalAlpha = 0.85;
    ctx.fill();
    if (owner) {
      ctx.fillStyle = owner.color;
      ctx.globalAlpha = 0.35;
      ctx.fill();
    }
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = '#1a2430';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  for (const u of world.units) {
    if (!u.alive) continue;
    const f = world.factions[u.faction]!;
    ctx.fillStyle = f.color;
    ctx.strokeStyle = '#1a2430';
    ctx.lineWidth = 0.6;
    const r = u.id === world.controlId ? 2.6 : 1.6;
    ctx.beginPath();
    ctx.arc(u.x * sx, u.y * sy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Inked double frame
  ctx.strokeStyle = '#c4bdae';
  ctx.lineWidth = 2;
  ctx.strokeRect(1.5, 1.5, w - 3, h - 3);
  ctx.strokeStyle = '#1a2430';
  ctx.lineWidth = 1;
  ctx.strokeRect(3.5, 3.5, w - 7, h - 7);
}
