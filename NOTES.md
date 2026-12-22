# Notes

## Where things stand
Stage 2, the open city, is playable: free roam, traffic, map with directions and fast travel, ten races that start at gas stations and mini markets, garage parts and paint, saves. Next stages: content (DJ Velvet, Dr. Shimizu, Last Bus, more cars, more stations, fog and rain that change by the hour), then launch (win card, photo mode, replay, credits).

## The city (src/world/city.ts)
Tsukimori is fictional, about 24 by 24 km. Nothing is stored: `city.ts` answers questions about any point (which street, which block, how high, how bright) and the renderer builds chunks around the car. Streets are a bent grid with 96 m blocks; `ways` are the roads that leave the grid: inner and outer expressway loops, four spokes, ramps, a skyline road and Kurosugi Pass.
- +x is west and +z is north. Everyone drives on the left.
- `Surface` is what a car stands on. Each car owns one because it remembers whether it is on the deck or on the street below.
- `Traffic` keeps up to 44 cars near the player. They follow signals, keep distance, turn, and wait for fast cars at crossings. They are solid but simple: no tyre physics.
- Street races are two crossings and the shortest streets between them. Mountain and expressway races are a stretch of a way. Traffic stays on during races, thinner.
- `stations` are the lots where rivals wait. The empty block, the solid pumps and shops, the parking bays and the map pin all come from that one list. `src/render/stations.ts` draws them.
- Ramps land at the kerb and take the outside lane for a while. `freeWidth` tells traffic how much street is left beside them.
- Traffic in the fast lane moves left for anyone coming up quickly. Cars that block each other in a junction squeeze past after seven seconds.
- Rivals look down the course for traffic, choose a clear lane or brake (`Unit.mind`).

## Decisions
- Changes of scene go through `Game.change`: loading screen up, wheel force zero, clock stopped, blocks built about 9 ms at a time, one frame drawn, screen away. The moving lines use CSS transforms so they keep going while a block is being built. With `?manual=1` it all happens at once, for tests.
- Own physics at 480 Hz, no physics engine. Guard rail contact is solved in road coordinates (distance along, distance across), which is cheap and cannot tunnel. Revisit if the open world needs free-standing objects.
- Rivals drive the same `Vehicle` as the player, with their own style numbers. No rubber-banding: `src/game/form.ts` settles how good they are before the race. They get a little sharper each time you beat them, fit an engine step for every three parts you own, and the Rivals setting (Relaxed, Normal, Fast) shifts them all.
- The racing line is the shortest way through first, then bent as little as possible, which gives wide in, inside, wide out. Speeds come from that line (`Line` in `src/physics/driver.ts`).
- Hands (`src/render/grips.ts`) hold one spot on the rim and turn with it. Past about 70 degrees one hand lets go and takes a new hold while the other keeps turning.
- Races start side by side. The rival turns translucent when the cars overlap. First win on a course pays most, repeats pay less, a loss still pays a little.
- Conventions: +z forward, +x left, positive curvature, yaw and lateral offset are left. Player steering input is positive right.
- One rear-facing render feeds all three mirrors, every second frame.
- Force feedback is built from the HID descriptor the device reports. Unknown layout: it stays off and says why.
- Saves are in localStorage with an export code. No backend.

- Wheels are built in code (`src/render/wheels.ts`), round and level with the widest part of the arch over them. The wheels in the model files are slightly crooked and carry scraps of bodywork, so they are not used. Above about 25 km/h the spokes fade into a blurred disc; without it they seem to jump about.
- The cars on the title screen look out for traffic and each other with the same `mind` rivals use in a race, and are solid.

## Force feedback safety (src/input/ffb.ts)
Off at start, first enabled at 20%, hard ceiling 80%, full-scale change limited to 9 per second, each effect lasts 120 ms, requests go stale after 90 ms. Zero on pause, menus, a hard crash (0.4 s), lost focus, hidden tab, disconnect or error. F9 turns it off. Tests use a simulated wheel. Behaviour on real hardware has to be checked by a person.

## Tuning values
| | Hayate S20 (player) | Komame Turbo (Mochi) |
|---|---|---|
| 0-100 km/h | 7.9 s | 9.7 s |
| Quarter mile | 15.7 s | 17.5 s |
| Top speed | 239 km/h | 185 km/h |
| 100-0 | 37.6 m | 37.5 m |
| Cornering, damp street | 0.94 to 1.03 g | about 1 g |

Grip (`npx vite-node tools/grip.ts [wetness] [stability]` prints cornering, slides and recoveries for each car):
- Rear tires grip a little more than fronts, so cars push wide before they spin. Past the peak a tire keeps 90% of its grip.
- A damp street costs about 4% grip, rain about 14% (`wetShare`).
- Keyboard, pad and touch steering ask for the turn the tires can give (`assistedLimit`), with extra lock only to catch a slide. A real wheel is never limited.
- Traction control allows less wheelspin while cornering. Stability control acts past 5 degrees of slide, stays off on the handbrake, and scales with the setting.
- Rivals' `mu`, `corner` and `brake` are set against these tires. Change them together.

Mochi takes about 101 s. Simulated players (`npx vite-node tools/balance.ts`): first drive 118 s, casual 108 s, good 96 s, fast 90 s. These stand in for people and need checking against real first attempts.
Payout: first win ¥60,000, repeat ¥30,000, clean +¥10,000, up to +¥10,000 for margin, a loss pays ¥5,000.

## Tools
- `node tools/play.mjs [first|city|wheel|loading|<rival id>]` plays the game in a browser and checks each step. Set `PORT` to run several at once.
- `node tools/shot.mjs a night:street/0,0:14 deck:way/c1,1200:30 twins:race/tanuki,1500:35` takes screenshots from chosen spots.
- `npx vite-node tools/courses.ts [rival id] [traffic]` drives every course and reports times and contacts. `tools/citymap.ts` draws the plan.
- `npx vite-node tools/offroad.ts [traffic|escort|ramps|<rival id>]` measures how far cars stray past the kerb.
- `npx vite-node tools/simulate.ts` prints performance figures. `npm run music` renders the songs again.

## Assets
| Asset | Source |
|---|---|
| City, roads, trees, signs, shop fronts, cockpit, textures | Generated in code |
| Four songs in `public/radio` | Generated in code by `tools/music`. Placeholders |
| Engine, tyres, turbo, wind | Synthesised live |
| Car bodies `kaze` (the player's), `hayate`, `mochi`, `hatch`, `mid`, `taxi`, `truck` and the gloved `hand` in `public/models` | Tripo text to 3D, 2026-12-22 |

Every Tripo prompt asked for an original, fictional design with no logos, badges or text. The tuned cars asked for wide arches, deep front lips, large wings and low ride height; the taxi and truck asked for plain everyday vehicles. The player's car asked for a new face, tail and roofline; its full-width light bars are painted on by the shader because the raw model came with ordinary round lamps. The hand asked for a leather driving glove closed around a rim.

`tools/build-cars.mjs` turns each raw car into a body, a distance version and one wheel (no longer used by the game), and finds the right pivots. `tools/build-hand.mjs` does the glove. Paint, lamps and glove colours are applied by shaders in `src/render/carbody.ts` and `cockpit.ts`, so one body can be any colour. The cockpit is built in code.

## Not verified
- How long the loading screens last on a real computer. In a software renderer they are slow, and most of that is the first draw.
- Frame rate on a real graphics card. All checks so far ran on a software renderer.
- How any of the audio sounds.
- Phone tilt steering, and frame rate on phones.
- How hard each race is for a person, now that rivals are quicker. Times come from simulated drivers.
- Any real wheel, controller or phone.
- Whether the title is already used by another game.
- Traffic during long play sessions. Automated drives covered a few minutes each.
- Japanese signs rely on fonts installed on the player's computer.
