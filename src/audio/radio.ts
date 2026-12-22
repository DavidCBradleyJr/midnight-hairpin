export interface Track { file: string; title: string; artist: string; seconds: number; placeholder?: boolean }
export interface Station { id: string; name: string; freq: string; genre: string; unlock?: string; tracks: Track[] }
/** What a station is playing right now. Stations run on wall-clock time, so they never restart. */
export function onAir(st: Station, nowSeconds: number): { track: Track; index: number; offset: number } {
  const total = st.tracks.reduce((a, t) => a + t.seconds, 0); let seed = 0; for (const c of st.id) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
  let t = (nowSeconds + seed % 997) % total;
  for (let i = 0; i < st.tracks.length; i++) { if (t < st.tracks[i].seconds) return { track: st.tracks[i], index: i, offset: t }; t -= st.tracks[i].seconds; }
  return { track: st.tracks[0], index: 0, offset: 0 };
}
export function validateManifest(m: any): Station[] {
  if (!Array.isArray(m?.stations)) return [];
  return m.stations.filter((s: any) => s?.id && Array.isArray(s.tracks)).map((s: any) => ({ id: String(s.id), name: String(s.name ?? s.id), freq: String(s.freq ?? '--.-'), genre: String(s.genre ?? ''), unlock: s.unlock, tracks: s.tracks.filter((t: any) => typeof t?.file === 'string' && t.seconds > 0) })).filter((s: Station) => s.tracks.length);
}
export class Radio {
  stations: Station[] = []; index = 0; volume = 0.6; readonly bands = new Float32Array(12);
  private el: HTMLAudioElement | null = null; private src!: MediaElementAudioSourceNode; private gain!: GainNode; private staticGain!: GainNode; private analyser!: AnalyserNode; private duck!: GainNode; private bins!: Uint8Array<ArrayBuffer>; private current = ''; private tuning = 0; private wait = 0;
  unlocked = new Set<string>();
  constructor(private readonly base: string) {}
  async load() { try { this.stations = validateManifest(await (await fetch(this.base + 'radio/stations.json')).json()); } catch { this.stations = []; } }
  get list() { return this.stations.filter(s => !s.unlock || this.unlocked.has(s.unlock)); }
  get station(): Station | null { return this.index < 0 ? null : this.list[this.index] ?? null; }
  now() { const s = this.station; return s ? onAir(s, Date.now() / 1000) : null; }
  start(ctx: AudioContext, out: AudioNode, noise: AudioBuffer) {
    if (this.el) return; const el = this.el = new Audio(); el.preload = 'auto';
    this.src = ctx.createMediaElementSource(el); this.gain = ctx.createGain(); this.gain.gain.value = 0; this.duck = ctx.createGain(); this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 1024; this.analyser.smoothingTimeConstant = 0.72; this.bins = new Uint8Array(this.analyser.frequencyBinCount);
    // cabin: small paper cones in door cards, narrow stereo, short reflections off glass
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 72; const hs = ctx.createBiquadFilter(); hs.type = 'highshelf'; hs.frequency.value = 5200; hs.gain.value = -7; const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 145; pk.Q.value = 1.1; pk.gain.value = 4; const md = ctx.createBiquadFilter(); md.type = 'peaking'; md.frequency.value = 2300; md.Q.value = 0.9; md.gain.value = 2.2;
    const room = ctx.createConvolver(), len = Math.round(ctx.sampleRate * 0.045), ir = ctx.createBuffer(2, len, ctx.sampleRate); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (const [t, g] of [[2.1, 0.5], [3.7, 0.38], [5.9, 0.3], [8.8, 0.2], [13, 0.13], [21, 0.07]]) d[Math.round((t + c * 0.55) * ctx.sampleRate / 1000)] = g * (Math.round(t * 10) % 2 ? 1 : -1); } room.buffer = ir; const wet = ctx.createGain(); wet.gain.value = 0.5;
    this.src.connect(this.gain); this.src.connect(this.analyser); this.gain.connect(hp).connect(pk).connect(md).connect(hs); hs.connect(this.duck); hs.connect(room).connect(wet).connect(this.duck); this.duck.connect(out);
    const st = ctx.createBufferSource(); st.buffer = noise; st.loop = true; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 0.5; this.staticGain = ctx.createGain(); this.staticGain.gain.value = 0; st.connect(bp).connect(this.staticGain).connect(this.duck); st.start();
    el.addEventListener('ended', () => { this.current = ''; });
  }
  tune(step: number) { const n = this.list.length; if (!n) return; this.index = ((this.index + 1 + step + n + 1) % (n + 1)) - 1; this.tuning = 0.42; this.current = ''; }
  update(dt: number, engineLevel: number) {
    if (!this.el) return; const t = this.src.context.currentTime, s = this.station;
    this.tuning = Math.max(0, this.tuning - dt); this.wait = Math.max(0, this.wait - dt);
    this.staticGain.gain.setTargetAtTime(this.tuning > 0 ? 0.11 * this.volume : 0, t, 0.02); this.duck.gain.setTargetAtTime(1 - 0.34 * engineLevel, t, 0.12);
    if (!s) { this.gain.gain.setTargetAtTime(0, t, 0.03); if (!this.el.paused) this.el.pause(); this.bands.fill(0); return; }
    const air = onAir(s, Date.now() / 1000);
    if (this.tuning <= 0 && this.current !== s.id + air.index && this.wait <= 0) { this.current = s.id + air.index; this.wait = 1; const el = this.el; el.src = this.base + 'radio/' + air.track.file; const go = () => { el.currentTime = onAir(s, Date.now() / 1000).offset; el.play().catch(() => { this.current = ''; }); }; if (el.readyState >= 1) go(); else el.addEventListener('loadedmetadata', go, { once: true }); }
    this.gain.gain.setTargetAtTime(this.tuning > 0 ? 0 : Math.pow(this.volume, 1.6) * 0.85, t, this.tuning > 0 ? 0.015 : 0.09);
    this.analyser.getByteFrequencyData(this.bins); const n = this.bands.length;
    for (let i = 0; i < n; i++) { const a = Math.floor(2 * Math.pow(170, i / n)), b = Math.max(a + 1, Math.floor(2 * Math.pow(170, (i + 1) / n))); let m = 0; for (let j = a; j < b; j++) m = Math.max(m, this.bins[j]); const v = Math.max(0, m / 255 - 0.22) / 0.78; this.bands[i] += (v - this.bands[i]) * (v > this.bands[i] ? 0.7 : 0.16); }
  }
}
