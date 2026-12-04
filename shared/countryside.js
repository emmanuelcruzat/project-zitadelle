/* ZITADELLE — the open country: farm fields, shell craters, scrub, country roads, and the hedgerows along the
   roads and between the fields. Built the same on the server and in every browser, from the map alone (seeded),
   so everyone sees the same country and the server knows where the hedges are.

   Hedgerows are cover, not walls: vehicles drive and shoot straight through them, but one tucked in against a
   hedge is hard to pick out: bots and gun crews spot it only within 1/HIDE of their usual range (as in the woods,
   which hide better). Drawn over vehicles, so they half hide them on screen too.

   Tuning (HEDGE):
     side       chance each side of a country road is hedged         field  chance each edge of a field is
     off        distance of a road hedge from the road's centre line run / gap  [min, max] lengths of a stretch of
                hedge and of the gateway gap after it                 w      the hedge's width (drawn, and cover)
     clear      how far hedges keep from houses (and their gardens), the town, the water, and the river's banks
                (bank: measured from the river itself, bridges or not, so no hedge runs onto a bridge)
     (field: 0 = road hedges only, for now)
     min        shortest stretch worth keeping (shorter scraps are dropped)
     apart      how far a hedge keeps from ones already laid (so overlapping fields don't pile them up)
   Fields come out as { x, y, w, h, a, u (0..1: picks the colour), rows }; roads as cubic Béziers
   [x0, y0, c1x, c1y, c2x, c2y, x1, y1]; hedges as { pts: [[x, y], ...], bb: [x0, y0, x1, y1] }. */
(function (root) {
'use strict';

const HEDGE = { side: 0.85, field: 0, off: 64, run: [400, 1000], gap: [80, 180], min: 240, apart: 110, w: 40, clear: { house: 160, town: 240, water: 60, bank: 110 }, HIDE: 1.8 };

// d: { WORLD, MAP, BUILDINGS, HAMLETS, CAP_POINTS, REARS, GOALS, LINES, NPT, DEFENDER, WATER, WOODS }
function makeCountryside(d) {
  const { WORLD, MAP, BUILDINGS, HAMLETS, CAP_POINTS, REARS, GOALS, LINES, NPT, DEFENDER, WATER, WOODS } = d;
  // seeded so every player sees the same steppe (the client carries on from out.seed for the rest of its scenery)
  let seed = 1943;
  const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
  const nearHouse = (x, y, m) => BUILDINGS.some(b => Math.hypot(b.x - x, b.y - y) < b.br + m);
  const city = MAP.city, inTown = (x, y, m = 0) => !!city && Math.hypot(x - city.x, y - city.y) < city.r + m;
  const area = (WORLD / 8000) ** 2;   // scenery counts scale with the size of the map
  const out = { fields: [], craters: [], bushes: [], roads: [], hedges: [] };
  for (let i = 0; i < 110 * area; i++) {
    const f = { x: rnd(0, WORLD), y: rnd(0, WORLD), w: rnd(300, 700), h: rnd(220, 560), a: rnd(-0.4, 0.4), u: rnd(0, 1), rows: rnd(0, 1) < 0.7 };
    if (!inTown(f.x, f.y, 350) && !WATER.hit(f.x, f.y, Math.max(f.w, f.h) / 2) && !WOODS.inside(f.x, f.y)) out.fields.push(f);   // farmland stops at the town and the river
  }
  // shell craters where the map says the fighting is: along a line (the front), or in a ring
  const cr = MAP.craters || {};
  for (let i = 0; i < (cr.count || 360 * area); i++) {
    let x, y;
    if (cr.ring) {
      const a = rnd(0, Math.PI * 2), dd = rnd(cr.ring.r0, cr.ring.r1);
      x = cr.ring.x + Math.cos(a) * dd; y = cr.ring.y + Math.sin(a) * dd;
    } else {
      const [[ax, ay], [bx, by]] = cr.along || [[0, WORLD], [WORLD, 0]], t = rnd(0, 1), off = rnd(-1, 1) * rnd(0, 1) * (cr.spread || 1800);
      const len = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / len, ny = (bx - ax) / len;
      x = ax + (bx - ax) * t + nx * off; y = ay + (by - ay) * t + ny * off;
    }
    out.craters.push({ x, y, r: rnd(14, 46) });
  }
  for (let i = 0; i < 170 * area; i++) {
    const x = rnd(0, WORLD), y = rnd(0, WORLD), n = 3 + Math.floor(rnd(0, 4)), blobs = [];
    if (nearHouse(x, y, 60) || inTown(x, y, city ? -city.r * 0.4 : 0) || WATER.hit(x, y, 40) || WOODS.inside(x, y)) continue;   // no scrub in the town centre or the river
    for (let k = 0; k < n; k++) blobs.push([rnd(-30, 30), rnd(-30, 30), rnd(14, 30)]);
    out.bushes.push({ x, y, blobs });
  }
  // the main roads: each line's rear area -> its points in order -> its goal; each goal -> the defender's nearest rear
  const goalOf = L => CAP_POINTS[CAP_POINTS.find(p => p.line === L && p.k === NPT - 1).next];
  const defRears = REARS.filter(r => r.team === DEFENDER);
  const nearestDefRear = p => defRears.reduce((a, b) => (Math.hypot(b.x - p.x, b.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? b : a));
  const chains = LINES.map(L => [REARS.find(r => r.line === L), ...CAP_POINTS.filter(p => p.line === L), goalOf(L)])
    .concat(GOALS.map(i => [CAP_POINTS[i], nearestDefRear(CAP_POINTS[i])]))
    // roads joining objectives side by side (the map's links)
    .concat((MAP.links || []).map(ids => ids.map(id => GOALS.map(i => CAP_POINTS[i]).find(p => p.id === id))).filter(([a, b]) => a && b))
    .map(nodes => nodes.filter((p, k) => !(k && inTown(p.x, p.y) && inTown(nodes[k - 1].x, nodes[k - 1].y))));   // in town the streets do it
  for (const nodes of chains) for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i], b = nodes[i + 1], dx = b.x - a.x, dy = b.y - a.y;
    out.roads.push([a.x, a.y, a.x + dx * 0.33 + rnd(-200, 200), a.y + dy * 0.33 + rnd(-200, 200),
      a.x + dx * 0.66 + rnd(-200, 200), a.y + dy * 0.66 + rnd(-200, 200), b.x, b.y]);
  }
  // village streets, and tracks out to the nearest neighbour
  for (const h of HAMLETS) {
    for (const sa of h.streets) {
      const ex = Math.cos(sa) * h.len * 0.6, ey = Math.sin(sa) * h.len * 0.6;
      out.roads.push([h.x - ex, h.y - ey, h.x - ex / 3, h.y - ey / 3, h.x + ex / 3, h.y + ey / 3, h.x + ex, h.y + ey]);
    }
    let nb = null, nd = Infinity;
    for (const o of HAMLETS) { const dd = Math.hypot(o.x - h.x, o.y - h.y); if (o !== h && dd < nd) { nd = dd; nb = o; } }
    if (nb && !h.big) out.roads.push([h.x, h.y, h.x + (nb.x - h.x) * 0.4 + rnd(-150, 150), h.y + (nb.y - h.y) * 0.4 + rnd(-150, 150),
      h.x + (nb.x - h.x) * 0.7 + rnd(-150, 150), h.y + (nb.y - h.y) * 0.7 + rnd(-150, 150), nb.x, nb.y]);
  }
  out.seed = seed;
  out.hedges = hedgerows(out, { WORLD, inTown, BUILDINGS, WATER, WOODS });
  return out;
}

// ---- hedgerows (their own seed, so adding them moved none of the scenery above) ----
function hedgerows(cs, { WORLD, inTown, BUILDINGS, WATER, WOODS }) {
  let seed = 5381;
  const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
  const C = HEDGE.clear, STEP = 30;
  // every road as points every STEP, in a grid, to keep hedges off the roads (they stop at a road, as at a gate)
  const bez = (r, t) => { const u = 1 - t; return [u * u * u * r[0] + 3 * u * u * t * r[2] + 3 * u * t * t * r[4] + t * t * t * r[6], u * u * u * r[1] + 3 * u * u * t * r[3] + 3 * u * t * t * r[5] + t * t * t * r[7]]; };
  const CELL = 128, grid = new Map(), cell = (x, y) => Math.floor(x / CELL) + ',' + Math.floor(y / CELL);
  const roadPts = cs.roads.map(r => {
    const n = Math.max(2, Math.ceil((Math.hypot(r[2] - r[0], r[3] - r[1]) + Math.hypot(r[4] - r[2], r[5] - r[3]) + Math.hypot(r[6] - r[4], r[7] - r[5])) / STEP));
    return Array.from({ length: n + 1 }, (_, i) => bez(r, i / n));
  });
  roadPts.forEach(ps => ps.forEach(([x, y]) => { const k = cell(x, y); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([x, y]); }));
  const nearRoad = (x, y, m) => {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [px, py] of grid.get((cx + i) + ',' + (cy + j)) || []) if ((px - x) ** 2 + (py - y) ** 2 < m * m) return true;
    return false;
  };
  // houses (with their gardens' room) in a grid too: towns have a thousand of them
  const HC = 256, houses = new Map();
  for (const b of BUILDINGS) {
    const m = b.br + C.house;
    for (let i = Math.floor((b.x - m) / HC); i <= Math.floor((b.x + m) / HC); i++) for (let j = Math.floor((b.y - m) / HC); j <= Math.floor((b.y + m) / HC); j++) {
      const k = i + ',' + j; if (!houses.has(k)) houses.set(k, []); houses.get(k).push(b);
    }
  }
  const nearHouse = (x, y) => (houses.get(Math.floor(x / HC) + ',' + Math.floor(y / HC)) || []).some(b => Math.hypot(b.x - x, b.y - y) < b.br + C.house);
  // the river, bridges and all (WATER.hit counts a bridge deck as dry)
  const rv = WATER.river, rM = rv ? rv.hw + C.bank : 0;
  const nearRiver = (x, y) => {
    if (!rv) return false;
    const p = rv.pts;
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, ay] = p[i], [bx, by] = p[i + 1], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)), ex = ax + dx * t - x, ey = ay + dy * t - y;
      if (ex * ex + ey * ey < rM * rM) return true;
    }
    return false;
  };
  const blocked = (x, y) => x < 0 || y < 0 || x > WORLD || y > WORLD || inTown(x, y, C.town) || WATER.hit(x, y, C.water) || nearRiver(x, y) || WOODS.inside(x, y) || nearHouse(x, y);
  // lay hedges along a path of points: stretches of hedge with gateway gaps, broken wherever it's not allowed
  const hedges = [], laid = new Map();
  const nearLaid = (x, y) => {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), m = HEDGE.apart;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [px, py] of laid.get((cx + i) + ',' + (cy + j)) || []) if ((px - x) ** 2 + (py - y) ** 2 < m * m) return true;
    return false;
  };
  const lay = (path, roadM) => {
    let run = [], left = rnd(HEDGE.run[0], HEDGE.run[1]) * rnd(0.3, 1), gap = 0;   // (starts part-way into a stretch)
    const flush = () => {
      if (run.length * STEP >= HEDGE.min) {
        hedges.push(run);
        for (const [x, y] of run) { const k = cell(x, y); if (!laid.has(k)) laid.set(k, []); laid.get(k).push([x, y]); }
      }
      run = [];
    };
    for (const p of path) {
      if (gap > 0) { gap -= STEP; continue; }
      if (blocked(p[0], p[1]) || nearRoad(p[0], p[1], roadM) || nearLaid(p[0], p[1])) { flush(); left = rnd(HEDGE.run[0], HEDGE.run[1]); continue; }
      run.push(p);
      if ((left -= STEP) <= 0) { flush(); gap = rnd(HEDGE.gap[0], HEDGE.gap[1]); left = rnd(HEDGE.run[0], HEDGE.run[1]); }
    }
    flush();
  };
  // along the roads, just off the verge
  cs.roads.forEach((r, ri) => {
    const ps = roadPts[ri];
    for (const s of [-1, 1]) {
      if (rnd(0, 1) > HEDGE.side) continue;
      const path = ps.map(([x, y], i) => {
        const [ax, ay] = ps[Math.max(0, i - 1)], [bx, by] = ps[Math.min(ps.length - 1, i + 1)], l = Math.hypot(bx - ax, by - ay) || 1;
        const o = HEDGE.off + rnd(-4, 4);
        return [x - (by - ay) / l * o * s, y + (bx - ax) / l * o * s];
      });
      lay(path, HEDGE.off - 12);   // (its own road is HEDGE.off away; a crossing road comes closer)
      // (the far side's hedge is 2 x off away, more than apart, so both sides of a road can be hedged)
    }
  });
  // round the fields: some of each plot's edges
  for (const f of cs.fields) {
    const c = Math.cos(f.a), s = Math.sin(f.a), hw = f.w / 2, hh = f.h / 2;
    const P = (u, v) => [f.x + u * c - v * s, f.y + u * s + v * c];
    const corners = [P(-hw, -hh), P(hw, -hh), P(hw, hh), P(-hw, hh)];
    for (let e = 0; e < 4; e++) {
      if (rnd(0, 1) > HEDGE.field) continue;
      const [ax, ay] = corners[e], [bx, by] = corners[(e + 1) % 4], n = Math.ceil(Math.hypot(bx - ax, by - ay) / STEP);
      const nx = -(by - ay) / (n * STEP), ny = (bx - ax) / (n * STEP);
      const path = Array.from({ length: n + 1 }, (_, i) => { const j = rnd(-5, 5); return [ax + (bx - ax) * i / n + nx * j, ay + (by - ay) * i / n + ny * j]; });
      lay(path, HEDGE.off - 6);
    }
  }
  return hedges.map(pts => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return { pts, bb: [x0, y0, x1, y1] };
  });
}

// cover lookups: is (x, y) within m of a hedge? (a grid of the hedges' points; they're STEP apart, so m should
// be at least half that more than the reach you mean)
function makeHedgeCover(hedges) {
  const CELL = 128, grid = new Map();
  for (const h of hedges) for (const [x, y] of h.pts) { const k = Math.floor(x / CELL) + ',' + Math.floor(y / CELL); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(x, y); }
  const near = (x, y, m) => {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), r = Math.ceil(m / CELL);
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      const a = grid.get((cx + i) + ',' + (cy + j));
      if (a) for (let k = 0; k < a.length; k += 2) if ((a[k] - x) ** 2 + (a[k + 1] - y) ** 2 < m * m) return true;
    }
    return false;
  };
  return { list: hedges, near, HIDE: HEDGE.HIDE, W: HEDGE.w };
}

const api = { HEDGE, makeCountryside, makeHedgeCover };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.ZCOUNTRY = api;
})(typeof self !== 'undefined' ? self : this);
