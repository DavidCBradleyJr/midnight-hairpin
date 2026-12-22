import './page.css';
import { Input } from '../input/input';
import { PedalCapture, isCombined, mapAxis, mapSteer, pressedButton, readAxis, biggestMove, type Action, type AxisMap, type DeviceState, type SteerMap, type WheelProfile } from '../input/calibration';
import { SAFETY, WheelForce, saveReverse } from '../input/ffb';

/** The /wheel page: guided setup, live readings and a gentle force test. */
const root = document.getElementById('wheel')!, input = new Input(null), force = new WheelForce();
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const $ = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector(s) as T;
const short = (id: string) => id.replace(/\s*\((?:STANDARD GAMEPAD )?Vendor:.*$/i, '').trim() || 'Wheel';
const ACTIONS: [Action, string][] = [['shiftUp', 'Shift up'], ['shiftDown', 'Shift down'], ['highBeam', 'High beams / challenge'], ['handbrake', 'Handbrake'], ['pause', 'Pause'], ['camera', 'Change view'], ['lookLeft', 'Look left'], ['lookRight', 'Look right'], ['radioNext', 'Next station'], ['radioPrev', 'Previous station'], ['wipers', 'Wipers'], ['transmission', 'Auto / manual'], ['map', 'Map'], ['reset', 'Back on the road'], ['ffbOff', 'Force feedback off'], ['gear1', '1st gear'], ['gear2', '2nd gear'], ['gear3', '3rd gear'], ['gear4', '4th gear'], ['gear5', '5th gear'], ['gear6', '6th gear'], ['gearR', 'Reverse gear']];

root.innerHTML = `
<a href="../">Back to the game</a>
<h1>Wheel setup</h1>
<p>Turn the wheel, press each pedal, and the game learns which is which. You can drive with no force feedback at all.</p>
<section class="guide" id="guide" aria-live="polite"></section>
<h2>Your setup</h2><div id="live"></div><div id="tune"></div>
<h2>Force feedback</h2>
<p>Connecting sends no force. Turning it on for the first time starts at 20% strength. Keep your hands clear of the spokes and hold the rim lightly for the first test.</p>
<p class="state" id="fstate" role="status"></p><div id="fui"></div>
<p>Press F9 or Space at any time to cut the force on this page. It also cuts when you switch tabs, switch windows or unplug the wheel.</p>
<h2>If the pedals jitter</h2>
<p class="note">Moza Pit House can make pedal readings flicker while it is open. If a bar below moves when your foot is still, close Pit House and reload this page. You can also raise the pedal dead zone above.</p>
<h2>Everything the browser can see</h2>
<p>Press any button on the wheel if nothing appears here. Browsers hide controllers until you use them.</p>
<div id="devs"></div>
<div class="row"><button id="copy">Copy device details</button><span id="copied" role="status"></span></div>`;

// ------------------------------------------------------------------ guided setup
type Step = 'idle' | 'wake' | 'centre' | 'left' | 'right' | 'throttle' | 'brake' | 'clutch' | 'rotation' | 'shiftUp' | 'shiftDown' | 'highBeam' | 'done';
const ORDER: Step[] = ['wake', 'centre', 'left', 'right', 'throttle', 'brake', 'clutch', 'rotation', 'shiftUp', 'shiftDown', 'highBeam', 'done'];
const TEXT: Record<Step, [string, string]> = {
  idle: ['Set up your wheel', 'It takes about a minute. Every step waits for you.'],
  wake: ['Press any button on the wheel', 'This lets the browser see it.'],
  centre: ['Hold the wheel straight', 'Then choose Next.'],
  left: ['Turn the wheel all the way left', 'Go until it stops, and hold it there.'],
  right: ['Now all the way right', 'Go until it stops, and hold it there.'],
  throttle: ['Press the gas all the way, then let go', 'Use only that pedal.'],
  brake: ['Press the brake all the way, then let go', 'Press as hard as you would when racing.'],
  clutch: ['Press the clutch, then let go', 'Skip this if you don’t have one. The game works the clutch for you.'],
  rotation: ['How far does the wheel turn, end to end?', 'Use the angle set in your wheel’s own software, so the wheel in the game matches your hands.'],
  shiftUp: ['Pull the shift-up paddle', 'Usually the right one.'], shiftDown: ['Pull the shift-down paddle', 'Usually the left one.'],
  highBeam: ['Press a button for the high beams', 'You flash them to challenge a rival.'],
  done: ['Ready to drive', 'Check the bars below. Turn the wheel and press each pedal once.'],
};
let step: Step = 'idle', base: DeviceState[] = [], capture: PedalCapture | null = null, held = { v: 0, t: 0 };
let draft: { steer: Partial<SteerMap>; throttle?: AxisMap; brake?: AxisMap; clutch?: AxisMap; buttons: WheelProfile['buttons']; rotation: number } = { steer: {}, buttons: {}, rotation: 900 };
let assigning: Action | null = null;
const steerSkip = () => draft.steer.device ? [{ device: draft.steer.device, axis: draft.steer.axis! }] : [];

function go(s: Step) {
  step = s; base = Input.devices(); held = { v: 0, t: 0 }; capture = null;
  if (s === 'throttle' || s === 'brake' || s === 'clutch') {
    // Combined pedals share an axis, so only axes that are certainly something else are skipped.
    const skip = steerSkip(); if (s === 'clutch') for (const p of [draft.throttle, draft.brake]) if (p) skip.push(p); capture = new PedalCapture(skip);
  }
  if (s === 'done') finish();
  const [h, p] = TEXT[s], n = ORDER.indexOf(s); const optional = ['clutch', 'shiftUp', 'shiftDown', 'highBeam'].includes(s), manual = ['centre', 'left', 'right', 'rotation'].includes(s);
  $('#guide').innerHTML = `${n >= 0 && s !== 'done' ? `<div class="n">Step ${n + 1} of ${ORDER.length - 1}</div>` : ''}<h2>${h}</h2><p>${p}</p>${s === 'rotation' ? `<div class="row"><select id="rot" aria-label="Rotation">${[270, 360, 540, 720, 900, 1080, 1440, 2000].map(d => `<option ${d === draft.rotation ? 'selected' : ''} value="${d}">${d}°</option>`).join('')}</select></div>` : ''}<div class="live" id="step-live"></div><p id="hint" class="n"></p><div class="row">${s === 'idle' ? `<button class="main" data-g="start">${input.profiles.length ? 'Set it up again' : 'Start'}</button>` : s === 'done' ? '<button class="main" data-g="drive">Go drive</button><button data-g="start">Do it again</button>' : `${manual ? `<button class="main" data-g="next" ${s === 'left' || s === 'right' ? 'disabled' : ''}>Next</button>` : ''}${optional ? '<button data-g="skip">Skip</button>' : ''}${n > 0 ? '<button data-g="back">Back</button>' : ''}<button data-g="quit">Cancel</button>`}</div>`;
  $('#guide').querySelectorAll<HTMLButtonElement>('[data-g]').forEach(b => b.onclick = () => {
    const k = b.dataset.g; if (k === 'start') { draft = { steer: {}, buttons: {}, rotation: 900 }; go('wake'); } else if (k === 'quit') go('idle'); else if (k === 'drive') location.href = '../'; else if (k === 'back') go(ORDER[n - 1]); else if (k === 'skip') next(); else commit();
  });
  if (manual && s !== 'left' && s !== 'right') $('#guide').querySelector<HTMLButtonElement>('.main')?.focus();
}
const next = () => go(ORDER[ORDER.indexOf(step) + 1]);
function commit() {
  if (step === 'rotation') draft.rotation = Number($<HTMLSelectElement>('#rot').value);
  if (step === 'left' || step === 'right') { const m = current(); if (!m) return; if (step === 'left') Object.assign(draft.steer, { device: m.device, axis: m.axis, center: m.from, left: m.to }); else draft.steer.right = m.to; }
  next();
}
/** The steering axis being turned now. The right turn must be the same axis, on the other side of centre. */
function current() {
  const now = Input.devices();
  if (step === 'left') return biggestMove(base, now, 0.12);
  const d = now.find(q => q.id === draft.steer.device), v = readAxis(d, draft.steer.axis ?? -1), c = draft.steer.center ?? 0; if (v === null || (v - c) * (draft.steer.left! - c) >= 0 || Math.abs(v - c) < 0.12) return null;
  return { device: draft.steer.device!, axis: draft.steer.axis!, from: c, to: v };
}
function finish() {
  const s = draft.steer; if (!s.device || s.right === undefined || s.left === undefined) { go('idle'); return; }
  const p: WheelProfile = { version: 1, name: short(s.device), steer: { device: s.device, axis: s.axis!, left: s.left, center: s.center ?? (s.left + s.right) / 2, right: s.right, dead: 0 }, throttle: draft.throttle, brake: draft.brake, clutch: draft.clutch, buttons: draft.buttons, rotation: draft.rotation };
  input.profiles = [p, ...input.profiles.filter(q => q.steer.device !== s.device)]; input.save(); tune();
}
const hint = (t: string) => { const h = $('#hint'); if (h.textContent !== t) h.textContent = t; };
function runStep(t: number) {
  const now = Input.devices();
  if (assigning) { const b = pressedButton(base, now); if (b) { const p = input.profileFor(now); if (p) { p.buttons[assigning] = b; input.save(); } assigning = null; tune(); } }
  if (step === 'idle' || step === 'done' || step === 'rotation') return;
  if (step === 'wake') { if (now.some(d => { const b = base.find(q => q.id === d.id); return !b || d.buttons.some((v, i) => v > 0.5 && !(b.buttons[i] > 0.5)); })) next(); return; }
  if (step === 'left' || step === 'right') {
    const m = current(), btn = $('#guide').querySelector<HTMLButtonElement>('.main')!; btn.disabled = !m; if (!m) { hint(step === 'right' ? 'Waiting for a turn to the right.' : 'Waiting for the wheel to move.'); return; }
    hint(`Reading ${short(m.device)}, axis ${m.axis + 1}, at ${Math.round(Math.abs(m.to) * 100)}%.`);
    if (Math.abs(m.to - held.v) > 0.01) held = { v: m.to, t }; else if (Math.abs(m.to) > 0.97 && t - held.t > 700) commit(); return;
  }
  if (capture) {
    const m = capture.feed(now, t); hint(capture.best ? `Reading ${short(capture.best.device)}. Let go when it is fully pressed.` : 'Waiting for a pedal to move.');
    if (m) { if (step === 'brake' && draft.throttle && m.device === draft.throttle.device && m.axis === draft.throttle.axis && !isCombined(draft.throttle, m)) { hint('That was the gas pedal again. Press the brake.'); capture = new PedalCapture(steerSkip()); return; } draft[step as 'brake'] = { ...m, dead: 0.03 }; next(); } return;
  }
  if (step === 'shiftUp' || step === 'shiftDown' || step === 'highBeam') { const b = pressedButton(base, now); if (b && !Object.values(draft.buttons).some(q => q.device === b.device && q.button === b.button)) { draft.buttons[step] = b; next(); } }
}

// ------------------------------------------------------------------ saved setup and tuning
function tune() {
  const p = input.profileFor(Input.devices()) ?? input.profiles[0]; if (!p) { $('#tune').innerHTML = '<p>Nothing saved yet. Run the setup above.</p>'; return; }
  $('#tune').innerHTML = `<div class="set" style="margin-top:20px"><label for="t-rot">Wheel rotation, end to end</label><span><input id="t-rot" type="number" min="90" max="2520" step="10" value="${p.rotation}"> degrees</span><label for="t-dead">Steering dead zone</label><input id="t-dead" type="range" min="0" max="0.1" step="0.005" value="${p.steer.dead ?? 0}"><label for="t-ped">Pedal dead zone</label><input id="t-ped" type="range" min="0" max="0.2" step="0.01" value="${p.throttle?.dead ?? 0.03}"></div>
  <h2 style="font-size:23px">Buttons</h2><p>Choose an action, then press the wheel button you want for it. Set the gears only if you have an H-pattern shifter.</p><div class="binds">${ACTIONS.map(([a, l]) => `<div><span>${l}</span><button data-b="${a}">${assigning === a ? 'Press it now' : p.buttons[a] ? 'Button ' + (p.buttons[a]!.button + 1) : 'None'}</button></div>`).join('')}</div>
  <div class="row"><button id="t-del">Delete this setup</button></div>`;
  const save = () => input.save();
  $<HTMLInputElement>('#t-rot').onchange = e => { p.rotation = Math.max(90, Math.min(2520, Number((e.target as HTMLInputElement).value) || 900)); save(); };
  $<HTMLInputElement>('#t-dead').oninput = e => { p.steer.dead = Number((e.target as HTMLInputElement).value); save(); };
  $<HTMLInputElement>('#t-ped').oninput = e => { for (const m of [p.throttle, p.brake, p.clutch]) if (m) m.dead = Number((e.target as HTMLInputElement).value); save(); };
  $('#t-del').onclick = () => { input.profiles = input.profiles.filter(q => q !== p); save(); tune(); go('idle'); };
  $('#tune').querySelectorAll<HTMLButtonElement>('[data-b]').forEach(b => b.onclick = () => { const a = b.dataset.b as Action; if (assigning === a) { assigning = null; delete p.buttons[a]; save(); } else { assigning = a; base = Input.devices(); } tune(); });
}
const bar = (v: number, centred: boolean) => centred ? `<div class="meter"><i style="left:${50 + Math.min(0, v) * 50}%;width:${Math.abs(v) * 50}%"></i><u></u></div>` : `<div class="meter"><i style="left:0;width:${v * 100}%"></i></div>`;
function drawLive(now: DeviceState[]) {
  const p = input.profileFor(now), el = $('#live'); if (!p) { el.innerHTML = input.profiles.length ? '<p>Your saved wheel isn’t connected. Press a button on it.</p>' : ''; return; }
  const get = (m: { device: string; axis: number }) => readAxis(now.find(d => d.id === m.device), m.axis), s = get(p.steer), v = s === null ? 0 : mapSteer(s, p.steer);
  const ped = (m?: AxisMap) => { const q = m ? get(m) : null; return q === null ? null : mapAxis(q, m!); };
  el.innerHTML = `<div class="live"><span>Steering</span>${bar(v, true)}<span>${Math.round(v * p.rotation / 2)}°</span>${([['Gas', p.throttle], ['Brake', p.brake], ['Clutch', p.clutch]] as const).map(([l, m]) => { const q = ped(m); return q === null ? '' : `<span>${l}</span>${bar(q, false)}<span>${Math.round(q * 100)}%</span>`; }).join('')}</div>`;
}
function drawDevices(now: DeviceState[]) {
  $('#devs').innerHTML = now.map(d => `<div class="dev"><h3>${esc(d.name)}</h3><div class="live">${d.axes.map((v, i) => `<span>Axis ${i + 1}</span>${bar(Math.max(-1, Math.min(1, v)), true)}<span>${v.toFixed(3)}</span>`).join('')}</div><div class="btns">${d.buttons.map((v, i) => `<span class="${v > 0.5 ? 'on' : ''}">${i + 1}</span>`).join('')}</div></div>`).join('') || '<p>No wheel or controller is visible yet.</p>';
}

// ------------------------------------------------------------------ force test
let push: { dir: number; until: number } | null = null;
const cut = () => { push = null; void force.stop(true); drawForce(); };
function drawForce() {
  const f = force, on = f.gate.enabled; $('#fstate').textContent = f.message || 'Not connected.';
  $('#fui').innerHTML = f.state === 'unsupported' ? '' : f.state !== 'ready' ? `<div class="row"><button id="f-con" ${f.state === 'connecting' ? 'disabled' : ''}>${f.state === 'connecting' ? 'Connecting' : 'Connect, with no force'}</button></div>` :
    `<div class="row">${on ? '<button class="off" id="f-off">Turn force off</button>' : `<button class="main" id="f-on">${f.gate.everEnabled ? 'Turn force on' : 'Turn force on at 20%'}</button>`}<button id="f-l" ${on ? '' : 'disabled'}>Nudge left</button><button id="f-r" ${on ? '' : 'disabled'}>Nudge right</button><button id="f-dis">Disconnect</button></div>
    <div class="set"><label for="f-str">Strength <span id="f-v">${Math.round(f.gate.strength * 100)}%</span></label><input id="f-str" type="range" min="0" max="${SAFETY.maxStrength}" step="0.05" value="${f.gate.strength}" ${on ? '' : 'disabled'}><label for="f-rev">Reverse direction</label><input id="f-rev" type="checkbox" ${f.gate.reverse ? 'checked' : ''}></div><p>If “Nudge left” pushes the rim right, tick Reverse direction.</p>`;
  const on2 = (id: string, fn: (e: any) => void, ev: 'onclick' | 'oninput' = 'onclick') => { const e = $(id) as any; if (e) e[ev] = fn; };
  on2('#f-con', () => void f.connect()); on2('#f-off', cut); on2('#f-dis', () => { push = null; void f.disconnect(); }); on2('#f-on', () => { f.gate.enable(); drawForce(); });
  on2('#f-l', () => push = { dir: -1, until: performance.now() + 600 }); on2('#f-r', () => push = { dir: 1, until: performance.now() + 600 });
  on2('#f-str', e => { f.gate.setStrength(Number(e.target.value)); $('#f-v').textContent = Math.round(f.gate.strength * 100) + '%'; }, 'oninput'); on2('#f-rev', e => { push = null; f.gate.zero(); f.gate.reverse = e.target.checked; saveReverse(f.gate.reverse); }, 'oninput');
}
force.onChange = drawForce;
addEventListener('blur', () => { push = null; void force.stop(); }); document.addEventListener('visibilitychange', () => { if (document.hidden) { push = null; void force.stop(); } }); addEventListener('pagehide', () => void force.disconnect()); addEventListener('error', cut); addEventListener('unhandledrejection', cut);
addEventListener('keydown', e => { if (e.code === 'F9' || (e.code === 'Space' && force.gate.enabled)) { e.preventDefault(); cut(); } });

$('#copy').onclick = async () => {
  // Model and layout only. Serial numbers are never read.
  const lines = Input.devices().map(d => `${d.name}: ${d.axes.length} axes, ${d.buttons.length} buttons`); const h = force.device; if (h) lines.push(`Force feedback: ${h.productName}, vendor ${h.vendorId.toString(16)}, product ${h.productId.toString(16)}, reports ${Object.values(force.layout ?? {}).map((r: any) => r?.id).filter(Boolean).join(' ')}`); else lines.push(`Force feedback: ${force.message || 'not connected'}`);
  lines.push(navigator.userAgent); const t = lines.join('\n'); try { await navigator.clipboard.writeText(t); $('#copied').textContent = 'Copied.'; } catch { $('#copied').textContent = t; }
};
let count = '';
function frame(t: number) {
  const now = Input.devices(), key = now.map(d => d.id).join(); if (key !== count) { count = key; if (!assigning) tune(); }
  runStep(t); drawLive(now); drawDevices(now);
  if (push) { if (t < push.until) force.gate.request(push.dir * 0.6, performance.now()); else { push = null; void force.stop(); } }
  requestAnimationFrame(frame);
}
go('idle'); tune(); drawForce(); requestAnimationFrame(frame);
(window as any).__wheel = { force, input };
