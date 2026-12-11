/* ZITADELLE — the commander. Data only; loaded by the server (the stockpile, the strikes themselves) and the
   client (the command panel, the target ring, the aircraft).

   Each side may have one commander: a player who claims the post (the command key) while nobody holds it. They
   keep it, alive or knocked out, until they resign, switch sides or leave. Through the battle the side stockpiles
   supplies on its own; the commander spends them on strikes (STRIKES), aimed at any spot on the map.

   A side with no human players on it is commanded by one of its bots (any player who joins it can take over
   with the command key). It thinks every so often (BOT_COMMAND) and orders what its STRIKES' `ai` hints suit
   best, aimed at what its side knows of the enemy.

   COMMAND
     enabled    false: no commanders, no stockpile, nothing on screen
     start      supplies each side has when a battle starts
     income     supplies a second every side gets, whatever it holds
     perPoint   and this much more a second for each capture point it holds
     cap        the most a side can stockpile
     devStart, devCap   start and cap instead, with the server in dev mode (npm run dev)

   STRIKES: what a commander can order, in panel order. An air strike (the default) is flown in by aircraft; one
   with kind: 'barrage' is the side's artillery instead: no aircraft, no strafing, no flyby (speed, planes,
   bombsPer and the rest don't apply). Its shells land at random spots in the area:
     shells, duration  how many, landing over this many seconds from `delay` on
     salvo             the guns fire together, this many shells at a time: the salvos are spread evenly over
                       `duration`, and a salvo's shells land within `ragged` seconds of each other
     tof               seconds from a salvo firing to its shells landing (at most `delay`): everyone hears each
                       salvo fire (a deep boom, from the side the guns are on) that long before it lands
     cluster           how much the shells bunch toward the centre: 1 spreads them evenly over the area, higher
                       packs more of them near the middle (each one's offset from the centre, as a fraction of
                       the way to the edge, is a random 0..1 raised to this power)
     round             (optional) 'rocket': rockets instead of shells (a launcher's howl when they're fired, a rocket
                       with a flame and smoke trail coming in, seen for `flight` seconds)
     incoming          how far behind its landing spot (back along the heading, toward the guns) a shell is first
                       drawn: it comes in from that side, fast and on a shallow path (an artillery shell, not a
                       mortar bomb)
     flight            seconds a shell is seen in the air, over those last `incoming` units (its landing marker
                       still shows for all of `fall`)
   (A round area: give it the same length and width.)
   One with kind: 'recon' is a single unarmed aircraft (planes: 1) that flies the length of the area and drops
   nothing: each enemy vehicle in the area it passes over (within the area's width) is marked for its side
     reveal          for this many seconds: bots of that side engage it from further off, and its players see a
                     marker on it. Bad weather's `miss` is the chance it isn't made out.
   One with kind: 'flare' is the side's artillery firing star shells: no damage. They burst over random spots in
   the area (bunched by `cluster`, as for a barrage) and hang there, sinking slowly, lighting the ground round
   them for everyone:
     flares, duration  how many, bursting over this many seconds from `delay` on
     burn              seconds each one burns
     light             the radius each one lights (world units)
     tof               seconds from the guns firing to a shell bursting (everyone hears them fire, far off)
   Anything inside the light is seen as on a clear day (by bots, gun crews and players). A strike ordered on a lit
   spot flies under its weather table's `lit` effect instead of the time of day's, if it has one (WEATHER_EFFECTS;
   none does now: aircraft stay grounded at night, flares or not).
   The rest, for any kind:
     name, short     full name, and the label on the command panel
     desc            one line for the panel
     cost            supplies it takes from the stockpile
     cooldown        seconds after ordering one before the side can order the next of this kind
     needs           (optional) 'dark': only when the time of day or the weather darkens or veils the field
     only, not       (optional) nations (AIRCRAFT ids) whose commanders get it, or don't: the commander's own
                     nation (that of the vehicle they're in) decides (strikeFor)
     delay           seconds from the order until the aircraft reach the target area (flying in). The ordering
                     side sees the area the whole time; the enemy only sees and hears the aircraft.
     length, width   the target area: a pill this long (along the aircraft's heading, which is from the side's own
                     rear toward the target unless the commander drags out one of their own) and this wide
     planes          how many aircraft (a finger-four: up to 4). Each goes for an enemy vehicle in the area (the
                     ones nearest the way in first, spread over the flight), or with none there a spot of its own
     aim             (optional) 'centre': the aircraft go for the vehicles nearest the aim point first, instead of
                     those nearest the way in
     bombsPer        bombs each aircraft drops, as a salvo over its target; salvoGap: seconds between them
     dropVar         (optional) each aircraft releases up to this many seconds early or late, at random, so a
                     flight's salvos don't all come off at once (the bombs still go where they were aimed)
     jitter          how far each bomb can land off its aim (world units)
     splash, dmg     each bomb's blast radius (world units) and damage at its centre (40% at the edge, as for
                     mortar bombs; a tank has about 100 x its class hp). It never hurts the ordering side.
     fall            seconds each bomb falls from release to impact (its landing marker shows for that long)
     mark            (optional) the landing marker's radius, on screen at normal zoom (world units; default 14,
                     a mortar bomb's)
     speed           the aircraft's ground speed (world units/s)
     mm              bomb size, for the sound of it coming down
     fuze            (optional) seconds a bomb lies on the ground after it lands before it goes off (none: on impact)
     weather         which WEATHER_EFFECTS table the time of day and the weather are looked up in ('air' or
                     'artillery')
     ai              how a bot commander uses it (none: never):
                       use 'vehicles': on the known enemy vehicles that make the most of the area (each counts
                         1, plus `prefer` for its class: { class key (shared.js CATS): extra }), only when they're
                         worth at least `min`. Of those, it goes for
                         the one worth most over its min, plus `pri`; one it can't afford yet, it saves up for
                       use 'scout': on an objective, when its side knows of fewer than `known` enemies near them
                       use 'light': on an objective with fighting round it (vehicles of both sides near), in the
                         dark, where no flare is burning already
                       (scout and light only when nothing's worth a 'vehicles' strike)
                       spare (optional): only while it would leave at least this much in the stockpile
     strafe          (optional) the aircraft shoot on their way in: for the last `time` seconds before they reach the
                     area, each fires a burst every `every` seconds at the nearest enemy vehicle ahead of it (`near`
                     to `far` ahead, within `width` either side of its track), or into the ground ahead with none
                     there. A burst is `rounds` rounds walked along `len`, `spread` off their line; each round that
                     lands on an enemy vehicle does `dmg`. The rounds look and sound like the aircraft's own guns
                     (AIRCRAFT guns)
     flyby           the warning everyone near gets: `before` seconds before the aircraft reach the area, anyone (either side)
                     whose view is within `near` world units of the target sees the aircraft roar across their
                     screen, huge and low, corner to corner, in `dur` seconds

   AIRCRAFT: each nation's ground-attack aircraft (a fighter-bomber, or the Soviets' Il-2), as drawn from above
   (nose along +x). Sizes are in quarter metres, true to the real aircraft's length and span; AIR_SCALE turns them
   into world units. The commander's own nation flies the strike.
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
     guns            what it strafes with, [kind, calibre mm] each: 'cannon' (an autocannon: drawn and heard like a
                     tank's autocannon rounds) or 'mg' (like a vehicle MG's; 12 mm and up as a heavy MG). A burst's
                     rounds take turns among them
     canopy          (optional) how long the canopy is, x a single-seater's (the Il-2's two-seat glasshouse)
*/
(function (root) {
'use strict';

const COMMAND = { enabled: true, start: 20, income: 0.2, perPoint: 0.05, cap: 100, devStart: 200, devCap: 200 };

const STRIKES = {
  bombing: { name: 'Bombing run', short: 'Bombing run', desc: 'Four aircraft sweep the area, each bombing an enemy vehicle in it. Kills light vehicles, wrecks heavy ones',
             cost: 50, cooldown: 60, delay: 8, length: 1300, width: 520, planes: 4, bombsPer: 2, salvoGap: 0.08, dropVar: 0.25,
             jitter: 40, splash: 95, dmg: 90, fall: 2.5, speed: 950, mm: 250, flyby: { before: 3, near: 1800, dur: 0.9 },
             strafe: { time: 5, near: 200, far: 850, width: 180, every: 0.6, rounds: 6, len: 140, spread: 12, dmg: 4 },
             fuze: 0, mark: 30, ai: { use: 'vehicles', min: 2.5, prefer: { ht: 0.5, htd: 0.5, ag: 0.5 }, pri: 1 }, weather: 'air' },   // fuze off for now (was 0.8)
  precision: { name: 'Precision strike', short: 'Precision', desc: 'One fast aircraft goes for the enemy vehicle nearest the aim point. Can wreck a heavy outright',
             cost: 35, cooldown: 45, delay: 5, length: 500, width: 240, planes: 1, bombsPer: 2, salvoGap: 0.05, dropVar: 0.15, aim: 'centre',
             jitter: 15, splash: 80, dmg: 130, fall: 1.8, speed: 1500, mm: 500, flyby: { before: 2, near: 1800, dur: 0.6 },
             strafe: { time: 3, near: 200, far: 950, width: 150, every: 0.35, rounds: 8, len: 170, spread: 10, dmg: 4 },
             fuze: 0, mark: 30, ai: { use: 'vehicles', min: 1.5, prefer: { ht: 1, htd: 1, ag: 1 }, pri: 0 }, weather: 'air' },   // fuze off for now (was 0.5)
  barrage:   { kind: 'barrage', name: 'Artillery barrage', short: 'Barrage', desc: '122 mm howitzers shell the area for 30 s. Anything in it can be hit, at random',
             cost: 40, cooldown: 75, delay: 6, length: 950, width: 950, shells: 60, duration: 30, salvo: 12, ragged: 1.8, tof: 6, cluster: 1.8,
             splash: 95, dmg: 75, fall: 4.5, incoming: 1400, flight: 0.6, mm: 122, mark: 30, not: ['su'], ai: { use: 'vehicles', min: 2.5, prefer: { ht: 0.3, htd: 0.3, ag: 0.3 }, pri: 0.8 }, weather: 'artillery' },
  katyusha:  { kind: 'barrage', only: ['su'], name: 'Katyusha rocket strike', short: 'Katyusha', desc: 'BM-13 launchers keep up a steady stream of rockets into the area for 30 s. Anything in it can be hit',
             cost: 40, cooldown: 75, delay: 6, length: 1100, width: 1100, shells: 72, duration: 30, salvo: 1, ragged: 0.3, tof: 6, cluster: 1.1,
             splash: 90, dmg: 65, fall: 4.5, incoming: 1800, flight: 1, mm: 132, mark: 30, round: 'rocket', ai: { use: 'vehicles', min: 2.5, prefer: { ht: 0.3, htd: 0.3, ag: 0.3 }, pri: 0.8 }, weather: 'artillery' },
  recon:     { kind: 'recon', name: 'Reconnaissance flight', short: 'Recon', desc: 'One aircraft photographs the area. Every enemy vehicle it passes over is marked for your side for 25 s',
             cost: 15, cooldown: 40, delay: 6, length: 1800, width: 700, planes: 1, speed: 1100, reveal: 25, ai: { use: 'scout', known: 3, spare: 45 }, weather: 'air' },
  flares:    { kind: 'flare', name: 'Illumination', short: 'Flares', desc: 'Star shells light the area for about 40 s. Anything in it can be seen as by day',
             cost: 15, cooldown: 45, delay: 5, length: 1200, width: 1200, flares: 4, duration: 15, burn: 25, light: 600, tof: 5, cluster: 1.5, mm: 105,
             needs: 'dark', ai: { use: 'light', spare: 30 }, weather: 'artillery' },
};

/* BOT_COMMAND: how a bot commander goes about it. Times in seconds.
     think      how often it looks for something worth a strike [min, max]
     gap        and how long after ordering one before it orders another [min, max]
     scatter    how far off its aim can be (world units): it's working from reports
     near       how far from an objective counts as at it (world units, past its radius) */
const BOT_COMMAND = { think: [2, 4], gap: [12, 25], scatter: 120, near: 500 };

/* WEATHER_EFFECTS: how the battle's time of day and weather (shared/conditions.js TIMES and WEATHER ids) affect a
   strike, by its `weather` table. An id left out has no effect. When both the time and the weather have one,
   either grounding grounds it, the chances to miss combine, and the multipliers multiply.
     grounded   it can't be ordered at all (the panel says why)
     miss       chance each aircraft fails to find its target and bombs its own lane instead (1: never finds one)
     scatter    multiplies how far its bombs land off their aim (jitter)
     strafe     multiplies how long it strafes on the way in (0: not at all)
   lit: (optional) the effect that takes the time of day's place when the target is lit by flares (a 'flare'
   strike); the weather's own effect still applies (flares don't lift fog or a storm).
   Artillery fires on map coordinates: weather doesn't touch it. */
const WEATHER_EFFECTS = {
  air: {
    overcast: { miss: 0.3 }, dawn: { miss: 0.3 }, dusk: { miss: 0.3 },
    rain:  { miss: 0.4, scatter: 1.8, strafe: 0.5 },
    snow:  { miss: 0.4, scatter: 1.8, strafe: 0.5 },
    night: { grounded: true },
    fog:   { grounded: true }, storm: { grounded: true },
  },
  artillery: {},
};
// a strike's weather effect under conditions c ({ t: time id, w: weather id }), lit: its target is under flares:
// { grounded, why (the condition's id that grounds it), miss, scatter, strafe }
function strikeWeather(S, c, lit) {
  const T = WEATHER_EFFECTS[S && S.weather] || {}, out = { grounded: false, why: null, miss: 0, scatter: 1, strafe: 1 };
  for (const id of [c && c.t, c && c.w]) {
    const e = lit && T.lit && id === (c && c.t) ? T.lit : T[id];
    if (!e) continue;
    if (e.grounded && !out.grounded) { out.grounded = true; out.why = id; }
    out.miss = 1 - (1 - out.miss) * (1 - (e.miss || 0));
    out.scatter *= e.scatter ?? 1; out.strafe *= e.strafe ?? 1;
  }
  return out;
}

// world units per AIRCRAFT unit: 2.2 puts them at the vehicles' scale (about 8.7 world units a metre)
const AIR_SCALE = 2.2;
// how much bigger than that the aircraft are drawn in the air, being nearer the camera (like a mortar bomb at the
// top of its arc); their shadows on the ground stay to scale. The flight's spacing grows with them.
const AIR_NEAR = 1.4;

const AIRCRAFT = {
  de: { name: 'Fw 190 F-8', len: 36, span: 42, chord: [10, 5.5], sweep: 2, wingX: 0.14, tip: 'square', nose: 'radial', noseW: 8.5, body: 9,
        tail: 15, color: '#5f6a58', under: '#7b8471', spinner: '#2c2e2a', mark: 'cross', band: '#c8b03a' , guns: [['cannon', 20], ['mg', 13], ['mg', 13]] },
  su: { name: 'Il-2 Sturmovik', len: 46, span: 58, chord: [12, 5.5], sweep: 6, wingX: 0.06, tip: 'round', nose: 'inline', noseW: 7, body: 9,
        tail: 16, color: '#5f6b45', under: '#2f3428', spinner: '#4a5038', mark: 'redstar', canopy: 1.6 , guns: [['cannon', 23], ['mg', 7.62], ['mg', 7.62]] },
  us: { name: 'P-47D Thunderbolt', len: 44, span: 50, chord: [11, 6], sweep: 1.5, wingX: 0.1, tip: 'round', nose: 'radial', noseW: 10, body: 10.5,
        tail: 17, color: '#6b6a44', under: '#5a5938', spinner: '#d8d2c0', mark: 'usstar', stripes: true , guns: [['mg', 12.7]] },
  gb: { name: 'Typhoon Mk Ib', len: 39, span: 51, chord: [11, 6.5], sweep: 1, wingX: 0.12, tip: 'round', nose: 'inline', noseW: 8, body: 9.5,
        tail: 16, color: '#5d6650', under: '#7c7a68', spinner: '#c8c4a0', mark: 'roundel', band: '#c8c4a0', stripes: true , guns: [['cannon', 20]] },
  it: { name: 'Macchi C.205 Veltro', len: 35, span: 42, chord: [9, 4.5], sweep: 2, wingX: 0.12, tip: 'round', nose: 'inline', noseW: 5.5, body: 7.5,
        tail: 13, color: '#8a7f55', under: '#5f6646', spinner: '#e8e4d8', mark: 'fasces', band: '#e8e4d8' , guns: [['cannon', 20], ['mg', 12.7]] },
};

// How a strike's flight is seen (the client only: where bombs and rounds land doesn't depend on it). It fades in
// loose and strung out, high up, and closes up into formation as it comes down, formed `formed` seconds before it
// starts strafing (or before it reaches the area, without strafing); flies the run in formation; then, `breakAfter`
// seconds past the area's far end, breaks up: each aircraft peels off on a climbing turn of its own (wingmen
// outward, to the side they fly on) and the flight fades away. Times in seconds.
const FLIGHT_SHOW = {
  fadeIn: 1.2,          // fading in
  formUp: 2.4,          // closing up into formation (from when it starts to fade in)
  formed: 0.4,          // in formation this long before it starts strafing
  loose: 2.6,           // when it first shows: the gaps between aircraft this many times the formation's
  lag: 1.6,             // and the wingmen trailing this many wingspans further back, more for each further out
  high: 0.8,            // and this much higher (x the usual height), coming down as it forms up
  breakAfter: 0.3,      // past the area's far end before it breaks up
  turn: [0.35, 0.95],   // each aircraft's turn as it breaks, rad/s: the leader the gentlest, the last wingman the hardest
  climb: 0.5,           // how much higher (x the usual height) each second as it climbs away
  fadeOut: 1.8,         // fading out, from the break
};

// A flight's formation: each aircraft's place, [along the track, across it], in wingspans of its nation's aircraft
// (x AIR_SCALE on the ground; drawn in the air, x AIR_NEAR too). A finger-four, up to 4 aircraft. formSlot(i, n): the
// place of aircraft i of n, shifted across so the flight's middle is on the track (the server strafes from these, the
// client draws the aircraft there).
const FORMATION = [[0, 0], [-0.8, -1.05], [-0.55, 1.8], [-1.35, 2.85]];
function formSlot(i, n) {
  const k = Math.max(1, Math.min(n, FORMATION.length)), mid = FORMATION.slice(0, k).reduce((m, s) => m + s[1], 0) / k;
  const s = FORMATION[Math.min(i, FORMATION.length - 1)];
  return [s[0], s[1] - mid];
}

// the strikes in panel order
const strikeIds = () => Object.keys(STRIKES);
// does a commander of nation na get strike S (its only / not lists)?
const strikeFor = (S, na) => !!S && (!S.only || S.only.includes(na)) && !(S.not && S.not.includes(na));

const api = { COMMAND, BOT_COMMAND, STRIKES, WEATHER_EFFECTS, AIRCRAFT, AIR_SCALE, AIR_NEAR, FLIGHT_SHOW, FORMATION, formSlot, strikeIds, strikeFor, strikeWeather };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.ZCOMMAND = api;
})(typeof self !== 'undefined' ? self : this);
