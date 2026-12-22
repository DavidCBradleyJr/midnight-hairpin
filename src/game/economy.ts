export interface Payout { purse: number; clean: number; margin: number; total: number }
/** Losing still pays petrol money, so a run of losses can never lock progress. */
export function payout(prize: { purse: number; repeat: number }, won: boolean, marginSeconds: number, contacts: number, firstWin: boolean): Payout {
  if (!won) return { purse: 5000, clean: 0, margin: 0, total: 5000 };
  const purse = firstWin ? prize.purse : prize.repeat, clean = contacts === 0 ? 10000 : 0, margin = Math.min(10000, Math.max(0, Math.round(marginSeconds) * 1000));
  return { purse, clean, margin, total: purse + clean + margin };
}
export const yen = (n: number) => '¥' + Math.round(n).toLocaleString('en-US');

// ------------------------------------------------------------------ the garage
import type { VehicleSpec } from '../physics/spec';
export type PartId = 'engine' | 'tires' | 'brakes' | 'suspension' | 'weight';
export const PARTS: Record<PartId, { name: string; steps: { name: string; cost: number }[] }> = {
  engine: { name: 'Engine', steps: [{ name: 'Exhaust and intake', cost: 60000 }, { name: 'Bigger turbo', cost: 160000 }, { name: 'Forged engine', cost: 340000 }] },
  tires: { name: 'Tires', steps: [{ name: 'Sport tires', cost: 50000 }, { name: 'Semi-slicks', cost: 130000 }] },
  suspension: { name: 'Suspension', steps: [{ name: 'Coilovers', cost: 70000 }, { name: 'Race springs and bars', cost: 150000 }] },
  brakes: { name: 'Brakes', steps: [{ name: 'Pads and lines', cost: 40000 }, { name: 'Four-piston kit', cost: 110000 }] },
  weight: { name: 'Weight', steps: [{ name: 'Lighter seats, no rear bench', cost: 60000 }, { name: 'Carbon panels', cost: 180000 }] },
};
export const PAINTS = [['Midnight blue', 0x1d3f9e], ['Championship white', 0xeceae2], ['Signal red', 0xb3121a], ['Gunmetal', 0x3a3f47], ['Sunburst', 0xe79a12], ['Jade', 0x1c7a5a], ['Violet', 0x4a2a86], ['Black', 0x0c0d10]] as const;
export const PAINT_COST = 15000;
const step = (o: Record<string, number>, k: PartId) => Math.max(0, Math.min(PARTS[k].steps.length, Math.floor(o[k] ?? 0)));
/** The player's car with everything bolted on. */
export function tuned(base: VehicleSpec, owned: Record<string, number>): VehicleSpec {
  const e = step(owned, 'engine'), t = step(owned, 'tires'), s = step(owned, 'suspension'), b = step(owned, 'brakes'), w = step(owned, 'weight'), grip = 1 + t * 0.045, light = 1 - w * 0.045, stiff = 1 + s * 0.14;
  return { ...base, mass: base.mass * light, yawInertia: base.yawInertia * light, tires: { ...base.tires, muFront: base.tires.muFront * grip, muRear: base.tires.muRear * grip }, cgHeight: base.cgHeight - s * 0.012,
    suspension: { ...base.suspension, kFront: base.suspension.kFront * stiff, kRear: base.suspension.kRear * stiff, cFront: base.suspension.cFront * (1 + s * 0.1), cRear: base.suspension.cRear * (1 + s * 0.1), arbFront: base.suspension.arbFront * stiff, arbRear: base.suspension.arbRear * stiff },
    engine: { ...base.engine, curve: base.engine.curve.map(([r, n]) => [r, n * (1 + e * 0.035)]) }, turbo: { ...base.turbo, maxBoost: base.turbo.maxBoost + e * 0.13, spoolTime: base.turbo.spoolTime + (e > 1 ? 0.06 : 0) }, brakes: { ...base.brakes, max: base.brakes.max * (1 + b * 0.1) } };
}
/** Returns why something can't be bought, or null after buying it. */
export function buy(save: { yen: number; parts: Record<string, number> }, id: PartId): string | null {
  const have = step(save.parts, id), next = PARTS[id].steps[have]; if (!next) return 'Nothing better to fit.'; if (save.yen < next.cost) return `You need ${yen(next.cost - save.yen)} more.`; save.yen -= next.cost; save.parts[id] = have + 1; return null;
}
