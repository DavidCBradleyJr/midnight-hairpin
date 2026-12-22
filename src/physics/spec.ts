export interface VehicleSpec {
  id: string; name: string; maker: string;
  mass: number; yawInertia: number; pitchInertia: number; rollInertia: number;
  wheelbase: number; cgToFront: number; cgHeight: number;
  trackFront: number; trackRear: number; tireRadius: number; wheelInertia: number;
  halfWidth: number;
  suspension: { kFront: number; kRear: number; cFront: number; cRear: number; arbFront: number; arbRear: number; antiPitch: number };
  tires: {
    muFront: number; muRear: number; peakSlip: number; peakAngle: number; slide: number;
    loadSensitivity: number; relaxation: number; wetGrip: number;
  };
  engine: {
    idle: number; redline: number; limiter: number; inertia: number; friction: number;
    /** [rpm, Nm] without boost */
    curve: [number, number][];
    cylinders: number;
  };
  turbo: { maxBoost: number; gain: number; spoolRpm: number; fullRpm: number; spoolTime: number; decay: number };
  gearbox: { ratios: number[]; reverse: number; final: number; shiftTime: number; efficiency: number };
  drive: { frontShare: number; lsd: number; lsdPreload: number };
  brakes: { max: number; bias: number; handbrake: number };
  steering: { maxAngle: number; ratio: number; ackermann: number };
  aero: { drag: number; lift: number };
}
