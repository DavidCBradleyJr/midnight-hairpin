import type { Rival } from '../data/rivals';
import { tuned } from './economy';

export type Pace = 'relaxed' | 'normal' | 'fast';
const step = (n: number, max: number) => Math.max(0, Math.min(max, Math.floor(n)));
/**
 * How good a rival is tonight. Settled before the race and never touched during it: they come back sharper each time
 * you beat them, and they spend on their car as you spend on yours. The parts are the ones the garage sells.
 */
export function form(r: Rival, wins: number, yours: Record<string, number>, pace: Pace): Rival {
  const again = step(wins, 3), bought = Object.values(yours).reduce((a, b) => a + b, 0), k = pace === 'relaxed' ? 0.84 : 1, up = pace === 'relaxed' ? 0 : step(bought / 3, 3) + (pace === 'fast' ? 1 : 0), own = r.parts ?? {};
  const corner = Math.min(0.9, r.style.corner + again * 0.02 + (pace === 'fast' ? 0.07 : 0)) * k, brake = Math.min(9.6, r.style.brake + again * 0.25 + (pace === 'fast' ? 0.8 : 0)) * k;
  return { ...r, style: { ...r.style, corner, brake }, car: tuned(r.car, { ...own, engine: Math.min(3, (own.engine ?? 0) + up), tires: Math.min(2, (own.tires ?? 0) + step(up / 2, 2)) }) };
}
