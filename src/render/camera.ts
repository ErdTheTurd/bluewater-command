import { MAP_H, MAP_W } from '../sim/constants';
import { clamp, lerp } from '../sim/math';
import { wrapCoord, wrapDelta1 } from '../sim/wrap';

export interface Camera {
  x: number;
  y: number;
  zoom: number;
  /** View rotation in radians; the theater map turns upright-portrait on tall screens. */
  rot: number;
  targetRot: number;
  targetX: number;
  targetY: number;
  targetZoom: number;
  /** Shake amplitude in screen pixels; decays on its own. */
  shake: number;
  shakeX: number;
  shakeY: number;
}

export function createCamera(): Camera {
  return {
    x: MAP_W / 2,
    y: MAP_H / 2,
    zoom: 1,
    rot: 0,
    targetRot: 0,
    targetX: MAP_W / 2,
    targetY: MAP_H / 2,
    targetZoom: 1,
    shake: 0,
    shakeX: 0,
    shakeY: 0,
  };
}

/** Gameplay zoom: ships should read clearly on both a desktop and a phone. */
export function tacticalZoom(viewW: number, viewH: number): number {
  return clamp(Math.min(viewW, viewH) / 520, 0.95, 1.5);
}

/** Zoom at which the whole theater fits the screen. */
export function strategicZoom(viewW: number, viewH: number): number {
  if (strategicRot(viewW, viewH) !== 0) return Math.min(viewW / MAP_H, viewH / MAP_W) * 0.96;
  return Math.min(viewW / MAP_W, viewH / MAP_H) * 0.94;
}

/** Tall screens show the theater turned a quarter so the long axis runs down the screen. */
export function strategicRot(viewW: number, viewH: number): number {
  return viewH > viewW * 1.15 ? Math.PI / 2 : 0;
}

export function addShake(cam: Camera, amount: number): void {
  cam.shake = Math.min(14, cam.shake + amount);
}

/**
 * Smooth follow on the torus: lerp along the shortest wrapped delta so the
 * camera never snaps when the focus unit crosses a seam.
 */
export function updateCamera(cam: Camera, dt: number, reduced: boolean): void {
  const k = 1 - Math.pow(0.001, dt);
  const dx = wrapDelta1(cam.targetX - cam.x, MAP_W);
  const dy = wrapDelta1(cam.targetY - cam.y, MAP_H);
  cam.x = wrapCoord(cam.x + dx * k, MAP_W);
  cam.y = wrapCoord(cam.y + dy * k, MAP_H);
  cam.zoom = lerp(cam.zoom, cam.targetZoom, Math.min(1, k * 1.2));
  cam.rot = reduced ? cam.targetRot : lerp(cam.rot, cam.targetRot, Math.min(1, k * 1.2));
  if (Math.abs(cam.rot - cam.targetRot) < 0.002) cam.rot = cam.targetRot;
  cam.shake *= Math.exp(-9 * dt);
  if (cam.shake < 0.05 || reduced) {
    cam.shake = 0;
    cam.shakeX = 0;
    cam.shakeY = 0;
  } else {
    cam.shakeX = (Math.random() - 0.5) * 2 * cam.shake;
    cam.shakeY = (Math.random() - 0.5) * 2 * cam.shake;
  }
}

export function worldToScreen(
  cam: Camera,
  wx: number,
  wy: number,
  viewW: number,
  viewH: number,
): { x: number; y: number } {
  const c = Math.cos(cam.rot);
  const sn = Math.sin(cam.rot);
  const dx = wrapDelta1(wx - cam.x, MAP_W) * cam.zoom;
  const dy = wrapDelta1(wy - cam.y, MAP_H) * cam.zoom;
  return { x: dx * c - dy * sn + viewW / 2, y: dx * sn + dy * c + viewH / 2 };
}

export function screenToWorld(
  cam: Camera,
  sx: number,
  sy: number,
  viewW: number,
  viewH: number,
): { x: number; y: number } {
  const c = Math.cos(cam.rot);
  const sn = Math.sin(cam.rot);
  const dx = sx - viewW / 2;
  const dy = sy - viewH / 2;
  return {
    x: wrapCoord((dx * c + dy * sn) / cam.zoom + cam.x, MAP_W),
    y: wrapCoord((-dx * sn + dy * c) / cam.zoom + cam.y, MAP_H),
  };
}
