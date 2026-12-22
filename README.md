# Midnight Hairpin

A first-person touge racing game that runs in the browser. A made-up city the size of Tokyo at night, with expressway loops, docks and a mountain pass, taxis to thread between, and tuned cars that race you if you flash your high beams.

Play it: https://davidcbradleyjr.github.io/midnight-hairpin/

This is stage 2, the open city: one car to upgrade and paint, ten races found at gas stations and mini markets, traffic, a full map with directions and fast travel. More rivals and cars come next.

## Run it

Node 20 or newer.

    npm install
    npm run dev

Open the address it prints. `/wheel/` is the steering wheel setup and test page. Force feedback needs desktop Chrome or Edge, on `localhost` or HTTPS. Everything else works without it.

    npm test          # timing, money, saves, gears, input mapping, force feedback safety, city roads and traffic
    npm run build     # static files in dist/

## Controls

| | Keyboard | Controller |
|---|---|---|
| Steer, gas, brake | Arrow keys or WASD | Left stick, triggers |
| High beams, challenge a rival | F | Y |
| Map | M or Tab | X |
| Automatic / manual | T | D-pad up |
| Shift up, down | E, Q | RB, LB |
| Handbrake | Space | A |
| Radio | [ and ] | D-pad left, right |
| View, wipers, back on the road | V, O, R | R3, D-pad down, View |
| Force feedback off | F9 | |

Everything can be changed under Pause, Controls.

## Credits

Cars, brands, characters, places and music are original and fictional. The songs are placeholders. Built with [three.js](https://threejs.org) (MIT). The force feedback code was informed by moza-xinput-bridge and webhid-wheel, both MIT.

Real roads aren't racetracks. Keep it in the game.
