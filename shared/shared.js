/* ZITADELLE — shared definitions loaded by both the Node server and the browser client. */
(function (root) {
'use strict';

// ---------- math helpers ----------
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
function angDiff(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
  return d;
}
function turnToward(cur, target, step) {
  const d = angDiff(target, cur);
  return Math.abs(d) <= step ? target : cur + Math.sign(d) * step;
}
const lerpAngle = (a, b, t) => a + angDiff(b, a) * t;

// ---------- sides and nations ----------
// The two sides of every battle are the coalitions, 'axis' and 'allies'. A vehicle's nation is its class's
// faction; a map says which nations fight for each side, and can give each attack line its own (Elbe: the
// Americans and British on one line, the Soviets on the other). Only playable nations field vehicles.
const FACTIONS = {
  de: { name: 'Germany', coalition: 'Axis', playable: true },
  su: { name: 'Soviet Union', coalition: 'Allies', playable: true },
  it: { name: 'Italy', coalition: 'Axis', playable: false },
  us: { name: 'United States', coalition: 'Allies', playable: true },
  gb: { name: 'United Kingdom', coalition: 'Allies', playable: true },
};
const SIDES = { axis: 'Axis', allies: 'Allies' };
// a side id, or a nation id standing for its side (older maps name the attacker and defender by nation)
const sideOf = x => (SIDES[x] ? x : FACTIONS[x] ? FACTIONS[x].coalition.toLowerCase() : x);

// ---------- map ----------
// The battlefield comes from a map definition in shared/maps/ (data only), built by shared/mapgen.js on the
// server. Which map runs is ZITADELLE_MAP. Browsers don't rebuild it: the server sends the definition and the
// finished layout in /map.js, so what the page draws is exactly what the server collides against (two JS engines
// can disagree in the last bit of a float, which is enough to move a building).
// Rules for every map: lines run from the attacker's starts to the defender's goals (see the top of mapgen.js).
// Each battle the server opens some of the lines (OPEN_LINES). The attacker wins by holding every goal that an
// open line leads to, all at once; the defender wins when every open line is defeated (or the clock runs out).
const IS_NODE = typeof module !== 'undefined' && module.exports;
const MAP_DEFS = IS_NODE ? require('./maps') : (root.ZMAPS || {});
const DEFAULT_MAP = 'elbe';         // a plain npm start opens its front, on one of the front's maps at random (server.js)
const MAP_ID = (() => {
  const want = IS_NODE ? process.env.ZITADELLE_MAP : root.ZITADELLE_MAP;
  return MAP_DEFS[want] ? want : MAP_DEFS[DEFAULT_MAP] ? DEFAULT_MAP : Object.keys(MAP_DEFS)[0];
})();
// A map with swapSides can be fought the other way round too: the defender attacking down its lines and the
// attacker defending its objectives. Which way round this battle is: ZITADELLE_SIDES=swap on the server (it
// alternates them, server.js), self.ZSIDES in the page. Swapped, every nation of the new attacker fights on every
// line (the lines' own nations are the usual attacker's), and the new defender fields all of its nations.
const swapSides = d => Object.assign({}, d, { attacker: d.defender, defender: d.attacker, swapped: true,
  lines: (d.lines || []).map(l => Object.assign({}, l, { nations: undefined })) });
const SIDES_SWAPPED = !!MAP_DEFS[MAP_ID].swapSides && (IS_NODE ? process.env.ZITADELLE_SIDES : root.ZSIDES) === 'swap';
const MAP = SIDES_SWAPPED ? swapSides(MAP_DEFS[MAP_ID]) : MAP_DEFS[MAP_ID];

// ---------- world ----------
const WORLD = MAP.world || 8000;  // each map sets its own size
const CENTER = WORLD / 2;
const TEAM_SIZE = 8;          // humans + bots per side
const TICK_RATE = 60;         // simulation steps per second
const SNAP_RATE = 30;         // snapshots per second
const VIEW_W = 1750;          // world units visible across a 16:9 screen at fov 1

const TEAM_IDS = ['axis', 'allies', 'x'];   // 'x' = neutral (pillbox); the index goes over the wire
const KINDS = ['shell', 'mg', 'rocket'];
const enemyOf = t => (t === 'axis' ? 'allies' : 'axis');

const CAP_R = 400;                 // default capture zone radius (each point's own is p.r)
const MAP_BUILT = IS_NODE ? require('./mapgen.js').buildMap(MAP, { WORLD, CAP_R, sideOf }) : root.ZMAP_BUILT;
const { ATTACKER, DEFENDER, LINES, NPT, CAP_POINTS, GOALS, REARS, BUILDINGS, HAMLETS, STREETS, PARKS, RIVER, FORESTS } = MAP_BUILT;
const PADS = MAP_BUILT.PADS || [];   // flat ground on sites: an airfield's runway and apron
// rivers: vehicles stay out of the water except on bridges, and bots route over the bridges (no-op without a river)
const WATER = (IS_NODE ? require('./water.js') : root.ZWATER).makeWater(RIVER);
// woods: slower going and hard to spot inside (no-op without forests)
const WOODS = (IS_NODE ? require('./forest.js') : root.ZFOREST).makeForests(FORESTS);
// the open country (fields, craters, scrub, country roads, hedgerows), the same everywhere; hedgerows are cover
const CS = IS_NODE ? require('./countryside.js') : root.ZCOUNTRY;
const COUNTRY = CS.makeCountryside({ WORLD, MAP, BUILDINGS, HAMLETS, CAP_POINTS, REARS, GOALS, LINES, NPT, DEFENDER, WATER, WOODS, PADS });
const HEDGES = CS.makeHedgeCover(COUNTRY.hedges, MAP);
// Fingerprint of the battlefield. The page gets the server's with the layout (/map.js) and the server repeats it
// when a browser connects; if they differ, the server has been restarted with another map since the page loaded.
const MAP_SIG = !IS_NODE && root.ZMAP_SIG ? root.ZMAP_SIG : (() => {
  const r = v => Math.round(v);
  const parts = [MAP_ID, WORLD, CAP_POINTS.map(p => [p.id, r(p.x), r(p.y), r(p.r)].join()).join(';'),
    BUILDINGS.map(b => [r(b.x), r(b.y), r(b.w), r(b.h), b.kind].join()).join(';'),
    RIVER ? RIVER.bridges.map(b => [r(b.x), r(b.y)].join()).join(';') + '|' + RIVER.pts.length : '',
    FORESTS.map(f => f.pts.join()).join(';')].join('#');
  let h = 2166136261;   // FNV-1a
  for (let i = 0; i < parts.length; i++) { h ^= parts.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return MAP_ID + (SIDES_SWAPPED ? '~swap' : '') + ':' + h.toString(36) + ':' + BUILDINGS.length;
})();
// Which nations fight on each side in this map (MAP.nations, or the nation the map names as attacker /
// defender, or else every playable nation of the coalition), and which of the attacker's fight on each line
// (line.nations, default: all of them). Where you deploy decides which vehicles you can pick:
// an attacker at a line's points or rear gets that line's nations; everywhere else, the side's.
const SIDE_NATIONS = {};
for (const [side, named] of [[ATTACKER, MAP.attacker], [DEFENDER, MAP.defender]]) {
  const list = (MAP.nations && MAP.nations[side]) || (FACTIONS[named] ? [named] : Object.keys(FACTIONS).filter(n => sideOf(n) === side));
  SIDE_NATIONS[side] = list.filter(n => FACTIONS[n] && FACTIONS[n].playable);
}
const LINE_NATIONS = Object.fromEntries((MAP.lines || []).map(l => [l.id, (l.nations || SIDE_NATIONS[ATTACKER]).filter(n => SIDE_NATIONS[ATTACKER].includes(n))]));
// A map with lineGroups (e.g. [['us', 'gb'], ['su']]) doesn't tie its attacker's nations to particular lines: each
// battle the server deals the groups out over the lines (server/game.js dealLineGroups) and tells the page which
// line got which (setLineGroups, by group index). Until then, in order. Not when the sides are swapped.
const LINE_GROUPS = !SIDES_SWAPPED && MAP.lineGroups ? MAP.lineGroups : null;
function setLineGroups(idx) {
  if (!LINE_GROUPS) return;
  (MAP.lines || []).forEach((l, i) => { LINE_NATIONS[l.id] = (LINE_GROUPS[idx[i]] || LINE_GROUPS[0]).filter(n => SIDE_NATIONS[ATTACKER].includes(n)); });
}
if (LINE_GROUPS) setLineGroups((MAP.lines || []).map((_, i) => i % LINE_GROUPS.length));
// the nations you can deploy as for team at spawn code sp (>= 0 a capture point, < 0 rear -1 - k, null: anywhere)
function nationsAt(team, sp) {
  if (team === ATTACKER && sp != null) {
    const L = sp >= 0 ? CAP_POINTS[sp] && CAP_POINTS[sp].line : REARS[-1 - sp] && REARS[-1 - sp].line;
    if (L && LINE_NATIONS[L] && LINE_NATIONS[L].length) return LINE_NATIONS[L];
  }
  return SIDE_NATIONS[team] || [];
}
// who a rear belongs to right now: its own side, or, for a rear tied to an objective (mapgen defRears goal), the
// attacker once it holds that objective. goalOwner: that objective's owner ('axis' / 'allies' / null).
const rearTeam = (r, goalOwner) => (r.goal != null && r.goal >= 0 && goalOwner === ATTACKER ? ATTACKER : r.team);
// a side's name in this map: its nation if it fields one ('Germany'), else the coalition ('Allies')
const sideName = side => (SIDE_NATIONS[side] && SIDE_NATIONS[side].length === 1 ? FACTIONS[SIDE_NATIONS[side][0]].name : SIDES[side] || side);
// the nation that stands for a side when one has to (emblems, music, the end-screen language)
const leadNation = side => (SIDE_NATIONS[side] && SIDE_NATIONS[side][0]) || (side === 'axis' ? 'de' : 'su');
// how many attack lines are open each battle, [min, max]; the server picks which (default: all of them)
const OPEN_LINES = MAP.openLines || [LINES.length, LINES.length];
const O_IDX = GOALS[0];            // the first goal, for code that only needs one
const CAP_TIME = 12;               // seconds for one tank to take a point from neutral
const ROUND_END = 30;              // seconds between battles (the only time you can switch sides)
// The battle clock. It starts at BATTLE_TIME and the first time the attacker takes each point (not the ones it
// starts with), CAP_BONUS seconds go on it. When it runs out, the defenders win, unless the attacker holds a key
// objective: then it's sudden death, with no clock, until the attacker holds none (the defenders win) or wins.
// Taking a point it hasn't had before puts time back on the clock. A map can set its own: battleTime, capBonus.
const BATTLE_TIME = MAP.battleTime || 12 * 60;
// Capture and hold (a map with mode: 'hold'): no attacker or defender and no lines. Every point is open to both
// sides from the start; each side deploys at its headquarters or a point it holds. Both sides start with TICKETS.
// A side holding the majority of the points drains the other's tickets by TICKET_DRAIN a second (twice that
// holding all of them); at zero, that side loses. When the clock runs out, more tickets wins. No time bonuses or
// sudden death. A map can set its own: tickets, ticketDrain, battleTime.
const HOLD = MAP.mode === 'hold';
const TICKETS = MAP.tickets || 300;
const TICKET_DRAIN = MAP.ticketDrain || 1;
// Test range (a map with mode: 'range'): no battle at all. Every vehicle stands on the field as a dummy that
// never moves or shoots; players of either side deploy from unlimited reserves, with no logistics load, and test
// their guns on them (see the range in server/game.js).
const RANGE = MAP.mode === 'range';
const CAP_BONUS = HOLD || RANGE ? 0 : MAP.capBonus != null ? MAP.capBonus : 90;

// ---------- reserves ----------
// Every deployment uses one vehicle of its category from the side's reserve pool for the battle.
// icon: the class symbol (client drawCatIcon): shape diamond / tri (pointing down) / square, fill none / half /
// solid, chevron = a chevron under it, ring = a smaller one inside an outline of the same shape.
// mark: the label on the mark wheel, when the name shortened there is still too long. heavy: counts as a heavy (bots go for its tracks; Heavy Hunter medal).
// about / tags (ROLE_INFO below): the class's role in a sentence or two, and three traits that sum it up (traits.js
// ids; '-' = a weakness), shown by the (?) beside each class in the deploy picker.
const CATS = [
  { key: 'lt', name: 'Light tanks', short: 'LT', icon: { shape: 'diamond', fill: 'none' } },
  { key: 'mt', name: 'Medium tanks', short: 'MT', icon: { shape: 'diamond', fill: 'solid' } },
  { key: 'ht', name: 'Heavy tanks', short: 'HT', heavy: true, icon: { shape: 'diamond', fill: 'solid', ring: true } },
  { key: 'td', name: 'Tank destroyers', short: 'TD', icon: { shape: 'tri', fill: 'none' } },
  { key: 'htd', name: 'Heavy tank destroyers', short: 'HTD', mark: 'HTD', heavy: true, icon: { shape: 'tri', fill: 'solid' } },
  { key: 'sv', name: 'Support vehicles', short: 'SV', mark: 'SV', icon: { shape: 'square', fill: 'none' } },
  { key: 'ag', name: 'Assault guns', short: 'AG', mark: 'AG', heavy: true, icon: { shape: 'tri', fill: 'solid', chevron: true } },
];
const ROLE_INFO = {
  sv:  { tags: ['atguns', 'capture', '-unarmed'], about: 'Trucks. They carry anti-tank guns to set up wherever the line needs them, and capture points fast. Unarmed: keep them behind your tanks.' },
  lt:  { tags: ['view', 'capture', '-armor'], about: 'Scouts used for spotting and taking points. They have the longest view range on the field and capture twice as fast as anything else, so they find the enemy first and take undefended points. Their armour won’t survive a stand-up fight: spot for your team from cover, grab what you can and keep moving.' },
  mt:  { tags: ['speed', 'rate', '-armor'], about: 'All-rounders. Quick, turreted and well armed: flank, support the heavies and fight anything your size. No match for a heavy head-on.' },
  ht:  { tags: ['armor', 'hp', '-speed'], about: 'Spearheads. The thickest armour and the most health. Lead the push and soak up fire so the rest of the team can work.' },
  td:  { tags: ['pen', 'punch', '-armor'], about: 'Ambushers. A big gun on a light hull. Fire from cover, then move before you are spotted.' },
  htd: { tags: ['pen', 'view', '-rate'], about: 'Long-range killers. Guns that go through almost anything, and a long view range. Hold a lane from far back; every miss costs a long reload.' },
  ag:  { tags: ['he', 'punch', '-rate'], about: 'Close support. Huge high-explosive shells that splash damage and hurt even through armour. Break defences up close; slow to reload.' },
};
for (const c of CATS) Object.assign(c, ROLE_INFO[c.key] || {});
// the order categories are listed in (deploy panel, reserve counts, nation info, research tree): indices into CATS.
// CATS' own order is fixed (reserve arrays and the snapshot index it); this is only how they're shown
const CAT_ORDER = ['sv', 'lt', 'mt', 'ht', 'td', 'htd', 'ag'].map(k => CATS.findIndex(c => c.key === k));
const RESERVES = {
  axis: [60, 60, 40, 30, 20, 16, 12],      // the attacker's reserves are split evenly between its attack lines
  allies: [60, 60, 40, 30, 20, 16, 12],
};

// ---------- realism tuning ----------
const RELOAD_MULT = { shell: 6, mg: 1.4, rocket: 2.2 };   // relative to the old arcade timings (main guns doubled: 75mm 3 s, 88mm ~4 s)
const DMG_MULT = { shell: 2.1, mg: 1, rocket: 1.6 };
const TRAVERSE_MULT = 2.5;         // scales every vehicle's turret / casemate traverse (armor.js, degrees/s); 1 = historical, 10 ~ the old pace
// world units per second for each km/h of a vehicle's top speed (armor.js kph): 50 km/h = 150 units/s. A fixed
// conversion: tune with SPEED_MULT instead
const SPEED_PER_KPH = 3;
const UNITS_PER_M = 8;             // world units per metre, for real lengths such as turning circles (a tank is ~48 units, ~6.5 m)
const SPEED_MULT = 1.2;            // scales every vehicle's top speed (armor.js kph); 1 = historical, 1.2 ~ the old pace
const HULL_TRAVERSE_MULT = 1.25;   // scales every vehicle's hull turning rate (armor.js hullTraverse, degrees/s); 1 = historical, 2.5 ~ the old pace
const CASEMATE_ARC = 0.2;          // casemate gun traverse either side of the hull (rad, ~11°)

// world-space size of a client's screen
function viewSize(fov, w, h) {
  const s = Math.max(w, h * 16 / 9) / (VIEW_W * fov);
  return { w: w / s, h: h / s };
}

// ---------- vehicles ----------
// Every gameplay number (speed, hp, traverse, view range, gun reload/damage/range..., calibre, armour,
// logistics) lives in armor.js. What's defined here is what a vehicle is and how it's drawn: name, shape,
// barrel geometry, weapon kind. def() merges the two.
const ARMOR = IS_NODE ? require('./armor.js') : root.ZARMOR;
const SUPPORT = IS_NODE ? require('./support.js') : root.ZSUPPORT;
// barrel geometry and weapon kind; its stats are merged in from armor.js by def()
function G(o) {
  return Object.assign({ off: 0, ang: 0, len: 1.5, w: 0.28, size: 1, delay: 0, kind: 'shell', brake: false, grp: 0, mount: 'turret' }, o);
}
function rack(n, width, ripple, o) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const off = n === 1 ? 0 : -width / 2 + width * i / (n - 1);
    out.push(G(Object.assign({}, o, { off, delay: (i / n) * ripple })));
  }
  return out;
}
function quad(o) {
  const offs = [-0.15, -0.05, 0.05, 0.15], delays = [0, 0.5, 0.25, 0.75];
  return offs.map((off, i) => G(Object.assign({}, o, { off, delay: delays[i] })));
}
function twin(spacing, o) {
  return [G(Object.assign({}, o, { off: -spacing })), G(Object.assign({}, o, { off: spacing, delay: 0.5 }))];
}


const CLASSES = {};
let FACTION = 'de';
function def(id, o) {
  const s = ARMOR.statsOf(id);
  const c = CLASSES[id] = Object.assign({
    id, faction: FACTION, style: 'tank', hull: [2.0, 1.55], turret: 0.6, turretShape: 'round', turretX: 0,
    caseX: 0, caseW: 1.2, size: 1,
    guns: [G({})], tier: 0, desc: '',
  }, o, s.vehicle);
  // every barrel of a gun shares its stats; main guns also get their calibre (sound, overmatch). A main gun is a
  // shell gun, or a single heavy rocket tube with a calibre in armor.js (the Sturmtiger's 380mm mortar): it gets
  // armour penetration, the ammo panel and a loading sound. Rocket racks without a calibre aren't. A vehicle can
  // carry a second main gun: its barrels are in group 1 (grp: 1, fired with the main gun's left button) and take
  // gun2's stats from armor.js. A barrel with mount: 'hull' sits in a hull sponson at x (forward) / off (right),
  // in tank radii, and traverses arc radians either side of straight ahead on its own; the rest ride the turret.
  for (const g of c.guns) {
    const two = g.grp === 1 && s.gun2;
    Object.assign(g, two ? s.gun2 : s.gun);
    g.main = g.kind === 'shell' || (g.kind === 'rocket' && !two && !!s.cal);
    if (g.main) g.mm = two ? s.gun2.cal : s.cal || g.mm;
  }
  c.hullGun = c.guns.find(g => g.mount === 'hull') || null;         // the sponson gun, if any (one per vehicle)
  c.grp2 = c.guns.findIndex(g => g.grp === 1);                       // first barrel of the second gun, or -1
}

// ---- Germany ----
FACTION = 'de';
def('pz2c', { name: 'Panzer II C', tier: 0, hull: [1.75, 1.35], size: 0.85, turretShape: 'box', turret: 0.46, turretX: 0.05,
  guns: [G({ len: 1.15, w: 0.15 })],
  desc: 'Early light tank. 20mm autocannon, 10-round magazines.' });
def('pz38t', { name: 'Panzer 38(t)', tier: 1, hull: [1.85, 1.4], size: 0.9, turretShape: 'box', turret: 0.5, turretX: 0.08,
  guns: [G({ len: 1.3, w: 0.18 })],
  desc: 'Czech-built light tank with a 37mm gun.' });
def('luchs', { name: 'Panzer II L', tier: 1, hull: [1.9, 1.4], size: 0.9, turretShape: 'box', turret: 0.5, turretX: 0.02,
  guns: [G({ len: 1.2, w: 0.15 })],
  desc: 'Fast reconnaissance tank. Faster-firing 20mm, 10-round magazines.' });
def('pz3', { name: 'Panzer III', tier: 0, turretShape: 'box', turret: 0.58, turretX: 0.02,
  guns: [G({ len: 1.45, w: 0.27 })],
  desc: 'Dependable medium tank with a 50mm gun.' });
def('pz4', { name: 'Panzer IV', tier: 1, hull: [2.15, 1.6], turretShape: 'box', turret: 0.62,
  guns: [G({ len: 1.9, w: 0.26, brake: true })],
  desc: 'Long 75mm. The workhorse.' });
def('hetzer', { name: 'Hetzer', tier: 1, style: 'casemate', hull: [1.95, 1.45], size: 0.92, caseX: -0.05, caseW: 1.15,
  guns: [G({ len: 1.75, w: 0.24 })],
  desc: 'Small, low tank destroyer. Hard to spot, hard to hit.' });
def('stug', { name: 'StuG III', tier: 1, style: 'casemate', hull: [2.1, 1.6], caseX: 0.05, caseW: 1.2,
  guns: [G({ len: 1.55, w: 0.3, brake: true })],
  desc: 'Casemate assault gun. The whole hull aims.' });
def('jgpz4', { name: 'Jagdpanzer IV', tier: 2, style: 'casemate', hull: [2.15, 1.6], caseX: 0, caseW: 1.4,
  guns: [G({ len: 2.3, w: 0.24 })],
  desc: 'Low-slung tank destroyer with the long 75mm.' });
def('nashorn', { name: 'Nashorn', style: 'casemate', hull: [2.45, 1.6], size: 1.05, caseX: -0.25, caseW: 1.3, guns: [G({ len: 2.6, w: 0.27, brake: true })],
  desc: "Open-topped 88mm tank destroyer. Deadly at range, paper-thin armour." });
def('sdkfz', { name: 'Sd.Kfz. 251', tier: 1, style: 'halftrack', hull: [2.2, 1.3], turret: 0.3, turretShape: 'pintle',
  turretX: 0.15,
  guns: twin(0.1, { len: 1.25, w: 0.13, kind: 'mg' }), desc: 'Fast halftrack with twin MG 42s.' });
def('tiger', { name: 'Tiger I', tier: 2, hull: [2.3, 1.8], size: 1.1, turretShape: 'box', turret: 0.72,
  guns: [G({ len: 1.95, w: 0.33, brake: true, size: 1.05 })], desc: '88mm heavy. Slow turret, brutal punch.' });
def('panther', { name: 'Panther', tier: 2, hull: [2.3, 1.65], turretShape: 'box', turret: 0.6,
  guns: [G({ len: 2.3, w: 0.24, brake: true })], desc: 'High-velocity 75mm. Long reach.' });
def('jagdpanther', { name: 'Jagdpanther', tier: 3, style: 'casemate', hull: [2.35, 1.7], caseX: -0.05, caseW: 1.5,
  guns: [G({ len: 2.35, w: 0.27, brake: true })],
  desc: 'Fast tank destroyer with a long 88.' });
def('ferdinand', { name: 'Ferdinand', tier: 2, style: 'casemate', hull: [2.6, 1.75], size: 1.12, caseX: -0.35, caseW: 1.2,
  guns: [G({ len: 2.55, w: 0.26, brake: true })], desc: 'Heavy tank destroyer. Sniper at extreme range.' });
def('brummbaer', { name: 'Brummbär', tier: 2, style: 'casemate', hull: [2.15, 1.7], caseX: 0.1, caseW: 1.3,
  guns: [G({ len: 1.15, w: 0.5, size: 1.15 })], desc: '150mm assault howitzer. Shells burst on impact.' });
def('wirbelwind', { name: 'Wirbelwind', tier: 2, hull: [2.15, 1.6], turretShape: 'open', turret: 0.62,
  guns: quad({ len: 1.5, w: 0.1 }), desc: 'Quad 20mm flak on a Panzer IV. A wall of lead, 20-round magazines.' });
def('ostwind', { name: 'Ostwind', tier: 2, hull: [2.15, 1.6], turretShape: 'open', turret: 0.64,
  guns: [G({ len: 1.75, w: 0.15, brake: true })], desc: '37mm flak on a Panzer IV. Hard-hitting bursts, 8-round clips.' });
def('stukafuss', { name: 'Stuka zu Fuß', tier: 2, style: 'halftrack', hull: [2.2, 1.35], turret: 0.42, turretShape: 'rack',
  turretX: -0.15,
  guns: rack(6, 0.7, 0.35, { len: 1.0, w: 0.14, kind: 'rocket' }), desc: 'Halftrack rocket frames. Ripple-fire volleys.' });
def('tiger2', { name: 'Tiger II', tier: 3, hull: [2.5, 1.85], size: 1.2, turretShape: 'box', turret: 0.74, turretX: 0.05,
  guns: [G({ len: 2.35, w: 0.31, brake: true })],
  desc: 'King Tiger. Thick hide, long 88.' });
def('jagdtiger', { name: 'Jagdtiger', tier: 3, style: 'casemate', hull: [2.7, 1.85], size: 1.22, caseX: -0.3, caseW: 1.3,
  guns: [G({ len: 2.65, w: 0.34, brake: true })],
  desc: '128mm. Nothing survives a clean hit.' });
def('sturmtiger', { name: 'Sturmtiger', tier: 3, style: 'casemate', hull: [2.3, 1.85], size: 1.15, caseX: 0.05, caseW: 1.5,
  guns: [G({ len: 0.85, w: 0.62, size: 1.3, kind: 'rocket' })],
  desc: '380mm rocket mortar on a Tiger hull. One slow, enormous round: flattens whatever it lands on.' });
def('kugelblitz', { name: 'Kugelblitz', tier: 3, hull: [2.15, 1.6], turretShape: 'ball', turret: 0.58,
  guns: twin(0.09, { len: 1.75, w: 0.14, kind: 'mg' }),
  desc: 'Twin 30mm cannons in a ball turret.' });
def('panzerwerfer', { name: 'Panzerwerfer 42', tier: 3, style: 'halftrack', hull: [2.3, 1.4], turret: 0.5, turretShape: 'rack',
  turretX: -0.15,
  guns: rack(10, 0.8, 0.45, { len: 1.05, w: 0.11, kind: 'rocket' }),
  desc: 'Ten-tube launcher. Saturate the area.' });

// ---- Soviet Union ----
FACTION = 'su';
def('t26', { name: 'T-26', tier: 0, hull: [1.85, 1.4], size: 0.9, turretShape: 'round', turret: 0.5, turretX: 0.05,
  guns: [G({ len: 1.3, w: 0.19 })],
  desc: 'Pre-war light infantry tank with a 45mm gun.' });
def('bt7', { name: 'BT-7', tier: 1, hull: [2.0, 1.4], size: 0.92, turretShape: 'round', turret: 0.52, turretX: 0.1,
  guns: [G({ len: 1.35, w: 0.19 })],
  desc: 'Fast tank. Outruns anything on the steppe.' });
def('t28', { name: 'T-28', tier: 1, hull: [2.4, 1.6], size: 1.05, turretShape: 'round', turret: 0.6, turretX: 0.05,
  guns: [G({ len: 1.3, w: 0.3 })],
  desc: 'Multi-turret medium. Short 76mm and two MG turrets.' });
def('t34', { name: 'T-34-76', tier: 0, turretShape: 'hex', turret: 0.58, turretX: 0.18,
  guns: [G({ len: 1.45, w: 0.29 })],
  desc: 'Sloped armor, wide tracks. Backbone of the Red Army.' });
def('kv1s', { name: 'KV-1S', tier: 1, hull: [2.15, 1.7], turretShape: 'hex', turret: 0.65, turretX: 0.05,
  guns: [G({ len: 1.6, w: 0.3 })],
  desc: 'Heavy tank. Soaks hits, hits back.' });
def('su100', { name: 'SU-100', tier: 3, style: 'casemate', hull: [2.3, 1.65], caseX: 0.1, caseW: 1.25,
  guns: [G({ len: 2.55, w: 0.28 })],
  desc: '100mm sniper. Reaches across the steppe.' });
def('su122', { name: 'SU-122', tier: 1, style: 'casemate', hull: [2.05, 1.6], caseX: 0.15, caseW: 1.2,
  guns: [G({ len: 1.3, w: 0.4, size: 1.05 })], desc: '122mm assault howitzer. Bursting shells.' });
def('su76', { name: 'SU-76', tier: 1, style: 'casemate', hull: [2.0, 1.4], size: 0.9, caseX: -0.25, caseW: 1.0,
  guns: [G({ len: 1.85, w: 0.24 })],
  desc: 'Light self-propelled gun with the ZiS-3 76mm.' });
def('t70', { name: 'T-70', tier: 1, hull: [1.85, 1.4], size: 0.92, turret: 0.5, turretShape: 'hex', turretX: -0.05,
  guns: [G({ len: 1.35, w: 0.2 })], desc: 'Light tank. Fast, quick-firing 45mm.' });
def('kv85', { name: 'KV-85', tier: 2, hull: [2.25, 1.75], size: 1.08, turretShape: 'round', turret: 0.7,
  guns: [G({ len: 1.95, w: 0.31 })], desc: '85mm heavy. Built to break Tigers.' });
def('t3485', { name: 'T-34-85', tier: 2, hull: [2.1, 1.6], turretShape: 'round', turret: 0.64, turretX: 0.12,
  guns: [G({ len: 2.05, w: 0.26 })], desc: 'Upgunned T-34. Fast and far-reaching.' });
def('su152', { name: 'SU-152', tier: 2, style: 'casemate', hull: [2.3, 1.75], size: 1.08, caseX: 0, caseW: 1.4,
  guns: [G({ len: 1.55, w: 0.46, size: 1.1, brake: true })], desc: '"Zveroboy" — the beast killer.' });
def('su85', { name: 'SU-85', tier: 2, style: 'casemate', hull: [2.1, 1.6], caseX: 0.1, caseW: 1.2,
  guns: [G({ len: 2.3, w: 0.26 })], desc: 'Tank destroyer. Long-range 85mm.' });
def('zsu37', { name: 'ZSU-37', tier: 2, hull: [1.95, 1.45], turretShape: 'open', turret: 0.58,
  guns: [G({ len: 1.75, w: 0.15, kind: 'mg', brake: true })], desc: '37mm autocannon. An endless stream of fire.' });
def('katyusha', { name: 'Katyusha', tier: 2, style: 'truck', hull: [2.3, 1.3], turret: 0.5, turretShape: 'rack', turretX: -0.25,
  guns: rack(8, 0.8, 0.4, { len: 1.2, w: 0.1, kind: 'rocket' }), desc: 'BM-13 rocket truck. Stalin’s organ.' });
def('is2', { name: 'IS-2', tier: 3, hull: [2.45, 1.85], size: 1.18, turretShape: 'round', turret: 0.72, turretX: 0.1,
  guns: [G({ len: 2.1, w: 0.38, brake: true, size: 1.08 })],
  desc: '122mm heavy breakthrough tank.' });
// a developer easter egg, decades out of its time: dev: true keeps it to dev servers (setDevTanks), never for bots
def('t80bvm', { name: 'T-80BVM', tier: 3, dev: true, hull: [2.5, 1.75], size: 1.12, turretShape: 'round', turret: 0.66, turretX: 0.05,
  guns: [G({ len: 2.45, w: 0.3, size: 1.06 })],
  desc: 'Developer tank. Gas turbine, 125mm, reactive armour. Not from 1943.' });
def('isu152', { name: 'ISU-152', tier: 3, style: 'casemate', hull: [2.5, 1.85], size: 1.2, caseX: 0.05, caseW: 1.5,
  guns: [G({ len: 1.8, w: 0.52, size: 1.2, brake: true })],
  desc: '152mm on a heavy hull. Cracks anything.' });
def('m17', { name: 'M17 MGMC', tier: 3, style: 'halftrack', hull: [2.25, 1.35], turret: 0.45, turretShape: 'open', turretX: -0.1,
  guns: quad({ len: 1.45, w: 0.09, kind: 'mg' }),
  desc: 'Lend-Lease quad .50 cal halftrack.' });
def('bm31', { name: 'BM-31-12', tier: 3, style: 'truck', hull: [2.4, 1.35], turret: 0.55, turretShape: 'rack', turretX: -0.25,
  guns: rack(12, 0.9, 0.45, { len: 1.15, w: 0.1, kind: 'rocket' }),
  desc: '300mm rockets. The big organ.' });

// ---- Italy (not playable yet) ----
FACTION = 'it';
def('l640', { name: 'L6/40', tier: 0, hull: [1.7, 1.3], size: 0.84, turretShape: 'box', turret: 0.44, turretX: -0.05,
  guns: [G({ len: 1.1, w: 0.15 })],
  desc: 'Light tank with a 20mm Breda autocannon.' });
def('m1340', { name: 'M13/40', tier: 0, hull: [1.95, 1.4], size: 0.92, turretShape: 'box', turret: 0.52, turretX: 0.05,
  guns: [G({ len: 1.35, w: 0.2 })],
  desc: 'Medium tank with a 47mm gun.' });
def('p2640', { name: 'P26/40', tier: 2, hull: [2.15, 1.6], turretShape: 'box', turret: 0.62,
  guns: [G({ len: 1.55, w: 0.28 })],
  desc: 'Heavy tank with a 75mm gun.' });
def('sem7518', { name: 'Semovente da 75/18', tier: 1, style: 'casemate', hull: [1.95, 1.45], size: 0.92, caseX: 0, caseW: 1.15,
  guns: [G({ len: 1.1, w: 0.3 })],
  desc: 'Low assault gun with a short 75mm howitzer.' });

def('m1139', { name: 'M11/39', hull: [1.85, 1.35], size: 0.88, turretShape: 'box', turret: 0.42, turretX: 0.05, guns: [G({ len: 1.0, w: 0.17 })],
  desc: "Early Italian tank with a hull-mounted 37mm gun." });
def('m1441', { name: 'M14/41', hull: [1.95, 1.42], size: 0.93, turretShape: 'box', turret: 0.52, turretX: 0.05, guns: [G({ len: 1.4, w: 0.2 })],
  desc: "Improved M13/40 with a stronger engine and dust filters." });
def('m1542', { name: 'M15/42', hull: [2.0, 1.45], size: 0.95, turretShape: 'box', turret: 0.54, turretX: 0.05, guns: [G({ len: 1.6, w: 0.21 })],
  desc: "Last of the Italian M-series, with a longer 47mm gun." });
def('sem4732', { name: 'Semovente da 47/32', style: 'casemate', hull: [1.75, 1.35], size: 0.85, caseX: -0.05, caseW: 0.9, guns: [G({ len: 1.25, w: 0.18 })],
  desc: "Small open-topped 47mm tank destroyer on the L6/40 chassis." });
def('sem7534', { name: 'Semovente da 75/34', style: 'casemate', hull: [1.95, 1.45], size: 0.92, caseX: 0, caseW: 1.15, guns: [G({ len: 1.5, w: 0.27 })],
  desc: "Assault gun with the longer 75/34 gun." });
def('sem10525', { name: 'Semovente da 105/25', style: 'casemate', hull: [2.05, 1.55], caseX: 0.05, caseW: 1.3, guns: [G({ len: 1.2, w: 0.4, size: 1.05 })],
  desc: "'Bassotto': a low, heavy 105mm assault gun." });
def('sem9053', { name: 'Semovente da 90/53', style: 'casemate', hull: [2.1, 1.5], caseX: -0.3, caseW: 1.1, guns: [G({ len: 2.5, w: 0.26, brake: true })],
  desc: "90mm anti-aircraft gun turned tank killer, fully exposed crew." });

// ---- United States (not playable yet) ----
FACTION = 'us';
def('m3stuart', { name: 'M3 Stuart', tier: 0, hull: [1.85, 1.45], size: 0.9, turretShape: 'round', turret: 0.5, turretX: 0.02,
  guns: [G({ len: 1.3, w: 0.18 })],
  desc: 'Fast light tank with a 37mm gun.' });
def('m3lee', { name: 'M3 Lee', hull: [2.2, 1.62], turretShape: 'round', turret: 0.46, turretX: -0.05,
  guns: [G({ mount: 'hull', x: 0.5, off: 0.44, len: 1.15, w: 0.25, arc: 0.26 }), G({ grp: 1, len: 1.2, w: 0.15 })],
  desc: 'Two guns firing together: a 75mm in the hull sponson and a 37mm in the turret, each laid on its own.' });
def('m4sherman', { name: 'M4 Sherman', tier: 1, hull: [2.1, 1.6], turretShape: 'round', turret: 0.62, turretX: 0.05,
  guns: [G({ len: 1.5, w: 0.28 })],
  desc: 'Reliable medium tank with a 75mm gun and a quick turret.' });
def('m26', { name: 'M26 Pershing', tier: 3, hull: [2.35, 1.75], size: 1.1, turretShape: 'round', turret: 0.7, turretX: 0.05,
  guns: [G({ len: 2.15, w: 0.3, brake: true })],
  desc: 'Heavy tank with a 90mm gun.' });
def('m10', { name: 'M10 Wolverine', tier: 2, hull: [2.15, 1.65], turretShape: 'open', turret: 0.66,
  guns: [G({ len: 2.0, w: 0.25 })],
  desc: 'Open-topped tank destroyer with a 3-inch gun.' });

def('m5stuart', { name: 'M5 Stuart', hull: [1.9, 1.45], size: 0.9, turretShape: 'round', turret: 0.5, turretX: 0.02, guns: [G({ len: 1.3, w: 0.18 })],
  desc: "Fast, reliable 37mm light tank with twin Cadillac engines." });
def('m24', { name: 'M24 Chaffee', hull: [2.05, 1.5], size: 0.95, turretShape: 'round', turret: 0.56, turretX: 0.05, guns: [G({ len: 1.55, w: 0.24 })],
  desc: "Light tank with a 75mm gun and torsion-bar suspension." });
def('m4a1_76', { name: 'M4A1 Sherman (76)', hull: [2.15, 1.6], turretShape: 'round', turret: 0.64, turretX: 0.05, guns: [G({ len: 2.0, w: 0.25 })],
  desc: "Sherman with the long 76mm gun in a bigger turret." });
def('m4a3e8', { name: 'M4A3E8 Sherman', hull: [2.2, 1.65], turretShape: 'round', turret: 0.65, turretX: 0.05, guns: [G({ len: 2.05, w: 0.25, brake: true })],
  desc: "'Easy Eight': the 76mm Sherman on a smoother, wider-tracked suspension." });
def('m18', { name: 'M18 Hellcat', hull: [2.05, 1.5], turretShape: 'open', turret: 0.58, guns: [G({ len: 2.0, w: 0.24, brake: true })],
  desc: "The fastest tracked vehicle of the war, with a 76mm gun." });
def('m36', { name: 'M36 Jackson', hull: [2.15, 1.65], turretShape: 'open', turret: 0.66, guns: [G({ len: 2.4, w: 0.28, brake: true })],
  desc: "90mm tank destroyer, the most powerful US gun in Europe until 1945." });
def('m4a3e2', { name: 'M4A3E2 Jumbo', hull: [2.2, 1.7], size: 1.05, turretShape: 'round', turret: 0.68, turretX: 0.05, guns: [G({ len: 1.5, w: 0.28 })],
  desc: "Up-armoured assault Sherman. Leads the column and soaks the hits." });
def('t28gmc', { name: 'T28 GMC', style: 'casemate', hull: [2.9, 2.0], size: 1.25, caseX: -0.05, caseW: 1.6, guns: [G({ len: 2.3, w: 0.32, brake: true })],
  desc: "Super-heavy 105mm assault gun built to break the Siegfried Line." });

// ---- United Kingdom (not playable yet) ----
FACTION = 'gb';
def('tetrarch', { name: 'Tetrarch', tier: 0, hull: [1.75, 1.35], size: 0.86, turretShape: 'box', turret: 0.46,
  guns: [G({ len: 1.3, w: 0.17 })],
  desc: 'Airborne light tank with a 2-pounder gun.' });
def('grant', { name: 'Grant', hull: [2.2, 1.62], turretShape: 'box', turret: 0.5, turretX: -0.08,
  guns: [G({ mount: 'hull', x: 0.5, off: 0.44, len: 1.15, w: 0.25, arc: 0.26 }), G({ grp: 1, len: 1.2, w: 0.15 })],
  desc: 'The Lee with a lower British turret: a 75mm in the sponson and a 37mm in the turret, firing together.' });
def('valentine', { name: 'Valentine IX', hull: [2.0, 1.5], size: 0.95, turretShape: 'box', turret: 0.5, turretX: 0.05,
  guns: [G({ len: 1.6, w: 0.22 })],
  desc: 'Slow, tough little infantry tank rearmed with the 6-pounder.' });
def('cromwell', { name: 'Cromwell', tier: 2, hull: [2.15, 1.6], turretShape: 'box', turret: 0.62, turretX: 0.02,
  guns: [G({ len: 1.55, w: 0.27 })],
  desc: 'Fast cruiser tank with a 75mm gun.' });
def('matilda2', { name: 'Matilda II', hull: [2.15, 1.6], turretShape: 'round', turret: 0.55, turretX: 0.05,
  guns: [G({ len: 1.25, w: 0.17 })],
  desc: 'Slow early-war infantry tank, armoured beyond what most 1940 guns could pierce.' });
def('churchill', { name: 'Churchill VII', tier: 2, hull: [2.6, 1.7], size: 1.12, turretShape: 'box', turret: 0.62, turretX: 0.12,
  guns: [G({ len: 1.5, w: 0.28 })],
  desc: 'Slow, very heavily armoured infantry tank.' });
def('achilles', { name: 'Achilles', tier: 3, hull: [2.15, 1.65], turretShape: 'open', turret: 0.66,
  guns: [G({ len: 2.5, w: 0.26, brake: true })],
  desc: 'The M10 rebuilt with the British 17-pounder.' });

def('crusader3', { name: 'Crusader III', hull: [2.3, 1.5], turretShape: 'box', turret: 0.56, turretX: 0.05, guns: [G({ len: 1.6, w: 0.22 })],
  desc: "Fast cruiser tank with the 6-pounder gun." });
def('firefly', { name: 'Sherman Firefly', hull: [2.15, 1.6], turretShape: 'round', turret: 0.64, turretX: 0.05, guns: [G({ len: 2.55, w: 0.25, brake: true })],
  desc: "A Sherman with the 17-pounder: the Allied answer to the Tiger." });
def('comet', { name: 'Comet', hull: [2.3, 1.65], turretShape: 'box', turret: 0.64, turretX: 0.02, guns: [G({ len: 2.25, w: 0.25, brake: true })],
  desc: "Fast cruiser tank with the 77mm high-velocity gun." });
// caseA: which way a casemate's gun faces, relative to the hull (rad; default 0, forward). The Archer's points back
// over the engine deck, so it fights in reverse
def('archer', { name: 'Archer', style: 'casemate', hull: [1.95, 1.45], caseX: 0.2, caseW: 1.0, caseA: Math.PI, guns: [G({ len: 2.25, w: 0.25, brake: true })],
  desc: "Low 17-pounder tank destroyer on the Valentine chassis." });
def('tortoise', { name: 'Tortoise', style: 'casemate', hull: [2.95, 2.0], size: 1.25, caseX: -0.05, caseW: 1.7, guns: [G({ len: 2.4, w: 0.34, brake: true })],
  desc: "Super-heavy assault tank with the 32-pounder." });
// ---------- support vehicles: unarmed trucks that build anti-tank guns (shared/support.js) ----------
const truck = (id, faction, o) => { FACTION = faction; def(id, Object.assign({ tier: 0, style: 'truck', turretShape: 'cargo', turret: 0, guns: [], support: true }, o)); };
truck('blitz', 'de', { name: 'Opel Blitz', hull: [2.35, 1.25], size: 0.95,
  desc: "The Wehrmacht's standard 3-ton truck. Unarmed: stop and build 7.5 cm Pak 40 anti-tank guns (B)." });
truck('zis5', 'su', { name: 'ZiS-5', hull: [2.3, 1.25], size: 0.95,
  desc: "The Red Army's workhorse truck. Unarmed: stop and build 76 mm ZiS-3 guns (B)." });
truck('cckw', 'us', { name: 'GMC CCKW', hull: [2.45, 1.3], size: 0.97,
  desc: 'The "Deuce and a Half". Unarmed: stop and build 57 mm M1 anti-tank guns (B).' });
truck('bedford', 'gb', { name: 'Bedford QL', hull: [2.3, 1.3], size: 0.95,
  desc: 'Four-wheel-drive 3-tonner. Unarmed: stop and build QF 6-pounder anti-tank guns (B).' });
truck('fiat626', 'it', { name: 'Fiat 626', hull: [2.2, 1.2], size: 0.9,
  desc: 'Medium truck. Unarmed: stop and build 47/32 anti-tank guns (B).' });
// second tier: heavier prime movers that tow the heavy anti-tank guns
truck('bussing', 'de', { tier: 1, name: 'Büssing-NAG 4500', hull: [2.6, 1.35], size: 1.02,
  desc: 'A 4.5-ton heavy truck. Unarmed: stop and build 8.8 cm Pak 43/41 anti-tank guns (B).' });
truck('us6', 'su', { tier: 1, name: 'Studebaker US6', hull: [2.55, 1.32], size: 1.0,
  desc: 'Lend-Lease 6x6, the prime mover for Soviet heavy guns. Unarmed: stop and build 100 mm BS-3 guns (B).' });
truck('diamondt', 'us', { tier: 1, name: 'Diamond T 968', hull: [2.6, 1.35], size: 1.02,
  desc: 'A 4-ton 6x6 cargo and prime mover. Unarmed: stop and build 90 mm M2 guns (B).' });
truck('matador', 'gb', { tier: 1, name: 'AEC Matador', hull: [2.55, 1.38], size: 1.02,
  desc: 'Four-wheel-drive artillery tractor. Unarmed: stop and build QF 17-pounder anti-tank guns (B).' });
truck('fiat666', 'it', { tier: 1, name: 'Fiat 666', hull: [2.5, 1.3], size: 1.0,
  desc: 'Heavy truck. Unarmed: stop and build 75/39 anti-tank guns (B).' });

const START_CLASS = { de: 'pz3', su: 't34', us: 'm4sherman', gb: 'cromwell', it: 'm1340' };
const CLASS_IDS = Object.keys(CLASSES);
CLASS_IDS.forEach((id, i) => { CLASSES[id].idx = i; });

// ---------- secondary machine guns (right mouse button) ----------
// Every MG that can bear on the cursor fires. Rifle-calibre MGs are for soft targets: halftracks,
// trucks, rear plates, supplies. The MG types and their stats are in armor.js (MGS).
// Mount fields: f = frame it rides on ('hull', or 'turret' = turret / casemate superstructure),
// x/y = position in tank radii within that frame (+x forward, +y right), b = rest bearing relative
// to the frame, arc = traverse either side of b (PI = free-swinging pintle), len = barrel length.
const BOW = (t, c, o) => Object.assign({ pos: 'bow', f: 'hull', x: c.hull[0] * 0.42, y: c.hull[1] * 0.2, b: 0, arc: 0.44, len: 0.32, ball: true, t }, o);
const REARMG = (t, c) => ({ pos: 'rear turret', f: 'turret', x: -c.turret * 0.95, y: 0.08, b: Math.PI, arc: 0.35, len: 0.3, ball: true, t });
const ROOF = (t, x, y) => ({ pos: 'roof', f: 'turret', x, y, b: 0, arc: Math.PI, len: 0.7, ball: false, t });
const MG_FIT = {
  pz3:         c => [BOW('mg34', c)],
  pz4:         c => [BOW('mg34', c), ROOF('mg34', -0.32, 0.3)],
  stug:        c => [ROOF('mg34', -0.15, 0.3)],
  pz38t:       c => [BOW('mg34', c)],
  hetzer:      c => [ROOF('mg34', -0.1, 0.3)],
  tiger:       c => [BOW('mg34', c), ROOF('mg34', -0.32, -0.36)],
  panther:     c => [BOW('mg34', c), ROOF('mg34', -0.25, -0.3)],
  tiger2:      c => [BOW('mg34', c), ROOF('mg34', -0.32, -0.34)],
  brummbaer:   c => [BOW('mg34', c), ROOF('mg34', -0.3, 0.36)],
  jagdpanther: c => [BOW('mg34', c)],
  jagdtiger:   c => [BOW('mg34', c)],
  sturmtiger:  c => [BOW('mg34', c)],
  t34:         c => [BOW('dt', c)],
  t28:         c => [BOW('dt', c, { pos: 'left MG turret', x: c.hull[0] * 0.3, y: -c.hull[1] * 0.28, arc: 1.6 }),
                     BOW('dt', c, { pos: 'right MG turret', x: c.hull[0] * 0.3, y: c.hull[1] * 0.28, arc: 1.6 })],
  t3485:       c => [BOW('dt', c)],
  kv1s:        c => [BOW('dt', c), REARMG('dt', c)],
  kv85:        c => [BOW('dt', c), REARMG('dt', c)],
  is2:         c => [REARMG('dt', c), ROOF('dshk', -0.36, 0.3)],
  isu152:      c => [ROOF('dshk', -0.3, 0.4)],
  t80bvm:      c => [ROOF('dshk', -0.2, 0.36)],
  m1340:       c => [BOW('breda38', c)],
  m3stuart:    c => [BOW('m1919', c)],
  m3lee:       c => [ROOF('m1919', -0.1, 0)],
  m4sherman:   c => [BOW('m1919', c), ROOF('m2hb', -0.3, 0.32)],
  m26:         c => [BOW('m1919', c), ROOF('m2hb', -0.32, 0.34)],
  m10:         c => [ROOF('m2hb', -0.4, 0)],
  achilles:    c => [ROOF('m2hb', -0.4, 0)],
  cromwell:    c => [BOW('besa', c)],
  churchill:   c => [BOW('besa', c)],
  m1139:       c => [BOW('breda38', c)],
  m1441:       c => [BOW('breda38', c)],
  m1542:       c => [BOW('breda38', c)],
  m5stuart:    c => [BOW('m1919', c)],
  m24:         c => [BOW('m1919', c), ROOF('m2hb', -0.3, 0.3)],
  m4a1_76:     c => [BOW('m1919', c), ROOF('m2hb', -0.3, 0.32)],
  m4a3e8:      c => [BOW('m1919', c), ROOF('m2hb', -0.3, 0.32)],
  m18:         c => [ROOF('m2hb', -0.4, 0)],
  m36:         c => [ROOF('m2hb', -0.4, 0)],
  m4a3e2:      c => [BOW('m1919', c), ROOF('m2hb', -0.32, 0.34)],
  comet:       c => [BOW('besa', c)],
  tortoise:    c => [BOW('besa', c)],
};
// Coaxial MGs: mounted in the mantlet beside the main gun, so they only bear where the turret points (a tiny arc);
// every turreted tank had one (casemates and the open-topped tank destroyers didn't). Vehicle id -> MG type.
const COAX = (t, c) => ({ pos: 'coax', f: 'turret', x: c.turret * 0.85, y: 0.12, b: 0, arc: 0.05, len: 0.3, ball: true, t });
const COAX_FIT = {
  pz2c: 'mg34', pz38t: 'mg34', luchs: 'mg34', pz3: 'mg34', pz4: 'mg34', tiger: 'mg34', panther: 'mg34', tiger2: 'mg34',
  t26: 'dt', bt7: 'dt', t28: 'dt', t70: 'dt', t34: 'dt', kv1s: 'dt', kv85: 'dt', t3485: 'dt', is2: 'dt', t80bvm: 'dt',
  l640: 'breda38', m1340: 'breda38', m1139: 'breda38', m1441: 'breda38', m1542: 'breda38', p2640: 'breda38',
  m3stuart: 'm1919', m3lee: 'm1919', grant: 'm1919', m5stuart: 'm1919', m24: 'm1919', m4sherman: 'm1919', m4a1_76: 'm1919', m4a3e8: 'm1919', m4a3e2: 'm1919', m26: 'm1919',
  tetrarch: 'besa', crusader3: 'besa', matilda2: 'besa', cromwell: 'besa', churchill: 'besa', comet: 'besa', firefly: 'm1919',
};
for (const id in MG_FIT) CLASSES[id].mgs = MG_FIT[id](CLASSES[id]).map(m => Object.assign({}, ARMOR.MGS[m.t], m));
for (const id in COAX_FIT) {
  const c = CLASSES[id];
  if (!c || c.style === 'casemate') continue;
  c.mgs = [Object.assign({}, ARMOR.MGS[COAX_FIT[id]], COAX(COAX_FIT[id], c)), ...(c.mgs || [])];
}
// short card/HUD description, e.g. "Bow MG 34, roof MG 34"
function mgSummary(c) {
  if (!c.mgs) return '';
  const s = c.mgs.map(m => `${m.pos} ${m.name}`).join(', ');
  return s[0].toUpperCase() + s.slice(1) + '.';
}

// ---------- steering ----------
// neutral: regenerative/electric transmissions that can counter-rotate the tracks and pivot on the spot.
// clutch:  clutch-brake / simple planetary steering; stationary they can only swing around one braked track.
// wheel:   halftracks and trucks steer with front wheels, so they must be rolling to turn at all.
// Neutral steer is set per vehicle in armor.js (steer: 'neutral'); otherwise it follows from the running gear.
for (const id of CLASS_IDS) {
  const c = CLASSES[id];
  if (!c.steer) c.steer = c.style === 'halftrack' || c.style === 'truck' ? 'wheel' : 'clutch';
}
const STEER_INFO = {
  neutral: 'Neutral steer: pivots in place.',
  clutch: 'Clutch-brake steering: slow pivot when stopped.',
  wheel: 'Wheeled steering: must be moving to turn.',
};

// ---------- hamlets: static, indestructible cover ----------
// spatial grid so collision queries only look at nearby buildings
const BCELL = 400, BGN = Math.ceil(WORLD / BCELL);
const BGRID = Array.from({ length: BGN * BGN }, () => []);
BUILDINGS.forEach((b, i) => {
  b.i = i; b.ca = Math.cos(b.a); b.sa = Math.sin(b.a);
  const c = v => clamp((v / BCELL) | 0, 0, BGN - 1);
  for (let y = c(b.y - b.br); y <= c(b.y + b.br); y++) for (let x = c(b.x - b.br); x <= c(b.x + b.br); x++) BGRID[y * BGN + x].push(b);
});
let bStamp = 0;
function forBuildings(x0, y0, x1, y1, fn) {
  bStamp++;
  const c = v => clamp((v / BCELL) | 0, 0, BGN - 1);
  for (let y = c(y0); y <= c(y1); y++) for (let x = c(x0); x <= c(x1); x++) {
    for (const b of BGRID[y * BGN + x]) {
      if (b._s === bStamp) continue;
      b._s = bStamp;
      if (fn(b)) return true;
    }
  }
  return false;
}
// push a circle (anything with x, y and optionally vx, vy) out of buildings; returns true on contact
function bldCollide(o, r) {
  let hit = false;
  forBuildings(o.x - r, o.y - r, o.x + r, o.y + r, b => {
    const dx = o.x - b.x, dy = o.y - b.y;
    const lx = dx * b.ca + dy * b.sa, ly = -dx * b.sa + dy * b.ca, hw = b.w / 2, hh = b.h / 2;
    let nx, ny, pen;
    if (Math.abs(lx) < hw && Math.abs(ly) < hh) {
      const px = hw - Math.abs(lx), py = hh - Math.abs(ly);
      if (px < py) { nx = Math.sign(lx) || 1; ny = 0; pen = px + r; } else { nx = 0; ny = Math.sign(ly) || 1; pen = py + r; }
    } else {
      const ex = lx - clamp(lx, -hw, hw), ey = ly - clamp(ly, -hh, hh), d2 = ex * ex + ey * ey;
      if (d2 >= r * r) return false;
      const d = Math.sqrt(d2) || 1; nx = ex / d; ny = ey / d; pen = r - d;
    }
    const wx = nx * b.ca - ny * b.sa, wy = nx * b.sa + ny * b.ca;
    o.x += wx * pen; o.y += wy * pen;
    if (o.vx !== undefined) { const vn = o.vx * wx + o.vy * wy; if (vn < 0) { o.vx -= vn * wx; o.vy -= vn * wy; } }
    hit = true;
    return false;
  });
  return hit;
}
// does a circle overlap any building?
function bldHit(x, y, r) {
  return forBuildings(x - r, y - r, x + r, y + r, b => {
    const dx = x - b.x, dy = y - b.y;
    const lx = dx * b.ca + dy * b.sa, ly = -dx * b.sa + dy * b.ca;
    const ex = Math.max(0, Math.abs(lx) - b.w / 2), ey = Math.max(0, Math.abs(ly) - b.h / 2);
    return ex * ex + ey * ey < r * r;
  });
}
// where along the segment (0..1) does it first enter building b? -1 if it misses
function segEnter(b, x0, y0, x1, y1) {
  const ax = x0 - b.x, ay = y0 - b.y, bx = x1 - b.x, by = y1 - b.y;
  const p0 = ax * b.ca + ay * b.sa, q0 = -ax * b.sa + ay * b.ca;
  const dp = (bx * b.ca + by * b.sa) - p0, dq = (-bx * b.sa + by * b.ca) - q0;
  let t0 = 0, t1 = 1;
  for (const [p, d, h] of [[p0, dp, b.w / 2], [q0, dq, b.h / 2]]) {
    if (Math.abs(d) < 1e-9) { if (Math.abs(p) > h) return -1; continue; }
    let ta = (-h - p) / d, tb = (h - p) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return -1;
  }
  return t0;
}
// is the straight line between two points blocked by a building?
function bldLine(x0, y0, x1, y1) {
  return forBuildings(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1), b => segEnter(b, x0, y0, x1, y1) >= 0);
}
// fraction (0..1) of the way along the segment where the first building is hit; 1 if it's clear
function bldRay(x0, y0, x1, y1) {
  let best = 1;
  forBuildings(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1), b => {
    const t = segEnter(b, x0, y0, x1, y1);
    if (t >= 0 && t < best) best = t;
    return false;
  });
  return best;
}

// ---------- ranks (cosmetic insignia next to names) ----------
// Bots carry the rank in their name; players start as an NCO tank commander and are promoted as their
// score in the current battle grows.
const RANKS = {
  de: [['Gfr.', 'Gefreiter'], ['Ogfr.', 'Obergefreiter'], ['Uffz.', 'Unteroffizier'], ['Fw.', 'Feldwebel'],
       ['Lt.', 'Leutnant'], ['Oblt.', 'Oberleutnant'], ['Hptm.', 'Hauptmann']],
  su: [['Ml. Sgt.', 'Mladshiy Serzhant'], ['Sgt.', 'Serzhant'], ['St. Sgt.', 'Starshiy Serzhant'], ['Stshn.', 'Starshina'],
       ['Lt.', 'Leytenant'], ['St. Lt.', 'Starshiy Leytenant'], ['Kpt.', 'Kapitan']],
  it: [['C.le', 'Caporale'], ['C.le Magg.', 'Caporal Maggiore'], ['Serg.', 'Sergente'], ['Serg. Magg.', 'Sergente Maggiore'],
       ['S.Ten.', 'Sottotenente'], ['Ten.', 'Tenente'], ['Cap.', 'Capitano']],
  us: [['Pfc.', 'Private First Class'], ['Cpl.', 'Corporal'], ['Sgt.', 'Sergeant'], ['S/Sgt.', 'Staff Sergeant'],
       ['2nd Lt.', 'Second Lieutenant'], ['1st Lt.', 'First Lieutenant'], ['Capt.', 'Captain']],
  gb: [['L/Cpl.', 'Lance Corporal'], ['Cpl.', 'Corporal'], ['Sgt.', 'Sergeant'], ['S/Sgt.', 'Staff Sergeant'],
       ['2nd Lt.', 'Second Lieutenant'], ['Lt.', 'Lieutenant'], ['Capt.', 'Captain']],
};
const RANK_SCORE = [Infinity, Infinity, 0, 300, 800, 1600, 3000];
function rankForScore(s) { let r = 2; for (let i = 3; i < RANK_SCORE.length; i++) if (s >= RANK_SCORE[i]) r = i; return r; }

// ---------- roles (vehicle picker grouping) ----------
const ROLES = ['Light tank', 'Medium tank', 'Heavy tank', 'Tank destroyer', 'Assault gun', 'Assault mortar', 'Anti-aircraft', 'Halftrack', 'Rocket artillery', 'Support truck'];
const ROLE = {
  pz3: 1, pz4: 1, panther: 1, t34: 1, t3485: 1, t28: 1, t70: 0, pz2c: 0, pz38t: 0, luchs: 0, t26: 0, bt7: 0,
  tiger: 2, tiger2: 2, kv1s: 2, kv85: 2, is2: 2, t80bvm: 2,
  ferdinand: 3, jagdpanther: 3, jagdtiger: 4, su85: 3, su100: 3, hetzer: 3, jgpz4: 3, su76: 3,
  stug: 4, brummbaer: 4, su122: 4, su152: 4, isu152: 4, sturmtiger: 5,
  wirbelwind: 6, ostwind: 6, kugelblitz: 6, zsu37: 6, m17: 6, sdkfz: 7,
  stukafuss: 8, panzerwerfer: 8, katyusha: 8, bm31: 8,
  l640: 0, m3stuart: 0, tetrarch: 0, valentine: 0, m1340: 1, m4sherman: 1, m3lee: 1, grant: 1, cromwell: 1,
  p2640: 2, m26: 2, churchill: 2, matilda2: 2, m10: 3, achilles: 3, sem7518: 4,
  blitz: 9, zis5: 9, cckw: 9, bedford: 9, fiat626: 9, bussing: 9, us6: 9, diamondt: 9, matador: 9, fiat666: 9,
  nashorn: 3, m1139: 0, m1441: 1, m1542: 1, sem4732: 3, sem7534: 4, sem10525: 4, sem9053: 3, m5stuart: 0, m24: 0, m4a1_76: 1, m4a3e8: 1, m18: 3, m36: 3, m4a3e2: 2, t28gmc: 4, crusader3: 1, firefly: 1, comet: 1, archer: 3, tortoise: 4,
};
for (const id of CLASS_IDS) { CLASSES[id].roleIdx = ROLE[id]; CLASSES[id].role = ROLES[ROLE[id]]; }
// reserve category (index into CATS)
const CAT = {
  t70: 0, pz2c: 0, pz38t: 0, luchs: 0, t26: 0, bt7: 0,
  pz3: 1, pz4: 1, panther: 1, t34: 1, t3485: 1, t28: 1, wirbelwind: 1, ostwind: 1,
  tiger: 2, tiger2: 2, kv1s: 2, kv85: 2, is2: 2, t80bvm: 2,
  stug: 3, hetzer: 3, jgpz4: 3, su76: 3, su85: 3,
  ferdinand: 4, jagdpanther: 4, su100: 4,
  jagdtiger: 6, brummbaer: 6, su122: 6, su152: 6, isu152: 6, sturmtiger: 6,
  l640: 0, m3stuart: 0, tetrarch: 0, valentine: 0,
  m1340: 1, m4sherman: 1, m3lee: 1, grant: 1, cromwell: 1,
  p2640: 2, m26: 2, churchill: 2, matilda2: 2,
  sem7518: 3, m10: 3, achilles: 4,
  blitz: 5, zis5: 5, cckw: 5, bedford: 5, fiat626: 5, bussing: 5, us6: 5, diamondt: 5, matador: 5, fiat666: 5,
  nashorn: 3, m1139: 0, m1441: 1, m1542: 1, sem4732: 3, sem7534: 3, sem10525: 6, sem9053: 4, m5stuart: 0, m24: 0, m4a1_76: 1, m4a3e8: 1, m18: 3, m36: 4, m4a3e2: 2, t28gmc: 6, crusader3: 1, firefly: 1, comet: 1, archer: 3, tortoise: 6,
};
for (const id of CLASS_IDS) CLASSES[id].cat = CAT[id] !== undefined ? CAT[id] : -1;
// For now only main-gun vehicles are in play: anything whose main armament is all MGs / autocannon or rocket
// racks (flak, halftracks, rocket launchers) is switched off. Flip this to bring them back.
const GUNS_ONLY = true;
// vehicles kept out of play for now, whatever their armament (take one out of the list to bring it back; put
// it back in the research tree, techtree.js, too)
const SWITCHED_OFF = ['wirbelwind', 'ostwind', 'sturmtiger'];
// Developer vehicles (def's dev: true, the T-80BVM easter egg) are only in play on a dev server: the server
// reads it from its environment each time it loads this (it reloads it with each map), the page switches them on
// when the server's welcome says it's in dev mode (setDevTanks). Bots never field them.
let DEV_TANKS = IS_NODE && typeof process !== 'undefined' && process.env.ZITADELLE_DEV === '1';
function setEnabled() {
  for (const id of CLASS_IDS) {
    const c = CLASSES[id];
    c.enabled = FACTIONS[c.faction].playable && (!GUNS_ONLY || c.support || c.guns.some(g => g.main)) && c.cat >= 0 && !SWITCHED_OFF.includes(id)
      && (!c.dev || DEV_TANKS);
  }
}
setEnabled();
function setDevTanks(on) { DEV_TANKS = !!on; setEnabled(); }
// may team field vehicle id when deploying at sp? And the one to fall back on there.
const classOk = (id, team, sp) => !!CLASSES[id] && CLASSES[id].enabled && nationsAt(team, sp).includes(CLASSES[id].faction);
function startClass(team, sp) {
  const ns = nationsAt(team, sp);
  for (const n of ns) if (CLASSES[START_CLASS[n]] && CLASSES[START_CLASS[n]].enabled) return START_CLASS[n];
  return CLASS_IDS.find(id => CLASSES[id].enabled && ns.includes(CLASSES[id].faction)) || START_CLASS.de;
}

// ---------- obstacles ----------
const OB = {
  crate:  { r: 19, hp: 22,   body: 14, mass: 1.2, resist: 4 },
  drum:   { r: 16, hp: 36,   body: 18, mass: 1.2, resist: 6, explosive: true },
  depot:  { r: 40, hp: 240,  body: 32, mass: 5,   resist: 14 },
  bunker: { r: 80, hp: 3600, body: 70, mass: Infinity, resist: 30, gun: true },
};
// anti-tank guns built by support trucks (shared/support.js): heavy to shove, they stop a round or two
for (const [id, E] of Object.entries(SUPPORT.EMPLACEMENTS)) OB[id] = { r: E.r, hp: E.hp, body: 26, mass: 10, resist: 10, mgTake: E.mgTake ?? SUPPORT.BUILD.mgTake, empl: id, E };
// field works built by support trucks (tank traps, mines, repair depot): their own physics flags in support.js WORKS
for (const [id, W] of Object.entries(SUPPORT.WORKS)) {
  OB[id] = { r: W.r, hp: W.hp, body: W.body || 0, mass: W.mass ?? Infinity, resist: W.resist ?? 10, ramTake: W.ramTake ?? 1, mgTake: W.mgTake ?? SUPPORT.BUILD.mgTake,
    shellsPass: !!W.shellsPass, ghost: !!W.ghost, explosive: W.explosive || false, work: id, W };
}
const OB_TYPES = Object.keys(OB);

const Z = {
  TAU, rand, pick, clamp, lerp, angDiff, turnToward, lerpAngle,
  WORLD, CENTER, REARS, TEAM_SIZE, TICK_RATE, SNAP_RATE, VIEW_W,
  TEAM_IDS, KINDS, enemyOf, viewSize,
  BUILDINGS, HAMLETS, bldCollide, bldHit, bldLine, bldRay,
  CLASSES, CLASS_IDS, START_CLASS, OB, OB_TYPES, UNITS_PER_M,
  MAP, MAP_ID, DEFAULT_MAP, MAP_BUILT, SIDES_SWAPPED, GOALS, NPT, STREETS, PARKS, PADS, RIVER, WATER, OPEN_LINES, FORESTS, WOODS, MAP_SIG, COUNTRY, HEDGES,
  ATTACKER, DEFENDER, CAP_R, CAP_POINTS, O_IDX, LINES, CAP_TIME, ROUND_END, BATTLE_TIME, CAP_BONUS, HOLD, RANGE, TICKETS, TICKET_DRAIN, CATS, CAT_ORDER, RESERVES,
  RELOAD_MULT, DMG_MULT, TRAVERSE_MULT, HULL_TRAVERSE_MULT, SPEED_PER_KPH, SPEED_MULT, CASEMATE_ARC, STEER_INFO, mgSummary, ROLES, RANKS, RANK_SCORE, rankForScore, FACTIONS,
  SIDES, sideOf, SIDE_NATIONS, LINE_NATIONS, LINE_GROUPS, setLineGroups, nationsAt, rearTeam, sideName, leadNation, classOk, startClass, setDevTanks,
};
if (typeof module !== 'undefined' && module.exports) module.exports = Z;
else root.Z = Z;
})(typeof self !== 'undefined' ? self : this);
