/**
 * Checkered fills for navies that share a treaty. The squares are drawn like a
 * hand-inked chart pattern: even squares on a slight diagonal, in the two
 * navies' own colors, cached per color pair and square size.
 */
import { treatyPartners, treatySignature } from '../sim/treaties';
import type { WorldState } from '../sim/types';

const patternCache = new Map<string, CanvasPattern>();

function tile(colors: string[], cell: number): HTMLCanvasElement {
  const n = Math.max(2, colors.length);
  const c = document.createElement('canvas');
  // Pattern period: n cells across for n colors so each color repeats evenly.
  const size = Math.max(2, Math.round(cell)) * 2;
  c.width = size * (n - 1);
  c.height = size;
  const ctx = c.getContext('2d')!;
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 2 * (n - 1); x++) {
      const k = (x + y) % n;
      ctx.fillStyle = colors[k]!;
      ctx.fillRect((x * size) / 2, (y * size) / 2, size / 2 + 0.5, size / 2 + 0.5);
    }
  }
  return c;
}

/** Fill style for an owner: its plain color, or a checker with its treaty partners. */
export function ownerFill(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  ownerId: number,
  fallback: string,
  cellPx: number,
): string | CanvasPattern {
  if (ownerId < 0) return fallback;
  const partners = treatyPartners(world, ownerId);
  if (!partners.length) return fallback;
  const colors = [fallback, ...partners.map((p) => world.factions[p]?.color ?? fallback)];
  const cell = Math.max(3, Math.round(cellPx));
  const key = colors.join('|') + '@' + cell;
  let pat = patternCache.get(key);
  if (!pat) {
    const made = ctx.createPattern(tile(colors, cell), 'repeat');
    if (!made) return fallback;
    // Turn the squares a little so they read as a chart hatch rather than a grid.
    const m = new DOMMatrix().rotate(18);
    made.setTransform(m);
    pat = made;
    patternCache.set(key, pat);
  }
  return pat;
}

export function treatyChartSig(world: WorldState): string {
  return treatySignature(world);
}
