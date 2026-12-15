import { MAP_H, MAP_W } from '../sim/constants';
import type { WorldState } from '../sim/types';
import { getTerrain } from '../render/terrain';

export interface IcbmChartApi {
  open(world: WorldState, uses: number, unlimited: boolean): void;
  close(): void;
  isOpen(): boolean;
  onLaunch: ((targetId: number) => void) | null;
}

export function mountIcbmChart(root: HTMLElement): IcbmChartApi {
  const el = document.createElement('div');
  el.id = 'icbm-chart';
  el.className = 'sheet hidden';
  el.innerHTML = `
    <div class="dialog chart-dialog">
      <div class="p-head">Strike<span class="r" id="icbm-uses">0</span></div>
      <div class="d-body chart-body">
        <p class="sub">Pick a target to lock and launch.</p>
        <canvas id="icbm-canvas" width="480" height="280"></canvas>
        <div id="icbm-list" class="icbm-list"></div>
        <button type="button" class="btn" id="icbm-close">Close</button>
      </div>
    </div>
  `;
  root.appendChild(el);
  const canvas = el.querySelector('#icbm-canvas') as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  const list = el.querySelector('#icbm-list')!;
  let world: WorldState | null = null;
  let open = false;

  /** Same sea + island canvases as the theater map — not flat ownership blobs. */
  const draw = () => {
    if (!world) return;
    const w = canvas.width;
    const h = canvas.height;
    const sx = w / MAP_W;
    const sy = h / MAP_H;
    const terrain = getTerrain();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0a2a44';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (terrain) {
      ctx.drawImage(terrain.sea, 0, 0, w, h);
      ctx.fillStyle = 'rgba(4,16,30,0.28)';
      ctx.fillRect(0, 0, w, h);
      for (const a of terrain.islands) {
        const owner = world.factions[world.ownership[a.t.id]!];
        // Transparent outside coast — shows organic shapes, not AABB sand tiles.
        ctx.drawImage(a.canvas, a.x0 * sx, a.y0 * sy, a.w * sx, a.h * sy);
        ctx.save();
        ctx.scale(sx, sy);
        if (owner) {
          // Soft ownership wash + thin rim — same language as the theater map, not neon blobs.
          ctx.globalAlpha = 0.28;
          ctx.fillStyle = owner.color;
          ctx.fill(a.path);
          ctx.globalAlpha = 0.75;
          ctx.lineWidth = 1.1 / sx;
          ctx.strokeStyle = owner.color;
          ctx.stroke(a.path);
          ctx.globalAlpha = 1;
        } else {
          ctx.lineWidth = 1 / sx;
          ctx.strokeStyle = 'rgba(238,248,244,0.45)';
          ctx.stroke(a.path);
        }
        ctx.restore();
      }
    } else {
      for (const t of world.territories) {
        if (t.kind === 'sea') continue;
        ctx.beginPath();
        t.poly.forEach((p, i) => {
          const x = p.x * sx;
          const y = p.y * sy;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.closePath();
        const owner = world.factions[world.ownership[t.id]!];
        ctx.fillStyle = owner ? owner.color + '88' : '#c9bd98';
        ctx.fill();
      }
    }
    for (const u of world.units) {
      if (!u.alive || u.isEscort) continue;
      ctx.fillStyle = world.factions[u.faction]?.color ?? '#fff';
      ctx.beginPath();
      ctx.arc(u.x * sx, u.y * sy, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const refreshList = () => {
    if (!world) return;
    const foes = world.units
      .filter((u) => u.alive && !u.isEscort && u.faction !== world!.playerFaction && !u.ghost)
      .sort((a, b) => a.name.localeCompare(b.name));
    list.innerHTML = foes
      .slice(0, 12)
      .map(
        (u) =>
          `<button type="button" class="icbm-row" data-id="${u.id}">
            <i style="background:${world!.factions[u.faction]?.color}"></i>
            <span>${u.name}</span>
            <b>${u.kind}</b>
          </button>`,
      )
      .join('');
  };

  const api: IcbmChartApi = {
    onLaunch: null,
    open(w, uses, unlimited) {
      world = w;
      open = true;
      el.classList.remove('hidden');
      (el.querySelector('#icbm-uses') as HTMLElement).textContent = unlimited
        ? 'Unlimited'
        : String(uses) + ' left';
      draw();
      refreshList();
    },
    close() {
      open = false;
      world = null;
      el.classList.add('hidden');
    },
    isOpen: () => open,
  };

  list.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-id]') as HTMLButtonElement | null;
    if (!btn) return;
    const id = Number(btn.dataset.id);
    if (!id) return;
    api.onLaunch?.(id);
    api.close();
  });
  canvas.addEventListener('click', (e) => {
    if (!world) return;
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * MAP_W;
    const y = ((e.clientY - r.top) / r.height) * MAP_H;
    let best = 0;
    let bestD = 180;
    for (const u of world.units) {
      if (!u.alive || u.faction === world.playerFaction || u.ghost || u.isEscort) continue;
      const d = Math.hypot(u.x - x, u.y - y);
      if (d < bestD) {
        bestD = d;
        best = u.id;
      }
    }
    if (best) {
      api.onLaunch?.(best);
      api.close();
    }
  });
  el.querySelector('#icbm-close')!.addEventListener('click', () => api.close());
  el.addEventListener('click', (e) => {
    if (e.target === el) api.close();
  });
  return api;
}
