/* ZITADELLE — the commander. Data only; loaded by the server (the stockpile, the strikes themselves) and the
   client (the command panel, the target ring, the aircraft).

   Each side may have one commander: a player who claims the post (the command key) while nobody holds it. They
   keep it, alive or knocked out, until they resign, switch sides or leave. Through the battle the side stockpiles
   supplies on its own; the commander spends them on strikes (STRIKES), aimed at any spot on the map.

   COMMAND
     enabled    false: no commanders, no stockpile, nothing on screen
     start      supplies each side has when a battle starts
     income     supplies a second every side gets, whatever it holds
     perPoint   and this much more a second for each capture point it holds
     cap        the most a side can stockpile

   STRIKES: what a commander can order, in panel order
     name, short     full name, and the label on the command panel
     desc            one line for the panel
     cost            supplies it takes from the stockpile
     cooldown        seconds after ordering one before the side can order the next of this kind
     delay           seconds from the order until the first bomb lands (the aircraft flying in). The ordering
                     side sees the target ring the whole time; the enemy only sees and hears the aircraft.
     bombs           how many bombs; they fall in a line (a "stick") centred on the target, along the
                     aircraft's heading (from the side's own rear toward the target, unless the commander
                     drags out a heading of their own)
     length          the stick's length, first bomb to last (world units)
     jitter          how far each bomb can land off its place in the line (world units)
     splash, dmg     each bomb's blast radius (world units) and damage at its centre (40% at the edge, as for
                     mortar bombs; a tank has about 100 x its class hp). It never hurts the ordering side.
     fall            seconds each bomb falls from release to impact (its landing marker shows for that long)
     planes          aircraft drawn flying over (a finger-four: up to 4); speed: their ground speed (world units/s)
     mm              bomb size, for the sound of it coming down
     flyby           the warning everyone near gets: `before` seconds ahead of the first bomb, anyone (either side)
                     whose view is within `near` world units of the target sees the aircraft roar across their
                     screen, huge and low, corner to corner, in `dur` seconds

   AIRCRAFT: each nation's ground-attack aircraft (a fighter-bomber, or the Soviets' Il-2), as drawn from above (nose along +x; sizes in world units). The commander's
   own nation flies the strike.
     name            what it is
     len, span       nose to tail, wingtip to wingtip
     chord           the wing's depth [at the root, at the tip]; sweep: how far the tip's leading edge sits back
     wingX           where the wing's leading edge meets the fuselage, as a share of len ahead of the middle
     tip             wingtip shape: 'round' (elliptical) or 'square'
     nose            'radial' (a blunt round cowling) or 'inline' (a long nose and a pointed spinner); noseW its width
     body            the fuselage's widest (at the cockpit)
     tail            the tailplane's span
     color, under    upper camouflage, and a second colour for the mottling on it
     spinner         the propeller spinner's colour
     mark            national marking on the wings: 'cross', 'redstar', 'usstar', 'roundel', 'fasces' (white cross on
                     the tail, the Italian way)
     band            a fuselage band (colour), or none
     stripes         black and white invasion stripes round the wings and the rear fuselage
     canopy          (optional) how long the canopy is, x a single-seater's (the Il-2's two-seat glasshouse)
*/
(function (root) {
'use strict';

const COMMAND = { enabled: true, start: 20, income: 0.2, perPoint: 0.05, cap: 100 };

const STRIKES = {
  bombing: { name: 'Bombing run', short: 'Bombing run', desc: 'A stick of bombs across the target. Kills light vehicles, wrecks heavy ones',
             cost: 50, cooldown: 60, delay: 8, bombs: 6, length: 380, jitter: 30, splash: 100, dmg: 90, fall: 1.4,
             planes: 4, speed: 600, mm: 250, flyby: { before: 3, near: 1800, dur: 1.3 } },
};

const AIRCRAFT = {
  de: { name: 'Fw 190 F-8', len: 36, span: 42, chord: [10, 5.5], sweep: 2, wingX: 0.14, tip: 'square', nose: 'radial', noseW: 8.5, body: 9,
        tail: 15, color: '#5f6a58', under: '#7b8471', spinner: '#2c2e2a', mark: 'cross', band: '#c8b03a' },
  su: { name: 'Il-2 Sturmovik', len: 40, span: 52, chord: [12, 5.5], sweep: 6, wingX: 0.06, tip: 'round', nose: 'inline', noseW: 7, body: 9,
        tail: 16, color: '#5f6b45', under: '#2f3428', spinner: '#4a5038', mark: 'redstar', canopy: 1.6 },
  us: { name: 'P-47D Thunderbolt', len: 40, span: 45, chord: [11, 6], sweep: 1.5, wingX: 0.1, tip: 'round', nose: 'radial', noseW: 10, body: 10.5,
        tail: 17, color: '#6b6a44', under: '#5a5938', spinner: '#d8d2c0', mark: 'usstar', stripes: true },
  gb: { name: 'Typhoon Mk Ib', len: 37, span: 46, chord: [11, 6.5], sweep: 1, wingX: 0.12, tip: 'round', nose: 'inline', noseW: 8, body: 9.5,
        tail: 16, color: '#5d6650', under: '#7c7a68', spinner: '#c8c4a0', mark: 'roundel', band: '#c8c4a0', stripes: true },
  it: { name: 'Macchi C.205 Veltro', len: 34, span: 38, chord: [9, 4.5], sweep: 2, wingX: 0.12, tip: 'round', nose: 'inline', noseW: 5.5, body: 7.5,
        tail: 13, color: '#8a7f55', under: '#5f6646', spinner: '#e8e4d8', mark: 'fasces', band: '#e8e4d8' },
};

// the strikes in panel order
const strikeIds = () => Object.keys(STRIKES);

const api = { COMMAND, STRIKES, AIRCRAFT, strikeIds };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.ZCOMMAND = api;
})(typeof self !== 'undefined' ? self : this);
