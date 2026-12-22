import type { RoadDef } from '../world/road';
/** 黒杉峠 Kurosugi Pass: tight cedar-forest downhill. Written corner by corner, top to bottom. */
export const kurosugi: RoadDef = {
  id: 'kurosugi', name: 'Kurosugi Pass', nameJa: '黒杉峠', startHeight: 262, easing: 7,
  segments: [
    { len: 150, grade: -2.5, width: 3.9, tag: 'summit' },
    { len: 70, turn: -34, grade: -4 },
    { len: 90, grade: -5, tag: 'gate' },
    { len: 75, turn: 48, grade: -6 },
    { len: 60, turn: -38, grade: -6.5 },
    { len: 95, grade: -7, tag: 'layby', width: 3.7 },
    // First commitment: a fast kink that hides hairpin 1
    { len: 60, turn: 22, grade: -7 },
    { len: 85, grade: -8 },
    { len: 52, turn: 172, grade: -4.5, width: 4.6 },     // 1 left
    { len: 95, grade: -8 },
    { len: 60, turn: -30, grade: -8 },
    { len: 45, turn: 24, grade: -7.5 },
    { len: 48, turn: -178, grade: -4.5, width: 4.6 },    // 2 right
    { len: 120, grade: -8, tag: 'cedars' },
    { len: 75, turn: 52, grade: -7 },
    { len: 70, turn: -66, grade: -7 },
    { len: 55, grade: -7.5 },
    { len: 54, turn: 176, grade: -4.5, width: 4.6 },     // 3 left
    { len: 62, grade: -7.5 },
    { len: 50, turn: -170, grade: -4.5, width: 4.6 },    // 4 right, straight back out of 3
    { len: 70, grade: -8 },
    { len: 95, turn: 44, grade: -7, tag: 'shrine' },
    { len: 75, turn: -58, grade: -7 },
    { len: 110, turn: 30, grade: -7 },
    { len: 60, grade: -7.5 },
    { len: 56, turn: 165, grade: -4.5, width: 4.6 },     // 5 left
    { len: 130, grade: -8, tag: 'long' },
    { len: 85, turn: -46, grade: -7 },
    { len: 65, turn: 40, grade: -6.5 },
    { len: 50, turn: -168, grade: -4.5, width: 4.6 },    // 6 right
    { len: 80, grade: -7 },
    { len: 90, turn: 62, grade: -6 },
    { len: 80, turn: -40, grade: -5 },
    { len: 150, grade: -4, tag: 'finish' },
    { len: 90, turn: 25, grade: -2, width: 3.9, tag: 'vending' },
    { len: 120, grade: -1.5, width: 3.9 },
  ],
};
