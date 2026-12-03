/* ZITADELLE — support vehicles and what they build. Data plus a few lookups; loaded by the server (building,
   the guns' fire) and the client (the build prompt, drawing the guns).

   A support vehicle is a class in shared.js with support: true, in the 'sv' reserve category. It carries no
   weapons; it builds emplacements. Each nation's truck builds its own anti-tank gun (TRUCK_BUILDS).

   BUILD   the rules for building, whatever the vehicle
             time       seconds to emplace a gun; the truck must stay stopped the whole time
             still      world units/s: the truck counts as stopped below this speed
             ahead      how far in front of the truck's nose the gun is set down (world units)
             carry      guns a truck carries per deployment
             maxAlive   most guns one player can have standing at once (building another is refused)
             score      score for each gun emplaced

   EMPLACEMENTS  each kind of gun
             name, faction
             r          its size (world units; collision and drawing)
             hp         how much damage the gun and crew take before the gun is knocked out (a tank main gun
                        shell does ~25-45; an MG round ~3)
             arc        half-angle (radians) it can traverse either side of the way it was set down facing
             traverse   degrees/second it swings (x TRAVERSE_MULT, like tank turrets)
             shift      degrees/second the crew can heave the whole gun (trails and all) round toward a target
                        outside its arc; it can't fire until the target is inside
             max        (optional) most of this kind one player can have standing at once, instead of BUILD.maxAlive
             fov        how far the crew spots and engages, like a vehicle's fov: 900 x fov world units (x the battle's
                        time and weather). 1.5 = a light tank's view range
             reload     seconds between shots
             penMm, calMm  armour penetration (mm, at range, as in armor.js) and calibre
             gun        the shell, in the same relative units as tank guns in armor.js: dmg, spd, spread, range
             barrel     drawing: barrel length and width (x r), shield width (x r)
*/
(function (root) {
'use strict';

const BUILD = { time: 6, still: 10, ahead: 46, carry: 3, maxAlive: 3, score: 40 };

const EMPLACEMENTS = {
  pak40: { name: '7.5 cm Pak 40', faction: 'de', r: 20, hp: 70, arc: 0.57, traverse: 12, shift: 6, fov: 1.5, reload: 4,
           penMm: 91, calMm: 75, gun: { dmg: 1.3, spd: 1.2, spread: 0.02, range: 1.25 }, barrel: [2.1, 0.22], shield: 1.5 },
  zis3:  { name: '76 mm ZiS-3', faction: 'su', r: 20, hp: 70, arc: 0.47, traverse: 12, shift: 6, fov: 1.5, reload: 3.6,
           penMm: 70, calMm: 76, gun: { dmg: 1.1, spd: 1.1, spread: 0.022, range: 1.2 }, barrel: [2.0, 0.22], shield: 1.45 },
  m1_57: { name: '57 mm Gun M1', faction: 'us', r: 18, hp: 64, arc: 0.79, traverse: 14, shift: 6, fov: 1.5, reload: 3.2,
           penMm: 81, calMm: 57, gun: { dmg: 0.9, spd: 1.25, spread: 0.02, range: 1.2 }, barrel: [2.1, 0.18], shield: 1.4 },
  qf6:   { name: 'QF 6-pounder', faction: 'gb', r: 18, hp: 64, arc: 0.79, traverse: 14, shift: 6, fov: 1.5, reload: 3.2,
           penMm: 81, calMm: 57, gun: { dmg: 0.9, spd: 1.25, spread: 0.02, range: 1.2 }, barrel: [2.1, 0.18], shield: 1.4 },
  c4732: { name: 'Cannone da 47/32', faction: 'it', r: 15, hp: 50, arc: 0.52, traverse: 14, shift: 6, fov: 1.5, reload: 2.8,
           penMm: 43, calMm: 47, gun: { dmg: 0.7, spd: 1, spread: 0.025, range: 1 }, barrel: [1.6, 0.16], shield: 1.2 },
  // ---- heavy anti-tank guns (second-tier trucks): the same rounds as the tank guns that shared them ----
  pak43: { name: '8.8 cm Pak 43/41', faction: 'de', max: 2, r: 24, hp: 85, arc: 0.49, traverse: 10, shift: 4, fov: 1.5, reload: 5.5,   // the Jagdpanther's gun
           penMm: 185, calMm: 88, gun: { dmg: 2.3, spd: 1.7, spread: 0.018, range: 1.5 }, barrel: [2.4, 0.22], shield: 1.7 },
  bs3:   { name: '100 mm BS-3', faction: 'su', max: 2, r: 24, hp: 85, arc: 0.51, traverse: 10, shift: 4, fov: 1.5, reload: 6.5,          // the SU-100's gun
           penMm: 162, calMm: 100, gun: { dmg: 3, spd: 1.8, spread: 0.02, range: 1.6 }, barrel: [2.3, 0.25], shield: 1.65 },
  m2_90: { name: '90 mm Gun M2', faction: 'us', max: 2, r: 24, hp: 85, arc: 0.6, traverse: 10, shift: 4, fov: 1.5, reload: 5.5,          // the M36's gun, on its
           penMm: 147, calMm: 90, gun: { dmg: 2, spd: 1.6, spread: 0.018, range: 1.5 }, barrel: [2.4, 0.23], shield: 1.65 },   // dual-purpose field mount
  qf17:  { name: 'QF 17-pounder', faction: 'gb', max: 2, r: 22, hp: 80, arc: 0.7, traverse: 11, shift: 5, fov: 1.5, reload: 5,          // the Firefly's gun
           penMm: 171, calMm: 76, gun: { dmg: 2.2, spd: 1.75, spread: 0.018, range: 1.5 }, barrel: [2.4, 0.2], shield: 1.6 },
  c7539: { name: 'Cannone da 75/39', faction: 'it', max: 2, r: 20, hp: 70, arc: 0.52, traverse: 12, shift: 6, fov: 1.5, reload: 4.5,     // the Pak 97/38 in Italian service
           penMm: 80, calMm: 75, gun: { dmg: 1.3, spd: 1.15, spread: 0.022, range: 1.2 }, barrel: [2.0, 0.22], shield: 1.45 },
};

// Horns: a support truck honks with the left mouse button (it has no gun). Each nation's trucks have their own:
//   tones   pitches (Hz) sounding together; two a little apart give the classic two-note car horn
//   wave    oscillator shape ('square' brassy, 'sawtooth' buzzy and nasal)
//   tone    lowpass cutoff (Hz): lower is duller and more muffled
//   buzz    how much the electric horn's diaphragm rattle (a fast tremolo) roughens it, 0..1
//   It sounds for as long as the button is held.
const HORNS = {
  de: { tones: [415, 525], wave: 'sawtooth', tone: 2600, buzz: 0.35 },   // Bosch: bright, nasal
  su: { tones: [330], wave: 'square', tone: 1500, buzz: 0.6 },           // a single hoarse blare
  us: { tones: [300, 378], wave: 'square', tone: 2000, buzz: 0.2 },       // deep two-tone
  gb: { tones: [495], wave: 'sawtooth', tone: 3200, buzz: 0.25 },       // a thin, high "meep"
  it: { tones: [392, 494], wave: 'sawtooth', tone: 2900, buzz: 0.3 },
};

// which gun each truck builds
const TRUCK_BUILDS = { blitz: 'pak40', zis5: 'zis3', cckw: 'm1_57', bedford: 'qf6', fiat626: 'c4732',
  bussing: 'pak43', us6: 'bs3', diamondt: 'm2_90', matador: 'qf17', fiat666: 'c7539' };

const api = { BUILD, EMPLACEMENTS, TRUCK_BUILDS, HORNS };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.ZSUPPORT = api;
})(typeof self !== 'undefined' ? self : this);
