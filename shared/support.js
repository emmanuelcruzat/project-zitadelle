/* ZITADELLE — support vehicles and what they build. Data plus a few lookups; loaded by the server (building,
   the guns' fire) and the client (the build prompt, drawing the guns).

   A support vehicle is a class in shared.js with support: true, in the 'sv' reserve category. It carries no
   weapons; it builds things. Everything a truck can build is a "structure": its nation's anti-tank guns
   (every EMPLACEMENTS entry of that faction, whichever tier the truck is) and the field works every truck
   carries (COMMON_WORKS, from WORKS). A truck carries supplies (TRUCKS carry, else BUILD.carry; a second-tier
   truck carries more); each structure costs some (cost) and takes a while to put up
   (time). The player picks one from the build menu, sets it down within BUILD.reach of the truck, and turns
   it to face the way it should before placing it.

   BUILD   the rules for building, whatever the vehicle
             time       seconds to emplace a gun (a structure's own time overrides it); the truck must stay
                        stopped the whole time
             still      world units/s: the truck counts as stopped below this speed
             reach      how far from the truck's centre a structure may be set down (world units)
             mgTake     share of machine-gun damage a built position takes (sandbags, dug in); an item's own
                        mgTake overrides it
             spacing    no structure may be set down closer than this (centre to centre, world units) to another
                        built one, either side's (enemy mines aside: being refused would give them away)
             ahead      where bots and the old quick-build put a gun: this far in front of the truck's nose
             carry      supplies a truck carries per deployment, unless TRUCKS gives it its own (refilled at
                        your side's rear)
             gunCost    supplies a gun costs (a gun's own cost overrides it)
             maxAlive   most guns one player can have standing at once (building another is refused)
             score      score for each gun emplaced
             repairRate share of its max hp a built structure (gun or work) mends per second, once it's gone
                        repairDelay seconds without being hit (a structure's own repairRate overrides it)
             salvageGuns  guns can be dismantled (see salvage under WORKS)
             salvageTime  dismantling takes this share of the structure's build time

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
             cost, time (optional) supplies and seconds to build, instead of BUILD.gunCost and BUILD.time
             fov        how far the crew spots and engages, like a vehicle's fov: 900 x fov world units (x the battle's
                        time and weather). 1.5 = a light tank's view range
             reload     seconds between shots
             penMm, calMm  armour penetration (mm, at range, as in armor.js) and calibre
             gun        the shell, in the same relative units as tank guns in armor.js: dmg, spd, spread, range
             barrel     drawing: barrel length and width (x r), shield width (x r)
           A mortar (kind: 'mortar') lobs its bombs over everything instead, so buildings don't stop it. It fires
           on any enemy vehicle it can see, any your side has spotted, and any a vehicle of your side can see.
           It aims where the target is when it fires (no lead), so a vehicle that keeps moving can get out of
           the way; everyone near the landing point sees a small marker there while the bomb is in the air.
             minRange, maxRange   world units it can reach (it can't drop a bomb too close to itself)
             flight     [seconds at minRange, seconds at maxRange]: how long a bomb is in the air
             scatter    how far from the aim point it can land, as a share of the distance
             splash     blast radius (world units); dmg: damage at the centre (falls to 40% at the edge)
*/
(function (root) {
'use strict';

const BUILD = { time: 6, still: 10, reach: 120, spacing: 240, mgTake: 0.1, ahead: 46, carry: 9, gunCost: 3, maxAlive: 3, score: 40,
  repairRate: 0.01, repairDelay: 10, salvageGuns: true, salvageTime: 0.5 };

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
  pak43: { cost: 4, name: '8.8 cm Pak 43/41', faction: 'de', max: 2, r: 24, hp: 85, arc: 0.49, traverse: 10, shift: 4, fov: 1.5, reload: 5.5,   // the Jagdpanther's gun
           penMm: 185, calMm: 88, gun: { dmg: 2.3, spd: 1.7, spread: 0.018, range: 1.5 }, barrel: [2.4, 0.22], shield: 1.7 },
  bs3:   { cost: 4, name: '100 mm BS-3', faction: 'su', max: 2, r: 24, hp: 85, arc: 0.51, traverse: 10, shift: 4, fov: 1.5, reload: 6.5,          // the SU-100's gun
           penMm: 162, calMm: 100, gun: { dmg: 3, spd: 1.8, spread: 0.02, range: 1.6 }, barrel: [2.3, 0.25], shield: 1.65 },
  m2_90: { cost: 4, name: '90 mm Gun M2', faction: 'us', max: 2, r: 24, hp: 85, arc: 0.6, traverse: 10, shift: 4, fov: 1.5, reload: 5.5,          // the M36's gun, on its
           penMm: 147, calMm: 90, gun: { dmg: 2, spd: 1.6, spread: 0.018, range: 1.5 }, barrel: [2.4, 0.23], shield: 1.65 },   // dual-purpose field mount
  qf17:  { cost: 4, name: 'QF 17-pounder', faction: 'gb', max: 2, r: 22, hp: 80, arc: 0.7, traverse: 11, shift: 5, fov: 1.5, reload: 5,          // the Firefly's gun
           penMm: 171, calMm: 76, gun: { dmg: 2.2, spd: 1.75, spread: 0.018, range: 1.5 }, barrel: [2.4, 0.2], shield: 1.6 },
  c7539: { cost: 4, name: 'Cannone da 75/39', faction: 'it', max: 2, r: 20, hp: 70, arc: 0.52, traverse: 12, shift: 6, fov: 1.5, reload: 4.5,     // the Pak 97/38 in Italian service
           penMm: 80, calMm: 75, gun: { dmg: 1.3, spd: 1.15, spread: 0.022, range: 1.2 }, barrel: [2.0, 0.22], shield: 1.45 },
  // ---- mortars: indirect fire over buildings (kind: 'mortar'); 360° on their baseplates ----
  grw34:  { kind: 'mortar', name: '8 cm GrW 34', faction: 'de', max: 2, cost: 3, r: 15, hp: 50, arc: Math.PI, traverse: 45, shift: 0, fov: 1.5,
            reload: 10, calMm: 81, minRange: 160, maxRange: 1500, flight: [2, 5.5], scatter: 0.05, splash: 75, dmg: 32 },
  bm37:   { kind: 'mortar', name: '82-BM-37', faction: 'su', max: 2, cost: 3, r: 15, hp: 50, arc: Math.PI, traverse: 45, shift: 0, fov: 1.5,
            reload: 10, calMm: 82, minRange: 160, maxRange: 1500, flight: [2, 5.5], scatter: 0.05, splash: 75, dmg: 32 },
  m1_81:  { kind: 'mortar', name: '81 mm Mortar M1', faction: 'us', max: 2, cost: 3, r: 15, hp: 50, arc: Math.PI, traverse: 45, shift: 0, fov: 1.5,
            reload: 10, calMm: 81, minRange: 160, maxRange: 1500, flight: [2, 5.5], scatter: 0.05, splash: 75, dmg: 32 },
  ml3in:  { kind: 'mortar', name: 'ML 3-inch Mortar', faction: 'gb', max: 2, cost: 3, r: 15, hp: 50, arc: Math.PI, traverse: 45, shift: 0, fov: 1.5,
            reload: 10, calMm: 81, minRange: 160, maxRange: 1500, flight: [2, 5.5], scatter: 0.05, splash: 75, dmg: 32 },
  m8114:  { kind: 'mortar', name: 'Mortaio da 81/14', faction: 'it', max: 2, cost: 3, r: 15, hp: 50, arc: Math.PI, traverse: 45, shift: 0, fov: 1.5,
            reload: 10, calMm: 81, minRange: 160, maxRange: 1500, flight: [2, 5.5], scatter: 0.05, splash: 75, dmg: 32 },
};

/* WORKS: field works any truck can build (COMMON_WORKS lists which, in menu order). They belong to the side
   that built them, and a side's own vehicles never set off its mines or take ramming damage from its works.
             name, short     full name, and the label on the build menu
             desc            one line for the build menu
             effect          what it does (server/game.js WORK_EFFECTS): 'block' stops vehicles, 'mine' blows up
                             under the first enemy vehicle over it, 'repair' patches up your side's vehicles nearby,
                             'reload' speeds up their reloading, 'hq' is a place your side can deploy,
                             'supply' adds to your side's commander stockpile (shared/command.js)
             disabled        switched off: not on any build menu (bots don't build it either)
             salvage         its builder's truck can dismantle it for its full cost back
             explosive       [radius, damage]: it blows up when destroyed, hurting anyone near (either side)
             r               size (world units; collision, drawing, room needed to set it down)
             hp              damage it takes before it's destroyed (HE splash, ramming, rounds that hit it)
             cost, time      supplies it costs and seconds to build
             max             most one player can have standing at once
             mass            Infinity: can't be shoved; otherwise how heavy it is to push
             body            ramming damage/s it does to an enemy vehicle pushing against it
             ramTake         share of a vehicle's ramming damage it takes (low: hard to bulldoze)
             shellsPass      rounds fly through it (only HE splash hurts it)
             ghost           vehicles pass over it (no collision)
             hidden          the enemy never sees it
             score           score for building one
             effect settings:
               mine:   dmg (share of the vehicle's max hp), tracks (destroys them: immobilised)
               repair: radius (world units), hpRate (share of max hp restored per second), fix (destroyed
                       components come back this many times faster)
               reload: radius, speed (reloads and belt changes run this many times as fast)
               hq:     safe (no enemy vehicle within this many world units, or nobody can deploy there),
                       spread (how far from it vehicles are set down)
               supply: income (supplies a second it adds to the side's stockpile, on top of COMMAND income,
                       up to the cap; nothing while an enemy vehicle is within safe world units), capacity
                       (raises the side's cap by this much while it stands, enemies near or not; when it goes,
                       a stockpile above the lower cap is kept but stops filling)
             draw            how the client draws it (client.js WORK_DRAW)
*/
const WORKS = {
  traps: { disabled: true, name: 'Tank traps', short: 'Tank traps', desc: 'Steel hedgehogs: stop vehicles, let rounds through',
           effect: 'block', draw: 'hedgehog', r: 22, hp: 240, cost: 1, time: 3, max: 8, salvage: true,
           mass: Infinity, body: 4, ramTake: 0.12, shellsPass: true, score: 5 },
  mines: { disabled: true, name: 'Anti-tank mines', short: 'Minefield', desc: 'Hidden from the enemy: wrecks the tracks of the first vehicle over it',
           effect: 'mine', draw: 'mines', r: 26, hp: 20, cost: 2, time: 5, max: 4,
           mass: Infinity, ghost: true, shellsPass: true, hidden: true, dmg: 0.22, tracks: true, score: 10 },
  workshop: { disabled: true, name: 'Field repair depot', short: 'Repair depot', desc: "Your side's vehicles nearby repair quickly",
           effect: 'repair', draw: 'depot', r: 30, hp: 160, cost: 4, time: 8, max: 1,
           mass: 12, body: 0, ramTake: 1, radius: 190, hpRate: 0.03, fix: 3, score: 20 },
  ammo:  { disabled: true, name: 'Ammunition dump', short: 'Ammo dump', desc: "Your side's vehicles nearby reload faster. Blows up if destroyed",
           effect: 'reload', draw: 'ammo', r: 28, hp: 120, cost: 3, time: 7, max: 1,
           mass: 12, body: 0, ramTake: 1, radius: 190, speed: 1.3, explosive: [150, 55], score: 15 },
  hq:    { disabled: true, name: 'Forward headquarters', short: 'Forward HQ', desc: 'Your side can deploy here while no enemy is close',
           effect: 'hq', draw: 'hq', r: 36, hp: 300, cost: 5, time: 12, max: 1,
           mass: Infinity, body: 0, ramTake: 0.5, safe: 300, spread: 120, score: 30 },
  supply: { name: 'Supply node', short: 'Supply node', desc: "Stores for your commander: adds to your side's supplies while no enemy is close, and lets it hold 25 more",
           effect: 'supply', draw: 'supply', r: 30, hp: 140, cost: 4, time: 10, max: 1, salvage: true,
           mass: 14, body: 0, ramTake: 1, income: 0.1, capacity: 25, safe: 400, score: 20 },
};
const COMMON_WORKS = ['supply', 'traps', 'mines', 'workshop', 'ammo', 'hq'];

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

// each truck: its nation (it builds that nation's guns, light and heavy) and the supplies it carries
const TRUCKS = {
  blitz:   { nation: 'de', carry: 9 },  bussing:  { nation: 'de', carry: 14 },
  zis5:    { nation: 'su', carry: 9 },  us6:      { nation: 'su', carry: 14 },
  cckw:    { nation: 'us', carry: 9 },  diamondt: { nation: 'us', carry: 14 },
  bedford: { nation: 'gb', carry: 9 },  matador:  { nation: 'gb', carry: 14 },
  fiat626: { nation: 'it', carry: 9 },  fiat666:  { nation: 'it', carry: 14 },
};

// ---- lookups (server and client) ----
// a structure's data: a gun (EMPLACEMENTS) or a field work (WORKS)
const structOf = id => EMPLACEMENTS[id] || WORKS[id] || null;
const costOf = id => { const s = structOf(id); return s ? (s.cost ?? (EMPLACEMENTS[id] ? BUILD.gunCost : 1)) : Infinity; };
const timeOf = id => { const s = structOf(id); return s ? (s.time ?? BUILD.time) : BUILD.time; };
// the field works switched on, in menu order
const worksOn = () => COMMON_WORKS.filter(id => WORKS[id] && !WORKS[id].disabled);
// a nation's anti-tank guns, in EMPLACEMENTS order (light, then heavy)
const gunsOf = nation => Object.keys(EMPLACEMENTS).filter(id => EMPLACEMENTS[id].faction === nation);
// what a truck can build, in build-menu order: its nation's guns first, then the common works
const buildsOf = truckId => (TRUCKS[truckId] ? [...gunsOf(TRUCKS[truckId].nation), ...worksOn()] : []);
// supplies a full truck carries
const carryOf = truckId => (TRUCKS[truckId] && TRUCKS[truckId].carry) || BUILD.carry;
// can its builder dismantle it, and how long that takes
const salvageOf = id => (EMPLACEMENTS[id] ? !!BUILD.salvageGuns : !!(WORKS[id] && WORKS[id].salvage));
const salvageTimeOf = id => timeOf(id) * BUILD.salvageTime;
const repairRateOf = id => { const s = structOf(id); return s && s.repairRate != null ? s.repairRate : BUILD.repairRate; };

const api = { BUILD, EMPLACEMENTS, WORKS, COMMON_WORKS, TRUCKS, HORNS, gunsOf, carryOf, structOf, costOf, timeOf, buildsOf, worksOn, salvageOf, salvageTimeOf, repairRateOf };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.ZSUPPORT = api;
})(typeof self !== 'undefined' ? self : this);
