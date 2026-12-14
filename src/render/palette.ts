export const C = {
  bg: '#07192b',
  foam: '#eef7f4',
  sun: [-0.62, -0.78] as const,

  hull: '#6f7a82',
  hullDark: '#4a545b',
  hullLight: '#8c979e',
  deck: '#98a2a8',
  deckDark: '#7a858c',
  superstructure: '#b3bcc1',
  superTop: '#cdd4d8',
  metal: '#2a3237',
  black: '#1c2226',

  amber: '#f5a524',
  ink: '#e6ebef',
  muted: '#8a97a3',
  panel: '#0e1317',
} as const;

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

export function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return `rgb(${r},${g},${bl})`;
}

export function darken(hex: string, t: number): string {
  return mixHex(hex, '#0a1014', t);
}

export function lighten(hex: string, t: number): string {
  return mixHex(hex, '#ffffff', t);
}
