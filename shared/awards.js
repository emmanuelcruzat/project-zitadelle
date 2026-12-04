/* ZITADELLE — ribbons and medals. Data plus the one small rule that grades medals; nothing here knows about
   tanks or the simulation. The server counts battle stats and asks medalTier(); the client draws both from
   these tables.

   RIBBONS  one per thing that happens in a fight, shown the moment it happens (a striped service ribbon with a
            device on it, and a count). Each ribbon also counts as a battle stat under its own id.
              name     the label under it
              stripes  the ribbon's colours, left to right (mirrored, so give the left half and the middle)
              device   the emblem pinned on it (one of DEVICES, drawn by the client)
              order    where it sits in a row of ribbons (lower = further left)

   MEDALS   earned for a whole battle's work. Graded on battle stats (STATS lists them) by medalTier():
              need     { stat: min }: every one must be met. A list of three mins makes it a medal with
                       classes: [3rd, 2nd, 1st]; a single number means it has just one class.
              most     { stat: max }: every one must not be exceeded (e.g. deaths: 0)
              top      true: you must have the highest score in the battle (ties count)
              end      true: only awarded when the battle ends (anything with most or top is, automatically)
              shape    'disc' | 'star' | 'cross' | 'shield': the medal's form
              stripes  the ribbon it hangs from
              desc     how to earn it; {n} is the class's number */
(function (root) {
'use strict';

// emblems a ribbon can carry (the client has a drawing for each)
const DEVICES = ['shell', 'bounce', 'ric', 'cross', 'gear', 'track', 'flame', 'burst', 'assist', 'eye', 'flag', 'ring', 'shield', 'dagger', 'wall', 'atgun'];

const RIBBONS = {
  pen:     { name: 'Penetration',     stripes: ['#7a1c14', '#c8a24a', '#7a1c14'],              device: 'shell',  order: 10 },
  bounce:  { name: 'Non-Penetration', stripes: ['#4b4f52', '#9aa0a3', '#4b4f52'],              device: 'bounce', order: 11 },
  ric:     { name: 'Ricochet',        stripes: ['#3f4a55', '#c9d3da', '#7d8b96'],              device: 'ric',    order: 12 },
  kill:    { name: 'Destroyed',       stripes: ['#1b1b1b', '#e8e0c0', '#a3241a', '#e8e0c0'],    device: 'cross',  order: 0 },
  assist:  { name: 'Assist',          stripes: ['#2c3d5a', '#d6cca3', '#2c3d5a'],              device: 'assist', order: 1 },
  crit:    { name: 'Engine Disabled', stripes: ['#3d3324', '#b98d3a', '#3d3324'],              device: 'gear',   order: 20 },
  track:   { name: 'Immobilized',     stripes: ['#2f3a2a', '#8c9a66', '#2f3a2a'],              device: 'track',  order: 21 },
  fire:    { name: 'Set on Fire',     stripes: ['#5a1a0e', '#e0702a', '#f2c84a'],              device: 'flame',  order: 22 },
  ammo:    { name: 'Ammo Rack',       stripes: ['#43160f', '#f2c84a', '#43160f', '#d24a2a'],    device: 'burst',  order: 23 },
  spot:    { name: 'Spotted',         stripes: ['#1f3b3a', '#7fc1b6', '#1f3b3a'],              device: 'eye',    order: 30 },
  capture: { name: 'Captured',        stripes: ['#3b4a1e', '#e8e0c0', '#6e8a2e'],              device: 'flag',   order: 31 },
  neutral: { name: 'Neutralized',     stripes: ['#4a4a3a', '#e8e0c0', '#8a8a6a'],              device: 'ring',   order: 32 },
  defend:  { name: 'Defended',        stripes: ['#1e2f4a', '#e8e0c0', '#3a5a8a'],              device: 'shield', order: 33 },
  raid:    { name: 'Raider',          stripes: ['#4a1e2f', '#e8e0c0', '#8a3a5a'],              device: 'dagger', order: 34 },
  built:   { name: 'Gun Emplaced',    stripes: ['#3d3a2a', '#c8a24a', '#5c5a3a'],              device: 'atgun',  order: 35 },
  blocked: { name: 'Armour Held',     stripes: ['#3a3a3a', '#b0b0a0', '#6a6a60', '#d8d8c8'],    device: 'wall',   order: 40 },
};

// Battle stats the server keeps per player besides the ribbon counts (which are stats too, by ribbon id).
const STATS = {
  kills: 'enemies destroyed',
  deaths: 'times knocked out',
  heavy: 'heavy tanks, heavy tank destroyers and assault guns destroyed',
  giant: 'heavies destroyed while in a light tank',
  multi: 'most kills within MULTI_WINDOW seconds of each other',
  streak: 'most kills in one life',
  first: '1 if you made the battle\'s first kill',
  parts: 'enemy components destroyed (tracks, engine, fuel tank, ammo rack)',
  score: 'score this battle',
};
const MULTI_WINDOW = 8;   // seconds

// Thresholds calibrated on bot battles (Elbe, ~20 min): 3rd class ~ the top 20-30% of a battle, 2nd ~ the top 10%,
// 1st only for a standout game.
const CLASS_NAMES = ['3rd Class', '2nd Class', '1st Class'];
const MEDALS = {
  marksman:  { name: 'Marksman',          shape: 'star',   stripes: ['#7a1c14', '#e8e0c0', '#7a1c14'], need: { kills: [6, 10, 15] },
               desc: 'Destroy {n} enemy vehicles in one battle.' },
  rampage:   { name: 'Iron Fist',         shape: 'cross',  stripes: ['#1b1b1b', '#e8e0c0', '#1b1b1b'], need: { streak: [5, 8, 12] },
               desc: 'Destroy {n} enemy vehicles without being knocked out.' },
  lightning: { name: 'Lightning Strike',  shape: 'star',   stripes: ['#2c3d5a', '#f2c84a', '#2c3d5a'], need: { multi: [2, 3, 4] },
               desc: 'Destroy {n} enemy vehicles within 8 seconds of each other.' },
  hunter:    { name: 'Heavy Hunter',      shape: 'disc',   stripes: ['#43160f', '#c8a24a', '#43160f'], need: { heavy: [3, 5, 7] },
               desc: 'Destroy {n} heavy tanks, heavy tank destroyers or assault guns.' },
  underdog:  { name: 'Giant Slayer',      shape: 'disc',   stripes: ['#3b4a1e', '#f2c84a', '#3b4a1e'], need: { giant: 1 },
               desc: 'Destroy a heavy while driving a light tank.' },
  crippler:  { name: 'Crippler',          shape: 'cross',  stripes: ['#3d3324', '#b98d3a', '#3d3324'], need: { parts: [25, 40, 60] },
               desc: 'Destroy {n} enemy components.' },
  firebrand: { name: 'Firebrand',         shape: 'disc',   stripes: ['#5a1a0e', '#e0702a', '#5a1a0e'], need: { fire: [5, 8, 12] },
               desc: 'Set {n} enemy vehicles on fire.' },
  wall:      { name: 'Steel Wall',        shape: 'shield', stripes: ['#3a3a3a', '#d8d8c8', '#3a3a3a'], need: { blocked: [30, 60, 100] },
               desc: 'Let {n} enemy shells glance off or fail to penetrate your armour.' },
  spearhead: { name: 'Spearhead',         shape: 'shield', stripes: ['#3b4a1e', '#e8e0c0', '#3b4a1e'], need: { capture: [3, 4, 6] },
               desc: 'Help capture {n} objectives.' },
  bulwark:   { name: 'Bulwark',           shape: 'shield', stripes: ['#1e2f4a', '#e8e0c0', '#1e2f4a'], need: { defend: [5, 8, 12] },
               desc: 'Destroy {n} enemies from inside an objective your side holds.' },
  raider:    { name: 'Raider',            shape: 'cross',  stripes: ['#4a1e2f', '#e8e0c0', '#4a1e2f'], need: { raid: [2, 3, 5] },
               desc: 'Destroy {n} enemies from inside an objective the enemy holds.' },
  scout:     { name: 'Eyes Forward',      shape: 'disc',   stripes: ['#1f3b3a', '#7fc1b6', '#1f3b3a'], need: { spot: [3, 6, 10] },
               desc: 'Spot {n} enemy vehicles for your side.' },
  sapper:    { name: 'Sapper',            shape: 'cross',  stripes: ['#3d3a2a', '#c8a24a', '#3d3a2a'], need: { built: [3, 6, 10] },
               desc: 'Emplace {n} anti-tank guns from a support truck.' },
  first:     { name: 'First Blood',       shape: 'star',   stripes: ['#a3241a', '#1b1b1b', '#a3241a'], need: { first: 1 },
               desc: 'Make the first kill of the battle.' },
  unbroken:  { name: 'Unbroken',          shape: 'cross',  stripes: ['#2f3a2a', '#c8a24a', '#2f3a2a'], need: { kills: 3 }, most: { deaths: 0 },
               desc: 'Destroy 3 enemies and finish the battle without being knocked out.' },
  hero:      { name: 'Hero of the Battle', shape: 'star',  stripes: ['#a3241a', '#f2c84a', '#a3241a'], need: { score: 1500 }, top: true,
               desc: 'Finish with the highest score in the battle (at least 1500).' },
};

// how many classes a medal has (the longest list in its need; 1 if none is a list)
const medalTiers = id => {
  const m = typeof id === 'string' ? MEDALS[id] : id;
  return m ? Math.max(1, ...Object.values(m.need || {}).map(v => (Array.isArray(v) ? v.length : 1))) : 1;
};
// Class earned (1 = 3rd .. 3 = 1st; a medal with one class gives 1), or 0. ctx: { end, topScore }.
function medalTier(m, stats, ctx = {}) {
  if ((m.end || m.most || m.top) && !ctx.end) return 0;
  for (const [k, max] of Object.entries(m.most || {})) if ((stats[k] || 0) > max) return 0;
  if (m.top && !((stats.score || 0) > 0 && (stats.score || 0) >= (ctx.topScore || 0))) return 0;
  const need = Object.entries(m.need || {}), at = (v, i) => (Array.isArray(v) ? v[i] : v);
  let got = 0;
  for (let i = 0; i < medalTiers(m); i++) {
    if (!need.every(([k, v]) => (stats[k] || 0) >= at(v, i))) break;
    got = i + 1;
  }
  return got;
}
// "Marksman, 2nd Class"; a one-class medal is just its name
function medalTitle(id, tier) {
  const m = MEDALS[id], n = medalTiers(id);
  return !m ? id : n > 1 ? `${m.name}, ${CLASS_NAMES[3 - n + tier - 1] || ''}` : m.name;
}
// how to earn that class, with its number filled in for {n}
function medalDesc(id, tier) {
  const m = MEDALS[id]; if (!m) return '';
  const v = Object.values(m.need || {})[0];
  return m.desc.replace('{n}', Array.isArray(v) ? v[Math.max(0, tier - 1)] : v);
}

const api = { RIBBONS, MEDALS, STATS, DEVICES, MULTI_WINDOW, CLASS_NAMES, medalTier, medalTitle, medalDesc, medalTiers };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.ZAWARDS = api;
})(typeof self !== 'undefined' ? self : this);
