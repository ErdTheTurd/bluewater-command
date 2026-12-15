import { UNIT_STATS } from '../constants';
import { clampToMap, landAt, nearestShore } from '../map';
import type { Escort, UnitState, WorldState } from '../types';
import { ESCORT_COUNT, ESCORT_SCALE } from './stats';
import { wrapBearing, wrapDelta } from '../wrap';

export function escortTarget(owner: UnitState, slot: number): { x: number; y: number } {
  const R = UNIT_STATS[owner.kind].radius * (owner.cmdSize || 1);
  const fx = Math.cos(owner.angle);
  const fy = Math.sin(owner.angle);
  const sx = -fy;
  const sy = fx;
  const along = slot === 2 ? -3.3 * R : -1.55 * R;
  const side = slot === 0 ? -2.0 * R : slot === 1 ? 2.0 * R : 0;
  return { x: owner.x + fx * along + sx * side, y: owner.y + fy * along + sy * side };
}

/** Keep fleet phantoms in water so they never sit on islands. */
function escortAfloat(world: WorldState, x: number, y: number): { x: number; y: number } {
  let px = x;
  let py = y;
  const margin = 14;
  for (let iter = 0; iter < 4; iter++) {
    let pushX = 0;
    let pushY = 0;
    let hits = 0;
    for (const t of world.territories) {
      if (t.kind === 'sea') continue;
      const shore = nearestShore(t.poly, px, py);
      const need = shore.inside ? shore.depth + margin : margin - shore.depth;
      if (need <= 0.05) continue;
      if (!shore.inside && shore.depth > margin + 4) continue;
      hits++;
      pushX += shore.nx * need;
      pushY += shore.ny * need;
    }
    if (!hits) break;
    px += pushX / hits;
    py += pushY / hits;
  }
  const c = clampToMap(px, py);
  if (landAt(world.territories, c.x, c.y)) {
    // Last resort: step outward from the island center-ish via shore normal.
    for (const t of world.territories) {
      if (t.kind === 'sea') continue;
      const shore = nearestShore(t.poly, c.x, c.y);
      if (shore.inside || shore.depth < margin) {
        return clampToMap(shore.x + shore.nx * (margin + 8), shore.y + shore.ny * (margin + 8));
      }
    }
  }
  return c;
}

export function syncEscorts(world: WorldState, dt: number): void {
  const owners = new Map<number, UnitState>();
  for (const u of world.units) {
    if (u.fleetOn && u.alive) owners.set(u.id, u);
  }
  const out: Escort[] = [];
  const have = new Set<string>();
  for (const e of world.escorts) {
    if (!owners.has(e.ownerId)) continue;
    have.add(e.ownerId + ':' + e.slot);
    out.push(e);
  }
  for (const o of owners.values()) {
    for (let slot = 0; slot < ESCORT_COUNT; slot++) {
      if (have.has(o.id + ':' + slot)) continue;
      const raw = escortTarget(o, slot);
      const p = escortAfloat(world, raw.x, raw.y);
      out.push({
        id: world.nextId++,
        ownerId: o.id,
        slot,
        x: p.x,
        y: p.y,
        vx: o.vx,
        vy: o.vy,
        angle: o.angle,
        bob: slot * 1.7,
      });
    }
  }
  const k = 1 - Math.exp(-dt * 6);
  for (const e of out) {
    const o = owners.get(e.ownerId)!;
    const raw = escortTarget(o, e.slot);
    const p = escortAfloat(world, raw.x, raw.y);
    const dlt = wrapDelta(e.x, e.y, p.x, p.y);
    if (Math.hypot(dlt.x, dlt.y) > 500) {
      e.x = p.x;
      e.y = p.y;
    } else {
      const mid = clampToMap(e.x + dlt.x * k, e.y + dlt.y * k);
      const wet = escortAfloat(world, mid.x, mid.y);
      e.x = wet.x;
      e.y = wet.y;
    }
    e.vx = o.vx;
    e.vy = o.vy;
    let da = o.angle - e.angle;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    e.angle += da * k;
    e.bob += dt;
  }
  world.escorts = out;
}

export function fireEscortVolley(
  world: WorldState,
  owner: UnitState,
  aimX: number,
  aimY: number,
  damage: number,
): void {
  const escorts = world.escorts.filter((e) => e.ownerId === owner.id);
  if (!escorts.length) return;
  const ang = wrapBearing(owner.x, owner.y, aimX, aimY);
  for (const e of escorts) {
    const r = UNIT_STATS[owner.kind].radius * ESCORT_SCALE;
    for (let i = 0; i < 2; i++) {
      const frac = i - 0.5;
      const ox = e.x + Math.cos(e.angle) * frac * r + Math.cos(ang) * r * 0.5;
      const oy = e.y + Math.sin(e.angle) * frac * r + Math.sin(ang) * r * 0.5;
      world.projectiles.push({
        id: world.nextId++,
        ownerId: owner.id,
        faction: owner.faction,
        x: ox,
        y: oy,
        vx: Math.cos(ang) * 360 + e.vx * 0.2,
        vy: Math.sin(ang) * 360 + e.vy * 0.2,
        life: 0.7,
        damage: damage * 0.45,
        kind: 'shell',
        homing: false,
        pathing: false,
        ownerBranch: owner.branch,
        turnRate: 0,
        targetId: 0,
        blast: 0,
      });
    }
  }
}
