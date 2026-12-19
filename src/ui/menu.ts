import { DIFFICULTIES, DIFFICULTY_ORDER } from '../sim/constants';
import type { DifficultyId, GameModeId } from '../sim/types';
import { GAME_MODES, gameModeDef } from '../sim/modes';
import type { QualityLevel } from '../render/quality';
import type { MatchMode, SessionStatus } from '../net/session';

export type MenuPlayMode = 'ai' | 'host' | 'join' | 'quick';

export interface MenuCallbacks {
  onStartAi: (difficulty: DifficultyId, mode: GameModeId) => void;
  onHost: (difficulty: DifficultyId, name: string, mode: GameModeId) => void;
  onJoin: (code: string, name: string) => void;
  onQuick: (difficulty: DifficultyId, name: string, mode: GameModeId) => void;
  onLobbyStart?: () => void;
  onLobbyCancel?: () => void;
  onToggleCheats?: (on: boolean) => void;
  onToggleHumansTeam?: (on: boolean) => void;
  onGameMode?: (mode: GameModeId) => void;
  onQuality: (q: QualityLevel) => void;
  onShop?: () => void;
}

export interface MenuApi {
  destroy: () => void;
  setVisible: (v: boolean) => void;
  /** Progress 0..1 while the map is loading; 1 enables the start button. */
  setProgress: (f: number) => void;
  setNetStatus: (s: SessionStatus | null) => void;
  setBusy: (busy: boolean, label?: string) => void;
  setError: (msg: string | null) => void;
}

const MARK = `<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="9.5" fill="none" stroke="#f5a524" stroke-width="1.5"/><path d="M11 1.5v5M11 15.5v5M1.5 11h5M15.5 11h5" stroke="#f5a524" stroke-width="1.5"/><circle cx="11" cy="11" r="2" fill="#f5a524"/></svg>`;

export function mountMenu(root: HTMLElement, quality: QualityLevel, cb: MenuCallbacks): MenuApi {
  const el = document.createElement('div');
  el.id = 'menu';
  const diffs = DIFFICULTY_ORDER.map((id) => DIFFICULTIES[id]);
  const defaultDiff = DIFFICULTIES.fleet;
  el.innerHTML = `
    <div class="m-panel">
      <div class="m-top">${MARK}<span>Bluewater</span><span class="sp"></span><span>v0.3</span></div>
      <div class="m-title">
        <h1>Bluewater<span>Command</span></h1>
        <div class="m-rule"></div>
        <p class="m-lede">Sixty-one zones across a wrapping ocean, with long land strips, ships, jets, and tanks in the mix. Hold thirty-seven to win. You can play alone against AI or host a short room for friends.</p>
      </div>
      <div class="m-specs">
        <div><b>61</b><small>Zones</small></div>
        <div><b>6</b><small>Navies</small></div>
        <div><b>2–4</b><small>Players</small></div>
      </div>
      <p class="m-label">How to play</p>
      <div class="mode" id="mode" role="radiogroup" aria-label="Play mode">
        <button type="button" role="radio" data-mode="ai" class="on" aria-checked="true"><span class="dn">Play vs AI</span><span class="db">Solo match on this machine.</span></button>
        <button type="button" role="radio" data-mode="host" aria-checked="false"><span class="dn">Host game</span><span class="db">Get a short room code to share.</span></button>
        <button type="button" role="radio" data-mode="join" aria-checked="false"><span class="dn">Join game</span><span class="db">Enter a room code from a friend.</span></button>
        <button type="button" role="radio" data-mode="quick" aria-checked="false"><span class="dn">Quick match</span><span class="db">Drop into a shared lobby if one is open.</span></button>
      </div>
      <div class="m-online" id="online-fields">
        <label class="m-field">Name<input id="player-name" maxlength="24" placeholder="Commander" autocomplete="nickname" /></label>
        <label class="m-field join-only hidden">Room code<input id="room-code" maxlength="8" placeholder="ABCDE" autocomplete="off" spellcheck="false" /></label>
      </div>
      <p class="m-label">Game mode</p>
      <div class="diff gmode" id="gmode" role="radiogroup" aria-label="Game mode">
        ${GAME_MODES.map(
          (m) =>
            `<button type="button" role="radio" data-gmode="${m.id}" class="${m.id === 'standard' ? 'on' : ''}" aria-checked="${m.id === 'standard'}"><span class="dn">${m.name}</span></button>`,
        ).join('')}
      </div>
      <div class="diff-info gmode-info" id="gmode-info"><span class="diff-blurb" id="gmode-goal">${GAME_MODES[0]!.goal}</span></div>
      <p class="m-label">Difficulty</p>
      <div class="diff" id="diff" role="radiogroup" aria-label="Difficulty">
        ${diffs
          .map(
            (d) =>
              `<button type="button" role="radio" data-diff="${d.id}" class="${d.id === 'fleet' ? 'on' : ''}" aria-checked="${d.id === 'fleet'}">
                <span class="dn">${d.label}</span><span class="dr">${d.rivalCount} AI</span>
              </button>`,
          )
          .join('')}
      </div>
      <div class="diff-info" id="diff-info">
        <span class="diff-meta" id="diff-meta">${defaultDiff.label} · ${defaultDiff.rivalCount} AI</span>
        <span class="diff-blurb" id="diff-blurb">${defaultDiff.blurb}</span>
      </div>
      <button type="button" class="btn primary" id="btn-start" disabled><span id="start-label">Loading map</span><i class="prog" id="start-prog"></i></button>
      <div class="m-lobby hidden" id="lobby">
        <div class="lobby-head"><span>Room <b id="lobby-code">-----</b></span><span id="lobby-path">…</span></div>
        <ul class="lobby-seats" id="lobby-seats"></ul>
        <label class="lobby-cheats host-only lobby-mode">Game mode <select id="lobby-mode">${GAME_MODES.map((m) => `<option value="${m.id}">${m.name}</option>`).join('')}</select></label>
        <p class="lobby-note" id="lobby-mode-note"></p>
        <label class="lobby-cheats host-only"><input type="checkbox" id="humans-team-toggle" /> Put all human players on one team</label>
        <p class="lobby-note hidden" id="lobby-team-note">All human players are on the same team against the AI.</p>
        <label class="lobby-cheats host-only"><input type="checkbox" id="cheat-toggle" /> Allow host cheats</label>
        <div class="lobby-actions">
          <button type="button" class="btn primary host-only" id="btn-lobby-start">Start match</button>
          <button type="button" class="btn" id="btn-lobby-cancel">Leave lobby</button>
        </div>
      </div>
      <p class="m-err hidden" id="menu-err" role="alert"></p>
      <div class="m-tools">
        <button type="button" class="btn" id="btn-shop">Shop</button>
        <button type="button" class="btn menu-cmd-btn" id="btn-menu-cmd">/</button>
      </div>
      <div class="m-foot">
        <div class="keys">
          <span><kbd>WASD</kbd>Helm</span><span><kbd>Mouse</kbd>Aim</span><span><kbd>/</kbd>Cmd</span><span><kbd>Tab</kbd>Next</span><span><kbd>J</kbd>Jet</span><span><kbd>Shift+C</kbd>Claim</span><span><kbd>1-9</kbd>Group</span><span><kbd>M</kbd>Map</span>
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
  let gameMode: GameModeId = 'standard';
  let playMode: MenuPlayMode = 'ai';
  let ready = false;
  let busy = false;
  const start = el.querySelector('#btn-start') as HTMLButtonElement;
  const label = el.querySelector('#start-label') as HTMLElement;
  const prog = el.querySelector('#start-prog') as HTMLElement;
  const lobby = el.querySelector('#lobby') as HTMLElement;
  const err = el.querySelector('#menu-err') as HTMLElement;
  const nameInput = el.querySelector('#player-name') as HTMLInputElement;
  const codeInput = el.querySelector('#room-code') as HTMLInputElement;
  const joinOnly = el.querySelector('.join-only') as HTMLElement;

  const refreshStartLabel = (): void => {
    if (!ready) return;
    if (busy) return;
    if (playMode === 'ai') label.textContent = 'Start match';
    else if (playMode === 'host') label.textContent = 'Host lobby';
    else if (playMode === 'join') label.textContent = 'Join room';
    else label.textContent = 'Find a match';
  };

  const setMode = (mode: MenuPlayMode): void => {
    playMode = mode;
    el.querySelectorAll('#mode button').forEach((b) => {
      const on = (b as HTMLButtonElement).dataset.mode === mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
    joinOnly.classList.toggle('hidden', mode !== 'join');
    refreshStartLabel();
  };

  el.querySelector('#mode')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-mode]') as HTMLButtonElement | null;
    if (!btn || busy) return;
    setMode(btn.dataset.mode as MenuPlayMode);
  });

  const diffMeta = el.querySelector('#diff-meta') as HTMLElement;
  const diffBlurb = el.querySelector('#diff-blurb') as HTMLElement;
  el.querySelector('#diff')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-diff]') as HTMLButtonElement | null;
    if (!btn) return;
    difficulty = btn.dataset.diff as DifficultyId;
    const tuning = DIFFICULTIES[difficulty];
    diffMeta.textContent = `${tuning.label} · ${tuning.rivalCount} AI`;
    diffBlurb.textContent = tuning.blurb;
    el.querySelectorAll('#diff button').forEach((b) => {
      b.classList.toggle('on', b === btn);
      b.setAttribute('aria-checked', String(b === btn));
    });
  });
  const gmodeGoal = el.querySelector('#gmode-goal') as HTMLElement;
  el.querySelector('#gmode')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-gmode]') as HTMLButtonElement | null;
    if (!btn) return;
    gameMode = btn.dataset.gmode as GameModeId;
    gmodeGoal.textContent = gameModeDef(gameMode).goal;
    el.querySelectorAll('#gmode button').forEach((b) => {
      b.classList.toggle('on', b === btn);
      b.setAttribute('aria-checked', String(b === btn));
    });
  });
  el.querySelector('#lobby-mode')!.addEventListener('change', (e) => {
    cb.onGameMode?.((e.target as HTMLSelectElement).value as GameModeId);
  });
  el.querySelector('#btn-shop')!.addEventListener('click', () => cb.onShop?.());
  el.querySelector('#qual')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-q]') as HTMLButtonElement | null;
    if (!btn) return;
    el.querySelectorAll('#qual button').forEach((b) => b.classList.toggle('on', b === btn));
    cb.onQuality(btn.dataset.q as QualityLevel);
  });
  start.addEventListener('click', () => {
    if (!ready || busy) return;
    const name = nameInput.value.trim() || 'Commander';
    if (playMode === 'ai') cb.onStartAi(difficulty, gameMode);
    else if (playMode === 'host') cb.onHost(difficulty, name, gameMode);
    else if (playMode === 'join') cb.onJoin(codeInput.value, name);
    else cb.onQuick(difficulty, name, gameMode);
  });

  el.querySelector('#btn-lobby-start')!.addEventListener('click', () => cb.onLobbyStart?.());
  el.querySelector('#btn-lobby-cancel')!.addEventListener('click', () => cb.onLobbyCancel?.());
  el.querySelector('#humans-team-toggle')!.addEventListener('change', (e) => {
    cb.onToggleHumansTeam?.((e.target as HTMLInputElement).checked);
  });
  el.querySelector('#cheat-toggle')!.addEventListener('change', (e) => {
    cb.onToggleCheats?.((e.target as HTMLInputElement).checked);
  });

  return {
    destroy: () => el.remove(),
    setVisible: (v) => {
      el.classList.toggle('hidden', !v);
    },
    setProgress: (f) => {
      if (f >= 1) {
        ready = true;
        start.disabled = busy;
        refreshStartLabel();
        prog.style.width = '0';
      } else {
        ready = false;
        start.disabled = true;
        label.textContent = `Loading map ${Math.round(f * 100)}%`;
        prog.style.width = `${f * 100}%`;
      }
    },
    setBusy: (b, text) => {
      busy = b;
      start.disabled = !ready || b;
      if (b && text) label.textContent = text;
      else if (!b) refreshStartLabel();
    },
    setError: (msg) => {
      if (!msg) {
        err.classList.add('hidden');
        err.textContent = '';
        return;
      }
      err.textContent = msg;
      err.classList.remove('hidden');
    },
    setNetStatus: (s) => {
      if (!s || s.phase === 'idle' || s.phase === 'closed') {
        lobby.classList.add('hidden');
        start.classList.remove('hidden');
        return;
      }
      lobby.classList.remove('hidden');
      start.classList.add('hidden');
      (el.querySelector('#lobby-code') as HTMLElement).textContent = s.room || '-----';
      const path =
        s.path === 'direct' ? 'Direct' : s.path === 'relay' ? 'Relay' : s.phase === 'lobby' ? 'Connecting' : '…';
      (el.querySelector('#lobby-path') as HTMLElement).textContent =
        s.rttMs > 0 ? `${path} · ${Math.round(s.rttMs)} ms` : path;
      const seats = el.querySelector('#lobby-seats') as HTMLElement;
      seats.innerHTML = s.seats
        .map((seat, i) => {
          const label = seat.ai ? `[BOT] ${seat.name}` : seat.name;
          const slot = s.allHumansOneTeam
            ? 'Team 1'
            : s.phase === 'playing'
              ? `Navy ${seat.faction + 1}`
              : `Seat ${i + 1}`;
          return `<li><b>${escapeHtml(label)}</b><span>${slot}</span><span>${seat.ai ? 'Bot' : seat.ready ? 'Ready' : 'Waiting'}</span></li>`;
        })
        .join('');
      el.querySelectorAll('.host-only').forEach((n) => {
        (n as HTMLElement).style.display = s.isHost ? '' : 'none';
      });
      const teamToggle = el.querySelector('#humans-team-toggle') as HTMLInputElement;
      teamToggle.checked = s.allHumansOneTeam;
      const teamNote = el.querySelector('#lobby-team-note') as HTMLElement;
      teamNote.classList.toggle('hidden', s.isHost || !s.allHumansOneTeam);
      const lobbyMode = el.querySelector('#lobby-mode') as HTMLSelectElement;
      lobbyMode.value = s.gameMode;
      const modeNote = el.querySelector('#lobby-mode-note') as HTMLElement;
      const md = gameModeDef(s.gameMode);
      modeNote.textContent = (s.isHost ? '' : 'Game mode: ' + md.name + '. ') + md.goal;
      const cheat = el.querySelector('#cheat-toggle') as HTMLInputElement;
      cheat.checked = s.cheats;
    },
  };
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export type { MatchMode };
