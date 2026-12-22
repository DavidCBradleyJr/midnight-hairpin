import type { VehicleSpec } from '../physics/spec';

/** Player's first car: an original 90s front-engine, rear-drive 2.0 turbo coupe. */
export const kaze: VehicleSpec = {
  id: 'kaze', name: 'Hayate S20', maker: 'Tsubame',
  mass: 1240, yawInertia: 1900, pitchInertia: 1750, rollInertia: 430,
  wheelbase: 2.525, cgToFront: 1.18, cgHeight: 0.47,
  trackFront: 1.48, trackRear: 1.48, tireRadius: 0.312, wheelInertia: 1.15, halfWidth: 0.87,
  suspension: { kFront: 42000, kRear: 38000, cFront: 3900, cRear: 3500, arbFront: 15000, arbRear: 9000, antiPitch: 0.25 },
  tires: { muFront: 1.09, muRear: 1.13, peakSlip: 0.105, peakAngle: 0.145, slide: 0.83, loadSensitivity: 0.075, relaxation: 0.32, wetGrip: 0.86 },
  engine: {
    idle: 900, redline: 7400, limiter: 7700, inertia: 0.17, friction: 26, cylinders: 4,
    curve: [[0, 90], [900, 118], [2000, 152], [3000, 170], [4000, 186], [5000, 192], [6000, 188], [7000, 168], [7700, 146], [9000, 60]],
  },
  turbo: { maxBoost: 0.95, gain: 0.62, spoolRpm: 2100, fullRpm: 3700, spoolTime: 0.52, decay: 0.16 },
  gearbox: { ratios: [3.32, 1.98, 1.36, 1.03, 0.82], reverse: 3.4, final: 4.1, shiftTime: 0.2, efficiency: 0.9 },
  drive: { frontShare: 0, lsd: 0.55, lsdPreload: 60 },
  brakes: { max: 5200, bias: 0.66, handbrake: 2600 },
  steering: { maxAngle: 0.66, ratio: 13.5, ackermann: 0.5 },
  aero: { drag: 0.39, lift: 0.12 },
};

/** Mochi's delivery car: a tall, featherweight 660 cc turbo with front drive. */
export const mochiKei: VehicleSpec = {
  id: 'mochi-kei', name: 'Komame Turbo', maker: 'Tsubame',
  mass: 735, yawInertia: 780, pitchInertia: 760, rollInertia: 230,
  wheelbase: 2.33, cgToFront: 0.93, cgHeight: 0.52,
  trackFront: 1.3, trackRear: 1.29, tireRadius: 0.272, wheelInertia: 0.6, halfWidth: 0.72,
  suspension: { kFront: 25000, kRear: 21000, cFront: 2300, cRear: 1900, arbFront: 6000, arbRear: 11000, antiPitch: 0.2 },
  tires: { muFront: 1.11, muRear: 1.09, peakSlip: 0.11, peakAngle: 0.15, slide: 0.84, loadSensitivity: 0.06, relaxation: 0.28, wetGrip: 0.87 },
  engine: {
    idle: 950, redline: 8600, limiter: 9000, inertia: 0.06, friction: 11, cylinders: 3,
    curve: [[0, 32], [1000, 42], [3000, 57], [5000, 65], [7000, 63], [8500, 53], [9500, 25]],
  },
  turbo: { maxBoost: 0.9, gain: 0.78, spoolRpm: 2600, fullRpm: 4200, spoolTime: 0.3, decay: 0.12 },
  gearbox: { ratios: [3.5, 2.1, 1.42, 1.03, 0.82], reverse: 3.5, final: 5.1, shiftTime: 0.16, efficiency: 0.91 },
  drive: { frontShare: 1, lsd: 0.4, lsdPreload: 30 },
  brakes: { max: 3000, bias: 0.72, handbrake: 1300 },
  steering: { maxAngle: 0.66, ratio: 14, ackermann: 0.6 },
  aero: { drag: 0.37, lift: 0.05 },
};
