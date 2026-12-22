export interface Payout { purse: number; clean: number; margin: number; total: number }
export const RIVALS = { mochi: { name: 'Mochi', purse: 60000, repeat: 30000, rep: 100 } } as const;
export type RivalId = keyof typeof RIVALS;
/** Losing still pays petrol money, so a run of losses can never lock progress. */
export function payout(rival: RivalId, won: boolean, marginSeconds: number, contacts: number, firstWin: boolean): Payout {
  if (!won) return { purse: 5000, clean: 0, margin: 0, total: 5000 };
  const purse = firstWin ? RIVALS[rival].purse : RIVALS[rival].repeat, clean = contacts === 0 ? 10000 : 0, margin = Math.min(10000, Math.max(0, Math.round(marginSeconds) * 1000));
  return { purse, clean, margin, total: purse + clean + margin };
}
export const yen = (n: number) => '¥' + Math.round(n).toLocaleString('en-US');
