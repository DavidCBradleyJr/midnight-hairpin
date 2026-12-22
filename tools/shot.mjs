// Drives the real game with its loop stopped and photographs chosen moments.
// node tools/shot.mjs <outPrefix> <spec...>   spec: name:mode:s:speed[:key=value...]
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
const [prefix, ...specs] = process.argv.slice(2);
const W = Number(process.env.W || 1280), H = Number(process.env.H || 720);
const server = await createServer({ server: { port: 5199, hmr: false }, logLevel: 'silent' }); await server.listen();
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-background-networking'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', e => console.log('PAGEERROR', e.message, e.stack?.split('\n')[1])); page.on('console', m => { if (['error', 'warning', 'info'].includes(m.type())) console.log(m.type(), m.text().slice(0, 300).replace(/\n+/g,' | ')); });
const t0 = Date.now(); await page.goto('http://localhost:5199/?manual=1'); await page.waitForSelector('body[data-ready="1"]', { timeout: 100000 }); console.log('ready', Date.now() - t0, 'ms');
for (const sp of specs) {
  const [name, mode, s, v, ...kv] = sp.split(':'); const o = Object.fromEntries(kv.map(q => q.split('=')));
  const t = Date.now();
  const info = await page.evaluate(async ({ mode, s, v, o }) => {
    const g = window.__mh; g.manual = true; const auto = g.auto;
    g.input.update = dt => { if (o.steer !== undefined) { g.input.steer = +o.steer; g.input.throttle = +(o.gas ?? 0.5); g.input.brake = +(o.brake ?? 0); return; } auto.update(dt); const c = g.car.controls; Object.assign(g.input, { steer: c.steer, throttle: c.throttle, brake: c.brake, handbrake: 0, clutch: 0 }); g.input.look = +(o.look ?? 0); };
    g.save.settings.rain = o.rain ? 'on' : 'off'; if (o.q) g.save.settings.quality = o.q; g.applySettings();
    if (mode === 'title') { g.toTitle(); g.cineShot = +(o.shot ?? 0); g.cineClock = 0; g.car.reset(+s, 0, +v); g.rivalCar.reset(+s - 13, 0, +v); } else if (mode === 'race') { g.grid(); g.count = 0.01; } else { g.drive(); g.car.reset(+s, 1.4, +v); }
    if (mode === 'race' && +s > 0) { g.advance(0.02); g.car.reset(+s, 1, +v); g.rivalCar.reset(+s + +(o.gap ?? 12), -0.6, +v); }
    g.view = o.view ?? 'cockpit'; g.highHeld = !!o.high; const T = +(o.t ?? 1.2); for (let i = 0; i < T * 60; i++) g.advance(1 / 60); if (o.wipe) g.cockpit.wipe = +o.wipe;
    for (let i = 0; i < 90; i++) { g.cockpit.update(1 / 60, g.car, { wheelAngle: -g.car.steerAngle * 13.5, rain: o.rain ? 1 : 0, highBeam: !!o.high, light: .3, braking: 0 }, { on: true, station: 'NEON WAVE', freq: '86.3', title: 'Glass Umbrella', artist: 'Placeholder FM', bands: new Float32Array(12).map((_, i) => .9 - i * .05), volume: .6 }); }
    for (let i = 0; i < 40; i++) { g.lampPool(.05); const r = g.pipe.render; g.pipe.render = () => {}; g.mirrors = () => {}; g.draw(1 / 30); g.pipe.render = r; } delete g.mirrors; g.draw(1 / 60);
    const i = g.pipe.renderer.info.render; return { s: g.car.road.s.toFixed(0), kmh: g.car.kmh.toFixed(0), rpm: g.car.rpm.toFixed(0), gear: g.car.gearbox.gear, calls: i.calls, tris: i.triangles, mode: g.mode };
  }, { mode, s, v, o });
  await page.screenshot({ path: `shots/${prefix}-${name}.jpg`, type: 'jpeg', quality: 88, timeout: 60000 }); console.log(name, JSON.stringify(info), Date.now() - t, 'ms');
}
await browser.close(); await server.close();
