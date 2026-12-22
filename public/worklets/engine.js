// Physically inspired engine voice: individual cylinder pulses drive exhaust and intake waveguides.
// Nothing here is a looped sample, so pitch, load and roughness change continuously.
class Engine extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'rpm', defaultValue: 900, automationRate: 'k-rate' }, { name: 'load', defaultValue: 0, automationRate: 'k-rate' }, { name: 'boost', defaultValue: 0, automationRate: 'k-rate' }, { name: 'cut', defaultValue: 0, automationRate: 'k-rate' }];
  }
  constructor(o) {
    super(); const p = o.processorOptions || {};
    this.n = p.cylinders || 4; this.size = p.size || 1; this.phase = 0; this.rpm = 900; this.load = 0; this.boost = 0; this.shaft = 0; this.tp = 0; this.seed = p.seed || 1;
    // slightly uneven firing: every cylinder has its own timing, strength and header length
    this.cyl = Array.from({ length: this.n }, (_, i) => ({ at: i / this.n + (this.rand() - 0.5) * 0.012, gain: 0.88 + this.rand() * 0.24, env: 0, shot: 1, fired: false, d: new Float32Array(1024), w: 0, len: Math.round((0.0021 + i * 0.00023) * this.size * sampleRate), lp: 0 }));
    this.pipe = new Float32Array(8192); this.pw = 0; this.plen = Math.round(0.0098 * this.size * sampleRate); this.plp = 0;
    this.pipe2 = new Float32Array(8192); this.p2w = 0; this.p2len = Math.round(0.0147 * this.size * sampleRate); this.p2lp = 0;
    this.b1 = 0; this.b2 = 0; this.n1 = 0; this.hp = 0; this.hpx = 0; this.pop = 0; this.popLen = 0; this.res = [0, 0]; this.in1 = 0; this.wob = 0;
  }
  rand() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  process(_, outputs, p) {
    const out = outputs[0][0], turbo = outputs[1] && outputs[1][0], sr = sampleRate; if (!out) return true;
    const rT = p.rpm[0], lT = p.load[0], bT = p.boost[0], cut = p.cut[0];
    for (let i = 0; i < out.length; i++) {
      this.rpm += (rT - this.rpm) * 0.0016; this.load += (lT - this.load) * 0.0012; this.boost += (bT - this.boost) * 0.0004;
      this.wob += (this.rand() - 0.5 - this.wob) * 0.0009;
      const rps = this.rpm / 60 * (1 + this.wob * 0.05), prev = this.phase; this.phase += rps / 2 / sr; if (this.phase >= 1) this.phase -= 1;
      const noise = this.rand() * 2 - 1, load = this.load, dec = Math.exp(-(rps * this.n * 1.5 + 190) / sr);
      let ex = 0;
      for (const c of this.cyl) {
        const at = c.at < 0 ? c.at + 1 : c.at; const crossed = prev <= this.phase ? prev < at && this.phase >= at : prev < at || this.phase >= at;
        if (crossed) { const miss = cut > 0.5 ? 0.08 : 1; c.shot = c.gain * (0.86 + this.rand() * 0.28) * (0.2 + 0.8 * load) * miss; c.env = 1; if (load < 0.08 && this.rpm > 3600 && this.rand() < 0.045) { this.pop = 1; } }
        c.env *= dec; const x = c.env > 1e-4 ? c.shot * (c.env - c.env * c.env * c.env) * 2.6 + c.shot * c.env * noise * (0.1 + 0.16 * load) : 0;
        const r = c.d[(c.w - c.len + 1024) & 1023]; c.lp += (r - c.lp) * 0.42; const y = x - c.lp * 0.52; c.d[c.w] = y; c.w = (c.w + 1) & 1023; ex += y;
      }
      if (this.pop > 0.001) { ex += this.pop * noise * 1.5; this.pop *= Math.exp(-420 / sr); }
      const r1 = this.pipe[(this.pw - this.plen + 8192) & 8191]; this.plp += (r1 - this.plp) * (0.2 + 0.24 * load); const e1 = ex * 0.6 - this.plp * 0.64; this.pipe[this.pw] = e1; this.pw = (this.pw + 1) & 8191;
      const r2 = this.pipe2[(this.p2w - this.p2len + 8192) & 8191]; this.p2lp += (r2 - this.p2lp) * 0.13; const e2 = e1 * 0.7 + this.p2lp * 0.55; this.pipe2[this.p2w] = e2; this.p2w = (this.p2w + 1) & 8191;
      // induction roar follows load and valve timing
      this.n1 += (noise - this.n1) * 0.09; const valves = 0.5 + 0.5 * Math.sin(this.phase * Math.PI * 2 * this.n + 0.7); this.in1 += (this.n1 * valves * load * load * 2.1 - this.in1) * 0.3;
      let s = e2 * 0.95 + e1 * 0.32 * (0.3 + load) + this.in1 * 0.55 + noise * 0.006 * (this.rpm / 6000);
      this.hp = 0.9965 * (this.hp + s - this.hpx); this.hpx = s; s = this.hp;
      out[i] = Math.tanh(s * (1.05 + load * 0.9)) * 0.62;
      if (turbo) {
        const target = this.boost; this.shaft += (target - this.shaft) * 0.00012; const f = 2600 + 7800 * Math.min(1.2, this.shaft); this.tp += f / sr; if (this.tp > 1) this.tp -= 1;
        const w = Math.sin(this.tp * 6.2832) + 0.35 * Math.sin(this.tp * 12.566 + 1); const k = this.shaft * this.shaft; this.b1 += (noise - this.b1) * 0.5; turbo[i] = (w * 0.05 + (noise - this.b1) * 0.07) * k;
      }
    }
    return true;
  }
}
registerProcessor('mh-engine', Engine);
