/* ZITADELLE — every vehicle's gameplay statistics, loaded by both the Node server and the browser client.
 *
 * Pure data keyed by vehicle id (the ids in shared.js), with no dependencies: load it before shared.js.
 * shared.js defines what each vehicle is and how it looks (name, shape, barrel geometry, weapon kind) and
 * merges these numbers in; armour, penetration and logistics are read from here directly.
 *
 * Armour and main gun (historical, in mm / rounds):
 *   armor: [front, side, rear]   hull plate thickness in mm
 *   slope: degrees               angle of the upper front plate from vertical (0 = flat, 60 = steeply sloped)
 *   pen:   mm                    main gun penetration with its standard armour-piercing (AP) round at ~500 m
 *   ammo:  rounds                main gun rounds carried
 *   apcr:  rounds                how many of those are APCR (tungsten-cored, faster: more penetration, less
 *                                damage); 0 if the gun had none. Optional apcrPen overrides pen x APCR_PEN.
 *   logi:  seconds               logistics cost: deploying the vehicle adds this to the player's logistics
 *                                load, which drains one second per second. A vehicle can't be deployed while
 *                                that would push the load over LOGI_LIMIT. Missing = free. Steep for the big
 *                                German cats, lighter for their Soviet counterparts (a first pass).
 *   cal:   mm                    main gun calibre (shell guns): firing sound and overmatch
 *
 * Handling (multipliers, 1 = baseline; a missing value takes VEHICLE_DEFAULTS):
 *   hp, ram (collision damage), fov (view range: you see 1750 x fov
 *   world units across the screen, bots spot at 900 x fov), steer: 'neutral' (pivots in place; otherwise
 *   halftracks and trucks steer by wheel and everything else by clutch-brake)
 *   capture: how many vehicles it counts as in a capture zone (light tanks and support trucks 2)
 *
 * Top speed (an actual figure, not a multiplier):
 *   kph: km/h                    road top speed. In game: kph x SPEED_PER_KPH x SPEED_MULT (shared.js) world units/s;
 *                                reversing is half that, and woods and a dead engine slow it further (game.js).
 *                                Approximate historical figures.
 *
 * Turret traverse (an actual rate, not a multiplier):
 *   traverse: degrees/second     turreted vehicles: a full turret rotation (powered where the vehicle had it,
 *                                at normal engine revs; 360 / traverse = seconds for a full turn). Casemates
 *                                and open gun mounts: how fast the gun is laid across its small arc by
 *                                handwheel. Approximate historical figures; x TRAVERSE_MULT in shared.js.
 *   hullTraverse: degrees/second how fast the hull turns at full steering (x HULL_TRAVERSE_MULT in shared.js).
 *                                Clutch-steered vehicles only reach it once moving, wheeled ones can't turn
 *                                standing still, and lost tracks or a dead engine stop or slow it (game.js).
 *                                Historical estimates (pivot rates were rarely recorded): from each vehicle's
 *                                power-to-weight, transmission and steering gear.
 *
 * Main gun (gun: {...}, applied to every barrel; a missing value takes GUN_DEFAULTS):
 *   reload  seconds between shots (x RELOAD_MULT in shared.js); for magazine guns, time to change magazines
 *   clip    rounds per magazine (0 = single-loaded); cycle = seconds between shots while the magazine lasts
 *   dmg     damage multiplier          spd     shell velocity multiplier
 *   pen     shell toughness when shells collide (a multiplier, not mm: armour penetration is pen above)
 *   spread  inaccuracy, radians either side          range   shell travel multiplier
 *   recoil  muzzle blast: how much ground dust a shot kicks up round the vehicle (x vehicle size; firing
 *           doesn't move the vehicle)                splash  blast radius multiplier (0 = none)
 *
 * Second main gun (gun2: {...}, for the barrels shared.js puts in group 1, fired with the main gun's left button):
 *   the same fields as gun, plus penMm (AP penetration in mm; no APCR) and cal (calibre in mm). The M3 Lee's
 *   turret 37mm, beside its 75mm in the hull sponson.
 *
 * Values are approximate historical figures rounded for the game, not a reference.
 */
(function (root) {
'use strict';

const VEHICLES = {
  // ---- Germany ----
  pz2c: { // 20mm KwK 30
    armor: [30, 15, 15],    slope: 10, pen: 23, ammo: 180, apcr: 30, logi: 0, cal: 20,
    kph: 40, hp: 0.8, traverse: 12, hullTraverse: 40, fov: 1.5, ram: 1, capture: 2,
    gun: { reload: 2.3, dmg: 0.38, spd: 1.1, pen: 0.6, spread: 0.025, range: 1, recoil: 0.3, clip: 10, cycle: 0.22 },
  },
  pz38t: { // 37mm KwK 38(t)
    armor: [50, 30, 15],    slope: 15, pen: 41, ammo: 90, apcr: 12, logi: 0, cal: 37,
    kph: 42, hp: 0.8, traverse: 10, hullTraverse: 40, fov: 1.5, ram: 1, capture: 2,
    gun: { reload: 0.5, dmg: 0.6, spd: 1.15, pen: 0.8, spread: 0.05, range: 1, recoil: 0.5 },
  },
  luchs: { // 20mm KwK 38
    armor: [30, 20, 20],    slope: 15, pen: 25, ammo: 330, apcr: 40, logi: 0, cal: 20,
    kph: 60, hp: 0.8, traverse: 12, hullTraverse: 42, fov: 1.5, ram: 1, capture: 2,
    gun: { reload: 2.3, dmg: 0.4, spd: 1.15, pen: 0.62, spread: 0.025, range: 1, recoil: 0.3, clip: 10, cycle: 0.13 },
  },
  pz3: { // 50mm KwK 39 L/60 (spaced front)
    armor: [70, 30, 50],    slope: 10, pen: 61, ammo: 92, apcr: 12, logi: 30, cal: 50,
    kph: 40, hp: 1, traverse: 10, hullTraverse: 34, fov: 1.2, ram: 1,
    gun: { reload: 1, dmg: 1, spd: 1, pen: 1, spread: 0.03, range: 1, recoil: 1 },
  },
  pz4: { // 75mm KwK 40 L/48
    armor: [80, 30, 20],    slope: 10, pen: 91, ammo: 87, apcr: 8, logi: 60, cal: 75,
    kph: 38, hp: 1, traverse: 14, hullTraverse: 30, fov: 1.2, ram: 1,
    gun: { reload: 1, dmg: 1.3, spd: 1.2, pen: 1.2, spread: 0.03, range: 1.15, recoil: 1 },
  },
  hetzer: { // 75mm PaK 39 L/48
    armor: [60, 20, 8],     slope: 60, pen: 91, ammo: 41, apcr: 6, logi: 45, cal: 75,
    kph: 42, hp: 1.1, traverse: 4, hullTraverse: 32, fov: 1.2, ram: 1,
    gun: { reload: 1.15, dmg: 1.4, spd: 1.25, pen: 1.3, spread: 0.03, range: 1.2, recoil: 1.5 },
  },
  stug: { // 75mm StuK 40 L/48
    armor: [80, 30, 50],    slope: 10, pen: 91, ammo: 54, apcr: 6, logi: 60, cal: 75,
    kph: 40, hp: 1.1, traverse: 4, hullTraverse: 32, fov: 1.2, ram: 1,
    gun: { reload: 1.25, dmg: 1.7, spd: 1, pen: 1.3, spread: 0.03, range: 1, recoil: 1.6 },
  },
  jgpz4: { // 75mm PaK 42 L/70
    armor: [80, 40, 20],    slope: 50, pen: 124, ammo: 55, apcr: 8, logi: 90, cal: 75,
    kph: 35, hp: 1.1, traverse: 4, hullTraverse: 28, fov: 1.2, ram: 1,
    gun: { reload: 1.2, dmg: 1.6, spd: 1.55, pen: 1.5, spread: 0.03, range: 1.45, recoil: 1.8 },
  },
  nashorn: { // 88mm PaK 43/1 L/71
    armor: [30, 20, 10], slope: 10, pen: 185, ammo: 40, apcr: 4, logi: 180, cal: 88,
    kph: 42, hp: 1.1, traverse: 5, hullTraverse: 28, fov: 1.4, ram: 1,
    gun: { reload: 1.35, dmg: 2.3, spd: 1.7, pen: 1.8, spread: 0.03, range: 1.55, recoil: 2 },
  },
  sdkfz: { // (switched off)
    kph: 52, hp: 0.85, traverse: 6, hullTraverse: 30, fov: 1, ram: 1,
    gun: { reload: 0.3, dmg: 0.36, spd: 1, pen: 0.6, spread: 0.07, range: 1, recoil: 0.2 },
  },
  tiger: { // 88mm KwK 36 L/56
    armor: [100, 80, 80],   slope: 10, pen: 110, ammo: 92, apcr: 8, logi: 300, cal: 88,
    kph: 38, hp: 1.7, traverse: 6, hullTraverse: 26, fov: 1, ram: 1.4, steer: 'neutral',
    gun: { reload: 1.45, dmg: 2.1, spd: 1.15, pen: 1.6, spread: 0.03, range: 1, recoil: 2 },
  },
  panther: { // 75mm KwK 42 L/70
    armor: [80, 40, 40],    slope: 55, pen: 124, ammo: 79, apcr: 6, logi: 180, cal: 75,
    lights: [-0.62],
    kph: 46, hp: 1, traverse: 15, hullTraverse: 32, fov: 1.2, ram: 1, steer: 'neutral',
    gun: { reload: 1.05, dmg: 1.4, spd: 1.55, pen: 1.45, spread: 0.03, range: 1.4, recoil: 1 },
  },
  jagdpanther: { // 88mm PaK 43 L/71
    armor: [80, 50, 40],    slope: 55, pen: 185, ammo: 57, apcr: 6, logi: 240, cal: 88,
    kph: 46, hp: 1.5, traverse: 4, hullTraverse: 30, fov: 1.4, ram: 1, steer: 'neutral',
    gun: { reload: 1.3, dmg: 2.3, spd: 1.7, pen: 1.8, spread: 0.03, range: 1.5, recoil: 2 },
  },
  ferdinand: { // 88mm PaK 43 L/71
    armor: [200, 80, 80],   slope: 10, pen: 185, ammo: 50, apcr: 6, logi: 360, cal: 88,
    kph: 30, hp: 1.5, traverse: 3, hullTraverse: 20, fov: 1.4, ram: 1, steer: 'neutral',
    gun: { reload: 1.8, dmg: 2.7, spd: 1.75, pen: 2, spread: 0.03, range: 1.6, recoil: 2.4 },
  },
  brummbaer: { // 150mm StuH 43 (shaped charge)
    armor: [100, 50, 20],   slope: 30, pen: 120, ammo: 38, apcr: 0, logi: 180, cal: 150,
    kph: 40, hp: 1.5, traverse: 3, hullTraverse: 24, fov: 1, ram: 1,
    gun: { reload: 2, dmg: 2.6, spd: 0.62, pen: 2.2, spread: 0.03, range: 0.95, recoil: 3, splash: 1.6 },
  },
  wirbelwind: { // 4x 20mm FlaK 38 (Flakvierling), on a Panzer IV hull
    armor: [80, 30, 20],    slope: 10, pen: 25, ammo: 3200, apcr: 400, logi: 45, cal: 20,
    kph: 38, hp: 1, traverse: 30, hullTraverse: 30, fov: 1.3, ram: 1,
    gun: { reload: 2.6, dmg: 0.36, spd: 1.15, pen: 0.6, spread: 0.035, range: 1, recoil: 0.3, clip: 20, cycle: 0.2 },
  },
  ostwind: { // 37mm FlaK 43, on a Panzer IV hull
    armor: [80, 30, 20],    slope: 10, pen: 50, ammo: 1000, apcr: 100, logi: 60, cal: 37,
    kph: 38, hp: 1, traverse: 25, hullTraverse: 30, fov: 1.3, ram: 1,
    gun: { reload: 2.4, dmg: 0.7, spd: 1.15, pen: 0.85, spread: 0.035, range: 1.05, recoil: 0.5, clip: 8, cycle: 0.3 },
  },
  stukafuss: { // (switched off)
    kph: 52, hp: 0.95, traverse: 4, hullTraverse: 30, fov: 1, ram: 1,
    gun: { reload: 2.4, dmg: 1.1, spd: 0.75, pen: 1, spread: 0.12, range: 1.2, recoil: 0.3, splash: 0.9 },
  },
  tiger2: { // 88mm KwK 43 L/71
    armor: [150, 80, 80],   slope: 50, pen: 185, ammo: 86, apcr: 6, logi: 420, cal: 88,
    lights: [-0.62],
    kph: 38, hp: 1.7, traverse: 10, hullTraverse: 22, fov: 1, ram: 1.7, steer: 'neutral',
    gun: { reload: 1.9, dmg: 2.5, spd: 1.35, pen: 1.95, spread: 0.03, range: 1.3, recoil: 2.2 },
  },
  jagdtiger: { // 128mm PaK 44 L/55
    armor: [150, 80, 80],   slope: 50, pen: 212, ammo: 40, apcr: 4, logi: 480, cal: 128,
    kph: 34, hp: 1.5, traverse: 3, hullTraverse: 18, fov: 1, ram: 1, steer: 'neutral',
    gun: { reload: 2.6, dmg: 3.7, spd: 1.75, pen: 2.6, spread: 0.03, range: 1.75, recoil: 3, splash: 1.4 },
  },
  sturmtiger: { // 380mm StuM RM 61 L/5.4 rocket mortar, on a Tiger I hull (14 rounds, crane-loaded)
    armor: [150, 80, 80],   slope: 45, pen: 160, ammo: 14, apcr: 0, logi: 420, cal: 380,
    kph: 40, hp: 1.9, traverse: 3, hullTraverse: 22, fov: 1, ram: 1.4, steer: 'neutral',
    gun: { reload: 11, dmg: 7, spd: 0.55, pen: 3.4, spread: 0.03, range: 1.15, recoil: 3.5, splash: 2.6 },
  },
  kugelblitz: { // (switched off)
    kph: 38, hp: 1, traverse: 40, hullTraverse: 30, fov: 1, ram: 1,
    gun: { reload: 0.17, dmg: 0.62, spd: 1, pen: 0.95, spread: 0.035, range: 1, recoil: 0.2 },
  },
  panzerwerfer: { // (switched off)
    kph: 40, hp: 1.05, traverse: 5, hullTraverse: 28, fov: 1, ram: 1,
    gun: { reload: 2.7, dmg: 1.25, spd: 0.8, pen: 1.1, spread: 0.11, range: 1.3, recoil: 0.25, splash: 1 },
  },

  // ---- Soviet Union ----
  t26: { // 45mm 20-K
    armor: [15, 15, 15],    slope: 15, pen: 43, ammo: 165, apcr: 20, logi: 0, cal: 45,
    kph: 31, hp: 0.8, traverse: 10, hullTraverse: 34, fov: 1.5, ram: 1, capture: 2,
    gun: { reload: 0.48, dmg: 0.55, spd: 1.1, pen: 0.78, spread: 0.05, range: 1, recoil: 0.5 },
  },
  bt7: { // 45mm 20-K
    armor: [22, 13, 13],    slope: 20, pen: 43, ammo: 132, apcr: 16, logi: 0, cal: 45,
    kph: 52, hp: 0.8, traverse: 20, hullTraverse: 44, fov: 1.5, ram: 1, capture: 2,
    gun: { reload: 0.46, dmg: 0.56, spd: 1.12, pen: 0.8, spread: 0.05, range: 1, recoil: 0.5 },
  },
  t28: { // 76mm KT-28 (short)
    armor: [30, 20, 20],    slope: 15, pen: 35, ammo: 70, apcr: 0, logi: 30, cal: 76,
    kph: 37, hp: 1, traverse: 20, hullTraverse: 26, fov: 1.2, ram: 1,
    gun: { reload: 1.1, dmg: 1.1, spd: 0.95, pen: 0.95, spread: 0.03, range: 1, recoil: 1.2 },
  },
  t34: { // 76mm F-34
    armor: [45, 40, 40],    slope: 60, pen: 61, ammo: 77, apcr: 8, logi: 45, cal: 76,
    lights: [-0.62],
    kph: 53, hp: 1, traverse: 25, hullTraverse: 32, fov: 1.2, ram: 1,
    gun: { reload: 1, dmg: 1, spd: 1, pen: 1, spread: 0.03, range: 1, recoil: 1 },
  },
  kv1s: { // 76mm ZiS-5
    armor: [75, 60, 60],    slope: 25, pen: 61, ammo: 114, apcr: 10, logi: 150, cal: 76,
    kph: 43, hp: 1.7, traverse: 18, hullTraverse: 30, fov: 1, ram: 1.2,
    gun: { reload: 1, dmg: 1.35, spd: 1.1, pen: 1.15, spread: 0.03, range: 1, recoil: 1 },
  },
  su100: { // 100mm D-10S
    armor: [75, 45, 45],    slope: 50, pen: 162, ammo: 33, apcr: 4, logi: 180, cal: 100,
    kph: 48, hp: 1.5, traverse: 4, hullTraverse: 30, fov: 1.4, ram: 1,
    gun: { reload: 1.75, dmg: 3, spd: 1.8, pen: 2.3, spread: 0.03, range: 1.7, recoil: 2.6 },
  },
  su122: { // 122mm M-30S (shaped charge)
    armor: [45, 45, 40],    slope: 50, pen: 100, ammo: 40, apcr: 0, logi: 90, cal: 122,
    kph: 55, hp: 1.5, traverse: 3, hullTraverse: 30, fov: 1.2, ram: 1,
    gun: { reload: 1.55, dmg: 1.9, spd: 0.8, pen: 1.5, spread: 0.03, range: 1, recoil: 2, splash: 1 },
  },
  su76: { // 76mm ZiS-3
    armor: [25, 15, 15],    slope: 30, pen: 61, ammo: 60, apcr: 6, logi: 30, cal: 76,
    kph: 45, hp: 1.1, traverse: 5, hullTraverse: 36, fov: 1.2, ram: 1,
    gun: { reload: 1.05, dmg: 1.3, spd: 1.3, pen: 1.2, spread: 0.03, range: 1.2, recoil: 1.4 },
  },
  t70: { // 45mm 20-K
    armor: [45, 15, 25],    slope: 30, pen: 43, ammo: 90, apcr: 12, logi: 0, cal: 45,
    kph: 45, hp: 0.8, traverse: 12, hullTraverse: 40, fov: 1.5, ram: 1, capture: 2,
    gun: { reload: 0.42, dmg: 0.55, spd: 1.15, pen: 0.8, spread: 0.05, range: 1, recoil: 0.5 },
  },
  kv85: { // 85mm D-5T
    armor: [75, 60, 60],    slope: 25, pen: 102, ammo: 70, apcr: 6, logi: 210, cal: 85,
    lights: [-0.62],
    kph: 42, hp: 1.7, traverse: 18, hullTraverse: 26, fov: 1, ram: 1.4,
    gun: { reload: 1.4, dmg: 2, spd: 1.2, pen: 1.6, spread: 0.03, range: 1, recoil: 2 },
  },
  t3485: { // 85mm ZiS-S-53
    armor: [45, 45, 45],    slope: 60, pen: 102, ammo: 56, apcr: 6, logi: 90, cal: 85,
    lights: [-0.62],
    kph: 54, hp: 1, traverse: 30, hullTraverse: 30, fov: 1.2, ram: 1,
    gun: { reload: 1.05, dmg: 1.35, spd: 1.45, pen: 1.4, spread: 0.03, range: 1.35, recoil: 1 },
  },
  su152: { // 152mm ML-20S
    armor: [75, 60, 60],    slope: 25, pen: 125, ammo: 20, apcr: 0, logi: 210, cal: 152,
    kph: 43, hp: 1.5, traverse: 3, hullTraverse: 24, fov: 1.2, ram: 1,
    gun: { reload: 2, dmg: 3, spd: 0.85, pen: 2.3, spread: 0.03, range: 1, recoil: 3, splash: 1.4 },
  },
  su85: { // 85mm D-5S
    armor: [45, 45, 40],    slope: 50, pen: 102, ammo: 48, apcr: 6, logi: 75, cal: 85,
    kph: 47, hp: 1.1, traverse: 4, hullTraverse: 32, fov: 1.2, ram: 1,
    gun: { reload: 1.45, dmg: 2.2, spd: 1.65, pen: 1.8, spread: 0.03, range: 1.55, recoil: 2 },
  },
  zsu37: { // (switched off)
    kph: 45, hp: 0.95, traverse: 30, hullTraverse: 38, fov: 1, ram: 1,
    gun: { reload: 0.15, dmg: 0.5, spd: 1, pen: 0.8, spread: 0.04, range: 1, recoil: 0.2 },
  },
  katyusha: { // (switched off)
    kph: 70, hp: 0.9, traverse: 3, hullTraverse: 28, fov: 1, ram: 1,
    gun: { reload: 2.6, dmg: 1.15, spd: 0.78, pen: 1, spread: 0.13, range: 1.25, recoil: 0.2, splash: 1 },
  },
  is2: { // 122mm D-25T
    armor: [120, 90, 60],   slope: 60, pen: 142, ammo: 28, apcr: 0, logi: 300, cal: 122,
    lights: [-0.62],
    kph: 37, hp: 1.7, traverse: 16, hullTraverse: 26, fov: 1, ram: 1.7,
    gun: { reload: 1.85, dmg: 3, spd: 1.25, pen: 2.1, spread: 0.03, range: 1, recoil: 2.6, splash: 1 },
  },
  t80bvm: { // 125mm 2A46M-4 (developer easter egg: only on a dev server, never for bots; shared.js dev)
    armor: [220, 80, 45],   slope: 68, pen: 290, ammo: 45, apcr: 15, apcrPen: 420, logi: 0, cal: 125,
    lights: [-0.6, 0.6],
    kph: 70, hp: 2.2, traverse: 40, hullTraverse: 48, fov: 1.6, ram: 1.8,
    gun: { reload: 0.8, dmg: 3.4, spd: 1.9, pen: 2.8, spread: 0.012, range: 1.35, recoil: 2.2, splash: 0.6 },
  },
  isu152: { // 152mm ML-20S
    armor: [90, 90, 60],    slope: 30, pen: 125, ammo: 21, apcr: 0, logi: 270, cal: 152,
    kph: 35, hp: 1.5, traverse: 3, hullTraverse: 22, fov: 1.2, ram: 1,
    gun: { reload: 2.6, dmg: 4.4, spd: 0.9, pen: 3, spread: 0.03, range: 1, recoil: 3.4, splash: 1.9 },
  },
  m17: { // (switched off)
    kph: 72, hp: 0.95, traverse: 30, hullTraverse: 30, fov: 1, ram: 1,
    gun: { reload: 0.2, dmg: 0.42, spd: 1, pen: 0.75, spread: 0.06, range: 1, recoil: 0.1 },
  },
  bm31: { // (switched off)
    kph: 70, hp: 1, traverse: 3, hullTraverse: 28, fov: 1, ram: 1,
    gun: { reload: 3, dmg: 1.6, spd: 0.75, pen: 1.3, spread: 0.13, range: 1.3, recoil: 0.25, splash: 1.3 },
  },

  // ---- Italy (not playable yet) ----
  l640: { // 20mm Breda 35
    armor: [30, 15, 15],    slope: 10, pen: 24, ammo: 296, apcr: 30, cal: 20,
    kph: 42, hp: 0.8, traverse: 12, hullTraverse: 40, fov: 1.5, ram: 1, capture: 2,
    gun: { reload: 2, dmg: 0.38, spd: 1.1, pen: 0.55, spread: 0.025, range: 1, recoil: 0.3, clip: 8, cycle: 0.25 },
  },
  m1340: { // 47mm 47/32
    armor: [30, 25, 25],    slope: 15, pen: 43, ammo: 104, apcr: 10, cal: 47,
    kph: 32, hp: 1, traverse: 12, hullTraverse: 30, fov: 1.2, ram: 1,
    gun: { reload: 0.6, dmg: 0.75, spd: 1.1, pen: 0.85, spread: 0.03, range: 1, recoil: 0.7 },
  },
  p2640: { // 75mm 75/34
    armor: [50, 45, 40],    slope: 40, pen: 70, ammo: 65, apcr: 6, cal: 75,
    kph: 40, hp: 1.7, traverse: 15, hullTraverse: 30, fov: 1.0, ram: 1,
    gun: { reload: 1, dmg: 1.2, spd: 1.1, pen: 1.05, spread: 0.03, range: 1, recoil: 1.2 },
  },
  sem7518: { // 75mm 75/18 (shaped charge)
    armor: [50, 25, 25],    slope: 20, pen: 70, ammo: 44, apcr: 0, cal: 75,
    kph: 38, hp: 1.1, traverse: 4, hullTraverse: 30, fov: 1.2, ram: 1,
    gun: { reload: 1.2, dmg: 1.3, spd: 0.85, pen: 1.2, spread: 0.03, range: 1, recoil: 1.4, splash: 0.6 },
  },
  m1139: { // 37mm Vickers-Terni L/40
    armor: [30, 15, 15], slope: 10, pen: 38, ammo: 84, apcr: 10, logi: 0, cal: 37,
    kph: 34, hp: 0.8, traverse: 12, hullTraverse: 30, fov: 1.5, ram: 1, capture: 2,
    gun: { reload: 0.55, dmg: 0.58, spd: 1.05, pen: 0.75, spread: 0.05, range: 1, recoil: 0.5 },
  },
  m1441: { // 47mm 47/32
    armor: [30, 25, 25], slope: 15, pen: 45, ammo: 104, apcr: 10, logi: 30, cal: 47,
    kph: 33, hp: 1, traverse: 12, hullTraverse: 30, fov: 1.2, ram: 1,
    gun: { reload: 0.6, dmg: 0.78, spd: 1.12, pen: 0.88, spread: 0.04, range: 1, recoil: 0.7 },
  },
  m1542: { // 47mm 47/40
    armor: [42, 25, 25], slope: 15, pen: 55, ammo: 111, apcr: 12, logi: 45, cal: 47,
    kph: 35, hp: 1, traverse: 12, hullTraverse: 30, fov: 1.2, ram: 1,
    gun: { reload: 0.6, dmg: 0.82, spd: 1.25, pen: 0.95, spread: 0.04, range: 1.1, recoil: 0.7 },
  },
  sem4732: { // 47mm 47/32
    armor: [30, 15, 10], slope: 10, pen: 43, ammo: 70, apcr: 8, logi: 15, cal: 47,
    kph: 42, hp: 1.1, traverse: 4, hullTraverse: 34, fov: 1.2, ram: 1,
    gun: { reload: 0.55, dmg: 0.75, spd: 1.1, pen: 0.85, spread: 0.04, range: 1.05, recoil: 0.6 },
  },
  sem7534: { // 75mm 75/34
    armor: [50, 25, 25], slope: 20, pen: 70, ammo: 42, apcr: 6, logi: 75, cal: 75,
    kph: 38, hp: 1.1, traverse: 4, hullTraverse: 30, fov: 1.2, ram: 1,
    gun: { reload: 1.15, dmg: 1.3, spd: 1.15, pen: 1.1, spread: 0.03, range: 1.15, recoil: 1.4 },
  },
  sem10525: { // 105mm 105/25 (shaped charge)
    armor: [75, 25, 25], slope: 20, pen: 90, ammo: 48, apcr: 0, logi: 150, cal: 105,
    kph: 35, hp: 1.5, traverse: 3, hullTraverse: 28, fov: 1.0, ram: 1,
    gun: { reload: 1.7, dmg: 2.2, spd: 0.85, pen: 1.6, spread: 0.03, range: 1.05, recoil: 2.2, splash: 1.1 },
  },
  sem9053: { // 90mm 90/53
    armor: [30, 15, 10], slope: 10, pen: 150, ammo: 26, apcr: 4, logi: 150, cal: 90,
    kph: 35, hp: 1.5, traverse: 4, hullTraverse: 28, fov: 1.4, ram: 1,
    gun: { reload: 1.6, dmg: 2.3, spd: 1.65, pen: 1.8, spread: 0.03, range: 1.55, recoil: 2.2 },
  },

  // ---- United States (not playable yet) ----
  m3stuart: { // 37mm M6
    armor: [38, 25, 25],    slope: 20, pen: 46, ammo: 103, apcr: 10, logi: 0, cal: 37,
    kph: 58, hp: 0.8, traverse: 24, hullTraverse: 42, fov: 1.5, ram: 1, capture: 2,
    gun: { reload: 0.48, dmg: 0.58, spd: 1.15, pen: 0.8, spread: 0.05, range: 1, recoil: 0.5 },
  },
  m3lee: { // 75mm M2 in the hull sponson; 37mm M6 in the turret (gun2)
    armor: [51, 38, 38],    slope: 30, pen: 62, ammo: 46, apcr: 0, logi: 60, cal: 75,
    kph: 39, hp: 1.1, traverse: 24, hullTraverse: 30, fov: 1.2, ram: 1.1,
    gun: { reload: 1, dmg: 1.1, spd: 1, pen: 0.95, spread: 0.035, range: 0.95, recoil: 1 },
    gun2: { reload: 0.48, dmg: 0.58, spd: 1.15, pen: 0.8, spread: 0.05, range: 1, recoil: 0.5, penMm: 46, cal: 37 },
  },
  m4sherman: { // 75mm M3
    armor: [51, 38, 38],    slope: 56, pen: 76, ammo: 97, apcr: 6, logi: 60, cal: 75,
    kph: 39, hp: 1, traverse: 24, hullTraverse: 32, fov: 1.2, ram: 1,
    gun: { reload: 1, dmg: 1.15, spd: 1.1, pen: 1, spread: 0.03, range: 1, recoil: 1 },
  },
  m26: { // 90mm M3
    armor: [102, 76, 51],   slope: 46, pen: 147, ammo: 70, apcr: 6, logi: 300, cal: 90,
    kph: 40, hp: 1.7, traverse: 20, hullTraverse: 30, fov: 1.0, ram: 1,
    gun: { reload: 1.35, dmg: 2, spd: 1.45, pen: 1.75, spread: 0.03, range: 1.3, recoil: 2 },
  },
  m10: { // 3-inch M7
    armor: [51, 19, 19],    slope: 55, pen: 99, ammo: 54, apcr: 6, logi: 75, cal: 76,
    kph: 51, hp: 1.1, traverse: 4.5, hullTraverse: 32, fov: 1.2, ram: 1,
    gun: { reload: 1.2, dmg: 1.6, spd: 1.45, pen: 1.5, spread: 0.03, range: 1.4, recoil: 1.6 },
  },
  m5stuart: { // 37mm M6
    armor: [51, 28, 25], slope: 30, pen: 53, ammo: 123, apcr: 12, logi: 0, cal: 37,
    kph: 58, hp: 0.8, traverse: 24, hullTraverse: 44, fov: 1.5, ram: 1, capture: 2,
    gun: { reload: 0.46, dmg: 0.6, spd: 1.2, pen: 0.85, spread: 0.05, range: 1, recoil: 0.5 },
  },
  m24: { // 75mm M6
    armor: [38, 25, 19], slope: 60, pen: 76, ammo: 48, apcr: 6, logi: 30, cal: 75,
    kph: 56, hp: 0.8, traverse: 24, hullTraverse: 42, fov: 1.5, ram: 1, capture: 2,
    gun: { reload: 0.95, dmg: 1.15, spd: 1.1, pen: 1.0, spread: 0.03, range: 1, recoil: 0.9 },
  },
  m4a1_76: { // 76mm M1
    armor: [64, 38, 38], slope: 47, pen: 116, ammo: 71, apcr: 8, logi: 90, cal: 76,
    kph: 39, hp: 1, traverse: 24, hullTraverse: 32, fov: 1.2, ram: 1,
    gun: { reload: 1.1, dmg: 1.35, spd: 1.4, pen: 1.4, spread: 0.03, range: 1.3, recoil: 1.2 },
  },
  m4a3e8: { // 76mm M1A2
    armor: [64, 38, 38], slope: 47, pen: 116, ammo: 71, apcr: 10, logi: 120, cal: 76,
    kph: 42, hp: 1, traverse: 24, hullTraverse: 34, fov: 1.2, ram: 1,
    gun: { reload: 1.05, dmg: 1.35, spd: 1.45, pen: 1.45, spread: 0.03, range: 1.35, recoil: 1.2 },
  },
  m18: { // 76mm M1A1
    armor: [25, 13, 13], slope: 38, pen: 99, ammo: 45, apcr: 6, logi: 75, cal: 76,
    kph: 89, hp: 1.1, traverse: 24, hullTraverse: 46, fov: 1.2, ram: 1,
    gun: { reload: 1.1, dmg: 1.4, spd: 1.45, pen: 1.4, spread: 0.03, range: 1.35, recoil: 1.3 },
  },
  m36: { // 90mm M3
    armor: [51, 19, 19], slope: 55, pen: 147, ammo: 47, apcr: 6, logi: 180, cal: 90,
    kph: 48, hp: 1.5, traverse: 4.5, hullTraverse: 32, fov: 1.4, ram: 1,
    gun: { reload: 1.4, dmg: 2.0, spd: 1.6, pen: 1.75, spread: 0.03, range: 1.5, recoil: 2 },
  },
  m4a3e2: { // 75mm M3
    armor: [100, 76, 38], slope: 47, pen: 76, ammo: 104, apcr: 6, logi: 210, cal: 75,
    kph: 35, hp: 1.7, traverse: 15, hullTraverse: 24, fov: 1.0, ram: 1,
    gun: { reload: 1.0, dmg: 1.15, spd: 1.1, pen: 1.0, spread: 0.03, range: 1, recoil: 1 },
  },
  t28gmc: { // 105mm T5E1
    armor: [305, 64, 51], slope: 0, pen: 200, ammo: 62, apcr: 0, logi: 360, cal: 105,
    kph: 13, hp: 1.5, traverse: 3, hullTraverse: 14, fov: 1.0, ram: 1, steer: 'neutral',
    gun: { reload: 2.1, dmg: 3.0, spd: 1.7, pen: 2.4, spread: 0.03, range: 1.6, recoil: 2.6, splash: 1.1 },
  },

  // ---- United Kingdom (not playable yet) ----
  tetrarch: { // 2-pounder
    armor: [16, 14, 14],    slope: 10, pen: 52, ammo: 50, apcr: 8, logi: 0, cal: 40,
    kph: 64, hp: 0.8, traverse: 12, hullTraverse: 44, fov: 1.5, ram: 1, capture: 2,
    gun: { reload: 0.46, dmg: 0.6, spd: 1.2, pen: 0.85, spread: 0.05, range: 1, recoil: 0.5 },
  },
  cromwell: { // 75mm OQF
    armor: [76, 32, 32],    slope: 0,  pen: 68, ammo: 64, apcr: 6, logi: 60, cal: 75,
    kph: 64, hp: 1, traverse: 24, hullTraverse: 40, fov: 1.2, ram: 1, steer: 'neutral',
    gun: { reload: 1, dmg: 1.15, spd: 1.1, pen: 1, spread: 0.03, range: 1, recoil: 1 },
  },
  grant: { // the M3 Lee with the British turret: 75mm M2 in the hull sponson; 37mm M6 in the turret (gun2)
    armor: [51, 38, 38],    slope: 30, pen: 62, ammo: 46, apcr: 0, logi: 60, cal: 75,
    kph: 39, hp: 1.1, traverse: 24, hullTraverse: 30, fov: 1.2, ram: 1.1,
    gun: { reload: 1, dmg: 1.1, spd: 1, pen: 0.95, spread: 0.035, range: 0.95, recoil: 1 },
    gun2: { reload: 0.48, dmg: 0.58, spd: 1.15, pen: 0.8, spread: 0.05, range: 1, recoil: 0.5, penMm: 46, cal: 37 },
  },
  valentine: { // Valentine IX, 6-pounder
    armor: [65, 60, 60], slope: 0, pen: 89, ammo: 53, apcr: 8, logi: 30, cal: 57,
    kph: 24, hp: 1.1, traverse: 15, hullTraverse: 30, fov: 1.3, ram: 1.1, capture: 2,
    gun: { reload: 0.8, dmg: 0.95, spd: 1.3, pen: 1.15, spread: 0.04, range: 1.15, recoil: 0.9 },
  },
  matilda2: { // 2-pounder
    armor: [78, 65, 55], slope: 0, pen: 52, ammo: 93, apcr: 10, logi: 90, cal: 40,
    kph: 24, hp: 1.7, traverse: 15, hullTraverse: 22, fov: 1, ram: 1.4,
    gun: { reload: 0.46, dmg: 0.6, spd: 1.2, pen: 0.85, spread: 0.05, range: 1, recoil: 0.5 },
  },
  churchill: { // 75mm OQF
    armor: [152, 95, 50],   slope: 0,  pen: 68, ammo: 84, apcr: 6, logi: 150, cal: 75,
    kph: 24, hp: 1.7, traverse: 18, hullTraverse: 26, fov: 1.0, ram: 1.5, steer: 'neutral',
    gun: { reload: 1, dmg: 1.15, spd: 1.1, pen: 1, spread: 0.03, range: 1, recoil: 1 },
  },
  achilles: { // 17-pounder
    armor: [51, 19, 19],    slope: 55, pen: 171, ammo: 50, apcr: 8, logi: 120, cal: 76,
    kph: 51, hp: 1.1, traverse: 4.5, hullTraverse: 32, fov: 1.4, ram: 1,
    gun: { reload: 1.4, dmg: 2.3, spd: 1.75, pen: 1.95, spread: 0.03, range: 1.55, recoil: 2 },
  },
  crusader3: { // 6-pounder
    armor: [51, 28, 28], slope: 20, pen: 89, ammo: 65, apcr: 8, logi: 30, cal: 57,
    kph: 43, hp: 1, traverse: 20, hullTraverse: 38, fov: 1.2, ram: 1,
    gun: { reload: 0.8, dmg: 0.95, spd: 1.3, pen: 1.15, spread: 0.04, range: 1.15, recoil: 0.9 },
  },
  firefly: { // 17-pounder
    armor: [51, 38, 38], slope: 56, pen: 171, ammo: 77, apcr: 8, logi: 150, cal: 76,
    kph: 40, hp: 1, traverse: 24, hullTraverse: 32, fov: 1.2, ram: 1,
    gun: { reload: 1.4, dmg: 2.2, spd: 1.75, pen: 1.9, spread: 0.03, range: 1.5, recoil: 2 },
  },
  comet: { // 77mm HV
    armor: [76, 43, 32], slope: 0, pen: 165, ammo: 61, apcr: 8, logi: 150, cal: 76,
    kph: 51, hp: 1, traverse: 24, hullTraverse: 38, fov: 1.2, ram: 1, steer: 'neutral',
    gun: { reload: 1.25, dmg: 1.9, spd: 1.7, pen: 1.85, spread: 0.03, range: 1.45, recoil: 1.8 },
  },
  archer: { // 17-pounder
    armor: [20, 14, 14], slope: 30, pen: 171, ammo: 39, apcr: 6, logi: 120, cal: 76,
    kph: 32, hp: 1.1, traverse: 4, hullTraverse: 34, fov: 1.2, ram: 1,
    gun: { reload: 1.45, dmg: 2.3, spd: 1.75, pen: 1.95, spread: 0.03, range: 1.55, recoil: 2 },
  },
  tortoise: { // 32-pounder
    armor: [228, 152, 152], slope: 0, pen: 220, ammo: 60, apcr: 0, logi: 420, cal: 94,
    kph: 19, hp: 1.5, traverse: 3, hullTraverse: 12, fov: 1.0, ram: 1, steer: 'neutral',
    gun: { reload: 2.3, dmg: 3.3, spd: 1.75, pen: 2.5, spread: 0.03, range: 1.6, recoil: 2.8, splash: 1 },
  },

  // ---- support trucks: unarmed, soft-skinned (sheet steel and canvas); they build anti-tank guns (support.js).
  //      Light-tank view range (fov 1.5): a high, open cab. kph is cross-country speed, not road speed ----
  blitz: { // Opel Blitz 3t: 90 km/h on roads, about half that across country
    armor: [8, 5, 5], slope: 0, pen: 0, ammo: 0, apcr: 0, logi: 0, cal: 0,
    kph: 45, hp: 0.5, traverse: 0, hullTraverse: 70, fov: 1.5, ram: 0.5, turnRadius: 7.5, capture: 2,
  },
  zis5: { // ZiS-5: 60 km/h on roads; rear-wheel drive, slow going off them
    armor: [8, 5, 5], slope: 0, pen: 0, ammo: 0, apcr: 0, logi: 0, cal: 0,
    kph: 35, hp: 0.5, traverse: 0, hullTraverse: 70, fov: 1.5, ram: 0.5, turnRadius: 8, capture: 2,
  },
  cckw: { // GMC CCKW 2.5t: 72 km/h on roads; 6x6, good across country
    armor: [8, 5, 5], slope: 0, pen: 0, ammo: 0, apcr: 0, logi: 0, cal: 0,
    kph: 45, hp: 0.55, traverse: 0, hullTraverse: 70, fov: 1.5, ram: 0.5, turnRadius: 8.5, capture: 2,
  },
  bedford: { // Bedford QL: 61 km/h on roads; 4x4
    armor: [8, 5, 5], slope: 0, pen: 0, ammo: 0, apcr: 0, logi: 0, cal: 0,
    kph: 42, hp: 0.5, traverse: 0, hullTraverse: 70, fov: 1.5, ram: 0.5, turnRadius: 8, capture: 2,
  },
  fiat626: { // Fiat 626: 60 km/h on roads
    armor: [8, 5, 5], slope: 0, pen: 0, ammo: 0, apcr: 0, logi: 0, cal: 0,
    kph: 35, hp: 0.45, traverse: 0, hullTraverse: 70, fov: 1.5, ram: 0.5, turnRadius: 7.5, capture: 2,
  },
  // second tier: heavier, a little slower and wider-turning
  bussing: { // Büssing-NAG 4500: 4.5 t, 4x2 (some 4x4); heavy going off the road
    armor: [8, 5, 5], slope: 0, pen: 0, ammo: 0, apcr: 0, logi: 0, cal: 0,
    kph: 36, hp: 0.6, traverse: 0, hullTraverse: 60, fov: 1.5, ram: 0.6, turnRadius: 9.5, capture: 2,
  },
  us6: { // Studebaker US6: 6x6, 72 km/h on roads
    armor: [8, 5, 5], slope: 0, pen: 0, ammo: 0, apcr: 0, logi: 0, cal: 0,
    kph: 42, hp: 0.6, traverse: 0, hullTraverse: 60, fov: 1.5, ram: 0.6, turnRadius: 9, capture: 2,
  },
  diamondt: { // Diamond T 968: 6x6, 64 km/h on roads
    armor: [8, 5, 5], slope: 0, pen: 0, ammo: 0, apcr: 0, logi: 0, cal: 0,
    kph: 40, hp: 0.65, traverse: 0, hullTraverse: 60, fov: 1.5, ram: 0.6, turnRadius: 10, capture: 2,
  },
  matador: { // AEC Matador: 4x4 gun tractor, 58 km/h on roads
    armor: [8, 5, 5], slope: 0, pen: 0, ammo: 0, apcr: 0, logi: 0, cal: 0,
    kph: 38, hp: 0.65, traverse: 0, hullTraverse: 60, fov: 1.5, ram: 0.6, turnRadius: 9.5, capture: 2,
  },
  fiat666: { // Fiat 666: 6.5 t, 4x2
    armor: [8, 5, 5], slope: 0, pen: 0, ammo: 0, apcr: 0, logi: 0, cal: 0,
    kph: 32, hp: 0.6, traverse: 0, hullTraverse: 60, fov: 1.5, ram: 0.6, turnRadius: 9.5, capture: 2,
  },
};

// ---- secondary machine guns ----
// reload = time between rounds; clip = rounds per belt/drum/pan; mag = seconds to change it once empty;
// pen = shell toughness multiplier (as for main guns); penMm = armour penetration in mm; cal = calibre in mm
// reload = seconds between rounds: each MG's real cyclic rate of fire (60 / rpm)
const MGS = {
  mg34:    { name: 'MG 34',    dmg: 0.22, pen: 0.5, reload: 0.07, spread: 0.045, spd: 1.15, range: 0.85, clip: 50, mag: 4,   penMm: 8,  cal: 7.9 },   // 50-round belt drum; ~850 rpm
  dt:      { name: 'DT',       dmg: 0.2,  pen: 0.5, reload: 0.1,   spread: 0.045, spd: 1.15, range: 0.85, clip: 63, mag: 4.5, penMm: 8,  cal: 7.9 },   // 63-round pan; ~600 rpm
  dshk:    { name: 'DShK',     dmg: 0.38, pen: 0.9, reload: 0.105, spread: 0.04, spd: 1.2,  range: 0.95, clip: 50, mag: 5,   penMm: 20, cal: 12.7 },  // 50-round belt box; ~575 rpm
  breda38: { name: 'Breda 38', dmg: 0.2,  pen: 0.5, reload: 0.11, spread: 0.045, spd: 1.1,  range: 0.85, clip: 24, mag: 3.5, penMm: 8,  cal: 7.9 },   // 24-round box; ~550 rpm
  m1919:   { name: 'M1919',    dmg: 0.2,  pen: 0.5, reload: 0.12,  spread: 0.045, spd: 1.15, range: 0.85, clip: 50, mag: 4,   penMm: 8,  cal: 7.9 },   // .30 cal belt; ~500 rpm
  m2hb:    { name: 'M2 .50',   dmg: 0.38, pen: 0.9, reload: 0.12, spread: 0.04, spd: 1.2,  range: 0.95, clip: 50, mag: 5,   penMm: 20, cal: 12.7 },  // .50 cal belt; ~500 rpm
  besa:    { name: 'BESA',     dmg: 0.21, pen: 0.5, reload: 0.1,  spread: 0.045, spd: 1.15, range: 0.85, clip: 50, mag: 4,   penMm: 8,  cal: 7.9 },   // 7.92mm belt; ~600 rpm
};

// ---- handling and main gun stats, for shared.js to merge into the vehicle definitions ----
// turnRadius: metres, the tightest circle a wheeled vehicle can turn (halftracks and trucks; tracks ignore it).
// lights: headlamps across the front, as offsets from the centreline in hull half-widths (- = left). Most vehicles
// carried a pair; late T-34s, the KV-85, IS-2, Panther and Tiger II a single lamp on the left of the glacis.
const VEHICLE_DEFAULTS = { kph: 40, hp: 1, traverse: 12, hullTraverse: 30, fov: 1, ram: 1, capture: 1, lights: [-0.62, 0.62], turnRadius: 9 };
const GUN_DEFAULTS = { reload: 1, dmg: 1, spd: 1, pen: 1, spread: 0.03, range: 1, recoil: 1, splash: 0, clip: 0, cycle: 0 };
// { vehicle: {kph, hp, traverse, hullTraverse, fov, ram, capture, lights[, steer]}, gun: {...}, cal, gun2 } for a vehicle id
function statsOf(id) {
  const v = VEHICLES[id] || {}, vehicle = {};
  for (const k in VEHICLE_DEFAULTS) vehicle[k] = v[k] !== undefined ? v[k] : VEHICLE_DEFAULTS[k];
  if (v.steer) vehicle.steer = v.steer;
  return { vehicle, gun: Object.assign({}, GUN_DEFAULTS, v.gun), cal: v.cal || 0, gun2: v.gun2 ? Object.assign({}, GUN_DEFAULTS, v.gun2) : null };
}

// [front, side, rear] armour in mm for a vehicle id (null if it has none)
const armorOf = id => (VEHICLES[id] && VEHICLES[id].armor) || null;
// main gun penetration in mm for a vehicle id (null if it has none)
const penOf = id => (VEHICLES[id] && VEHICLES[id].pen) || null;
// front plate slope in degrees (0 if unknown)
const slopeOf = id => (VEHICLES[id] ? VEHICLES[id].slope || 0 : 0);
// APCR: how much more it penetrates than the gun's AP round (unless a vehicle gives its own apcrPen)
const APCR_PEN = 1.4;
const apcrPenOf = id => (VEHICLES[id] && VEHICLES[id].pen ? VEHICLES[id].apcrPen || Math.round(VEHICLES[id].pen * APCR_PEN) : null);
// main gun load: { total, apcr } (AP = total - apcr)
const ammoOf = id => (VEHICLES[id] ? { total: VEHICLES[id].ammo || 60, apcr: VEHICLES[id].apcr || 0 } : { total: 60, apcr: 0 });

// ---- components: hidden health pools inside every vehicle ----
// disabled: switched off (never damaged, not shown, bots ignore it); delete the flag to bring it back.
// hp: share of the vehicle's max hp; repair: seconds until a destroyed one works again (the same anywhere).
// Where they sit and what hits them is in game.js (hitParts).
const COMPONENTS = {
  tracks: { name: 'Tracks',     hp: 0.25, repair: 10 },   // destroyed: immobilised (the turret still works)
  engine: { name: 'Engine',     hp: 0.25, repair: 20 },   // destroyed: ENGINE_SPEED top speed, ENGINE_TURN hull turning
  ammo:   { name: 'Ammo rack',  hp: 0.25, repair: 20, burst: 0.15, fx: 4 },
  fuel:   { name: 'Fuel tank',  hp: 0.20, repair: 15, burst: 0.12, fx: 4 },
};
const COMPONENT_IDS = Object.keys(COMPONENTS);
// Repair kit (R): fixes every component at once, destroyed or damaged; then it needs cooldown seconds before it
// can be used again. Every vehicle deploys with one ready. It isn't used up if nothing needs fixing.
// enabled: false switches it off everywhere (R does nothing, bots don't use it, the HUD slot is hidden).
const REPAIR_KIT = { enabled: false, cooldown: 75 };
const ENGINE_SPEED = 0.3, ENGINE_TURN = 0.5;
// burst: share of the vehicle's max hp dealt once, on the hit that destroys the component (no damage over
// time). fx: seconds of effect after it's destroyed: a fuel tank burns on the side that was hit, an ammo rack
// cooks off, throwing sparks out of that side.

// logistics: the most load a player can carry (seconds), and a vehicle's cost (0 if it has none)
const LOGI_LIMIT = 600;
const logiOf = id => (VEHICLES[id] ? VEHICLES[id].logi || 0 : 0);

const ARMOR = { VEHICLES, MGS, COMPONENTS, COMPONENT_IDS, REPAIR_KIT, ENGINE_SPEED, ENGINE_TURN, VEHICLE_DEFAULTS, GUN_DEFAULTS, statsOf, armorOf, penOf, slopeOf, APCR_PEN, apcrPenOf, ammoOf, LOGI_LIMIT, logiOf };
if (typeof module !== 'undefined' && module.exports) module.exports = ARMOR;
else root.ZARMOR = ARMOR;
})(typeof self !== 'undefined' ? self : this);
