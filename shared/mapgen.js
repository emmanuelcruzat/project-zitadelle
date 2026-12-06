/* ZITADELLE — builds a battlefield from a map definition (shared/maps/<id>.js).
   Pure and deterministic: the same definition gives the same battlefield on the server and in every browser.
   It knows nothing about game rules; it only lays out the capture-point graph, rear areas, river, buildings and streets.

   A map definition:
     world                    side of the square battlefield (default 8000)
     attacker, defender       the sides: 'axis' / 'allies' (or a nation id, 'de', 'su', ..., for its side)
     nations?: { axis: [...], allies: [...] }   which nations fight for each side (see SIDE_NATIONS in shared.js)
     lineGroups?: [[nation, ...], ...]   instead of each line's own nations: groups of the attacker's nations dealt out
                              over the lines each battle (every group on at least one open line), any line any group
     swapSides?               the map can be fought the other way round too (shared.js): the server alternates, battle
                              by battle, between the attacker attacking and the defender attacking down the same lines
                              (then with all its nations on every line, and the other side defending with all of its)
     lineT                    where each line's points sit, as fractions of the way from its start to its goal
     bow                      how far lines bow out sideways (world units, at mid-line)
     jitter?                  { across, along }: how far each point wanders off that smooth bow, sideways (as a
                              fraction of the line's length, default 0.06) and along it (fraction, default 0.03)
     goals: [{ id, name, x, y, r, capScale, church?, landmark?, site?, after? }]   the defender's objectives (O1, O2, ...);
                              site: 'airfield' (or { kind: 'airfield', a, ...SITES.airfield to change }) builds that
                              instead of a village (see SITES below)
                              after: another goal's id puts this one behind it: the attacker takes that one first,
                              then this (and has to hold both to win)
     links?: [[goalId, goalId], ...]   roads joining objectives side by side (no order of capture between them)
     connect?: [[goalId, goalId], ...] objectives that open each other: a road between them, and holding either lets
                              the attacker go for the other; both always count toward the win, whichever lines are open
     lines: [{ id, from: {x, y}, goal, bow: ±1, bowAmp?, names: [...], nations? }]   attack lines, first point =
                              attacker's start; bow is which side it bends to, bowAmp how far (default: the map's
                              bow); nations: which of the attacker's nations fight on this line (default: all)
     openLines?: [min, max]   how many lines are open each battle (default: all); the game picks which
     defRears: [{ x, y, goal? }]   the defender's rear assembly areas; one with a goal (an objective's id) goes
                              to whichever side holds that objective (shared.js rearTeam)
     seed                     for the buildings
     farmsteads               how many small farms to scatter along the lines
     villages?: { taper }     how much smaller the villages get down a line, away from its objective (default 0.55:
                              the point at the attacker's end has a bit over half the houses of the one by the objective)
     railway?: { pts: [[x, y], ...], station? }   a railway line's course (smoothed), two tracks from edge to edge; station:
                              the id of a goal built as a station (SITES.station), whose platform straight the line
                              runs through (its points either side of the station lead in to that straight's ends)
     river?: { pts: [[x, y], ...], width, bridge? }   a river's course (smoothed), bridged wherever a route or main street crosses
                              (bridge: a deck's half width, default BRIDGE_HW; every other bridge is a steel truss)
     hedges?, fields?, lanes?  hedgerow rules, farmland size and the lane network for this map (see shared/countryside.js)
     forests?: { count, size: [min, max], gap? }   woods scattered over the countryside (radius range; gap: space
                              between neighbouring woods, default 250, small or negative runs them together), clear of the town,
                              the river, points, rears and villages
     mode?: 'hold'             capture and hold (see shared.js): no attack lines; instead
       caps: [{ id, name, x, y, r, capScale, church?, landmark? }]   points either side can take at any time, and
       rears: [{ team, x, y }]   each side's headquarters (where it deploys besides the points it holds)
     mode?: 'range'            a test range (see shared.js): no lines or points, just rears: [{ team, x, y }] where
                              each side deploys; the game parks its dummies by dummies: { x, y, cols, gap, rowGap, face }
     city?: { x, y, r, core }  a town: winding avenues along the attack routes, ring roads and side streets, built up
                              solid in the core and thinning to houses with gardens toward r
*/
(function (root) {
'use strict';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const TAU = Math.PI * 2;
const BRIDGE_HW = 65;   // a bridge deck's half width: two lanes, room for the biggest tank with a little to spare

// What an objective can be instead of a village (a goal's site). Sizes in world units, [length, width].
//   airfield: a small forward airfield. A dirt runway through the point, a taxiway off it to a hardstanding apron and,
//   behind the apron, hangars; a hut at one end of the apron and a radar (a concrete operations bunker with the
//   antenna on its roof) at the other; its own little road grid (a road behind the hangars, and one past each end of
//   the apron from the runway out the back) that the roads from outside join; camp structures round it like the rear
//   areas' (kit); a few buildings across the runway (far); and its capture flag on the grass between the runway and the apron. cross: a second runway across the first, away from the buildings (null: none). Open ground: the only cover is the buildings. The runway and apron are
//   PADS (flat ground, drawn under everything and kept clear of fields, hedges and scrub).
// the rear camps' structures, [length, width] (the camps below, and a site's kit)
const CAMP_KIT = { command: [124, 78], tent: [84, 56], crates: [78, 52], drums: [92, 42], sandbags: [190, 18] };
const SITES = {
  airfield: { runway: [2700, 160], apron: [960, 320], taxi: 160, hangars: 2, hangar: [200, 140], hut: [95, 64], radar: [110, 84], gap: 70,
    // camp structures: [kind, u, v, turned], u along the runway, v across it ("back": that far behind the road behind the hangars)
    kit: [['tent', -320, 'back'], ['crates', -180, 'back'], ['command', 0, 'back'], ['tent', 180, 'back'], ['drums', 320, 'back'],
      ['sandbags', -1, 'apron', true], ['sandbags', 1, 'apron', true]],   // (beside the apron: u -1 / 1, just past the grid)
    // across the runway from the apron: [kind, u, how far back from the runway's edge, [length, width]]: fuel drums, a
    // small hangar facing the runway, and a hut
    // (inside the capture circle, west of the second runway)
    far: [['drums', -390, 0], ['hangar', -215, 0, [170, 120]], ['hut', -25, 0, [80, 56]]],
    west: { north: 900 },
    stub: 220,   // the road behind the hangars carried on this far past the cross streets at each end   // the street past the apron's west end carried on north across the runway, this far beyond it
    farApron: 100,
    farGap: 40,   // the strip of grass between that apron and the buildings' fronts   // in front of them, the runway widened by this much (a small apron of its own)
    // a second runway: crossing the first at u = at, ang off it; shift moves the apron, its buildings, grid and kit
    // along the runway (to make room for it)
    cross: { len: 2150, at: 500, ang: 0.87, off: -300 }, shift: -300 },
  // a town on a grid of city blocks, around twice a village's size: cols x rows of rectangular blocks, each column
  // blockW wide and each row blockH deep (picked anew for each), street apart (wide enough for tanks between the house
  // fronts); outer blocks dropped now and then (dropCorner, dropEdge) so the edge isn't a straight line; the inner
  // streets carried on stub past the edge for the roads from outside to come in along; one main avenue past the plaza,
  // wider, two carriageways either side of a tree-lined median. The middle block is the plaza, a paved square with the
  // flag; the church (if the objective has one) faces it from the block to the north, and the town hall (hall: its
  // size) from across the avenue to the south, behind a forecourt with a fountain; park blocks (a lawn with trees)
  // beside it; the rest lined with
  // terraced town houses (house: [frontage], depth) facing the streets round a yard, with a big building (big:
  // [frontage], bigDeep: how much deeper) now and then (bigChance), a shed in the yard (yard), a few gaps and ruins. The whole town
  // stands on a paved PAD (kind 'town': drawn under the streets, and kept clear of fields, hedges and scrub).
  town: { cols: 4, rows: 5, blockW: [250, 380], blockH: [150, 220], street: 115, stub: 220, dropCorner: 0.6, dropEdge: 0.3, parks: 1,
    avenue: { w: 230, median: 54 },
    riverPark: { w: 220, reach: 500, step: 90 },   // a park along the river by the town: its width, how far past the town it runs   // the main avenue (the line south of the plaza): its width, and its median's
    house: [52, 88], depth: [46, 58], big: [110, 170], bigDeep: [15, 35], bigChance: 0.35, gaps: 0.04, yard: 0.6, ruins: 0.1, hall: [250, 112], hallRow: 270, church: [175, 100] },
  // a railway station. The objective is its forecourt (court: a paved square, the capture flag in it), the station
  // building (building) behind it, then the platform (platform) along the main line: two tracks (rails: how many,
  // gauge apart) running on out of the station as far as track either way (stopping short of the river and the map's
  // edge). Beyond the main line the goods yard: sidings (yard: length, where along, how many tracks) with goods wagons
  // standing on them (wagons, solid like buildings) and goods sheds behind (sheds: [where along, [length, width]]);
  // a water tower and a signal box (tower, signal: [u, v]). Its little road grid: a street across the front of the
  // forecourt (stub past each cross street), and a cross street at each end (U out) running south (south) and on north
  // over the main line on a level crossing, past the goods yard (north), for the roads from that side. The tracks and
  // platform are PADS (kinds 'rail' and 'platform': flat, crossable, kept clear of fields, hedges, woods and farms;
  // roads only cross them square-on). early: built before the villages, so they keep off its tracks.
  station: { early: true, len: 1500, track: 9000, rails: 2, gauge: 46, platform: [620, 40], building: [300, 92], court: [440, 150],
    street: 115, U: 430, stub: 240, south: 320, north: 300,
    yard: { len: 1000, at: 1100, tracks: 3 }, sheds: [[170, [240, 92]], [540, [240, 92]]], wagons: 11,
    tower: [-620, -372], signal: [-250, -358] },
};

// distance from p to segment ab
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1, t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return Math.hypot(ax + dx * t - px, ay + dy * t - py);
}
// where segments pq and ab cross, or null
function segCross(px, py, qx, qy, ax, ay, bx, by) {
  const d = (qx - px) * (by - ay) - (qy - py) * (bx - ax);
  if (!d) return null;
  const u = ((ax - px) * (by - ay) - (ay - py) * (bx - ax)) / d, v = ((ax - px) * (qy - py) - (ay - py) * (qx - px)) / d;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? { x: px + (qx - px) * u, y: py + (qy - py) * u, v } : null;
}
// a smooth curve through control points (Catmull-Rom), sampled roughly every `step` units
function smooth(ctrl, step) {
  const out = [];
  for (let i = 0; i + 1 < ctrl.length; i++) {
    const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    const n = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(ctrl[ctrl.length - 1].slice());
  return out;
}
// corners of an oriented rectangle, grown by m on every side
function corners(b, m = 0) {
  const c = Math.cos(b.a), s = Math.sin(b.a), hw = b.w / 2 + m, hh = b.h / 2 + m;
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => [b.x + x * c - y * s, b.y + x * s + y * c]);
}
// do two oriented rectangles overlap (separating-axis test)?
function overlap(A, B) {
  for (const P of [A, B]) for (let i = 0; i < 4; i++) {
    const [x1, y1] = P[i], [x2, y2] = P[(i + 1) % 4], nx = y1 - y2, ny = x2 - x1;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, y] of A) { const v = x * nx + y * ny; a0 = Math.min(a0, v); a1 = Math.max(a1, v); }
    for (const [x, y] of B) { const v = x * nx + y * ny; b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}
// a coarse spatial grid of items {x, y, rad, ...}
function grid(cell) {
  const m = new Map(), key = (x, y) => Math.floor(x / cell) + ',' + Math.floor(y / cell);
  return {
    add(it, x0, y0, x1, y1) {
      for (let x = Math.floor(x0 / cell); x <= Math.floor(x1 / cell); x++) for (let y = Math.floor(y0 / cell); y <= Math.floor(y1 / cell); y++) {
        const k = x + ',' + y; if (!m.has(k)) m.set(k, []); m.get(k).push(it);
      }
    },
    near(x, y, r) {
      const out = new Set();
      for (let gx = Math.floor((x - r) / cell); gx <= Math.floor((x + r) / cell); gx++) for (let gy = Math.floor((y - r) / cell); gy <= Math.floor((y + r) / cell); gy++)
        for (const it of m.get(gx + ',' + gy) || []) out.add(it);
      return out;
    },
  };
}

function buildMap(def, { WORLD, CAP_R, sideOf = x => x }) {
  // capture and hold, and the test range: no attack lines, each side deploys at its own rears (the range has no points)
  const HOLD = def.mode === 'hold' || def.mode === 'range';
  if (def.mode === 'range') def = Object.assign({}, def, { caps: [] });
  if (HOLD) def = Object.assign({}, def, { lines: [], lineT: def.lineT || [0], goals: (def.caps || []).map(c => Object.assign({}, c, { after: undefined })), defRears: [] });
  const ATTACKER = sideOf(def.attacker), DEFENDER = sideOf(def.defender);
  const LINES = def.lines.map(l => l.id);
  const NPT = def.lineT.length;                       // points per line
  const lineOf = L => def.lines.find(l => l.id === L);
  const goalOf = l => def.goals.find(g => g.id === l.goal);
  let seed = def.seed || 1;
  const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };

  // ---------- capture points: each line's chain, then the goals ----------
  const CAP_POINTS = [];
  // the points wander a little off the smooth bow, so a line isn't a perfect arc (their own random stream, so the
  // rest of the map doesn't change with it); the first point less, to stay by the attacker's start
  const jit = Object.assign({ across: 0.06, along: 0.03 }, def.jitter || {});
  let jseed = ((def.seed || 1) * 7919) % 2147483647 || 1;
  const jr = () => { jseed = (jseed * 16807) % 2147483647; return jseed / 2147483647 * 2 - 1; };
  // (and keep off the river: a few tries, else the point stays on the bow)
  const rpts = def.river ? smooth(def.river.pts, 70) : null;
  const wet = (x, y) => rpts && rpts.some((q, i) => i + 1 < rpts.length && segDist(x, y, ...q, ...rpts[i + 1]) < CAP_R + def.river.width / 2 + 120);
  for (const l of def.lines) {
    const s = l.from, g = goalOf(l), dx = g.x - s.x, dy = g.y - s.y, len = Math.hypot(dx, dy);
    const px = -dy / len * l.bow, py = dx / len * l.bow;   // perpendicular, bowing outward
    const at = (t, off) => {
      const bow = (l.bowAmp != null ? l.bowAmp : def.bow) * Math.sin(Math.PI * t) + off;
      return [Math.round(s.x + dx * t + px * bow), Math.round(s.y + dy * t + py * bow)];
    };
    def.lineT.forEach((t, k) => {
      const w = k === 0 ? 0.4 : 1;
      let xy = null;
      for (let tries = 0; tries < 6 && !xy; tries++) {
        const c = at(t + jr() * jit.along * w, jr() * jit.across * len * w);
        const last = k > 0 && CAP_POINTS[CAP_POINTS.length - 1], gap = k > 0 ? (t - def.lineT[k - 1]) * len * 0.75 : 0;
        const nxt = k + 1 < NPT ? at(def.lineT[k + 1], 0) : [goalOf(l).x, goalOf(l).y];   // (leave room for the next one)
        const crowd = CAP_POINTS.concat(def.goals, [{ x: nxt[0], y: nxt[1] }])   // (clear, as shared/mapcheck.js wants)
          .some(q => Math.hypot(c[0] - q.x, c[1] - q.y) < CAP_R + (q.r || CAP_R) + 300);
        if (!wet(...c) && !crowd && !(last && Math.hypot(c[0] - last.x, c[1] - last.y) < gap)) xy = c;   // (nor bunch up)
      }
      xy = xy || at(t, 0);
      CAP_POINTS.push({ id: l.id + (NPT - k), name: l.names[k], line: l.id, k, r: CAP_R, capScale: 1, x: xy[0], y: xy[1] });
    });
  }
  for (const g of def.goals) CAP_POINTS.push({ id: g.id, name: g.name, line: null, k: NPT, x: g.x, y: g.y, r: g.r || CAP_R, capScale: g.capScale || 1 });
  const GOALS = CAP_POINTS.map((p, i) => (p.line ? -1 : i)).filter(i => i >= 0);
  // neighbours: prev = toward the attacker's start, next = toward the goal (a goal's next: the goal behind it)
  const goalIdx = id => CAP_POINTS.findIndex(q => !q.line && q.id === id);
  CAP_POINTS.forEach((p, i) => {
    if (p.line) { p.prev = p.k > 0 ? [i - 1] : []; p.next = p.k < NPT - 1 ? i + 1 : goalIdx(lineOf(p.line).goal); }
    else {
      const g = def.goals.find(q => q.id === p.id), behind = def.goals.find(q => q.after === p.id);
      p.prev = CAP_POINTS.map((q, j) => (q.line && q.k === NPT - 1 && lineOf(q.line).goal === p.id ? j : -1)).filter(j => j >= 0);
      if (g.after && goalIdx(g.after) >= 0) p.prev.push(goalIdx(g.after));
      // connected objectives, after its lines (so falling back to deploy walks down a line first)
      for (const pair of def.connect || []) if (pair.includes(p.id)) { const o = goalIdx(pair[0] === p.id ? pair[1] : pair[0]); if (o >= 0 && !p.prev.includes(o)) p.prev.push(o); }
      p.next = behind ? goalIdx(behind.id) : -1;
    }
  });

  // ---------- rear assembly areas: one behind each line's start, and the defender's own ----------
  const REARS = [];
  for (const l of def.lines) {
    const s = l.from, g = goalOf(l), dx = g.x - s.x, dy = g.y - s.y, len = Math.hypot(dx, dy);
    REARS.push({ team: ATTACKER, line: l.id, name: 'Rear ' + l.id, x: clamp(s.x - dx / len * 700, 450, WORLD - 450), y: clamp(s.y - dy / len * 700, 450, WORLD - 450) });
  }
  for (const r of def.defRears) {
    const goal = r.goal ? CAP_POINTS.findIndex(p => !p.line && p.id === r.goal) : -1;
    REARS.push({ team: DEFENDER, line: null, name: goal >= 0 ? 'Rear ' + r.goal : 'Rear', x: r.x, y: r.y, goal });
  }
  if (HOLD) for (const r of def.rears || []) REARS.push({ team: sideOf(r.team), line: null, name: def.mode === 'range' ? 'Firing line' : 'HQ', x: r.x, y: r.y });

  // the main routes: each line's rear -> its points -> its goal; each goal -> the nearest defender rear
  const defRears = REARS.filter(r => r.team === DEFENDER);
  // capture and hold: the road from cap to cap, and from each headquarters to its two nearest caps
  const ROUTES = HOLD ? CAP_POINTS.slice(1).map((p, i) => [[CAP_POINTS[i].x, CAP_POINTS[i].y], [p.x, p.y]])
    .concat(...REARS.map(r => CAP_POINTS.slice().sort((a, b) => Math.hypot(a.x - r.x, a.y - r.y) - Math.hypot(b.x - r.x, b.y - r.y)).slice(0, 2).map(p => [[r.x, r.y], [p.x, p.y]])))
    : def.lines.map(l => [REARS.find(r => r.line === l.id), ...CAP_POINTS.filter(p => p.line === l.id), goalOf(l)].map(p => [p.x, p.y]))
    .concat(def.goals.map(g => {
      const r = defRears.reduce((a, b) => (Math.hypot(b.x - g.x, b.y - g.y) < Math.hypot(a.x - g.x, a.y - g.y) ? b : a));
      return [[g.x, g.y], [r.x, r.y]];
    }))
    // a goal behind another: the road between them
    .concat(def.goals.filter(g => g.after && goalIdx(g.after) >= 0).map(g => { const a = CAP_POINTS[goalIdx(g.after)]; return [[a.x, a.y], [g.x, g.y]]; }))
    // roads joining objectives side by side (linked or connected)
    .concat((def.links || []).concat(def.connect || []).filter(([a, b]) => goalIdx(a) >= 0 && goalIdx(b) >= 0)
      .map(([a, b]) => [CAP_POINTS[goalIdx(a)], CAP_POINTS[goalIdx(b)]].map(p => [p.x, p.y])));

  // ---------- river ----------
  const RIVER = def.river ? { pts: smooth(def.river.pts, 70), hw: def.river.width / 2, bridges: [] } : null;
  const riverDist = (x, y) => {
    if (!RIVER) return Infinity;
    let d = Infinity;
    for (let i = 0; i + 1 < RIVER.pts.length; i++) d = Math.min(d, segDist(x, y, ...RIVER.pts[i], ...RIVER.pts[i + 1]));
    return d;
  };
  // where a polyline crosses the river: [{ x, y, i }] (i = river segment)
  function riverCrossings(poly) {
    const out = [];
    if (!RIVER) return out;
    for (let j = 0; j + 1 < poly.length; j++) for (let i = 0; i + 1 < RIVER.pts.length; i++) {
      const c = segCross(...poly[j], ...poly[j + 1], ...RIVER.pts[i], ...RIVER.pts[i + 1]);
      if (c) { const dx = poly[j + 1][0] - poly[j][0], dy = poly[j + 1][1] - poly[j][1], l = Math.hypot(dx, dy) || 1; out.push({ x: c.x, y: c.y, i, dx: dx / l, dy: dy / l }); }
    }
    return out;
  }

  // ---------- town streets ----------
  // Avenues follow the attack routes in from the edge of town to their goals and on to the centre, winding a
  // little; irregular ring roads circle the centre; side streets join the rings at random angles, closer
  // together in the old core than in the suburbs. Each street: { pts, w, main }.
  const city = def.city || null;
  const STREETS = [];
  const inCity = (x, y, m = 0) => !!city && Math.hypot(x - city.x, y - city.y) < city.r + m;
  function wobbly(ctrl, amp) {   // subdivide and nudge sideways, then smooth
    const out = [ctrl[0]];
    for (let i = 0; i + 1 < ctrl.length; i++) {
      const [ax, ay] = ctrl[i], [bx, by] = ctrl[i + 1], l = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(l / 320));
      if (l < 1) continue;   // the same point twice (a goal on the town centre): nothing to walk, and no direction to nudge in
      for (let k = 1; k <= n; k++) {
        const t = k / n, j = k < n ? rnd(-amp, amp) : 0;
        out.push([ax + (bx - ax) * t - (by - ay) / l * j, ay + (by - ay) * t + (bx - ax) / l * j]);
      }
    }
    return smooth(out, 60);
  }
  if (city) {
    const { x: cx, y: cy, r: R, core } = city;
    const ringBase = [core * 0.32, core * 0.62, core, R * 0.8];
    const phases = ringBase.map(() => [rnd(0, TAU), rnd(0, TAU), rnd(0.04, 0.08), rnd(0.02, 0.05)]);
    const ringR = (k, a) => { const [p1, p2, a1, a2] = phases[k]; return ringBase[k] * (1 + a1 * Math.sin(3 * a + p1) + a2 * Math.sin(5 * a + p2)); };
    const atR = (a, r) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    // avenues along the attack routes
    const avenueAngles = [];
    for (const l of def.lines) {
      const pts = CAP_POINTS.filter(p => p.line === l.id), inside = pts.filter(p => inCity(p.x, p.y));
      const first = inside[0] || goalOf(l), a = Math.atan2(first.y - cy, first.x - cx);
      avenueAngles.push(a);
      STREETS.push({ pts: wobbly([atR(a, R + 150), ...inside.map(p => [p.x, p.y]), [goalOf(l).x, goalOf(l).y], [cx, cy]], 45), w: 150, main: true });
    }
    if (HOLD) {
      for (const q of [...CAP_POINTS.filter(p => !inCity(p.x, p.y)), ...REARS]) {
        const a = Math.atan2(q.y - cy, q.x - cx);
        avenueAngles.push(a);
        STREETS.push({ pts: wobbly([atR(a, R + 150), [cx, cy]], 45), w: 150, main: true });
      }
    }
    // more avenues in the widest gaps between them
    const sorted = avenueAngles.map(a => (a + TAU) % TAU).sort((a, b) => a - b);
    sorted.forEach((a, i) => {
      const b = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + TAU, gap = b - a;
      const n = Math.floor(gap / 0.85);
      for (let k = 1; k <= n; k++) {
        const m = a + gap * k / (n + 1) + rnd(-0.1, 0.1);
        STREETS.push({ pts: wobbly([atR(m, R + 150), atR(m + rnd(-0.15, 0.15), core * 0.9), atR(m + rnd(-0.2, 0.2), ringBase[0])], 40), w: 140, main: true });
      }
    });
    // ring roads
    ringBase.forEach((_, k) => {
      const ctrl = [];
      for (let i = 0; i <= 48; i++) { const a = i / 48 * TAU; ctrl.push(atR(a, ringR(k, a))); }
      STREETS.push({ pts: smooth(ctrl, 60), w: k === 0 || k === 3 ? 120 : 135, main: true, ring: true });
    });
    // side streets: between each pair of rings, and out from the last ring to the edge of town
    const bands = [[0, 1, 260], [1, 2, 300], [2, 3, 420], [3, null, 620]];
    for (const [k0, k1, spacing] of bands) {
      const rMid = k1 == null ? (ringBase[k0] + R) / 2 : (ringBase[k0] + ringBase[k1]) / 2, n = Math.round(TAU * rMid / spacing);
      for (let i = 0; i < n; i++) {
        const a = (i + rnd(-0.35, 0.35)) / n * TAU, b = a + rnd(-0.12, 0.12);
        const p0 = atR(a, ringR(k0, a)), p1 = k1 == null ? atR(b, R * rnd(0.92, 1.02)) : atR(b, ringR(k1, b));
        if (k1 == null && rnd(0, 1) < 0.35) continue;
        STREETS.push({ pts: wobbly([p0, p1], 30), w: 105, main: false });
      }
    }
  }

  // ---------- bridges: wherever a main route or main street crosses the river, then enough to break up long stretches ----------
  if (RIVER) {
    const want = [];
    for (const poly of ROUTES) for (const c of riverCrossings(poly)) want.push(c);
    for (const s of STREETS) if (s.main) for (const c of riverCrossings(s.pts)) want.push(c);
    for (const c of want) if (!RIVER.bridges.some(b => Math.hypot(b.x - c.x, b.y - c.y) < 450)) RIVER.bridges.push({ x: c.x, y: c.y, i: c.i, hw: def.river.bridge || BRIDGE_HW, dx: c.dx, dy: c.dy });
    // no stretch of open water longer than ~2600 without a crossing (counting along the river)
    const along = [0];
    for (let i = 1; i < RIVER.pts.length; i++) along.push(along[i - 1] + Math.hypot(RIVER.pts[i][0] - RIVER.pts[i - 1][0], RIVER.pts[i][1] - RIVER.pts[i - 1][1]));
    const total = along[along.length - 1];
    let marks = RIVER.bridges.map(b => along[b.i]).concat([0, total]).sort((a, b) => a - b);
    for (let j = 0; j + 1 < marks.length; j++) {
      const gap = marks[j + 1] - marks[j];
      if (gap < 2600) continue;
      const n = Math.floor(gap / 2600);
      for (let k = 1; k <= n; k++) {
        const s = marks[j] + gap * k / (n + 1), i = Math.max(0, along.findIndex(v => v >= s) - 1), [x, y] = RIVER.pts[i];
        if (x < 300 || y < 300 || x > WORLD - 300 || y > WORLD - 300) continue;
        RIVER.bridges.push({ x, y, i, hw: def.river.bridge || BRIDGE_HW });
      }
    }
    // a bridge runs the way its road does (skewed across the river, sk: along-river shift per unit across, at most
    // 45 degrees off square); one with no road (to break up a long stretch) goes straight across
    RIVER.bridges.forEach((b, k) => {
      const [ax, ay] = RIVER.pts[b.i], [bx, by] = RIVER.pts[b.i + 1];
      b.a = Math.atan2(by - ay, bx - ax); b.truss = k % 2 === 0;
      const tx = Math.cos(b.a), ty = Math.sin(b.a), rt = b.dx != null ? b.dx * tx + b.dy * ty : 0, rn = b.dx != null ? -b.dx * ty + b.dy * tx : 1;
      b.sk = clamp(rt / (Math.abs(rn) > 0.05 ? rn : 0.05), -1, 1);
      delete b.dx; delete b.dy;
    });
  }

  // ---------- buildings ----------
  // Each building is an oriented rectangle {x, y, w, h, a, kind, s, br} that blocks vehicles and shells.
  // Villages (HAMLETS) sit on the points out in the country; the town is built along its streets.
  const BUILDINGS = [], HAMLETS = [], PARKS = [], PADS = [];
  const bgrid = grid(300);
  const add = b => {
    b.br = Math.hypot(b.w, b.h) / 2; BUILDINGS.push(b);
    bgrid.add(b, b.x - b.br, b.y - b.br, b.x + b.br, b.y + b.br);
    return b;
  };
  const dry = (x, y, r) => riverDist(x, y) > (RIVER ? RIVER.hw : 0) + r + 40;
  // is (x, y) within m of a railway (a station's tracks: PADS of kind 'rail')?
  const onRail = (x, y, m) => PADS.some(p => p.kind === 'rail' && Math.abs((x - p.x) * Math.cos(p.a) + (y - p.y) * Math.sin(p.a)) < p.w / 2 + m && Math.abs(-(x - p.x) * Math.sin(p.a) + (y - p.y) * Math.cos(p.a)) < p.h / 2 + m);
  // keep at least a tank's width of driveable gap between any two village buildings
  const fits = b => BUILDINGS.every(o => Math.hypot(o.x - b.x, o.y - b.y) > o.br + b.br + 70);

  // does building b stand on any of a village's streets (through its centre cx, cy at angles sas, 1.2 len long, with room
  // for a road on them)?
  const onStreet = (b, sas, len, cx, cy) => sas.some(sa => {
    const c = Math.cos(sa), sn = Math.sin(sa), d = [], u = [];
    for (const [x, y] of corners(b)) { d.push((x - cx) * -sn + (y - cy) * c); u.push((x - cx) * c + (y - cy) * sn); }
    if (Math.min(...u) > len * 0.6 + 30 || Math.max(...u) < -len * 0.6 - 30) return false;
    return Math.min(...d) < 32 && Math.max(...d) > -32;
  });
  // dir: which way the village's main street runs (else any way); size: 1 = a full village, less for a smaller one
  // (fewer houses on a shorter street, and no cross street below 0.7)
  function hamlet(cx, cy, big, name, goal, dir, size = 1) {
    let ang = rnd(0, Math.PI);
    if (dir != null) ang = dir;
    const n0 = big ? 9 + (rnd(0, 4) | 0) : 4 + (rnd(0, 4) | 0), n = big ? Math.max(4, Math.round(n0 * size)) : n0;
    const len = big ? Math.round(760 * (0.55 + 0.45 * size)) : 460;
    const h = { x: cx, y: cy, a: ang, len, name, big, b0: BUILDINGS.length };
    const streets = [ang];
    if ((big && size >= 0.7) || rnd(0, 1) < 0.3) streets.push(ang + Math.PI / 2 + rnd(-0.3, 0.3));
    h.streets = streets;
    if (goal && goal.church) add({ x: cx + Math.cos(ang + 0.8) * 150, y: cy + Math.sin(ang + 0.8) * 150, w: 155, h: 96, a: ang, kind: 'church', s: 0.5 });
    let tries = 0, placed = 0;
    while (placed < n && tries++ < n * 14) {
      const sa = streets[(rnd(0, streets.length)) | 0];
      const along = rnd(-len / 2, len / 2), side = rnd(0, 1) < 0.5 ? -1 : 1;
      const r = rnd(0, 1), kind = r < 0.17 ? 'barn' : r < 0.32 ? 'ruin' : 'house';
      const w = kind === 'barn' ? rnd(165, 215) : rnd(82, 128), d = kind === 'barn' ? rnd(78, 98) : rnd(56, 78);
      const off = side * (66 + d / 2 + rnd(0, 45));
      const ca = Math.cos(sa), sn = Math.sin(sa);
      const b = { x: cx + ca * along - sn * off, y: cy + sn * along + ca * off, w, h: d, a: sa + rnd(-0.08, 0.08), kind, s: rnd(0, 1) };
      b.br = Math.hypot(w, d) / 2;
      if (b.x < 200 || b.y < 200 || b.x > WORLD - 200 || b.y > WORLD - 200 || !fits(b) || inCity(b.x, b.y, 60) || !dry(b.x, b.y, b.br) || onRail(b.x, b.y, b.br + 30)) continue;
      if (onStreet(b, streets, len, cx, cy)) continue;   // (houses on one street keep off the other)
      add(b); placed++;
    }
    h.b1 = BUILDINGS.length; HAMLETS.push(h);
  }

  // an objective built as a site instead of a village (SITES); it still counts as a village for the scenery around
  // it (lanes, keeping farms and woods away), but grows no streets or orchards
  function site(p, g) {
    const o = typeof g.site === 'string' ? { kind: g.site } : g.site, S = Object.assign({}, SITES[o.kind], o);
    const a = o.a != null ? o.a : rnd(0, Math.PI), ca = Math.cos(a), sn = Math.sin(a);
    const at = (u, v) => ({ x: p.x + ca * u - sn * v, y: p.y + sn * u + ca * v });   // u along the runway, v across
    const atA = (u, v) => at(u + (S.shift || 0), v);   // the apron side's buildings, moved along the runway by shift
    const h = { x: p.x, y: p.y, a, len: S.runway ? S.runway[0] : S.cols ? S.cols * (S.blockW[1] + S.street) : S.len, name: p.name, big: true, site: o.kind, streets: [], b0: BUILDINGS.length };
    // (a line from (u0, v0) to (u1, v1) that stays out of the river, sampled every 40)
    // (no house already there, a village's, within m of the line either)
    const b00 = BUILDINGS.length;
    const freeAt = (u0, v0, u1, v1, m = 70) => { const k = Math.max(1, Math.ceil(Math.hypot(u1 - u0, v1 - v0) / 40)); for (let i = 0; i <= k; i++) { const q = at(u0 + (u1 - u0) * i / k, v0 + (v1 - v0) * i / k); for (let n = 0; n < b00; n++) { const b = BUILDINGS[n]; if (Math.hypot(b.x - q.x, b.y - q.y) < b.br + m) return false; } } return true; };
    const dryAt = (u0, v0, u1, v1, m = 60) => { const k = Math.max(1, Math.ceil(Math.hypot(u1 - u0, v1 - v0) / 40)); for (let i = 0; i <= k; i++) { const q = at(u0 + (u1 - u0) * i / k, v0 + (v1 - v0) * i / k); if (!dry(q.x, q.y, m)) return false; } return true; };
    if (o.kind === 'town') {
      // columns (along u) and rows (along v) of blocks, each its own size, so the blocks are rectangles of all sizes;
      // the streets' lines between them, then shifted so the plaza block sits on the objective
      const nu = S.cols, nv = S.rows, G = S.street;
      const [pi, pj] = S.plaza || [Math.floor(nu / 2), Math.floor(nv / 2)];   // the plaza
      // (the town hall's row deep enough for it and its forecourt: hallRow)
      const wu = Array.from({ length: nu }, () => rnd(S.blockW[0], S.blockW[1])), wv = Array.from({ length: nv }, (_, j) => (j === pj + 1 ? S.hallRow : rnd(S.blockH[0], S.blockH[1])));
      // the avenue: the row line just south of the plaza, wider than the other streets (S.avenue.w across)
      const kA = S.avenue ? pj + 1 : -1, gu = () => G, gv = k => (k === kA ? S.avenue.w : G);
      // each line's position (a street's middle): blocks w apart, plus half of each street either side
      const lines = (ws, gap) => ws.reduce((L, w, k) => (L.push(L[k] + gap(k) / 2 + w + gap(k + 1) / 2), L), [0]);
      let uL, vL;
      const bu = i => (uL[i] + gu(i) / 2 + uL[i + 1] - gu(i + 1) / 2) / 2, bv = j => (vL[j] + gv(j) / 2 + vL[j + 1] - gv(j + 1) / 2) / 2;   // a block's middle
      const layout = () => {
        uL = lines(wu, gu); vL = lines(wv, gv);
        const ou = bu(pi), ov = bv(pj);
        uL = uL.map(x => x - ou); vL = vL.map(x => x - ov);
      };
      layout();
      // the other objectives in the town (also): each gets a square of its own, on the block nearest it, the blocks
      // between stretched or squeezed so that block's middle lands right on the objective
      const fitTo = (ws, mid, k0, target) => {
        let k = 0;
        for (let i = 0; i < ws.length; i++) if (Math.abs(mid(i) - target) < Math.abs(mid(k) - target)) k = i;
        const between = [], d = (target - mid(k)) * Math.sign(k - k0);
        for (let i = Math.min(k, k0) + 1; i < Math.max(k, k0); i++) between.push(i);
        if (between.length) for (const i of between) ws[i] += d / between.length;
        else if (k !== k0) ws[k] += 2 * d;
        return k;
      };
      const extra = (S.also || []).map(id => def.goals.find(q => q.id === id)).filter(Boolean).map(q => {
        const dx = q.x - p.x, dy = q.y - p.y, e = { g: q, u: dx * ca + dy * sn, v: -dx * sn + dy * ca };
        e.i = fitTo(wu, bu, pi, e.u); layout();
        e.j = fitTo(wv, bv, pj, e.v); layout();
        return e;
      });
      // which blocks there are: the outer ones dropped here and there (the corners more often), so the town's edge
      // steps in and out; none in the river
      const has = {}, keep = new Set();
      for (const [i, j] of [[pi, pj]].concat(extra.map(e => [e.i, e.j]))) for (const dj of [-1, 0, 1]) keep.add(i + ',' + (j + dj));
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const edges = (i === 0 || i === nu - 1 ? 1 : 0) + (j === 0 || j === nv - 1 ? 1 : 0);
        if (edges && rnd(0, 1) < (edges === 2 ? S.dropCorner : S.dropEdge) && !keep.has(i + ',' + j)) continue;
        if (!dryAt(uL[i] + G / 2, bv(j), uL[i + 1] - G / 2, bv(j), 0) || !dryAt(bu(i), vL[j] + G / 2, bu(i), vL[j + 1] - G / 2, 0)) continue;
        // (nor where a village already stands)
        if (!freeAt(uL[i], vL[j], uL[i + 1], vL[j + 1], 0) || !freeAt(uL[i + 1], vL[j], uL[i], vL[j + 1], 0) || !freeAt(uL[i], bv(j), uL[i + 1], bv(j), 0)) continue;
        has[i + ',' + j] = true;
      }
      const there = (i, j) => !!has[i + ',' + j];
      // the town's ground: a paved pad under each block and its half of the streets round it
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) if (there(i, j))
        PADS.push(Object.assign(at((uL[i] + uL[i + 1]) / 2, (vL[j] + vL[j + 1]) / 2), { w: uL[i + 1] - uL[i], h: vL[j + 1] - vL[j], a, kind: 'town' }));
      // the streets: each line, wherever a block fronts it, in runs; an inner line's run reaching the edge of the
      // grid carried on past it (stub) for the roads from outside to come in along
      const runs = (L, n, m, front) => {
        for (let k = 0; k <= n; k++) {
          let s0 = null;
          for (let i = 0; i <= m; i++) {
            const on = i < m && (front(i, k - 1) || front(i, k));
            if (on && s0 == null) s0 = i;
            if (!on && s0 != null) {
              let e0 = (L === 'u' ? uL : vL)[s0], e1 = (L === 'u' ? uL : vL)[i];
              const in0 = e0, in1 = e1;   // (the run inside the town, before the stubs)
              if (k > 0 && k < n && s0 === 0) e0 -= S.stub;
              if (k > 0 && k < n && i === m) e1 += S.stub;
              const c = (L === 'u' ? vL : uL)[k], pt = t => (L === 'u' ? [t, c] : [c, t]);
              while (e1 - e0 > 200 && !(dryAt(...pt(e0), ...pt(e0 + 40)) && freeAt(...pt(e0), ...pt(e0 + 40)))) e0 += 40;
              while (e1 - e0 > 200 && !(dryAt(...pt(e1 - 40), ...pt(e1)) && freeAt(...pt(e1 - 40), ...pt(e1)))) e1 -= 40;
              if (dryAt(...pt(e0), ...pt(e1)) && freeAt(...pt(e0), ...pt(e1))) {
                const sa = a + (L === 'u' ? 0 : Math.PI / 2), mid = pt((e0 + e1) / 2);
                if (L === 'u' && k === kA) {
                  // the avenue: a carriageway each side of a median of grass and trees (h.medians, for the client)
                  const off = S.avenue.median / 2 + 34;
                  for (const sg of [-1, 1]) h.streets.push(Object.assign(at(mid[0], mid[1] + sg * off), { a: sa, l: e1 - e0 }));
                  (h.medians = h.medians || []).push(Object.assign(at(...pt((in0 + in1) / 2)), { a: sa, l: in1 - in0 - 60, w: S.avenue.median }));
                } else h.streets.push(Object.assign(at(...mid), { a: sa, l: e1 - e0 }));
              }
              s0 = null;
            }
          }
        }
      };
      runs('u', nv, nu, (i, j) => there(i, j));   // along u: the row lines
      runs('v', nu, nv, (j, i) => there(i, j));   // along v: the column lines
      // which block is what: the plaza (an open square with the flag), the church (if the objective has one) facing
      // it from the north and the town hall from the south, parks beside it
      // (and each other objective's square the same: its church, if it has one, facing it from the north)
      const kind = {};
      kind[pi + ',' + pj] = 'plaza'; if (g.church) kind[pi + ',' + (pj - 1)] = 'church'; if (S.hall) kind[pi + ',' + (pj + 1)] = 'hall';
      for (const e of extra) { kind[e.i + ',' + e.j] = 'plaza'; if (e.g.church) kind[e.i + ',' + (e.j - 1)] = 'church'; }
      const nextTo = [[1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]].map(([di, dj]) => (pi + di) + ',' + (pj + dj)).filter(k => has[k]);
      for (let k = 0; k < (S.parks || 0) && nextTo.some(q => !kind[q]); k++) {
        let pick; do { pick = nextTo[(rnd(0, nextTo.length)) | 0]; } while (kind[pick]);
        kind[pick] = 'park';
      }
      const put = (u, v, w, d, ang, kd) => {
        const q = at(u, v), b = { x: q.x, y: q.y, w, h: d, a: ang, kind: kd, s: rnd(0, 1), urban: true };
        if (q.x < 150 || q.y < 150 || q.x > WORLD - 150 || q.y > WORLD - 150 || !dry(q.x, q.y, Math.hypot(w, d) / 2)) return;
        add(b);
      };
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        if (!there(i, j)) continue;
        const cu = bu(i), cv = bv(j), BW = wu[i], BH = wv[j], what = kind[i + ',' + j];
        // (paved squares, for the client: h.squares, each with a fountain or not)
        const square = (u, v, w, d, fountain) => (h.squares = h.squares || []).push(Object.assign(at(u, v), { w, h: d, a, fountain }));
        if (what === 'plaza') { square(cu, cv, BW, BH, false); continue; }
        if (what === 'hall') {
          // the town hall across the back of its block, and its forecourt in front, opening onto the avenue: a paved
          // square with a fountain
          const hw = Math.min(S.hall[0], BW - 20), hd = Math.min(S.hall[1], BH - 70);
          put(cu, cv + BH / 2 - hd / 2 - 4, hw, hd, a + Math.PI, 'townhall');
          square(cu, cv - BH / 2 + (BH - hd - 8) / 2, BW, BH - hd - 8, true);
          continue;
        }
        if (what === 'park') { const q = at(cu, cv); PARKS.push({ x: q.x, y: q.y, s: Math.max(BW, BH), w: BW, h: BH, a }); continue; }
        const mark = what === 'church' ? ['church', S.church, 1] : null;
        if (mark) put(cu, cv + mark[2] * (BH / 2 - mark[1][1] / 2), mark[1][0], mark[1][1], a + (mark[2] > 0 ? 0 : Math.PI), mark[0]);
        // a terrace along each side, fronts to the street: the long north and south rows full width, the east and west
        // ones between them; now and then a big building (a warehouse, a hotel) in place of a few houses; a gap here
        // and there, and the odd ruin
        const dn = rnd(S.depth[0], S.depth[1]), ds = rnd(S.depth[0], S.depth[1]);
        const N = { u0: cu - BW / 2, u1: cu + BW / 2, v: cv - BH / 2, d: dn, along: true, face: 0 };
        const So = { u0: cu - BW / 2, u1: cu + BW / 2, v: cv + BH / 2, d: ds, along: true, face: Math.PI };
        const rows = mark ? [mark[2] > 0 ? N : So] : [N, So,
          { u0: cv - BH / 2 + dn + 4, u1: cv + BH / 2 - ds - 4, v: cu - BW / 2, d: rnd(S.depth[0], S.depth[1]), along: false, face: -Math.PI / 2 },
          { u0: cv - BH / 2 + dn + 4, u1: cv + BH / 2 - ds - 4, v: cu + BW / 2, d: rnd(S.depth[0], S.depth[1]), along: false, face: Math.PI / 2 }];
        let deep = [0, 0];   // (how far the big buildings reach into the yard, north and south)
        for (const r of rows) {
          const inward = r.v < (r.along ? cv : cu) ? 1 : -1;
          let t = r.u0;
          while (r.u1 - t >= S.house[0]) {
            // (a big one clear of the block's corners, where it'd reach into the side rows)
            const room = r.u1 - S.depth[1] - 8 - t, big = r.along && rows.length > 1 && t >= r.u0 + S.depth[1] + 8 && room >= S.big[0] && rnd(0, 1) < S.bigChance;
            let w = big ? rnd(S.big[0], Math.min(S.big[1], room)) : rnd(S.house[0], S.house[1]);
            if (r.u1 - t - w < S.house[0]) w = r.u1 - t;   // (the last one takes up what's left)
            const d = big ? Math.min(r.d + rnd(S.bigDeep[0], S.bigDeep[1]), BH / 2 - 8) : r.d;
            const mt = t + w / 2, mv = r.v + inward * d / 2;
            if (rnd(0, 1) > S.gaps) {
              const kd = rnd(0, 1) < S.ruins ? 'ruin' : big ? 'block' : 'townhouse';
              if (r.along) put(mt, mv, w, d, a + r.face, kd); else put(mv, mt, w, d, a + r.face, kd);
              if (big) deep[r === N ? 0 : 1] = Math.max(deep[r === N ? 0 : 1], d - r.d);
            }
            t += w + rnd(0, 3);
          }
        }
        // a workshop or shed in the yard, if there's room for one (YARD)
        if (!mark) {
          const sideW = 48, yu = BW - 2 * (sideW + 8) - 16, yv = BH - dn - ds - deep[0] - deep[1] - 24;
          if (yu >= 60 && yv >= 40 && rnd(0, 1) < S.yard) put(cu, cv - BH / 2 + dn + deep[0] + 12 + yv / 2, Math.min(yu, rnd(60, 120)), Math.min(yv, rnd(40, 70)), a, rnd(0, 1) < 0.5 ? 'barn' : 'townhouse');
        }
      }
      // a town with several objectives' squares: they all lead to it (h.pts), and it reaches as far as its grid does
      // (h.room: how far round its middle h.mid the farms and woods keep off)
      if (extra.length) {
        h.pts = [p].concat(extra.map(e => e.g));
        h.mid = at((uL[0] + uL[nu]) / 2, (vL[0] + vL[nv]) / 2);
        h.room = Math.hypot(uL[nu] - uL[0], vL[nv] - vL[0]) / 2 + S.stub;
      }
      if (S.name) h.name = S.name;
      // a park along the river where it passes the town: a strip of lawn (S.riverPark.w wide) following the bank on the
      // town's side, with a path down it and trees (h.riverPark, for the client), as park PADS so the fields and hedges
      // keep off it
      if (S.riverPark && RIVER) {
        const W = S.riverPark.w, reach = Math.hypot(uL[nu] - uL[0], vL[nv] - vL[0]) / 2 + S.riverPark.reach, rp = RIVER.pts;
        // (the whole width of the strip clear of the town's blocks and their streets)
        const onTown = (x, y) => PADS.some(q => q.kind === 'town' && Math.abs((x - q.x) * Math.cos(q.a) + (y - q.y) * Math.sin(q.a)) < q.w / 2 + W / 2 + 30 && Math.abs(-(x - q.x) * Math.sin(q.a) + (y - q.y) * Math.cos(q.a)) < q.h / 2 + W / 2 + 30);
        let run = [], best = [];
        for (let k = 1; k + 1 < rp.length; k++) {
          const [x, y] = rp[k], tx = rp[k + 1][0] - rp[k - 1][0], ty = rp[k + 1][1] - rp[k - 1][1], tl = Math.hypot(tx, ty) || 1;
          let nx = -ty / tl, ny = tx / tl;
          if (nx * (p.x - x) + ny * (p.y - y) < 0) { nx = -nx; ny = -ny; }   // (the bank on the town's side)
          const off = RIVER.hw + 50 + W / 2, q = [x + nx * off, y + ny * off];
          const ok = Math.hypot(q[0] - p.x, q[1] - p.y) < reach && dry(q[0], q[1], W / 2 - 10) && !onTown(q[0], q[1]);
          if (ok) run.push(q); else { if (run.length > best.length) best = run; run = []; }
        }
        if (run.length > best.length) best = run;
        // (every ~S.riverPark.step along it: the points it's drawn through)
        const pts = [];
        for (const q of best) if (!pts.length || Math.hypot(q[0] - pts[pts.length - 1][0], q[1] - pts[pts.length - 1][1]) >= S.riverPark.step) pts.push(q);
        if (pts.length >= 3) {
          h.riverPark = { pts, w: W };
          for (let k = 0; k + 1 < pts.length; k++) {
            const [ax, ay] = pts[k], [bx, by] = pts[k + 1];
            // (none by a bridge: the road onto it crosses the park at the bridge's own slant)
            if (RIVER.bridges.some(br => Math.hypot(br.x - (ax + bx) / 2, br.y - (ay + by) / 2) < RIVER.hw + W + 120)) continue;
            PADS.push({ x: (ax + bx) / 2, y: (ay + by) / 2, w: Math.hypot(bx - ax, by - ay) + 40, h: W, a: Math.atan2(by - ay, bx - ax), kind: 'park' });
          }
          // and the town's streets stop at the park's edge (no stub running on into it)
          const onPark = (x, y) => PADS.some(q => q.kind === 'park' && Math.abs((x - q.x) * Math.cos(q.a) + (y - q.y) * Math.sin(q.a)) < q.w / 2 + 10 && Math.abs(-(x - q.x) * Math.sin(q.a) + (y - q.y) * Math.cos(q.a)) < q.h / 2 + 10);
          for (const st of h.streets) for (const sg of [-1, 1]) {
            const c = Math.cos(st.a) * sg, sn = Math.sin(st.a) * sg;
            while (st.l > 200 && onPark(st.x + c * st.l / 2, st.y + sn * st.l / 2)) { st.l -= 20; st.x -= c * 10; st.y -= sn * 10; }
          }
        }
      }
    }
    if (o.kind === 'station') {
      // (v: across the tracks, + toward the forecourt; local sizes from the forecourt's middle, the objective)
      const cv = S.court[1] / 2, bvv = -cv - 8 - S.building[1] / 2, pv = bvv - S.building[1] / 2 - 8 - S.platform[1] / 2;
      const mh = S.rails * S.gauge + 20, mv = pv - S.platform[1] / 2 - mh / 2;   // the main line's bed
      const yh = S.yard.tracks * S.gauge + 20, yv = mv - mh / 2 - 30 - yh / 2;   // the sidings' bed
      // the main line, out each way until it would run into the river or off the map
      const inWorld = (u, v) => { const q = at(u, v); return q.x > 60 && q.y > 60 && q.x < WORLD - 60 && q.y < WORLD - 60; };
      let e0 = 0, e1 = 0;
      while (e1 < S.track / 2 && inWorld(e1 + 40, mv) && dryAt(e1, mv, e1 + 40, mv, mh / 2 + 20)) e1 += 40;
      while (-e0 < S.track / 2 && inWorld(e0 - 40, mv) && dryAt(e0 - 40, mv, e0, mv, mh / 2 + 20)) e0 -= 40;
      PADS.push(Object.assign(at((e0 + e1) / 2, mv), { w: e1 - e0, h: mh, a, kind: 'rail', tracks: S.rails, gauge: S.gauge,
        fade: [inWorld(e0 - 80, mv), inWorld(e1 + 80, mv)] }));   // (an end short of the map's edge fades out)
      // (the map's railway, if it runs through here, carries on from each end of the straight: no fading)
      if (def.railway && def.railway.station === p.id) { const m = PADS[PADS.length - 1]; m.fade = [false, false]; h.line = { a: at(e0, mv), b: at(e1, mv), id: p.id }; }
      // the sidings, joined to the main line at each end (ladder: how far their middle is from its nearest track)
      const yu = S.yard.at;
      PADS.push(Object.assign(at(yu, yv), { w: S.yard.len, h: yh, a, kind: 'rail', tracks: S.yard.tracks, gauge: S.gauge,
        ladder: (mv - S.gauge * (S.rails - 1) / 2) - (yv + S.gauge * (S.yard.tracks - 1) / 2) }));
      PADS.push(Object.assign(at(0, pv), { w: S.platform[0], h: S.platform[1], a, kind: 'platform' }));
      // the station building, its front to the forecourt; the forecourt (a paved square, h.squares); the flag in it
      add(Object.assign(at(0, bvv), { w: S.building[0], h: S.building[1], a, kind: 'station', s: rnd(0, 1), urban: true }));
      (h.squares = h.squares || []).push(Object.assign(at(0, 0), { w: S.court[0], h: S.court[1] + 24, a, fountain: false }));
      // goods wagons standing on the sidings, in strings with gaps
      const W = 70, ys = k => yv + (k - (S.yard.tracks - 1) / 2) * S.gauge;
      for (let n = 0, tries = 0; n < S.wagons && tries < 200; tries++) {
        const k = (rnd(0, S.yard.tracks)) | 0, u = yu - S.yard.len / 2 + 80 + Math.round(rnd(0, (S.yard.len - 160) / (W + 6))) * (W + 6);
        const q = Object.assign(at(u, ys(k)), { w: W, h: 26, a, kind: 'wagon', s: rnd(0, 1), urban: true });
        if (BUILDINGS.some(b => b.kind === 'wagon' && Math.hypot(b.x - q.x, b.y - q.y) < W)) continue;
        add(q); n++;
      }
      // the goods sheds behind the sidings, doors to them; the water tower and the signal box
      for (const [u, [w, d]] of S.sheds) add(Object.assign(at(yu - S.yard.len / 2 + u, yv - yh / 2 - 14 - d / 2), { w, h: d, a, kind: 'goodsshed', s: rnd(0, 1), urban: true }));
      if (S.tower) add(Object.assign(at(S.tower[0], S.tower[1]), { w: 50, h: 50, a, kind: 'watertower', s: rnd(0, 1), urban: true }));
      if (S.signal) add(Object.assign(at(S.signal[0], S.signal[1]), { w: 56, h: 34, a, kind: 'signalbox', s: rnd(0, 1), urban: true }));
      // the grid: the street across the front (on past each cross street by stub), and the cross streets: south from
      // the front street, north over the tracks
      const fv = cv + 12 + S.street / 2;
      let sw = S.stub, se = S.stub;
      while (sw > 0 && !dryAt(-S.U - sw, fv, -S.U, fv)) sw -= 20;
      while (se > 0 && !dryAt(S.U, fv, S.U + se, fv)) se -= 20;
      h.streets.push(Object.assign(at((se - sw) / 2, fv), { a, l: 2 * S.U + sw + se }));
      h.heart = at(0, fv);
      let sv = fv + S.south;
      while (sv > fv + 60 && !dryAt(0, fv, 0, sv) ) sv -= 40;
      const nv = yv - yh / 2 - S.north;
      for (const sg of [-1, 1]) h.streets.push(Object.assign(at(sg * S.U, (nv + sv) / 2), { a: a + Math.PI / 2, l: sv - nv }));
    }
    if (o.kind === 'airfield') {
      PADS.push(Object.assign(at(0, 0), { w: S.runway[0], h: S.runway[1], a, kind: 'runway' }));
      // (slid along its own line by off, so it reaches further one way than the other)
      if (S.cross) { const o = S.cross.off || 0, q = at(S.cross.at, 0), ca2 = Math.cos(a + S.cross.ang), sa2 = Math.sin(a + S.cross.ang);
        PADS.push({ x: q.x + ca2 * o, y: q.y + sa2 * o, w: S.cross.len, h: S.runway[1], a: a + S.cross.ang, kind: 'runway' }); }
      const av = S.runway[1] / 2 + S.gap + S.apron[1] / 2;                    // the apron, beside the runway's middle
      PADS.push(Object.assign(atA(0, av), { w: S.apron[0], h: S.apron[1], a, kind: 'apron' }));
      const bv = av + S.apron[1] / 2 + S.hangar[1] / 2 + 12;                  // the hangars behind it, doors to the apron
      for (let i = 0; i < S.hangars; i++) {
        const u = (i - (S.hangars - 1) / 2) * (S.hangar[0] + S.gap * 1.3);
        add(Object.assign(atA(u, bv), { w: S.hangar[0], h: S.hangar[1], a, kind: 'hangar', s: rnd(0, 1) }));
      }
      add(Object.assign(atA(S.apron[0] / 2 + S.hut[0] / 2 + S.gap, av), { w: S.hut[0], h: S.hut[1], a, kind: 'hut', s: rnd(0, 1) }));
      if (S.radar) add(Object.assign(atA(-(S.apron[0] / 2 + S.radar[0] / 2 + S.gap), av), { w: S.radar[0], h: S.radar[1], a, kind: 'radar', s: rnd(0, 1) }));
      // the taxiway: from the runway's edge to the apron, overlapping both a little
      if (S.taxi) PADS.push(Object.assign(atA(0, (S.runway[1] / 2 + av - S.apron[1] / 2) / 2), { w: S.taxi, h: S.gap + 20, a, kind: 'taxi' }));
      // the road grid (streets as segments: { x, y, a, l }): behind the hangars, and a road past each end of the apron
      // (the west one, given S.west, carried on north across the runway)
      const U = S.apron[0] / 2 + S.gap + Math.max(S.hut[0], S.radar ? S.radar[0] : 0) + 60, vb = bv + S.hangar[1] / 2 + 60;
      const v0 = S.runway[1] / 2 + 40, v1 = vb + 300;
      // (a line from (u0, v0) to (u1, v1) that stays out of the river, sampled every 40)
      const dryLine = (u0, v0, u1, v1) => { const k = Math.ceil(Math.hypot(u1 - u0, v1 - v0) / 40); for (let i = 0; i <= k; i++) { const q = atA(u0 + (u1 - u0) * i / k, v0 + (v1 - v0) * i / k); if (!dry(q.x, q.y, 60)) return false; } return true; };
      // (carried on past the cross streets at each end, as far as the river allows, so roads from either side come in
      // along it to a free end)
      let sw = S.stub || 0, se = S.stub || 0;
      while (sw > 0 && !dryLine(-U - sw, vb, -U, vb)) sw -= 20;
      while (se > 0 && !dryLine(U, vb, U + se, vb)) se -= 20;
      h.streets.push(Object.assign(atA((se - sw) / 2, vb), { a, l: 2 * U + sw + se }));
      h.heart = atA(0, vb);   // the heart of the grid: the middle of the road behind the hangars
      // the west street carried on north, straight across the runway and this far beyond it (short of the river)
      let north = 0;
      if (S.west) {
        north = S.runway[1] / 2 + S.west.north;
        while (north > S.runway[1] && !dryLine(-U, -S.runway[1] / 2, -U, -north)) north -= 40;
        if (north <= S.runway[1]) north = 0;
      }
      for (const sg of [-1, 1]) {
        let e = v1;   // (stopping short of the river if it would run into it)
        while (e > vb + 60 && [0, 0.25, 0.5, 0.75, 1].some(t => { const q = atA(sg * U, v0 + (e - v0) * t); return !dry(q.x, q.y, 40); })) e -= 40;
        const s0 = sg < 0 && north ? -north : v0;
        h.streets.push(Object.assign(atA(sg * U, (s0 + e) / 2), { a: a + Math.PI / 2, l: e - s0 }));
      }
      // camp structures, in the colours of the rear that goes with this objective (if there is one)
      const ri = REARS.findIndex(r => r.goal >= 0 && CAP_POINTS[r.goal] === p);
      for (const [kind, u, vk, turned] of S.kit || []) {
        const [w, hh] = CAMP_KIT[kind], v = vk === 'back' ? vb + 60 + hh / 2 + 20 : vk === 'apron' ? av : vk;
        add(Object.assign(atA(vk === 'apron' ? u * (U + 110) : u, v), { w, h: hh, a: a + (turned ? Math.PI / 2 : 0), kind, s: rnd(0, 1), camp: true, rear: ri }));
      }
      // the capture flag: its foot on the strip of grass between the runway and the apron, off to one side of the taxiway
      // (the client draws the pole up from 50 below the point it's given)
      const fq = atA((S.taxi || 0) / 2 + 160, S.runway[1] / 2 + S.gap / 2);   // (east of the taxiway)
      p.flag = { x: fq.x, y: fq.y - 50 };
      // the buildings across the runway (camp kit ones in the rear's colours), and the runway widened in front of them
      const far = S.far || [];
      if (far.length && S.farApron) {
        const us = far.map(([kind, u, , size]) => [u - (size || CAMP_KIT[kind])[0] / 2, u + (size || CAMP_KIT[kind])[0] / 2]);
        const u0 = Math.min(...us.map(q => q[0])) - 40, u1 = Math.max(...us.map(q => q[1])) + 40;
        PADS.push(Object.assign(at((u0 + u1) / 2, -(S.runway[1] / 2 + S.farApron / 2 - 10)), { w: u1 - u0, h: S.farApron + 20, a, kind: 'apron' }));
      }
      for (const [kind, u, back, size] of far) {
        const [w, hh] = size || CAMP_KIT[kind], camp = !!CAMP_KIT[kind];
        // (their fronts set back from the far apron's edge by farGap, as the hangars are from the apron, and back further)
        const edge = S.runway[1] / 2 + (S.farApron || 0) + (S.farGap || 0);
        const b = Object.assign(at(u, -(edge + hh / 2 + back)), { w, h: hh, a, kind, s: rnd(0, 1) });
        add(camp ? Object.assign(b, { camp: true, rear: ri }) : b);
      }
    }
    h.b1 = BUILDINGS.length; HAMLETS.push(h);
  }

  function buildTown() {
    const { x: cx, y: cy, r: R, core } = city;
    // open squares: capture points and the defender's rear inside the town
    const squares = CAP_POINTS.filter(p => inCity(p.x, p.y)).map(p => ({ x: p.x, y: p.y, r: p.line ? 230 : 300 }))
      .concat(REARS.filter(r => inCity(r.x, r.y)).map(r => ({ x: r.x, y: r.y, r: 360 })));
    // landmarks on the goal squares, on the side away from the town centre
    for (const g of def.goals) {
      if (!inCity(g.x, g.y)) continue;
      const d = Math.hypot(g.x - cx, g.y - cy) || 1, ux = (g.x - cx) / d, uy = (g.y - cy) / d, a = Math.atan2(uy, ux) + Math.PI / 2;
      if (g.church) add({ x: g.x + ux * 200, y: g.y + uy * 200, w: 180, h: 110, a, kind: 'church', s: 0.5, urban: true });
      else if (g.landmark) add({ x: g.x + ux * 210, y: g.y + uy * 210, w: g.landmark.w, h: g.landmark.h, a, kind: g.landmark.kind, s: 0.3, urban: true });
    }
    // streets as a searchable set of segments
    const sgrid = grid(300);
    for (const s of STREETS) for (let i = 0; i + 1 < s.pts.length; i++) {
      const [ax, ay] = s.pts[i], [bx, by] = s.pts[i + 1], seg = { ax, ay, bx, by, hw: s.w / 2 };
      sgrid.add(seg, Math.min(ax, bx) - 80, Math.min(ay, by) - 80, Math.max(ax, bx) + 80, Math.max(ay, by) + 80);
    }
    const offStreets = cs => cs.every(([x, y]) => { for (const g of sgrid.near(x, y, 90)) if (segDist(x, y, g.ax, g.ay, g.bx, g.by) < g.hw + 2) return false; return true; });
    const clearOf = (cs, margin) => {
      const xs = cs.map(c => c[0]), ys = cs.map(c => c[1]), mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2;
      for (const o of bgrid.near(mx, my, 250)) if (overlap(cs, corners(o, margin))) return false;
      return true;
    };
    // parks: a few open lawns with trees, kept clear of buildings
    for (let k = 0, tries = 0; k < 10 && tries < 200; tries++) {
      const a = rnd(0, TAU), d = rnd(core * 0.55, R * 0.85), x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d, sz = rnd(150, 230);
      if (!dry(x, y, sz) || squares.some(q => Math.hypot(q.x - x, q.y - y) < q.r + sz) || PARKS.some(q => Math.hypot(q.x - x, q.y - y) < 900)) continue;
      PARKS.push({ x, y, s: sz }); squares.push({ x, y, r: sz * 0.6 }); k++;
    }
    // Suburbs: walk both sides of every street putting up detached houses that face it, with gardens behind.
    for (const s of STREETS) {
      for (const side of [-1, 1]) {
        let i = 0, t = rnd(0, 20);
        while (i + 1 < s.pts.length) {
          const [ax, ay] = s.pts[i], [bx, by] = s.pts[i + 1], l = Math.hypot(bx - ax, by - ay);
          if (t > l) { t -= l; i++; continue; }
          const tx = (bx - ax) / l, ty = (by - ay) / l, nx = -ty * side, ny = tx * side, px = ax + tx * t, py = ay + ty * t;
          const u = clamp((Math.hypot(px - cx, py - cy) - core) / (R - core), 0, 1);   // 0 in the core, 1 at the edge
          const zone = u === 0 ? 'core' : u < 0.5 ? 'mid' : 'suburb', row = zone !== 'suburb';
          if (row) { t += 40; continue; }   // the centre and middle ring are perimeter blocks (below)
          const kind = rnd(0, 1) < (zone === 'core' ? 0.18 : 0.07) ? 'ruin' : zone === 'suburb' ? (rnd(0, 1) < 0.12 ? 'barn' : 'house') : 'block';
          const w = zone === 'core' ? rnd(55, 110) : zone === 'mid' ? rnd(55, 95) : rnd(65, 100);
          const d = zone === 'core' ? rnd(78, 100) : zone === 'mid' ? rnd(66, 86) : rnd(52, 75);
          const back = row ? 2 : rnd(35, 75);                  // rows sit on the pavement; houses stand back
          const gap = row ? 0 : rnd(70, 180);
          const dens = zone === 'core' ? 1 : zone === 'mid' ? 0.96 : 0.5;
          const off = s.w / 2 + back + d / 2;
          const b = { x: px + tx * w / 2 + nx * off, y: py + ty * w / 2 + ny * off, w, h: d, a: Math.atan2(ty, tx), kind, s: rnd(0, 1),
            urban: row, gs: side };   // gs: which side a house's garden goes (away from the street)
          b.br = Math.hypot(w, d) / 2;
          const cs = corners(b);
          const ok = rnd(0, 1) < dens && inCity(b.x, b.y, -40) && dry(b.x, b.y, b.br) && b.x > 200 && b.y > 200 && b.x < WORLD - 200 && b.y < WORLD - 200
            && !squares.some(q => Math.hypot(q.x - b.x, q.y - b.y) < q.r + Math.max(w, d) / 2)
            && offStreets(cs) && clearOf(cs, row ? -5 : 35);   // rows may touch (and overlap a little on bends)
          if (ok) add(b);
          t += ok ? w + gap : row ? 12 : 30;   // a blocked spot in a row: try again just along, to keep the frontage closed
        }
      }
    }
    // City blocks, in the centre and the middle ring. First rasterise everything that has to stay open: streets,
    // squares, parks, the river and the landmarks.
    const CELL = 20, ox = cx - R, oy = cy - R, N = Math.ceil(2 * R / CELL);
    const open = new Uint8Array(N * N);   // 1 = must stay open
    const cellOf = (x, y) => { const i = Math.floor((x - ox) / CELL), j = Math.floor((y - oy) / CELL); return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i; };
    const reachOut = R * 0.5 + core * 0.5 + (R - core) * 0.25;   // blocks stop where the suburbs begin
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = ox + (i + 0.5) * CELL, y = oy + (j + 0.5) * CELL, dd = Math.hypot(x - cx, y - cy);
      if (dd > reachOut || squares.some(q => Math.hypot(q.x - x, q.y - y) < q.r)) open[j * N + i] = 1;
    }
    const lanes = STREETS.map(st => ({ pts: st.pts, m: st.w / 2 + 8 }));
    if (RIVER) lanes.push({ pts: RIVER.pts, m: RIVER.hw + 60 });   // the river and its banks
    for (const st of lanes) for (let k = 0; k + 1 < st.pts.length; k++) {
      const [ax, ay] = st.pts[k], [bx, by] = st.pts[k + 1], m = st.m;
      for (let y = Math.min(ay, by) - m; y <= Math.max(ay, by) + m; y += CELL) for (let x = Math.min(ax, bx) - m; x <= Math.max(ax, bx) + m; x += CELL) {
        const c = cellOf(x, y);
        if (c >= 0 && segDist(ox + (c % N + 0.5) * CELL, oy + (Math.floor(c / N) + 0.5) * CELL, ax, ay, bx, by) < m) open[c] = 1;
      }
    }
    for (const o of BUILDINGS) for (const [x, y] of corners(o, 10).concat([[o.x, o.y]])) { const c = cellOf(x, y); if (c >= 0) open[c] = 1; }   // landmarks
    const free = (x, y) => { const c = cellOf(x, y); return c >= 0 && !open[c]; };
    // Perimeter blocks: walk both sides of every street in the centre and the middle ring, putting up buildings
    // wall to wall a pavement's width back from the kerb. Each one is as deep as the block lets it be: in a
    // narrow block the rows from both sides meet in the middle and the block is solid; a wide one keeps an open
    // courtyard behind its frontages. Following the streets, the blocks follow every bend.
    const PAVE = 10, MAXD = 95;
    for (const st of STREETS) for (const side of [-1, 1]) {
      let i = 0, t = rnd(0, 20);
      while (i + 1 < st.pts.length) {
        const [ax, ay] = st.pts[i], [bx, by] = st.pts[i + 1], l = Math.hypot(bx - ax, by - ay);
        if (t > l) { t -= l; i++; continue; }
        const tx = (bx - ax) / l, ty = (by - ay) / l, nx = -ty * side, ny = tx * side, px = ax + tx * t, py = ay + ty * t;
        const u = clamp((Math.hypot(px - cx, py - cy) - core) / (R - core), 0, 1);
        if (u >= 0.5) { t += 40; continue; }   // suburbs: detached houses (above)
        const w = u === 0 ? rnd(50, 95) : rnd(50, 85), front = st.w / 2 + PAVE;
        // how much free ground lies behind the pavement here (across the block to the next street or square)
        let room = 0;
        for (let k = 0; k < 40 && free(px + tx * w / 2 + nx * (front + room + 10), py + ty * w / 2 + ny * (front + room + 10)); k++) room += 10;
        const d = room < 2 * MAXD ? Math.min(MAXD, room / 2 - 1) : MAXD;
        if (d < 35) { t += 12; continue; }
        const off = front + d / 2, b = { x: px + tx * w / 2 + nx * off, y: py + ty * w / 2 + ny * off, w, h: d, a: Math.atan2(ty, tx),
          kind: rnd(0, 1) < (u === 0 ? 0.18 : 0.08) ? 'ruin' : 'block', s: rnd(0, 1), urban: true };
        b.br = Math.hypot(w, d) / 2;
        const cs = corners(b, -3);
        if (cs.every(([x, y]) => free(x, y)) && free(b.x, b.y) && clearOf(corners(b), -4)) { add(b); t += w; }
        else t += 12;   // blocked: try again just along, to keep the frontage closed
      }
    }
  }

  // villages on the points out in the country, then the town, then farmsteads along the lines; a site that lays a
  // railway (early) before all of them, so the villages keep off its tracks
  const siteOf = p => { const g = def.goals.find(q => q.id === p.id); return g && g.site ? SITES[typeof g.site === 'string' ? g.site : g.site.kind] : null; };
  const early = CAP_POINTS.filter(p => (siteOf(p) || {}).early);
  for (const p of early) site(p, def.goals.find(q => q.id === p.id));
  // the railway (def.railway): a smooth line through its points, laid as short straight pieces of track (rail PADS),
  // edge to edge; through a station, it runs into either end of the station's straight along it
  if (def.railway) {
    const R = def.railway, st = R.station && HAMLETS.find(h => h.line && h.line.id === R.station);
    const parts = [];
    if (st) {
      const { a: A, b: B } = st.line, L = Math.hypot(B.x - A.x, B.y - A.y) || 1, dx = (B.x - A.x) / L, dy = (B.y - A.y) / L;
      const along = q => (q[0] - A.x) * dx + (q[1] - A.y) * dy;
      // (each side's points, then a point a little out along the straight, so the curve comes in on its line)
      parts.push(R.pts.filter(q => along(q) < -200).concat([[A.x - dx * 450, A.y - dy * 450], [A.x, A.y]]));
      parts.push([[B.x, B.y], [B.x + dx * 450, B.y + dy * 450]].concat(R.pts.filter(q => along(q) > L + 200)));
    } else parts.push(R.pts);
    for (const part of parts) {
      if (part.length < 2) continue;
      const pts = smooth(part, 120);
      for (let k = 0; k + 1 < pts.length; k++) {
        const [ax, ay] = pts[k], [bx, by] = pts[k + 1], l = Math.hypot(bx - ax, by - ay);
        if (l < 1) continue;
        PADS.push({ x: (ax + bx) / 2, y: (ay + by) / 2, w: l + 3, h: 112, a: Math.atan2(by - ay, bx - ax), kind: 'rail', tracks: 2, gauge: 46 });
      }
    }
  }
  CAP_POINTS.forEach(p => {
    if (early.includes(p)) return;
    if (inCity(p.x, p.y, 150)) return;
    const g = def.goals.find(q => q.id === p.id);
    if (def.goals.some(q => q.site && q.site.also && q.site.also.includes(p.id))) return;   // (its square is in another's town)
    if (g && g.site) { site(p, g); return; }
    // a village on a line has its main street along the line (from the point before it to the one after), so the
    // main road runs down the street rather than through the houses
    let dir = null;
    if (p.line) {
      const a = p.prev.length ? CAP_POINTS[p.prev[0]] : REARS.find(r => r.line === p.line), b = CAP_POINTS[p.next];
      if (a && b) dir = Math.atan2(b.y - a.y, b.x - a.x);
    }
    // villages shrink the farther they are down the line from its objective (the attacker's end is the smallest)
    const taper = def.villages && def.villages.taper != null ? def.villages.taper : 0.55;
    const size = p.line ? 1 - taper * (NPT - 1 - p.k) / NPT : 1;
    hamlet(p.x, p.y, true, p.name, g, dir, size);
  });
  if (city) buildTown();
  const segs = HOLD ? ROUTES.map(([a, b]) => [{ x: a[0], y: a[1] }, { x: b[0], y: b[1] }]) : [];
  for (const l of def.lines) {
    const pts = CAP_POINTS.filter(p => p.line === l.id).concat([goalOf(l)]);
    for (let i = 0; i < pts.length - 1; i++) segs.push([pts[i], pts[i + 1]]);
  }
  let tries = 0, farms = 0;
  while (farms < (def.farmsteads || 0) && tries++ < 6000) {
    const x = rnd(450, WORLD - 450), y = rnd(450, WORLD - 450);
    if (Math.min(...segs.map(([a, b]) => segDist(x, y, a.x, a.y, b.x, b.y))) > 1800) continue;
    if (inCity(x, y, 500) || !dry(x, y, 400)) continue;
    if (HAMLETS.some(h => Math.hypot((h.mid || h).x - x, (h.mid || h).y - y) < (h.room != null ? h.room + 450 : h.site ? h.len * 0.75 + 450 : h.big ? 1000 : 750))) continue;
    if (onRail(x, y, 450)) continue;
    if (REARS.some(r => Math.hypot(r.x - x, r.y - y) < 1000)) continue;
    hamlet(x, y, false, null, null);
    farms++;
  }

  // is (x, y) on, or within m of, a site's runway, apron or taxiway (PADS: rotated rectangles)
  const onPad = (x, y, m) => PADS.some(p => {
    const dx = x - p.x, dy = y - p.y, c = Math.cos(p.a), s = Math.sin(p.a);
    return Math.abs(dx * c + dy * s) < p.w / 2 + m && Math.abs(-dx * s + dy * c) < p.h / 2 + m;
  });
  // or within m of one of a site's grid streets (segments { x, y, a, l })
  const onSiteStreet = (x, y, m) => HAMLETS.some(h => h.site && h.streets.some(st => {
    const dx = x - st.x, dy = y - st.y, c = Math.cos(st.a), s = Math.sin(st.a);
    return Math.abs(dx * c + dy * s) < st.l / 2 + m && Math.abs(-dx * s + dy * c) < m;
  }));
  // ---------- camps: the rear areas' tents and stores ----------
  // Round the edge of each rear area, clear of the middle (where vehicles come in) and of the roads leading out of
  // it: real structures, solid to vehicles and shells like any building. kind: tent / command (a bigger tent with
  // the nation's emblem) / crates / drums / sandbags; rear: which rear (the client paints them in its nation's
  // colours). Their own seed, so the rest of the map stays where it was.
  {
    let cs = 977;
    const crnd = (a, b) => { cs = (cs * 16807) % 2147483647; return a + (cs / 2147483647) * (b - a); };
    const KIT = CAMP_KIT;
    const LAYOUT = ['command', 'tent', 'crates', 'tent', 'drums', 'sandbags', 'tent', 'crates'];
    const defR = REARS.filter(r => r.team === DEFENDER);
    REARS.forEach((r, ri) => {
      if (HOLD || def.mode === 'range') return;
      // which ways the roads leave it: a line's rear to its first point; the defender's rears to the objectives
      // they're nearest to
      const outs = (r.line ? CAP_POINTS.filter(p => p.line === r.line && p.k === 0)
        : CAP_POINTS.filter(p => !p.line && defR.reduce((a, b) => (Math.hypot(b.x - p.x, b.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? b : a)) === r))
        .map(p => Math.atan2(p.y - r.y, p.x - r.x));
      if (!outs.length) {   // (a defender's rear no objective is nearest to: its road comes from the nearest one)
        const g = CAP_POINTS.filter(p => !p.line).reduce((a, b) => (Math.hypot(b.x - r.x, b.y - r.y) < Math.hypot(a.x - r.x, a.y - r.y) ? b : a));
        outs.push(Math.atan2(g.y - r.y, g.x - r.x));
      }
      const a0 = crnd(0, TAU);
      LAYOUT.forEach((kind, i) => {
        const a = a0 + i * TAU / LAYOUT.length + crnd(-0.12, 0.12), d = kind === 'sandbags' ? 340 : crnd(270, 315);
        if (outs.some(o => Math.abs(Math.atan2(Math.sin(a - o), Math.cos(a - o))) < 0.42)) return;   // on the road out
        const [w, h] = KIT[kind], b = { x: r.x + Math.cos(a) * d, y: r.y + Math.sin(a) * d, w, h, a: a + Math.PI / 2 + crnd(-0.15, 0.15), kind, s: crnd(0, 1), camp: true, rear: ri };
        b.br = Math.hypot(w, h) / 2;
        if (b.x < 120 || b.y < 120 || b.x > WORLD - 120 || b.y > WORLD - 120 || !dry(b.x, b.y, b.br) || inCity(b.x, b.y, 0) || onPad(b.x, b.y, b.br + 30) || onSiteStreet(b.x, b.y, b.br + 40)) return;
        add(b);
      });
    });
  }

  // ---------- forests: irregular woods out in the country, kept off the town, river, points, rears and villages ----------
  const FORESTS = [];
  if (def.forests) {
    const [r0, r1] = def.forests.size, gap = def.forests.gap != null ? def.forests.gap : 250;
    for (let tries = 0; FORESTS.length < def.forests.count && tries < 4000; tries++) {
      const r = rnd(r0, r1), x = rnd(r + 300, WORLD - r - 300), y = rnd(r + 300, WORLD - r - 300);
      if (inCity(x, y, r + 400) || !dry(x, y, r + 120)) continue;
      if (CAP_POINTS.some(p => Math.hypot(p.x - x, p.y - y) < p.r + r + 200)) continue;
      if (REARS.some(q => Math.hypot(q.x - x, q.y - y) < 380 + r + 150)) continue;
      if (HAMLETS.some(h => Math.hypot((h.mid || h).x - x, (h.mid || h).y - y) < (h.room != null ? h.room : h.len * 0.6) + r + 150)) continue;
      if (onRail(x, y, r + 80)) continue;
      if (FORESTS.some(f => Math.hypot(f.x - x, f.y - y) < f.r + r + gap)) continue;
      if (BUILDINGS.some(b => Math.hypot(b.x - x, b.y - y) < r * 1.2 + b.br)) continue;
      // a blob: radius wobbling with two harmonics
      const p1 = rnd(0, TAU), p2 = rnd(0, TAU), a1 = rnd(0.12, 0.22), a2 = rnd(0.06, 0.12), n = 22, pts = [];
      for (let k = 0; k < n; k++) {
        const a = k / n * TAU, rr = r * (1 + a1 * Math.sin(2 * a + p1) + a2 * Math.sin(5 * a + p2));
        pts.push([Math.round(x + Math.cos(a) * rr), Math.round(y + Math.sin(a) * rr)]);
      }
      FORESTS.push({ x, y, r, pts });
    }
  }

  return { ATTACKER, DEFENDER, LINES, NPT, CAP_POINTS, GOALS, REARS, BUILDINGS, HAMLETS, STREETS, PARKS, RIVER, ROUTES, FORESTS, PADS };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { buildMap, SITES };
else root.ZMAPGEN = { buildMap, SITES };
})(typeof self !== 'undefined' ? self : this);
