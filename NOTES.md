# Notes

## Where things stand
Stage 1, the vertical slice, is playable from start to finish: title, drive, challenge, race, payout, race again. Next stages: open world, content, launch.

## Decisions
- Own physics at 480 Hz, no physics engine. Guard rail contact is solved in road coordinates (distance along, distance across), which is cheap and cannot tunnel. Revisit if the open world needs free-standing objects.
- Rivals drive the same `Vehicle` as the player, with their own style numbers. No rubber-banding.
- Race: from the lay-by to the finish gate, 2035 m, side by side start, the rival turns translucent when the cars overlap.
- Conventions: +z forward, +x left, positive curvature, yaw and lateral offset are left. Player steering input is positive right.
- One rear-facing render feeds all three mirrors, every second frame.
- Force feedback is built from the HID descriptor the device reports. Unknown layout: it stays off and says why.
- Saves are in localStorage with an export code. No backend.

## Force feedback safety (src/input/ffb.ts)
Off at start, first enabled at 20%, hard ceiling 80%, full-scale change limited to 9 per second, each effect lasts 120 ms, requests go stale after 90 ms. Zero on pause, menus, a hard crash (0.4 s), lost focus, hidden tab, disconnect or error. F9 turns it off. Tests use a simulated wheel. Behaviour on real hardware has to be checked by a person.

## Tuning values
| | Hayate S20 (player) | Komame Turbo (Mochi) |
|---|---|---|
| 0-100 km/h | 8.1 s | 9.7 s |
| Quarter mile | 15.8 s | 17.5 s |
| Top speed | 238 km/h | 185 km/h |
| 100-0 | 42.9 m | 40.9 m |

Mochi takes about 118 s. Simulated players (`npx vite-node tools/balance.ts`): first drive 125 s, casual 114 s, good 103 s, fast 97 s. These stand in for people and need checking against real first attempts.
Payout: first win ¥60,000, repeat ¥30,000, clean +¥10,000, up to +¥10,000 for margin, a loss pays ¥5,000.

## Tools
- `node tools/play.mjs` plays the slice and the wheel page in a browser and checks each step.
- `node tools/shot.mjs a hair:race:690:11` takes screenshots from chosen spots.
- `npx vite-node tools/simulate.ts` prints performance figures. `npm run music` renders the songs again.

## Assets
| Asset | Source |
|---|---|
| Road, trees, signs, cockpit, Mochi's van, textures | Generated in code |
| Four songs in `public/radio` | Generated in code by `tools/music`. Placeholders |
| Engine, tyres, turbo, wind | Synthesised live |
| Player car body | Tripo text to 3D, model v3.5-20261108, 2026-12-22, private model. In the game as `public/models/hayate.glb`, 0.9 MB |

Tripo prompt, car 1: "Original fictional 1990s Japanese-style two-door sports coupe, front engine rear wheel drive street tuner car", with a long low hood, slim rectangular headlights, four small round tail lights, wide fenders, pearl white paint, dark glass, five-spoke bronze wheels, and no logos, badges or text.

`tools/build-car.mjs` turns the raw file into a body, a distance version and one wheel used four times, removes the badges and plate text the generator added, and moves the wheels to the right pivots. The cockpit is separate and built in code. The paint colour and lights are applied by `src/render/playerbody.ts`.

The generated shape is close to real late-1990s Japanese coupes. Decide before launch whether to restyle it.

## Not verified
- Frame rate on a real graphics card. All checks so far ran on a software renderer.
- How any of the audio sounds.
- The generated car from every angle in daylight.
- Any real wheel, controller or phone.
- Whether the title is already used by another game.
- Japanese signs rely on fonts installed on the player's computer.
