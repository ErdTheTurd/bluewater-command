import { DIFFICULTIES } from '../sim/constants';
import type { DifficultyId } from '../sim/types';
import type { QualityLevel } from '../render/quality';

export interface MenuCallbacks {
  onStart: (difficulty: DifficultyId) => void;
  onQuality: (q: QualityLevel) => void;
}

export function mountMenu(
  root: HTMLElement,
  quality: QualityLevel,
  cb: MenuCallbacks,
): { destroy: () => void; setVisible: (v: boolean) => void } {
  const el = document.createElement('div');
  el.id = 'menu';
  el.className = 'sheet';
  el.innerHTML = `
    <div class="sheet-inner menu-inner">
      <p class="eyebrow">OPERATIONS CHART — THEATER ONE</p>
      <h1 class="brand">Bluewater Command</h1>
      <p class="lede">Combined-arms conquest across a finite archipelago. Seize ports, airbases, and islands. Jump between ship, jet, and tank.</p>
      <div class="field">
        <span class="field-label">Difficulty</span>
        <div class="seg" id="diff-seg" role="group" aria-label="Difficulty">
          ${Object.values(DIFFICULTIES)
            .map(
              (d, i) =>
                `<button type="button" class="seg-btn${i === 1 ? ' active' : ''}" data-diff="${d.id}">${d.label}</button>`,
            )
            .join('')}
        </div>
        <p class="field-hint" id="diff-hint">${DIFFICULTIES.fleet.blurb}</p>
      </div>
      <div class="field">
        <span class="field-label">Draw Quality</span>
        <div class="seg" id="qual-seg" role="group" aria-label="Quality">
          <button type="button" class="seg-btn${quality === 'auto' ? ' active' : ''}" data-q="auto">Auto</button>
          <button type="button" class="seg-btn${quality === 'high' ? ' active' : ''}" data-q="high">High</button>
          <button type="button" class="seg-btn${quality === 'low' ? ' active' : ''}" data-q="low">Low</button>
        </div>
      </div>
      <button type="button" class="primary" id="btn-start">Open Theater</button>
      <div class="menu-help">
        <p><strong>WASD</strong> helm · <strong>Mouse</strong> aim · <strong>Click / Space</strong> fire</p>
        <p><strong>Tab</strong> jump unit · <strong>M</strong> strategic map · <strong>Shift</strong> afterburner (jets)</p>
      </div>
      <p class="menu-footer">v0.1 · Solo vs AI · Hand-inked chart</p>
    </div>
  `;
  root.appendChild(el);

  let difficulty: DifficultyId = 'fleet';

  el.querySelector('#diff-seg')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-diff]') as HTMLButtonElement | null;
    if (!btn) return;
    difficulty = btn.dataset.diff as DifficultyId;
    el.querySelectorAll('#diff-seg .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const hint = el.querySelector('#diff-hint')!;
    hint.textContent = DIFFICULTIES[difficulty].blurb;
  });

  el.querySelector('#qual-seg')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-q]') as HTMLButtonElement | null;
    if (!btn) return;
    el.querySelectorAll('#qual-seg .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    cb.onQuality(btn.dataset.q as QualityLevel);
  });

  el.querySelector('#btn-start')!.addEventListener('click', () => cb.onStart(difficulty));

  return {
    destroy: () => el.remove(),
    setVisible: (v) => {
      el.classList.toggle('hidden', !v);
    },
  };
}
