import { HELP_COMMANDS } from '../sim/powers/help';

export interface HelpPanelApi {
  open(): void;
  close(): void;
  isOpen(): boolean;
  onPick: ((fill: string) => void) | null;
}

export function mountHelpPanel(root: HTMLElement): HelpPanelApi {
  const el = document.createElement('div');
  el.id = 'help-panel';
  el.className = 'sheet hidden';
  el.innerHTML = `
    <div class="dialog help-dialog">
      <div class="p-head">Commands<span class="r" id="help-close">Close</span></div>
      <div class="d-body help-body">
        <div id="help-rows"></div>
      </div>
    </div>
  `;
  root.appendChild(el);
  const rows = el.querySelector('#help-rows')!;
  rows.innerHTML = HELP_COMMANDS.map(
    (c) =>
      `<button type="button" class="help-row" data-fill="${c.fill}">
        <span class="help-cmd">${c.label}</span>
        <span class="help-desc">${c.desc}</span>
      </button>`,
  ).join('');

  let open = false;
  const api: HelpPanelApi = {
    onPick: null,
    open() {
      open = true;
      el.classList.remove('hidden');
      document.body.classList.add('sheet-open');
    },
    close() {
      open = false;
      el.classList.add('hidden');
      document.body.classList.remove('sheet-open');
    },
    isOpen: () => open,
  };

  el.querySelector('#help-close')!.addEventListener('click', () => api.close());
  el.addEventListener('click', (e) => {
    if (e.target === el) api.close();
  });
  rows.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-fill]') as HTMLButtonElement | null;
    if (!btn) return;
    api.close();
    api.onPick?.(btn.dataset.fill ?? '/');
  });
  return api;
}
