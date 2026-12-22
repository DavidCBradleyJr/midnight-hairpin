import type { DriverStyle } from '../physics/driver';
import type { VehicleSpec } from '../physics/spec';
import type { BodyId } from '../render/carbody';
import { mochiKei, paperHatch, twinMid, streetCoupe } from './cars';

export type Line = 'intro' | 'ready' | 'ahead' | 'behind' | 'lose' | 'win' | 'again';
export type Course = { on: 'way'; way: string; from: number; to: number } | { on: 'city'; from: [number, number]; to: [number, number] };
export interface Rival {
  id: string; name: string; nameJa: string; car: VehicleSpec; body: BodyId; plate: string; paints: number[]; /** Neon under the sills. */ neon?: number; style: DriverStyle; /** What is already bolted on. */ parts?: Record<string, number>; mu: number; weakness: string;
  place: string; course: Course; purse: number; repeat: number; rep: number; /** Rivals who must be beaten first. */ after: string[]; lines: Record<Line, string[]>;
}
const NEON: Record<string, number> = { akatsuki: 0x9a3cff, centre: 0x18b4ff, hinokuchi: 0xff4a12, shiomi: 0x18ffc0, kazahaya: 0xff30c0, minamihara: 0xfff04a, kitano: 0xff1a1a };
const street = (id: string, name: string, body: BodyId, car: VehicleSpec, paint: number, plate: string, place: string, from: [number, number], to: [number, number], pace: number, purse: number, ready: string): Rival => ({
  id, name, nameJa: '', car, body, plate, paints: [paint], neon: NEON[id], style: { corner: 0.66 + pace * 0.3, brake: 6.8 + pace * 2, cut: 0.85, lift: 0.6, wander: 0.12, late: 0 }, parts: { engine: 1, tires: pace > 0.25 ? 1 : 0 }, mu: 0.95, weakness: 'Plays it safe over the crossings. Carry your speed into the turns.', place, course: { on: 'city', from, to }, purse, repeat: Math.round(purse / 2000) * 1000, rep: 30, after: [],
  lines: { intro: ['Nice car. Flash your high beams if you want to run.'], ready: [ready], ahead: ['Okay, you know these streets.'], behind: ['Keep up!'], lose: ['Fair enough. Here’s your money.'], win: ['Come back when you’ve practised.'], again: ['Again? Fine by me.'] },
});
/** Blocks are numbered on the city grid, so a course is just two crossings and the drive between them. */
export const rivals: Rival[] = [
  { id: 'mochi', name: 'Mochi', nameJa: 'もち', car: mochiKei, body: 'mochi', plate: '12-08', paints: [0xffffff], neon: 0xff4fa0,
    // Never brakes when you expect it, tidy through the hairpins, out of breath on the straights.
    style: { corner: 0.61, brake: 6.4, cut: 0.85, lift: 0.5, wander: 0.12, late: 1.5 }, mu: 0.95, weakness: 'Only 660 cc. Get out of the hairpins cleanly and stay flat on the straights.',
    place: 'Kurosugi Pass', course: { on: 'way', way: 'kurosugi', from: 0, to: 0 }, purse: 60000, repeat: 30000, rep: 100, after: [],
    lines: {
      intro: ["Hey, night owl! I've got one last delivery up on Kurosugi Pass.", 'Flash your high beams if you want to race me down the mountain.'],
      ready: ["These rice cakes are still warm, so I'm not waiting for you!"], ahead: ['Oh! You brake later than my scooter did.', 'Nice line! I felt that one.'], behind: ['Brakes are for people without rice cakes!', "Come on, they're getting cold back here!"],
      lose: ["You beat the delivery! Nobody's done that since the snow melted.", "Here, that's my tip jar. Paperboy up on the Skyline will hear about you."], win: ['Delivered! Try rolling through the hairpins instead of stopping for them.'], again: ['Another round? The oven is still on.'],
    } },
  street('akatsuki', 'Akatsuki runner', 'hayate', streetCoupe, 0xe8e6df, '77-02', 'Akatsuki', [28, 20], [32, 40], 0.2, 25000, 'Station to the canal. No stopping.'),
  street('centre', 'Centre runner', 'hayate', streetCoupe, 0xc4161c, '90-11', 'Tsukimori Centre', [-8, 4], [4, -12], 0.0, 20000, 'Lights to lights. Try not to hit a taxi.'),
  street('hinokuchi', 'Hinokuchi runner', 'hatch', paperHatch, 0xf0a01c, '35-36', 'Hinokuchi', [40, -32], [24, -16], 0.35, 30000, 'I know every corner between here and the park.'),
  street('shiomi', 'Dockside runner', 'mid', twinMid, 0x2a2d33, '56-07', 'Shiomi', [-32, -24], [-48, -36], 0.45, 35000, 'Wide roads, no police, no excuses.'),
  street('kazahaya', 'Kazahaya runner', 'mid', twinMid, 0x7a2bbf, '19-84', 'Kazahaya', [-28, 36], [-12, 44], 0.15, 25000, 'Down to the lights by the river, then flat out.'),
  street('minamihara', 'Minamihara runner', 'hatch', paperHatch, 0x18a0a8, '40-52', 'Minamihara', [60, 0], [48, 16], 0.3, 30000, 'My cousin built this engine. Be nice to it.'),
  street('kitano', 'Kitano runner', 'hayate', streetCoupe, 0x111318, '66-06', 'Kitano', [12, 72], [28, 80], 0.4, 35000, 'It’s quiet up here. We can go properly fast.'),
  { id: 'paperboy', name: 'Ren “Paperboy” Aoki', nameJa: '青木 蓮', car: paperHatch, body: 'hatch', plate: '86-04', paints: [0xf2f0ea],
    style: { corner: 0.79, brake: 7.8, cut: 0.92, lift: 0.6, wander: 0.05, late: 0 }, mu: 0.98, weakness: 'No turbo. Anything uphill is yours.', place: 'Tsukimi Skyline', course: { on: 'way', way: 'skyline', from: 260, to: 4700 }, purse: 90000, repeat: 45000, rep: 140, after: ['mochi'],
    lines: {
      intro: ['Morning edition goes out in an hour. I’ve got time for one run.', 'Flash your high beams and we’ll go.'], ready: ['Four hundred papers a night on this road. I don’t need to look at it.'], ahead: ['That was tidy. Do it again.'], behind: ['You’re fighting the wheel. Stop fighting it.'],
      lose: ['Clean. Properly clean. I’ll put you in the morning paper.', 'There’s a pair on the Inner Loop who won’t like reading it.'], win: ['Slow down earlier, and you’ll go faster. It took me three years to believe it.'], again: ['The papers can wait.'],
    } },
  { id: 'tanuki', name: 'Tanuki Twins', nameJa: '狸ツインズ', car: twinMid, body: 'mid', plate: '22-22', paints: [0x1f8a4c, 0xd8c71c], neon: 0x30ff60,
    style: { corner: 0.74, brake: 7, cut: 0.8, lift: 0.6, wander: 0.1, late: 0 }, mu: 0.98, weakness: 'They lift for traffic. Pick your gap early.', place: 'Inner Loop', course: { on: 'way', way: 'c1', from: 900, to: 7600 }, purse: 140000, repeat: 70000, rep: 200, after: ['paperboy'],
    lines: {
      intro: ['Two of us, one of you.', 'That’s fair, right? Flash your high beams!'], ready: ['You have to beat both of us, or it doesn’t count!'], ahead: ['Hey! Block them! No, YOU block them!'], behind: ['One of us is already ordering ramen.'],
      lose: ['He slowed me down.', 'SHE slowed ME down!'], win: ['Ramen’s on you!'], again: ['Double or nothing? We only do doubles.'],
    } },
];
export const rivalById = new Map(rivals.map(r => [r.id, r]));
export const mochi = rivals[0];
