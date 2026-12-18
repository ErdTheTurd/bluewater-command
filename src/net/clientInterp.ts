/**
 * Client-side interpolation, dead-reckoning, projectile stepping, and VFX ticking
 * so remote clients render smoothly at 60 FPS between 10-15 Hz host deltas.
 */

import { MAP_H, MAP_W, UNIT_STATS } from '../sim/constants';
import { angleDiff, clamp } from '../sim/math';
import type { UnitCommand, WorldState } from '../sim/types';
import { wrapCoord, wrapDelta1 } from '../sim/wrap';

interface UnitTarget {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  turret: number;
  age: number;
}

const SNAP_DIST = 180;
const MAX_EXTRAP_S = 1.3;

export class ClientInterpolator {
  private targets = new Map<number, UnitTarget>();

  /** Record authoritative targets from a snapshot or delta without snapping rendered coords. */
  ingest(world: WorldState, updatedIds?: ReadonlySet<number>): void {
    const live = new Set<number>();
    for (const u of world.units) {
      if (!u.alive) continue;
      live.add(u.id);
      if (updatedIds && !updatedIds.has(u.id) && this.targets.has(u.id)) continue;
      this.targets.set(u.id, {
        x: u.x,
        y: u.y,
        vx: u.vx,
        vy: u.vy,
        angle: u.angle,
        turret: u.turret,
        age: 0,
      });
    }
    for (const id of this.targets.keys()) {
      if (!live.has(id)) this.targets.delete(id);
    }
  }

  /** Advance visual state on the client by dt seconds. */
  step(world: WorldState, dt: number, localCmd: UnitCommand | null): void {
    const blend = 1 - Math.exp(-14 * dt);
    const localBlend = 1 - Math.exp(-10 * dt);

    for (const u of world.units) {
      if (!u.alive) continue;
      const t = this.targets.get(u.id);
      if (!t) continue;
      t.age = Math.min(t.age + dt, MAX_EXTRAP_S);
      // Extrapolate the authoritative target slightly using its velocity.
      const ex = wrapCoord(t.x + t.vx * t.age, MAP_W);
      const ey = wrapCoord(t.y + t.vy * t.age, MAP_H);

      if (u.id === world.controlId && localCmd && u.embarkedOn <= 0 && u.runwayId < 0) {
        // Light client-side helm prediction for responsive steering, gently corrected to host.
        const st = UNIT_STATS[u.kind];
        if (Math.abs(localCmd.steer) > 0.02) {
          u.angle += localCmd.steer * st.turnRate * dt * 0.7;
        }
        const desiredSpd = clamp(localCmd.throttle, -0.35, 1) * st.maxSpeed;
        const pvx = Math.cos(u.angle) * desiredSpd;
        const pvy = Math.sin(u.angle) * desiredSpd;
        u.x = wrapCoord(u.x + (u.vx * 0.65 + pvx * 0.35) * dt, MAP_W);
        u.y = wrapCoord(u.y + (u.vy * 0.65 + pvy * 0.35) * dt, MAP_H);
        const dx = wrapDelta1(ex - u.x, MAP_W);
        const dy = wrapDelta1(ey - u.y, MAP_H);
        if (dx * dx + dy * dy > SNAP_DIST * SNAP_DIST) {
          u.x = ex;
          u.y = ey;
        } else {
          u.x = wrapCoord(u.x + dx * localBlend, MAP_W);
          u.y = wrapCoord(u.y + dy * localBlend, MAP_H);
        }
        u.angle += angleDiff(u.angle, t.angle) * localBlend;
        u.turret += angleDiff(u.turret, t.turret) * blend;
      } else {
        const dx = wrapDelta1(ex - u.x, MAP_W);
        const dy = wrapDelta1(ey - u.y, MAP_H);
        if (dx * dx + dy * dy > SNAP_DIST * SNAP_DIST) {
          u.x = ex;
          u.y = ey;
          u.angle = t.angle;
          u.turret = t.turret;
        } else {
          u.x = wrapCoord(u.x + dx * blend, MAP_W);
          u.y = wrapCoord(u.y + dy * blend, MAP_H);
          u.angle += angleDiff(u.angle, t.angle) * blend;
          u.turret += angleDiff(u.turret, t.turret) * blend;
        }
      }
    }

    // Smoothly advance projectiles between deltas.
    for (let i = world.projectiles.length - 1; i >= 0; i--) {
      const p = world.projectiles[i]!;
      p.x = wrapCoord(p.x + p.vx * dt, MAP_W);
      p.y = wrapCoord(p.y + p.vy * dt, MAP_H);
      p.life -= dt;
      if (p.life <= 0) world.projectiles.splice(i, 1);
    }

    // Tick visual effects and HUD toast timer on the client.
    for (let i = world.effects.length - 1; i >= 0; i--) {
      const e = world.effects[i]!;
      e.life -= dt;
      if (e.life <= 0) world.effects.splice(i, 1);
    }
    if (world.messageT > 0) world.messageT = Math.max(0, world.messageT - dt);
  }

  clear(): void {
    this.targets.clear();
  }
}
