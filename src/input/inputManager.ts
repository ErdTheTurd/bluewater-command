import type { Camera } from '../render/camera';
import { screenToWorld } from '../render/camera';
import { emptyCommand } from '../sim/commands';
import type { UnitCommand } from '../sim/types';

export interface InputManager {
  attach(): void;
  detach(): void;
  clearKeys(): void;
  sample(cam: Camera, viewW: number, viewH: number, unitId: number): UnitCommand;
  pointerWorld: { x: number; y: number };
  touchActive: boolean;
  /** Virtual stick state in canvas pixels, for drawing the on-screen control. */
  stick: { active: boolean; ox: number; oy: number; x: number; y: number };
  consumeStrategicToggle(): boolean;
  consumePause(): boolean;
  /** Slot 1..9 to bind current unit, or 0. */
  consumeGroupAssign(): number;
  /** Slot 1..9 to jump to bound unit, or 0. */
  consumeGroupSelect(): number;
  /** True once after J — jump to a random owned jet. */
  consumeJetJump(): boolean;
  /** True once after Shift+C (or Shift+Ctrl/Cmd+C) — claim a cleared island. */
  consumeCapture(): boolean;
  /** True once after E — load/unload tanks or request a carrier landing/takeoff. */
  consumeInteract(): boolean;
}

export function createInputManager(canvas: HTMLCanvasElement): InputManager {
  const keys = new Set<string>();
  let pointer = { x: 0, y: 0 };
  let pointerWorld = { x: 0, y: 0 };
  let fireHeld = false;
  let secondaryHeld = false;
  let jumpNext = false;
  let jumpPrev = false;
  let strategicToggle = false;
  let pausePressed = false;
  let touchActive = false;
  let groupAssign = 0;
  let groupSelect = 0;
  let jetJump = false;
  let capturePressed = false;
  let interactPressed = false;
  let seekerPressed = false;

  let stickId = -1;
  let stickOrigin = { x: 0, y: 0 };
  let stickVec = { x: 0, y: 0 };
  let aimTouchId = -1;

  const digitSlot = (code: string): number => {
    if (code.startsWith('Digit')) {
      const n = Number(code.slice(5));
      return n >= 1 && n <= 9 ? n : 0;
    }
    if (code.startsWith('Numpad')) {
      const n = Number(code.slice(6));
      return n >= 1 && n <= 9 ? n : 0;
    }
    return 0;
  };

  const typingTarget = (t: EventTarget | null): boolean => {
    if (!(t instanceof HTMLElement)) return false;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || t.isContentEditable;
  };

  const clearKeys = () => {
    keys.clear();
    fireHeld = false;
    secondaryHeld = false;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (typingTarget(e.target)) return;
    const inSheet = document.body.classList.contains('sheet-open');
    if (
      !inSheet &&
      (e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space')
    ) {
      e.preventDefault();
    }
    // Never latch movement keys while Cmd/Ctrl/Alt is held (macOS omits keyup after Cmd+key).
    if (!e.metaKey && !e.ctrlKey && !e.altKey) {
      keys.add(e.code);
    }
    if (e.repeat) return;
    if (e.code === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) jumpPrev = true;
      else jumpNext = true;
    }
    if ((e.code === 'KeyM' || e.code === 'KeyZ') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      strategicToggle = true;
    }
    if (e.code === 'Escape' || (e.code === 'KeyP' && !e.ctrlKey && !e.metaKey && !e.altKey)) {
      pausePressed = true;
    }
    if (e.code === 'KeyJ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      jetJump = true;
    }
    // Shift+C claims land. Also catch Shift+Ctrl/Cmd+C with preventDefault where allowed.
    if (e.code === 'KeyC' && e.shiftKey) {
      e.preventDefault();
      capturePressed = true;
    }
    if (e.code === 'KeyE' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      interactPressed = true;
    }
    if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey && !e.altKey && !typingTarget(e.target)) {
      e.preventDefault();
      seekerPressed = true;
    }
    const slot = digitSlot(e.code);
    if (slot) {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        groupAssign = slot;
      } else if (!e.altKey) {
        e.preventDefault();
        groupSelect = slot;
      }
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    keys.delete(e.code);
    if (e.code === 'MetaLeft' || e.code === 'MetaRight') keys.clear();
  };
  const onBlur = () => clearKeys();
  const onVisibility = () => {
    if (document.hidden) clearKeys();
  };
  const onMouseMove = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onMouseDown = (e: MouseEvent) => {
    if (e.button === 0) fireHeld = true;
    if (e.button === 2) secondaryHeld = true;
  };
  const onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) fireHeld = false;
    if (e.button === 2) secondaryHeld = false;
  };
  const onContext = (e: Event) => e.preventDefault();

  const onTouchStart = (e: TouchEvent) => {
    touchActive = true;
    const r = canvas.getBoundingClientRect();
    for (const t of Array.from(e.changedTouches)) {
      const x = t.clientX - r.left;
      const y = t.clientY - r.top;
      if (x < r.width * 0.45 && y > r.height * 0.45 && stickId < 0) {
        stickId = t.identifier;
        stickOrigin = { x, y };
        stickVec = { x: 0, y: 0 };
      } else if (aimTouchId < 0) {
        aimTouchId = t.identifier;
        pointer = { x, y };
        fireHeld = true;
      }
    }
  };
  const onTouchMove = (e: TouchEvent) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    for (const t of Array.from(e.touches)) {
      const x = t.clientX - r.left;
      const y = t.clientY - r.top;
      if (t.identifier === stickId) {
        const dx = x - stickOrigin.x;
        const dy = y - stickOrigin.y;
        const len = Math.hypot(dx, dy) || 1;
        const max = 54;
        const s = Math.min(max, len) / max;
        stickVec = { x: (dx / len) * s, y: (dy / len) * s };
      }
      if (t.identifier === aimTouchId) pointer = { x, y };
    }
  };
  const onTouchEnd = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === stickId) {
        stickId = -1;
        stickVec = { x: 0, y: 0 };
      }
      if (t.identifier === aimTouchId) {
        aimTouchId = -1;
        fireHeld = false;
      }
    }
  };

  return {
    get pointerWorld() {
      return pointerWorld;
    },
    get stick() {
      return { active: stickId >= 0, ox: stickOrigin.x, oy: stickOrigin.y, x: stickVec.x * 54, y: stickVec.y * 54 };
    },
    get touchActive() {
      return touchActive;
    },
    clearKeys,
    attach() {
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onBlur);
      document.addEventListener('visibilitychange', onVisibility);
      canvas.addEventListener('mousemove', onMouseMove);
      canvas.addEventListener('mousedown', onMouseDown);
      window.addEventListener('mouseup', onMouseUp);
      canvas.addEventListener('contextmenu', onContext);
      canvas.addEventListener('touchstart', onTouchStart, { passive: true });
      canvas.addEventListener('touchmove', onTouchMove, { passive: false });
      canvas.addEventListener('touchend', onTouchEnd);
      canvas.addEventListener('touchcancel', onTouchEnd);
    },
    detach() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('contextmenu', onContext);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
      canvas.removeEventListener('touchcancel', onTouchEnd);
    },
    sample(cam, viewW, viewH, unitId) {
      pointerWorld = screenToWorld(cam, pointer.x, pointer.y, viewW, viewH);
      const cmd = emptyCommand(unitId);
      let throttle = 0;
      let steer = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) throttle += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) throttle -= 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) steer -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) steer += 1;
      if (stickId >= 0) {
        throttle = Math.max(-1, Math.min(1, throttle - stickVec.y));
        steer = Math.max(-1, Math.min(1, steer + stickVec.x));
      }
      cmd.throttle = throttle;
      cmd.steer = steer;
      cmd.aimX = pointerWorld.x;
      cmd.aimY = pointerWorld.y;
      cmd.fire = fireHeld || keys.has('Space');
      cmd.secondary = secondaryHeld || keys.has('ShiftLeft') || keys.has('ShiftRight');
      cmd.interact = interactPressed;
      interactPressed = false;
      cmd.seeker = seekerPressed;
      seekerPressed = false;
      cmd.jumpNext = jumpNext;
      cmd.jumpPrev = jumpPrev;
      jumpNext = false;
      jumpPrev = false;
      return cmd;
    },
    consumeStrategicToggle() {
      const v = strategicToggle;
      strategicToggle = false;
      return v;
    },
    consumePause() {
      const v = pausePressed;
      pausePressed = false;
      return v;
    },
    consumeGroupAssign() {
      const v = groupAssign;
      groupAssign = 0;
      return v;
    },
    consumeGroupSelect() {
      const v = groupSelect;
      groupSelect = 0;
      return v;
    },
    consumeJetJump() {
      const v = jetJump;
      jetJump = false;
      return v;
    },
    consumeCapture() {
      const v = capturePressed;
      capturePressed = false;
      return v;
    },
    consumeInteract() {
      const v = interactPressed;
      interactPressed = false;
      return v;
    },
  };
}
