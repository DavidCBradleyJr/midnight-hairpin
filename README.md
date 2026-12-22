# Midnight Hairpin

A first-person touge racing game that runs in the browser. One wet mountain road, a turbo coupe, a working cockpit, a radio, and a rice-cake delivery driver who is quicker than expected.

This is the first playable slice: one car, one pass, one rival.

## Run it

Node 20 or newer.

    npm install
    npm run dev

Open the address it prints. `/wheel/` is the steering wheel setup and test page. Force feedback needs desktop Chrome or Edge, on `localhost` or HTTPS. Everything else works without it.

    npm test          # timing, money, saves, gears, input mapping, force feedback safety
    npm run build     # static files in dist/

## Controls

| | Keyboard | Controller |
|---|---|---|
| Steer, gas, brake | Arrow keys or WASD | Left stick, triggers |
| High beams, challenge a rival | F | Y |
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
