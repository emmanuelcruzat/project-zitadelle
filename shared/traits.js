/* ZITADELLE — vehicle traits: the two things a vehicle is good at and the one it's worst at, in general words
 * ("High penetration", "Thin armour"), shown with a symbol when you hover a vehicle in the deploy picker.
 *
 * Data plus one rule, loaded after armor.js and shared.js (browser: ZTRAITS; Node: require). Nothing is written
 * per vehicle: each trait scores every vehicle from its real stats, and a vehicle shows its two best-scoring
 * strengths and its worst weakness. A new vehicle gets traits without touching this file; OVERRIDES pins a
 * vehicle's traits by hand when the stats don't tell its story.
 *
 *   METRICS  a number per vehicle (bigger = better). A vehicle's score for one is how many of the other armed
 *            vehicles it beats (0..1); from MIN_SCORE up it counts as a strength (pro), and how many beat it
 *            as a weakness (con).
 *   FLAGS    yes/no traits with a fixed score: what a vehicle has (or lacks) outright.
 *   icon     a key into ICONS: one 16x16 SVG path each (fill only, even-odd).
 */
(function (root) {
'use strict';

const node = typeof module !== 'undefined' && module.exports;
const ARMOR = node ? require('./armor.js') : root.ZARMOR;
const Z = node ? require('./shared.js') : root.Z;

const MIN_SCORE = 0.6;

const gunOf = c => c.guns[0];
// rounds a second of the main gun over a whole magazine cycle (single-loaded guns: one per reload)
function fireRate(c) {
  const g = gunOf(c);
  const reload = g.reload * Z.RELOAD_MULT[g.kind];
  return g.clip ? g.clip / (reload + g.clip * g.cycle) : 1 / reload;
}
// effective front plate, sloped
function frontArmour(id) {
  const a = ARMOR.armorOf(id) || [0, 0, 0];
  return a[0] / Math.cos(ARMOR.slopeOf(id) * Math.PI / 180);
}

const METRICS = [
  { id: 'pen',   pro: 'High penetration', con: 'Low penetration',   icon: 'pen',    of: (c, id) => ARMOR.penOf(id) || 0 },
  { id: 'armor', pro: 'Thick armour',      con: 'Thin armour',       icon: 'armor',  of: (c, id) => frontArmour(id) },
  { id: 'speed', pro: 'High mobility',     con: 'Slow',              icon: 'speed',  of: c => c.kph },
  { id: 'punch', pro: 'Hard-hitting',      con: 'Light shells',      icon: 'punch',  of: c => gunOf(c).dmg * Z.DMG_MULT[gunOf(c).kind] },
  { id: 'rate',  pro: 'Fast-firing',       con: 'Slow reload',       icon: 'reload', of: c => fireRate(c) },
  { id: 'view',  pro: 'Long view range',   con: 'Short view range',  icon: 'view',   of: c => c.fov },
  { id: 'hp',    pro: 'Durable',           con: 'Fragile',           icon: 'hp',     of: c => c.hp },
  { id: 'cost',  pro: 'Cheap to deploy',   con: 'Heavy logistics load',         icon: 'cost',   of: (c, id) => -ARMOR.logiOf(id) },
];

const FLAGS = [
  { id: 'atguns',   kind: 'pro', name: 'Deployable AT guns',  icon: 'atgun',    score: 1,    when: c => !!c.support },
  { id: 'unarmed',  kind: 'con', name: 'Unarmed',             icon: 'unarmed',  score: 1,    when: c => !!c.support },
  { id: 'capture',  kind: 'pro', name: 'Capping advantage',   icon: 'capture',  score: 0.97, when: c => (c.capture || 1) >= 2 },
  { id: 'twoguns',  kind: 'pro', name: 'Two guns',            icon: 'twoguns',  score: 0.9,  when: c => c.grp2 >= 0 },
  { id: 'he',       kind: 'pro', name: 'High-explosive shells', icon: 'he',     score: 0.85, when: c => !c.support && gunOf(c).splash >= 1 },
  { id: 'backward', kind: 'con', name: 'Gun faces backwards', icon: 'backward', score: 1,    when: c => !!c.caseA },
  { id: 'noturret', kind: 'con', name: 'No turret',           icon: 'noturret', score: 0.75, when: c => c.style === 'casemate' },
];

// by hand, when the stats don't tell the story: id -> { pro: [trait id, trait id], con: trait id }
// (a trait id is a METRICS id, or a FLAGS id)
const OVERRIDES = {};

const ICONS = {
  pen:      'M1 7h9V4l5 4-5 4V9H1z',
  armor:    'M8 1l6 2v5c0 3.5-2.6 6-6 7-3.4-1-6-3.5-6-7V3z',
  speed:    'M1 3l5 5-5 5zm7 0l5 5-5 5z',
  punch:    'M8 1l1.6 4.2L14 4l-2.6 3.8L15 10l-4.4.2L11 15 8 11.6 5 15l.4-4.8L1 10l3.6-2.2L2 4l4.4 1.2z',
  reload:   'M8 2a6 6 0 1 0 6 6h-2a4 4 0 1 1-1.2-2.8L9 7h5V2l-1.8 1.8A6 6 0 0 0 8 2z',
  view:     'M8 3C4 3 1.5 6 1 8c.5 2 3 5 7 5s6.5-3 7-5c-.5-2-3-5-7-5zm0 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6zm0 1.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',
  hp:       'M6 1h4v5h5v4h-5v5H6v-5H1V6h5z',
  cost:     'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm-.8 3h1.6v3.6l2.9 1.7-.8 1.4-3.7-2.2z',
  atgun:    'M1.5 9.2L13.6 3.5l.6 1.4-8.3 3.9V10H8v1.5H5.9a2.4 2.4 0 1 1-4.4-2.3z',
  unarmed:  'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm0 2a5 5 0 0 1 3.9 8.1L4.9 4.1A5 5 0 0 1 8 3zM4.1 4.9l7 7A5 5 0 0 1 4.1 4.9z',
  capture:  'M3 1h1.6v14H3zM5.4 2H14l-2.4 3.5L14 9H5.4z',
  twoguns:  'M1 3.5h10v2.3H1zm0 6.7h10v2.3H1zM11 2.5h4v4.3h-4zm0 6.7h4v4.3h-4z',
  he:       'M8 4.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM7.3 0h1.4v3H7.3zm0 13h1.4v3H7.3zM0 7.3h3v1.4H0zm13 0h3v1.4h-3zM2.1 3.1l1-1 2.1 2.1-1 1zm8.7 8.7l1-1 2.1 2.1-1 1zm1-9.7l1 1-2.1 2.1-1-1zM3.1 13.9l-1-1 2.1-2.1 1 1z',
  backward: 'M15 7H6V4L1 8l5 4V9h9z',
  noturret: 'M2 6h12v7H2zM.6 2.4l1-1L15.4 15.2l-1 1z',
};

// ---- the rule ----
const byId = {};
for (const m of METRICS) byId[m.id] = { id: m.id, metric: m };
for (const f of FLAGS) byId[f.id] = { id: f.id, flag: f };
let scored = null;
// every metric's score for every armed vehicle in play (support trucks only get flags)
function scoreAll() {
  const pop = Z.CLASS_IDS.filter(id => Z.CLASSES[id].enabled && !Z.CLASSES[id].support && Z.CLASSES[id].guns.length);
  scored = {};
  for (const m of METRICS) {
    const vals = pop.map(id => m.of(Z.CLASSES[id], id));
    pop.forEach((id, i) => {
      const v = vals[i];
      let below = 0, above = 0;
      for (const w of vals) { if (w < v) below++; else if (w > v) above++; }
      const n = Math.max(1, vals.length - 1);
      (scored[id] = scored[id] || {})[m.id] = { pro: below / n, con: above / n };
    });
  }
}
const entry = (t, kind) => {
  if (t.flag) return { id: t.id, kind, name: t.flag.name, icon: t.flag.icon };
  return { id: t.id, kind, name: kind === 'pro' ? t.metric.pro : t.metric.con, icon: t.metric.icon };
};
const cache = {};
// { pro: [{ id, kind, name, icon }, ...2], con: { ... } | null } for a vehicle id
function traitsOf(id) {
  if (cache[id]) return cache[id];
  const c = Z.CLASSES[id];
  if (!c) return { pro: [], con: null };
  const o = OVERRIDES[id];
  if (o) return (cache[id] = { pro: o.pro.map(k => entry(byId[k], 'pro')), con: o.con ? entry(byId[o.con], 'con') : null });
  if (!scored) scoreAll();
  const pros = [], cons = [];
  for (const f of FLAGS) if (f.when(c)) (f.kind === 'pro' ? pros : cons).push({ t: byId[f.id], s: f.score });
  const sc = scored[id];
  if (sc) for (const m of METRICS) { pros.push({ t: byId[m.id], s: sc[m.id].pro }); cons.push({ t: byId[m.id], s: sc[m.id].con }); }
  pros.sort((a, b) => b.s - a.s); cons.sort((a, b) => b.s - a.s);
  // a strength must stand out (MIN_SCORE) unless nothing does; never the same metric as both
  const pro = pros.filter(p => p.s >= MIN_SCORE).slice(0, 2);
  for (const p of pros) if (pro.length < 2 && !pro.includes(p)) pro.push(p);
  const con = cons.find(k => !pro.some(p => p.t === k.t)) || null;
  return (cache[id] = { pro: pro.map(p => entry(p.t, 'pro')), con: con ? entry(con.t, 'con') : null });
}

// one trait by id, as a strength or a weakness ('-' before the id = a weakness): for CATS tags
function traitTag(tag) {
  const con = tag[0] === '-', t = byId[con ? tag.slice(1) : tag];
  return t ? entry(t, con ? 'con' : 'pro') : null;
}

const TRAITS = { METRICS, FLAGS, OVERRIDES, ICONS, MIN_SCORE, traitsOf, traitTag };
if (node) module.exports = TRAITS;
else root.ZTRAITS = TRAITS;
})(typeof self !== 'undefined' ? self : this);
