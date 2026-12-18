import type { WorldState } from '../sim/types';

export interface SpawnPickApi {
  open(world: WorldState, reason: 'start' | 'lost' | 'manual', lostLabel?: string): void;
  close(): void;
  isOpen(): boolean;
  refresh(world: WorldState): void;
  setHover(territoryId: number, label: string): void;
  onPick: ((territoryId: number) => void) | null;
  onDefault: (() => void) | null;
}

/**
 * Small chart note pinned to the corner while the spawn picker is up.
 * The picking itself happens on the full strategic map behind it.
 */
export function mountSpawnPick(root: HTMLElement): SpawnPickApi {
  const el = document.createElement('div');
  el.id = 'spawn-pick';
  el.className = 'panel hidden';
  el.setAttribute('aria-label', 'Choose where to spawn');
  el.innerHTML = `
    <div class="p-head">Spawn<span class="r" id="sp-when"></span></div>
    <div class="sp-body">
      <p class="sp-text" id="sp-text"></p>
      <div class="sp-legend">
        <span><i class="sp-sw own"></i>Your islands</span>
        <span><i class="sp-sw foe"></i>Enemy islands, no shield</span>
        <span><i class="sp-sw neu"></i>Neutral, not available</span>
      </div>
      <div class="sp-hover" id="sp-hover">Move over an island to see where you would land.</div>
      <button type="button" class="btn primary" id="sp-default">Start at home</button>
    </div>
  `;
  root.appendChild(el);
  const text = el.querySelector('#sp-text') as HTMLElement;
  const when = el.querySelector('#sp-when') as HTMLElement;
  const hover = el.querySelector('#sp-hover') as HTMLElement;
  const btn = el.querySelector('#sp-default') as HTMLButtonElement;
  let open = false;

  const api: SpawnPickApi = {
    onPick: null,
    onDefault: null,
    open(_w, r, lostLabel) {

      open = true;
      el.classList.remove('hidden');
      when.textContent = r === 'lost' ? 'Respawn' : r === 'manual' ? 'Redeploy' : 'Match start';
      text.textContent =
        r === 'lost'
          ? 'Your ' + (lostLabel || 'unit') + ' went down. You will come back in the same kind of unit. Click one of your islands to respawn there, or click an enemy island if you want to drop straight into their defenses.'
          : 'Click one of your islands to spawn there. You can also click an enemy island, but they will start shooting at you right away.';
      btn.textContent = r === 'lost' ? 'Respawn at home' : r === 'start' ? 'Start at home' : 'Stay where you are';
      hover.textContent = 'Move over an island to see where you would land.';
    },
    close() {
      open = false;
      el.classList.add('hidden');
    },
    isOpen: () => open,
    refresh() {},
    setHover(_id, label) {
      if (hover.textContent !== label) hover.textContent = label;
    },
  };
  btn.addEventListener('click', () => api.onDefault?.());
  return api;
}
