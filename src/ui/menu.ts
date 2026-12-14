import { DIFFICULTIES } from '../sim/constants';
import type { DifficultyId } from '../sim/types';
import type { QualityLevel } from '../render/quality';

export interface MenuCallbacks {
  onStart: (difficulty: DifficultyId) => void;
  onQuality: (q: QualityLevel) => void;
}

export interface MenuApi {
  destroy: () => void;
  setVisible: (v: boolean) => void;
  /** Progress 0..1 while the theater is being charted; 1 enables the start button. */
  setProgress: (f: number) => void;
}

const MARK = `<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="9.5" fill="none" stroke="#f5a524" stroke-width="1.5"/><path d="M11 1.5v5M11 15.5v5M1.5 11h5M15.5 11h5" stroke="#f5a524" stroke-width="1.5"/><circle cx="11" cy="11" r="2" fill="#f5a524"/></svg>`;

export function mountMenu(root: HTMLElement, quality: QualityLevel, cb: MenuCallbacks): MenuApi {
  const el = document.createElement('div');
  el.id = 'menu';
  const diffs = Object.values(DIFFICULTIES);
  el.innerHTML = `
    <div class="m-panel">
      <div class="m-top">${MARK}<span>Theater 01 / Solo vs AI</span><span class="sp"></span><span>v0.2</span></div>
      <div class="m-title">
        <h1>Bluewater<span>Command</span></h1>
        <div class="m-rule"></div>
        <p class="m-lede">Combined-arms conquest across a contested archipelago. Command the fleet, scramble the jets, land the armor, and take every port before your rivals do.</p>
      </div>
      <div class="m-specs">
        <div><b>22</b><small>Sectors</small></div>
        <div><b>6</b><small>Factions</small></div>
        <div><b>3</b><small>Branches</small></div>
      </div>
      <p class="m-label">Difficulty</p>
      <div class="diff" id="diff" role="radiogroup" aria-label="Difficulty">
        ${diffs
          .map(
            (d) =>
              `<button type="button" role="radio" data-diff="${d.id}" class="${d.id === 'fleet' ? 'on' : ''}" aria-checked="${d.id === 'fleet'}">
                <span class="dn">${d.label}</span><span class="dr">${d.rivalCount} RIVALS</span>
                <span class="db">${d.blurb}</span>
              </button>`,
          )
          .join('')}
      </div>
      <button type="button" class="btn primary" id="btn-start" disabled><span id="start-label">Charting theater</span><i class="prog" id="start-prog"></i></button>
      <div class="m-foot">
        <div class="keys">
          <span><kbd>WASD</kbd>Helm</span><span><kbd>Mouse</kbd>Aim</span><span><kbd>Click</kbd>Fire</span><span><kbd>Tab</kbd>Unit</span><span><kbd>M</kbd>Map</span>
        </div>
        <div class="q-seg" id="qual" role="group" aria-label="Graphics quality">
          ${(['auto', 'high', 'low'] as const)
            .map((q) => `<button type="button" data-q="${q}" class="${q === quality ? 'on' : ''}">${q}</button>`)
            .join('')}
        </div>
      </div>
    </div>
    <div class="m-live"><i></i>Live simulation</div>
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
        label.textContent = 'Begin operation';
        prog.style.width = '0';
      } else {
        ready = false;
        start.disabled = true;
        label.textContent = `Charting theater ${Math.round(f * 100)}%`;
        prog.style.width = `${f * 100}%`;
      }
    },
  };
}
