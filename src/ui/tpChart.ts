import { MAP_H, MAP_W } from '../sim/constants';
import { landAt } from '../sim/map';
import type { WorldState } from '../sim/types';

export interface TpChartApi {
  open(world: WorldState): void;
  close(): void;
  isOpen(): boolean;
  onPick: ((x: number, y: number) => void) | null;
  onLeader: (() => void) | null;
}

export function mountTpChart(root: HTMLElement): TpChartApi {
  const el = document.createElement('div');
  el.id = 'tp-chart';
  el.className = 'sheet hidden';
  el.innerHTML = `
    <div class="dialog chart-dialog">
      <div class="p-head">Warp<span class="r" id="tp-close">Close</span></div>
      <div class="d-body chart-body">
        <p class="sub">Tap open water to warp there.</p>
        <canvas id="tp-canvas" width="480" height="320"></canvas>
        <button type="button" class="btn primary" id="tp-leader">Near the leader</button>
      </div>
    </div>
  `;
  root.appendChild(el);
  const canvas = el.querySelector('#tp-canvas') as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  let world: WorldState | null = null;
  let open = false;

  const draw = () => {
    if (!world) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#0a2a44';
    ctx.fillRect(0, 0, w, h);
    const sx = w / MAP_W;
    const sy = h / MAP_H;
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
      ctx.fillStyle = owner ? owner.color + '55' : '#243039';
      ctx.fill();
      ctx.strokeStyle = '#364552';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    for (const u of world.units) {
      if (!u.alive) continue;
      ctx.fillStyle = world.factions[u.faction]?.color ?? '#fff';
      ctx.beginPath();
      ctx.arc(u.x * sx, u.y * sy, u.id === world.controlId ? 4 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const api: TpChartApi = {
    onPick: null,
    onLeader: null,
    open(w) {
      world = w;
      open = true;
      el.classList.remove('hidden');
      draw();
    },
    close() {
      open = false;
      world = null;
      el.classList.add('hidden');
    },
    isOpen: () => open,
  };

  canvas.addEventListener('click', (e) => {
    if (!world) return;
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * MAP_W;
    const y = ((e.clientY - r.top) / r.height) * MAP_H;
    if (landAt(world.territories, x, y)) return;
    api.onPick?.(x, y);
    api.close();
  });
  el.querySelector('#tp-leader')!.addEventListener('click', () => {
    api.onLeader?.();
    api.close();
  });
  el.querySelector('#tp-close')!.addEventListener('click', () => api.close());
  el.addEventListener('click', (e) => {
    if (e.target === el) api.close();
  });
  return api;
}
