/**
 * HID report encoding from the descriptor the device itself exposes.
 * Fields are found by USB usage; sizes, offsets, signs and limits all come from the descriptor.
 */
export interface Field { usage: number; offset: number; size: number; min: number; max: number; array: boolean; index: number; usages: number[] }
export interface Report { id: number; bits: number; fields: Field[] }
type Kind = 'outputReports' | 'featureReports' | 'inputReports';
export const PID = (n: number) => 0xf0000 | n;
export const U = {
  EffectBlock: PID(0x22), EffectType: PID(0x25), ParamOffset: PID(0x23), Constant: PID(0x26), Spring: PID(0x40), Damper: PID(0x41), Inertia: PID(0x42), Friction: PID(0x43),
  Duration: PID(0x50), SamplePeriod: PID(0x51), Gain: PID(0x52), TriggerButton: PID(0x53), TriggerRepeat: PID(0x54), DirectionEnable: PID(0x56), StartDelay: PID(0xa7),
  Magnitude: PID(0x70), Operation: PID(0x78), OpStart: PID(0x79), OpSolo: PID(0x7a), OpStop: PID(0x7b), LoopCount: PID(0x7c), DeviceGain: PID(0x7e),
  PoolSize: PID(0x80), LoadStatus: PID(0x8b), LoadSuccess: PID(0x8c), LoadFull: PID(0x8d), LoadError: PID(0x8e),
  EnableActuators: PID(0x97), DisableActuators: PID(0x98), StopAll: PID(0x99), DeviceReset: PID(0x9a), DevicePause: PID(0x9b), DeviceContinue: PID(0x9c),
  OffsetCp: PID(0x60), PosCoeff: PID(0x61), NegCoeff: PID(0x62), PosSat: PID(0x63), NegSat: PID(0x64), DeadBand: PID(0x65), Ordinal1: 0xa0001, AxisX: 0x10030,
};
export function collect(collections: readonly any[] | undefined, kind: Kind, out = new Map<number, Report>()): Map<number, Report> {
  for (const c of collections ?? []) {
    for (const r of c[kind] ?? []) {
      const fields: Field[] = []; let offset = 0;
      for (const i of r.items ?? []) {
        const usages: number[] = i.usages?.length ? [...i.usages] : i.isRange ? Array.from({ length: Math.min(256, i.usageMaximum - i.usageMinimum + 1) }, (_, n) => i.usageMinimum + n) : [];
        if (!i.isConstant) for (let n = 0; n < i.reportCount; n++) fields.push({ usage: usages[Math.min(n, usages.length - 1)] ?? 0, usages, array: !!i.isArray, index: n, offset: offset + n * i.reportSize, size: i.reportSize, min: i.logicalMinimum, max: i.logicalMaximum });
        offset += i.reportSize * i.reportCount;
      }
      const old = out.get(r.reportId); if (!old || offset > old.bits) out.set(r.reportId, { id: r.reportId, bits: offset, fields });
    }
    collect(c.children, kind, out);
  }
  return out;
}
const hit = (f: Field, usage: number) => f.array ? f.usages.includes(usage) : f.usage === usage;
/** The report that carries every one of these usages. */
export function find(table: Map<number, Report>, ...usages: number[]): Report | undefined {
  let best: Report | undefined;
  for (const r of table.values()) if (usages.every(u => r.fields.some(f => hit(f, u))) && (!best || r.bits < best.bits)) best = r;
  return best;
}
/** Array fields select a usage by its index in ascending usage order (some platforms list them reversed). */
export const selector = (f: Field, usage: number) => f.min + [...f.usages].sort((a, b) => a - b).indexOf(usage);
export function putBits(data: Uint8Array, offset: number, size: number, value: number) {
  let v = BigInt(Math.trunc(value)); if (v < 0n) v += 1n << BigInt(size);
  for (let i = 0; i < size; i++) { const b = offset + i, on = (v >> BigInt(i)) & 1n; if (on) data[b >> 3] |= 1 << (b & 7); else data[b >> 3] &= ~(1 << (b & 7)); }
}
export function getBits(data: Uint8Array, offset: number, size: number): number { let v = 0; for (let i = 0; i < size; i++) { const b = offset + i; if (data[b >> 3] & (1 << (b & 7))) v += 2 ** i; } return v; }
/** Encode named usages. Values are clamped to the field's own logical range; unknown usages throw. */
export function encode(r: Report, values: [usage: number, value: number | 'select'][]): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(Math.ceil(r.bits / 8));
  for (const [usage, value] of values) {
    const f = r.fields.find(q => hit(q, usage)); if (!f) throw new Error(`Report ${r.id} has no usage 0x${usage.toString(16)}`);
    if (value === 'select') { if (!f.array) throw new Error('not a selector'); putBits(data, f.offset, f.size, selector(f, usage)); } else putBits(data, f.offset, f.size, Math.max(f.min, Math.min(f.max, Number.isFinite(value) ? value : 0)));
  }
  return data;
}
export const field = (r: Report, usage: number) => r.fields.find(q => hit(q, usage));
