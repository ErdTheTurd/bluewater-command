import { MAP_H, MAP_W } from '../sim/constants';
import { lerp } from '../sim/math';

export interface Camera {
  x: number;
  y: number;
  zoom: number;
  targetX: number;
  targetY: number;
  targetZoom: number;
}

export function createCamera(): Camera {
  return {
    x: MAP_W / 2,
    y: MAP_H / 2,
    zoom: 1,
    targetX: MAP_W / 2,
    targetY: MAP_H / 2,
    targetZoom: 1,
  };
}

export function updateCamera(cam: Camera, dt: number, strategic: boolean): void {
  cam.targetZoom = strategic ? 0.22 : cam.targetZoom < 0.4 ? 1 : cam.targetZoom;
  if (!strategic && cam.targetZoom < 0.5) cam.targetZoom = 1;
  const k = 1 - Math.pow(0.001, dt);
  cam.x = lerp(cam.x, cam.targetX, k);
  cam.y = lerp(cam.y, cam.targetY, k);
  cam.zoom = lerp(cam.zoom, cam.targetZoom, k * 1.2);
}

export function worldToScreen(
  cam: Camera,
  wx: number,
  wy: number,
  viewW: number,
  viewH: number,
): { x: number; y: number } {
  return {
    x: (wx - cam.x) * cam.zoom + viewW / 2,
    y: (wy - cam.y) * cam.zoom + viewH / 2,
  };
}

export function screenToWorld(
  cam: Camera,
  sx: number,
  sy: number,
  viewW: number,
  viewH: number,
): { x: number; y: number } {
  return {
    x: (sx - viewW / 2) / cam.zoom + cam.x,
    y: (sy - viewH / 2) / cam.zoom + cam.y,
  };
}
