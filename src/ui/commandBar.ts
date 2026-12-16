/**
 * Local command bar. Slash tokens become WorldCmds; plain text is team radio.
 */
import {
  CMD_SIZE_MAX,
  CMD_SIZE_MIN,
  CMD_SPEED_MAX,
  CMD_SPEED_MIN,
  clampCmdSize,
  clampCmdSpeed,
  parseMultiplierText,
} from '../sim/powers/parse';

export type CommandResult = {
  ok: boolean;
  message: string;
  prompt?: 'deposit' | 'speed' | 'size' | 'help' | 'guns' | 'weather';
};

type BarMode = 'command' | 'deposit' | 'speed' | 'size' | 'guns' | 'weather';

const PROMPTS: Record<
  Exclude<BarMode, 'command'>,
  { label: string; hint: string; go: string; aria: string; numeric: boolean }
> = {
  deposit: {
    label: 'Coins',
    hint: 'Amount (10m)',
    go: 'Add',
    aria: 'Coin amount',
    numeric: true,
  },
  speed: {
    label: 'Speed',
    hint: `${CMD_SPEED_MIN}-${CMD_SPEED_MAX}`,
    go: 'Set',
    aria: 'Speed multiplier',
    numeric: true,
  },
  size: {
    label: 'Size',
    hint: `${CMD_SIZE_MIN}-${CMD_SIZE_MAX}`,
    go: 'Set',
    aria: 'Size multiplier',
    numeric: true,
  },
  guns: {
    label: 'Guns',
    hint: '1-20 or reset',
    go: 'Set',
    aria: 'Rounds per salvo',
    numeric: false,
  },
  weather: {
    label: 'Weather',
    hint: 'calm storm whirlpool',
    go: 'Set',
    aria: 'Weather',
    numeric: false,
  },
};

export class CommandBar {
  readonly el: HTMLFormElement;
  private input: HTMLInputElement;
  private label: HTMLLabelElement;
  private go: HTMLButtonElement;
  private error: HTMLElement;
  private openState = false;
  private mode: BarMode = 'command';
  onCommand: ((cmd: string, args: string[]) => CommandResult) | null = null;
  /** Plain text (no leading slash) goes out on team radio. */
  onRadio: ((text: string) => CommandResult) | null = null;
  onDeposit: ((amountText: string) => CommandResult) | null = null;
  onMultiplier: ((kind: 'speed' | 'size', text: string) => CommandResult) | null = null;
  onPromptSubmit: ((mode: 'guns' | 'weather', text: string) => CommandResult) | null = null;
  onOpenChange: ((open: boolean) => void) | null = null;
  onNotice: ((msg: string) => void) | null = null;
  onHelp: (() => void) | null = null;

  constructor(root: HTMLElement) {
    this.el = document.createElement('form');
    this.el.className = 'command-bar panel hidden';
    this.el.setAttribute('autocomplete', 'off');
    this.el.innerHTML = [
      '<label class="command-label" for="command-input">Command</label>',
      '<input id="command-input" class="command-input" type="text" maxlength="120"',
      '  spellcheck="false" autocapitalize="off" autocomplete="off" enterkeyhint="go"',
      '  aria-label="Command" placeholder="" />',
      '<button type="submit" class="command-go">Run</button>',
      '<div class="command-error hidden" role="alert"></div>',
    ].join('');
    this.input = this.el.querySelector('input') as HTMLInputElement;
    this.label = this.el.querySelector('label') as HTMLLabelElement;
    this.go = this.el.querySelector('button') as HTMLButtonElement;
    this.error = this.el.querySelector('.command-error') as HTMLElement;
    root.append(this.el);

    this.el.addEventListener('submit', (e) => {
      e.preventDefault();
      this.run(this.input.value);
    });
    this.input.addEventListener('input', () => this.setError(''));
    const swallow = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.type === 'keydown' && e.key === 'Escape') {
        e.preventDefault();
        this.close();
      }
    };
    this.input.addEventListener('keydown', swallow);
    this.input.addEventListener('keyup', swallow);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.addEventListener(
      'pointerdown',
      (e) => {
        const t = e.target as Element | null;
        if (!this.openState || this.el.contains(t as Node) || t?.closest?.('.hud-cmd-btn')) return;
        this.close();
      },
      true,
    );
  }

  isOpen(): boolean {
    return this.openState;
  }

  isPrompt(): boolean {
    return this.openState && this.mode !== 'command';
  }

  open(prefill = '/'): void {
    if (this.openState) return;
    this.openState = true;
    this.setMode('command');
    this.el.classList.remove('hidden');
    this.input.value = prefill;
    this.onOpenChange?.(true);
    window.setTimeout(() => {
      if (!this.openState) return;
      this.input.focus({ preventScroll: true });
      const n = this.input.value.length;
      this.input.setSelectionRange(n, n);
    }, 0);
  }

  /** Prefill without closing (from /help row). */
  fill(text: string): void {
    this.open(text);
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.el.classList.add('hidden');
    this.input.value = '';
    this.setMode('command');
    this.input.blur();
    this.onOpenChange?.(false);
  }

  private setMode(mode: BarMode): void {
    this.mode = mode;
    const p = mode === 'command' ? null : PROMPTS[mode];
    this.el.classList.toggle('prompt-mode', !!p);
    this.label.textContent = p ? p.label : 'Command';
    this.input.placeholder = p ? p.hint : 'Slash for commands, or type to talk';
    this.input.setAttribute('aria-label', p ? p.aria : 'Command or team radio');
    this.input.inputMode = p?.numeric ? 'decimal' : 'text';
    this.go.textContent = p ? p.go : 'Run';
    this.setError('');
  }

  private setError(msg: string): void {
    this.error.textContent = msg;
    this.error.classList.toggle('hidden', !msg);
  }

  private enterPrompt(mode: Exclude<BarMode, 'command'>): void {
    this.setMode(mode);
    this.input.value = '';
    window.setTimeout(() => {
      if (this.isPrompt()) this.input.focus({ preventScroll: true });
    }, 0);
  }

  private run(raw: string): void {
    if (this.mode !== 'command') {
      const mode = this.mode;
      const res =
        (mode === 'deposit'
          ? this.onDeposit?.(raw)
          : mode === 'speed' || mode === 'size'
            ? this.onMultiplier?.(mode, raw)
            : this.onPromptSubmit?.(mode, raw.trim().toLowerCase())) ?? {
          ok: false,
          message: "That isn't recognized.",
        };
      if (!res.ok) {
        this.setError(res.message);
        this.input.select();
        return;
      }
      this.close();
      this.onNotice?.(res.message);
      return;
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      this.close();
      return;
    }
    // Plain text (no leading slash) is team radio, not a slash command.
    if (!trimmed.startsWith('/')) {
      const radio =
        this.onRadio?.(trimmed) ?? {
          ok: false,
          message: 'Start a match before using team radio.',
        };
      if (!radio.ok) {
        this.setError(radio.message);
        this.input.select();
        return;
      }
      this.close();
      this.onNotice?.(radio.message);
      return;
    }
    const text = trimmed.replace(/^\/+/, '').trim();
    if (!text) {
      this.close();
      return;
    }
    const [cmd = '', ...args] = text.toLowerCase().split(/\s+/);
    const res = this.onCommand?.(cmd, args) ?? { ok: false, message: "That command isn't recognized." };
    if (res.prompt && res.prompt !== 'help') {
      this.enterPrompt(res.prompt);
      return;
    }
    if (res.prompt === 'help') {
      this.close();
      this.onHelp?.();
      return;
    }
    this.close();
    this.onNotice?.(res.message);
  }
}

export { clampCmdSize, clampCmdSpeed, parseMultiplierText };
