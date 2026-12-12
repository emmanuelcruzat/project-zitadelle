/* ZITADELLE — authoritative game simulation (server side). */
'use strict';
const Z = require('../shared/shared.js');
const {
  TAU, rand, pick, clamp, lerp, angDiff, turnToward,
  WORLD, CENTER, REARS, TEAM_SIZE, enemyOf, viewSize, bldCollide, bldHit, bldLine,
  CLASSES, CLASS_IDS, START_CLASS, OB, OB_TYPES, TEAM_IDS, KINDS,
  RANKS, rankForScore, ATTACKER, DEFENDER, CAP_R, CAP_POINTS, GOALS, LINES, CAP_TIME, ROUND_END, BATTLE_TIME, CAP_BONUS, HOLD, RANGE, TICKETS, TICKET_DRAIN, CATS, RESERVES,
  RELOAD_MULT, DMG_MULT, TRAVERSE_MULT, HULL_TRAVERSE_MULT, SPEED_PER_KPH, SPEED_MULT, UNITS_PER_M, CASEMATE_ARC, WATER, OPEN_LINES, WOODS, HEDGES,
  SIDE_NATIONS, LINE_NATIONS, LINE_GROUPS, setLineGroups, nationsAt, rearTeam, sideName, classOk, startClass,
} = Z;
// armour / penetration data lives in its own file, keyed by vehicle id
const ARMOR = require('../shared/armor.js');
// ribbons and medals: what they are and how medals are graded (stats are counted here)
const AWARDS = require('../shared/awards.js');
// time of day and weather: the odds (default, then the map's front's, then the map's own) and what they do to sight
const COND = require('../shared/conditions.js');
const SUPPORT = require('../shared/support.js');
const CMD = require('../shared/command.js');
const { FRONTS } = require('../shared/fronts.js');
const { createPlatoons } = require('./platoons.js');
const COND_ODDS = (() => {
  const f = (FRONTS.find(q => q.id === Z.MAP.front) || {}).conditions || {}, m = Z.MAP.conditions || {};
  return { time: Object.assign({}, f.time, m.time), weather: Object.assign({}, f.weather, m.weather) };
})();
// this battle's conditions: the test range is always clear day; force ({ t, w }, either optional: the /map and
// /next test commands), else ZITADELLE_TIME / ZITADELLE_WEATHER, force one (testing)
function pickConditions(force) {
  if (RANGE) return { t: 'day', w: 'clear' };
  const c = COND.pickConditions(COND_ODDS);
  const ft = (force && force.t) || process.env.ZITADELLE_TIME, fw = (force && force.w) || process.env.ZITADELLE_WEATHER;
  if (ft && COND.TIMES[ft]) c.t = ft;
  if (fw && COND.WEATHER[fw]) c.w = fw;
  return c;
}
// Armour model. A round that reaches a hull face either:
//   ricochets   impact more than RICOCHET_DEG from the plate's normal (unless it overmatches) -> no damage,
//               it skips off and keeps flying
//   penetrates  penetration (±PEN_SPREAD) >= plate thickness / cos(impact angle)          -> full damage
//   bounces     otherwise                                                                 -> NONPEN_DMG of its damage
// Overmatch: a round more than OVERMATCH times the plate's thickness in calibre never ricochets.
// Rockets (shaped charges) never ricochet.
const RICOCHET_DEG = 70, OVERMATCH = 3, PEN_SPREAD = 0.1, NONPEN_DMG = 0;
// APCR rounds: more penetration (APCR_PEN in armor.js) but this much of AP's damage
const APCR_DMG = 0.75;
{
  const missing = CLASS_IDS.filter(id => CLASSES[id].enabled && !ARMOR.armorOf(id));
  if (missing.length) console.warn('armor.js has no entry for playable vehicles:', missing.join(', '));
}

// bot names, per nation; the prefix is a rank from RANKS (shown as an insignia)
const BOT_NAMES = {
  de: ['Lt. Brandt', 'Fw. Kraus', 'Uffz. Vogel', 'Hptm. Lange', 'Ogfr. Becker', 'Lt. Hartmann', 'Fw. Seidel',
       'Uffz. Roth', 'Oblt. Keller', 'Gfr. Winter', 'Fw. Engel', 'Lt. Kuhn', 'Uffz. Busch', 'Fw. Albrecht'],
  su: ['Lt. Petrov', 'Sgt. Ivanova', 'Kpt. Sokolov', 'Lt. Orlov', 'Sgt. Morozov', 'Lt. Volkova', 'Sgt. Pavlov',
       'Kpt. Belov', 'Sgt. Kuznetsov', 'Lt. Lebedev', 'Sgt. Popova', 'Kpt. Egorov', 'Lt. Fedorov', 'Sgt. Gromov'],
  us: ['Sgt. Miller', 'Cpl. Walsh', '2nd Lt. Hayes', 'S/Sgt. Kowalski', 'Sgt. Ramirez', '1st Lt. Porter', 'Cpl. Dunn',
       'Capt. Whitaker', 'Sgt. Brennan', 'Pfc. Novak', 'S/Sgt. Jensen', 'Cpl. Russo', 'Sgt. Becker', '2nd Lt. Grady'],
  gb: ['Sgt. Hollis', 'Cpl. Pryce', 'Lt. Ashworth', 'S/Sgt. MacLeod', 'Sgt. Dawson', 'Capt. Fairfax', 'L/Cpl. Bain',
       'Cpl. Thornton', '2nd Lt. Ellery', 'Sgt. Pickering', 'Cpl. Rhodes', 'Lt. Carver', 'Sgt. Whitlock', 'L/Cpl. Venn'],
};
// The old diep-style pickups (crates, fuel drums, supply depots, pillbox) are switched off: the villages are the only cover.
const OB_CAP = { crate: 0, drum: 0, depot: 0, bunker: 0 };

const r1 = v => Math.round(v * 10) / 10;
const r2 = v => Math.round(v * 100) / 100;
const r3 = v => Math.round(v * 1000) / 1000;
// a requested vehicle is only valid for its own side
// a requested vehicle must be one its side can field where it deploys (sp: spawn code, null: anywhere)
const validClass = (id, team, sp) => (classOk(id, team, sp) ? id : startClass(team, sp));
// score awards
// kill: Armor Destroyed; assist: Armor Destroyed Assist (dealt >= ASSIST_SHARE of the tank's health in the
// last ASSIST_WINDOW s); damage: Armor Damaged, paid in DAMAGE_STEP chunks, worth this much per whole tank's health
const SCORE = { assist: 50, damage: 60, capture: 150, neutral: 50, raid: 50, defend: 50,
  partHit: 10,                                                      // a hit that damages a component
  partKill: { tracks: 40, engine: 50, ammo: 60, fuel: 40 } };       // destroying one
// a kill is worth more the bigger the vehicle destroyed (by reserve category, see CATS)
// bots against built anti-tank guns: a gun that shoots at a bot is answered with the main gun for GUN_REPLY_TIME
// seconds; enemy bots within GUN_FLASH_SEEN of a firing gun see the flash, and GUN_HUNT_CHANCE of them go looking for
// it (when they have nothing else to fight) until GUN_HUNT_TIME seconds after its last shot
const GUN_REPLY_TIME = 8, GUN_FLASH_SEEN = 1400, GUN_HUNT_CHANCE = 0.5, GUN_HUNT_TIME = 20;
const KILL_SCORE = { lt: 70, mt: 100, ht: 150, td: 100, htd: 150, ag: 150, sv: 60 };
const killScore = c => (CATS[c.cat] && KILL_SCORE[CATS[c.cat].key]) || 100;
// MGs of this calibre (mm) and up are heavy MGs (DShK, M2 .50): bigger rounds, drawn as heavier tracers
const HMG_CAL = 12;
// destroying a component earns this ribbon
const PART_RIBBON = { tracks: 'track', engine: 'crit', fuel: 'fire', ammo: 'ammo' };
const SPOT_RIBBON_R = 160, SPOT_RIBBON_EVERY = 15;   // a mark this close to an enemy, at most once per enemy this often
const ASSIST_SHARE = 0.15, ASSIST_WINDOW = 30, DAMAGE_STEP = 0.1;

function createGame(opts = {}) {
  let nextId = 1;
  let time = 0;
  const tanks = [], obstacles = [], bullets = [];
  const lobs = [];   // mortar bombs in the air: they fly over everything and burst where they were aimed
  const fuzes = [];  // bombs lying where they landed, their fuzes burning (a strike's fuze): { x, y, at, E, team, owner }
  // the commander (shared/command.js): each side's stockpile, its commander (a Tank, kept while knocked out),
  // when it may next order each strike, and the strikes on their way
  const COMMAND_ON = CMD.COMMAND.enabled && !RANGE;
  const stock = {}, cmdr = {}, strikeCool = {}, strikes = [];
  const gain = {};     // supplies a second each side's stockpile is filling by (its income, capture points and supply nodes)
  const lights = [];   // flares burning over the field (a 'flare' strike): { x, y, r, end, burn, team }
  // is (x, y) lit by a flare? Anything there is seen as on a clear day
  const litAt = (x, y) => lights.some(l => time < l.end && Math.hypot(x - l.x, y - l.y) < l.r);
  // how much further than usual something at e can be seen from in the dark (its headlights, or a flare over it)
  const seenFar = e => (e.lights || (lights.length && litAt(e.x, e.y))) ? COND.sightOf(cond) : 1;
  // the stockpile's start and cap: dev mode has its own (COMMAND devStart, devCap)
  const CMD_START = opts.dev && CMD.COMMAND.devStart != null ? CMD.COMMAND.devStart : CMD.COMMAND.start;
  const CMD_CAP = opts.dev && CMD.COMMAND.devCap != null ? CMD.COMMAND.devCap : CMD.COMMAND.cap;
  // side s's cap: CMD_CAP, plus each of its standing supply nodes' capacity (support.js WORKS)
  const capOf = s => CMD_CAP + obstacles.reduce((m, o) => m + (!o.dead && o.team === s && o.W && o.grow >= 1 && o.W.capacity ? o.W.capacity : 0), 0);
  // add n to side s's stockpile, up to its cap (one over the cap, from a node that's gone, is kept but doesn't grow)
  const fillStock = (s, n) => { stock[s] = Math.max(stock[s], Math.min(capOf(s), stock[s] + n)); };
  function resetCommand() {
    for (const s of TEAM_IDS) { stock[s] = CMD_START; strikeCool[s] = {}; gain[s] = 0; if (!(s in cmdr)) cmdr[s] = null; }
    strikes.length = 0; lights.length = 0;
  }
  resetCommand();
  const obCount = { crate: 0, drum: 0, depot: 0, bunker: 0 };

  // attack-line state
  // prog runs from -1 (Allies) to +1 (Axis); owner flips at ±1 and is lost when prog crosses 0.
  const points = CAP_POINTS.map((p, i) => ({ i, id: p.id, name: p.name, x: p.x, y: p.y, r: p.r, capScale: p.capScale, line: p.line, k: p.k,
    prev: p.prev, next: p.next, prog: 0, owner: null, contested: false, active: false, canAtt: false, canDef: false, nd: 0, ns: 0 }));
  const sgn = team => (team === 'axis' ? 1 : -1);
  const lineDead = Object.fromEntries(LINES.map(L => [L, false]));
  // Each battle only some lines may be open (the map's OPEN_LINES, [min, max]). A closed line is out of the
  // battle: its points are neutral and locked, its rear is unavailable, and it counts as defeated. A goal
  // whose lines are all closed is out of the battle too; the attacker only has to take the open goals.
  const lineClosed = Object.fromEntries(LINES.map(L => [L, false]));
  function pickOpenLines() {
    if (opts.lines) {   // the operation says which (server/campaign.js)
      for (const L of LINES) lineClosed[L] = !opts.lines.includes(L);
      dealLineGroups(opts.lines.slice().sort(() => Math.random() - 0.5));
      return;
    }
    const [lo, hi] = OPEN_LINES, n = clamp(lo + Math.floor(Math.random() * (hi - lo + 1)), 1, LINES.length);
    const order = LINES.slice();
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (const L of LINES) lineClosed[L] = !order.slice(0, n).includes(L);
    dealLineGroups(order.slice(0, n));
  }
  // which of the map's nation groups (Z.LINE_GROUPS) attacks down each line this battle: every group on at least one
  // open line (as far as there are enough), the rest of the lines any group; lineGroup[i] for LINES' order
  let lineGroup = LINES.map(() => 0);
  function dealLineGroups(open) {
    if (!LINE_GROUPS) return;
    const G = LINE_GROUPS.length, by = {};
    const gs = [...Array(G).keys()];
    for (let i = gs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [gs[i], gs[j]] = [gs[j], gs[i]]; }
    open.forEach((L, k) => { by[L] = k < G ? gs[k] : Math.floor(Math.random() * G); });          // (open is shuffled)
    for (const L of LINES) if (by[L] == null) by[L] = Math.floor(Math.random() * G);
    lineGroup = LINES.map(L => by[L]);
    setLineGroups(lineGroup);
  }
  const goalOpen = i => points[i].prev.some(j => !lineClosed[points[j].line]);
  // Reserve pools. The attacker has one per open attack line (its RESERVES split evenly); a defeated line's
  // pool is lost with it. The defender has a single pool.
  let reserves = null;
  let deployed = { axis: 0, allies: 0 };   // vehicles each side has sent in this battle (the end screen's team stats)
  function resetReserves() {
    reserves = {}; deployed = { axis: 0, allies: 0 };
    for (const team of ['axis', 'allies']) {
      reserves[team] = RANGE ? { all: RESERVES[team].map(() => 999) }   // the range: unlimited
        : team === ATTACKER && !HOLD
        ? Object.fromEntries(LINES.map(L => [L, RESERVES[team].map(n => (lineClosed[L] ? 0 : Math.floor(n / LINES.filter(l => !lineClosed[l]).length)))]))
        : { all: RESERVES[team].slice() };
    }
  }
  const poolSum = a => a.reduce((x, y) => x + y, 0);
  const livePools = team => Object.entries(reserves[team]).filter(([L]) => L === 'all' || !lineDead[L]).map(([, a]) => a);
  const reserveTotal = team => CATS.map((_, k) => livePools(team).reduce((n, a) => n + a[k], 0));
  // which pool a deployment at spawn code sp draws from (attacker: the line it's on; O1 or no spawn
  // given: the surviving line with the most left). Null when there's nothing to draw from.
  function poolLine(team, sp) {
    if (reserves[team].all) return 'all';
    let L = sp != null && sp >= 0 ? points[sp].line : sp != null && sp < 0 && REARS[-1 - sp] ? REARS[-1 - sp].line : null;
    if (L && !lineDead[L]) return L;
    const live = LINES.filter(l => !lineDead[l]).sort((a, b) => poolSum(reserves[team][b]) - poolSum(reserves[team][a]));
    return live[0] || null;
  }
  const poolFor = (team, sp) => { const L = poolLine(team, sp); return L ? reserves[team][L] : null; };
  let phase = 'play', phaseEnd = 0, winner = null, winWhy = 0, battleEnd = BATTLE_TIME;   // winWhy 1 = time ran out, 2 = lost sudden death
  // points the attacker has taken this battle (each earns CAP_BONUS once), and whether it's sudden death
  const taken = new Set();
  let suddenDeath = false;
  let firstKill = false;      // someone has made this battle's first kill (First Blood)
  let cond = pickConditions(opts.cond); // this battle's time of day and weather { t, w } (shared/conditions.js)
  // capture and hold: each side's tickets
  const tickets = { axis: TICKETS, allies: TICKETS };
  // the next battle's map, { id, name }: chosen when a battle ends (opts.pickNext), so the break can announce it.
  // If it's another map, the server rebuilds the game on it when the break is over (opts.onSwitch).
  let nextMap = null, switching = false;
  // Who may fight for each point: the attacker next to a point it holds (working up from X5), the defender
  // next to one it holds (working down from O1). Each side can always retake its own starting points.
  function updateAccess() {
    if (HOLD || RANGE) { for (const p of points) { p.canAtt = p.canDef = true; p.active = true; } return; }
    for (const p of points) {
      if (p.line && lineDead[p.line]) { p.canAtt = p.canDef = false; }
      else {
        p.canAtt = p.owner !== ATTACKER && (p.prev.length === 0 ||
          p.prev.some(j => points[j].owner === ATTACKER && !(points[j].line && lineDead[points[j].line])));
        p.canDef = p.owner !== DEFENDER && (p.next < 0 || points[p.next].owner === DEFENDER);
      }
      p.active = p.canAtt || p.canDef;
    }
  }
  function resetPoints() {
    taken.clear(); suddenDeath = false;
    pickOpenLines();
    for (const L of LINES) lineDead[L] = lineClosed[L];
    for (const p of points) {
      p.owner = HOLD ? null : p.line && lineClosed[p.line] ? null : p.line && p.k === 0 ? ATTACKER : !p.line ? DEFENDER : null;
      p.prog = p.owner ? sgn(p.owner) : 0; p.contested = false;
    }
    tickets.axis = tickets.allies = TICKETS;
    for (const p of points) if (p.owner === ATTACKER) taken.add(p.i);   // where the attacker starts doesn't count
    resetReserves();
    updateAccess();
  }
  const reserveLeft = team => poolSum(reserveTotal(team));
  const rearSide = r => rearTeam(r, r.goal >= 0 ? points[r.goal].owner : null);   // (an objective's rear: whoever holds it)
  const rearOk = (k, team) => { const r = REARS[k]; return !!r && rearSide(r) === team && !(r.line && lineDead[r.line]); };
  const rearsOf = team => REARS.map((r, k) => k).filter(k => rearOk(k, team));
  // Logistics load (costs and limit in armor.js), stored as the time it drains to zero. Players keep it on
  // their connection so leaving and rejoining doesn't clear it; bots keep it on the tank.
  const logiHolder = t => t.client || t;
  const logiLoad = t => Math.max(0, (logiHolder(t).logiEnd || 0) - time);
  const logiWait = (t, id) => Math.max(0, logiLoad(t) + ARMOR.logiOf(id) - ARMOR.LOGI_LIMIT);   // seconds until id fits
  // Spotting: light tanks scout, marking enemies they see. Human teammates get the marker; allied bots can
  // engage a marked enemy out to SPOT_REACH times their own sight for SPOT_TIME seconds.
  const SPOT_TIME = 8, SPOT_REACH = 1.3, SCOUT_MARK_EVERY = 2.5;
  const spotted = { axis: new Map(), allies: new Map() };          // enemy tank -> time the mark runs out
  const isSpotted = (team, e) => (spotted[team].get(e) || 0) > time;
  const isScout = c => !!CATS[c.cat] && CATS[c.cat].key === 'lt';
  resetPoints();
  let bunkerRespawn = 0;
  let events = [];        // positional/global events since the last snapshot
  const clients = new Set();

  // ---------- events ----------
  const ev = e => { events.push(e); };
  const pev = (t, e) => { if (t && t.client) t.client.pending.push(e); };
  // platoons (server/platoons.js, shared/platoons.js): every vehicle's platoon, its leader, orders and strike requests
  const platoons = createPlatoons({
    tanks, points, now: () => time, playing: () => phase === 'play',
    commander: team => (COMMAND_ON && cmdr[team] && cmdr[team].client ? cmdr[team] : null),
    say: (t, text, d) => pev(t, { e: 'm', text, d }),
    attackLines: team => (team === ATTACKER && !HOLD ? LINES.filter(L => !lineDead[L] && !lineClosed[L]) : []),
    lineNations: L => LINE_NATIONS[L] || [],
    groupOf: (team, n) => (team === ATTACKER && LINE_GROUPS ? LINE_GROUPS.findIndex(g => g.includes(n)) : 0),
  });

  // =====================================================================
  // Tank
  // =====================================================================
  class Tank {
    constructor(team, name, client) {
      this.id = nextId++; this.kind = 'tank';
      this.team = team; this.name = name;
      this.client = client || null; this.isBot = !client;
      this.input = { th: 0, rot: 0, ax: 0, ay: 0, fire: false, mg: false };
      this.clsId = startClass(team, null);
      this.resetStats();
      this.reset();
    }
    reset(spawn) {
      this.clsId = validClass(this.clsId, this.team, spawn);
      this.cls = CLASSES[this.clsId];
      this.alive = true;
      this.spawnTime = time; this.hp = undefined; this.maxHp = 0;
      this.recalc();
      this.hp = this.maxHp;
      this.placeAt(spawn);
      this.input.fire = this.input.fire2 = this.input.mg = false; this.input.th = this.input.rot = 0;
      this.initGuns();
      this.lastHit = -99; this.ai = null;
      this.resetParts();
      this.dmgBy = new Map();   // enemy tank -> { amt: damage dealt this life, pend: not yet paid out, t: last hit }
      this.lifeKills = 0;
    }
    // ---- ribbons and medals (shared/awards.js) ----
    // a fresh battle (or side): score, battle stats, ribbon counts and medals all start over
    resetStats() {
      this.score = this.kills = this.deaths = 0;
      this.stats = {};            // stat or ribbon id -> count (AWARDS.STATS, AWARDS.RIBBONS)
      this.medals = {};           // medal id -> class earned so far
      this.killTimes = []; this.lifeKills = 0; this.spotSeen = new Map();
    }
    ribbon(id) {
      if (!id || !AWARDS.RIBBONS[id] || phase !== 'play') return;
      this.stats[id] = (this.stats[id] || 0) + 1;
      if (this.client) pev(this, { e: 'rb', r: id });
      this.checkMedals();
    }
    statView() { return Object.assign({}, this.stats, { score: this.score, kills: this.kills, deaths: this.deaths }); }
    // newly earned medals (or a higher class) are announced as they come; end: also the ones only the end decides
    checkMedals(end, topScore) {
      if (!this.client) return;
      const st = this.statView(), ctx = { end: !!end, topScore };
      for (const id in AWARDS.MEDALS) {
        const k = AWARDS.medalTier(AWARDS.MEDALS[id], st, ctx);
        if (k > (this.medals[id] || 0)) { this.medals[id] = k; if (!end) pev(this, { e: 'md', m: id, k }); }
      }
    }
    // spawn code: >= 0 = inside that held capture point, -1-k = rear assembly area k, null = any live rear
    placeAt(spawn) {
      const p = spawn != null && spawn >= 0 ? points[spawn] : null;
      let rk = spawn != null && spawn < 0 ? -1 - spawn : -1;
      if (!p && !rearOk(rk, this.team)) {
        // no rear given: one of the side's live rears where this vehicle's nation fights (Elbe: its own line's)
        const ok = rearsOf(this.team), mine = this.cls ? ok.filter(k => nationsAt(this.team, -1 - k).includes(this.cls.faction)) : ok;
        rk = mine.length ? pick(mine) : ok.length ? pick(ok) : REARS.findIndex(r => rearSide(r) === this.team || r.team === this.team);
      }
      const hq = this.spawnHq;   // deploying at a forward HQ: round it, clear of it and anything else built there
      const c = hq || p || REARS[rk], spread = hq ? hq.W.spread : p ? p.r * 0.6 : 320;
      for (let i = 0; i < 30; i++) {
        const a = rand(0, TAU), d = hq ? hq.r + this.r + 10 + Math.random() * spread : Math.sqrt(Math.random()) * spread;
        this.x = clamp(c.x + Math.cos(a) * d, 60, WORLD - 60); this.y = clamp(c.y + Math.sin(a) * d, 60, WORLD - 60);
        if (!bldHit(this.x, this.y, this.r + 12) && !(hq && (WATER.hit(this.x, this.y, this.r + 6)
          || obstacles.some(o => !o.dead && !o.T.ghost && Math.hypot(o.x - this.x, o.y - this.y) < o.r + this.r + 6)))) break;
      }
      this.vx = this.vy = 0; this.invuln = 3; this.lights = false;
      this.supply = this.cls.support ? SUPPORT.carryOf(this.clsId) : 0; this.build = null;   // support trucks: supplies carried
      this.hullA = Math.atan2(CENTER - this.y, CENTER - this.x); this.turA = this.hullA; this.gunRel = 0;
    }
    gunReload(i) {
      const g = this.cls.guns[i];
      return this.reloadT * g.reload * RELOAD_MULT[g.kind];
    }
    // components (armor.js COMPONENTS): full health, all working
    resetParts() {
      this.kitAt = 0;                                       // a fresh vehicle has its repair kit ready
      this.parts = {};
      for (const k of ARMOR.COMPONENT_IDS) { const max = this.maxHp * ARMOR.COMPONENTS[k].hp; this.parts[k] = { hp: max, max, down: 0, side: 1, fxT: 0 }; }
    }
    // Repair kit: every component back to full and working, then the kit cools down. Returns whether it was used
    // (not if it's still cooling down, or if nothing needs fixing).
    useKit() {
      if (!ARMOR.REPAIR_KIT.enabled || !this.alive || time < (this.kitAt || 0)) return false;
      const ks = ARMOR.COMPONENT_IDS.filter(k => !ARMOR.COMPONENTS[k].disabled && (this.parts[k].down > 0 || this.parts[k].hp < this.parts[k].max * 0.999));
      if (!ks.length) return false;
      for (const k of ks) { const p = this.parts[k]; p.down = 0; p.hp = p.max; p.fxT = 0; }
      this.kitAt = time + ARMOR.REPAIR_KIT.cooldown;
      pev(this, { e: 'kit' });
      pev(this, { e: 't', x: r1(this.x), y: r1(this.y - 30), text: 'REPAIRED', c: '#9fe0a0', s: 16 });
      return true;
    }
    // what others see of its components: for a few seconds after one goes, 1 fuel tank burning (+4 on the
    // right-hand side) and 2 ammo cooking off (+8 out of the right-hand side); 16 engine smoking, for as long
    // as it's knocked out
    partsFx() {
      const p = this.parts;
      return (p.fuel.fxT > 0 ? 1 | (p.fuel.side > 0 ? 4 : 0) : 0) | (p.ammo.fxT > 0 ? 2 | (p.ammo.side > 0 ? 8 : 0) : 0)
        | (p.engine.down > 0 ? 16 : 0);
    }
    initGuns() {
      this.cds = this.cls.guns.map(() => 0);
      // no ammo limits: AP is always available, APCR whenever the gun had it at all
      this.ammoAP = Infinity; this.ammoAPCR = ARMOR.ammoOf(this.clsId).apcr > 0 ? Infinity : 0;
      if (this.ammoSel !== 'apcr' || !this.ammoAPCR) this.ammoSel = 'ap';
      this.ammoNext = this.ammoSel;
      this.ammo = this.cls.guns.map(g => g.clip);          // rounds left in the magazine (magazine guns)
      this.magLoad = this.cls.guns.map(() => false);       // true while changing magazines
      this.wasFiringGrp = [false, false];
      // secondary MGs: angle relative to their frame (so they ride with hull/turret), cooldown, can-bear flag
      const mgs = this.cls.mgs || [];
      this.mgRel = mgs.map(m => m.b); this.mgCd = mgs.map(() => 0); this.mgBear = mgs.map(() => false);
      this.mgAmmo = mgs.map(m => m.clip); this.mgMag = mgs.map(() => 0);   // rounds left; seconds left changing belts
    }
    // Every vehicle fights with fixed stats; the differences come purely from its class definition.
    recalc() {
      const c = this.cls;
      const ratio = this.maxHp ? this.hp / this.maxHp : 1;
      this.r = 24 * c.size;
      // the hull rectangle used for shell hits (the circle r is still used for movement and collisions)
      this.hl = c.hull[0] * this.r / 2; this.hw = c.hull[1] * this.r / 2; this.rb = Math.hypot(this.hl, this.hw);
      this.maxHp = 100 * c.hp;
      if (this.hp !== undefined) this.hp = ratio * this.maxHp;
      this.regen = this.maxHp * 0.012;
      this.bodyDps = 60 * c.ram;
      // Heavy, sluggish drivetrains: lower top speed, slow acceleration, slow pivot.
      this.speed = c.kph * SPEED_PER_KPH * SPEED_MULT;                // world units/s (armor.js kph is km/h)
      const wheeled = c.style === 'halftrack' || c.style === 'truck';
      this.accel = 1.15 * (wheeled ? 1.3 : 1) / Math.pow(c.size, 1.5);
      this.hullTurn = c.hullTraverse * Math.PI / 180 * HULL_TRAVERSE_MULT;   // rad/s (armor.js hullTraverse is degrees/s)
      this.turnR = c.turnRadius * UNITS_PER_M;                       // wheels: tightest turn (armor.js turnRadius, metres)
      this.reloadT = 0.5;
      this.bSpd = 620;
      this.bDmg = 13;
      this.bPen = 13;
      this.fov = c.fov;
      this.mass = 3 * c.size * c.hp;
      this.resist = 9 * c.hp;
    }
    get rank() { return this.isBot ? this.botRank : rankForScore(this.score); }
    // combat award: score plus a line in the player's award list ("Armor Destroyed +100")
    award(label, n) {
      if (n <= 0) return;
      this.score += n;
      if (!this.client) return;
      pev(this, { e: 'aw', l: label, n });
      if (opts.onAward) opts.onAward(this.client, n);   // account XP
    }
    damage(amt, src, raw, quiet) {
      if (!this.alive || phase !== 'play' || (this.invuln > 0 && !raw)) return;
      const dealt = Math.min(amt, this.hp);
      this.hp -= amt; this.lastHit = time;
      pev(this, { e: 'sh', a: r1(amt * 0.25) });
      // where it came from, for the player's damage-direction indicator (not for crashes into your own side)
      if (!quiet && this.client && src && src !== this && src.x !== undefined && src.team !== this.team)
        pev(this, { e: 'dh', x: r1(src.x), y: r1(src.y), s: r2(clamp(amt / this.maxHp, 0, 1)) });
      // remember who did what to us, for damage and assist awards
      if (src && src.kind === 'tank' && src !== this && src.team !== this.team && dealt > 0) {
        let d = this.dmgBy.get(src);
        if (!d) { d = { amt: 0, pend: 0, t: 0 }; this.dmgBy.set(src, d); }
        d.amt += dealt; d.pend += dealt; d.t = time;
        if (this.hp > 0 && d.pend >= DAMAGE_STEP * this.maxHp) {
          src.award('Armor Damaged', Math.round(d.pend / this.maxHp * SCORE.damage));
          d.pend = 0;
        }
      }
      if (this.hp <= 0) killTank(this, src);
    }
    muzzle(i) {
      const c = this.cls, g = c.guns[i], r = this.r;
      if (g.mount === 'hull') {     // a sponson gun: pivots at (x, off) on the hull, laid gunRel off straight ahead
        const ch = Math.cos(this.hullA), sh = Math.sin(this.hullA), a = this.hullA + this.gunRel + g.ang;
        const px = this.x + ch * g.x * r - sh * g.off * r, py = this.y + sh * g.x * r + ch * g.off * r;
        return { x: px + Math.cos(a) * g.len * r, y: py + Math.sin(a) * g.len * r, a };
      }
      const cas = c.style === 'casemate';
      const px = (cas ? c.caseX : c.turretX) * r;
      const ox = this.x + Math.cos(this.hullA) * px, oy = this.y + Math.sin(this.hullA) * px;
      const a = this.turA + g.ang;
      const ca = Math.cos(a), sa = Math.sin(a);
      return { x: ox - sa * g.off * r + ca * g.len * r, y: oy + ca * g.off * r + sa * g.len * r, a };
    }
    // world position + frame angle of MG mount i (hull, turret, or casemate superstructure)
    mgMount(i) {
      const c = this.cls, m = c.mgs[i], r = this.r, cas = c.style === 'casemate';
      const onHull = m.f === 'hull';
      const px = onHull ? 0 : (cas ? c.caseX : c.turretX) * r;
      const fa = onHull || cas ? this.hullA : this.turA, ca = Math.cos(fa), sa = Math.sin(fa);
      return {
        x: this.x + Math.cos(this.hullA) * px + ca * m.x * r - sa * m.y * r,
        y: this.y + Math.sin(this.hullA) * px + sa * m.x * r + ca * m.y * r,
        fa,
      };
    }
    fireMg(i) {
      const m = this.cls.mgs[i], r = this.r, o = this.mgMount(i);
      const a = o.fa + this.mgRel[i], len = m.len * r;
      const mx = o.x + Math.cos(a) * len, my = o.y + Math.sin(a) * len;
      const moving = clamp(Math.hypot(this.vx, this.vy) / this.speed, 0, 1);
      const fa = a + (Math.random() - 0.5) * 2 * (m.spread + moving * 0.04);
      const spd = this.bSpd * m.spd;
      bullets.push({
        id: nextId++, x: mx, y: my, a: fa,
        vx: Math.cos(fa) * spd + this.vx * 0.2, vy: Math.sin(fa) * spd + this.vy * 0.2,
        r: (m.cal || 7.9) >= HMG_CAL ? 4.2 : 3, dmg: this.bDmg * m.dmg, hp: 8 * m.pen,   // heavy MG rounds are bigger (drawn heavier too)
        team: this.team, owner: this, life: 1.45 * m.range, kind: 'mg',
        pen: m.penMm || 8, cal: m.cal || 7.9, splash: 0, accel: 0, maxSpd: 0, hits: [],
      });
      this.invuln = 0;
      ev({ e: 'f', id: this.id, g: -1 - i, x: r1(mx), y: r1(my), a: r3(fa), k: KINDS.indexOf('mg'), b: 0, r: r1(r) });
    }
    // main gun shells (every barrel of it: a quad flak's four too) are counted; everything else (MGs, rockets) is unlimited
    usesAmmo(i) { return this.cls.guns[i].kind === 'shell' && !this.cls.guns[i].grp; }   // (the second gun: AP, unlimited)
    hasAmmo(i) { return !this.usesAmmo(i) || this.ammoAP + this.ammoAPCR > 0; }
    // take a round of the loaded type (the other one if it has run out); returns 'ap' | 'apcr' | null
    takeRound(i) {
      if (!this.usesAmmo(i)) return 'ap';
      const left = s => (s === 'apcr' ? this.ammoAPCR : this.ammoAP);
      const use = left(this.ammoSel) > 0 ? this.ammoSel : left(this.ammoSel === 'ap' ? 'apcr' : 'ap') > 0 ? (this.ammoSel === 'ap' ? 'apcr' : 'ap') : null;
      if (use === 'apcr') this.ammoAPCR--; else if (use === 'ap') this.ammoAP--;
      return use;
    }
    // a reload starts: the queued type goes in (or whatever is left if that type has run out)
    chamberNext() {
      const left = s => (s === 'apcr' ? this.ammoAPCR : this.ammoAP);
      this.ammoSel = left(this.ammoNext) > 0 ? this.ammoNext : left(this.ammoSel) > 0 ? this.ammoSel : this.ammoAP > 0 ? 'ap' : 'apcr';
      if (!left(this.ammoNext)) this.ammoNext = this.ammoSel;
    }
    // second press of a queued type: clear the breech (the round goes back to the rack) and load it now
    forceReload() {
      const g = this.cls.guns[0], left = this.ammoNext === 'apcr' ? this.ammoAPCR : this.ammoAP;
      if (!this.usesAmmo(0) || !left || this.ammoNext === this.ammoSel) return;
      this.ammoSel = this.ammoNext;
      this.cds[0] = this.gunReload(0);
      if (g.clip) { this.ammo[0] = 0; this.magLoad[0] = true; }
    }
    fire(i) {
      const g = this.cls.guns[i], r = this.r;
      const round = this.takeRound(i);
      if (!round) return;
      const apcr = round === 'apcr';
      const m = this.muzzle(i);
      // firing on the move costs accuracy
      const moving = clamp(Math.hypot(this.vx, this.vy) / this.speed, 0, 1);
      const fa = m.a + (Math.random() - 0.5) * 2 * (g.spread + moving * (g.kind === 'mg' ? 0.03 : 0.05));
      const spd = this.bSpd * g.spd;
      const rocket = g.kind === 'rocket';
      const v0 = rocket ? spd * 0.35 : spd;
      bullets.push({
        id: nextId++, x: m.x, y: m.y, a: fa,
        vx: Math.cos(fa) * v0 + this.vx * 0.2, vy: Math.sin(fa) * v0 + this.vy * 0.2,
        r: Math.max(3, g.w * r * 0.5 * g.size), dmg: this.bDmg * g.dmg * DMG_MULT[g.kind] * (apcr ? APCR_DMG : 1), hp: this.bPen * g.pen,
        team: this.team, owner: this, life: 1.45 * g.range * (rocket ? 1.25 : 1), kind: g.kind,
        pen: (g.main && (g.grp ? g.penMm : apcr ? ARMOR.apcrPenOf(this.clsId) : ARMOR.penOf(this.clsId))) || (g.kind === 'mg' ? 8 : 40), cal: g.mm || (g.kind === 'mg' ? 7.9 : 20),
        splash: g.splash * 40 * (r / 24), accel: rocket ? spd * 2.6 : 0, maxSpd: spd * 1.15, hits: [],
      });
      this.invuln = 0;
      // calibre class drives the sound/shake on clients: 0 light, 1 medium, 2 heavy
      const cal = g.w * g.size >= 0.38 || g.dmg >= 2.5 ? 2 : g.w * g.size > 0.27 || g.dmg >= 1.3 ? 1 : 0;
      // du: how much ground dust the blast throws up round the vehicle (gun recoil x vehicle size; none for MGs)
      ev({ e: 'f', id: this.id, g: i, x: r1(m.x), y: r1(m.y), a: r3(fa), k: KINDS.indexOf(g.kind), b: cal, r: r1(r),
        mm: g.mm || 0, v: r2(g.spd), tx: r1(this.x), ty: r1(this.y), du: g.kind === 'mg' ? 0 : r2(g.recoil * this.cls.size) });
    }
    update(dt) {
      const inp = this.input, c = this.cls;
      if (this.invuln > 0) this.invuln -= dt;
      // components: destroyed ones come back after their repair time, wherever you are;
      // damaged ones heal gradually at the same rate as the hull (faster once out of contact)
      const heal = 0.012 * dt * (time - this.lastHit > 9 ? 3.5 : 1);
      for (const k of ARMOR.COMPONENT_IDS) {
        const p = this.parts[k];
        if (p.fxT > 0) p.fxT -= dt;
        if (p.down <= 0 && p.hp < p.max) p.hp = Math.min(p.max, p.hp + p.max * heal);
        if (p.down > 0 && (p.down -= dt) <= 0) {
          p.down = 0; p.hp = p.max;
          pev(this, { e: 't', x: r1(this.x), y: r1(this.y - 30), text: `${ARMOR.COMPONENTS[k].name.toUpperCase()} REPAIRED`, c: '#9fe0a0', s: 14 });
        }
      }
      const tracksDown = this.parts.tracks.down > 0, engineDown = this.parts.engine.down > 0;

      // Hull-relative controls: A/D steer the hull, W/S throttle along it. No sideways movement.
      const th = inp.th, rot = inp.rot;
      const aimA = Math.atan2(inp.ay - this.y, inp.ax - this.x);
      const trav = c.traverse * Math.PI / 180 * TRAVERSE_MULT * dt;   // traverse is in degrees/s (armor.js)
      const fwd0 = this.vx * Math.cos(this.hullA) + this.vy * Math.sin(this.hullA);
      const sf = clamp(fwd0 / this.speed, -1, 1);                   // signed speed fraction
      let turn;
      if (c.steer === 'neutral') turn = 1;                           // tracks counter-rotate: full pivot
      else if (c.steer === 'clutch') turn = 0.4 + 0.6 * Math.min(1, Math.abs(sf) * 2.5); // swing on a braked track
      // wheels: the hull turns at speed / turning radius (tight when slow), up to its hullTraverse; no roll, no turn;
      // reverse flips it
      else turn = Math.sign(sf) * Math.min(1, Math.abs(fwd0) / this.turnR / this.hullTurn);
      // no tracks: the hull can't turn; a dead engine turns it slowly
      const dHull = rot * this.hullTurn * turn * dt * (tracksDown ? 0 : engineDown ? ARMOR.ENGINE_TURN : 1);
      this.hullA += dHull;
      const turBefore = this.turA;
      if (c.style === 'casemate') {
        // fixed superstructure: the gun only has a small traverse arc either side of the way it faces (caseA:
        // forward, or back for the Archer); point the hull to aim further
        const face = this.hullA + (c.caseA || 0);
        const want = clamp(angDiff(aimA, face), -CASEMATE_ARC, CASEMATE_ARC);
        this.gunRel = turnToward(this.gunRel, want, trav);
        this.turA = face + this.gunRel;
      } else {
        // The turret sits on the hull: a pivoting hull carries it round, then the traverse motor works
        // on top of that. Traversing with the hull's turn is fast; against it is slow (or loses ground).
        this.turA += dHull;
        this.turA = turnToward(this.turA, aimA, trav);
        // a sponson gun traverses on its own, within its arc either side of the hull's heading
        if (c.hullGun) this.gunRel = turnToward(this.gunRel, clamp(angDiff(aimA, this.hullA), -c.hullGun.arc, c.hullGun.arc), trav);
      }
      this.hullA = angDiff(this.hullA, 0); this.turA = angDiff(this.turA, 0); // keep in [-PI, PI]
      if (c.mgs) {
        // Each MG rides on its frame (angles are frame-relative) and swings toward the cursor within its arc.
        // It only fires when the cursor lies inside that arc and the barrel has come onto it.
        for (let i = 0; i < c.mgs.length; i++) {
          const m = c.mgs[i], o = this.mgMount(i);
          // MGs aim at the cursor, or (bots) at their own MG target
          const tx = inp.mgx ?? inp.ax, ty = inp.mgy ?? inp.ay;
          const want = angDiff(Math.atan2(ty - o.y, tx - o.x), o.fa);   // bearing relative to the frame
          const off = angDiff(want, m.b);
          const free = m.arc >= Math.PI;
          const tgt = free ? want : m.b + clamp(off, -m.arc, m.arc);
          this.mgRel[i] = angDiff(turnToward(this.mgRel[i], tgt, (free ? 4.5 : 3) * dt), 0);
          this.mgBear[i] = (free || Math.abs(off) <= m.arc + 0.06) && Math.abs(angDiff(want, this.mgRel[i])) < 0.12;
        }
      }

      const hx = Math.cos(this.hullA), hy = Math.sin(this.hullA);
      const fwd = this.vx * hx + this.vy * hy, lat = -this.vx * hy + this.vy * hx;
      let want = th * this.speed * (th < 0 ? 0.5 : 1);              // reverse gear is slow
      // a clutch-brake pivot drives one track while the other is locked, so the hull creeps forward
      if (c.steer === 'clutch' && rot && !th) want = this.speed * 0.12;
      if (engineDown) want *= ARMOR.ENGINE_SPEED;
      want *= WOODS.speed(this.x, this.y);                            // woods are slow going
      if (tracksDown) want = 0;                                        // immobilised
      const speeding = Math.abs(want) > Math.abs(fwd) && (fwd === 0 || Math.sign(want) === Math.sign(fwd));
      const rate = speeding ? this.accel : 1.8;                     // engines build up slowly, brakes bite harder
      const nf = fwd + (want - fwd) * (1 - Math.exp(-dt * rate));
      const nl = lat * Math.exp(-dt * 7);                            // tracks don't slide sideways
      this.vx = hx * nf - hy * nl; this.vy = hy * nf + hx * nl;
      this.x = clamp(this.x + this.vx * dt, this.r, WORLD - this.r);
      this.y = clamp(this.y + this.vy * dt, this.r, WORLD - this.r);
      bldCollide(this, this.r);                                       // houses and barns are solid
      WATER.collide(this, this.r);                                    // rivers: only bridges cross

      if (this.hp < this.maxHp) {
        const boost = time - this.lastHit > 9 ? 3.5 : 1;               // crews patch up once out of contact
        this.hp = Math.min(this.maxHp, this.hp + this.regen * dt * boost);
      }

      updateBuild(this, dt);                                          // support trucks: building, refilling
      // support trucks have no gun: the left button sounds the horn for as long as it's held (sent in the snapshot)
      this.honk = !!(c.support && inp.fire);
      // the left button fires both main guns (a second one, group 1: the M3 Lee's turret 37mm). Bots trigger
      // the second on its own (fire2), when it bears, so they don't waste rounds from the other
      const fireGrp = [!!inp.fire && phase === 'play', !!(inp.fire || inp.fire2) && phase === 'play'];
      this.wasFiringGrp = this.wasFiringGrp || [false, false];
      for (let i = 0; i < c.guns.length; i++) {
        const gp = c.guns[i].grp;
        if (fireGrp[gp] && !this.wasFiringGrp[gp]) this.cds[i] = Math.max(this.cds[i], c.guns[i].delay * this.gunReload(i));
      }
      this.wasFiringGrp = fireGrp;
      for (let i = 0; i < c.guns.length; i++) {
        const g = c.guns[i], loading = this.cds[i] > 0, firing = fireGrp[g.grp];
        this.cds[i] -= dt;
        if (this.cds[i] <= 0) {
          // breech closes / fresh magazine seated (not between rounds of a magazine)
          if (i === 0 && loading && g.kind !== 'mg' && (!g.clip || this.magLoad[i])) pev(this, { e: 'rd' });
          if (g.clip && this.magLoad[i]) { this.ammo[i] = g.clip; this.magLoad[i] = false; }
          if (firing && this.hasAmmo(i)) {
            this.fire(i);
            if (!g.clip) { this.cds[i] = Math.max(0, this.cds[i] + this.gunReload(i)); if (this.usesAmmo(i)) this.chamberNext(); }
            else if (--this.ammo[i] > 0) this.cds[i] = Math.max(0, this.cds[i] + g.cycle);
            else { this.cds[i] = this.gunReload(i); this.magLoad[i] = true; if (this.usesAmmo(i)) this.chamberNext(); }   // empty: change magazines
          } else this.cds[i] = 0;
        }
      }
      if (c.mgs) {
        for (let i = 0; i < c.mgs.length; i++) {
          const m = c.mgs[i];
          if (this.mgMag[i] > 0) {                                  // changing belts: can't fire until it's done
            this.mgMag[i] -= dt;
            if (this.mgMag[i] <= 0) { this.mgMag[i] = 0; this.mgAmmo[i] = m.clip; }
            continue;
          }
          this.mgCd[i] -= dt;
          if (this.mgCd[i] <= 0) {
            if (inp.mg && phase === 'play' && this.mgBear[i]) {
              this.fireMg(i); this.mgCd[i] = Math.max(0, this.mgCd[i] + m.reload);
              if (--this.mgAmmo[i] <= 0) { this.mgMag[i] = m.mag; this.mgCd[i] = 0; }
            } else this.mgCd[i] = 0;
          }
        }
      }
    }
  }

  function killTank(t, src) {
    if (t.build) cancelBuild(t);                                       // a half-built gun goes with its truck
    t.alive = false; t.hp = 0; t.deathTime = time;
    t.deathX = t.x; t.deathY = t.y;
    t.deaths++;
    ev({ e: 'x', x: r1(t.x), y: r1(t.y), s: r1(t.r * 1.6) });
    ev({ e: 'w', x: r1(t.x), y: r1(t.y), c: t.cls.idx, r: r1(t.r), h: r3(t.hullA), u: r3(t.turA) });
    let kn = 'Defensive line', kt = null, kc = '';
    if (src && src.kind === 'tank') {
      kn = src.name; kt = src.team; kc = src.via || src.cls.name;   // via: the built gun that fired
      if (src.team !== t.team) {
        src.award('Armor Destroyed', killScore(t.cls)); src.kills++;
        // battle stats for medals: heavies (and a light tank getting one), kills close together, kills in one
        // life, the battle's first kill
        const catOf = k => CATS[k.cls.cat] && CATS[k.cls.cat].key, st = src.stats;
        if (CATS[t.cls.cat] && CATS[t.cls.cat].heavy) { st.heavy = (st.heavy || 0) + 1; if (catOf(src) === 'lt') st.giant = (st.giant || 0) + 1; }
        if (!firstKill && phase === 'play') { firstKill = true; st.first = 1; }
        src.killTimes = src.killTimes.filter(k => time - k <= AWARDS.MULTI_WINDOW); src.killTimes.push(time);
        st.multi = Math.max(st.multi || 0, src.killTimes.length);
        st.streak = Math.max(st.streak || 0, ++src.lifeKills);
        src.ribbon('kill');
        // where the killer is: inside a point the enemy holds (raiding) or one its own side holds (defending)
        const at = points.find(p => p.owner && inZone(src, p));
        if (at && at.owner === t.team) { src.award('Raiding', SCORE.raid); src.ribbon('raid'); }
        if (at && at.owner === src.team) { src.award('Defending', SCORE.defend); src.ribbon('defend'); }
      }
    } else if (src && src.kind === 'ob') {
      kn = src.E ? src.E.name : src.W ? src.W.name : src.type === 'bunker' ? 'Pillbox' : 'Fuel drum';
    }
    // everyone else who did real damage recently gets an assist
    for (const [a, d] of t.dmgBy) {
      if (a !== src && a.team !== t.team && d.amt >= ASSIST_SHARE * t.maxHp && time - d.t <= ASSIST_WINDOW) { a.award('Armor Destroyed Assist', SCORE.assist); a.ribbon('assist'); }
    }
    t.dmgBy.clear();
    t.lifeKills = 0;
    ev({ e: 'k', kn, kt, kc, kr: src && src.kind === 'tank' ? src.rank : -1, vn: t.name, vt: t.team, vc: t.cls.name, vr: t.rank });
    if (t.client) {
      pev(t, { e: 'die', kn, kt, kc, score: t.score, kills: t.kills, deaths: t.deaths, secs: Math.floor(time - t.spawnTime),
        ki: src && src.kind === 'tank' ? src.cls.idx : -1, kr: src && src.kind === 'tank' ? src.rank : -1, vi: t.cls.idx });
    }
    if (t.dummy) t.respawnAt = time + (Z.MAP.respawn || 3);
    else if (t.isBot) t.respawnAt = time + rand(3, 7);
  }

  // =====================================================================
  // Attack lines: capture points, line defeat, battles
  // =====================================================================
  const inZone = (t, p) => (t.x - p.x) ** 2 + (t.y - p.y) ** 2 < p.r * p.r;
  // 1, 1.5, 2x for a 1, 2, 3+ strength edge; a point's capScale makes it that many times slower (O1: 2)
  const capRate = (n, p) => (1 + 0.5 * (Math.min(n, 3) - 1)) / CAP_TIME / (p.capScale || 1);

  function rewardZone(p, team, n, text, rib) {
    for (const t of tanks) if (t.alive && t.team === team && inZone(t, p)) { t.award(text, n); t.ribbon(rib); }
  }

  function updatePoints(dt) {
    for (const p of points) {
      // each vehicle counts its capture weight (light tanks 2, see armor.js), not just 1
      // svd / svs: how much of each side's count its vehicles add beyond 1 each (light tanks and support trucks;
      // the HUD shows the vehicles, then this as "(+n)")
      let nd = 0, ns = 0, svd = 0, svs = 0;
      for (const t of tanks) if (t.alive && inZone(t, p)) {
        const extra = Math.max(0, (t.cls.capture || 1) - 1);
        if (t.team === 'axis') { nd += t.cls.capture; svd += extra; } else { ns += t.cls.capture; svs += extra; }
      }
      p.nd = nd; p.ns = ns; p.svd = svd; p.svs = svs;
      if (!p.active) {
        // locked: nobody can fight for it until a neighbouring point changes hands
        p.contested = false;
        p.prog = p.owner ? sgn(p.owner) : 0;
        continue;
      }
      // whichever side has more strength in the zone pushes it their way (faster the bigger the margin);
      // equal strength freezes it
      p.contested = nd > 0 && ns > 0 && nd === ns;
      if (p.contested || phase !== 'play') continue;
      // the bigger side pushes, but only if it's allowed to fight for this point (or is defending its own)
      const big = nd > ns ? 'axis' : nd < ns ? 'allies' : null;
      const may = big && (big === p.owner || (big === ATTACKER ? p.canAtt : p.canDef));
      if (may) {
        p.prog = clamp(p.prog + sgn(big) * capRate(Math.abs(nd - ns), p) * dt, -1, 1);
      } else {
        // an abandoned half-taken point drifts back to whoever holds it
        const home = p.owner ? sgn(p.owner) : 0;
        p.prog += clamp(home - p.prog, -0.04 * dt, 0.04 * dt);
      }
      if (p.owner && Math.sign(p.prog) !== sgn(p.owner)) {
        const by = enemyOf(p.owner);
        p.owner = null;
        ev({ e: 'cp', i: p.i, t: by, n: 1 });
        rewardZone(p, by, SCORE.neutral, 'Point Neutralized', 'neutral');
        if (!p.line && by === ATTACKER) cutOff(p);
        updateAccess();
      }
      if (!p.owner && Math.abs(p.prog) >= 1) {
        p.owner = p.prog > 0 ? 'axis' : 'allies';
        ev({ e: 'cp', i: p.i, t: p.owner, n: 0 });
        rewardZone(p, p.owner, SCORE.capture, 'Point Captured', 'capture');
        // the defender reaching an attack line's start point defeats that line
        if (p.line && p.k === 0 && p.owner === DEFENDER && !lineDead[p.line]) {
          lineDead[p.line] = true;
          ev({ e: 'ld', l: p.line });
        }
        if (!p.line && p.owner === ATTACKER) cutOff(p);
        // the attacker taking a point for the first time this battle: more time (out of sudden death, back on the clock)
        if (p.owner === ATTACKER && !taken.has(p.i) && CAP_BONUS > 0 && phase === 'play') {
          taken.add(p.i);
          battleEnd = Math.max(battleEnd, time) + CAP_BONUS;
          if (suddenDeath) { suddenDeath = false; ev({ e: 'sd', on: 0 }); }
          ev({ e: 'tb', s: CAP_BONUS, i: p.i });
        }
        updateAccess();
      }
    }
  }

  // The attacker neutralizing an objective (or capturing it) cuts off whatever the defender still holds on the
  // lines leading into it: those points go neutral (lines already defeated stay as they are). A line leads into a goal if its last
  // point's next goal is that one, or a goal in front of it (O2 is behind O1, so taking O2 also counts O1's lines).
  function leadsInto(L, gi) {
    const last = points.filter(q => q.line === L).reduce((a, q) => (q.k > a.k ? q : a));
    for (let j = last.next; j >= 0; j = points[j].next) if (j === gi) return true;
    return false;
  }
  function cutOff(g) {
    const cut = [];
    for (const L of LINES) {
      if (lineDead[L] || !leadsInto(L, g.i)) continue;
      for (const q of points) if (q.line === L && q.owner === DEFENDER) { q.owner = null; q.prog = 0; q.contested = false; cut.push(q.i); }
    }
    if (cut.length) ev({ e: 'cut', g: g.i, p: cut });
  }

  function updateBattle(dt) {
    if (RANGE) return;                       // the range never ends
    if (phase === 'play' && HOLD) { updateHold(dt); return; }
    if (phase === 'play') {
      // every goal held by the attacker, every line defeated, or one side out of reserves with nothing left on the field
      const spent = team => reserveLeft(team) <= 0 && !tanks.some(k => k.alive && k.team === team);
      let w = null;
      if (GOALS.filter(goalOpen).every(i => points[i].owner === ATTACKER)) w = ATTACKER;
      else if (LINES.every(L => lineDead[L])) w = DEFENDER;
      else if (spent(ATTACKER)) w = DEFENDER;
      else if (spent(DEFENDER)) w = ATTACKER;
      if (w) forceWin(w);
      else if (time >= battleEnd) {
        // the clock's out: holding a key objective keeps the attacker in it (sudden death); holding none, it's over
        const holds = GOALS.some(i => goalOpen(i) && points[i].owner === ATTACKER);
        if (holds && !suddenDeath) { suddenDeath = true; ev({ e: 'sd', on: 1 }); }
        else if (!holds) forceWin(DEFENDER, suddenDeath ? 2 : 1);
      }
    } else if (time >= phaseEnd) {
      if (nextMap && (nextMap.id !== Z.MAP_ID || nextMap.reload) && opts.onSwitch) {
        if (!switching) { switching = true; opts.onSwitch(nextMap.id); }
        return;
      }
      const want = nextMap && nextMap.cond;   // conditions /map or /next asked for
      phase = 'play'; winner = null; winWhy = 0; nextMap = null;
      battleEnd = time + BATTLE_TIME;
      resetPoints();
      bullets.length = 0; lobs.length = 0; fuzes.length = 0;
      resetCommand();   // fresh stockpiles (commanders stay in command)
      platoons.reset();   // orders and strike requests are dropped (platoons stay)
      // fresh battle, fresh logistics (before the bots below redeploy)
      for (const c of clients) c.logiEnd = 0;
      for (const t of tanks) t.logiEnd = 0;
      for (let i = obstacles.length - 1; i >= 0; i--) if (obstacles[i].E || obstacles[i].W) obstacles.splice(i, 1);   // built guns and works go with the battle
      firstKill = false;
      cond = pickConditions(want);
      // Nobody carries a vehicle over from the last battle: it would skip the new battle's reserves and
      // logistics load (a free Jagdtiger). Bots redeploy through the usual rules; players are taken off the
      // field (no death counted, no wreck) and choose a vehicle and point on the deploy map.
      ev({ e: 'rn' });
      for (const t of tanks) {
        t.resetStats();
        if (t.isBot) { respawnBot(t); continue; }
        if (!t.alive) continue;
        if (t.build) cancelBuild(t);
        t.alive = false; t.hp = 0; t.deathTime = time;
        t.deathX = t.x; t.deathY = t.y;
        t.dmgBy.clear(); t.lifeKills = 0;
        if (t.client) pev(t, { e: 'die', kn: 'New battle — choose your vehicle', kt: null, kc: '', score: 0, kills: 0, deaths: 0, secs: 0 });
      }
    }
  }

  // Capture and hold: the majority holder drains the other side's tickets; out of tickets loses (why 3); when
  // the clock runs out, more tickets wins (why 4; level: more points, then the side that's been draining).
  let drainAcc = 0;
  function updateHold(dt) {
    const held = { axis: 0, allies: 0 };
    for (const p of points) if (p.owner) held[p.owner]++;
    const lead = held.axis * 2 > points.length ? 'axis' : held.allies * 2 > points.length ? 'allies' : null;
    if (lead) {
      const foe = enemyOf(lead), rate = TICKET_DRAIN * (held[lead] === points.length ? 2 : 1);
      tickets[foe] = Math.max(0, tickets[foe] - rate * dt);
      if (tickets[foe] <= 0) { forceWin(lead, 3); return; }
    }
    const spent = team => reserveLeft(team) <= 0 && !tanks.some(k => k.alive && k.team === team);
    if (spent('axis')) { forceWin('allies'); return; }
    if (spent('allies')) { forceWin('axis'); return; }
    if (time >= battleEnd) {
      const w = tickets.axis !== tickets.allies ? (tickets.axis > tickets.allies ? 'axis' : 'allies')
        : held.axis !== held.allies ? (held.axis > held.allies ? 'axis' : 'allies') : (lead || 'allies');
      forceWin(w, 4);
    }
  }
  // each side's battle, for the end screen: totals over everyone who fought (bots included) and its best crews
  // [name, nation, rank, score, kills, deaths, is a player, id]
  function teamSummary() {
    const out = {};
    for (const team of ['axis', 'allies']) {
      const list = tanks.filter(k => !k.dummy && k.team === team), sum = f => list.reduce((n, k) => n + (f(k) || 0), 0);
      out[team] = {
        score: sum(k => k.score), kills: sum(k => k.kills), losses: sum(k => k.deaths),
        caps: sum(k => k.stats.capture), neut: sum(k => k.stats.neutral), parts: sum(k => k.stats.parts), guns: sum(k => k.stats.built),
        used: deployed[team], left: poolSum(reserveTotal(team)), crews: list.length,
        top: list.slice().sort((a, b) => b.score - a.score).slice(0, 5)
          .map(k => [k.name, k.cls ? k.cls.faction : k.nation || '', k.rank, k.score, k.kills, k.deaths, k.client ? 1 : 0, k.id]),
      };
    }
    return out;
  }
  function forceWin(w, why = 0) {
    winner = w; winWhy = why;
    // each player's battle in ribbons and medals, for the end screen (graded before the phase changes)
    const topScore = Math.max(0, ...tanks.filter(k => !k.dummy).map(k => k.score));
    for (const t of tanks) {
      if (!t.client) continue;
      t.checkMedals(true, topScore);
      const rb = {};
      for (const id in AWARDS.RIBBONS) if (t.stats[id]) rb[id] = t.stats[id];
      const st = t.stats;
      pev(t, { e: 'bs', rb, md: Object.entries(t.medals),
        st: { score: t.score, kills: t.kills, deaths: t.deaths, rank: t.rank, streak: st.streak || 0, heavy: st.heavy || 0, parts: st.parts || 0, multi: st.multi || 0 } });
    }
    phase = 'end'; phaseEnd = time + ROUND_END;
    nextMap = opts.pickNext ? opts.pickNext(w) : null;
    ev({ e: 're', w: winner, why, nx: nextMap ? nextMap.name : '', ts: teamSummary() });
  }

  // The chosen point is under attack: walk back along the line toward your own side (attackers toward
  // X5, defenders toward O1) to the first safe point; failing that, the nearest live rear area.
  function fallbackSpawn(i, team) {
    let p = points[i];
    const seen = new Set();
    while (p && !seen.has(p.i)) {
      seen.add(p.i);
      if (spawnOk(p.i, team)) return p.i;
      if (team === ATTACKER) p = p.prev.length ? points[p.prev.find(j => spawnOk(j, team)) ?? p.prev[0]] : null;
      else p = p.next >= 0 ? points[p.next] : null;
    }
    const L = points[i].line;
    const own = REARS.findIndex((r, k) => rearOk(k, team) && (team !== ATTACKER || r.line === L));
    if (own >= 0) return -1 - own;
    const any = rearsOf(team);
    return any.length ? -1 - any[0] : null;
  }
  // Validate a player's chosen spawn code (joining or redeploying); falls back and tells them if it's no good.
  function checkSpawn(t, raw, team) {
    let sp = Number.isInteger(raw) && raw < points.length && raw >= -REARS.length ? raw : null;
    if (sp != null && sp >= 0 && !spawnOk(sp, team)) {
      const was = points[sp];
      sp = fallbackSpawn(sp, team);
      pev(t, { e: 'm', text: `${was.id} is not safe — deploying at ${sp != null && sp >= 0 ? points[sp].id + ' · ' + points[sp].name : 'the rear'}`, d: 3 });
    } else if (sp != null && sp < 0 && !rearOk(-1 - sp, team)) {
      sp = null;
      pev(t, { e: 'm', text: 'That assembly area is lost — deploying elsewhere', d: 3 });
    }
    return sp;
  }
  // Deploy a vehicle from the side's reserves. Falls back to another available vehicle if that category
  // has run dry; returns false (and leaves the tank knocked out) when the side has nothing left.
  function deploy(t, want, sp) {
    // the chosen line has run dry but the other hasn't: deploy at that line's rear instead
    let r = poolFor(t.team, sp);
    if ((!r || !poolSum(r)) && t.team === ATTACKER) {
      const L = poolLine(t.team, null), k = L && L !== 'all' ? REARS.findIndex(q => q.line === L) : -1;
      if (k >= 0 && poolSum(reserves[t.team][L])) {
        if (t.client && sp != null) pev(t, { e: 'm', text: `That line is out of reserves — deploying at Rear ${L}`, d: 3.5 });
        sp = -1 - k; r = reserves[t.team][L];
      }
    }
    // attackers with no spawn given go to the rear of the line they draw from, so the two match
    if (sp == null && t.team === ATTACKER) { const L = poolLine(t.team, null), k = REARS.findIndex(q => q.line === L); if (k >= 0) sp = -1 - k; }
    r = r || CATS.map(() => 0);
    const inStock = id => classOk(id, t.team, sp) && r[CLASSES[id].cat] > 0;
    const ok = id => inStock(id) && logiWait(t, id) <= 0;
    let id = ok(want) ? want : null;
    if (!id) {
      const alt = CLASS_IDS.filter(ok);
      if (!alt.length) {
        // vehicles are in stock, but the logistics load won't allow any of them yet
        const loaded = CLASS_IDS.some(inStock);
        t.alive = false; t.hp = 0; t.deathTime = time;
        if (t.x === undefined) { const rr = REARS.find(q => rearSide(q) === t.team) || REARS.find(q => q.team === t.team); t.x = rr.x; t.y = rr.y; }
        t.deathX = t.x; t.deathY = t.y;
        if (t.client) pev(t, { e: 'die', kn: loaded ? 'Logistics overloaded' : 'No reserves left', kt: null, kc: '', score: t.score, kills: t.kills, deaths: t.deaths, secs: 0 });
        return false;
      }
      const st = startClass(t.team, sp);
      id = ok(st) ? st : pick(alt);
      if (t.client && inStock(want)) pev(t, { e: 'm', text: `Logistics load too high for the ${CLASSES[want].name} (${Math.ceil(logiWait(t, want))} s) — deploying a ${CLASSES[id].name}`, d: 3.5 });
      else if (t.client && classOk(want, t.team, sp)) pev(t, { e: 'm', text: `No ${CATS[CLASSES[want].cat].name.toLowerCase()} left in reserve — deploying a ${CLASSES[id].name}`, d: 3.5 });
    }
    if (!RANGE) {                            // the range: no reserves used, no logistics load
      r[CLASSES[id].cat]--; deployed[t.team]++;
      const lo = logiHolder(t);
      lo.logiEnd = Math.max(lo.logiEnd || 0, time) + ARMOR.logiOf(id);
    }
    t.clsId = id;
    t.reset(sp);
    return true;
  }

  function spawnOk(i, team) {
    const p = points[i];
    if (!p || p.owner !== team || p.contested || (p.line && lineDead[p.line])) return false;
    return !tanks.some(e => e.alive && e.team !== team && Math.hypot(e.x - p.x, e.y - p.y) < p.r + 300);
  }

  // =====================================================================
  // Obstacles
  // =====================================================================
  function spawnObstacle(type) {
    const T = OB[type];
    let x, y, tries = 0;
    do {
      if (type === 'bunker') { x = CENTER + rand(-150, 150); y = CENTER + rand(-150, 150); }
      else { x = rand(120, WORLD - 120); y = rand(120, WORLD - 120); }
      tries++;
    } while (tries < 20 && (bldHit(x, y, T.r + 20) || tanks.some(t => t.alive && Math.hypot(t.x - x, t.y - y) < 320)));
    obstacles.push({ id: nextId++, kind: 'ob', type, ti: OB_TYPES.indexOf(type), T, x, y, vx: 0, vy: 0, r: T.r,
      hp: T.hp, maxHp: T.hp, a: type === 'drum' ? 0 : rand(0, TAU), grow: 0, cd: 2, gunA: rand(0, TAU), dead: false });
    obCount[type]++;
  }

  function damageOb(o, amt, src) {
    if (o.dead) return;
    o.hp -= amt; o.lastHit = time;
    if (o.hp <= 0) {
      o.dead = true; if (obCount[o.type] !== undefined) obCount[o.type]--;
      if (o.W) {   // a field work destroyed
        if (o.owner && o.owner.build && o.owner.build.o === o) o.owner.build = null;
        if (src && src.kind === 'tank' && src.team !== o.team && !o.W.hidden) src.award(`${o.W.short} Destroyed`, o.W.score || 0);
      }
      if (o.E) {   // a built anti-tank gun knocked out
        if (o.owner && o.owner.build && o.owner.build.o === o) o.owner.build = null;
        ev({ e: 'x', x: r1(o.x), y: r1(o.y), s: 34 });
        if (src && src.kind === 'tank' && src.team !== o.team) {
          src.award('Gun Destroyed', SUPPORT.BUILD.score);
          ev({ e: 'k', kn: src.name, kt: src.team, kc: src.via || src.cls.name, vn: o.E.name, vt: o.team, vc: '' });
        }
      }
      ev({ e: 'd', x: r1(o.x), y: r1(o.y), o: o.ti, r: o.r });
      if (o.T.explosive) { const [rad, dmg] = o.T.explosive === true ? [100, 42] : o.T.explosive; explode(o.x, o.y, rad, dmg, null, src, o); }
      if (o.type === 'bunker') {
        bunkerRespawn = time + 60;
        ev({ e: 'x', x: r1(o.x), y: r1(o.y), s: 120 });
        if (src && src.kind === 'tank') ev({ e: 'k', kn: src.name, kt: src.team, kc: src.cls.name, vn: 'Pillbox', vt: null, vc: '' });
      }
    }
  }

  function explode(x, y, rad, dmg, team, src, self) {
    ev({ e: 'x', x: r1(x), y: r1(y), s: r1(rad * 0.55) });
    for (const t of tanks) {
      if (!t.alive || (team && t.team === team && !t.dummy)) continue;
      const d = Math.hypot(t.x - x, t.y - y) - t.r;
      if (d < rad) t.damage(dmg * (1 - Math.max(0, d) / rad * 0.6), src);
    }
    for (const o of obstacles) {
      if (o.dead || o === self || (team && o.team === team)) continue;
      const dx = o.x - x, dy = o.y - y, d = Math.hypot(dx, dy) - o.r;
      if (d < rad) {
        damageOb(o, dmg * (1 - Math.max(0, d) / rad * 0.6), src);
        if (o.T.mass < Infinity) { const k = 260 / o.T.mass / (Math.hypot(dx, dy) || 1); o.vx += dx * k; o.vy += dy * k; }
      }
    }
  }

  // =====================================================================
  // Spatial grid
  // =====================================================================
  const CELL = 160, GN = Math.ceil(WORLD / CELL);
  const grid = Array.from({ length: GN * GN }, () => []);
  let stamp = 0;
  function gridBuild() {
    for (let i = 0; i < grid.length; i++) grid[i].length = 0;
    const ins = e => {
      const m = (e.rb || e.r) + 16;
      const x0 = clamp(((e.x - m) / CELL) | 0, 0, GN - 1), x1 = clamp(((e.x + m) / CELL) | 0, 0, GN - 1);
      const y0 = clamp(((e.y - m) / CELL) | 0, 0, GN - 1), y1 = clamp(((e.y + m) / CELL) | 0, 0, GN - 1);
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) grid[cy * GN + cx].push(e);
    };
    for (const o of obstacles) if (!o.dead) ins(o);
    for (const t of tanks) if (t.alive) ins(t);
  }
  const gridAt = (x, y) => grid[clamp((y / CELL) | 0, 0, GN - 1) * GN + clamp((x / CELL) | 0, 0, GN - 1)];

  // =====================================================================
  // Bots
  // =====================================================================
  // How hard a vehicle is to pick out where it stands, as a divisor on how far away it can be spotted: in a wood
  // (WOODS.HIDE), tucked in against a hedgerow (HEDGES.HIDE: within reach of its line, the hedge's points being
  // 30 apart), or in the open (1).
  function coverOf(e) {
    if (WOODS.inside(e.x, e.y)) return WOODS.HIDE;
    if (HEDGES.near(e.x, e.y, e.r + HEDGES.W / 2 + 15)) return HEDGES.HIDE;
    return 1;
  }
  function botRange(c) {
    if (!c.guns.length) return 0;
    if (c.guns.some(g => g.kind === 'rocket')) return 520;
    if (c.guns[0].kind === 'mg') return 300;
    if (isScout(c)) return 650;                              // scouts keep their distance
    // tank destroyers (not the howitzers, which have splash) hang back and snipe
    const td = CATS[c.cat] && (CATS[c.cat].key === 'td' || CATS[c.cat].key === 'htd');
    if (td && !c.guns[0].splash) return 680;
    if (c.guns[0].splash) return 430;
    return 420;
  }
  function newAi() {
    return {
      tgt: null, ob: null, timer: 0, strafe: Math.random() < 0.5 ? 1 : -1, strafeT: 0,
      wx: rand(300, WORLD - 300), wy: rand(300, WORLD - 300), wanderT: 0, side: Math.random() < 0.5 ? 1 : -1, stuckT: 0, unstick: 0,
      retreat: false, err: 0, errT: 0, skill: rand(0.35, 1),
      obj: -1, objT: 0, ox: 0, oy: 0, defender: Math.random() < 0.3,
      mgTgt: null, burst: 0, burstOn: false,
      angleOff: (Math.random() < 0.5 ? 1 : -1) * rand(0.3, 0.55),   // how far off-square it angles its front
    };
  }
  // points a side has business at: ones it may take, and its own ones the enemy may take
  function wantedPoints(team) {
    const att = team === ATTACKER;
    return points.filter(p => (att ? p.canAtt : p.canDef) || (p.owner === team && (att ? p.canDef : p.canAtt)));
  }
  // an attacking platoon's points: its own line's, and the objectives (no line) it leads into; all of them if its
  // line has nothing to fight for now
  function onLine(t, ps) {
    const L = platoons.lineOf(t);
    if (!L) return ps;
    const on = ps.filter(p => p.line === L || (!p.line && p.prev.some(j => points[j].line === L || !points[j].line)));
    return on.length ? on : ps;
  }
  const spawnLine = c => (c >= 0 ? points[c].line : REARS[-1 - c] ? REARS[-1 - c].line : null);
  // bots spawn as close as safely possible to somewhere their side needs them
  function botSpawn(t) {
    const team = t.team;
    let opts = points.filter(p => spawnOk(p.i, team)).map(p => ({ c: p.i, x: p.x, y: p.y }))
      .concat(rearsOf(team).map(k => ({ c: -1 - k, x: REARS[k].x, y: REARS[k].y })))
      .filter(o => { const r = poolFor(team, o.c); return r && poolSum(r) > 0; });     // only where there's stock
    if (!opts.length) return null;
    // only where the bot's nation fights; if that's nowhere now (its line closed or lost), it changes nation
    const mine = opts.filter(o => nationsAt(team, o.c).includes(t.nation));
    if (mine.length) opts = mine;
    else { const o = pick(opts); botIdentity(t, pick(nationsAt(team, o.c))); return o.c; }
    const near = platoons.spawnNear(t);   // its platoon's order, or its leader
    if (near) return opts.sort((a, b) => Math.hypot(a.x - near.x, a.y - near.y) - Math.hypot(b.x - near.x, b.y - near.y))[0].c;
    const L = platoons.lineOf(t);   // an attacking platoon: somewhere on its line, if it can
    if (L && opts.some(o => spawnLine(o.c) === L)) opts = opts.filter(o => spawnLine(o.c) === L || (o.c >= 0 && !points[o.c].line));
    const want = onLine(t, wantedPoints(team));
    if (!want.length || Math.random() < 0.2) return pick(opts).c;
    const g = pick(want);
    opts.sort((a, b) => Math.hypot(a.x - g.x, a.y - g.y) - Math.hypot(b.x - g.x, b.y - g.y));
    return opts[0].c;
  }
  // Pick a point to fight for: weigh distance, what's at stake there and how many allies are already
  // going, so each side spreads itself across both lines.
  function pickObjective(t) {
    const ai = t.ai, me = t.team, att = me === ATTACKER;
    let best = -1, bs = -Infinity;
    for (const p of onLine(t, wantedPoints(me))) {
      const d = Math.hypot(p.x - t.x, p.y - t.y);
      const mine = p.owner === me;
      const enemies = att ? p.ns : p.nd;
      const allies = tanks.filter(o => o !== t && o.alive && o.team === me && o.ai && o.ai.obj === p.i).length;
      const lineAllies = p.line ? tanks.filter(o => o !== t && o.alive && o.team === me && o.ai && points[o.ai.obj] && points[o.ai.obj].line === p.line).length : 0;
      let sc = -d / 1600 + rand(0, 1.2) - allies * 0.4 - lineAllies * 0.12;
      if (mine) sc += enemies > 0 || Math.abs(p.prog) < 0.999 ? 2.4 : ai.defender ? 0.8 : -0.2;   // under threat
      else sc += p.owner ? 1.4 : 2;                                                              // neutral first
      if (!p.line) sc += att ? 1.5 : 1;                                                          // the goals matter most
      if (sc > bs) { bs = sc; best = p.i; }
    }
    if (best < 0 && HOLD) best = points.reduce((a, p) => (Math.hypot(p.x - t.x, p.y - t.y) < Math.hypot(a.x - t.x, a.y - t.y) ? p : a)).i;
    if (best < 0) {   // nothing open: attackers head for a goal they don't hold, defenders for a live line's start
      const goal = GOALS.find(i => goalOpen(i) && points[i].owner !== ATTACKER) ?? GOALS.find(goalOpen) ?? GOALS[0], start = points.find(p => p.k === 0 && !lineDead[p.line]);
      best = att ? goal : start ? start.i : goal;
    }
    const a = rand(0, TAU), r = Math.sqrt(Math.random()) * points[best].r * 0.55;
    ai.ox = Math.cos(a) * r; ai.oy = Math.sin(a) * r;
    return best;
  }
  // bots drive whatever their side fields, weighted toward gun tanks
  // bots draw from the reserve roughly in proportion to what's left in each category
  // (only vehicles the bot's logistics load allows right now)
  function botClass(t, sp) {
    const team = t.team, r = poolFor(team, sp);
    if (!r) return null;
    const ids = CLASS_IDS.filter(id => classOk(id, team, sp) && !CLASSES[id].dev && CLASSES[id].faction === t.nation && r[CLASSES[id].cat] > 0 && logiWait(t, id) <= 0);
    if (!ids.length) return null;
    let tot = 0; for (const id of ids) tot += r[CLASSES[id].cat] / ids.filter(j => CLASSES[j].cat === CLASSES[id].cat).length;
    let x = Math.random() * tot;
    for (const id of ids) { x -= r[CLASSES[id].cat] / ids.filter(j => CLASSES[j].cat === CLASSES[id].cat).length; if (x <= 0) return id; }
    return ids[ids.length - 1];
  }
  function respawnBot(t) {
    const sp = botSpawn(t), id = botClass(t, sp);
    if (!id || !deploy(t, id, sp)) { t.alive = false; t.respawnAt = time + 5; return; }
    t.ai = newAi();
    t.ai.scout = isScout(t.cls); t.ai.markT = 0;      // light tanks scout and mark enemies
  }
  // A bot belongs to one nation (its name, rank and vehicles). New bots go to whichever group of nations has
  // the fewest: on Elbe the Allied bots split between the Anglo-American line and the Soviet one.
  function botNation(team) {
    const groups = [];
    const add = ns => { if (ns && ns.length && !groups.some(g => g.join() === ns.join())) groups.push(ns); };
    if (team === ATTACKER) for (const L of LINES) if (!lineDead[L]) add(LINE_NATIONS[L]);
    if (!groups.length) add(SIDE_NATIONS[team]);
    const count = n => tanks.filter(o => o.team === team && o.isBot && o.nation === n).length;
    const g = groups.map(ns => ({ ns, n: ns.reduce((a, x) => a + count(x), 0) })).sort((a, b) => a.n - b.n)[0];
    return g.ns.slice().sort((a, b) => count(a) - count(b))[0];
  }
  // "Lt. Brandt" -> name "Brandt", rank Leutnant (shown as an insignia instead of text)
  function botIdentity(t, nation) {
    const pool = BOT_NAMES[nation] || BOT_NAMES.de, used = new Set(tanks.map(o => o.fullName));
    const full = pool.find(n => !used.has(n)) || pick(pool);
    const m = full.match(/^(.*\.)\s+(\S+)$/);
    const ri = m && RANKS[nation] ? RANKS[nation].findIndex(r => r[0] === m[1]) : -1;
    t.nation = nation; t.name = m && ri >= 0 ? m[2] : full;
    t.fullName = full; t.botRank = ri >= 0 ? ri : 2;
  }
  function spawnBot(team) {
    const t = new Tank(team, '', null);
    botIdentity(t, botNation(team));
    respawnBot(t);
    tanks.push(t);
    return t;
  }
  // keep each side at TEAM_SIZE vehicles by adding/removing bots around the humans
  function balanceBots() {
    if (RANGE) return;                       // the range has its dummies instead (see Test range)
    for (const team of ['axis', 'allies']) {
      const humans = tanks.filter(t => !t.isBot && t.team === team).length;
      const bots = tanks.filter(t => t.isBot && t.team === team);
      const want = Math.max(0, TEAM_SIZE - humans);
      for (let i = bots.length; i < want; i++) spawnBot(team);
      if (bots.length > want) {
        bots.sort((a, b) => (a.alive - b.alive) || (a.score - b.score));
        for (const b of bots.slice(0, bots.length - want)) tanks.splice(tanks.indexOf(b), 1);
      }
    }
  }

  // Bots work their secondary MGs independently of the main gun: nearest enemy in MG range (anywhere
  // around them, so rear/bow mounts get used), soft-skinned vehicles first, in short bursts.
  const MG_RANGE = 650;
  function botMgs(t, dt) {
    const ai = t.ai, c = t.cls;
    t.input.mg = false; t.input.mgx = t.input.mgy = undefined;
    if (!c.mgs || phase !== 'play') return;
    // something the MGs actually go through: a vehicle whose side or rear armour they can penetrate (trucks), or an
    // enemy gun's crew. Those they always shoot at; otherwise they mostly leave the MGs alone (every few seconds a
    // small chance they'll use them for a while)
    const mgPen = Math.max(...c.mgs.map(m => m.penMm || 8));
    const soft = e => { const a = ARMOR.armorOf(e.clsId); return !a || Math.min(a[1], a[2]) <= mgPen; };
    ai.softT = (ai.softT || 0) - dt;
    if (ai.softT <= 0) {
      ai.softT = 0.5;
      ai.softNear = tanks.some(e => e.alive && e.team !== t.team && soft(e) && Math.hypot(e.x - t.x, e.y - t.y) < MG_RANGE)
        || obstacles.some(o => o.E && !o.dead && o.team !== t.team && Math.hypot(o.x - t.x, o.y - t.y) < MG_RANGE && !bldLine(t.x, t.y, o.x, o.y));
    }
    ai.mgMoodT = (ai.mgMoodT || 0) - dt;
    if (ai.mgMoodT <= 0) { ai.mgMoodT = rand(4, 8); ai.mgMood = Math.random() < 0.12; }
    if (!ai.mgMood && !ai.softNear) return;
    ai.mgT = (ai.mgT || 0) - dt;
    if (ai.mgT <= 0) {
      ai.mgT = rand(0.2, 0.35);
      let best = null, bs = Infinity;
      for (const e of tanks) {
        if (!e.alive || e.team === t.team || e.invuln > 0) continue;
        const d = Math.hypot(e.x - t.x, e.y - t.y);
        if (d > MG_RANGE) continue;
        const s = d * (soft(e) ? 0.3 : 1);
        if (s < bs) { bs = s; best = e; }
      }
      for (const o of obstacles) {   // enemy gun crews behind their shields: worth a burst
        if (!o.E || o.dead || o.team === t.team || o.grow < 0.2) continue;
        const d = Math.hypot(o.x - t.x, o.y - t.y);
        if (d > MG_RANGE || bldLine(t.x, t.y, o.x, o.y)) continue;
        if (d * 0.4 < bs) { bs = d * 0.4; best = o; }
      }
      // nothing to shoot at: rake nearby supplies
      if (!best && ai.ob && !ai.ob.dead && Math.hypot(ai.ob.x - t.x, ai.ob.y - t.y) < 420) best = ai.ob;
      ai.mgTgt = best;
    }
    const m = ai.mgTgt;
    if (!m || (m.kind === 'tank' ? !m.alive : m.dead)) return;
    // gunner's bursts: ~0.6–1.4 s on, ~0.3–0.8 s off
    ai.burst -= dt;
    if (ai.burst <= 0) { ai.burstOn = !ai.burstOn; ai.burst = ai.burstOn ? rand(0.6, 1.4) : rand(0.3, 0.8); }
    const d = Math.hypot(m.x - t.x, m.y - t.y), tt = d / (t.bSpd * 1.15);
    const err = (1 - ai.skill) * 18;
    t.input.mgx = m.x + (m.vx || 0) * tt + rand(-err, err);
    t.input.mgy = m.y + (m.vy || 0) * tt + rand(-err, err);
    t.input.mg = ai.burstOn && !bldLine(t.x, t.y, m.x, m.y);
  }

  // solid field works (tank traps, depots) in the way of t at x,y; it can't know about enemy mines
  function worksHit(t, x, y, r) {
    for (const o of gridAt(x, y)) {
      if (o.kind !== 'ob' || o.dead || !o.W || o.T.ghost || (o.W.hidden && o.team !== t.team)) continue;
      if (Math.hypot(o.x - x, o.y - y) < o.r + r) return true;
    }
    return false;
  }
  // Look ahead along the wanted direction and swing round buildings instead of driving into them.
  function steerAround(t, mx, my) {
    const ai = t.ai, a0 = Math.atan2(my, mx), ml = Math.hypot(mx, my);
    const clear = a => {
      for (const d of [t.r + 25, t.r + 80, t.r + 150]) {
        const x = t.x + Math.cos(a) * d, y = t.y + Math.sin(a) * d;
        if (bldHit(x, y, t.r * 0.95) || WATER.hit(x, y, t.r * 0.95) || worksHit(t, x, y, t.r * 0.95)) return false;
      }
      return true;
    };
    if (clear(a0)) return [mx, my];
    for (const k of [0.4, 0.8, 1.2, 1.6, 2.1]) for (const sd of [ai.side, -ai.side]) {
      const a = a0 + sd * k;
      if (clear(a)) { ai.side = sd; return [Math.cos(a) * ml, Math.sin(a) * ml]; }
    }
    return [mx, my];
  }

  // ---- armour sense for bots (same data and rules as the hit code) ----
  function faceArmour(e, face, cosInc) {
    const arm = ARMOR.armorOf(e.clsId) || [50, 30, 20];
    const thick = face === 'front' ? arm[0] : face === 'rear' ? arm[2] : arm[1];
    const slope = face === 'front' ? ARMOR.slopeOf(e.clsId) * Math.PI / 180 : 0;
    const ce = Math.max(0.02, cosInc * Math.cos(slope));
    return { thick, eff: thick / ce, angle: Math.acos(ce) * 180 / Math.PI };
  }
  // The best place for t to put a round into e from where t stands: of the hull faces it can see (front,
  // the side facing it, rear), the one where penetration / effective armour is highest. ratio >= 1: should
  // penetrate; 0: would ricochet.
  function weakSpot(t, e, penMm) {
    const pen = penMm || ARMOR.penOf(t.clsId) || 40, cal = t.cls.guns[0].mm || 20, rocket = t.cls.guns[0].kind === 'rocket';
    const c = Math.cos(e.hullA), s = Math.sin(e.hullA);
    const lx = (t.x - e.x) * c + (t.y - e.y) * s, ly = -(t.x - e.x) * s + (t.y - e.y) * c;   // t in e's frame
    const sd = ly >= 0 ? 1 : -1;
    let best = null;
    for (const [face, px, py, nx, ny] of [['front', e.hl * 0.8, 0, 1, 0], ['rear', -e.hl * 0.8, 0, -1, 0], ['side', -e.hl * 0.15, sd * e.hw * 0.8, 0, sd]]) {
      const dx = lx - px, dy = ly - py, d = Math.hypot(dx, dy) || 1, cosInc = (dx * nx + dy * ny) / d;
      if (cosInc <= 0.08) continue;                                  // turned away from us
      const fa = faceArmour(e, face, cosInc);
      const ric = !rocket && fa.angle > RICOCHET_DEG && cal <= OVERMATCH * fa.thick;
      const ratio = ric ? 0 : pen / fa.eff;
      if (!best || ratio > best.ratio) best = { face, ratio, x: e.x + px * c - py * s, y: e.y + px * s + py * c };
    }
    return best || { face: 'front', ratio: 0, x: e.x, y: e.y };
  }
  // A point on e's tracks for t to shoot at: on the side facing t, opposite t along the hull. Null when t is
  // too far round to the front or rear (the shot would glance off the side or hit the end plate instead).
  function trackSpot(t, e) {
    const c = Math.cos(e.hullA), s = Math.sin(e.hullA);
    const lx = (t.x - e.x) * c + (t.y - e.y) * s, ly = -(t.x - e.x) * s + (t.y - e.y) * c;   // t in e's frame
    const sd = ly >= 0 ? 1 : -1, px = clamp(lx, -e.hl * 0.6, e.hl * 0.6), py = sd * e.hw * 0.85;
    const dx = lx - px, dy = ly - py, d = Math.hypot(dx, dy) || 1;
    if (Math.abs(dy) / d < 0.45) return null;
    return { x: e.x + px * c - py * s, y: e.y + px * s + py * c };
  }
  const isHeavy = c => !!CATS[c.cat] && !!CATS[c.cat].heavy;
  function botThink(t, dt) {
    const ai = t.ai, c = t.cls;
    if (ARMOR.REPAIR_KIT.enabled && phase === 'play' && time >= (t.kitAt || 0) && ARMOR.COMPONENT_IDS.some(k => t.parts[k].down > 4)) t.useKit();
    const sight = 900 * t.fov * COND.sightOf(cond);   // night, fog and rain shorten it (not for a vehicle showing lights)
    if (c.support) { truckThink(t, dt, sight); return; }
    ai.timer -= dt;
    if (ai.timer <= 0) {
      ai.timer = rand(0.25, 0.45);
      let best = null, bd = sight;
      for (const e of tanks) {
        if (!e.alive || e.team === t.team) continue;
        // targets behind a house count as further away, so bots prefer ones they can actually hit,
        // and so do ones whose armour they can't get through from here; a scout's mark extends the reach
        const ws = weakSpot(t, e);
        // (a heavy it can't penetrate is still worth engaging: it works round to the side for the tracks, then
        // on toward the rear)
        const tracksTarget = ws.ratio < 1 && isHeavy(e.cls);
        const d = Math.hypot(e.x - t.x, e.y - t.y) * (bldLine(t.x, t.y, e.x, e.y) ? 1.6 : 1)
          * (ws.ratio >= 1 ? 1 : tracksTarget ? 1.3 : ws.ratio >= 0.7 ? 1.6 : 2.6)
          / (isSpotted(t.team, e) ? SPOT_REACH : 1)
          * (!isSpotted(t.team, e) ? coverOf(e) : 1)   // hard to pick out among the trees or against a hedge
          * seenFar(e);   // headlights or a flare in the dark: seen as far as on a clear day
        if (d < bd) { bd = d; best = e; }
      }
      ai.tgt = best;
      // headlights: on in the dark while there's nothing to shoot at, off the moment there is
      t.lights = COND.HEADLIGHTS.enabled && !best && COND.darkOf(cond);
      // scouts mark the nearest enemy they can see that isn't marked already
      if (ai.scout && time >= ai.markT && phase === 'play') {
        let m = null, md = sight;
        for (const e of tanks) {
          if (!e.alive || e.team === t.team || isSpotted(t.team, e)) continue;
          const d = Math.hypot(e.x - t.x, e.y - t.y);
          if (d < md && !bldLine(t.x, t.y, e.x, e.y)) { md = d; m = e; }
        }
        if (m) {
          ai.markT = time + SCOUT_MARK_EVERY;
          spotted[t.team].set(m, time + SPOT_TIME);
          const mk = { e: 'mk', x: r1(m.x), y: r1(m.y), c: m.cls.cat, by: t.name };
          for (const k of tanks) if (k.client && k.team === t.team) pev(k, mk);
        }
      }
      // only plink at nearby obstacles; bots no longer drive off to farm them
      let bo = null, bs = 0;
      for (const o of obstacles) {
        if (o.dead || o.team === t.team || (o.W && (o.T.shellsPass || o.W.hidden))) continue;   // no use shelling traps; mines it can't see
        const d = Math.hypot(o.x - t.x, o.y - t.y);
        if (d > (o.E ? sight * 0.8 : 480) || (o.E && bldLine(t.x, t.y, o.x, o.y))) continue;
        const s = (o.E ? 3 : o.T.explosive ? 2 : 1) / (d + 150);
        if (s > bs) { bs = s; bo = o; }
      }
      ai.ob = bo;
      // a gun that has just fired at it: return fire with the main gun, ahead of any vehicle not much closer
      ai.gunTgt = null;
      const sb = ai.shotBy;
      if (sb && !sb.o.dead && time - sb.at < GUN_REPLY_TIME) {
        const gd = Math.hypot(sb.o.x - t.x, sb.o.y - t.y);
        if (gd < sight * 1.3 && !bldLine(t.x, t.y, sb.o.x, sb.o.y) && (!best || gd * 0.6 < bd)) {
          ai.gunTgt = sb.o; ai.tgt = null; ai.ob = sb.o;
        }
      }
    }
    ai.objT -= dt;
    const curObj = points[ai.obj];
    // its platoon's say: an order's point, or the bot leader's (sg.x: an area of its own to go to, below)
    const sg = platoons.goal(t);
    const formed = !!(sg && sg.formation);   // in formation: it keeps its place, only shooting
    if (formed) { sg.x = clamp(sg.x, 60, WORLD - 60); sg.y = clamp(sg.y, 60, WORLD - 60); }   // (a place off the map's edge)
    if (sg && sg.obj >= 0) ai.obj = sg.obj;
    // re-plan periodically, or at once if our objective was just secured and is quiet
    else if (ai.objT <= 0 || !curObj || !curObj.active || (curObj.owner === t.team && !curObj.contested && Math.abs(curObj.prog) >= 0.999 && !ai.defender && ai.objT < 8)) {
      ai.objT = rand(9, 16);
      ai.obj = pickObjective(t);
    }
    ai.errT -= dt;
    if (ai.errT <= 0) { ai.errT = rand(0.3, 0.8); ai.err = rand(-1, 1) * (1 - ai.skill) * 0.22; }
    ai.strafeT -= dt;
    if (ai.strafeT <= 0) { ai.strafeT = rand(1, 3); ai.strafe *= -1; }

    let mx = 0, my = 0, ax = t.x + Math.cos(t.turA) * 200, ay = t.y + Math.sin(t.turA) * 200, fire = false, fire2 = false, turOk = false;
    if (t.hp < t.maxHp * (ai.scout ? 0.5 : 0.3) && ai.tgt) ai.retreat = true;      // scouts pull out earlier
    const rks = rearsOf(t.team), rear = rks.length ? REARS[rks.reduce((a, b) => (Math.hypot(REARS[a].x - t.x, REARS[a].y - t.y) < Math.hypot(REARS[b].x - t.x, REARS[b].y - t.y) ? a : b))] : null;
    if (t.hp > t.maxHp * 0.75 || !rear || Math.hypot(rear.x - t.x, rear.y - t.y) < 500) ai.retreat = false;
    if (phase !== 'play') { ai.retreat = false; }

    const e = ai.tgt && ai.tgt.alive && tanks.includes(ai.tgt) ? ai.tgt : null;
    const reach = e && isSpotted(t.team, e) ? sight * SPOT_REACH : sight;     // how far out it will engage e
    const gunSpd = t.bSpd * c.guns[0].spd;
    const aimAt = (x, y, vx, vy) => {
      const d = Math.hypot(x - t.x, y - t.y);
      const tt = d / gunSpd;
      const a = Math.atan2(y + vy * tt - t.y, x + vx * tt - t.x) + ai.err;
      ax = t.x + Math.cos(a) * d; ay = t.y + Math.sin(a) * d;
      turOk = Math.abs(angDiff(t.turA, a)) < 0.16;                            // the turret (a second gun) bears
      const ga = c.hullGun ? t.hullA + t.gunRel : t.turA;                     // the main gun: turret or sponson
      return Math.abs(angDiff(ga, a)) < (c.guns[0].kind === 'mg' ? 0.35 : 0.16);
    };

    let holdFace = false, spot = null;
    if (e) {
      spot = weakSpot(t, e);
      t.ammoNext = 'ap';
      if (spot.ratio < 1 && t.ammoAPCR > 0) {
        const s2 = weakSpot(t, e, ARMOR.apcrPenOf(t.clsId));
        if (s2.ratio >= 1) { spot = s2; t.ammoNext = 'apcr'; }
      }
      // a heavy it can't get through anywhere: shoot its tracks (side hits break them even without
      // penetrating) to pin it down, while still working round toward its side and rear (below)
      if (spot.ratio < 1 && isHeavy(e.cls) && e.parts && !ARMOR.COMPONENTS.tracks.disabled && !(e.parts.tracks.down > 0)) {
        const tr = trackSpot(t, e);
        if (tr) { spot = { face: 'tracks', ratio: spot.ratio, x: tr.x, y: tr.y }; t.ammoNext = 'ap'; }
      }
    }
    if (ai.retreat) {
      const via = WATER.route(t.x, t.y, rear.x, rear.y) || rear;      // over a bridge if there's water in the way
      const rx = via.x - t.x, ry = via.y - t.y, rd = Math.hypot(rx, ry) || 1;
      mx = rx / rd; my = ry / rd;
      if (e) { const ok = Math.hypot(e.x - t.x, e.y - t.y) < reach * 0.8; fire = aimAt(spot.x, spot.y, e.vx, e.vy) && ok; fire2 = turOk && ok; }
    } else {
      // drive to the objective (or where its platoon wants it); turrets keep shooting on the way
      const area = sg && sg.x != null ? sg : null, p = area ? null : points[ai.obj];
      let onObj = false;
      if (area) {
        const via = WATER.route(t.x, t.y, area.x, area.y);
        const gx = via ? via.x : area.x, gy = via ? via.y : area.y;
        const dx = gx - t.x, dy = gy - t.y, d = Math.hypot(dx, dy);
        onObj = Math.hypot(area.cx - t.x, area.cy - t.y) < area.r * 0.8;
        const go = formed ? Math.min(1, d / 120 + 0.4) : Math.min(1, d / 200 + 0.3);
        if (d > (formed ? 25 : 50)) { mx = dx / d * go; my = dy / d * go; }   // ease into its station
      } else if (p) {
        const via = WATER.route(t.x, t.y, p.x + ai.ox, p.y + ai.oy);    // over a bridge if there's water in the way
        const gx = via ? via.x : p.x + ai.ox, gy = via ? via.y : p.y + ai.oy;
        const dx = gx - t.x, dy = gy - t.y, d = Math.hypot(dx, dy);
        onObj = Math.hypot(p.x - t.x, p.y - t.y) < p.r * 0.8;
        if (d > 60) { mx = dx / d; my = dy / d; }
      }
      if (sg && sg.wait && !e && !onObj) { mx *= 0.4; my *= 0.4; }   // leading its platoon: let the others close up
      const fl = ai.flash;
      if (!formed && !e && !ai.gunTgt && fl && fl.go && !fl.o.dead && time - fl.at < GUN_HUNT_TIME && c.style !== 'casemate') {
        const fd = Math.hypot(fl.o.x - t.x, fl.o.y - t.y);
        // close in until it can see the gun past any cover, then the plinking above takes over
        if (fd > sight * 0.55 || bldLine(t.x, t.y, fl.o.x, fl.o.y)) {
          const via = WATER.route(t.x, t.y, fl.o.x, fl.o.y) || fl.o;
          const hx = via.x - t.x, hy = via.y - t.y, hd = Math.hypot(hx, hy) || 1;
          mx = hx / hd; my = hy / hd;
        }
      }
      if (e) {
        const dx = e.x - t.x, dy = e.y - t.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
        const desired = botRange(c);
        // a heavy it can't penetrate: commit to it and work round for the tracks and the rear
        const hunt = c.style !== 'casemate' && spot.ratio < 1 && isHeavy(e.cls);
        // close to (or already holding) the objective: fight properly; otherwise keep pushing toward it
        if (!formed && (onObj || d < desired || c.style === 'casemate' || hunt)) {
          const radial = d > desired + 80 ? 1 : d < desired - 120 ? -1 : 0;
          if (c.style !== 'casemate' && spot.ratio < 0.9 && (d < desired + 250 || hunt)) {
            // can't get through anything it's showing us: work round to its side or rear
            mx = -uy * ai.side + ux * radial * 0.5; my = ux * ai.side + uy * radial * 0.5;
          } else if (onObj && radial > 0) { mx *= 0.3; my *= 0.3; }       // don't abandon the point to chase
          else if (area && area.hold && radial > 0) { mx *= 0.3; my *= 0.3; }   // holding an area: don't chase out of it
          else if (c.style === 'casemate') { mx = ux * radial * 0.6; my = uy * radial * 0.6; }
          else { mx = mx * 0.3 + ux * radial; my = my * 0.3 + uy * radial; }
        }
        // fighting without much driving to do: keep the (angled) front toward the enemy
        holdFace = c.style !== 'casemate' && Math.hypot(mx, my) < 0.4 && d < reach * 0.85;
        fire = aimAt(spot.x, spot.y, e.vx, e.vy) && d < reach * 0.85; fire2 = turOk && d < reach * 0.85;
      } else if (ai.ob && !ai.ob.dead) {
        const o = ai.ob;
        const ok = Math.hypot(o.x - t.x, o.y - t.y) < (o === ai.gunTgt ? sight * 1.3 : o.E ? sight * 0.8 : 480);
        fire = aimAt(o.x, o.y, o.vx, o.vy) && ok; fire2 = turOk && ok;
      }
    }
    if (phase !== 'play') { mx = my = 0; fire = fire2 = false; }
    // don't waste rounds into a wall
    if ((fire || fire2) && bldLine(t.x, t.y, ax, ay)) fire = fire2 = false;
    if (mx || my) [mx, my] = steerAround(t, mx, my);
    // Bots think in "drive toward this world direction"; translate that into hull-relative controls.
    let th = 0, rot = 0;
    const ml = Math.min(1, Math.hypot(mx, my));
    const aimHull = (c.style === 'casemate' || c.hullGun) && e && !ai.retreat && !(formed && (mx || my));   // a sponson gun aims with the hull too
    if (aimHull) {
      // casemates pivot the whole vehicle onto the target (gun first: a rear-facing one backs onto it), then
      // creep forward/back along it
      rot = clamp(angDiff(Math.atan2(ay - t.y, ax - t.x), t.hullA + (c.caseA || 0)) * 3, -1, 1);
      th = clamp(mx * Math.cos(t.hullA) + my * Math.sin(t.hullA), -1, 1);
    } else if (holdFace && e) {
      // front toward the enemy, angled off-square so the plate is effectively thicker
      rot = clamp(angDiff(Math.atan2(e.y - t.y, e.x - t.x) + ai.angleOff, t.hullA) * 3, -1, 1);
      th = clamp((mx * Math.cos(t.hullA) + my * Math.sin(t.hullA)) * 0.6, -1, 1);
    } else if (ml > 0.1) {
      const mA = Math.atan2(my, mx);
      const wheel = c.steer === 'wheel';
      // wheeled vehicles never back up to turn (their steering inverts); they keep rolling through the turn.
      // retreating from an enemy in front: reverse away, keeping the front armour toward it
      const facingFoe = e && Math.abs(angDiff(Math.atan2(e.y - t.y, e.x - t.x), t.hullA)) < 1.2;
      const rev = !wheel && (Math.abs(angDiff(mA, t.hullA)) > Math.PI * 0.62 || (ai.retreat && facingFoe && Math.abs(angDiff(mA, t.hullA)) > Math.PI * 0.4));
      const d = angDiff(rev ? mA + Math.PI : mA, t.hullA);
      rot = clamp(d * 3, -1, 1);
      const al = Math.max(0, Math.cos(d));
      th = (rev ? -1 : 1) * (wheel ? Math.max(0.55, al * al) : c.steer === 'clutch' ? Math.max(0.25, al * al) : al * al) * ml;
    }
    else if (formed && !e && sg.face != null) rot = clamp(angDiff(sg.face, t.hullA) * 2, -1, 1);   // on station: face the leader's way
    // stuck against something: back off and swing the other way for a moment
    if (Math.abs(th) > 0.3 && Math.hypot(t.vx, t.vy) < 12) ai.stuckT += dt; else ai.stuckT = Math.max(0, ai.stuckT - dt * 2);
    if (ai.stuckT > 1.2) { ai.stuckT = 0; ai.unstick = rand(0.8, 1.4); ai.unTh = -Math.sign(th); ai.side = -ai.side; }
    if (ai.unstick > 0) { ai.unstick -= dt; th = ai.unTh; rot = ai.side; }
    t.input.th = th; t.input.rot = rot;
    // bots hose close targets with the roof MG
    botMgs(t, dt);
    t.input.ax = ax; t.input.ay = ay; t.input.fire = fire;
    t.input.fire2 = c.grp2 >= 0 && fire2;          // a second main gun fires whenever the turret bears
  }

  // =====================================================================
  // Test range (a map with mode: 'range'): one dummy of every vehicle, parked in rows (MAP.dummies). Dummies
  // never move, turn or shoot, and don't regenerate; anyone's shells hit them, their own side's too. One left
  // alone for MAP.reset seconds is put right; one knocked out is back after MAP.respawn seconds.
  // =====================================================================
  function spawnDummies() {
    const L = Z.MAP.dummies || {}, cols = L.cols || 10, gap = L.gap || 320, rowGap = L.rowGap || 380;
    const face = (L.face != null ? L.face : 90) * Math.PI / 180;
    // by side, then nation, then class (light to heavy), each side starting on a fresh row
    const rows = [];
    for (const side of ['axis', 'allies']) {
      const ns = SIDE_NATIONS[side];
      const list = CLASS_IDS.filter(id => CLASSES[id].enabled && ns.includes(CLASSES[id].faction))
        .sort((a, b) => ns.indexOf(CLASSES[a].faction) - ns.indexOf(CLASSES[b].faction) || CLASSES[a].cat - CLASSES[b].cat || CLASSES[a].idx - CLASSES[b].idx);
      for (let i = 0; i < list.length; i += cols) rows.push(list.slice(i, i + cols).map(id => [side, id]));
    }
    rows.forEach((row, ri) => row.forEach(([side, id], ci) => {
      const t = new Tank(side, CLASSES[id].name, null);
      t.dummy = true; t.nation = CLASSES[id].faction; t.botRank = 2;
      t.clsId = id;
      t.homeX = clamp(L.x + (ci - (row.length - 1) / 2) * gap, 100, WORLD - 100);
      t.homeY = clamp(L.y + (ri - (rows.length - 1) / 2) * rowGap, 100, WORLD - 100);
      t.homeA = face;
      placeDummy(t);
      tanks.push(t);
    }));
  }
  // (re)place a dummy on its spot, whole and facing the way the map says
  function placeDummy(t) {
    t.reset(null);
    t.x = t.homeX; t.y = t.homeY; t.vx = t.vy = 0;
    t.hullA = t.turA = t.homeA; t.gunRel = 0;
    t.invuln = 0; t.lastHit = time;
  }
  function updateDummy(t, dt) {
    for (const k of ARMOR.COMPONENT_IDS) { const p = t.parts[k]; if (p.fxT > 0) p.fxT -= dt; }
    const hurt = t.hp < t.maxHp || ARMOR.COMPONENT_IDS.some(k => t.parts[k].down > 0 || t.parts[k].hp < t.parts[k].max);
    if (hurt && time - t.lastHit > (Z.MAP.reset || 8)) { t.hp = t.maxHp; t.resetParts(); t.dmgBy.clear(); }
    t.x = t.homeX; t.y = t.homeY; t.vx = t.vy = 0; t.hullA = t.turA = t.homeA;
  }
  // what a hit on a dummy did, for whoever fired it: damage and health left, or why it didn't go in
  function rangeReadout(b, e, hit, res, hp0) {
    const mm = `${Math.round(b.pen)} vs ${Math.round(res.eff)} mm`, face = hit.face.toUpperCase();
    let text, c;
    if (res.out === 'ric') { text = `RICOCHET · ${face} · ${Math.round(res.angle)}°`; c = '#c8c8c8'; }
    else if (res.out === 'bounce') { text = `NO PEN · ${face} · ${mm}`; c = '#c8c8c8'; }
    else {
      const dealt = Math.round(hp0 - Math.max(0, e.hp));
      text = `-${dealt} HP · ${face} · ${mm} · ` + (e.alive ? `${Math.ceil(e.hp)}/${Math.round(e.maxHp)} left` : 'KNOCKED OUT');
      c = hit.face === 'rear' ? '#ffb347' : '#ffe08a';
    }
    pev(b.owner, { e: 't', x: r1(e.x), y: r1(e.y - e.r * 1.6 - 34), text, c, s: 14 });
  }

  // =====================================================================
  // Step
  // =====================================================================
  function step(dt) {
    time += dt;
    gridBuild();
    for (const t of tanks) if (t.alive && t.isBot && !t.dummy) botThink(t, dt);
    for (const t of tanks) if (t.alive) { if (t.dummy) updateDummy(t, dt); else t.update(dt); }

    // tank <-> tank
    for (let i = 0; i < tanks.length; i++) {
      const a = tanks[i]; if (!a.alive) continue;
      for (let j = i + 1; j < tanks.length; j++) {
        const b = tanks[j]; if (!b.alive) continue;
        const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r;
        if (dx * dx + dy * dy >= rr * rr) continue;
        const d = Math.hypot(dx, dy) || 1, ov = rr - d, nx = dx / d, ny = dy / d;
        const sa = a.dummy ? 0 : b.dummy ? 1 : b.mass / (a.mass + b.mass), sb = 1 - sa;   // dummies don't budge
        a.x -= nx * ov * sa; a.y -= ny * ov * sa; b.x += nx * ov * sb; b.y += ny * ov * sb;
        a.vx -= nx * ov * 3 * sa; a.vy -= ny * ov * 3 * sa; b.vx += nx * ov * 3 * sb; b.vy += ny * ov * 3 * sb;
        if (a.team !== b.team) {
          a.damage(b.bodyDps * dt, b); b.damage(a.bodyDps * dt, a);
          if (Math.random() < dt * 20) ev({ e: 'sp', x: r1(a.x + nx * a.r), y: r1(a.y + ny * a.r) });
        }
      }
    }
    // tank <-> obstacle
    for (const t of tanks) {
      if (!t.alive) continue;
      stamp++;
      const m = t.r + 4;
      const x0 = clamp(((t.x - m) / CELL) | 0, 0, GN - 1), x1 = clamp(((t.x + m) / CELL) | 0, 0, GN - 1);
      const y0 = clamp(((t.y - m) / CELL) | 0, 0, GN - 1), y1 = clamp(((t.y + m) / CELL) | 0, 0, GN - 1);
      outer:
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
        for (const o of grid[cy * GN + cx]) {
          if (o.kind !== 'ob' || o.dead || o._st === stamp || o.T.ghost) continue;
          o._st = stamp;
          const dx = o.x - t.x, dy = o.y - t.y, rr = t.r + o.r;
          if (dx * dx + dy * dy >= rr * rr) continue;
          const d = Math.hypot(dx, dy) || 1, ov = rr - d, nx = dx / d, ny = dy / d;
          const om = o.T.mass, st = om === Infinity ? 1 : om / (om + t.mass), so = 1 - st;
          if (!t.dummy) { t.x -= nx * ov * st; t.y -= ny * ov * st; }
          o.x += nx * ov * so; o.y += ny * ov * so;
          t.vx -= nx * ov * 2 * st; t.vy -= ny * ov * 2 * st;
          o.vx += nx * ov * 3 * so; o.vy += ny * ov * 3 * so;
          if (!(o.team && o.team === t.team)) {   // no ramming damage either way between a side and its own guns
            t.damage(o.T.body * dt, o);
            damageOb(o, t.bodyDps * dt * o.T.ramTake, t);
          }
          if (!t.alive) break outer;
        }
      }
    }

    updateObstacles(dt);
    updateLobs(dt);
    updateCommand(dt);
    platoons.update(dt);
    updateBullets(dt);
    updatePoints(dt);
    updateBattle(dt);

    for (const t of tanks) if (t.isBot && !t.alive && time >= t.respawnAt) { if (t.dummy) placeDummy(t); else respawnBot(t); }
    for (const type of ['crate', 'drum', 'depot']) if (obCount[type] < OB_CAP[type] && Math.random() < dt * 6) spawnObstacle(type);
    if (obCount.bunker < OB_CAP.bunker && time >= bunkerRespawn) spawnObstacle('bunker');
    for (let i = obstacles.length - 1; i >= 0; i--) if (obstacles[i].dead) obstacles.splice(i, 1);
  }

  // =====================================================================
  // Support trucks and what they build (shared/support.js): anti-tank guns and field works
  // =====================================================================
  const BUILD = SUPPORT.BUILD;
  // t's structures of kind id standing (finished or being built); no id: its guns without a max of their own
  const builtOf = (t, id) => obstacles.reduce((n, o) => n + (!o.dead && o.owner === t && (id ? o.type === id : !!o.E && !o.E.max) ? 1 : 0), 0);
  // [how many of kind id t has standing that count against its limit, that limit]. A gun with its own max (the
  // heavy ones) counts only its own kind; the other guns share BUILD.maxAlive; each field work has its own max.
  function buildLimit(t, id) {
    const E = SUPPORT.EMPLACEMENTS[id];
    if (E) return E.max ? [builtOf(t, id), E.max] : [builtOf(t), BUILD.maxAlive];
    const W = SUPPORT.WORKS[id];
    return W ? [builtOf(t, id), W.max || Infinity] : [0, 0];
  }
  // is there room for kind id at x,y for team? (not on houses, water, other obstacles, any vehicle, or off the
  // map). Enemy mines don't count: being refused there would give them away.
  function roomFor(id, x, y, team) {
    const r = OB[id].r;
    return x > r && y > r && x < WORLD - r && y < WORLD - r && !bldHit(x, y, r + 6) && !WATER.hit(x, y, r + 4)
      && !obstacles.some(o => !o.dead && !(o.T.ghost && o.team !== team) && Math.hypot(o.x - x, o.y - y) < o.r + r + 6)
      && !tanks.some(k => k.alive && Math.hypot(k.x - x, k.y - y) < k.r + r);
  }
  // Start building kind id (default: the truck's gun) at x,y facing a (default: in front of the truck, facing
  // the way it faces). While building, a call without a kind stops it. Returns a message if it can't build.
  function startBuild(t, id, x, y, a) {
    if (!t.cls.support) return null;
    if (t.build) { if (!id) cancelBuild(t, 'Building cancelled'); return id ? 'Already building: press the build key to stop' : null; }
    if (phase !== 'play') return 'Wait for the battle to start';
    id = id || SUPPORT.buildsOf(t.clsId)[0];
    if (!SUPPORT.buildsOf(t.clsId).includes(id)) return null;
    const S = SUPPORT.structOf(id), cost = SUPPORT.costOf(id), r = OB[id].r;
    if (t.supply < cost) return t.supply <= 0 ? 'No supplies left: drive back to your rear to reload' : `Not enough supplies: the ${S.name} needs ${cost}`;
    const [up, lim] = buildLimit(t, id);
    if (up >= lim) return `${S.short || (S.max ? S.name : 'Anti-tank guns')}: you already have ${lim} standing, the most you can`;
    if (Math.hypot(t.vx, t.vy) > BUILD.still) return 'Stop the truck to build';
    if (typeof a !== 'number' || !isFinite(a)) a = t.hullA;
    if (typeof x !== 'number' || typeof y !== 'number' || !isFinite(x) || !isFinite(y)) {
      const d = t.hl + BUILD.ahead + r;
      x = t.x + Math.cos(t.hullA) * d; y = t.y + Math.sin(t.hullA) * d;
    }
    if (Math.hypot(x - t.x, y - t.y) > BUILD.reach + 1) return 'Too far from the truck';
    if (!roomFor(id, x, y, t.team)) return 'No room to build there';
    if (obstacles.some(o => !o.dead && (o.E || o.W) && !(o.W && o.W.hidden && o.team !== t.team) && Math.hypot(o.x - x, o.y - y) < BUILD.spacing))
      return 'No room: too close to another emplacement';
    const E = SUPPORT.EMPLACEMENTS[id] || null, W = SUPPORT.WORKS[id] || null;
    const o = { id: nextId++, kind: 'ob', type: id, ti: OB_TYPES.indexOf(id), T: OB[id], E, W, x, y, vx: 0, vy: 0, r,
      hp: OB[id].hp, maxHp: OB[id].hp, a, grow: 0, cd: 1.5, gunA: a, dead: false, team: t.team, owner: t };
    obstacles.push(o);
    t.build = { o, t: 0, time: SUPPORT.timeOf(id), cost };
    if (t.client) pev(t, { e: 'm', text: `${E ? 'Emplacing a' : 'Building:'} ${S.name}: keep the truck still`, d: 2 });
    return null;
  }
  // Dismantle structure id (one of t's own, if support.js lets it be) for its cost back; the truck must stay
  // still while it's taken down, like building. Returns a message if it can't.
  function startSalvage(t, id) {
    if (!t.cls.support) return null;
    if (t.build) return 'Already busy: press the build key to stop';
    if (phase !== 'play') return 'Wait for the battle to start';
    const o = obstacles.find(q => q.id === id && !q.dead);
    if (!o || o.owner !== t || !(o.E || o.W) || o.grow < 1) return 'You can only dismantle what you built';
    if (!SUPPORT.salvageOf(o.type)) return `The ${SUPPORT.structOf(o.type).name} can't be dismantled`;
    if (Math.hypot(o.x - t.x, o.y - t.y) > BUILD.reach + o.r) return 'Too far from the truck';
    if (Math.hypot(t.vx, t.vy) > BUILD.still) return 'Stop the truck to dismantle';
    t.build = { o, t: 0, time: SUPPORT.salvageTimeOf(o.type), cost: SUPPORT.costOf(o.type), salvage: true };
    if (t.client) pev(t, { e: 'm', text: `Dismantling the ${SUPPORT.structOf(o.type).name}: keep the truck still`, d: 2 });
    return null;
  }
  function cancelBuild(t, msg) {
    if (!t.build) return;
    if (!t.build.salvage) t.build.o.dead = true;   // a half-built one goes; a half-dismantled one stays
    t.build = null;
    if (msg && t.client) pev(t, { e: 'm', text: msg, d: 1.6 });
  }
  function updateBuild(t, dt) {
    if (!t.cls.support) return;
    // reload at one of your side's rears
    const carry = SUPPORT.carryOf(t.clsId);
    if (t.supply < carry && rearsOf(t.team).some(k => Math.hypot(REARS[k].x - t.x, REARS[k].y - t.y) < 320)) {
      t.supply = carry;
      if (t.client) pev(t, { e: 'm', text: `Truck reloaded: ${carry} supplies`, d: 1.6 });
    }
    const b = t.build;
    if (!b) return;
    if (b.o.dead) { t.build = null; if (t.client) pev(t, { e: 'm', text: `The ${b.o.E ? 'gun' : 'work'} was destroyed before ${b.salvage ? 'it was dismantled' : 'it was ready'}`, d: 1.8 }); return; }
    if (Math.hypot(t.vx, t.vy) > BUILD.still * 1.5 || phase !== 'play') { cancelBuild(t, 'Building stopped: the truck moved'); return; }
    b.t += dt;
    if (b.salvage) {
      if (b.t < b.time) return;
      t.build = null; b.o.dead = true;
      const got = Math.min(b.cost, carry - t.supply);
      t.supply += got;
      if (t.client) pev(t, { e: 'm', text: got < b.cost ? `Dismantled: +${got} supplies (the truck is full)` : `Dismantled: +${got} supplies`, d: 1.8 });
      return;
    }
    b.o.grow = Math.min(1, b.t / b.time);
    if (b.t >= b.time) {
      t.build = null; t.supply = Math.max(0, t.supply - b.cost);
      if (b.o.E) { t.award('Gun Emplaced', BUILD.score); t.ribbon('built'); }
      else t.award(`${b.o.W.short} Built`, b.o.W.score || 0);
    }
  }
  // a structure still being built goes if its builder is gone (or has moved on to something else)
  function builderGone(o) { return o.grow < 1 && (!o.owner || !o.owner.build || o.owner.build.o !== o); }
  // a built gun's crew: engage the nearest enemy vehicle it can see inside its arc
  function gunThink(o, dt) {
    if (o.grow < 1) { if (builderGone(o)) o.dead = true; return; }   // a builder that's gone leaves nothing behind
    if (o.E.kind === 'mortar') { mortarThink(o, dt); return; }
    const E = o.E, sight = 900 * E.fov * COND.sightOf(cond);   // the same rule as vehicles' sight
    let best = null, bd = sight;
    for (const t of tanks) {
      if (!t.alive || t.team === o.team || t.invuln > 0) continue;
      const brg = Math.atan2(t.y - o.y, t.x - o.x), inArc = Math.abs(angDiff(brg, o.a)) <= E.arc + 0.08;
      // like a bot tank: one behind a house still gets tracked (the crew lays the gun on where it'll come out),
      // it just counts as further away, so one it can actually hit comes first
      const d = Math.hypot(t.x - o.x, t.y - o.y) * (inArc ? 1 : 1.5)   // ones it must swing round for count as further
        * (bldLine(o.x, o.y, t.x, t.y) ? 1.6 : 1)
        * (!isSpotted(o.team, t) ? coverOf(t) : 1)
        / (isSpotted(o.team, t) ? SPOT_REACH : 1)
        * seenFar(t);
      if (d < bd) { bd = d; best = t; }
    }
    o.cd -= dt;
    const turn = E.traverse * Math.PI / 180 * TRAVERSE_MULT * dt, spd = 620 * E.gun.spd;
    if (!best) { o.gunA = angDiff(turnToward(o.gunA, o.a, turn * 0.5), 0); return; }
    const d = Math.hypot(best.x - o.x, best.y - o.y), tt = d / spd;
    let ta = Math.atan2(best.y + best.vy * tt - o.y, best.x + best.vx * tt - o.x);
    // outside the arc: the crew heaves the trails round, slowly, until it's inside
    if (Math.abs(angDiff(ta, o.a)) > E.arc * 0.85) o.a = angDiff(turnToward(o.a, ta, E.shift * Math.PI / 180 * dt), 0);
    ta = o.a + clamp(angDiff(ta, o.a), -E.arc, E.arc);
    o.gunA = angDiff(turnToward(o.gunA, ta, turn), 0);
    if (o.cd > 0 || Math.abs(angDiff(o.gunA, ta)) > 0.04) return;
    if (bldLine(o.x, o.y, best.x, best.y)) return;   // laid on it, but a house is in the way: wait for it to come out
    o.cd = E.reload;
    const fa = o.gunA + (Math.random() - 0.5) * 2 * E.gun.spread, L = o.r * E.barrel[0] * 0.95;
    const mx = o.x + Math.cos(o.gunA) * L, my = o.y + Math.sin(o.gunA) * L;
    const owner = o.owner && tanks.includes(o.owner) ? o.owner : o;
    bullets.push({ id: nextId++, x: mx, y: my, a: fa, vx: Math.cos(fa) * spd, vy: Math.sin(fa) * spd,
      r: Math.max(3, E.calMm / 20), dmg: 13 * E.gun.dmg * DMG_MULT.shell, hp: 13 * 1.2, team: o.team, owner, src: o, via: E.name,
      life: 1.45 * E.gun.range, kind: 'shell', pen: E.penMm, cal: E.calMm, splash: 0, accel: 0, maxSpd: spd * 1.15, hits: [] });
    ev({ e: 'gf', x: r1(mx), y: r1(my), a: r3(fa), mm: E.calMm });
    // the flash gives it away: the vehicle it's shooting at knows exactly where it is, and enemy bots nearby
    // that see the flash may go and look for it
    if (best.ai) best.ai.shotBy = { o, at: time };
    for (const k of tanks) {
      if (!k.ai || !k.alive || k.team === o.team || k.cls.support) continue;
      const kd = Math.hypot(k.x - o.x, k.y - o.y);
      if (kd < GUN_FLASH_SEEN && (!k.ai.flash || k.ai.flash.o !== o)) k.ai.flash = { o, at: time, go: Math.random() < GUN_HUNT_CHANCE };
      else if (k.ai.flash && k.ai.flash.o === o) k.ai.flash.at = time;
    }
  }
  // What each kind of field work does every tick (support.js WORKS effect), once it's finished. Adding an
  // effect: a function here, and a work in support.js that names it.
  const WORK_EFFECTS = {
    block() {},   // tank traps: the collision code does it all
    // a mine: the first enemy vehicle over it sets it off; it wrecks the tracks and hurts the hull
    mine(o) {
      const W = o.W;
      for (const t of tanks) {
        if (!t.alive || t.team === o.team || t.dummy || t.invuln > 0) continue;
        if (Math.hypot(t.x - o.x, t.y - o.y) > o.r + t.r * 0.5) continue;
        o.dead = true;
        const by = o.owner && tanks.includes(o.owner) && o.owner.team === o.team ? o.owner : o;   // the builder gets the credit
        ev({ e: 'x', x: r1(o.x), y: r1(o.y), s: 46 });
        ev({ e: 'd', x: r1(o.x), y: r1(o.y), o: o.ti, r: o.r });
        if (W.tracks && !ARMOR.COMPONENTS.tracks.disabled) partDamage(t, 'tracks', t.parts.tracks.max + 1, by, { x: t.x, y: t.y }, 1);
        if (by !== o) by.via = W.name;
        t.damage(t.maxHp * W.dmg, by, false, true);
        if (by !== o) { by.via = null; if (by.client) pev(by, { e: 'm', text: `Your mines hit a ${t.cls.name}`, d: 1.8 }); by.award('Mine Hit', W.score * 2); }
        if (t.client) pev(t, { e: 't', x: r1(t.x), y: r1(t.y - 40), text: 'MINE!', c: '#ff6a4a', s: 18 });
        return;
      }
    },
    // a repair depot: your side's vehicles in range patch their hull up and get destroyed components back sooner
    repair(o, dt) {
      const W = o.W;
      for (const t of tanks) {
        if (!t.alive || t.team !== o.team || t.depotAt === time) continue;
        if (Math.hypot(t.x - o.x, t.y - o.y) > W.radius) continue;
        t.depotAt = time;   // one depot's worth, however many are in reach
        t.hp = Math.min(t.maxHp, t.hp + t.maxHp * W.hpRate * dt);
        for (const k of ARMOR.COMPONENT_IDS) { const p = t.parts[k]; if (p.down > 0) p.down = Math.max(0.001, p.down - dt * (W.fix - 1)); }
      }
    },
  };
  // an ammunition dump: your side's vehicles in range reload (and change belts and magazines) faster
  WORK_EFFECTS.reload = (o, dt) => {
    const W = o.W, extra = dt * (W.speed - 1);
    for (const t of tanks) {
      if (!t.alive || t.team !== o.team || t.dumpAt === time) continue;
      if (Math.hypot(t.x - o.x, t.y - o.y) > W.radius) continue;
      t.dumpAt = time;   // one dump's worth, however many are in reach
      for (let i = 0; i < t.cds.length; i++) if (t.cds[i] > 0) t.cds[i] = Math.max(0, t.cds[i] - extra);
      if (t.mgMag) for (let i = 0; i < t.mgMag.length; i++) if (t.mgMag[i] > 0) t.mgMag[i] = Math.max(0.001, t.mgMag[i] - extra);
    }
  };
  // a supply node: adds to its side's commander stockpile, unless an enemy vehicle is close
  const nodeFeeds = o => !o.dead && o.W && o.W.effect === 'supply' && o.grow >= 1
    && !tanks.some(e => e.alive && e.team !== o.team && Math.hypot(e.x - o.x, e.y - o.y) < o.W.safe);
  WORK_EFFECTS.supply = (o, dt) => {
    if (!COMMAND_ON || phase !== 'play' || stock[o.team] == null || !nodeFeeds(o)) return;
    fillStock(o.team, o.W.income * dt);
  };
  WORK_EFFECTS.hq = () => {};   // a forward HQ: deploying there is in checkHq / placeAt
  // a finished forward HQ of team's that no enemy is near enough to make unsafe
  const hqOk = o => !o.dead && o.W && o.W.effect === 'hq' && o.grow >= 1
    && !tanks.some(e => e.alive && e.team !== o.team && Math.hypot(e.x - o.x, e.y - o.y) < o.W.safe);
  // the spawn code a deployment at HQ o counts as for reserves and nations: the nearest of its side's live rears
  function hqProxy(o) {
    const ks = rearsOf(o.team);
    if (!ks.length) return null;
    const k = ks.reduce((a, b) => (Math.hypot(REARS[a].x - o.x, REARS[a].y - o.y) <= Math.hypot(REARS[b].x - o.x, REARS[b].y - o.y) ? a : b));
    return -1 - k;
  }
  // a deploy request naming an HQ (by id): the HQ to set the vehicle down at, or null (with a message) if it can't be
  function checkHq(t, id, team) {
    if (id == null) return null;
    const o = obstacles.find(q => q.id === id && q.W && q.W.effect === 'hq');
    if (o && o.team === team && hqOk(o) && hqProxy(o) != null) return o;
    pev(t, { e: 'm', text: o && !o.dead && o.team === team ? 'Enemies are too close to that HQ — deploying elsewhere' : 'That HQ is gone — deploying elsewhere', d: 3 });
    return null;
  }
  function workThink(o, dt) {
    if (o.grow < 1) { if (builderGone(o)) o.dead = true; return; }
    const f = WORK_EFFECTS[o.W.effect];
    if (f) f(o, dt);
  }
  // How bot trucks use each kind of structure: w how often they pick it; where along the line from their rear
  // through the objective: back x the objective's radius (+ extra, a random range) toward home (negative: out
  // in front, on the enemy's side), and up to side x the radius off to one side.
  const BOT_PLANS = {
    gun:      { w: 5,   back: 1,    extra: [40, 160],  side: 0.8 },   // a little behind the objective
    traps:    { w: 1.2, back: -0.6, extra: [-40, 60],  side: 1 },     // across the enemy's way in
    mines:    { w: 1.5, back: -0.8, extra: [-60, 40],  side: 1 },
    workshop: { w: 1,   back: 1.4,  extra: [120, 240], side: 0.5 },   // well back, where damaged vehicles fall back to
    ammo:     { w: 0.8, back: 1.2,  extra: [100, 200], side: 0.6 },
    hq:       { w: 0.4, back: 2,    extra: [200, 350], side: 0.4 },   // well behind, out of harm's way
    supply:   { w: 0.8, back: 1.8,  extra: [180, 320], side: 0.5 },   // behind, where the enemy won't get near it
  };
  const planOf = id => (SUPPORT.EMPLACEMENTS[id] ? 'gun' : id);
  // A mortar's crew: every so often, pick the nearest enemy vehicle in range that the side knows about (it sees it,
  // it's spotted, or a vehicle of the side sees it; buildings don't matter to a lobbed bomb), swing the tube
  // round and fire at where it is now.
  function mortarThink(o, dt) {
    const E = o.E;
    o.cd -= dt;
    o.scanT = (o.scanT || 0) - dt;
    if (o.scanT <= 0) {
      o.scanT = 0.5;
      const sight = 900 * E.fov * COND.sightOf(cond);
      let best = null, bd = Infinity;
      for (const t of tanks) {
        if (!t.alive || t.team === o.team || t.invuln > 0) continue;
        const d = Math.hypot(t.x - o.x, t.y - o.y);
        if (d < E.minRange || d > E.maxRange || d >= bd) continue;
        const far = seenFar(t);
        const known = isSpotted(o.team, t) || (d * far < sight / coverOf(t) && !bldLine(o.x, o.y, t.x, t.y))
          || tanks.some(k => k.alive && k.team === o.team && Math.hypot(k.x - t.x, k.y - t.y) * far < 900 * k.fov * COND.sightOf(cond) / coverOf(t) && !bldLine(k.x, k.y, t.x, t.y));
        if (known) { bd = d; best = t; }
      }
      o.tgt = best;
    }
    const tg = o.tgt && o.tgt.alive ? o.tgt : null;
    const turn = E.traverse * Math.PI / 180 * dt;
    if (!tg) { o.tgt = null; return; }
    const ta = Math.atan2(tg.y - o.y, tg.x - o.x);
    o.gunA = angDiff(turnToward(o.gunA, ta, turn), 0); o.a = o.gunA;
    if (o.cd > 0 || Math.abs(angDiff(o.gunA, ta)) > 0.05) return;
    const d = Math.hypot(tg.x - o.x, tg.y - o.y);
    if (d < E.minRange || d > E.maxRange) return;
    o.cd = E.reload;
    // where it lands: the target's spot now, scattered by up to scatter x the distance
    const sc = Math.sqrt(Math.random()) * E.scatter * d, sa = rand(0, TAU);
    const tx = clamp(tg.x + Math.cos(sa) * sc, 0, WORLD), ty = clamp(tg.y + Math.sin(sa) * sc, 0, WORLD);
    const f = clamp((d - E.minRange) / (E.maxRange - E.minRange), 0, 1), dur = lerp(E.flight[0], E.flight[1], f);
    const owner = o.owner && tanks.includes(o.owner) ? o.owner : o;
    const id = nextId++;
    lobs.push({ id, tx, ty, t: 0, dur, E, team: o.team, owner, src: o });
    // the launch (at the tube) and the bomb's flight and landing marker (at the target), so both ends are seen
    const lob = { id, sx: r1(o.x), sy: r1(o.y), tx: r1(tx), ty: r1(ty), d: r2(dur), s: E.splash, mm: E.calMm, t: o.team };
    ev(Object.assign({ e: 'mf', x: r1(o.x), y: r1(o.y) }, lob));
    ev(Object.assign({ e: 'ml', x: r1(tx), y: r1(ty) }, lob));
    if (tg.ai && Math.random() < 0.5) tg.ai.shotBy = { o, at: time };
  }
  function updateLobs(dt) {
    for (let i = lobs.length - 1; i >= 0; i--) {
      const L = lobs[i];
      if ((L.t += dt) < L.dur) continue;
      lobs.splice(i, 1);
      if (phase !== 'play') continue;
      // a bomb with a fuze: it lands, lies there and goes off a moment later
      if (L.E.fuze) { fuzes.push({ x: L.tx, y: L.ty, at: time + L.E.fuze, E: L.E, team: L.team, owner: L.owner }); ev({ e: 'bl', x: r1(L.tx), y: r1(L.ty), id: L.id, f: L.E.fuze }); continue; }
      burst(L.tx, L.ty, L.E, L.team, L.owner);
    }
    for (let i = fuzes.length - 1; i >= 0; i--) {
      const F = fuzes[i];
      if (time < F.at) continue;
      fuzes.splice(i, 1);
      if (phase === 'play') burst(F.x, F.y, F.E, F.team, F.owner);
    }
  }
  function burst(x, y, E, team, owner) {
    if (owner && owner.kind === 'tank') owner.via = E.name;   // so a kill names the mortar or the strike
    explode(x, y, E.splash, E.dmg, team, owner);
    if (owner && owner.kind === 'tank') owner.via = null;
  }
  // ---------- the commander ----------
  // The stockpile fills; strikes on their way attack as the aircraft reach the target area (a pill along their
  // heading, command.js STRIKES). As the flight reaches its near end, each aircraft picks an enemy vehicle in the
  // area to go for (those nearest the way in first, or with aim 'centre' those nearest the aim point; spread over the flight; with more aircraft than targets some double
  // up), or with nothing there a spot in a lane of its own. It drops its salvo as it passes over, aimed where the
  // target is by then: each bomb is let go `fall` seconds before it lands, a little short (it carries on forward).
  function updateCommand(dt) {
    if (!COMMAND_ON) return;
    for (const s of TEAM_IDS) if (cmdr[s] && (!tanks.includes(cmdr[s]) || cmdr[s].team !== s)) cmdr[s] = null;   // left, or switched sides
    // a side with no human players: one of its bots takes command (and keeps it until a player takes over)
    for (const s of TEAM_IDS) if (!cmdr[s] && !tanks.some(t => t.client && t.team === s)) cmdr[s] = tanks.find(t => t.isBot && !t.dummy && t.team === s) || null;
    if (phase !== 'play') { strikes.length = 0; return; }
    for (const s of TEAM_IDS) if (cmdr[s] && cmdr[s].isBot) botCommand(s);
    const C = CMD.COMMAND;
    for (const s of TEAM_IDS) {
      const held = points.filter(p => p.owner === s).length, base = C.income + C.perPoint * held;
      fillStock(s, base * dt);
      gain[s] = base + obstacles.reduce((m, o) => m + (o.team === s && nodeFeeds(o) ? o.W.income : 0), 0);   // (the nodes add theirs in workThink)
    }
    for (let i = lights.length - 1; i >= 0; i--) if (time >= lights[i].end) lights.splice(i, 1);
    for (let i = strikes.length - 1; i >= 0; i--) {
      const k = strikes[i], S = k.S;
      if (S.kind === 'barrage') { barrageRun(k); if (k.next >= S.shells && time >= k.end) strikes.splice(i, 1); continue; }
      if (S.kind === 'flare') { flareRun(k); if (k.next >= S.flares) strikes.splice(i, 1); continue; }
      if (S.kind === 'recon') { reconRun(k); if (time >= k.t0 + S.delay + S.length / S.speed) strikes.splice(i, 1); continue; }
      if (S.strafe) strafeRun(k);
      if (!k.runs) { if (time >= k.t0 + S.delay - S.fall) planStrike(k); else continue; }
      for (const r of k.runs) while (r.n < S.bombsPer && time >= r.at - S.fall + r.n * S.salvoGap) dropBomb(k, r, r.n++);
      if (k.runs.every(r => r.n >= S.bombsPer) && time >= k.t0 + S.delay) strikes.splice(i, 1);
    }
  }
  // Strafing on the way in (STRIKES strafe): for the last `time` seconds before the flight reaches the area, every
  // so often each aircraft fires a burst at the nearest enemy vehicle ahead of it in its sights (near..far ahead,
  // within width either side of its track), or with none there into the ground ahead. A burst is `rounds` rounds
  // walked along the heading over `len`; each that lands on an enemy vehicle does dmg. Each aircraft flies its own
  // lane across the area's width.
  function strafeRun(k) {
    const S = k.S, F = S.strafe, tArr = k.t0 + S.delay;
    if (time < tArr - F.time * k.wx.strafe || time >= tArr) return;   // bad weather: less of it
    if (!k.sf) k.sf = Array.from({ length: S.planes }, () => time + rand(0, F.every));
    const ca = Math.cos(k.a), sa = Math.sin(k.a), back = S.length / 2 + S.speed * (tArr - time);
    const owner = k.owner && tanks.includes(k.owner) ? k.owner : null;
    // each aircraft fires from its place in the formation (command.js formSlot), on the ground under it
    const A = CMD.AIRCRAFT[k.na] || Object.values(CMD.AIRCRAFT)[0], gap = A.span * CMD.AIR_SCALE;
    for (let i = 0; i < S.planes; i++) {
      if (time < k.sf[i]) continue;
      k.sf[i] = time + F.every * rand(0.8, 1.2);
      const [fa, fs] = CMD.formSlot(i, S.planes), b = back - fa * gap, v = fs * gap;
      const px = k.x - ca * b - sa * v, py = k.y - sa * b + ca * v;
      let best = null, bd = Infinity;
      for (const t of tanks) {
        if (!t.alive || t.team === k.team) continue;
        const dx = t.x - px, dy = t.y - py, u = dx * ca + dy * sa;
        if (u >= F.near && u <= F.far && Math.abs(-dx * sa + dy * ca) <= F.width && u < bd) { bd = u; best = t; }
      }
      if (best && Math.random() < k.wx.miss) best = null;   // couldn't make it out: into the ground ahead
      const u0 = (F.near + F.far) / 2, ax = best ? best.x : px + ca * u0, ay = best ? best.y : py + sa * u0;
      const hits = [];
      if (owner) owner.via = S.name;   // so a kill names the strike
      for (let j = 0; j < F.rounds; j++) {
        const f = F.rounds > 1 ? j / (F.rounds - 1) - 0.5 : 0, jr = Math.sqrt(Math.random()) * F.spread, ja = rand(0, TAU);
        const ix = clamp(ax + ca * f * F.len + Math.cos(ja) * jr, 0, WORLD), iy = clamp(ay + sa * f * F.len + Math.sin(ja) * jr, 0, WORLD);
        hits.push([r1(ix), r1(iy)]);
        for (const t of tanks) if (t.alive && t.team !== k.team && Math.hypot(t.x - ix, t.y - iy) < t.r) t.damage(F.dmg, owner);
      }
      if (owner) owner.via = null;
      ev({ e: 'sf', x: r1(ax), y: r1(ay), sx: r1(px), sy: r1(py), p: hits, t: k.team, na: k.na, f: k.fid, i });   // f, i: which flight, which aircraft   // na: whose guns (command.js AIRCRAFT)
    }
  }
  // An artillery barrage (kind 'barrage'): the guns fire in salvos of `salvo` shells, spread evenly over `duration`
  // from t0 + delay, each salvo's shells landing within `ragged` seconds of each other at random spots in the area.
  // Everyone hears a salvo fire, far off, `tof` seconds before it lands (the 'af' event). Each shell comes in fast
  // and low from the side's guns behind the area (along the heading); its landing marker shows for its last `fall`
  // seconds.
  function barrageRun(k) {
    const S = k.S, ca = Math.cos(k.a), sa = Math.sin(k.a);
    if (!k.plan) {   // when each salvo fires, and when each of its shells lands
      const n = Math.ceil(S.shells / (S.salvo || 1));
      k.plan = [];
      for (let i = 0; i < n; i++) {
        const land = k.t0 + S.delay + (n > 1 ? S.duration * i / (n - 1) : 0), m = Math.min(S.salvo || 1, S.shells - i * (S.salvo || 1));
        k.plan.push({ fire: land - Math.min(S.tof || 0, S.delay), fired: false, n: m, lands: Array.from({ length: m }, () => land + rand(0, S.ragged || 0)).sort((x, y) => x - y) });
      }
      k.next = 0;
      // from the first shell landing to the last (how much of it is left: strikeLeft)
      k.first = Math.min(...k.plan.map(sv => sv.lands[0])); k.end = Math.max(...k.plan.map(sv => sv.lands[sv.lands.length - 1]));
    }
    for (const sv of k.plan) {
      if (!sv.fired && time >= sv.fire) { sv.fired = true; ev(gunsFire(k, sv.n)); }
      while (sv.lands.length && time >= sv.lands[0] - S.fall) {
        sv.lands.shift(); k.next++;
        const [tx, ty] = pillSpot(k);
        const sx = tx - ca * S.incoming, sy = ty - sa * S.incoming;
        const owner = k.owner && tanks.includes(k.owner) ? k.owner : null, id = nextId++;
        lobs.push({ id, tx, ty, t: 0, dur: S.fall, E: { name: S.name, splash: S.splash, dmg: S.dmg }, team: k.team, owner, src: null });
        // k 's': an artillery shell, seen only for its last `flight` seconds (fl)
        ev({ e: 'ml', x: r1(tx), y: r1(ty), id, sx: r1(sx), sy: r1(sy), tx: r1(tx), ty: r1(ty), d: r2(S.fall), s: S.splash, mm: S.mm, k: S.round === 'rocket' ? 'r' : 's', fl: S.flight, t: k.team, mk: S.mark });
      }
    }
  }
  // the 'af' event: n of strike k's guns firing (heard by everyone), with where the guns are (gx, gy: well back
  // from the area along the heading, so the sound comes from that side) and their calibre
  const GUNS_BACK = 3000;
  const gunsFire = (k, n) => ({ e: 'af', n, t: k.team, mm: k.S.mm || 105, r: k.S.round === 'rocket' ? 1 : 0,
    gx: r1(k.x - Math.cos(k.a) * GUNS_BACK), gy: r1(k.y - Math.sin(k.a) * GUNS_BACK) });
  // a random spot in strike k's area, bunched toward the centre by S.cluster
  function pillSpot(k) {
    const S = k.S, ca = Math.cos(k.a), sa = Math.sin(k.a);
    for (let n = 0; n < 20; n++) {
      const off = () => (Math.random() < 0.5 ? -1 : 1) * Math.pow(Math.random(), S.cluster || 1) / 2;
      const u = off() * S.length, v = off() * S.width, x = k.x + ca * u - sa * v, y = k.y + sa * u + ca * v;
      if (inPill(k, x, y)) return [clamp(x, 0, WORLD), clamp(y, 0, WORLD)];
    }
    return [clamp(k.x, 0, WORLD), clamp(k.y, 0, WORLD)];
  }
  // Illumination (kind 'flare'): star shells burst over random spots in the area, spread evenly over `duration`
  // from t0 + delay, each lighting `light` round it for `burn` seconds (lights). Everyone hears each one fired.
  function flareRun(k) {
    const S = k.S;
    if (!k.plan) {
      k.plan = Array.from({ length: S.flares }, (_, i) => k.t0 + S.delay + (S.flares > 1 ? S.duration * i / (S.flares - 1) : 0));
      k.fired = 0; k.next = 0;
      k.first = k.plan[0]; k.end = k.plan[k.plan.length - 1];   // the first flare to the last
    }
    while (k.fired < S.flares && time >= k.plan[k.fired] - Math.min(S.tof || 0, S.delay)) { k.fired++; ev(gunsFire(k, 1)); }
    while (k.next < S.flares && time >= k.plan[k.next]) {
      k.next++;
      const [x, y] = pillSpot(k);
      lights.push({ x, y, r: S.light, end: time + S.burn, burn: S.burn, team: k.team });
    }
  }
  // A reconnaissance flight (kind 'recon'): as the aircraft flies the length of the area, each enemy vehicle in
  // the area it passes over (abreast of it, within the area's width) is marked for its side for `reveal` seconds,
  // and that side's players get a marker that follows it. Poor visibility: it may not make one out.
  function reconRun(k) {
    const S = k.S, tIn = k.t0 + S.delay;
    if (time < tIn) return;
    const pu = -S.length / 2 + S.speed * (time - tIn);   // where the aircraft is, along the area
    k.seen = k.seen || new Set();
    for (const e of tanks) {
      if (!e.alive || e.team === k.team || k.seen.has(e)) continue;
      const p = inPill(k, e.x, e.y);
      if (!p || p.u > pu) continue;   // not in the area, or the aircraft isn't over it yet
      k.seen.add(e);
      if (Math.random() < k.wx.miss) continue;   // couldn't make it out
      spotted[k.team].set(e, Math.max(spotted[k.team].get(e) || 0, time + S.reveal));
      const mk = { e: 'mk', x: r1(e.x), y: r1(e.y), c: e.cls.cat, by: S.short, id: e.id, d: S.reveal };
      for (const o of tanks) if (o.client && o.team === k.team) pev(o, mk);
    }
  }
  // (u, v): along the heading and across it, from the area's centre; null if (x, y) is outside the pill
  function inPill(k, x, y) {
    const S = k.S, ca = Math.cos(k.a), sa = Math.sin(k.a), dx = x - k.x, dy = y - k.y;
    const u = dx * ca + dy * sa, v = -dx * sa + dy * ca, R = S.width / 2, over = Math.max(0, Math.abs(u) - (S.length / 2 - R));
    return over * over + v * v <= R * R ? { u, v } : null;
  }
  function planStrike(k) {
    const S = k.S, R = S.width / 2;
    const foes = tanks.filter(t => t.alive && t.team !== k.team).map(t => ({ t, p: inPill(k, t.x, t.y) })).filter(o => o.p)
      .sort(S.aim === 'centre' ? (a, b) => Math.hypot(a.p.u, a.p.v) - Math.hypot(b.p.u, b.p.v) : (a, b) => a.p.u - b.p.u);
    k.runs = [];
    for (let i = 0; i < S.planes; i++) {
      const f = foes.length && Math.random() >= k.wx.miss ? foes[i % foes.length] : null;   // poor visibility: it may not find one
      const u = f ? f.p.u : rand(-S.length / 2 + R, S.length / 2 - R), v = f ? f.p.v : ((i + 0.5) / S.planes - 0.5) * S.width * 0.7;
      // when it's over its spot, give or take up to dropVar: each aircraft lets go on its own, not in lockstep
      const at = k.t0 + S.delay + (u + S.length / 2) / S.speed + rand(-1, 1) * (S.dropVar || 0);
      k.runs.push({ tgt: f ? f.t : null, u, v, at, n: 0 });
    }
  }
  function dropBomb(k, r, i) {
    const S = k.S, ca = Math.cos(k.a), sa = Math.sin(k.a);
    // the target where it is now, else the planned spot; a salvo's bombs a little apart along the heading
    const ax = r.tgt && r.tgt.alive ? r.tgt.x : k.x + ca * r.u - sa * r.v, ay = r.tgt && r.tgt.alive ? r.tgt.y : k.y + sa * r.u + ca * r.v;
    const off = (i - (S.bombsPer - 1) / 2) * S.salvoGap * S.speed, j = Math.sqrt(Math.random()) * S.jitter * k.wx.scatter, ja = rand(0, TAU);
    const tx = clamp(ax + ca * off + Math.cos(ja) * j, 0, WORLD), ty = clamp(ay + sa * off + Math.sin(ja) * j, 0, WORLD);
    // it falls from its aircraft: where that is now, in its place in the formation (command.js formSlot)
    const ri = Math.max(0, k.runs.indexOf(r)), A = CMD.AIRCRAFT[k.na] || Object.values(CMD.AIRCRAFT)[0], gap = A.span * CMD.AIR_SCALE;
    const [fa, fs] = CMD.formSlot(ri, S.planes), back = S.length / 2 + S.speed * (k.t0 + S.delay - time) - fa * gap;
    const sx = k.x - ca * back - sa * fs * gap, sy = k.y - sa * back + ca * fs * gap;
    const owner = k.owner && tanks.includes(k.owner) ? k.owner : null;
    const id = nextId++;
    lobs.push({ id, tx, ty, t: 0, dur: S.fall, E: { name: S.name, splash: S.splash, dmg: S.dmg, fuze: S.fuze || 0 }, team: k.team, owner, src: null });
    ev({ e: 'ml', x: r1(tx), y: r1(ty), id, sx: r1(sx), sy: r1(sy), tx: r1(tx), ty: r1(ty), d: r2(S.fall), s: S.splash, mm: S.mm, fa: 1, f: k.fid, i: ri, t: k.team, mk: S.mark });   // f, i: whose aircraft
  }
  // how much of an artillery strike (a barrage's shells, illumination's flares) is still to come, 1..0 (1 before
  // it starts, and for air strikes)
  const strikeLeft = k => k.end == null ? 1 : k.end > k.first ? clamp((k.end - time) / (k.end - k.first), 0, 1) : time < k.end ? 1 : 0;
  // the heading from side s's open rears (on average) toward (x, y): the way its aircraft and shells come in
  function rearHeading(s, x, y) {
    const own = rearsOf(s).map(i => REARS[i]);
    const ox = own.length ? own.reduce((m, r) => m + r.x, 0) / own.length : CENTER, oy = own.length ? own.reduce((m, r) => m + r.y, 0) / own.length : CENTER;
    return Math.hypot(x - ox, y - oy) > 1 ? Math.atan2(y - oy, x - ox) : 0;
  }
  // ---------- a bot commander ----------
  // A side with no human players is commanded by one of its bots (see updateCommand). Every so often it looks over
  // what its side knows of the enemy and orders the strike its `ai` hint suits best (command.js STRIKES, BOT_COMMAND).
  const botCmd = {};   // side -> { next: when it next thinks, after: when it may next order }
  // does side s know where enemy vehicle e is (marked, or in sight of one of its vehicles)?
  function knownTo(s, e) {
    if (isSpotted(s, e)) return true;
    const far = seenFar(e), cov = coverOf(e);
    return tanks.some(k => k.alive && k.team === s && Math.hypot(k.x - e.x, k.y - e.y) * far < 900 * k.fov * COND.sightOf(cond) / cov && !bldLine(k.x, k.y, e.x, e.y));
  }
  function botCommand(s) {
    const B = CMD.BOT_COMMAND, t = cmdr[s];
    const st = botCmd[s] || (botCmd[s] = { next: time + rand(...B.think), after: time + rand(...B.gap) });
    if (time < st.next) return;
    st.next = time + rand(...B.think);
    if (time < st.after) return;
    const na = (t.cls && t.cls.faction) || Z.leadNation(s), dark = COND.darkOf(cond);
    const foes = tanks.filter(e => e.alive && e.team !== s && !e.dummy && knownTo(s, e));
    const goals = GOALS.filter(goalOpen).map(i => points[i]);
    const nearGoal = (p, o) => Math.hypot(o.x - p.x, o.y - p.y) < p.r + B.near;
    const mine = strikes.filter(k => k.team === s);
    let best = null, extra = null;   // the best strike on vehicles (affordable or not); a scout or light one
    for (const id of CMD.strikeIds()) {
      const S = CMD.STRIKES[id], A = S.ai;
      if (!A || !CMD.strikeFor(S, na) || time < (strikeCool[s][id] || 0)) continue;
      if (A.use !== 'vehicles' && stock[s] < S.cost + (A.spare || 0)) continue;
      if (S.needs === 'dark' && !dark) continue;
      if (CMD.strikeWeather(S, cond).grounded) continue;
      const busy = (x, y) => mine.some(k => Math.hypot(k.x - x, k.y - y) < Math.max(k.S.width, S.width) / 2);   // one of ours is on its way there
      if (A.use === 'vehicles') {
        for (const f of foes) {   // centred on each known enemy in turn: what else would it catch?
          if (busy(f.x, f.y)) continue;
          const k = { S, x: f.x, y: f.y, a: rearHeading(s, f.x, f.y) };
          let v = 0;
          for (const e of foes) if (inPill(k, e.x, e.y)) v += 1 + ((A.prefer && CATS[e.cls.cat] && A.prefer[CATS[e.cls.cat].key]) || 0);
          const sc = v - A.min + (A.pri || 0);
          if (v >= A.min && (!best || sc > best.score)) best = { id, x: f.x, y: f.y, score: sc };
        }
      } else if (A.use === 'scout') {
        if (!goals.length || foes.filter(e => goals.some(p => nearGoal(p, e))).length >= A.known) continue;
        const p = goals[Math.floor(Math.random() * goals.length)];
        if (!busy(p.x, p.y) && !extra) extra = { id, x: p.x, y: p.y };
      } else if (A.use === 'light') {
        for (const p of goals) {
          const fight = tanks.some(e => e.alive && e.team !== s && nearGoal(p, e)) && tanks.some(e => e.alive && e.team === s && nearGoal(p, e));
          if (!fight || litAt(p.x, p.y) || busy(p.x, p.y)) continue;
          extra = { id, x: p.x, y: p.y };
        }
      }
    }
    if (best && stock[s] < CMD.STRIKES[best.id].cost) return;   // saving up for it
    best = best || extra;
    if (!best) return;
    const r = Math.sqrt(Math.random()) * B.scatter, a = rand(0, TAU);   // it's working from reports
    if (!orderStrike(t, best.id, clamp(best.x + Math.cos(a) * r, 0, WORLD), clamp(best.y + Math.sin(a) * r, 0, WORLD))) st.after = time + rand(...B.gap);
  }
  // t (the side's commander) orders strike id on (x, y); h: the aircraft's heading, or none: from the side's
  // rear toward the target. Returns why not, or null.
  function orderStrike(t, id, x, y, h) {
    const S = CMD.STRIKES[id], s = t.team;
    if (!COMMAND_ON || !S) return 'No such strike';
    if (cmdr[s] !== t) return 'You are not in command';
    const na = (t.cls && t.cls.faction) || Z.leadNation(s);   // the commander's nation: its aircraft, its guns
    if (!CMD.strikeFor(S, na)) return `${S.name}: not for your nation`;
    if (phase !== 'play') return 'Only during a battle';
    if (S.needs === 'dark' && !COND.darkOf(cond)) return `${S.name}: only in the dark`;
    const wx = CMD.strikeWeather(S, cond, litAt(x, y));
    if (wx.grounded) return `${S.name}: grounded (${((COND.TIMES[wx.why] || COND.WEATHER[wx.why] || {}).name || wx.why).toLowerCase()})`;
    if (stock[s] < S.cost) return `Not enough supplies: ${S.cost} needed`;
    if (time < (strikeCool[s][id] || 0)) return `${S.name} ready in ${Math.ceil(strikeCool[s][id] - time)} s`;
    if (!Number.isFinite(h)) h = rearHeading(s, x, y);
    stock[s] -= S.cost; strikeCool[s][id] = time + S.cooldown;
    const k = { S, sid: id, team: s, x, y, a: h, t0: time, runs: null, owner: t, wx, na };
    strikes.push(k);
    // the aircraft, for everyone: whose, where they are now (they reach the first bomb's spot `delay` seconds from now),
    // their heading and speed, and how long until they're gone
    const back = S.length / 2 + S.speed * S.delay;
    k.fid = nextId++;   // the flight (its strafing names it, so it's drawn coming from its aircraft)
    if (S.kind !== 'barrage' && S.kind !== 'flare') ev({ e: 'air', id: k.fid, k: id, t: s, x0: r1(x - Math.cos(h) * back), y0: r1(y - Math.sin(h) * back), a: r3(h), v: S.speed,
      d: r2(S.delay + S.length / S.speed + 6), tx: r1(x), ty: r1(y), n: S.planes,
      na: k.na, fb: S.flyby ? [r2(Math.max(0, S.delay - S.flyby.before)), S.flyby.near, S.flyby.dur] : 0 });   // whose aircraft (command.js AIRCRAFT): the commander's nation
    for (const o of tanks) if (o.client && o.team === s) pev(o, { e: 'm', text: `${S.name} ordered · ${S.delay} s`, d: 2.5 });
    platoons.strikeOrdered(s, x, y, S.name);   // the platoons' requests it answers
    return null;
  }
  // A bot in a truck: picks something from its build menu (mostly guns) and a spot for it by the objective it's
  // working toward (support.js BOT_PLANS), drives there, stops and builds it facing the enemy; runs from any
  // enemy it sees; drives home to reload when it can't afford anything more.
  function truckThink(t, dt, sight) {
    const ai = t.ai;
    ai.timer -= dt;
    if (ai.timer <= 0) {
      ai.timer = rand(0.3, 0.5);
      let thr = null, td = Math.min(sight * 0.5, 420);   // only a close enemy sends it running
      for (const e of tanks) {
        if (!e.alive || e.team === t.team) continue;
        const d = Math.hypot(e.x - t.x, e.y - t.y);
        if (d < td && !bldLine(t.x, t.y, e.x, e.y)) { td = d; thr = e; }
      }
      ai.tgt = thr;
    }
    ai.objT -= dt;
    if (ai.objT <= 0 || !points[ai.obj]) { ai.objT = rand(12, 20); ai.obj = pickObjective(t); ai.site = null; }
    // what it could build now: on its menu, affordable, under the limit
    const can = SUPPORT.buildsOf(t.clsId).filter(id => SUPPORT.costOf(id) <= t.supply && (([u, l]) => u < l)(buildLimit(t, id)));
    const rks = rearsOf(t.team), home = rks.length ? REARS[rks.reduce((a, b) => (Math.hypot(REARS[a].x - t.x, REARS[a].y - t.y) < Math.hypot(REARS[b].x - t.x, REARS[b].y - t.y) ? a : b))] : null;
    t.input.ax = t.x + Math.cos(t.hullA) * 200; t.input.ay = t.y + Math.sin(t.hullA) * 200; t.input.fire = false;
    if (t.build) { t.input.th = 0; t.input.rot = 0; return; }   // hold still while the gun goes in
    let gx = null, gy = null, stopThere = false;
    const p = points[ai.obj];
    if (ai.tgt && home) { gx = home.x; gy = home.y; ai.site = null; }      // run for it
    else if (home && SUPPORT.buildsOf(t.clsId).every(id => SUPPORT.costOf(id) > t.supply)) { gx = home.x; gy = home.y; }   // reload at the rear
    else if (p && home && can.length && phase === 'play') {
      if (!ai.site || !can.includes(ai.site.id)) {
        // what: weighted by the plans; where: along the line from home through the objective (back > 0: on the home
        // side of it), a little to one side; facing away from home, toward the enemy
        const opts = can.filter(id => BOT_PLANS[planOf(id)]), tot = opts.reduce((n, id) => n + BOT_PLANS[planOf(id)].w, 0);
        let roll = Math.random() * tot, id = opts[0];
        for (const o of opts) if ((roll -= BOT_PLANS[planOf(o)].w) <= 0) { id = o; break; }
        const P = BOT_PLANS[planOf(id)];
        const hx = home.x - p.x, hy = home.y - p.y, hd = Math.hypot(hx, hy) || 1, back = p.r * P.back + rand(...P.extra), side = rand(-1, 1) * p.r * P.side;
        ai.site = { id, x: p.x + hx / hd * back - hy / hd * side, y: p.y + hy / hd * back + hx / hd * side, a: Math.atan2(-hy, -hx) + rand(-0.25, 0.25) };
      }
      gx = ai.site.x; gy = ai.site.y; stopThere = true;
    }
    let mx = 0, my = 0;
    if (gx !== null && phase === 'play') {
      const via = WATER.route(t.x, t.y, gx, gy) || { x: gx, y: gy };
      const dx = via.x - t.x, dy = via.y - t.y, d = Math.hypot(dx, dy);
      if (stopThere && Math.hypot(gx - t.x, gy - t.y) < 110) {   // near enough: brake, and build where it stops
        if (Math.hypot(t.vx, t.vy) <= BUILD.still) {
          // stopped on (or by) the spot: set it down just clear of the truck, on the same side
          // stopped beyond reach of it: pull it in, on the same bearing
          const S = ai.site, clear = t.r + OB[S.id].r + 12, sd = Math.hypot(S.x - t.x, S.y - t.y), sa = sd > 1 ? Math.atan2(S.y - t.y, S.x - t.x) : t.hullA;
          const d = clamp(sd, clear, BUILD.reach - 4), px = t.x + Math.cos(sa) * d, py = t.y + Math.sin(sa) * d;
          const err = startBuild(t, S.id, px, py, S.a);
          ai.site = null;                                                  // next one: somewhere else
          if (err && /room/.test(err)) ai.objT = Math.min(ai.objT, rand(1, 3));
        }
      } else if (d > 20) { mx = dx / d; my = dy / d; }
    }
    if (mx || my) [mx, my] = steerAround(t, mx, my);
    let th = 0, rot = 0;
    if (mx || my) {   // wheels: steer while rolling forward, never pivot
      const dd = angDiff(Math.atan2(my, mx), t.hullA);
      rot = clamp(dd * 3, -1, 1);
      th = Math.max(0.55, Math.max(0, Math.cos(dd)) ** 2);
    }
    if (Math.abs(th) > 0.3 && Math.hypot(t.vx, t.vy) < 12) ai.stuckT += dt; else ai.stuckT = Math.max(0, ai.stuckT - dt * 2);
    if (ai.stuckT > 1.2) { ai.stuckT = 0; ai.unstick = rand(0.8, 1.4); ai.unTh = -Math.sign(th || 1); ai.side = -ai.side; }
    if (ai.unstick > 0) { ai.unstick -= dt; th = ai.unTh; rot = ai.side; }
    t.input.th = th; t.input.rot = rot;
  }

  function updateObstacles(dt) {
    for (const o of obstacles) {
      if (o.dead) continue;
      if (!o.E && !o.W) o.grow = Math.min(1, o.grow + dt * 3);   // built guns and works grow as they are built
      if (o.T.mass < Infinity) {
        const f = Math.exp(-dt * 3);
        o.vx *= f; o.vy *= f;
        o.x = clamp(o.x + o.vx * dt, o.r, WORLD - o.r); o.y = clamp(o.y + o.vy * dt, o.r, WORLD - o.r);
        bldCollide(o, o.r);
        if (!o.E && !o.W) o.a += (Math.abs(o.vx) + Math.abs(o.vy)) * 0.0015 * dt * (o.id % 2 ? 1 : -1);
      }
      // built structures mend slowly once they've been left alone for a while (support.js repairRate, repairDelay)
      if ((o.E || o.W) && o.grow >= 1 && o.hp < o.maxHp && time - (o.lastHit ?? -99) > BUILD.repairDelay)
        o.hp = Math.min(o.maxHp, o.hp + o.maxHp * SUPPORT.repairRateOf(o.type) * dt);
      if (o.E) { gunThink(o, dt); continue; }
      if (o.W) { workThink(o, dt); continue; }
      if (o.T.gun) {
        let best = null, bd = 600;
        for (const t of tanks) {
          if (!t.alive || t.invuln > 0) continue;
          const d = Math.hypot(t.x - o.x, t.y - o.y);
          if (d < bd) { bd = d; best = t; }
        }
        o.cd -= dt;
        if (best) {
          const tt = bd / 480;
          const ta = Math.atan2(best.y + best.vy * tt - o.y, best.x + best.vx * tt - o.x);
          o.gunA = angDiff(turnToward(o.gunA, ta, 1.6 * dt), 0);
          if (o.cd <= 0 && Math.abs(angDiff(o.gunA, ta)) < 0.1) {
            o.cd = 1.5;
            const mx = o.x + Math.cos(o.gunA) * o.r * 1.15, my = o.y + Math.sin(o.gunA) * o.r * 1.15;
            bullets.push({ id: nextId++, x: mx, y: my, a: o.gunA, vx: Math.cos(o.gunA) * 480, vy: Math.sin(o.gunA) * 480,
              r: 8, dmg: 24, hp: 30, team: 'x', owner: o, life: 1.6, kind: 'shell', pen: 70, cal: 75, splash: 0, accel: 0, maxSpd: 0, hits: [] });
            ev({ e: 'bf', x: r1(mx), y: r1(my) });
          }
        } else o.gunA = angDiff(o.gunA + dt * 0.2, 0);
      }
    }
  }

  // Swept test of a round's path this tick against a tank's hull rectangle. Returns the entry point, the
  // face it came through ('front' | 'rear' | 'side') and that face's outward normal in the hull's frame.
  function hullHit(b, e) {
    const c = Math.cos(e.hullA), s = Math.sin(e.hullA), pad = b.r * 0.6;
    const toLocal = (x, y) => { const dx = x - e.x, dy = y - e.y; return [dx * c + dy * s, -dx * s + dy * c]; };
    const [x0, y0] = toLocal(b.px === undefined ? b.x : b.px, b.py === undefined ? b.y : b.py), [x1, y1] = toLocal(b.x, b.y);
    const hx = e.hl + pad, hy = e.hw + pad, dx = x1 - x0, dy = y1 - y0;
    let tmin = -Infinity, tmax = Infinity, face = null, nx = 0, ny = 0;
    for (const [p0, d, h, ax] of [[x0, dx, hx, 0], [y0, dy, hy, 1]]) {
      if (Math.abs(d) < 1e-9) { if (p0 < -h || p0 > h) return null; continue; }
      let t1 = (-h - p0) / d, t2 = (h - p0) / d, n = -1;          // t1: crosses the negative face
      if (t1 > t2) { [t1, t2] = [t2, t1]; n = 1; }
      if (t1 > tmin) { tmin = t1; face = ax; nx = ax === 0 ? n : 0; ny = ax === 1 ? n : 0; }
      if (t2 < tmax) tmax = t2;
    }
    if (tmin > tmax || tmin > 1 || tmax < 0) return null;
    if (tmin < 0) {      // already inside (point blank): take the face it's nearest to
      const fx = Math.abs(x0) / hx, fy = Math.abs(y0) / hy;
      if (fx >= fy) { face = 0; nx = Math.sign(x0) || 1; ny = 0; } else { face = 1; nx = 0; ny = Math.sign(y0) || 1; }
      tmin = 0;
    }
    const ix = x0 + dx * tmin, iy = y0 + dy * tmin;
    return {
      x: e.x + ix * c - iy * s, y: e.y + ix * s + iy * c,
      face: face === 0 ? (nx > 0 ? 'front' : 'rear') : 'side', nx, ny,
    };
  }
  // Components a shell or rocket reaches (MG fire never does). The tracks run outside the armour along both
  // sides, so any side hit that doesn't ricochet damages them, penetrating or not. A penetration also damages
  // what's behind that part of the hull: through the front, the ammo rack; through the rear, the engine
  // (middle) or a fuel tank (corners); through the side, a fuel tank and the engine (rear third) or the ammo
  // rack (middle).
  function hitParts(e, b, hit, res) {
    if (b.kind === 'mg' || res.out === 'ric' || !e.parts) return;
    const c = Math.cos(e.hullA), s = Math.sin(e.hullA), dx = hit.x - e.x, dy = hit.y - e.y;
    const u = (dx * c + dy * s) / e.hl, v = (-dx * s + dy * c) / e.hw;     // -1..1: rear..front, left..right
    const parts = [];
    if (hit.face === 'side') parts.push('tracks');
    if (res.out === 'pen') {
      if (hit.face === 'front') parts.push('ammo');
      else if (hit.face === 'rear') parts.push(Math.abs(v) < 0.5 ? 'engine' : 'fuel');
      else if (u < -0.35) parts.push('fuel', 'engine');     // the engine bay spans the back of the hull
      else if (u < 0.35) parts.push('ammo');
    }
    for (const k of parts) if (!ARMOR.COMPONENTS[k].disabled) partDamage(e, k, b.dmg, b.owner, hit, v);
  }
  function partDamage(e, k, amt, src, at, v) {
    const p = e.parts[k];
    if (p.down > 0 || !e.alive || phase !== 'play') return;              // already out of action
    p.hp -= amt;
    // "Engine Damaged +10", "Ammo Rack Destroyed +60" (enemy hits only)
    const label = ARMOR.COMPONENTS[k].name.split(' ').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
    const scorer = src && src.kind === 'tank' && src.team !== e.team ? src : null;
    if (p.hp > 0) { if (scorer) scorer.award(label + ' Damaged', SCORE.partHit); return; }
    if (scorer) { scorer.award(label + ' Destroyed', SCORE.partKill[k] || 40); scorer.stats.parts = (scorer.stats.parts || 0) + 1; scorer.ribbon(PART_RIBBON[k]); }
    p.hp = 0; p.down = ARMOR.COMPONENTS[k].repair; p.side = v >= 0 ? 1 : -1; p.fxT = ARMOR.COMPONENTS[k].fx || 0;
    const name = ARMOR.COMPONENTS[k].name.toUpperCase() + ' DESTROYED';
    if (src && src.client) pev(src, { e: 't', x: r1(at.x), y: r1(at.y - 24), text: name, c: '#ffb347', s: 15 });
    if (e.client) pev(e, { e: 't', x: r1(e.x), y: r1(e.y - 30), text: name, c: '#ff6a4a', s: 16 });
    // fuel tank / ammo rack: a one-off burst of extra damage (no damage over time)
    const burst = ARMOR.COMPONENTS[k].burst || 0;
    if (burst > 0) e.damage(e.maxHp * burst, src, false, true);
  }
  // What a round does to the face it hit: 'ric' (ricochet), 'pen' (penetrates) or 'bounce' (fails to).
  function armourResult(b, e, hit) {
    const arm = ARMOR.armorOf(e.clsId) || [50, 30, 20];
    const thick = hit.face === 'front' ? arm[0] : hit.face === 'rear' ? arm[2] : arm[1];
    const c = Math.cos(e.hullA), s = Math.sin(e.hullA);
    const vlx = b.vx * c + b.vy * s, vly = -b.vx * s + b.vy * c, v = Math.hypot(vlx, vly) || 1;
    const cosH = Math.abs(vlx * hit.nx + vly * hit.ny) / v;                         // angle across the hull
    const slope = hit.face === 'front' ? ARMOR.slopeOf(e.clsId) * Math.PI / 180 : 0;  // plus the plate's tilt
    const cosEff = Math.max(0.02, cosH * Math.cos(slope));
    const angle = Math.acos(cosEff) * 180 / Math.PI;
    const overmatch = (b.cal || 0) > OVERMATCH * thick;
    if (b.kind !== 'rocket' && !overmatch && angle > RICOCHET_DEG) return { out: 'ric', angle, thick, eff: thick / cosEff };
    const eff = thick / cosEff, roll = (b.pen || 0) * (1 + (Math.random() * 2 - 1) * PEN_SPREAD);
    return { out: roll >= eff ? 'pen' : 'bounce', angle, thick, eff };
  }
  function updateBullets(dt) {
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      if (b.accel) {
        const ns = Math.min(b.maxSpd, Math.hypot(b.vx, b.vy) + b.accel * dt);
        b.vx = Math.cos(b.a) * ns; b.vy = Math.sin(b.a) * ns;
      }
      b.px = b.x; b.py = b.y;
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.life <= 0 || b.x < -50 || b.y < -50 || b.x > WORLD + 50 || b.y > WORLD + 50) {
        if (b.splash) explode(b.x, b.y, b.splash, b.dmg * 0.6, b.team, b.owner);
        bullets.splice(i, 1);
        continue;
      }
      if (bldHit(b.x, b.y, b.r * 0.5)) {
        ev({ e: 'h', x: r1(b.x), y: r1(b.y), z: 3, vx: Math.round(b.vx), vy: Math.round(b.vy) });
        if (b.splash) explode(b.x, b.y, b.splash, b.dmg * 0.6, b.team, b.owner);
        bullets.splice(i, 1);
        continue;
      }
      let dead = false;
      for (const e of gridAt(b.x, b.y)) {
        if (b.hits.includes(e.id)) continue;
        if (e.kind === 'tank') {
          if (!e.alive || (e.team === b.team && !e.dummy) || e === b.owner) continue;   // dummies: anyone's
          const hit = hullHit(b, e);
          if (!hit) continue;
          b.hits.push(e.id);
          const res = armourResult(b, e, hit);
          b.x = hit.x; b.y = hit.y;
          const hp0 = e.hp;
          hitParts(e, b, hit, res);
          if (b.via && b.owner) b.owner.via = b.via;   // so a kill names the gun
          if (res.out === 'pen') e.damage(b.dmg, b.owner);
          else if (res.out === 'bounce' && NONPEN_DMG > 0 && b.kind !== 'mg') e.damage(b.dmg * NONPEN_DMG, b.owner, false, true);
          if (b.via && b.owner) b.owner.via = null;
          if (e.dummy && b.kind !== 'mg' && b.owner && b.owner.client) rangeReadout(b, e, hit, res, hp0);
          // ribbons: the shooter's for how the shell landed, the target's when its armour held
          if (b.kind !== 'mg' && b.owner && b.owner.kind === 'tank') {
            b.owner.ribbon(res.out === 'pen' ? 'pen' : res.out === 'ric' ? 'ric' : 'bounce');
            if (res.out !== 'pen' && !e.dummy && b.owner.team !== e.team) e.ribbon('blocked');
          }
          // a shell bounced off a player's tank: a distinct clang for them, and a grey direction marker
          const from = b.src || b.owner;   // a built gun's round: from the gun, not the truck that built it
          if (res.out !== 'pen' && b.kind !== 'mg' && e.client && from && from.x !== undefined)
            pev(e, { e: 'dh', x: r1(from.x), y: r1(from.y), s: 0.2, g: 1, r: res.out === 'ric' ? 1 : 0 });
          // feedback: shooter and target see what happened (MG rounds only on a penetration of the rear)
          const lbl = res.out === 'ric' ? ['RICOCHET', '#c8c8c8'] : res.out === 'bounce' ? ['NON-PENETRATION', '#c8c8c8']
            : hit.face === 'rear' ? ['REAR HIT', '#ffb347'] : null;
          if (lbl && b.kind !== 'mg' && b.owner && b.owner.client && !e.dummy) pev(b.owner, { e: 't', x: r1(b.x), y: r1(b.y - 10), text: lbl[0], c: lbl[1], s: 14 });
          if (res.out !== 'pen' && b.kind !== 'mg' && e.client) pev(e, { e: 't', x: r1(b.x), y: r1(b.y - 10), text: res.out === 'ric' ? 'RICOCHET' : 'NON-PENETRATION', c: '#9fd1ff', s: 14 });
          // (m: an MG round, so clients skip the clank when it glances off)
          if (res.out !== 'ric' || b.kind === 'mg') ev({ e: 'h', x: r1(b.x), y: r1(b.y), z: res.out === 'pen' ? (hit.face === 'rear' ? 2 : 0) : 1, vx: Math.round(b.vx), vy: Math.round(b.vy), m: b.kind === 'mg' ? 1 : undefined, c: Math.round(b.cal || 0) || undefined });
          if (res.out === 'ric') {
            // skip off the plate and keep going (slower, briefly)
            const c = Math.cos(e.hullA), sn = Math.sin(e.hullA);
            const nx = hit.nx * c - hit.ny * sn, ny = hit.nx * sn + hit.ny * c, dot = b.vx * nx + b.vy * ny;
            b.vx = (b.vx - 2 * dot * nx) * 0.6; b.vy = (b.vy - 2 * dot * ny) * 0.6;
            b.a = Math.atan2(b.vy, b.vx); b.accel = 0;
            b.x += nx * 2; b.y += ny * 2; b.life = Math.min(b.life, 0.35);
            if (b.kind !== 'mg') ev({ e: 'h', x: r1(b.x), y: r1(b.y), z: 4, vx: Math.round(b.vx), vy: Math.round(b.vy), c: Math.round(b.cal || 0) || undefined });
            break;
          }
          if (b.splash) explode(b.x, b.y, b.splash, b.dmg * 0.6, b.team, b.owner);
          dead = true;          // penetrated (stopped inside) or bounced off without skipping: round is spent
          break;
        }
        if (e.dead || b.team === 'x' || (e.team && e.team === b.team) || e.T.shellsPass) continue;
        const dx = e.x - b.x, dy = e.y - b.y, rr = e.r + b.r;
        if (dx * dx + dy * dy > rr * rr) continue;
        b.hits.push(e.id);
        const zone = 0;
        {
          damageOb(e, b.kind === 'mg' ? b.dmg * (e.T.mgTake ?? 1) : b.dmg, b.owner);   // built positions shrug off MG fire
          b.hp -= e.T.resist;
          if (e.T.mass < Infinity) { e.vx += b.vx * 0.05 / e.T.mass; e.vy += b.vy * 0.05 / e.T.mass; }
        }
        ev({ e: 'h', x: r1(b.x), y: r1(b.y), z: zone, vx: Math.round(b.vx), vy: Math.round(b.vy) });
        if (b.splash) { explode(b.x, b.y, b.splash, b.dmg * 0.6, b.team, b.owner); dead = true; break; }
        if (b.hp <= 0) { dead = true; break; }
      }
      if (dead) bullets.splice(i, 1);
    }
  }

  // =====================================================================
  // Client-facing API
  // =====================================================================
  function cleanName(s) {
    s = String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16);
    return s || 'Commander';
  }
  const num = (v, lo, hi, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);

  function addClient(client) {
    client.pending = [];
    client.tank = null;
    client.viewW = 1600; client.viewH = 900;
    client.spec = { id: null, t: 0 };
    clients.add(client);
  }
  function removeTank(client) {
    if (!client.tank) return;
    if (client.tank.build) cancelBuild(client.tank);
    platoons.leave(client.tank);
    const i = tanks.indexOf(client.tank);
    if (i >= 0) tanks.splice(i, 1);
    client.tank = null;
    balanceBots();
  }
  function removeClient(client) {
    removeTank(client);
    clients.delete(client);
  }

  // ---------- test commands (dev only: npm run dev) ----------
  // Typed into the chat: /help lists them. Each returns the line (or lines) the sender sees.
  const sideArg = (s, t) => (/^(ax|de|ger)/i.test(s || '') ? 'axis' : /^(al|us|gb|uk|su|sov)/i.test(s || '') ? 'allies' : null) || (t ? t.team : null);
  const pointArg = s => points.find(p => p.id.toLowerCase() === String(s || '').toLowerCase());
  // a point straight to a side (or neutral), with the events and consequences of a capture, but no score
  function setPoint(p, side) {
    if (p.owner && p.owner !== side) { const by = enemyOf(p.owner); p.owner = null; ev({ e: 'cp', i: p.i, t: by, n: 1 }); if (!p.line && by === ATTACKER) cutOff(p); }
    p.prog = side ? sgn(side) : 0; p.contested = false;
    if (side && p.owner !== side) {
      p.owner = side; ev({ e: 'cp', i: p.i, t: side, n: 0 });
      if (p.line && p.k === 0 && side === DEFENDER && !lineDead[p.line]) { lineDead[p.line] = true; ev({ e: 'ld', l: p.line }); }
      if (!p.line && side === ATTACKER) cutOff(p);
    }
    updateAccess();
  }
  const TEST_HELP = [
    '/win [axis|allies] - end the battle, that side winning (default yours)',
    '/time <s> - the battle clock to s seconds left',
    '/break <s> - between battles: the break to s seconds left (0: on to the next now)',
    '/next <map> [swap|normal] [time] [weather] - the next battle\'s map, which way round, its time of day and weather',
    '/map <map> [swap|normal] [time] [weather] - that map now: ends this battle and skips the break',
    `    time: ${Object.keys(COND.TIMES).join(', ')} · weather: ${Object.keys(COND.WEATHER).join(', ')} (left out: at random)`,
    '/cap <point|all> [axis|allies|none] - give a point (or every objective) to a side',
    '/lines - which lines are open and who attacks down each',
    '/tp <point>|<x> <y> - move your tank there',
    '/die - knock out your own tank',
    '/supply [n|+n] [axis|allies] - set a side\'s command stockpile, or +n to add (default full, your side)',
    '/ready [axis|allies] - skip a side\'s strike cooldowns (default yours)',
  ];
  function testCommand(client, text) {
    if (!opts.dev) return 'Test commands need the server in dev mode (npm run dev).';
    const [cmd, ...a] = text.slice(1).split(/\s+/), t = client.tank;
    switch ((cmd || '').toLowerCase()) {
      case 'help': case '?': return TEST_HELP;
      case 'win': {
        if (phase !== 'play') return 'No battle on.';
        const w = sideArg(a[0], t) || ATTACKER; forceWin(w); return `Battle ended: ${w} wins.`;
      }
      case 'time': {
        const s = Number(a[0]);
        if (phase !== 'play' || !Number.isFinite(s)) return 'Usage: /time <seconds> (during a battle)';
        battleEnd = time + Math.max(0, s); return `${Math.max(0, s)} s left on the clock.`;
      }
      case 'break': {
        const s = Number(a[0] || 0);
        if (phase !== 'end' || !Number.isFinite(s)) return 'Usage: /break <seconds> (between battles)';
        phaseEnd = time + Math.max(0, s); return `Next battle in ${Math.max(0, s)} s.`;
      }
      case 'next': case 'map': {
        const use = 'Usage: /' + cmd + ' <map> [swap|normal] [time] [weather]';
        if (!a[0] || !opts.chooseNext) return use;
        // the rest, in any order: which way round, the time of day, the weather
        let swap = null; const want = {};
        for (const w of a.slice(1).map(x => x.toLowerCase()).filter(Boolean)) {
          if (/^swap/.test(w)) swap = true;
          else if (/^normal/.test(w)) swap = false;
          else if (COND.TIMES[w]) want.t = w;
          else if (COND.WEATHER[w]) want.w = w;
          else return `${use}. Times: ${Object.keys(COND.TIMES).join(', ')}. Weather: ${Object.keys(COND.WEATHER).join(', ')}.`;
        }
        const { name: r, error } = opts.chooseNext(a[0], swap, want.t || want.w ? want : null);
        if (error) return error;
        if (phase === 'end') nextMap = opts.pickNext();
        if (cmd.toLowerCase() === 'map') {
          if (phase === 'play') forceWin(ATTACKER);
          phaseEnd = time;
          return `Switching to ${r}.`;
        }
        return `Next battle: ${r}.`;
      }
      case 'cap': {
        const side = /^(none|neutral|n)$/i.test(a[1] || '') ? null : sideArg(a[1], t);
        const ps = /^all$/i.test(a[0] || '') ? GOALS.map(i => points[i]) : [pointArg(a[0])].filter(Boolean);
        if (!ps.length || phase !== 'play') return 'Usage: /cap <point id|all> [axis|allies|none] (during a battle)';
        for (const p of ps) setPoint(p, side);
        return `${ps.map(p => p.id).join(', ')} now ${side || 'neutral'}.`;
      }
      case 'lines':
        return LINES.map(L => `${L}: ${lineClosed[L] ? 'closed' : lineDead[L] ? 'defeated' : 'open'}, ${(LINE_NATIONS[L] || []).join('+')}`).join(' | ') + ` | attacker: ${ATTACKER}`;
      case 'tp': {
        if (!t || !t.alive) return 'You need a tank in the battle.';
        const p = pointArg(a[0]), x = p ? p.x : Number(a[0]), y = p ? p.y + 120 : Number(a[1]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return 'Usage: /tp <point id> or /tp <x> <y>';
        t.x = clamp(x, 60, WORLD - 60); t.y = clamp(y, 60, WORLD - 60); t.vx = t.vy = 0;
        return `Moved to ${Math.round(t.x)}, ${Math.round(t.y)}.`;
      }
      case 'supply': {
        if (!COMMAND_ON) return 'No commanders on this map.';
        const side = sideArg(a[1], t), n = a[0] != null && a[0] !== '' ? Number(a[0]) : capOf(side);
        if (!side || !Number.isFinite(n)) return 'Usage: /supply [n|+n] [axis|allies]';
        stock[side] = clamp(/^\+/.test(a[0] || '') ? stock[side] + n : n, 0, capOf(side));   // +n adds
        for (const id in strikeCool[side]) strikeCool[side][id] = 0;
        return `${side}: ${Math.floor(stock[side])} supplies, strikes ready.`;
      }
      case 'ready': {
        if (!COMMAND_ON) return 'No commanders on this map.';
        const side = sideArg(a[0], t);
        if (!side) return 'Usage: /ready [axis|allies]';
        for (const id in strikeCool[side]) strikeCool[side][id] = 0;
        return `${side}: strikes ready.`;
      }
      case 'die': {
        if (!t || !t.alive) return 'You need a tank in the battle.';
        killTank(t, null); return 'Knocked out.';
      }
      default: return `Unknown command /${cmd}. Try /help.`;
    }
  }

  function handle(client, m) {
    if (!m || typeof m !== 'object') return;
    const t = client.tank;
    switch (m.t) {
      case 'join': {
        removeTank(client);
        let team = m.team === 'allies' ? 'allies' : 'axis';
        const locked = phase === 'play' && client.lockTeam && team !== client.lockTeam;
        if (locked) team = client.lockTeam;
        client.lockTeam = team;
        client.lookX = client.lookY = undefined;
        client.tank = new Tank(team, cleanName(m.name), client);
        tanks.push(client.tank);
        { const hq = checkHq(client.tank, Number.isInteger(m.hq) ? m.hq : null, team);
          client.tank.spawnHq = hq;
          deploy(client.tank, m.c, hq ? hqProxy(hq) : checkSpawn(client.tank, m.sp, team));
          client.tank.spawnHq = null; }
        balanceBots();
        if (locked) pev(client.tank, { e: 'm', text: 'You can only switch sides between battles', d: 4 });
        // joining a battle in progress: the client plays its side's intro (during the break it waits for the next battle)
        if (phase === 'play' && !RANGE) pev(client.tank, { e: 'intro', t: team });
        break;
      }
      case 'respawn':
        if (t && !t.alive) {
          let team = m.team === 'allies' ? 'allies' : 'axis';
          if (team !== t.team && phase === 'play') {
            team = t.team;
            pev(t, { e: 'm', text: 'You can only switch sides between battles', d: 3 });
          }
          const switched = team !== t.team;
          if (switched) client.lockTeam = team;
          const hq = switched ? null : checkHq(t, Number.isInteger(m.hq) ? m.hq : null, team);
          const sp = hq ? hqProxy(hq) : checkSpawn(t, m.sp, team);
          client.lookX = client.lookY = undefined;
          if (switched) { t.team = team; t.resetStats(); }
          t.spawnHq = hq;
          deploy(t, m.c, sp);
          t.spawnHq = null;
          if (switched) balanceBots();
        }
        break;
      case 'leave':
        removeTank(client);
        break;
      // switch sides: only during the break between battles
      case 'switch':
        if (!t) break;
        if (phase === 'play') { pev(t, { e: 'm', text: 'You can only switch sides between battles', d: 3 }); break; }
        t.team = enemyOf(t.team); client.lockTeam = t.team;
        t.resetStats();
        if (t.alive) { t.clsId = validClass(m.c, t.team, null); t.reset(null); }
        balanceBots();
        pev(t, { e: 'm', text: `Now fighting for ${SIDE_NATIONS[t.team].length > 1 ? 'the ' + sideName(t.team) : sideName(t.team)}`, d: 3 });
        break;
      case 'in':
        if (t && t.alive) {
          t.input.th = num(m.th, -1, 1); t.input.rot = num(m.rot, -1, 1);
          t.input.ax = num(m.ax, -1000, WORLD + 1000, t.x); t.input.ay = num(m.ay, -1000, WORLD + 1000, t.y);
          t.input.fire = !!m.f;
          t.input.mg = !!m.m;
          // camera centre (zoomed gunner's sight can look well ahead of the tank); used for snapshot culling
          if (typeof m.cx === 'number' && typeof m.cy === 'number' && Math.hypot(m.cx - t.x, m.cy - t.y) < 1800) { client.camX = m.cx; client.camY = m.cy; }
          else client.camX = client.camY = undefined;
        }
        break;
      // choosing where to deploy: stream the area around the point being looked at
      // spot an enemy: tell everyone on your side (at most one mark a second per player)
      // chat: to everyone, or (tm) only your own side; plain text, short, at most one message every 0.6 s
      case 'chat': {
        const text = String(m.x || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
        // a line starting with / is a test command (dev only), answered to you alone
        if (text[0] === '/') { for (const x of [].concat(testCommand(client, text))) client.pending.push({ e: 'chat', n: 'Test', t: -1, tm: 0, x }); break; }
        if (!t) break;
        if (!text || time - (client.chatT ?? -9) < 0.6) break;
        client.chatT = time;
        // sq: only your platoon (its players)
        if (m.sq && platoons.enabled) { const msg = { e: 'chat', n: t.name, t: TEAM_IDS.indexOf(t.team), tm: 1, sq: 1, x: text }; for (const k of platoons.playersWith(t)) pev(k, msg); break; }
        const msg = { e: 'chat', n: t.name, t: TEAM_IDS.indexOf(t.team), tm: m.tm ? 1 : 0, x: text };
        for (const c of clients) if (c.tank && (!msg.tm || c.tank.team === t.team)) c.pending.push(msg);
        break;
      }
      case 'mark':
        // (c -1: a quick mark, a plain ping with no vehicle type)
        if (t && t.alive && phase === 'play' && Number.isInteger(m.c) && m.c >= -1 && m.c < CATS.length && time - (client.lastMark ?? -9) >= 1) {
          client.lastMark = time;
          const mk = { e: 'mk', x: r1(num(m.x, 0, WORLD, t.x)), y: r1(num(m.y, 0, WORLD, t.y)), c: m.c, by: t.name };
          for (const k of tanks) if (k.client && k.team === t.team) pev(k, mk);
          // a mark that really is on an enemy earns a ribbon (each enemy once every so often; not a plain ping)
          if (m.c < 0) break;
          let near = null, nd = SPOT_RIBBON_R;
          for (const k of tanks) {
            if (!k.alive || k.team === t.team || k.dummy) continue;
            const d = Math.hypot(k.x - mk.x, k.y - mk.y);
            if (d < nd) { nd = d; near = k; }
          }
          if (near && time - (t.spotSeen.get(near.id) ?? -99) >= SPOT_RIBBON_EVERY) { t.spotSeen.set(near.id, time); t.ribbon('spot'); }
        }
        break;
      // repair kit (R)
      case 'build': {
        // k: what to build (none: the truck's gun, or stop building), x/y: where, a: which way it faces
        const n = v => (typeof v === 'number' && isFinite(v) ? v : undefined);
        const err = t && t.alive ? startBuild(t, typeof m.k === 'string' ? m.k : undefined, n(m.x), n(m.y), n(m.a)) : null;
        if (err && t.client) pev(t, { e: 'm', text: err, d: 1.8 });
        break;
      }
      // dismantle one of your structures (id) for its supplies
      case 'salvage': {
        const err = t && t.alive && Number.isInteger(m.id) ? startSalvage(t, m.id) : null;
        if (err && t.client) pev(t, { e: 'm', text: err, d: 1.8 });
        break;
      }
      case 'lights':
        if (t && t.alive && COND.HEADLIGHTS.enabled) t.lights = !!m.on;
        break;
      case 'kit':
        if (ARMOR.REPAIR_KIT.enabled && t && t.alive && phase === 'play' && !t.useKit()) {
          if (time < (t.kitAt || 0)) pev(t, { e: 'm', text: `Repair kit ready in ${Math.ceil(t.kitAt - time)} s`, d: 1.5 });
          else pev(t, { e: 'm', text: 'Nothing to repair', d: 1.2 });
        }
        break;
      case 'ammo':
        if (t && t.alive && (m.s === 'ap' || m.s === 'apcr')) {
          if (m.s === t.ammoNext && m.s !== t.ammoSel) t.forceReload();
          else t.ammoNext = m.s;
        }
        break;
      // the commander: do = 'claim' | 'resign' | 'strike' (k: which, x/y: where, h: heading, optional)
      case 'command': {
        if (!t || !COMMAND_ON) break;
        const s = t.team, say = (k, text) => pev(k, { e: 'm', text, d: 2.5 });
        if (m.do === 'claim') {   // (a player can take over from a bot)
          if (cmdr[s] && cmdr[s] !== t && !cmdr[s].isBot) say(t, `${cmdr[s].name} is in command`);
          else if (cmdr[s] !== t) { cmdr[s] = t; for (const o of tanks) if (o.client && o.team === s) say(o, o === t ? 'You are in command' : `${t.name} has taken command`); }
        } else if (m.do === 'resign') {
          if (cmdr[s] === t) { cmdr[s] = null; for (const o of tanks) if (o.client && o.team === s) say(o, o === t ? 'You gave up command' : `${t.name} gave up command`); }
        } else if (m.do === 'strike' && typeof m.k === 'string') {
          const err = orderStrike(t, m.k, num(m.x, 0, WORLD, CENTER), num(m.y, 0, WORLD, CENTER), typeof m.h === 'number' && Number.isFinite(m.h) ? m.h : undefined);
          if (err) say(t, err);
        }
        break;
      }
      // platoons: do = 'join' (id) | 'new' | 'stepdown' | 'order' (k: an order id or 'clear', x/y: where)
      case 'platoon': {
        const err = platoons.handle(t, m, v => num(v, 0, WORLD, CENTER));
        if (err) pev(t, { e: 'm', text: err, d: 2 });
        break;
      }
      case 'look':
        client.lookX = num(m.x, 0, WORLD, CENTER); client.lookY = num(m.y, 0, WORLD, CENTER);
        break;
      // dev only: end the battle now with the given side winning (for testing the end-of-battle flow and music)
      case 'dev_end':
        if (opts.dev && phase === 'play') forceWin(m.w === 'allies' ? 'allies' : 'axis');
        break;
      // dev only: knock out your own tank, credited to the nearest enemy (for testing the knocked-out card)
      case 'dev_die':
        if (opts.dev && t && t.alive) {
          const foe = tanks.filter(o => o.alive && o.team !== t.team).sort((p, q) => Math.hypot(p.x - t.x, p.y - t.y) - Math.hypot(q.x - t.x, q.y - t.y))[0];
          killTank(t, foe || null);
        }
        break;
      case 'view':
        client.viewW = num(m.w, 320, 4000, 1600); client.viewH = num(m.h, 240, 3000, 900);
        break;
    }
  }

  // build the per-client snapshot: everything near their camera + global state
  function snapshotFor(client, includeBoard) {
    const t = client.tank;
    let cx, cy, fov = 1.1, sp = null;
    if (t) {
      cx = t.alive ? t.x : t.deathX; cy = t.alive ? t.y : t.deathY; fov = t.fov;
      if (t.alive && client.camX !== undefined && Math.hypot(client.camX - t.x, client.camY - t.y) < 1800) { cx = client.camX; cy = client.camY; }
    } else {
      // spectator: follow one of the top tanks, switching every 12 s
      let f = tanks.find(x => x.id === client.spec.id);
      if (!f || !f.alive || time > client.spec.t) {
        const alive = tanks.filter(x => x.alive).sort((a, b) => b.score - a.score);
        f = alive[Math.floor(Math.random() * Math.min(4, alive.length))];
        client.spec.id = f ? f.id : null; client.spec.t = time + 12;
      }
      sp = client.spec.id;
      cx = f ? f.x : CENTER; cy = f ? f.y : CENTER;
    }
    if ((!t || !t.alive) && client.lookX !== undefined) { cx = client.lookX; cy = client.lookY; }
    const vs = viewSize(fov, client.viewW, client.viewH);
    const hw = vs.w / 2 + 250, hh = vs.h / 2 + 250;
    const near = (x, y, m = 0) => Math.abs(x - cx) < hw + m && Math.abs(y - cy) < hh + m;

    const T = [];
    const rowSide = t ? t.team : client.lockTeam;   // platoons are only sent for your own side
    for (const k of tanks) {
      if (!k.alive) continue;
      T.push([k.id, TEAM_IDS.indexOf(k.team), k.cls.idx, r1(k.x), r1(k.y), r3(k.hullA), r3(k.turA), r1(k.r),
        r2(k.hp / k.maxHp), k.invuln > 0 ? 1 : 0, k.name, k.cls.mgs ? k.mgRel.map(r2) : 0, k.rank, k.partsFx(), k.lights ? 1 : 0, k.honk ? 1 : 0, k.cls.hullGun ? r3(k.gunRel) : 0,
        k.team === rowSide ? platoons.idOf(k) : 0]);
    }
    const B = [];
    // last field: 1 if this client fired it (so it can draw its own rounds differently)
    for (const b of bullets) if (near(b.x, b.y)) B.push([b.id, r1(b.x), r1(b.y), r1(b.r), TEAM_IDS.indexOf(b.team), KINDS.indexOf(b.kind), r3(b.a), t && b.owner === t ? 1 : 0]);
    const O = [];
    const seer = t ? t.team : client.lockTeam;   // enemy mines are never sent
    for (const o of obstacles) if (!o.dead && near(o.x, o.y, o.r) && !(o.W && o.W.hidden && o.team !== seer)) O.push([o.id, o.ti, r1(o.x), r1(o.y), r3(o.a), r2(o.hp / o.maxHp), r3(o.gunA), r2(o.grow), o.team ? TEAM_IDS.indexOf(o.team) : -1, o.E && o.owner ? o.owner.name : 0, (o.E || o.W) && o.owner ? o.owner.id : 0]);   // built guns: who built it
    const E = [];
    for (const e of events) if (e.x === undefined || near(e.x, e.y, 400)) E.push(e);
    for (const e of client.pending) E.push(e);
    client.pending.length = 0;

    const snap = { t: 's', tm: r3(time), T, B, O, E };
    // your side's forward HQs, wherever they are (the deploy map lists them): [id, x, y, spawn code it counts as,
    // 1 if you can deploy there now, builder's name]
    snap.hq = obstacles.filter(o => o.W && o.W.effect === 'hq' && !o.dead && o.grow >= 1 && o.team === seer)
      .map(o => [o.id, r1(o.x), r1(o.y), hqProxy(o), hqOk(o) && hqProxy(o) != null ? 1 : 0, o.owner ? o.owner.name : '']);
    // conquest state is tiny, so it goes out every snapshot
    snap.cp = points.map(p => [r2(p.prog), p.owner === 'axis' ? 1 : p.owner === 'allies' ? 2 : 0, p.contested ? 1 : 0, p.active ? 1 : 0, p.nd, p.ns, p.canAtt ? 1 : 0, p.canDef ? 1 : 0, p.svd || 0, p.svs || 0]);
    snap.ln = LINES.map(L => (lineClosed[L] ? 2 : lineDead[L] ? 1 : 0));   // 2 = closed this battle, 1 = defeated
    if (LINE_GROUPS) snap.lng = lineGroup;   // which nations attack down each line this battle (Z.setLineGroups)
    snap.rs = [reserveTotal('axis'), reserveTotal('allies')];
    snap.wx = [cond.t, cond.w];   // time of day, weather
    snap.rl = LINES.map(L => (lineDead[L] ? null : reserves[ATTACKER][L]));
    snap.ph = phase === 'play' ? 0 : [winner === 'axis' ? 1 : 2, Math.max(0, Math.ceil(phaseEnd - time)), winWhy, nextMap ? nextMap.name : ''];
    if (phase === 'play' && !RANGE) snap.bt = Math.max(0, Math.ceil(battleEnd - time));   // battle clock
    if (phase === 'play' && suddenDeath) snap.sd = 1;
    if (HOLD) snap.tk = [Math.ceil(tickets.axis), Math.ceil(tickets.allies)];
    snap.lg = r1(Math.max(0, (client.logiEnd || 0) - time));                     // your logistics load (s)
    // leaderboard: [id, team, name, score, kills, deaths, rank, alive, logistics load (allies only, else -1), nation,
    // platoon call sign and its attack line (your own side only, else ''), 1 if in command of their side]
    if (includeBoard) snap.on = clients.size;   // people connected (playing or on the menu)
    // last field: logistics load in seconds, only for your own side's rows (-1 for the enemy's, so it never leaves the server)
    const myTeam = t ? t.team : client.lockTeam;
    // the commander, for your own side: [stockpile, commander's name ('' none), 1 if it's you, seconds until each
    // strike (command.js strikeIds order) can be ordered again, your side's strikes on their way: [x, y, heading,
    // seconds until the aircraft reach the area, strike index, how much of an artillery strike is left 1..0]], the most it can stockpile, supplies a second it is gaining, 1 if a bot is in command
    if (COMMAND_ON && stock[myTeam] != null) snap.cm = [Math.floor(stock[myTeam]), cmdr[myTeam] ? cmdr[myTeam].name : '', cmdr[myTeam] && cmdr[myTeam] === t ? 1 : 0,
      CMD.strikeIds().map(id => Math.max(0, Math.ceil((strikeCool[myTeam][id] || 0) - time))),
      strikes.filter(k => k.team === myTeam).map(k => [r1(k.x), r1(k.y), r3(k.a), r1(Math.max(0, k.t0 + k.S.delay - time)), CMD.strikeIds().indexOf(k.sid), r3(strikeLeft(k))]),
      capOf(myTeam), r2(gain[myTeam] || 0), cmdr[myTeam] && cmdr[myTeam].isBot ? 1 : 0];
    // flares burning (for everyone): [x, y, radius, seconds left, seconds each burns, whose (TEAM_IDS index)]
    if (lights.length) snap.fl = lights.map(l => [r1(l.x), r1(l.y), l.r, r1(Math.max(0, l.end - time)), l.burn, TEAM_IDS.indexOf(l.team)]);
    // platoons: yours (platoons.view), your side's (with the board), and the strike requests if you're in command
    if (t) snap.sq = platoons.view(t);
    if (includeBoard && myTeam) { snap.sql = platoons.sideView(myTeam); snap.sll = t ? platoons.linesFor(t) : []; }   // and the lines it may take
    if (COMMAND_ON && t && cmdr[myTeam] === t) snap.rq = platoons.requestsFor(myTeam);
    if (includeBoard) snap.lb = tanks.filter(k => !k.dummy).map(k => [k.id, TEAM_IDS.indexOf(k.team), k.name, k.score, k.kills, k.deaths, k.rank, k.alive ? 1 : 0,
      k.team === myTeam ? Math.round(logiLoad(k)) : -1, k.cls ? k.cls.faction : k.nation || '', k.team === myTeam ? platoons.nameOf(k) : '', k.team === myTeam ? platoons.lineOf(k) || '' : '', cmdr[k.team] === k ? 1 : 0]);
    if (t) {
      // per component (armor.js COMPONENT_IDS order): pt seconds until repaired (0 = working), ph health 0..1
      snap.you = { pt: ARMOR.COMPONENT_IDS.map(k => Math.ceil(t.parts[k].down)), ph: ARMOR.COMPONENT_IDS.map(k => r2(t.parts[k].hp / t.parts[k].max)), id: t.id, alive: t.alive ? 1 : 0, score: t.score, rank: t.rank, deaths: t.deaths, c: t.cls.idx, kills: t.kills, fov: r3(t.fov), team: t.team, kc: Math.max(0, Math.ceil((t.kitAt || 0) - time)),
        // reload progress; a magazine gun only shows it while changing magazines (am = rounds left)
        rl: !t.alive || !t.cls.guns.length ? 0 : t.cls.guns[0].clip ? (t.magLoad[0] ? r2(clamp(t.cds[0] / t.gunReload(0), 0, 1)) : 0) : r2(clamp(t.cds[0] / t.gunReload(0), 0, 1)),
        am: t.cls.guns.length && t.cls.guns[0].clip ? t.ammo[0] : undefined,
        rl2: t.alive && t.cls.grp2 >= 0 ? r2(clamp(t.cds[t.cls.grp2] / t.gunReload(t.cls.grp2), 0, 1)) : undefined,   // second gun's reload
        // support trucks: supplies left, building progress (0..1), supplies a full truck carries, then for each thing on
        // its build menu (support.js buildsOf order) how many of yours are standing and the most you may have
        sv: t.cls.support ? [t.supply, t.build ? r2(t.build.t / t.build.time) : 0, SUPPORT.carryOf(t.clsId),
          ...SUPPORT.buildsOf(t.clsId).flatMap(id => buildLimit(t, id))] : undefined,
        // main gun ammo: AP left, APCR left, which is loaded (0 AP, 1 APCR)
        ap: t.ammoAP > 0 ? 1 : 0, ar: t.ammoAPCR > 0 ? 1 : 0, as: t.ammoSel === 'apcr' ? 1 : 0, aq: t.ammoNext === 'apcr' ? 1 : 0,
        mb: t.cls.mgs ? t.mgBear.reduce((m, b, i) => m | (b ? 1 << i : 0), 0) : 0,
        // MG rounds left, and belt-change progress (1 = just started, 0 = ready)
        ma: t.cls.mgs ? t.mgAmmo : 0,
        mr: t.cls.mgs ? t.mgMag.map((v, i) => r2(v / t.cls.mgs[i].mag)) : 0 };
    } else snap.sp = sp;
    return snap;
  }
  // events are shared by all snapshots built in one round, then cleared
  function endSnapshotRound() { events = []; }

  // ---------- init ----------
  for (const type in OB_CAP) for (let i = 0; i < OB_CAP[type]; i++) spawnObstacle(type);
  balanceBots();
  if (RANGE) spawnDummies();

  return {
    step, handle, addClient, removeClient, snapshotFor, endSnapshotRound,
    get time() { return time; },
    get phase() { return phase; },
    // read-only view of the battle, for tests and tools
    inspect: () => ({ phase, winner, cond: { ...cond }, closed: { ...lineClosed }, dead: { ...lineDead },
      points: points.map(p => ({ id: p.id, owner: p.owner })),
      tanks: tanks.map(t => ({ team: t.team, alive: t.alive, bot: !!t.isBot, x: t.x, y: t.y, vx: t.vx, vy: t.vy, r: t.r,
        id: t.id, name: t.name, cls: t.clsId, platoon: t.platoon ? t.platoon.id : 0, lead: !!(t.platoon && t.platoon.leader === t), ai: t.ai ? { obj: t.ai.obj } : null, score: t.score, kills: t.kills, deaths: t.deaths, stats: { ...t.stats }, medals: { ...t.medals } })) }),
    stats: () => ({ tanks: tanks.length, humans: tanks.filter(t => !t.isBot).length, bullets: bullets.length, obstacles: obstacles.length, clients: clients.size }),
  };
}

module.exports = { createGame };
