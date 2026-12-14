import { createSfx } from './audio/sfx';
import { createInputManager } from './input/inputManager';
import { LocalTransport } from './net';
import { addShake, createCamera, strategicRot, strategicZoom, tacticalZoom, updateCamera } from './render/camera';
import { createQuality, noteFps, setQualityLevel } from './render/quality';
import { renderWorld, resizeRenderer, type RenderContext } from './render/renderer';
import { buildTerrain, getTerrain } from './render/terrain';
import { clearTrails } from './render/trails';
import { clearSpriteCache } from './render/unitArt';
import {
  assignGroup,
  emptyControlGroups,
  fillDefaultGroups,
  groupUnit,
  pruneControlGroups,
  type ControlGroups,
} from './sim/controlGroups';
import { DT, createWorld, getControlled, stepWorld } from './sim/sim';
import type { DifficultyId, UnitCommand, WorldState } from './sim/types';
import { mountHud } from './ui/hud';
import { mountMenu } from './ui/menu';

async function loadFonts(): Promise<void> {
  if (!('fonts' in document)) return;
  try {
    await Promise.all([
      document.fonts.load('700 40px "Barlow Condensed"'),
      document.fonts.load('600 16px "Barlow Condensed"'),
      document.fonts.load('500 16px "Barlow Condensed"'),
      document.fonts.load('500 16px "Barlow"'),
      document.fonts.load('500 12px "IBM Plex Mono"'),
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

  const rc: RenderContext = { canvas, ctx, cam, quality, w: 0, h: 0, dpr: 1, avoid: [] };
  resizeRenderer(rc);

  let world: WorldState | null = null;
  let demo: WorldState | null = null;
  let demoFocus = 0;
  let demoPickT = 0;
  let running = false;
  let paused = false;
  let acc = 0;
  let last = performance.now();
  let fpsFrames = 0;
  let fpsT = 0;
  let frameN = 0;
  let pendingJump = false;
  let pendingGroupJump = 0;
  let groups: ControlGroups = emptyControlGroups();
  let freeCam = false;
  const coarsePointer = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

  const menu = mountMenu(uiRoot, quality.level, {
    onStart: (diff) => startGame(diff),
    onQuality: (q) => {
      setQualityLevel(quality, q);
      clearSpriteCache();
      resizeRenderer(rc);
    },
  });
  menu.setProgress(0);

  const hud = mountHud(uiRoot);
  hud.onJump = () => {
    pendingJump = true;
  };
  hud.onGroupSelect = (slot) => {
    pendingGroupJump = slot;
  };
  hud.onMap = () => {
    if (world) world.strategicView = !world.strategicView;
  };
  hud.onResume = () => {
    paused = false;
    hud.setPaused(false);
  };
  hud.onMenu = () => endToMenu();
  hud.onPause = () => {
    if (!world || world.phase !== 'playing') return;
    paused = !paused;
    hud.setPaused(paused);
  };

  input.attach();

  function newDemo(): void {
    demo = createWorld((Math.random() * 0xffffffff) >>> 0, 'war');
    clearTrails();
    demoFocus = 0;
    demoPickT = 0;
    const u = demo.units.find((x) => x.alive && x.id !== demo!.controlId);
    if (u) {
      cam.x = cam.targetX = u.x;
      cam.y = cam.targetY = u.y;
    }
  }

  void buildTerrain(createWorld(1, 'fleet').territories, (f) => menu.setProgress(f)).then(() => {
    menu.setProgress(1);
    newDemo();
  });

  function startGame(difficulty: DifficultyId): void {
    if (!getTerrain()) return;
    sfx.resume();
    clearTrails();
    const seed = (Math.random() * 0xffffffff) >>> 0;
    world = createWorld(seed, difficulty);
    groups = fillDefaultGroups(world);
    // Drop any digit presses that queued while the menu was up.
    input.consumeGroupAssign();
    input.consumeGroupSelect();
    pendingGroupJump = 0;
    pendingJump = false;
    freeCam = false;
    hud.kills = 0;
    hud.resetAlerts();
    running = true;
    paused = false;
    acc = 0;
    menu.setVisible(false);
    hud.root.classList.remove('hidden');
    hud.setPaused(false);
    const u = getControlled(world);
    const z = tacticalZoom(rc.w, rc.h);
    cam.zoom = cam.targetZoom = z;
    cam.rot = cam.targetRot = 0;
    if (u) {
      cam.x = cam.targetX = u.x;
      cam.y = cam.targetY = u.y;
    }
  }

  function endToMenu(): void {
    running = false;
    world = null;
    groups = emptyControlGroups();
    pendingGroupJump = 0;
    document.body.classList.remove('map-open');
    hud.root.classList.add('hidden');
    hud.setPaused(false);
    menu.setVisible(true);
    newDemo();
  }

  function bindOrSelectGroup(slot: number, assign: boolean): void {
    if (!world || slot < 1 || slot > 9) return;
    if (assign) {
      const u = getControlled(world);
      if (!u) return;
      assignGroup(groups, slot, u.id);
      world.message = `Bound ${slot}: ${u.name}.`;
      world.messageT = 1.6;
      return;
    }
    const u = groupUnit(groups, slot, world);
    if (!u) {
      world.message = `Group ${slot} empty.`;
      world.messageT = 1.2;
      return;
    }
    pendingGroupJump = slot;
  }

  window.addEventListener('resize', () => resizeRenderer(rc));

  window.__BWC = {
    world: () => (running ? world : demo),
    start: (d = 'fleet') => startGame(d),
    setQuality: (q) => {
      setQualityLevel(quality, q);
      clearSpriteCache();
      resizeRenderer(rc);
    },
    ready: () => !!getTerrain(),
    camera: () => cam,
    focus: (x, y, zoom) => {
      cam.x = cam.targetX = x;
      cam.y = cam.targetY = y;
      if (zoom) cam.zoom = cam.targetZoom = zoom;
      demoPickT = 1e9;
      freeCam = true;
    },
  };

  function handleEvents(w: WorldState): void {
    const me = getControlled(w);
    for (const ev of w.events) {
      const near = me ? Math.hypot(ev.x - me.x, ev.y - me.y) : 1e9;
      if (ev.type === 'fire') {
        const u = w.units.find((x) => x.id === ev.unitId);
        if (running) sfx.fire(u?.branch ?? 'sea');
        if (u && u.id === w.controlId) addShake(cam, u.kind === 'destroyer' || u.kind === 'cruiser' ? 1.1 : 0.5);
      } else if (ev.type === 'hit') {
        if (running) sfx.hit();
        if (ev.otherId === w.controlId) addShake(cam, 3);
        else if (near < 260) addShake(cam, 0.7);
      } else if (ev.type === 'kill') {
        if (running && ev.faction === w.playerFaction) hud.kills += 1;
        if (near < 700) addShake(cam, near < 220 ? 5 : 2.4);
      } else if (ev.type === 'capture') {
        if (running) sfx.capture();
      } else if (ev.type === 'jump') {
        if (running) sfx.jump();
      } else if (ev.type === 'splash') {
        if (running) sfx.splash();
      }
    }
  }

  function updateDemo(dt: number): void {
    if (!demo) return;
    if (demo.phase !== 'playing') {
      newDemo();
      return;
    }
    acc += dt;
    let steps = 0;
    while (acc >= DT && steps < 4) {
      stepWorld(demo, null);
      acc -= DT;
      steps++;
    }
    demoPickT -= dt;
    const cur = demo.units.find((u) => u.id === demoFocus && u.alive);
    if (!cur || demoPickT <= 0) {
      let best = -1;
      let bestU = cur ?? null;
      for (const u of demo.units) {
        if (!u.alive || u.faction === demo.playerFaction || u.branch === 'air') continue;
        let n = 0;
        for (const o of demo.units) {
          if (o.alive && o.faction !== u.faction && Math.hypot(o.x - u.x, o.y - u.y) < 420) n++;
        }
        const score = n * 3 + (u.kind === 'carrier' ? 2 : 0) + Math.random();
        if (score > best && u.id !== demoFocus) {
          best = score;
          bestU = u;
        }
      }
      if (bestU) demoFocus = bestU.id;
      demoPickT = 14;
    }
    const f = demo.units.find((u) => u.id === demoFocus && u.alive);
    const z = 1.05;
    cam.targetZoom = z;
    if (f) {
      const narrow = rc.w <= 760;
      cam.targetX = f.x - (narrow ? 0 : 240 / z);
      cam.targetY = f.y + (narrow ? (rc.h * 0.38) / z : 0);
    }
    handleEvents(demo);
    updateCamera(cam, dt, quality.reducedMotion);
    renderWorld(rc, demo, { chrome: false, overlays: false });
  }

  function frame(now: number): void {
    const rawDt = Math.min(0.05, (now - last) / 1000);
    last = now;
    frameN++;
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
      if (input.consumeStrategicToggle()) world.strategicView = !world.strategicView;

      const assignSlot = input.consumeGroupAssign();
      if (assignSlot) bindOrSelectGroup(assignSlot, true);
      const selectSlot = input.consumeGroupSelect();
      if (selectSlot) bindOrSelectGroup(selectSlot, false);

      const touch = input.touchActive || coarsePointer;
      hud.setTouch(touch);

      if (!paused && world.phase === 'playing') {
        acc += rawDt;
        let steps = 0;
        while (acc >= DT && steps < 5) {
          let cmd: UnitCommand = input.sample(cam, rc.w, rc.h, world.controlId);
          if (hud.fireHeld) cmd = { ...cmd, fire: true };
          if (pendingJump) {
            cmd = { ...cmd, jumpNext: true };
            pendingJump = false;
          }
          if (pendingGroupJump) {
            const target = groupUnit(groups, pendingGroupJump, world);
            if (target) cmd = { ...cmd, jumpId: target.id, jumpNext: false, jumpPrev: false };
            pendingGroupJump = 0;
          }
          stepWorld(world, cmd);
          pruneControlGroups(groups, world);
          handleEvents(world);
          acc -= DT;
          steps++;
        }
      } else {
        input.sample(cam, rc.w, rc.h, world.controlId);
        pruneControlGroups(groups, world);
      }

      const u = getControlled(world);
      if (freeCam) {
        /* screenshot tooling holds the camera */
      } else if (world.strategicView) {
        cam.targetX = world.config.mapWidth / 2;
        cam.targetY = world.config.mapHeight / 2;
        cam.targetZoom = strategicZoom(rc.w, rc.h);
        cam.targetRot = strategicRot(rc.w, rc.h);
      } else if (u) {
        cam.targetX = u.x;
        cam.targetY = u.y;
        cam.targetZoom = tacticalZoom(rc.w, rc.h);
        cam.targetRot = 0;
      }
      updateCamera(cam, rawDt, quality.reducedMotion);
      if (frameN % 20 === 0) rc.avoid = hud.rects();
      renderWorld(rc, world, {
        aim: touch ? null : input.pointerWorld,
        chrome: true,
        overlays: true,
      });
      hud.update(world, cam, rc.w, rc.h, groups);
      hud.setStick(input.stick, rc.h);
    } else if (getTerrain() && demo) {
      updateDemo(rawDt);
    } else {
      ctx.setTransform(rc.dpr, 0, 0, rc.dpr, 0, 0);
      ctx.fillStyle = '#0a2a44';
      ctx.fillRect(0, 0, rc.w, rc.h);
    }

    requestAnimationFrame(frame);
  }

  void loadFonts().then(() => requestAnimationFrame(frame));
}

main();
