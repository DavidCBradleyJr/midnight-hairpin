// Drives the real game with its loop stopped and photographs chosen moments.
// node tools/shot.mjs <outPrefix> <spec...>
// spec: name:where:speed[:key=value...]   where: title | street/<i>,<j>[,axis,dir] | way/<id>,<s>[,dir] | race/<rival>,<s> | meet/<rival>
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
const [prefix, ...specs] = process.argv.slice(2);
const W = Number(process.env.W || 1280), H = Number(process.env.H || 720), PORT = Number(process.env.PORT || 5199);
const server = await createServer({ server: { port: PORT, hmr: false }, logLevel: 'silent', cacheDir: 'node_modules/.vite-' + PORT }); await server.listen();
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-background-networking'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', e => console.log('PAGEERROR', e.message, e.stack?.split('\n').slice(1, 4).join(' '))); page.on('console', m => { if (['error', 'warning', 'info'].includes(m.type())) console.log(m.type(), m.text().slice(0, 700).replace(/\n+/g, ' | ')); });
const t0 = Date.now(); await page.goto(`http://localhost:${PORT}/?manual=1`); await page.waitForSelector('body[data-ready="1"]', { timeout: 150000 }); console.log('ready', Date.now() - t0, 'ms');
for (const sp of specs) {
  const [name, where, v, ...kv] = sp.split(':'); const o = Object.fromEntries(kv.map(q => q.split('='))); const t = Date.now();
  const info = await page.evaluate(async ({ where, v, o }) => {
    const g = window.__mh, C = await import('/src/world/city.ts'), { setOn } = await import('/src/game/unit.ts'); g.manual = true; const [kind, rest = ''] = where.split('/'), a = rest.split(',');
    g.input.update = () => { const k = g.car; Object.assign(g.input, { steer: +(o.steer ?? 0), throttle: +(o.gas ?? 0.25), brake: +(o.brake ?? 0), handbrake: 0, clutch: 0, look: +(o.look ?? 0) }); void k; };
    g.save.settings.rain = o.rain ? 'on' : 'off'; if (o.q) g.save.settings.quality = o.q; g.applySettings(); if (o.won) g.save.wins = { mochi: 1, paperboy: 1 }, g.pins = (await import('/src/ui/map.ts')).pins(g);
    if (kind === 'title') { g.toTitle(); g.cineShot = +(o.shot ?? 0); g.cineClock = 0; } else { if (g.mode === 'title') g.drive(); if (g.race) g.cruiseAgain(); }
    if (kind === 'street') { g.send(); const ax = +(a[2] ?? 0), dir = +(a[3] ?? 1), i = +a[0], j = +a[1], u = ax ? C.line(j, 0) : C.line(i, 0), w = ax ? C.line(i, 1) : C.line(j, 1), p = C.toWorld(u + (ax ? +(o.off ?? 0) : 0), w + (ax ? 0 : +(o.off ?? 0))), q = C.axes(u, w); g.street(p.x, p.z, Math.atan2((ax ? q.ux : q.vx) * dir, (ax ? q.uz : q.vz) * dir), +v); g.settle(); }
    if (kind === 'way') { g.send(); const w = C.wayById.get(a[0]), s = +a[1], dir = +(a[2] ?? 1), p = w.road.at(s, { ...g.prog }), d = (o.d !== undefined ? +o.d : w.kind === 'ramp' ? 0 : w.road.halfWidth[0] * .5) * dir; g.surface.set(w, s); const x = p.x + Math.cos(p.h) * d, z = p.z - Math.sin(p.h) * d, h = p.h + (dir < 0 ? Math.PI : 0); g.car.placeAt(x, z, h, +v); g.settle(); }
    if (kind === 'race') { const { rivalById } = await import('/src/data/rivals.ts'); const r = rivalById.get(a[0]); g.grid(r); await Promise.all([...g.rides.values()].map(q => q.ready)); g.count = 0.01; g.advance(0.02); const R = g.race, s = +a[1]; if (s > 0) { setOn(g.car, R, s, +(o.d ?? 1), +v); R.road.locate(g.car.x, g.car.z, -1, g.prog); g.units.forEach((u, k) => { setOn(u.car, R, s + +(o.gap ?? 14) + k * 9, -1.5 + k * 2, +v); }); g.settle(); } }
    if (kind === 'meet') { const { rivalById } = await import('/src/data/rivals.ts'); g.wait(rivalById.get(a[0])); await Promise.all([...g.rides.values()].map(q => q.ready)); g.travel(g.pins.find(p => p.id === a[0])); if (o.at) { const [d, al, tn] = o.at.split(',').map(Number), q = g.meets.get(a[0]).stop.at(d, al); g.surface.drop(q.x, q.z, q.y); g.car.placeAt(q.x, q.z, q.h + Math.PI + tn, 0); } }
    g.view = o.view ?? 'cockpit'; g.highHeld = !!o.high; const T = +(o.t ?? 0.6); if (T === 0) g.around(0.05); for (let i = 0; i < T * 60; i++) g.advance(1 / 60);
    if (o.wheel) { const w = +o.wheel, u = g.input.update; for (let k = 1; k <= 60; k++) g.cockpit.grips.update(1 / 60, w * k / 60); g.input.update = () => { u(); g.input.rim = w; }; g.input.rim = w; g.wheelVisual = w; }
    for (let i = 0; i < 40; i++) { g.frame++; g.rig.updateMatrixWorld(); g.lampPool(.05); const p = g.pipe.render, m = g.mirror.render; g.pipe.render = () => {}; g.mirror.render = () => {}; g.mirrors = () => {}; if (i > 36) g.draw(1 / 30); g.pipe.render = p; g.mirror.render = m; } delete g.mirrors; g.draw(1 / 60);
    if (o.ui) { g.pause(); g.ui[o.ui](); if (o.k) { g.ui.big.v.k = +o.k; g.ui.big.paint(); } if (o.pick) g.ui.big.choose(g.pins.find(p => p.id === o.pick)); } const i = g.pipe.renderer.info.render; const out = { x: g.car.x | 0, z: g.car.z | 0, y: +g.surface.y.toFixed(1), way: g.surface.way?.id, kmh: g.car.kmh | 0, calls: i.calls, tris: i.triangles, mode: g.mode, traffic: g.traffic.agents.length }; g.input.rim = null; return out;
  }, { where, v, o });
  await page.screenshot({ path: `shots/${prefix}-${name}.jpg`, type: 'jpeg', quality: 88, timeout: 90000 }); console.log(name, JSON.stringify(info), Date.now() - t, 'ms'); if (o.ui) await page.evaluate(() => window.__mh.unpause());
}
await browser.close(); await server.close();
