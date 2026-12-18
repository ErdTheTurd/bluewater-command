import type { UnitCommand } from './types';

/** Empty command — bots and humans share this shape. */
export function emptyCommand(unitId = 0): UnitCommand {
  return {
    unitId,
    throttle: 0,
    steer: 0,
    aimX: 0,
    aimY: 0,
    fire: false,
    secondary: false,
    interact: false,
    seeker: false,
    jumpNext: false,
    jumpPrev: false,
    jumpId: 0,
  };
}

export function clampCommand(c: UnitCommand): UnitCommand {
  return {
    unitId: c.unitId | 0,
    throttle: Math.max(-1, Math.min(1, c.throttle)),
    steer: Math.max(-1, Math.min(1, c.steer)),
    aimX: c.aimX,
    aimY: c.aimY,
    fire: !!c.fire,
    secondary: !!c.secondary,
    interact: !!c.interact,
    seeker: !!c.seeker,
    jumpNext: !!c.jumpNext,
    jumpPrev: !!c.jumpPrev,
    jumpId: c.jumpId | 0,
  };
}

/**
 * Compact wire form: [unitId, throttle*100, steer*100, aimX*10, aimY*10, flags, jumpId]
 * flags: bit0 fire, bit1 secondary, bit2 jumpNext, bit3 jumpPrev, bit4 interact, bit5 seeker
 */
export type CommandTuple = [
  unitId: number,
  throttleCenti: number,
  steerCenti: number,
  aimXDeci: number,
  aimYDeci: number,
  flags: number,
  jumpId: number,
];

export function commandToTuple(c: UnitCommand): CommandTuple {
  let flags = 0;
  if (c.fire) flags |= 1;
  if (c.secondary) flags |= 2;
  if (c.jumpNext) flags |= 4;
  if (c.jumpPrev) flags |= 8;
  if (c.interact) flags |= 16;
  if (c.seeker) flags |= 32;
  return [
    c.unitId | 0,
    Math.round(c.throttle * 100),
    Math.round(c.steer * 100),
    Math.round(c.aimX * 10),
    Math.round(c.aimY * 10),
    flags,
    c.jumpId | 0,
  ];
}

export function commandFromTuple(t: CommandTuple): UnitCommand {
  const flags = t[5] | 0;
  return {
    unitId: t[0] | 0,
    throttle: (t[1] | 0) / 100,
    steer: (t[2] | 0) / 100,
    aimX: (t[3] | 0) / 10,
    aimY: (t[4] | 0) / 10,
    fire: (flags & 1) !== 0,
    secondary: (flags & 2) !== 0,
    jumpNext: (flags & 4) !== 0,
    jumpPrev: (flags & 8) !== 0,
    interact: (flags & 16) !== 0,
    seeker: (flags & 32) !== 0,
    jumpId: t[6] | 0,
  };
}
