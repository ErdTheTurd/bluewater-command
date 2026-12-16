import type { TerritoryDef } from '../sim/types';

export interface Clearing {
  x: number;
  y: number;
  r: number;
}

/** Circles kept free of trees around each installation. */
export function clearings(t: TerritoryDef): Clearing[] {
  const out: Clearing[] = [];
  if (t.kind === 'port') {
    const dx = Math.cos(t.dockAngle);
    const dy = Math.sin(t.dockAngle);
    for (let k = -10; k <= 90; k += 20) out.push({ x: t.quay.x - dx * k, y: t.quay.y - dy * k, r: 50 });
    out.push({ x: t.depot.x, y: t.depot.y, r: 56 });
  } else if (t.kind === 'airbase') {
    const ax = Math.cos(t.axis);
    const ay = Math.sin(t.axis);
    for (let k = -110; k <= 110; k += 28) out.push({ x: t.depot.x + ax * k, y: t.depot.y + ay * k, r: 32 });
    for (let k = -60; k <= 30; k += 30)
      out.push({ x: t.depot.x + ax * k - ay * 52, y: t.depot.y + ay * k + ax * 52, r: 40 });
  } else if (t.kind === 'land') {
    out.push({ x: t.depot.x, y: t.depot.y, r: 78 });
    out.push({ x: t.depot.x - 48, y: t.depot.y - 36, r: 22 });
    out.push({ x: t.depot.x + 50, y: t.depot.y + 30, r: 22 });
    if (t.hasRunway) {
      const ax = Math.cos(t.axis);
      const ay = Math.sin(t.axis);
      for (let k = -70; k <= 70; k += 28) out.push({ x: t.depot.x + ax * k, y: t.depot.y + ay * k, r: 26 });
    }
  }
  if (t.kind === 'port' && t.hasRunway) {
    const ax = Math.cos(t.axis);
    const ay = Math.sin(t.axis);
    for (let k = -70; k <= 70; k += 28) {
      out.push({
        x: t.depot.x + ax * k - ay * 36,
        y: t.depot.y + ay * k + ax * 36,
        r: 26,
      });
    }
  }
  return out;
}

function frame(ctx: CanvasRenderingContext2D, x: number, y: number, ang: number, fn: () => void): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  fn();
  ctx.restore();
}

function box(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  top: string,
  edge: string,
): void {
  ctx.fillStyle = 'rgba(8,14,10,0.28)';
  ctx.fillRect(x + 1.2, y + 1.8, w, h);
  ctx.fillStyle = edge;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = top;
  ctx.fillRect(x + 0.7, y + 0.7, w - 1.4, h - 1.4);
}

const CONTAINERS = ['#8a4b3c', '#3f6a85', '#c0a15a', '#5b7a58', '#a3a8aa', '#6d4f75'];

function drawFlag(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, big: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(big, big);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(1.5, 2, 3, 1.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#2a3237';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -17);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0.4, -17);
  ctx.lineTo(10, -14.8);
  ctx.lineTo(0.4, -11.6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(10,16,20,0.7)';
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.restore();
}

function drawPort(ctx: CanvasRenderingContext2D, t: TerritoryDef, time: number): void {
  if (t.hasRunway) drawShortRunway(ctx, t, 42);
  frame(ctx, t.quay.x, t.quay.y, t.dockAngle, () => {
    // Quay apron
    ctx.fillStyle = 'rgba(8,14,10,0.25)';
    ctx.fillRect(-58 + 1.5, -47 + 2, 62, 94);
    ctx.fillStyle = '#7f8482';
    ctx.fillRect(-58, -47, 62, 94);
    ctx.fillStyle = '#a9aeab';
    ctx.fillRect(-57, -46, 60, 92);
    ctx.strokeStyle = 'rgba(70,76,74,0.5)';
    ctx.lineWidth = 0.5;
    for (let y = -40; y <= 40; y += 16) {
      ctx.beginPath();
      ctx.moveTo(-57, y);
      ctx.lineTo(3, y);
      ctx.stroke();
    }
    // Finger piers
    for (const py of [-31, 31]) {
      ctx.fillStyle = 'rgba(6,24,34,0.35)';
      ctx.fillRect(2 + 1.5, py - 6 + 3, 46, 12);
      ctx.fillStyle = '#80857f';
      ctx.fillRect(2, py - 6, 46, 12);
      ctx.fillStyle = '#b1b5b0';
      ctx.fillRect(2, py - 5.2, 46, 10.4);
      ctx.fillStyle = '#5d6360';
      for (let x = 8; x < 46; x += 10) {
        ctx.beginPath();
        ctx.arc(x, py - 4, 0.9, 0, Math.PI * 2);
        ctx.arc(x, py + 4, 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Gantry cranes
    for (const py of [-31, 31]) {
      ctx.fillStyle = 'rgba(8,14,10,0.3)';
      ctx.fillRect(-6 + 2, py - 12 + 3, 4, 24);
      ctx.fillStyle = '#c9b06a';
      ctx.fillRect(-6, py - 12, 4, 24);
      ctx.fillStyle = '#8c7a45';
      ctx.fillRect(-6, py - 12, 4, 2);
      ctx.fillRect(-6, py + 10, 4, 2);
      ctx.fillStyle = '#3a4146';
      ctx.fillRect(-7, py - 2.2, 6, 4.4);
    }
    // Container stacks
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 3; col++) {
        const seed = (row * 7 + col * 3 + (t.id % 5)) % CONTAINERS.length;
        ctx.fillStyle = CONTAINERS[seed]!;
        const x = -52 + col * 13;
        const y = -30 + row * 12.5;
        ctx.fillRect(x, y, 11.5, 5);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(x, y, 11.5, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(x, y + 4, 11.5, 1);
        ctx.fillStyle = CONTAINERS[(seed + 2) % CONTAINERS.length]!;
        ctx.fillRect(x, y + 6, 11.5, 4.4);
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(x, y + 6, 11.5, 1);
      }
    }
    // Warehouses inland
    box(ctx, -100, -34, 34, 16, '#c8cbc7', '#868b88');
    box(ctx, -100, 16, 34, 16, '#c8cbc7', '#868b88');
    ctx.strokeStyle = 'rgba(90,96,94,0.7)';
    ctx.lineWidth = 0.5;
    for (let x = -96; x < -68; x += 5) {
      ctx.beginPath();
      ctx.moveTo(x, -33);
      ctx.lineTo(x, -19);
      ctx.moveTo(x, 17);
      ctx.lineTo(x, 31);
      ctx.stroke();
    }
    // Signal light on the pier head
    const blink = 0.5 + 0.5 * Math.sin(time * 3 + t.id);
    ctx.fillStyle = `rgba(255,120,90,${0.5 + blink * 0.5})`;
    ctx.beginPath();
    ctx.arc(46, -31, 1.1, 0, Math.PI * 2);
    ctx.arc(46, 31, 1.1, 0, Math.PI * 2);
    ctx.fill();
  });
  // Road from quay to depot
  ctx.strokeStyle = 'rgba(80,76,66,0.55)';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(t.quay.x - Math.cos(t.dockAngle) * 50, t.quay.y - Math.sin(t.dockAngle) * 50);
  ctx.lineTo(t.depot.x, t.depot.y);
  ctx.stroke();
}

function drawAirbase(ctx: CanvasRenderingContext2D, t: TerritoryDef): void {
  frame(ctx, t.depot.x, t.depot.y, t.axis, () => {
    // Apron + taxiway
    ctx.fillStyle = 'rgba(8,14,10,0.25)';
    ctx.fillRect(-72 + 1.5, 24 + 2, 84, 36);
    ctx.fillStyle = '#6a7076';
    ctx.fillRect(-72, 24, 84, 36);
    ctx.fillStyle = '#767c82';
    ctx.fillRect(-71, 25, 82, 34);
    ctx.fillStyle = '#585f65';
    ctx.fillRect(-34, 8, 9, 18);
    ctx.fillStyle = '#e1c35a';
    ctx.fillRect(-30, 9, 0.9, 17);

    // Runway: shoulders, asphalt, markings
    ctx.fillStyle = 'rgba(8,14,10,0.28)';
    ctx.fillRect(-110 + 1.5, -14 + 2.5, 220, 28);
    ctx.fillStyle = '#6a7076';
    ctx.fillRect(-110, -14, 220, 28);
    ctx.fillStyle = '#383e44';
    ctx.fillRect(-108, -10, 216, 20);
    ctx.fillStyle = '#41474d';
    ctx.fillRect(-108, -10, 216, 3);
    ctx.fillStyle = '#e9ecee';
    for (let x = -80; x < 80; x += 14) ctx.fillRect(x, -0.7, 8, 1.4);
    for (const s of [-1, 1]) {
      const edgeX = s * 104;
      for (let i = 0; i < 6; i++) {
        const y = -8.4 + i * 3.4;
        ctx.fillRect(s > 0 ? edgeX - 9 : edgeX + 1 - 0, y, 9, 1.8);
      }
      ctx.fillRect(s * 66 - 5, -5.6, 10, 2);
      ctx.fillRect(s * 66 - 5, 3.6, 10, 2);
      ctx.fillRect(s * 48 - 3, -4.8, 6, 1.4);
      ctx.fillRect(s * 48 - 3, 3.4, 6, 1.4);
    }
    ctx.fillStyle = 'rgba(233,236,238,0.9)';
    ctx.fillRect(-108, -10, 216, 0.7);
    ctx.fillRect(-108, 9.3, 216, 0.7);

    // Hangars
    for (let i = 0; i < 3; i++) {
      const x = -66 + i * 26;
      ctx.fillStyle = 'rgba(8,14,10,0.3)';
      ctx.fillRect(x + 1.5, 64 + 2, 22, 15);
      ctx.fillStyle = '#7d8388';
      ctx.fillRect(x, 64, 22, 15);
      ctx.fillStyle = '#b4babe';
      ctx.fillRect(x + 0.8, 64.8, 20.4, 13.4);
      ctx.strokeStyle = 'rgba(100,108,114,0.8)';
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      ctx.moveTo(x + 0.8, 71.5);
      ctx.lineTo(x + 21.2, 71.5);
      ctx.stroke();
    }
    // Parked jets
    for (let i = 0; i < 4; i++) {
      const x = -58 + i * 18;
      ctx.save();
      ctx.translate(x, 42);
      ctx.rotate(-Math.PI / 2 + (i % 2) * 0.12);
      ctx.scale(0.5, 0.5);
      ctx.fillStyle = 'rgba(8,14,10,0.3)';
      ctx.beginPath();
      ctx.moveTo(14, 2);
      ctx.lineTo(-4, 12);
      ctx.lineTo(-14, 4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#9aa2a8';
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(4, -2);
      ctx.lineTo(-4, -11);
      ctx.lineTo(-8, -11);
      ctx.lineTo(-9, -2);
      ctx.lineTo(-15, -1.4);
      ctx.lineTo(-15, 1.4);
      ctx.lineTo(-9, 2);
      ctx.lineTo(-8, 11);
      ctx.lineTo(-4, 11);
      ctx.lineTo(4, 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    // Tower + fuel tanks
    box(ctx, 22, 34, 8, 8, '#cfd4d7', '#80888d');
    ctx.fillStyle = '#4f7184';
    ctx.beginPath();
    ctx.arc(26, 38, 2.2, 0, Math.PI * 2);
    ctx.fill();
    for (const fy of [40, 56]) {
      ctx.fillStyle = 'rgba(8,14,10,0.3)';
      ctx.beginPath();
      ctx.arc(62 + 1.5, fy + 2, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#b9bec1';
      ctx.beginPath();
      ctx.arc(62, fy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#7f868a';
      ctx.lineWidth = 0.7;
      ctx.stroke();
      ctx.fillStyle = '#d6dadc';
      ctx.beginPath();
      ctx.arc(60.8, fy - 1.2, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
    // AA pads beside the apron
    ctx.fillStyle = '#5c6368';
    ctx.fillRect(-96, 28, 16, 16);
    ctx.fillRect(78, 28, 16, 16);
    ctx.fillStyle = '#7a8288';
    ctx.fillRect(-94, 30, 12, 12);
    ctx.fillRect(80, 30, 12, 12);
  });
  drawAaNest(ctx, t.depot.x + Math.cos(t.axis) * -100, t.depot.y + Math.sin(t.axis) * -100 + 36, t.axis);
  drawAaNest(ctx, t.depot.x + Math.cos(t.axis) * 90, t.depot.y + Math.sin(t.axis) * 90 + 36, t.axis + 0.6);
}

function drawAaNest(ctx: CanvasRenderingContext2D, x: number, y: number, ang: number): void {
  frame(ctx, x, y, ang, () => {
    ctx.fillStyle = 'rgba(8,14,10,0.28)';
    ctx.beginPath();
    ctx.arc(1.2, 1.6, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6a7168';
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8b9288';
    ctx.beginPath();
    ctx.arc(0, 0, 7.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4a5248';
    ctx.fillRect(-2.2, -14, 4.4, 16);
    ctx.fillStyle = '#c4c9c2';
    ctx.fillRect(-1.4, -13.2, 2.8, 12);
    ctx.fillStyle = '#3a4240';
    ctx.fillRect(-5.5, 4, 11, 3.2);
  });
}

/** Compact asphalt strip shared by ports and large land islands. */
function drawShortRunway(
  ctx: CanvasRenderingContext2D,
  t: TerritoryDef,
  offsetY: number,
): void {
  frame(ctx, t.depot.x, t.depot.y, t.axis, () => {
    ctx.save();
    ctx.translate(0, offsetY);
    // Shoulders + asphalt + centerline — same language as the airbase strip, just shorter.
    ctx.fillStyle = 'rgba(8,14,10,0.26)';
    ctx.fillRect(-78 + 1.4, -11 + 2.2, 156, 22);
    ctx.fillStyle = '#6a7076';
    ctx.fillRect(-78, -11, 156, 22);
    ctx.fillStyle = '#383e44';
    ctx.fillRect(-76, -8, 152, 16);
    ctx.fillStyle = '#41474d';
    ctx.fillRect(-76, -8, 152, 2.4);
    ctx.fillStyle = '#e9ecee';
    for (let x = -58; x < 58; x += 12) ctx.fillRect(x, -0.55, 7, 1.1);
    for (const s of [-1, 1]) {
      const edgeX = s * 72;
      for (let i = 0; i < 5; i++) {
        const y = -6.6 + i * 3.2;
        ctx.fillRect(s > 0 ? edgeX - 7 : edgeX + 1, y, 7, 1.5);
      }
    }
    ctx.fillStyle = 'rgba(233,236,238,0.85)';
    ctx.fillRect(-76, -8, 152, 0.55);
    ctx.fillRect(-76, 7.45, 152, 0.55);
    // Tiny tower stub so the strip reads as a real pad, not a road.
    box(ctx, 52, 14, 6, 6, '#cfd4d7', '#80888d');
    ctx.restore();
  });
}

function drawDepot(ctx: CanvasRenderingContext2D, t: TerritoryDef): void {
  if (t.hasRunway) drawShortRunway(ctx, t, -52);
  frame(ctx, t.depot.x, t.depot.y, 0.12 + (t.id % 4) * 0.35, () => {
    // Gravel yard
    ctx.fillStyle = 'rgba(8,14,10,0.2)';
    ctx.fillRect(-58 + 1.5, -42 + 2, 116, 84);
    ctx.fillStyle = '#8f8a74';
    ctx.fillRect(-58, -42, 116, 84);
    ctx.fillStyle = '#a39e86';
    ctx.fillRect(-56, -40, 112, 80);
    // Roads
    ctx.fillStyle = '#6d6a5c';
    ctx.fillRect(-58, -2.5, 116, 5);
    ctx.fillRect(-2.5, -42, 5, 84);
    ctx.fillStyle = 'rgba(230,220,170,0.5)';
    for (let x = -52; x < 52; x += 10) ctx.fillRect(x, -0.3, 5, 0.6);
    // Barracks & sheds
    box(ctx, -48, -36, 30, 12, '#c8c6bb', '#7e7c70');
    box(ctx, 14, -36, 30, 12, '#c8c6bb', '#7e7c70');
    box(ctx, -48, 16, 24, 14, '#bdbcae', '#76746a');
    box(ctx, 18, 14, 20, 10, '#c8c6bb', '#7e7c70');
    // Repair bay
    box(ctx, -18, -18, 28, 14, '#9aa39a', '#5f6860');
    ctx.fillStyle = 'rgba(60,90,70,0.45)';
    ctx.fillRect(-16, -16, 24, 10);
    // Ammo bunkers
    box(ctx, 36, -8, 14, 10, '#7a6a52', '#4e4436');
    box(ctx, 36, 6, 14, 10, '#7a6a52', '#4e4436');
    // Radar dome
    ctx.fillStyle = 'rgba(8,14,10,0.3)';
    ctx.beginPath();
    ctx.arc(-6 + 1.5, 28 + 2, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d9dde0';
    ctx.beginPath();
    ctx.arc(-6, 28, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#8a9298';
    ctx.lineWidth = 0.6;
    ctx.stroke();
    ctx.fillStyle = '#f2f4f5';
    ctx.beginPath();
    ctx.arc(-7.2, 26.8, 2.6, 0, Math.PI * 2);
    ctx.fill();
    // Vehicle park
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = '#5c6659';
      ctx.fillRect(22 + i * 5, 30, 4, 7);
    }
    // Fence
    ctx.strokeStyle = 'rgba(40,46,40,0.7)';
    ctx.lineWidth = 0.7;
    ctx.setLineDash([2, 1.6]);
    ctx.strokeRect(-58, -42, 116, 84);
    ctx.setLineDash([]);
  });
  // AA nests at the yard corners
  drawAaNest(ctx, t.depot.x - 48, t.depot.y - 36, -0.4);
  drawAaNest(ctx, t.depot.x + 50, t.depot.y + 30, 0.9);
}

/** Bake static facility geometry into an island-aligned canvas (no flag). */
export function bakeFacilities(
  a: { t: TerritoryDef; x0: number; y0: number; w: number; h: number; canvas: HTMLCanvasElement },
  res: number,
): HTMLCanvasElement | null {
  if (a.t.kind === 'sea') return null;
  const c = document.createElement('canvas');
  c.width = a.canvas.width;
  c.height = a.canvas.height;
  const ctx = c.getContext('2d')!;
  ctx.setTransform(res, 0, 0, res, -a.x0 * res, -a.y0 * res);
  if (a.t.kind === 'port') drawPort(ctx, a.t, 0);
  else if (a.t.kind === 'airbase') drawAirbase(ctx, a.t);
  else if (a.t.kind === 'land') drawDepot(ctx, a.t);
  return c;
}

export function drawOwnerFlag(
  ctx: CanvasRenderingContext2D,
  t: TerritoryDef,
  owner: string,
  zoom: number,
): void {
  if (t.kind === 'sea') return;
  const flagScale = Math.max(1, 0.55 / Math.max(zoom, 0.12));
  const fx = t.kind === 'airbase' ? t.depot.x + Math.cos(t.axis + Math.PI / 2) * 26 : t.depot.x;
  const fy = t.kind === 'airbase' ? t.depot.y + Math.sin(t.axis + Math.PI / 2) * 26 : t.depot.y;
  drawFlag(ctx, fx, fy, owner, Math.min(flagScale, 3.4));
}

export function drawFacility(
  ctx: CanvasRenderingContext2D,
  t: TerritoryDef,
  owner: string,
  time: number,
  zoom: number,
): void {
  if (t.kind === 'port') drawPort(ctx, t, time);
  else if (t.kind === 'airbase') drawAirbase(ctx, t);
  else if (t.kind === 'land') drawDepot(ctx, t);
  drawOwnerFlag(ctx, t, owner, zoom);
}
