/**
 * Crisp hand-crafted inline SVG naval medal badges for the end-of-match screen.
 * No emoji; clean geometric ribbons, brass/silver/gold medallions, and emblems.
 */
import type { MedalIcon } from '../sim/medals';

const TIER_COLORS = {
  gold: { rim: '#f5c542', face: '#d49a1a', hi: '#ffe58f', ribA: '#1d4ed8', ribB: '#f5c542' },
  silver: { rim: '#d6e0e8', face: '#93a4b3', hi: '#f1f5f9', ribA: '#2b5876', ribB: '#cbd5e1' },
  bronze: { rim: '#e09b63', face: '#a66232', hi: '#f6c397', ribA: '#6b3a2e', ribB: '#d68c54' },
} as const;

function iconPath(icon: MedalIcon): string {
  switch (icon) {
    case 'island':
      // Island silhouette + flag
      return '<path d="M12 31 Q20 24 28 31 Z" fill="#18222a"/><path d="M20 26 V16 L27 19 L20 22" stroke="#18222a" stroke-width="1.8" fill="none" stroke-linejoin="round"/>';
    case 'treaty':
      // Interlocked rings
      return '<circle cx="17" cy="24" r="4.5" stroke="#18222a" stroke-width="2" fill="none"/><circle cx="23" cy="24" r="4.5" stroke="#18222a" stroke-width="2" fill="none"/>';
    case 'fleet':
      // Crosshair / naval star
      return '<circle cx="20" cy="24" r="5.5" stroke="#18222a" stroke-width="1.8" fill="none"/><path d="M20 16 V32 M12 24 H28" stroke="#18222a" stroke-width="1.8"/>';
    case 'supply':
      // Parachute crate
      return '<path d="M14 21 A6 6 0 0 1 26 21 Z" fill="#18222a"/><path d="M15 21 L18 26 M25 21 L22 26" stroke="#18222a" stroke-width="1.3"/><rect x="16.5" y="26" width="7" height="5" fill="#18222a"/>';
    case 'builder':
      // Turret / bastion gear
      return '<polygon points="20,17 26,20.5 26,27.5 20,31 14,27.5 14,20.5" fill="none" stroke="#18222a" stroke-width="2"/><circle cx="20" cy="24" r="2.5" fill="#18222a"/>';
    case 'pirate':
      // Crossed cutlasses / chevron
      return '<path d="M14 19 L26 29 M26 19 L14 29" stroke="#18222a" stroke-width="2.2" stroke-linecap="round"/><circle cx="20" cy="24" r="2" fill="#18222a"/>';
    case 'secret':
      // Classified star emblem
      return '<polygon points="20,16.5 22,21.5 27.5,21.8 23.2,25 24.6,30.2 20,27.2 15.4,30.2 16.8,25 12.5,21.8 18,21.5" fill="#18222a"/>';
    case 'gold':
      // Compass diamond
      return '<polygon points="20,16 26,24 20,32 14,24" fill="#18222a"/><circle cx="20" cy="24" r="2.2" fill="#ffe58f"/>';
  }
}

export function renderMedalSvg(icon: MedalIcon, tier: 'gold' | 'silver' | 'bronze'): string {
  const c = TIER_COLORS[tier];
  return `<svg class="medal-svg" viewBox="0 0 40 42" width="38" height="40" aria-hidden="true">
    <path d="M12 2 H28 L25 15 H15 Z" fill="${c.ribA}" stroke="#0b1218" stroke-width="1"/>
    <rect x="18" y="2" width="4" height="13" fill="${c.ribB}"/>
    <circle cx="20" cy="24" r="13.5" fill="${c.rim}" stroke="#0b1218" stroke-width="1.2"/>
    <circle cx="20" cy="24" r="10.8" fill="${c.face}" stroke="${c.hi}" stroke-width="1"/>
    ${iconPath(icon)}
  </svg>`;
}

export const LOCK_SVG = `<svg class="lock-svg" viewBox="0 0 14 14" width="11" height="11" aria-hidden="true"><rect x="2.5" y="6" width="9" height="6.5" rx="1.2" fill="currentColor"/><path d="M4.5 6 V4.5 A2.5 2.5 0 0 1 9.5 4.5 V6" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;
