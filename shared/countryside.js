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
   A map with lanes: n gets a lane from every village and farm to its n nearest neighbours (default: farms only,
   each to its nearest one).
   A map can change any of these for itself with hedges: { ... } (e.g. bocage: field: 0.8, hedges round most
   fields), and its farmland with fields: { count, w: [min, max], h: [min, max] } (default: 110 per 8000 x 8000,
   300-700 by 220-560).
   Fields come out as { x, y, w, h, a, u (0..1: picks the colour), rows }; roads as cubic Béziers
   [x0, y0, c1x, c1y, c2x, c2y, x1, y1], with .paved on the main roads (the lines, to the rears, between objectives;
   the lanes and village streets are dirt); hedges as { pts: [[x, y], ...], bb: [x0, y0, x1, y1] }. */
(function (root) {
'use strict';

const HEDGE = { side: 0.85, field: 0, off: 70, run: [400, 1000], gap: [80, 180], min: 240, apart: 110, w: 40, clear: { house: 160, town: 240, water: 60, bank: 110 }, HIDE: 1.8 };
// the hedge rules for a map: the defaults, with whatever the map changes
const hedgeOf = MAP => Object.assign({}, HEDGE, MAP && MAP.hedges, { clear: Object.assign({}, HEDGE.clear, MAP && MAP.hedges && MAP.hedges.clear) });

// is (x, y) within m of a pad (an airfield's runway or apron: flat ground kept clear of fields, hedges and scrub)?
const onPad = (PADS, x, y, m) => PADS.some(p => {
  const c = Math.cos(p.a), s = Math.sin(p.a), dx = x - p.x, dy = y - p.y;
  return Math.abs(dx * c + dy * s) < p.w / 2 + m && Math.abs(-dx * s + dy * c) < p.h / 2 + m;
});

// d: { WORLD, MAP, BUILDINGS, HAMLETS, CAP_POINTS, REARS, GOALS, LINES, NPT, DEFENDER, WATER, WOODS, PADS }
function makeCountryside(d) {
  const { WORLD, MAP, BUILDINGS, HAMLETS, CAP_POINTS, REARS, GOALS, LINES, NPT, DEFENDER, WATER, WOODS } = d, PADS = d.PADS || [];
  // seeded so every player sees the same steppe (the client carries on from out.seed for the rest of its scenery)
  let seed = 1943;
  const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
  const nearHouse = (x, y, m) => BUILDINGS.some(b => Math.hypot(b.x - x, b.y - y) < b.br + m);
  const city = MAP.city, inTown = (x, y, m = 0) => !!city && Math.hypot(x - city.x, y - city.y) < city.r + m;
  const area = (WORLD / 8000) ** 2;   // scenery counts scale with the size of the map
  // the lane network, every map alike (Bocage's standard): each village and farm to its nearest neighbour, unless the
  // map says otherwise (lanes: n)
  const LANES = MAP.lanes != null ? MAP.lanes : 1;
  const out = { fields: [], craters: [], bushes: [], roads: [], hedges: [] };
  const FD = MAP.fields || {}, fw = FD.w || [300, 700], fh = FD.h || [220, 560], fieldCount = Math.round(FD.count || 110 * area);
  // farmland stops at the town, the river, the woods and the airfields (fitted round the roads further down)
  const land = f => !inTown(f.x, f.y, 350) && !WATER.hit(f.x, f.y, Math.max(f.w, f.h) / 2) && !WOODS.inside(f.x, f.y) && !onPad(PADS, f.x, f.y, Math.max(f.w, f.h) / 2);
  const cand = [];
  for (let i = 0; i < fieldCount; i++) {
    const f = { x: rnd(0, WORLD), y: rnd(0, WORLD), w: rnd(fw[0], fw[1]), h: rnd(fh[0], fh[1]), a: rnd(-0.4, 0.4), u: rnd(0, 1), rows: rnd(0, 1) < 0.7 };
    if (land(f)) cand.push(f);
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
    if (nearHouse(x, y, 60) || inTown(x, y, city ? -city.r * 0.4 : 0) || WATER.hit(x, y, 40) || WOODS.inside(x, y) || onPad(PADS, x, y, 80)) continue;   // no scrub in the town centre or the river
    for (let k = 0; k < n; k++) blobs.push([rnd(-30, 30), rnd(-30, 30), rnd(14, 30)]);
    out.bushes.push({ x, y, blobs });
  }
  // the main roads: each line's rear area -> its points in order -> its goal; each goal -> the defender's nearest rear
  const goalOf = L => CAP_POINTS[CAP_POINTS.find(p => p.line === L && p.k === NPT - 1).next];
  const defRears = REARS.filter(r => r.team === DEFENDER);
  const nearestDefRear = p => defRears.reduce((a, b) => (Math.hypot(b.x - p.x, b.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? b : a));
  const chains = LINES.map(L => [REARS.find(r => r.line === L), ...CAP_POINTS.filter(p => p.line === L), goalOf(L)])
    .concat(GOALS.map(i => [CAP_POINTS[i], nearestDefRear(CAP_POINTS[i])]))
    // and a defender's rear no objective is nearest to still gets a road, from the objective nearest it
    .concat(defRears.filter(r => GOALS.length && !GOALS.some(i => nearestDefRear(CAP_POINTS[i]) === r))
      .map(r => [GOALS.map(i => CAP_POINTS[i]).reduce((a, b) => (Math.hypot(b.x - r.x, b.y - r.y) < Math.hypot(a.x - r.x, a.y - r.y) ? b : a)), r]))
    // roads joining objectives side by side (the map's links and connections)
    .concat((MAP.links || []).concat(MAP.connect || []).map(ids => ids.map(id => GOALS.map(i => CAP_POINTS[i]).find(p => p.id === id))).filter(([a, b]) => a && b))
    .map(nodes => nodes.filter((p, k) => !(k && inTown(p.x, p.y) && inTown(nodes[k - 1].x, nodes[k - 1].y))))   // in town the streets do it
    // (two objectives with their squares in the same grid town: its own streets join them)
    .filter(nodes => !(nodes.length === 2 && HAMLETS.some(h => h.pts && nodes.every(q => h.pts.some(t => Math.abs(t.x - q.x) < 1 && Math.abs(t.y - q.y) < 1)))));
  // the bridge a main road from a to b goes over, if it crosses the river (the one mapgen put on its crossing)
  const rv = WATER.river;
  const bridgeOn = (a, b) => {
    if (!rv) return null;
    let best = null, bd = 400;
    for (const br of rv.bridges) {
      const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((br.x - a.x) * dx + (br.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(a.x + dx * t - br.x, a.y + dy * t - br.y);
      if (d < bd) { bd = d; best = br; }
    }
    return best;
  };
  // How a road meets a village: at the end of whichever of its streets points the right way (and, as a rule, one
  // that runs through the heart of the place), carrying on out along
  // it before bending off, so the street takes it through the houses and it never cuts across them. (A village
  // with no streets is met in the middle; an airfield's streets are its road grid.)
  // (a town with several objectives' squares is the village at each of them: h.pts)
  const villageAt = (x, y) => HAMLETS.find(h => (h.pts || [h]).some(q => Math.abs(q.x - x) < 1 && Math.abs(q.y - y) < 1));
  const paveStreet = new Set();   // village streets a main road runs down: paved too ('village index,street index')
  // a street: an angle (through the village's middle, 1.2 len long) or a segment { x, y, a, l } (a site's grid);
  // its two ends, each with the way out of it
  const streetEnds = (h, s) => {
    const c = typeof s === 'number' ? { x: h.x, y: h.y, a: s, l: h.len * 1.2 } : s, ex = Math.cos(c.a) * c.l / 2, ey = Math.sin(c.a) * c.l / 2, n = Math.hypot(ex, ey) || 1;
    return [1, -1].map(sg => ({ x: c.x + ex * sg, y: c.y + ey * sg, t: [ex / n * sg, ey / n * sg] }));
  };
  // would heading out from (x, y) along (tx, ty) for len slant over a runway or a railway (shared rule: unclip)?
  const runways = PADS.filter(p => p.kind === 'runway' || p.kind === 'rail');
  const slantsOut = (x, y, tx, ty, len) => runways.some(p => {
    const c = Math.cos(p.a), sn = Math.sin(p.a);
    if (Math.abs(tx * c + ty * sn) <= Math.cos(Math.PI / 2 - 0.44)) return false;   // straight across: fine
    for (let d = 0; d <= len; d += 40) { const dx = x + tx * d - p.x, dy = y + ty * d - p.y; if (Math.abs(dx * c + dy * sn) < p.w / 2 && Math.abs(-dx * sn + dy * c) < p.h / 2) return true; }
    return false;
  });
  // is (x, y) within m of street s of village h?
  const onSeg = (x, y, h, s, m) => {
    const [p0, p1] = streetEnds(h, s), sx = p1.x - p0.x, sy = p1.y - p0.y, t = Math.max(0, Math.min(1, ((x - p0.x) * sx + (y - p0.y) * sy) / (sx * sx + sy * sy || 1)));
    return Math.hypot(p0.x + sx * t - x, p0.y + sy * t - y) < m;
  };
  // does road r slant over a runway (or along a riverside park) anywhere (the rule: only ever straight across)?
  const flatPads = runways.concat(PADS.filter(p => p.kind === 'park'));   // (runways here: railways too)
  const slantsOver = r => {
    for (let k = 0; k < 40; k++) {
      const [x, y] = bezAt(r, k / 40), [x2, y2] = bezAt(r, (k + 1) / 40), tl = Math.hypot(x2 - x, y2 - y) || 1;
      if (flatPads.some(p => { const c = Math.cos(p.a), sn = Math.sin(p.a), dx = x - p.x, dy = y - p.y;
        return Math.abs(dx * c + dy * sn) < p.w / 2 + 30 && Math.abs(-dx * sn + dy * c) < p.h / 2 + 30 && Math.abs(((x2 - x) * c + (y2 - y) * sn) / tl) > Math.cos(Math.PI / 2 - 0.44); })) return true;
    }
    return false;
  };
  // (C: which of a town's objectives the road is for, when it has several: its ends are judged from there)
  const rails = PADS.filter(p => p.kind === 'rail');
  // (far: how far the road has to go, so a railway beyond where it's going doesn't count)
  const meet = (h, ux, uy, C = h, far = 2500) => {
    let best = null, bd = -Infinity;
    h.streets.forEach((s, si) => {
      for (const e of streetEnds(h, s)) {
        // the end pointing the right way, and (on a grid) lying on the right side; not one whose way out, bending
        // toward where the road's going, would slant over a runway
        const ox = e.x - C.x, oy = e.y - C.y, mx = e.t[0] + ux, my = e.t[1] + uy, ml = Math.hypot(mx, my) || 1;
        // and, as a rule, a street that runs through the heart of the place (a village's middle); on a site's grid,
        // where every street leads to the heart, a free end (not one where the street meets another) instead
        let pull = 0;
        if (h.site) pull = h.streets.some((o, oi) => oi !== si && onSeg(e.x, e.y, h, o, 30)) ? -1 : 0.6;
        else {
          const H = h.heart || h, [p0, p1] = streetEnds(h, s), sx = p1.x - p0.x, sy = p1.y - p0.y;
          const st = Math.max(0, Math.min(1, ((H.x - p0.x) * sx + (H.y - p0.y) * sy) / (sx * sx + sy * sy || 1)));
          pull = -Math.min(1, Math.hypot(p0.x + sx * st - H.x, p0.y + sy * st - H.y) / 400);
        }
        const d = e.t[0] * ux + e.t[1] * uy + 0.5 * (ox * ux + oy * uy) / (Math.hypot(ox, oy) || 1) + pull
          - (runways.length && (slantsOut(e.x, e.y, e.t[0], e.t[1], 300) || slantsOut(e.x, e.y, mx / ml, my / ml, 900)) ? 3 : 0)
          // (nor one that would leave the road slanting over a railway on its way: from the end that's across it)
          - (rails.length && slantsOut(e.x, e.y, ux, uy, far) ? 2 : 0)
          // (in a town with several objectives: the ends nearest this one)
          - (h.pts ? Math.hypot(e.x - C.x, e.y - C.y) / 1500 : 0);
        if (d > bd) { bd = d; best = Object.assign({ si }, e); }
      }
    });
    return best;
  };
  // a road from a to b as a cubic Bézier: j jitters its bends; ta / tb (unit vectors) set which way it leaves a / b
  // (a bridge's deck). Ends at villages move to their street ends, leaving along the street.
  const makeRoad = (a, b, j, ta, tb, paved) => {
    let A = { x: a.x, y: a.y }, B = { x: b.x, y: b.y };
    const ha = villageAt(a.x, a.y), hb = villageAt(b.x, b.y), dx0 = b.x - a.x, dy0 = b.y - a.y, L0 = Math.hypot(dx0, dy0) || 1;
    // (each end picked aiming at where the other one actually joins, not just at the middle of its village)
    const toward = (p, q) => { const l = Math.hypot(q.x - p.x, q.y - p.y) || 1; return [(q.x - p.x) / l, (q.y - p.y) / l]; };
    let mb = hb && hb.streets.length ? meet(hb, -dx0 / L0, -dy0 / L0, b, L0) : null;
    const ma = ha && ha.streets.length ? meet(ha, ...toward(a, mb || b), a, Math.hypot((mb || b).x - a.x, (mb || b).y - a.y)) : null;
    if (mb) mb = meet(hb, ...toward(b, ma || a), b, Math.hypot((ma || a).x - b.x, (ma || a).y - b.y));
    if (ma) { A = ma; ta = ma.t; if (paved) paveStreet.add(HAMLETS.indexOf(ha) + ',' + ma.si); }
    if (mb) { B = mb; tb = mb.t; if (paved) paveStreet.add(HAMLETS.indexOf(hb) + ',' + mb.si); }
    const dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy) || 1, R = L * 0.35;
    // (two ends close together: just a straight link, no bends to double back on)
    if (L < 300) { const r = [A.x, A.y, A.x + dx / 3, A.y + dy / 3, A.x + dx * 2 / 3, A.y + dy * 2 / 3, B.x, B.y]; r.lock = [!!ta, !!tb]; return r; }
    const c1 = ta ? [A.x + ta[0] * R - ta[1] * j[0] * 0.3, A.y + ta[1] * R + ta[0] * j[0] * 0.3] : [A.x + dx * 0.33 + j[0], A.y + dy * 0.33 + j[1]];
    const c2 = tb ? [B.x + tb[0] * R - tb[1] * j[2] * 0.3, B.y + tb[1] * R + tb[0] * j[2] * 0.3] : [A.x + dx * 0.66 + j[2], A.y + dy * 0.66 + j[3]];
    const r = [A.x, A.y, c1[0], c1[1], c2[0], c2[1], B.x, B.y];
    r.lock = [!!ta, !!tb];   // a bend that sets the way out of a village or onto a bridge only stretches, never turns
    return r;
  };
  // a bridge's two ends, the near one (e1) first for a road heading (dx, dy), and the way across it (ux, uy)
  const deckEnds = (br, dx, dy) => {
    const tx = Math.cos(br.a), ty = Math.sin(br.a), sk = br.sk || 0, half = rv.hw + 35;
    let ux = -ty + tx * sk, uy = tx + ty * sk;                             // across the deck (skewed with it)
    if (ux * dx + uy * dy < 0) { ux = -ux; uy = -uy; }                     // pointing from a to b
    return { e1: [br.x - ux * half, br.y - uy * half], e2: [br.x + ux * half, br.y + uy * half], ux, uy, ul: Math.hypot(ux, uy) };
  };
  // a line's road is paved from its point numbered pavedFrom in (X3, by default) to its objective; out past that,
  // to the line's far points and its rear, it's a dirt road
  const pavedFrom = MAP.pavedFrom != null ? MAP.pavedFrom : 3;
  const dirtTo = p => p && p.line != null && p.k != null && NPT - p.k >= pavedFrom;
  for (const nodes of chains) for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i], b = nodes[i + 1], dx = b.x - a.x, dy = b.y - a.y;
    const j = [rnd(-200, 200), rnd(-200, 200), rnd(-200, 200), rnd(-200, 200)];
    // (and a road to an assembly area is a dirt road too)
    const br = bridgeOn(a, b), n0 = out.roads.length;
    const pv = !REARS.includes(a) && !REARS.includes(b) && (!dirtTo(b) || (a.line != null && a.k != null && !dirtTo(a)));
    const mark = () => { for (let k = n0; k < out.roads.length; k++) { out.roads[k].paved = pv; out.roads[k].keep = true; } };
    if (!br) { out.roads.push(makeRoad(a, b, j, null, null, pv)); mark(); continue; }
    // over a bridge: up to the near end of its deck, straight across, and on from the far end, meeting the deck
    // square so the road runs onto it
    const { e1, e2, ux, uy, ul } = deckEnds(br, dx, dy);
    out.roads.push(makeRoad(a, { x: e1[0], y: e1[1] }, [j[0], j[1], 0, 0], null, [-ux / ul, -uy / ul], pv));
    const deck = [e1[0], e1[1], e1[0] + (e2[0] - e1[0]) / 3, e1[1] + (e2[1] - e1[1]) / 3, e1[0] + (e2[0] - e1[0]) * 2 / 3, e1[1] + (e2[1] - e1[1]) * 2 / 3, e2[0], e2[1]];
    deck.fixed = true; out.roads.push(deck);
    out.roads.push(makeRoad({ x: e2[0], y: e2[1] }, b, [0, 0, j[2], j[3]], [ux / ul, uy / ul], null, pv));
    mark();
  }
  const mainRoads = out.roads.length;   // the main roads (bridged where they cross the river; paved but for lines' far ends)
  const bezAt = (r, t) => { const u = 1 - t; return [u * u * u * r[0] + 3 * u * u * t * r[2] + 3 * u * t * t * r[4] + t * t * t * r[6], u * u * u * r[1] + 3 * u * u * t * r[3] + 3 * u * t * t * r[5] + t * t * t * r[7]]; };
  // a track that would run alongside a road already there (most of its length within 260 of it) is left out
  const alongside = r => {
    let close = 0;
    for (let k = 1; k < 20; k++) {
      const [x, y] = bezAt(r, k / 20);
      if (out.roads.some(o => o !== r && Math.min(o[0], o[2], o[4], o[6]) - 260 < x && Math.max(o[0], o[2], o[4], o[6]) + 260 > x
        && Math.min(o[1], o[3], o[5], o[7]) - 260 < y && Math.max(o[1], o[3], o[5], o[7]) + 260 > y
        && Array.from({ length: 21 }, (_, j) => bezAt(o, j / 20)).some(([px, py]) => Math.hypot(px - x, py - y) < 260))) close++;
    }
    return close > 9;
  };
  const wet = r => { for (let k = 0; k <= 40; k++) { const [x, y] = bezAt(r, k / 40); if (WATER.hit(x, y, 20)) return true; } return false; };
  // village streets, and tracks out to the nearest neighbour
  for (const h of HAMLETS) {
    h.streets.forEach((s, si) => {
      const [p, q] = streetEnds(h, s), ex = q.x - p.x, ey = q.y - p.y;
      const st = [p.x, p.y, p.x + ex / 3, p.y + ey / 3, p.x + ex * 2 / 3, p.y + ey * 2 / 3, q.x, q.y];
      // (a site's grid is all paved once a main road comes into it, so the main roads meet on paved road)
      st.fixed = true; st.paved = paveStreet.has(HAMLETS.indexOf(h) + ',' + si) || (!!h.site && h.streets.some((_, j) => paveStreet.has(HAMLETS.indexOf(h) + ',' + j)));
      out.roads.push(st);
    });
    if (LANES) continue;   // (the map's own lane network, below)
    let nb = null, nd = Infinity;
    for (const o of HAMLETS) { const dd = Math.hypot(o.x - h.x, o.y - h.y); if (o !== h && dd < nd) { nd = dd; nb = o; } }
    if (nb && !h.big) out.roads.push(makeRoad(h, nb, [rnd(-150, 150), rnd(-150, 150), rnd(-150, 150), rnd(-150, 150)]));
  }
  // a map with lanes: n links every village and farm, big ones too, to its n nearest neighbours (each pair once),
  // for a countryside criss-crossed by lanes
  if (LANES) {
    const done = new Set();
    // which villages can be reached from the main roads (those on the points are on them), as lanes join them up
    const grp = HAMLETS.map((h, i) => i), find = i => (grp[i] === i ? i : (grp[i] = find(grp[i])));
    const MAIN = HAMLETS.length;
    grp.push(MAIN);
    HAMLETS.forEach((h, i) => { if (h.name != null) grp[find(i)] = MAIN; });
    const join = (a, b) => { grp[find(HAMLETS.indexOf(a))] = find(HAMLETS.indexOf(b)); };
    const onMain = h => find(HAMLETS.indexOf(h)) === find(MAIN);
    const lane = (h, nb, w = 200) => makeRoad(h, nb, [rnd(-w, w), rnd(-w, w), rnd(-w, w), rnd(-w, w)]);
    for (const h of HAMLETS) {
      const near = HAMLETS.filter(o => o !== h).sort((a, b) => Math.hypot(a.x - h.x, a.y - h.y) - Math.hypot(b.x - h.x, b.y - h.y)).slice(0, LANES);
      for (const nb of near) {
        const key = [HAMLETS.indexOf(h), HAMLETS.indexOf(nb)].sort((a, b) => a - b).join(',');
        if (done.has(key)) continue;
        done.add(key);
        const r = lane(h, nb);
        if (!alongside(r) && !wet(r) && !slantsOver(r)) { out.roads.push(r); join(h, nb); }
      }
    }
    // then every farm still cut off from the main roads gets a track to the nearest village that isn't (dry ones
    // only: no lane runs into the river), so no farm stands on its own in the fields
    for (let pass = 0; pass < HAMLETS.length; pass++) {
      const off = HAMLETS.filter(h => !onMain(h));
      if (!off.length) break;
      let best = null;
      for (const h of off) for (const o of HAMLETS) {
        if (!onMain(o)) continue;
        const d = Math.hypot(o.x - h.x, o.y - h.y);
        if (best && d >= best.d) continue;
        const r = lane(h, o, 150);
        if (!wet(r) && !slantsOver(r)) best = { h, o, d, r };
      }
      if (!best) break;
      best.r.keep = true; out.roads.push(best.r); join(best.h, best.o);   // (kept even if it can't miss every house)
    }
  }
  // each assembly area joined to its side's nearest other one by a dirt road (if it's within reach and the way is
  // dry: no ford over the river)
  {
    const reach = MAP.rearLinks != null ? MAP.rearLinks : WORLD * 0.45, done = new Set();
    for (const r of REARS) {
      const o = REARS.filter(q => q !== r && q.team === r.team).sort((p, q) => Math.hypot(p.x - r.x, p.y - r.y) - Math.hypot(q.x - r.x, q.y - r.y))[0];
      if (!o || Math.hypot(o.x - r.x, o.y - r.y) > reach) continue;
      const key = [REARS.indexOf(r), REARS.indexOf(o)].sort((p, q) => p - q).join(',');
      if (done.has(key)) continue;
      done.add(key);
      const w = 250, j = [rnd(-w, w), rnd(-w, w), rnd(-w, w), rnd(-w, w)], t = makeRoad(r, o, j);
      if (!wet(t)) { t.keep = true; out.roads.push(t); continue; }
      // over the river by whichever bridge makes the shorter way (onto its deck square, as the main roads do)
      let best = null;
      for (const br of rv ? rv.bridges : []) {
        const { e1, e2, ux, uy, ul } = deckEnds(br, o.x - r.x, o.y - r.y);
        if (Math.hypot(e1[0] - r.x, e1[1] - r.y) > Math.hypot(e2[0] - r.x, e2[1] - r.y)) continue;   // (it'd double back)
        const t1 = makeRoad(r, { x: e1[0], y: e1[1] }, [j[0], j[1], 0, 0], null, [-ux / ul, -uy / ul]);
        const t2 = makeRoad({ x: e2[0], y: e2[1] }, o, [0, 0, j[2], j[3]], [ux / ul, uy / ul], null);
        if (wet(t1) || wet(t2)) continue;
        const len = Math.hypot(e1[0] - r.x, e1[1] - r.y) + Math.hypot(o.x - e2[0], o.y - e2[1]);
        if (!best || len < best.len) best = { len, t1, t2 };
      }
      if (best && best.len < reach * 1.5) { best.t1.keep = best.t2.keep = true; out.roads.push(best.t1, best.t2); }
    }
  }
  // side tracks: dirt tracks branching off the paved roads into the fields, some running on to meet another road,
  // most just stopping at a field (their own seed, so the scenery above doesn't move)
  {
    let sd = 52711;
    const srnd = (a, b) => { sd = (sd * 16807) % 2147483647; return a + (sd / 2147483647) * (b - a); };
    // (as many as the paved roads have length for: one per ~670 of it, the same on every map)
    const pavedLen = out.roads.filter(r => r.paved && !r.fixed).reduce((a, r) => a + Math.hypot(r[2] - r[0], r[3] - r[1]) + Math.hypot(r[4] - r[2], r[5] - r[3]) + Math.hypot(r[6] - r[4], r[7] - r[5]), 0);
    const want = MAP.sideTracks != null ? MAP.sideTracks : Math.round(pavedLen / 670), CELL = 200, g = new Map();
    const addPts = (r, id) => { for (let k = 0; k <= 60; k++) { const [x, y] = bezAt(r, k / 60), key = Math.floor(x / CELL) + ',' + Math.floor(y / CELL); if (!g.has(key)) g.set(key, []); g.get(key).push([x, y, id]); } };
    out.roads.forEach(addPts);
    // the road nearest (x, y) within m, other than the one it leaves from (or -1)
    const roadNear = (x, y, m, not) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [px, py, id] of g.get((Math.floor(x / CELL) + i) + ',' + (Math.floor(y / CELL) + j)) || []) if (id !== not && (px - x) ** 2 + (py - y) ** 2 < m * m) return id; return -1; };
    const paved = out.roads.map((r, i) => i).filter(i => out.roads[i].paved && !out.roads[i].fixed);
    let made = 0;
    for (let tries = 0; tries < want * 12 && made < want && paved.length; tries++) {
      const from = paved[Math.floor(srnd(0, paved.length))], r = out.roads[from], t = srnd(0.15, 0.85);
      const [px, py] = bezAt(r, t), [qx, qy] = bezAt(r, t + 0.01), tl = Math.hypot(qx - px, qy - py) || 1;
      const side = srnd(0, 1) < 0.5 ? 1 : -1, nx = -(qy - py) / tl * side, ny = (qx - px) / tl * side, th = srnd(-0.6, 0.6);
      const L = srnd(500, 1300), ex = px + (nx * Math.cos(th) + (qx - px) / tl * Math.sin(th)) * L, ey = py + (ny * Math.cos(th) + (qy - py) / tl * Math.sin(th)) * L;
      if (ex < 150 || ey < 150 || ex > WORLD - 150 || ey > WORLD - 150) continue;
      // leaving the road square, bending off toward its end
      const tr = [px, py, px + nx * L * 0.35, py + ny * L * 0.35, ex + srnd(-120, 120) - (ex - px) * 0.3, ey + srnd(-120, 120) - (ey - py) * 0.3, ex, ey];
      // clear of the town, the woods, the airfields, the river and the houses; not alongside or across another road
      // (bar where it ends on one)
      let bad = inTown(ex, ey, 200) || wet(tr) || alongside(tr), end = -1;
      for (let k = 2; k <= 30 && !bad; k++) {
        const [x, y] = bezAt(tr, k / 30);
        if (WOODS.inside(x, y) || onPad(PADS, x, y, 60) || nearHouse(x, y, 50)) bad = true;
        else { const o = roadNear(x, y, 90, from); if (o >= 0) { if (k >= 24) { end = o; break; } bad = true; } }
      }
      if (bad || (end < 0 && roadNear(ex, ey, 250, from) >= 0)) continue;   // (an end just short of a road looks lost)
      out.roads.push(tr); addPts(tr, out.roads.length - 1); made++;
    }
  }
  // no country lane or village street runs into the river (except over a bridge)
  if (WATER.river) out.roads = out.roads.filter((r, i) => i < mainRoads || !wet(r));
  out.seed = seed;
  out.roads = unclip(out.roads, { BUILDINGS, WATER, bezAt, PADS });
  // no scrub on the roads (it was put down before them): drop any bush within its own size of one
  {
    const CELL = 200, g = new Map();
    for (const r of out.roads) for (let k = 0; k <= 60; k++) { const [x, y] = bezAt(r, k / 60), key = Math.floor(x / CELL) + ',' + Math.floor(y / CELL); if (!g.has(key)) g.set(key, []); g.get(key).push([x, y]); }
    const onRoad = (x, y, m) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [px, py] of g.get((Math.floor(x / CELL) + i) + ',' + (Math.floor(y / CELL) + j)) || []) if ((px - x) ** 2 + (py - y) ** 2 < m * m) return true; return false; };
    out.bushes = out.bushes.filter(b => !onRoad(b.x, b.y, 30 + 60));
  }
  out.fields = fitFields(cand, out.roads, { count: fieldCount, fw, fh, land, WORLD });
  out.hedges = hedgerows(out, { WORLD, inTown, BUILDINGS, WATER, WOODS, H: hedgeOf(MAP), PADS, REARS });
  return out;
}

// ---- roads kept off the buildings (their own seed) ----
// A road that runs through a building gets its bends moved (a locked bend, the one that takes it out of a village
// or onto a bridge, only stretches) until it misses them all, or as near as it can get without going into the
// river. A lane that still hits a house is dropped (unless it's a farm's only way out); a main road keeps its best.
// Runways count too: a road may cross one only straight across (within ~25 degrees of square), never slant over or
// along it, so it either goes round or straight through.
function unclip(roads, { BUILDINGS, WATER, bezAt, PADS = [] }) {
  let seed = 4099;
  const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
  const HW = 32, CELL = 256, grid = new Map();   // (a road's half-width, and a little)
  for (const b of BUILDINGS) {
    const m = b.br + HW;
    for (let i = Math.floor((b.x - m) / CELL); i <= Math.floor((b.x + m) / CELL); i++) for (let j = Math.floor((b.y - m) / CELL); j <= Math.floor((b.y + m) / CELL); j++) {
      const k = i + ',' + j; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(b);
    }
  }
  const inHouse = (x, y) => (grid.get(Math.floor(x / CELL) + ',' + Math.floor(y / CELL)) || []).some(b => {
    const dx = x - b.x, dy = y - b.y, c = Math.cos(b.a), s = Math.sin(b.a);
    return Math.abs(dx * c + dy * s) < b.w / 2 + HW && Math.abs(-dx * s + dy * c) < b.h / 2 + HW;
  });
  const runways = PADS.filter(p => p.kind === 'runway').map(p => Object.assign({ c: Math.cos(p.a), s: Math.sin(p.a) }, p));
  // a grid town's blocks (a road from outside goes round the town, or joins its streets at the edge: never across it)
  const towns = PADS.filter(p => p.kind === 'town').map(p => Object.assign({ c: Math.cos(p.a), s: Math.sin(p.a) }, p));
  const inTownPad = (x, y) => towns.some(p => { const dx = x - p.x, dy = y - p.y; return Math.abs(dx * p.c + dy * p.s) < p.w / 2 - 60 && Math.abs(-dx * p.s + dy * p.c) < p.h / 2 - 60; });
  const SQUARE = Math.cos(Math.PI / 2 - 0.44);   // |cos| between road and runway below this: straight across
  // (a riverside park the same: a road crosses it straight, never runs along it)
  // (and a railway: crossed square-on, on a level crossing)
  const flat = runways.concat(PADS.filter(p => p.kind === 'park' || p.kind === 'rail').map(p => Object.assign({ c: Math.cos(p.a), s: Math.sin(p.a) }, p)));
  // on a runway (or park, or railway) at (x, y), heading (tx, ty), and not straight across it
  const slant = (x, y, tx, ty) => flat.some(p => {
    const dx = x - p.x, dy = y - p.y;
    if (Math.abs(dx * p.c + dy * p.s) > p.w / 2 + HW || Math.abs(-dx * p.s + dy * p.c) > p.h / 2 + HW) return false;
    return Math.abs(tx * p.c + ty * p.s) > SQUARE;
  });
  const score = r => {
    const n = Math.max(8, Math.ceil(Math.hypot(r[6] - r[0], r[7] - r[1]) / 25));
    let hits = 0, wet = 0, prev = bezAt(r, 0);
    for (let k = 0; k <= n; k++) {
      const [x, y] = bezAt(r, k / n), nx = bezAt(r, Math.min(1, (k + 1) / n)), tx = nx[0] - prev[0], ty = nx[1] - prev[1], tl = Math.hypot(tx, ty) || 1;
      if (inHouse(x, y) || (towns.length && inTownPad(x, y))) hits++;
      if (flat.length && slant(x, y, tx / tl, ty / tl)) hits++;
      if (WATER.hit(x, y, 20)) wet++;
      prev = [x, y];
    }
    return hits + wet * 1000;
  };
  const blen = r => Math.hypot(r[2] - r[0], r[3] - r[1]) + Math.hypot(r[4] - r[2], r[5] - r[3]) + Math.hypot(r[6] - r[4], r[7] - r[5]);
  // Round a runway's end: the road in two, through a point just past one end of a runway it slants over, crossing
  // the runway's line there square-on; the shorter way that's clear (or null).
  const roundEnd = r => {
    const n = 40, hit = new Set();
    for (let k = 0; k < n; k++) {
      const [x, y] = bezAt(r, k / n), [x2, y2] = bezAt(r, (k + 1) / n), tl = Math.hypot(x2 - x, y2 - y) || 1;
      for (const p of runways) if (Math.abs((x2 - x) / tl * p.c + (y2 - y) / tl * p.s) > SQUARE && Math.abs(-(x - p.x) * p.s + (y - p.y) * p.c) < p.h / 2 + HW && Math.abs((x - p.x) * p.c + (y - p.y) * p.s) < p.w / 2 + HW) hit.add(p);
    }
    const dx = r[6] - r[0], dy = r[7] - r[1];
    const unit = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
    const t0 = unit(r[2] - r[0], r[3] - r[1]), t1 = unit(r[6] - r[4], r[7] - r[5]);
    let best = null;
    const lk = r.lock || [false, false];
    for (const p of hit) for (const e of [-1, 1]) {
      const d = p.w / 2 + HW + 140, wx = p.x + p.c * d * e, wy = p.y + p.s * d * e;
      let T = [-p.s, p.c]; if (T[0] * dx + T[1] * dy < 0) T = [p.s, -p.c];   // (across the runway's line, the way the road's going)
      const l1 = Math.hypot(wx - r[0], wy - r[1]) / 3, l2 = Math.hypot(r[6] - wx, r[7] - wy) / 3;
      // (each half the first that's clear of: leaving its end the way the road did, turning sooner and sooner; or, as a
      // last resort, heading straight off for the waypoint)
      let a = null, b = null;
      for (const k of [1, 0.5, 0.25, 0]) {
        const t = k ? t0 : unit(wx - r[0], wy - r[1]);
        const v = [r[0], r[1], r[0] + t[0] * l1 * (k || 1), r[1] + t[1] * l1 * (k || 1), wx - T[0] * l1, wy - T[1] * l1, wx, wy];
        if (!score(v)) { a = v; break; }
      }
      for (const k of [1, 0.5, 0.25, 0]) {
        const t = k ? t1 : unit(r[6] - wx, r[7] - wy);
        const v = [wx, wy, wx + T[0] * l2, wy + T[1] * l2, r[6] - t[0] * l2 * (k || 1), r[7] - t[1] * l2 * (k || 1), r[6], r[7]];
        if (!score(v)) { b = v; break; }
      }
      if (!a || !b) continue;
      const len = blen(a) + blen(b);
      if (!best || len < best.len) best = { len, a, b };
    }
    if (!best || (!r.paved && best.len > blen(r) * 1.5)) return null;   // (a track doesn't go far out of its way)
    return [Object.assign(best.a, { paved: r.paved, keep: r.keep, lock: [lk[0], false] }), Object.assign(best.b, { paved: r.paved, keep: r.keep, lock: [false, lk[1]] })];
  };
  const out = [];
  for (const r of roads) {
    if (r.fixed) { out.push(r); continue; }
    let best = r, bs = score(r);
    if (bs > 0 && runways.length) { const two = roundEnd(r); if (two) { out.push(...two); continue; } }
    // (then, if it's still stuck, with the way out of a village or onto a bridge free to turn too: what an end that
    // leaves along a street toward a runway needs)
    for (let t = 0; t < 72 && bs > 0; t++) {
      const free = t >= 24, v = r.slice(), lock = free ? [false, false] : r.lock || [false, false], spread = 250 + (t % 24) * 30;
      for (const [ci, ei, li] of [[2, 0, 0], [4, 6, 1]]) {
        if (lock[li]) { const k = rnd(0.6, 1.8); v[ci] = r[ei] + (r[ci] - r[ei]) * k; v[ci + 1] = r[ei + 1] + (r[ci + 1] - r[ei + 1]) * k; }
        else { v[ci] = r[ci] + rnd(-spread, spread); v[ci + 1] = r[ci + 1] + rnd(-spread, spread); }
      }
      const sc = score(v);
      if (sc < bs) { bs = sc; best = Object.assign(v, { paved: r.paved, keep: r.keep, lock: r.lock }); }
    }
    if (bs > 0 && !best.paved && !best.keep) continue;   // a lane that can't get round the houses isn't worth it
    out.push(best);
  }
  return out;
}

// ---- fields fitted to the roads (their own seed, so the scenery above stays where it was) ----
// Each field is lined up with the nearest road and set back from it, so plots run along the lanes instead of across
// them, and kept off the roads and the other fields (shrunk to fit if need be, or dropped). Then gaps are filled
// with new fields, the same way, until the map has its count.
function fitFields(cand, roads, { count, fw, fh, land, WORLD }) {
  let seed = 7919;
  const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
  const RM = 30 + 34;   // a road's half-width (paved: 60 wide), and a verge
  const bez = (r, t) => { const u = 1 - t; return [u * u * u * r[0] + 3 * u * u * t * r[2] + 3 * u * t * t * r[4] + t * t * t * r[6], u * u * u * r[1] + 3 * u * u * t * r[3] + 3 * u * t * t * r[5] + t * t * t * r[7]]; };
  // the roads as points every ~40 with their direction, in a grid
  const CELL = 256, grid = new Map();
  for (const r of roads) {
    const n = Math.max(4, Math.ceil((Math.hypot(r[2] - r[0], r[3] - r[1]) + Math.hypot(r[4] - r[2], r[5] - r[3]) + Math.hypot(r[6] - r[4], r[7] - r[5])) / 40));
    let prev = bez(r, 0);
    for (let i = 1; i <= n; i++) {
      const p = bez(r, i / n), l = Math.hypot(p[0] - prev[0], p[1] - prev[1]) || 1;
      const sp = { x: (p[0] + prev[0]) / 2, y: (p[1] + prev[1]) / 2, tx: (p[0] - prev[0]) / l, ty: (p[1] - prev[1]) / l };
      const k = Math.floor(sp.x / CELL) + ',' + Math.floor(sp.y / CELL);
      if (!grid.has(k)) grid.set(k, []); grid.get(k).push(sp);
      prev = p;
    }
  }
  const near = (x, y, R) => {
    const res = [], c0 = Math.floor((x - R) / CELL), c1 = Math.floor((x + R) / CELL), r0 = Math.floor((y - R) / CELL), r1 = Math.floor((y + R) / CELL);
    for (let i = c0; i <= c1; i++) for (let j = r0; j <= r1; j++) for (const sp of grid.get(i + ',' + j) || []) if ((sp.x - x) ** 2 + (sp.y - y) ** 2 < R * R) res.push(sp);
    return res;
  };
  const corners = f => { const c = Math.cos(f.a), s = Math.sin(f.a), hw = f.w / 2, hh = f.h / 2; return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => [f.x + u * c - v * s, f.y + u * s + v * c]); };
  // two rectangles overlap (or come within gap of each other)? (separating axes)
  const overlap = (A, B, gap) => {
    if (Math.hypot(A.x - B.x, A.y - B.y) > (Math.hypot(A.w, A.h) + Math.hypot(B.w, B.h)) / 2 + gap) return false;
    const ca = corners(A), cb = corners(B);
    for (const f of [A, B]) for (const ax of [[Math.cos(f.a), Math.sin(f.a)], [-Math.sin(f.a), Math.cos(f.a)]]) {
      const pa = ca.map(([x, y]) => x * ax[0] + y * ax[1]), pb = cb.map(([x, y]) => x * ax[0] + y * ax[1]);
      if (Math.max(...pa) + gap < Math.min(...pb) || Math.max(...pb) + gap < Math.min(...pa)) return false;
    }
    return true;
  };
  const offRoads = f => {
    const c = Math.cos(f.a), s = Math.sin(f.a);
    for (const sp of near(f.x, f.y, Math.hypot(f.w, f.h) / 2 + RM)) {
      const dx = sp.x - f.x, dy = sp.y - f.y;
      if (Math.abs(dx * c + dy * s) < f.w / 2 + RM && Math.abs(-dx * s + dy * c) < f.h / 2 + RM) return false;
    }
    return true;
  };
  const inside = f => corners(f).every(([x, y]) => x > -200 && y > -200 && x < WORLD + 200 && y < WORLD + 200);
  const placed = [];
  const fit = f0 => {
    // line it up with the nearest road and set it back from it, on the side it was on
    let best = null, bd = Infinity;
    for (const sp of near(f0.x, f0.y, 1100)) { const d = Math.hypot(sp.x - f0.x, sp.y - f0.y); if (d < bd) { bd = d; best = sp; } }
    for (const k of [1, 0.85, 0.7, 0.55]) {
      const f = Object.assign({}, f0, { w: f0.w * k, h: f0.h * k });
      if (best) {
        const nx = -best.ty, ny = best.tx, side = (f0.x - best.x) * nx + (f0.y - best.y) * ny < 0 ? -1 : 1, back = f.h / 2 + RM + rnd(5, 60);
        f.a = Math.atan2(best.ty, best.tx) + rnd(-0.04, 0.04);
        const along = (f0.x - best.x) * best.tx + (f0.y - best.y) * best.ty;
        f.x = best.x + best.tx * along + nx * side * back; f.y = best.y + best.ty * along + ny * side * back;
      }
      if (inside(f) && land(f) && offRoads(f) && !placed.some(o => overlap(f, o, 30))) { placed.push(f); return true; }
    }
    return false;
  };
  for (const f of cand) fit(f);
  for (let tries = 0; placed.length < count && tries < count * 8; tries++)
    fit({ x: rnd(0, WORLD), y: rnd(0, WORLD), w: rnd(fw[0], fw[1]), h: rnd(fh[0], fh[1]), a: rnd(-0.4, 0.4), u: rnd(0, 1), rows: rnd(0, 1) < 0.7 });
  return placed;
}

// ---- hedgerows (their own seed, so adding them moved none of the scenery above) ----
function hedgerows(cs, { WORLD, inTown, BUILDINGS, WATER, WOODS, H, PADS, REARS }) {
  let seed = 5381;
  const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
  const C = H.clear, STEP = 30;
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
  const blocked = (x, y) => x < 0 || y < 0 || x > WORLD || y > WORLD || inTown(x, y, C.town) || WATER.hit(x, y, C.water) || nearRiver(x, y) || WOODS.inside(x, y) || nearHouse(x, y) || onPad(PADS, x, y, 60)
    || REARS.some(r => (r.x - x) ** 2 + (r.y - y) ** 2 < 420 * 420);   // (the rear areas' camps stand in the open)
  // lay hedges along a path of points: stretches of hedge with gateway gaps, broken wherever it's not allowed
  const hedges = [], laid = new Map();
  const nearLaid = (x, y) => {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), m = H.apart;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [px, py] of laid.get((cx + i) + ',' + (cy + j)) || []) if ((px - x) ** 2 + (py - y) ** 2 < m * m) return true;
    return false;
  };
  const lay = (path, roadM) => {
    let run = [], left = rnd(H.run[0], H.run[1]) * rnd(0.3, 1), gap = 0;   // (starts part-way into a stretch)
    const flush = () => {
      if (run.length * STEP >= H.min) {
        hedges.push(run);
        for (const [x, y] of run) { const k = cell(x, y); if (!laid.has(k)) laid.set(k, []); laid.get(k).push([x, y]); }
      }
      run = [];
    };
    for (const p of path) {
      if (gap > 0) { gap -= STEP; continue; }
      if (blocked(p[0], p[1]) || nearRoad(p[0], p[1], roadM) || nearLaid(p[0], p[1])) { flush(); left = rnd(H.run[0], H.run[1]); continue; }
      run.push(p);
      if ((left -= STEP) <= 0) { flush(); gap = rnd(H.gap[0], H.gap[1]); left = rnd(H.run[0], H.run[1]); }
    }
    flush();
  };
  // along the roads, just off the verge
  cs.roads.forEach((r, ri) => {
    const ps = roadPts[ri];
    for (const s of [-1, 1]) {
      if (rnd(0, 1) > H.side) continue;
      const path = ps.map(([x, y], i) => {
        const [ax, ay] = ps[Math.max(0, i - 1)], [bx, by] = ps[Math.min(ps.length - 1, i + 1)], l = Math.hypot(bx - ax, by - ay) || 1;
        const o = H.off + rnd(-4, 4);
        return [x - (by - ay) / l * o * s, y + (bx - ax) / l * o * s];
      });
      lay(path, H.off - 12);   // (its own road is H.off away; a crossing road comes closer)
      // (the far side's hedge is 2 x off away, more than apart, so both sides of a road can be hedged)
    }
  });
  // round the fields: some of each plot's edges
  for (const f of cs.fields) {
    const c = Math.cos(f.a), s = Math.sin(f.a), hw = f.w / 2, hh = f.h / 2;
    const P = (u, v) => [f.x + u * c - v * s, f.y + u * s + v * c];
    const corners = [P(-hw, -hh), P(hw, -hh), P(hw, hh), P(-hw, hh)];
    for (let e = 0; e < 4; e++) {
      if (rnd(0, 1) > H.field) continue;
      const [ax, ay] = corners[e], [bx, by] = corners[(e + 1) % 4], n = Math.ceil(Math.hypot(bx - ax, by - ay) / STEP);
      const nx = -(by - ay) / (n * STEP), ny = (bx - ax) / (n * STEP);
      const path = Array.from({ length: n + 1 }, (_, i) => { const j = rnd(-5, 5); return [ax + (bx - ax) * i / n + nx * j, ay + (by - ay) * i / n + ny * j]; });
      lay(path, H.off - 6);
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
function makeHedgeCover(hedges, MAP) {
  const H = hedgeOf(MAP);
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
  return { list: hedges, near, HIDE: H.HIDE, W: H.w };
}

const api = { HEDGE, makeCountryside, makeHedgeCover };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.ZCOUNTRY = api;
})(typeof self !== 'undefined' ? self : this);
