import { DIFFICULTIES } from '../sim/constants';
import type { DifficultyId } from '../sim/types';
import type { QualityLevel } from '../render/quality';

export interface MenuCallbacks {
  onStart: (difficulty: DifficultyId) => void;
  onQuality: (q: QualityLevel) => void;
  onShop?: () => void;
}

export interface MenuApi {
  destroy: () => void;
  setVisible: (v: boolean) => void;
  /** Progress 0..1 while the map is loading; 1 enables the start button. */
  setProgress: (f: number) => void;
}

const MARK = `<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="9.5" fill="none" stroke="#f5a524" stroke-width="1.5"/><path d="M11 1.5v5M11 15.5v5M1.5 11h5M15.5 11h5" stroke="#f5a524" stroke-width="1.5"/><circle cx="11" cy="11" r="2" fill="#f5a524"/></svg>`;

export function mountMenu(root: HTMLElement, quality: QualityLevel, cb: MenuCallbacks): MenuApi {
  const el = document.createElement('div');
  el.id = 'menu';
  const diffs = Object.values(DIFFICULTIES);
  el.innerHTML = `
    <div class="m-panel">
      <div class="m-top">${MARK}<span>Solo vs AI</span><span class="sp"></span><span>v0.2</span></div>
      <div class="m-title">
        <h1>Bluewater<span>Command</span></h1>
        <div class="m-rule"></div>
        <p class="m-lede">Sixty-one zones across a wrapping ocean, with long land strips, ships, jets, and tanks in the mix. Hold thirty-seven to win.</p>
      </div>
      <div class="m-specs">
        <div><b>61</b><small>Zones</small></div>
        <div><b>6</b><small>Navies</small></div>
        <div><b>3</b><small>Arms</small></div>
      </div>
      <p class="m-label">Difficulty</p>
      <div class="diff" id="diff" role="radiogroup" aria-label="Difficulty">
        ${diffs
          .map(
            (d) =>
              `<button type="button" role="radio" data-diff="${d.id}" class="${d.id === 'fleet' ? 'on' : ''}" aria-checked="${d.id === 'fleet'}">
                <span class="dn">${d.label}</span><span class="dr">${d.rivalCount} AI</span>
                <span class="db">${d.blurb}</span>
              </button>`,
          )
          .join('')}
      </div>
      <button type="button" class="btn primary" id="btn-start" disabled><span id="start-label">Loading map</span><i class="prog" id="start-prog"></i></button>
      <div class="m-tools">
        <button type="button" class="btn" id="btn-shop">Shop</button>
        <button type="button" class="btn menu-cmd-btn" id="btn-menu-cmd">/</button>
      </div>
      <div class="m-foot">
        <div class="keys">
          <span><kbd>WASD</kbd>Helm</span><span><kbd>Mouse</kbd>Aim</span><span><kbd>/</kbd>Cmd</span><span><kbd>Tab</kbd>Next</span><span><kbd>1-9</kbd>Group</span><span><kbd>M</kbd>Map</span>
        </div>
        <div class="q-seg" id="qual" role="group" aria-label="Graphics quality">
          ${(['auto', 'high', 'low'] as const)
            .map((q) => `<button type="button" data-q="${q}" class="${q === quality ? 'on' : ''}">${q}</button>`)
            .join('')}
        </div>
      </div>
    </div>
    <div class="m-live"><i></i>Live traffic</div>
  `;
  root.appendChild(el);

  let difficulty: DifficultyId = 'fleet';
  let ready = false;
  const start = el.querySelector('#btn-start') as HTMLButtonElement;
  const label = el.querySelector('#start-label') as HTMLElement;
  const prog = el.querySelector('#start-prog') as HTMLElement;

  el.querySelector('#diff')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-diff]') as HTMLButtonElement | null;
    if (!btn) return;
    difficulty = btn.dataset.diff as DifficultyId;
    el.querySelectorAll('#diff button').forEach((b) => {
      b.classList.toggle('on', b === btn);
      b.setAttribute('aria-checked', String(b === btn));
    });
  });
  el.querySelector('#btn-shop')!.addEventListener('click', () => cb.onShop?.());
  el.querySelector('#qual')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-q]') as HTMLButtonElement | null;
    if (!btn) return;
    el.querySelectorAll('#qual button').forEach((b) => b.classList.toggle('on', b === btn));
    cb.onQuality(btn.dataset.q as QualityLevel);
  });
  start.addEventListener('click', () => {
    if (ready) cb.onStart(difficulty);
  });

  return {
    destroy: () => el.remove(),
    setVisible: (v) => {
      el.classList.toggle('hidden', !v);
    },
    setProgress: (f) => {
      if (f >= 1) {
        ready = true;
        start.disabled = false;
        label.textContent = 'Start match';
        prog.style.width = '0';
      } else {
        ready = false;
        start.disabled = true;
        label.textContent = `Loading map ${Math.round(f * 100)}%`;
        prog.style.width = `${f * 100}%`;
      }
    },
  };
}
