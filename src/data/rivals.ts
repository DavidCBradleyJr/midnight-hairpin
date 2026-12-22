import type { DriverStyle } from '../physics/driver';
export interface Rival { id: 'mochi'; name: string; nameJa: string; style: DriverStyle; mu: number; weakness: string; lines: Record<'intro' | 'ready' | 'ahead' | 'behind' | 'lose' | 'win' | 'again', string[]> }
export const mochi: Rival = {
  id: 'mochi', name: 'Mochi', nameJa: 'もち',
  // Never brakes when you expect it, tidy through the hairpins, out of breath on the straights.
  style: { corner: 0.47, brake: 5.2, cut: 0.72, lift: 0.3, wander: 0.12, late: 1.5 }, mu: 0.95,
  weakness: '660 cc. Beat them out of the hairpins and stay flat on the straights.',
  lines: {
    intro: ["Hey, night owl! I've got one last delivery at the bottom of the hill.", 'Flash your high beams if you want to race me down.'],
    ready: ["These rice cakes are still warm, so I'm not waiting for you!"],
    ahead: ['Oh! You brake later than my scooter did.', "Nice line! I felt that one."],
    behind: ['Brakes are for people without rice cakes!', "Come on, they're getting cold back here!"],
    lose: ["You beat the delivery! Nobody's done that since the snow melted.", "Here, that's my tip jar. Someone faster will hear about you."],
    win: ['Delivered! Try rolling through the hairpins instead of stopping for them.'],
    again: ['Another round? The oven is still on.'],
  },
};
