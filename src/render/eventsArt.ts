/**
 * Hand-crafted tactical & chart visuals for:
 * - Island Upgrades (Coastal Battery, Repair Dock, Radar Tower)
 * - Island Supply Drops (crates + descending parachutes + amber beacons)
 * - Map Events (Storm Fronts with rain & lightning, Pirate Raiders, Rich Neutral Island beacons)
 */
import type {
  IslandUpgradeState,
  PirateRaider,
  StormFront,
  SupplyDrop,
  TerritoryDef,
} from '../sim/types';

const TAU = Math.PI * 2;

/** Draw installed upgrades directly on a land island in tactical view. */
export function drawIslandUpgrades(
  ctx: CanvasRenderingContext2D,
  t: TerritoryDef,
  up: IslandUpgradeState,
  ownerColor: string,
  time: number,
  zoom: number,
): void {
  if (!up.battery && !up.repairDock && !up.radar) return;
  const cx = t.depot.x;
  const cy = t.depot.y;

  // 1. Coastal Battery (southeast of depot)
  if (up.battery) {
    const bx = cx + 38;
    const by = cy + 26;
    ctx.save();
    ctx.translate(bx, by);

    // Sandbag / earthwork berm shadow
    ctx.fillStyle = 'rgba(8,14,10,0.34)';
    ctx.beginPath();
    ctx.arc(1.8, 2.4, 15.5, 0, TAU);
    ctx.fill();

    // Concrete octagonal barbette
    ctx.fillStyle = '#7f8783';
    ctx.strokeStyle = '#3a423e';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8 + Math.PI / 8;
      const rx = Math.cos(a) * 14;
      const ry = Math.sin(a) * 14;
      if (i === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner blast apron
    ctx.fillStyle = '#5c6460';
    ctx.beginPath();
    ctx.arc(0, 0, 9.5, 0, TAU);
    ctx.fill();

    // Faction trim ring
    ctx.strokeStyle = ownerColor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 11.2, 0, TAU);
    ctx.stroke();

    // Rotating twin-gun armored turret
    const scanAng = Math.sin(time * 0.55 + t.id * 1.7) * 1.1 + t.dockAngle;
    ctx.rotate(scanAng);
    // Twin barrels
    ctx.fillStyle = '#262d30';
    ctx.fillRect(3, -3.6, 15, 2.2);
    ctx.fillRect(3, 1.4, 15, 2.2);
    // Brass muzzle bands
    ctx.fillStyle = '#c4a45a';
    ctx.fillRect(15.5, -3.6, 1.8, 2.2);
    ctx.fillRect(15.5, 1.4, 1.8, 2.2);
    // Turret casemate
    ctx.fillStyle = '#3a4449';
    ctx.strokeStyle = '#1c2225';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(-7, -6.5, 13.5, 13, 3);
    ctx.fill();
    ctx.stroke();
    // Hatch rivet detail
    ctx.fillStyle = '#59666c';
    ctx.beginPath();
    ctx.arc(-2, 0, 2.3, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // 2. Repair Dock (near quay for ports, or southwest of depot)
  if (up.repairDock) {
    const rx = t.kind === 'port' ? t.quay.x + Math.cos(t.dockAngle + 0.55) * 26 : cx - 42;
    const ry = t.kind === 'port' ? t.quay.y + Math.sin(t.dockAngle + 0.55) * 26 : cy + 28;
    ctx.save();
    ctx.translate(rx, ry);
    ctx.rotate(t.dockAngle);

    // Concrete drydock slipway apron
    ctx.fillStyle = 'rgba(6,12,16,0.32)';
    ctx.fillRect(-13, -10, 29, 23);
    ctx.fillStyle = '#6f777a';
    ctx.strokeStyle = '#2e363a';
    ctx.lineWidth = 1.2;
    ctx.fillRect(-14, -11, 28, 22);
    ctx.strokeRect(-14, -11, 28, 22);

    // Timber pier planking strips
    ctx.fillStyle = '#8b7355';
    ctx.fillRect(-11, -8, 22, 5);
    ctx.fillRect(-11, 3, 22, 5);

    // Workshop shed roof
    ctx.fillStyle = '#47555d';
    ctx.fillRect(-12, -4.5, 11, 9);
    ctx.strokeStyle = ownerColor;
    ctx.lineWidth = 1.3;
    ctx.strokeRect(-12, -4.5, 11, 9);

    // Harbor gantry crane jib (industrial ochre yellow)
    ctx.strokeStyle = '#d9a432';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(2, -9);
    ctx.lineTo(13, 0);
    ctx.lineTo(2, 9);
    ctx.stroke();
    ctx.fillStyle = '#eab842';
    ctx.fillRect(-1, -10.5, 5, 21);

    // Subtle green repair cross / beacon light
    const pulse = 0.55 + 0.45 * Math.sin(time * 4.2 + t.id);
    ctx.fillStyle = `rgba(94, 234, 152, ${(0.6 + 0.35 * pulse).toFixed(2)})`;
    ctx.fillRect(-8, -1.2, 4.4, 2.4);
    ctx.fillRect(-7, -2.2, 2.4, 4.4);
    ctx.restore();
  }

  // 3. Radar Tower (northwest of depot)
  if (up.radar) {
    const tx = cx - 34;
    const ty = cy - 30;
    ctx.save();
    ctx.translate(tx, ty);

    // Translucent radar sweep wedge (subtle, crisp naval green)
    const sweepAng = time * 1.9 + t.id * 0.9;
    if (zoom >= 0.42) {
      const sweepR = 54;
      const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, sweepR);
      grad.addColorStop(0, 'rgba(72, 224, 148, 0.22)');
      grad.addColorStop(1, 'rgba(72, 224, 148, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, sweepR, sweepAng - 0.52, sweepAng);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(110, 240, 170, 0.42)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(sweepAng) * sweepR, Math.sin(sweepAng) * sweepR);
      ctx.stroke();
    }

    // Shadow & concrete pad
    ctx.fillStyle = 'rgba(8,14,10,0.34)';
    ctx.fillRect(-8, -7, 19, 18);
    ctx.fillStyle = '#8b928e';
    ctx.strokeStyle = '#38403c';
    ctx.lineWidth = 1.1;
    ctx.fillRect(-9, -9, 18, 18);
    ctx.strokeRect(-9, -9, 18, 18);

    // Lattice tower frame
    ctx.strokeStyle = '#2d373b';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-6, -6);
    ctx.lineTo(6, 6);
    ctx.moveTo(6, -6);
    ctx.lineTo(-6, 6);
    ctx.stroke();

    // Faction base collar
    ctx.fillStyle = ownerColor;
    ctx.beginPath();
    ctx.arc(0, 0, 4.4, 0, TAU);
    ctx.fill();

    // Rotating parabolic radar dish
    ctx.rotate(sweepAng);
    ctx.strokeStyle = '#d9e3e8';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(-2, 0, 7.5, -0.95, 0.95);
    ctx.stroke();
    ctx.strokeStyle = '#53626a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-2, 0);
    ctx.lineTo(6.5, 0);
    ctx.stroke();
    ctx.fillStyle = '#66f0a8';
    ctx.beginPath();
    ctx.arc(6.5, 0, 1.5, 0, TAU);
    ctx.fill();

    ctx.restore();
  }
}

/** Hand-crafted supply drop crate with descending parachute and amber beacon. */
export function drawSupplyDrop(
  ctx: CanvasRenderingContext2D,
  s: SupplyDrop,
  time: number,
): void {
  const chute = s.chute ?? 1;
  const descending = chute < 1;
  const sway = descending ? Math.sin(time * 3.8 + s.id) * (1 - chute) * 9 : 0;
  const lift = descending ? (1 - chute) * 34 : 0;

  ctx.save();
  ctx.translate(s.x, s.y);

  // Ground pulsing amber/gold beacon ring
  const pulse = (time * 1.15 + s.id * 0.31) % 1;
  ctx.strokeStyle = `rgba(245, 184, 52, ${((1 - pulse) * 0.65).toFixed(2)})`;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 9 + pulse * 18, 0, TAU);
  ctx.stroke();

  // Ground shadow
  ctx.fillStyle = 'rgba(6, 12, 16, 0.34)';
  ctx.beginPath();
  ctx.ellipse(2, 3, 9 - (1 - chute) * 2.5, 5.5 - (1 - chute) * 1.5, 0, 0, TAU);
  ctx.fill();

  // Crate position (elevated while parachuting)
  ctx.translate(sway, -lift);

  // Parachute canopy & suspension lines while descending
  if (descending) {
    ctx.strokeStyle = 'rgba(220, 224, 212, 0.72)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-5, -5);
    ctx.lineTo(-14, -22);
    ctx.moveTo(0, -5);
    ctx.lineTo(0, -25);
    ctx.moveTo(5, -5);
    ctx.lineTo(14, -22);
    ctx.stroke();

    // Ribbed olive-canvas canopy
    ctx.fillStyle = '#c8c0a6';
    ctx.strokeStyle = '#5c5848';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0, -20, 15, Math.PI, 0, false);
    ctx.quadraticCurveTo(7, -23, 0, -20);
    ctx.quadraticCurveTo(-7, -23, -15, -20);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Amber stripe on canopy
    ctx.fillStyle = '#d98c24';
    ctx.beginPath();
    ctx.arc(0, -20, 15, Math.PI * 1.32, Math.PI * 1.68, false);
    ctx.lineTo(4, -21);
    ctx.lineTo(-4, -21);
    ctx.closePath();
    ctx.fill();
  }

  // Military supply crate body
  const bodyColor =
    s.kind === 'coins'
      ? '#b88928'
      : s.kind === 'repair'
        ? '#3f7d58'
        : s.kind === 'ammo'
          ? '#8c5236'
          : '#6b7346';
  const trimColor =
    s.kind === 'coins'
      ? '#f5d26a'
      : s.kind === 'repair'
        ? '#86f0ad'
        : s.kind === 'ammo'
          ? '#f2a65a'
          : '#e8c468';

  ctx.fillStyle = '#242923';
  ctx.fillRect(-8, -7, 16, 14);
  ctx.fillStyle = bodyColor;
  ctx.fillRect(-7, -6, 14, 12);
  // Stenciled brass straps
  ctx.fillStyle = trimColor;
  ctx.fillRect(-7, -2, 14, 1.5);
  ctx.fillRect(-7, 1.5, 14, 1.5);
  ctx.fillRect(-4.5, -6, 1.4, 12);
  ctx.fillRect(3.1, -6, 1.4, 12);

  // Corner highlight
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 0.8;
  ctx.strokeRect(-7, -6, 14, 12);

  ctx.restore();
}

/** Golden beacon on the Rich Neutral Island in tactical view. */
export function drawRichIslandBeacon(
  ctx: CanvasRenderingContext2D,
  t: TerritoryDef,
  time: number,
): void {
  const cx = t.depot.x;
  const cy = t.depot.y;
  ctx.save();
  ctx.translate(cx, cy);

  const p1 = (time * 0.7) % 1;
  const p2 = (time * 0.7 + 0.5) % 1;

  for (const p of [p1, p2]) {
    ctx.strokeStyle = `rgba(248, 198, 62, ${((1 - p) * 0.72).toFixed(2)})`;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, 26 + p * 68, 0, TAU);
    ctx.stroke();
  }

  // Soft warm gold glow over the depot
  const grad = ctx.createRadialGradient(0, 0, 6, 0, 0, 48);
  grad.addColorStop(0, 'rgba(255, 214, 88, 0.34)');
  grad.addColorStop(1, 'rgba(255, 190, 40, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 48, 0, TAU);
  ctx.fill();

  // Gilded resource crates beside the depot
  for (const [ox, oy] of [[-18, 16], [-11, 20], [-22, 22]]) {
    ctx.fillStyle = '#3d2c0b';
    ctx.fillRect(ox - 4, oy - 3, 8, 6);
    ctx.fillStyle = '#e5b23a';
    ctx.fillRect(ox - 3.2, oy - 2.2, 6.4, 4.4);
  }
  ctx.restore();
}

/** Hand-crafted fast crimson-and-black pirate raider gunboat. */
export function drawPirateRaider(
  ctx: CanvasRenderingContext2D,
  p: PirateRaider,
  time: number,
): void {
  ctx.save();
  ctx.translate(p.x, p.y);

  // Subtle wake foam behind the raider
  ctx.save();
  ctx.rotate(p.angle);
  ctx.strokeStyle = 'rgba(215, 238, 250, 0.38)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-12, -3);
  ctx.lineTo(-26, -8);
  ctx.moveTo(-12, 3);
  ctx.lineTo(-26, 8);
  ctx.stroke();

  // Hull shadow
  ctx.fillStyle = 'rgba(4, 10, 16, 0.42)';
  ctx.beginPath();
  ctx.moveTo(18, 2);
  ctx.lineTo(6, 9);
  ctx.lineTo(-14, 7.5);
  ctx.lineTo(-16, 2);
  ctx.lineTo(-14, -4.5);
  ctx.lineTo(6, -5.5);
  ctx.closePath();
  ctx.fill();

  // Sleek dark charcoal hull
  ctx.fillStyle = '#1f2328';
  ctx.strokeStyle = '#0c0f12';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(17, 0);
  ctx.lineTo(6, 6.8);
  ctx.lineTo(-15, 5.6);
  ctx.lineTo(-17, 0);
  ctx.lineTo(-15, -5.6);
  ctx.lineTo(6, -6.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Crimson raider gunwale stripes
  ctx.strokeStyle = '#d9363e';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(12, -3.5);
  ctx.lineTo(-12, -4.2);
  ctx.moveTo(12, 3.5);
  ctx.lineTo(-12, 4.2);
  ctx.stroke();

  // Armored deckhouse
  ctx.fillStyle = '#31373f';
  ctx.fillRect(-7, -3.6, 10, 7.2);
  ctx.fillStyle = '#b82830';
  ctx.fillRect(-5, -2.2, 4, 4.4);

  // Bow swivel gun
  ctx.fillStyle = '#4c545e';
  ctx.beginPath();
  ctx.arc(8, 0, 2.6, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#14171a';
  ctx.fillRect(8, -0.9, 8.5, 1.8);

  // Fluttering black-and-crimson forked raider pennant
  const flutter = Math.sin(time * 9 + p.id) * 1.8;
  ctx.fillStyle = '#141619';
  ctx.beginPath();
  ctx.moveTo(-4, 0);
  ctx.lineTo(-15, -3 + flutter);
  ctx.lineTo(-12, flutter * 0.5);
  ctx.lineTo(-15, 3 + flutter);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#e03b43';
  ctx.beginPath();
  ctx.arc(-8.5, flutter * 0.25, 1.4, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Health bar when damaged
  if (p.hp < p.maxHp) {
    const frac = Math.max(0, p.hp / p.maxHp);
    ctx.fillStyle = 'rgba(10, 14, 18, 0.78)';
    ctx.fillRect(-14, -17, 28, 4);
    ctx.fillStyle = '#e03b43';
    ctx.fillRect(-13, -16, 26 * frac, 2);
  }
  ctx.restore();
}

/** Hand-crafted moving ocean storm front with swirling squall bands, rain streaks, and lightning. */
export function drawStormFront(
  ctx: CanvasRenderingContext2D,
  s: StormFront,
  time: number,
): void {
  const fade = Math.min(1, s.life / 5, (s.maxLife - s.life + 1) / 4);
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.globalAlpha = fade;

  // Dark choppy ocean cloud shadow
  const grad = ctx.createRadialGradient(0, 0, s.radius * 0.12, 0, 0, s.radius);
  grad.addColorStop(0, 'rgba(14, 26, 44, 0.52)');
  grad.addColorStop(0.62, 'rgba(20, 38, 60, 0.34)');
  grad.addColorStop(1, 'rgba(20, 38, 60, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, s.radius, 0, TAU);
  ctx.fill();

  // Swirling squall bands
  ctx.save();
  ctx.rotate(time * 0.35 * s.spin + s.id);
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6;
    const r = s.radius * (0.34 + (i % 3) * 0.2);
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(140, 178, 214, 0.24)' : 'rgba(190, 218, 240, 0.16)';
    ctx.lineWidth = 4.5 - (i % 3);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, r, a, a + 1.35);
    ctx.stroke();
  }
  ctx.restore();

  // Crisp diagonal rain streaks
  ctx.strokeStyle = 'rgba(186, 216, 242, 0.28)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  const count = 26;
  for (let i = 0; i < count; i++) {
    const seed = s.id * 37 + i * 19.7;
    const ang = (seed % 6.28) + time * 0.08 * s.spin;
    const distR = ((seed * 13.3 + time * 42) % (s.radius * 0.85));
    const rx = Math.cos(ang) * distR;
    const ry = Math.sin(ang) * distR;
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx - 9, ry + 14);
  }
  ctx.stroke();

  // Forked lightning flash
  if (s.flash > 0.12) {
    ctx.save();
    ctx.globalAlpha = fade * s.flash * 0.85;
    // Bright cloud illumination flash
    const fGrad = ctx.createRadialGradient(0, 0, 10, 0, 0, s.radius * 0.65);
    fGrad.addColorStop(0, 'rgba(218, 242, 255, 0.45)');
    fGrad.addColorStop(1, 'rgba(180, 224, 255, 0)');
    ctx.fillStyle = fGrad;
    ctx.beginPath();
    ctx.arc(0, 0, s.radius * 0.65, 0, TAU);
    ctx.fill();

    // Jagged bolt
    const bx = Math.sin(s.id * 3.1 + Math.floor(time * 4)) * s.radius * 0.28;
    const by = Math.cos(s.id * 2.3 + Math.floor(time * 4)) * s.radius * 0.28;
    ctx.strokeStyle = '#e8f7ff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(bx - 16, by - 44);
    ctx.lineTo(bx + 4, by - 18);
    ctx.lineTo(bx - 8, by - 6);
    ctx.lineTo(bx + 12, by + 26);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}
