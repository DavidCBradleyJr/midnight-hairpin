export interface SaveData { version: 1; yen: number; rep: number; wins: Record<string, number>; losses: number; best: Record<string, number>; found: Record<string, number>; parts: Record<string, number>; paint: number; settings: Settings }
export interface Settings { quality: 'low' | 'medium' | 'high' | 'auto'; transmission: 'auto' | 'manual' | 'hpattern'; abs: boolean; tc: boolean; stability: number; autoClutch: boolean; volume: number; music: number; fov: number; seat: number; headMove: number; hud: 'minimal' | 'off' | 'full'; subtitles: boolean; station: number; units: 'kmh'; seen: boolean; touchSteer: 'stick' | 'tilt'; rain: 'off' | 'on'; rivals: 'relaxed' | 'normal' | 'fast' }
export const defaultSettings = (): Settings => ({ quality: 'auto', transmission: 'auto', abs: true, tc: true, stability: 0.5, autoClutch: true, volume: 0.8, music: 0.6, fov: 62, seat: 0, headMove: 1, hud: 'minimal', subtitles: true, station: 0, units: 'kmh', seen: false, touchSteer: 'stick', rain: 'off', rivals: 'normal' });
export const fresh = (): SaveData => ({ version: 1, yen: 0, rep: 0, wins: {}, losses: 0, best: {}, found: { garage: 1, mochi: 1 }, parts: {}, paint: 0x1d3f9e, settings: defaultSettings() });
const num = (v: unknown, d: number, lo = 0, hi = 1e12) => typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d;
const rec = (v: unknown) => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).filter(([k, n]) => k.length < 40 && typeof n === 'number' && Number.isFinite(n) && n >= 0)) as Record<string, number>;
/** Never throws: anything damaged falls back field by field. */
export function parseSave(text: string | null): SaveData {
  const f = fresh(); if (!text) return f; let r: any; try { r = JSON.parse(text); } catch { return f; } if (!r || typeof r !== 'object' || r.version !== 1) return f;
  const s = f.settings as any, q = r.settings ?? {}; for (const k of Object.keys(s)) if (typeof q[k] === typeof s[k] && (typeof q[k] !== 'number' || Number.isFinite(q[k]))) s[k] = q[k];
  if (!['low', 'medium', 'high', 'auto'].includes(s.quality)) s.quality = 'auto'; if (!['auto', 'manual', 'hpattern'].includes(s.transmission)) s.transmission = 'auto'; s.fov = num(s.fov, 62, 45, 95); s.volume = num(s.volume, 0.8, 0, 1); s.music = num(s.music, 0.6, 0, 1); s.stability = num(s.stability, 0.5, 0, 1); s.seat = num(s.seat, 0, -1, 1);
  return { version: 1, yen: Math.round(num(r.yen, 0)), rep: Math.round(num(r.rep, 0)), wins: rec(r.wins), losses: Math.round(num(r.losses, 0)), best: rec(r.best), found: { ...f.found, ...rec(r.found) }, parts: rec(r.parts), paint: Math.round(num(r.paint, f.paint, 0, 0xffffff)), settings: s };
}
const KEY = 'midnight-hairpin.save.v1';
export const load = () => { try { return parseSave(localStorage.getItem(KEY)); } catch { return fresh(); } };
export const store = (s: SaveData) => { try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; } };
export const exportCode = (s: SaveData) => 'MH1.' + btoa(unescape(encodeURIComponent(JSON.stringify(s))));
export function importCode(code: string): SaveData | null { const m = /^\s*MH1\.([A-Za-z0-9+/=]+)\s*$/.exec(code); if (!m) return null; try { const t = decodeURIComponent(escape(atob(m[1]))), r = JSON.parse(t); return r?.version === 1 ? parseSave(t) : null; } catch { return null; } }
