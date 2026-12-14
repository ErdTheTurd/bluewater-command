import { createSfx } from './audio/sfx';
import { createInputManager } from './input/inputManager';
import { LocalTransport } from './net';
import { createCamera, updateCamera } from './render/camera';
import { createQuality, noteFps, setQualityLevel } from './render/quality';
import { invalidateMapCache } from './render/mapArt';
import { renderWorld, resizeRenderer, type RenderContext } from './render/renderer';
import { clearSpriteCache } from './render/sprites';
import { DT, createWorld, getControlled, stepWorld } from './sim/sim';
import type { DifficultyId, UnitCommand, WorldState } from './sim/types';
import { mountHud } from './ui/hud';
import { mountMenu } from './ui/menu';

async function loadFonts(): Promise<void> {
  if (!('fonts' in document)) return;
  try {
    await Promise.all([
      document.fonts.load('500 16px "Barlow Condensed"'),
      document.fonts.load('600 16px "Barlow Condensed"'),
      document.fonts.load('600 32px "Source Serif 4"'),
    ]);
  } catch {
    /* continue with fallbacks */
  }
}

function main(): void {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui-root') as HTMLElement;
  const ctx = canvas.getContext('2d')!;
  const quality = createQuality();
  const cam = createCamera();
  const input = createInputManager(canvas);
  const sfx = createSfx();
  const transport = new LocalTransport();
  void transport.connect('solo');

  const rc: RenderContext = { canvas, ctx, cam, quality, w: 0, h: 0 };
  resizeRenderer(rc);

  let world: WorldState | null = null;
  let running = false;
  let paused = false;
  let acc = 0;
  let last = performance.now();
  let fpsFrames = 0;
  let fpsT = 0;
  let pendingJump = false;
  let ownershipKey = '';
  const coarsePointer =
    typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

  const menu = mountMenu(uiRoot, quality.level, {
    onStart: (diff) => startGame(diff),
    onQuality: (q) => {
      setQualityLevel(quality, q);
      clearSpriteCache();
      resizeRenderer(rc);
    },
  });

  const hud = mountHud(uiRoot);
  hud.onJump = () => {
    pendingJump = true;
  };
  hud.onMap = () => {
    if (!world) return;
    world.strategicView = !world.strategicView;
  };
  hud.onFire = () => {
    /* sample loop reads hud.fireHeld */
  };
  hud.onResume = () => {
    paused = false;
    if (world && world.phase === 'playing') world.phase = 'playing';
    hud.setPaused(false);
  };
  hud.onMenu = () => {
    endToMenu();
  };

  input.attach();

  function startGame(difficulty: DifficultyId): void {
    sfx.resume();
    invalidateMapCache();
    clearSpriteCache();
    const seed = (Math.random() * 0xffffffff) >>> 0;
    world = createWorld(seed, difficulty);
    ownershipKey = world.ownership.join(',');
    running = true;
    paused = false;
    menu.setVisible(false);
    hud.root.classList.remove('hidden');
    hud.setPaused(false);
    const u = getControlled(world);
    if (u) {
      cam.x = cam.targetX = u.x;
      cam.y = cam.targetY = u.y;
      cam.zoom = cam.targetZoom = 1;
    }
  }

  function endToMenu(): void {
    running = false;
    world = null;
    hud.root.classList.add('hidden');
    hud.setPaused(false);
    menu.setVisible(true);
  }

  window.addEventListener('resize', () => resizeRenderer(rc));

  window.__BWC = {
    world: () => world,
    start: (d = 'fleet') => startGame(d),
    setQuality: (q) => {
      setQualityLevel(quality, q);
      clearSpriteCache();
      resizeRenderer(rc);
    },
  };

  function frame(now: number): void {
    const rawDt = Math.min(0.05, (now - last) / 1000);
    last = now;
    fpsFrames++;
    fpsT += rawDt;
    if (fpsT >= 1) {
      noteFps(quality, fpsFrames / fpsT);
      fpsFrames = 0;
      fpsT = 0;
    }

    if (running && world) {
      if (input.consumePause() && world.phase === 'playing') {
        paused = !paused;
        hud.setPaused(paused);
      }

      if (input.consumeStrategicToggle()) {
        world.strategicView = !world.strategicView;
      }

      hud.setTouch(input.touchActive || coarsePointer);

      if (!paused && world.phase === 'playing') {
        acc += rawDt;
        const maxSteps = 5;
        let steps = 0;
        while (acc >= DT && steps < maxSteps) {
          let cmd: UnitCommand = input.sample(cam, rc.w, rc.h, world.controlId);
          if (hud.fireHeld) cmd = { ...cmd, fire: true };
          if (pendingJump) {
            cmd = { ...cmd, jumpNext: true };
            pendingJump = false;
            sfx.jump();
          }
          const prevEvents = world.events.length;
          stepWorld(world, cmd);
          for (const ev of world.events) {
            if (ev.type === 'fire') {
              const u = world.units.find((x) => x.id === ev.unitId);
              sfx.fire(u?.branch ?? 'sea');
            } else if (ev.type === 'hit') sfx.hit();
            else if (ev.type === 'capture') sfx.capture();
            else if (ev.type === 'jump') sfx.jump();
            else if (ev.type === 'splash') sfx.splash();
          }
          void prevEvents;
          acc -= DT;
          steps++;
        }

        const key = world.ownership.join(',');
        if (key !== ownershipKey) {
          ownershipKey = key;
          invalidateMapCache();
        }
      } else {
        // Still sample to clear edge triggers
        input.sample(cam, rc.w, rc.h, world.controlId);
      }

      const u = getControlled(world);
      if (u && !world.strategicView) {
        cam.targetX = u.x;
        cam.targetY = u.y;
        cam.targetZoom = 1;
      } else if (world.strategicView) {
        cam.targetX = world.config.mapWidth / 2;
        cam.targetY = world.config.mapHeight / 2;
        cam.targetZoom = 0.22;
      }
      updateCamera(cam, rawDt, world.strategicView);
      renderWorld(rc, world);
      hud.update(world);
    } else {
      // Idle operations-chart backdrop
      ctx.fillStyle = '#0b2a3a';
      ctx.fillRect(0, 0, rc.w, rc.h);
      ctx.strokeStyle = 'rgba(90, 122, 136, 0.22)';
      ctx.lineWidth = 1;
      for (let x = 40; x < rc.w; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, rc.h);
        ctx.stroke();
      }
      for (let y = 40; y < rc.h; y += 64) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(rc.w, y);
        ctx.stroke();
      }
      for (let i = 0; i < 8; i++) {
        ctx.strokeStyle = `rgba(120, 150, 160, ${0.12 + (i % 3) * 0.06})`;
        ctx.beginPath();
        ctx.ellipse(
          rc.w * 0.62,
          rc.h * 0.42,
          70 + i * 48,
          44 + i * 32,
          0.18,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      }
      // Ink coastline suggestion
      ctx.strokeStyle = 'rgba(196, 179, 146, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(rc.w * 0.05, rc.h * 0.7);
      ctx.quadraticCurveTo(rc.w * 0.25, rc.h * 0.55, rc.w * 0.4, rc.h * 0.72);
      ctx.quadraticCurveTo(rc.w * 0.55, rc.h * 0.88, rc.w * 0.75, rc.h * 0.65);
      ctx.stroke();
    }

    requestAnimationFrame(frame);
  }

  void loadFonts().then(() => requestAnimationFrame(frame));
}

main();
