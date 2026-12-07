/* ZITADELLE — platoons (shared/platoons.js): who is in which platoon, its leader, its orders and its strike requests.
   The game owns the vehicles; this only groups them. It tells the game's bots where their platoon wants them
   (goal, spawnNear) and builds each player's view of their platoon for the snapshot.

   env: { tanks: the game's vehicle list (read only), now(): game time, playing(): a battle is on, points: the
   capture points, commander(team): the side's commander or null, say(tank, text, dur): a message to a player,
   attackLines(team): the lines that side attacks down now (none: it's defending), lineNations(line): the nations
   that attack down a line, groupOf(team, nation): which group of nations that side's nation fights down the lines
   with (Elbe: the Anglo-Americans or the Soviets; the same for everyone where a side's nations all fight together) } */
'use strict';
const SQ = require('../shared/platoons.js');

function createPlatoons(env) {
  const S = SQ.PLATOONS, ON = S.enabled;
  const platoons = [];          // { id, team, name, members: [Tank] (in joining order), leader, order, reqAt, line }
  const requests = [];        // strike requests: { id, team, sq, by, x, y, until }
  let nextId = 1, reformAt = 0;
  const r1 = v => Math.round(v * 10) / 10;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const humansOf = sq => sq.members.filter(t => !t.isBot);
  const nationOf = t => (t.cls ? t.cls.faction : t.nation) || 'de';

  // ---------- membership ----------
  function make(team, founder) {
    const taken = new Set(platoons.filter(q => q.team === team).map(q => q.name));
    const sq = { id: nextId++, team, name: SQ.platoonName(nationOf(founder), taken), members: [], leader: null, order: null, reqAt: -99, line: null };
    platoons.push(sq);
    return sq;
  }
  function leave(t) {
    const sq = t.platoon;
    t.platoon = null;
    if (!sq) return;
    const i = sq.members.indexOf(t);
    if (i >= 0) sq.members.splice(i, 1);
    if (!sq.members.length) {
      platoons.splice(platoons.indexOf(sq), 1);
      for (let j = requests.length - 1; j >= 0; j--) if (requests[j].sq === sq) requests.splice(j, 1);
    } else pickLeader(sq);
  }
  function add(t, sq) {
    if (t.platoon === sq) return;
    leave(t);
    sq.members.push(t); t.platoon = sq;
    pickLeader(sq);
  }
  // The leader: whoever leads now, as long as they're a player or the platoon has none; otherwise its first player
  // who hasn't stepped down (or any of its players), else its first bot. A platoon passing to a bot loses its orders.
  function pickLeader(sq) {
    const L = sq.leader, humans = humansOf(sq);
    if (L && sq.members.includes(L) && (!L.isBot || !humans.length)) return;
    const next = humans.find(h => !h.noLead) || humans[0] || sq.members[0] || null;
    sq.leader = next;
    if (next && next.isBot) sq.order = null;
    if (next && !next.isBot && sq.members.length > 1) env.say(next, `You lead platoon ${sq.name}`, 2.5);
  }
  const room = sq => sq.members.length < S.size;
  // With attack lines, a platoon keeps to one group of nations (its leader's), so all of it can fight down its
  // line: a bot only joins, fills or merges into a platoon of its own group
  const groupOf = t => (S.lines ? env.groupOf(t.team, nationOf(t)) : 0);
  const fits = (t, sq) => { const L = sq.leader || sq.members[0]; return !L || groupOf(t) === groupOf(L); };
  // a vehicle new to its side: a player joins the platoon with the most players that has room, else a platoon of
  // bots (and leads it), else a platoon of their own; a bot joins a player's platoon with room, else a bot platoon
  function assign(t) {
    const mine = platoons.filter(q => q.team === t.team && room(q) && fits(t, q));
    const withHumans = mine.filter(q => humansOf(q).length).sort((a, b) => humansOf(b).length - humansOf(a).length);
    const botsOnly = mine.filter(q => !humansOf(q).length).sort((a, b) => b.members.length - a.members.length);
    const sq = t.isBot ? withHumans[0] || botsOnly[0] : withHumans[0] || botsOnly[0];
    add(t, sq || make(t.team, t));
  }
  // a player asks to join a platoon: a full one makes room by moving one of its bots (the furthest from its leader)
  // to another platoon
  function join(t, sq) {
    if (!sq || sq.team !== t.team) return 'No such platoon';
    if (sq === t.platoon) return `Already in platoon ${sq.name}`;
    if (!room(sq)) {
      const bots = sq.members.filter(m => m.isBot);
      if (!bots.length) return `Platoon ${sq.name} is full`;
      const L = sq.leader || t, out = bots.reduce((a, b) => (dist(b, L) > dist(a, L) ? b : a));
      const can = q => q !== sq && q.team === sq.team && (room(q) || q === t.platoon);   // (a swap, when it's yours)
      const to = platoons.find(q => can(q) && fits(out, q)) || platoons.find(can);
      add(out, to || make(sq.team, out));
    }
    t.noLead = false;
    add(t, sq);
    env.say(t, `Joined platoon ${sq.name}`, 2);
    for (const m of sq.members) if (m !== t && !m.isBot) env.say(m, `${t.name} joined the platoon`, 2);
    return null;
  }
  // Tidy up: bots in a platoon of another group of nations (one that changed nation, or a platoon a player of another
  // group took over) move to one of their own, swapping with a misplaced bot there if it's full, else start one;
  // players' platoons take bots out of bot platoons to fill up (the nearest to the leader first); and bot platoons
  // that have shrunk merge, so a side ends up with full platoons.
  function reform() {
    for (const team of ['axis', 'allies']) {
      const side = () => platoons.filter(q => q.team === team);
      for (const q of side()) for (const m of q.members.slice()) {
        if (!m.isBot || m === q.leader || fits(m, q) || m.platoon !== q) continue;
        const own = side().filter(Q => Q !== q && fits(m, Q));
        const open = own.find(room);
        if (open) { add(m, open); continue; }
        let swap = null;
        for (const Q of own) { swap = Q.members.find(c => c.isBot && c !== Q.leader && !fits(c, Q) && fits(c, q)); if (swap) break; }
        if (swap) { const Q = swap.platoon; add(swap, q); add(m, Q); } else add(m, make(team, m));
      }
      const botSq = () => side().filter(q => !humansOf(q).length);
      for (const q of side().filter(q => humansOf(q).length)) {
        while (room(q)) {
          const pool = botSq().flatMap(b => b.members).filter(b => fits(b, q));
          if (!pool.length) break;
          const L = q.leader;
          add(pool.reduce((a, b) => (dist(b, L) < dist(a, L) ? b : a)), q);
        }
      }
      const bs = botSq().sort((a, b) => a.members.length - b.members.length);
      for (let i = 0; i < bs.length; i++) {
        const small = bs[i];
        if (!platoons.includes(small)) continue;
        const into = bs.find(b => b !== small && platoons.includes(b) && b.members.length + small.members.length <= S.size && fits(small.leader || small.members[0], b));
        if (into) for (const m of small.members.slice()) add(m, into);
      }
    }
  }
  function update() {
    if (!ON) return;
    const now = env.now(), live = new Set(env.tanks);
    // anyone gone from the game, or now on the other side, leaves; anyone without a platoon gets one
    for (const sq of platoons.slice()) for (const m of sq.members.slice()) if (!live.has(m) || m.team !== sq.team) leave(m);
    for (const t of env.tanks) if (!t.dummy && !t.platoon) assign(t);
    if (now >= reformAt) { reformAt = now + S.reform; reform(); }
    assignLines();
    for (const sq of platoons) if (sq.order && now > sq.order.until) sq.order = null;
    for (let i = requests.length - 1; i >= 0; i--) {
      const q = requests[i], c = env.commander(q.team);
      if (now > q.until || !c) requests.splice(i, 1);
    }
  }
  // ---------- attack lines (PLATOONS.lines) ----------
  // Each attacking platoon without a live line gets one: of the lines its leader's nation attacks down (any, if
  // none), the one with the fewest vehicles in platoons on it. Defenders' platoons have none.
  function assignLines() {
    for (const team of ['axis', 'allies']) {
      const lines = S.lines ? env.attackLines(team) : [], side = platoons.filter(q => q.team === team);
      for (const sq of side) {
        if (!lines.length) { sq.line = null; continue; }
        const had = sq.line, nat = sq.leader ? nationOf(sq.leader) : null;
        const fits = lines.filter(L => (env.lineNations(L) || []).includes(nat));
        // (kept while it's open and its leader's nation fights down it: a new leader of another nation moves it)
        if (lines.includes(had) && (!fits.length || fits.includes(had))) continue;
        const load = L => side.filter(q => q !== sq && q.line === L).reduce((n, q) => n + q.members.length, 0);
        sq.line = (fits.length ? fits : lines).slice().sort((a, b) => load(a) - load(b))[0];
        const why = !had ? `Platoon ${sq.name}: attack down line ${sq.line}` : lines.includes(had) ? `Platoon ${sq.name} moves to line ${sq.line}` : `Line ${had} is gone: platoon ${sq.name} goes to line ${sq.line}`;
        for (const m of humansOf(sq)) env.say(m, why, 3);
      }
    }
  }
  // a player leading a platoon moves it to another line
  function setLine(t, L) {
    const sq = t.platoon;
    if (!sq || sq.leader !== t) return 'Only the platoon leader picks its line';
    if (!sq.line) return 'Your side is defending: there are no lines to pick';
    const open = env.attackLines(t.team), nat = nationOf(t), fits = open.filter(l => (env.lineNations(l) || []).includes(nat));
    if (!open.includes(L)) return `Line ${L} isn't open`;
    if (fits.length && !fits.includes(L)) return `Line ${L} is fought by other nations`;
    if (sq.line === L) return null;
    sq.line = L;
    for (const m of humansOf(sq)) env.say(m, m === t ? `Platoon ${sq.name} to line ${L}` : `${t.name}: platoon to line ${L}`, 2.5);
    return null;
  }
  // the line t's platoon attacks down (null: none)
  const lineOf = t => (ON && t.platoon ? t.platoon.line : null);
  // a new battle: orders and requests are dropped (the platoons themselves stay)
  function reset() {
    for (const sq of platoons) { sq.order = null; sq.reqAt = -99; sq.line = null; }   // (lines are dealt again)
    requests.length = 0;
  }

  // ---------- orders and requests (from a player leading a platoon) ----------
  const ORDER_IDS = SQ.orderIds();
  let orderN = 1;
  function order(t, k, x, y) {
    const sq = t.platoon, O = SQ.ORDERS[k];
    if (!ON || !sq) return 'Not in a platoon';
    if (sq.leader !== t) return 'Only the platoon leader gives orders';
    if (!env.playing()) return 'Only during a battle';
    if (k === 'clear') {
      if (!sq.order) return 'No order to clear';
      sq.order = null;
      for (const m of sq.members) if (!m.isBot) env.say(m, m === t ? 'Order cleared' : `${t.name}: order cleared`, 1.8);
      return null;
    }
    if (!O) return 'No such order';
    if (O.request) return request(t, x, y);
    // on a capture point: the whole point
    const p = env.points.find(q => Math.hypot(q.x - x, q.y - y) < q.r);
    sq.order = p ? { n: orderN++, k, x: p.x, y: p.y, r: p.r, pt: p.i, hold: O.hold, until: env.now() + O.life }
      : { n: orderN++, k, x, y, r: O.radius, pt: -1, hold: O.hold, until: env.now() + O.life };
    const where = p ? ` ${p.id}` : '';
    for (const m of sq.members) if (!m.isBot) env.say(m, m === t ? `${O.name}${where} ordered` : `${t.name}: ${O.name.toLowerCase()}${where}`, 2);
    return null;
  }
  function request(t, x, y) {
    const sq = t.platoon, R = SQ.REQUEST, now = env.now(), c = env.commander(t.team);
    if (!c) return 'Your side has no commander';
    if (c === t) return 'You are the commander: order it yourself';
    if (now < sq.reqAt + R.cooldown) return `You can ask again in ${Math.ceil(sq.reqAt + R.cooldown - now)} s`;
    sq.reqAt = now;
    for (let i = requests.length - 1; i >= 0; i--) if (requests[i].sq === sq) requests.splice(i, 1);   // one each
    requests.push({ id: orderN++, team: t.team, sq, by: t.name, x, y, until: now + R.life });
    env.say(c, `Platoon ${sq.name} requests a strike`, 2.5);
    for (const m of sq.members) if (!m.isBot) env.say(m, m === t ? 'Strike requested' : `${t.name} requested a strike`, 2);
    return null;
  }
  // the commander ordered a strike: the requests it answers are done, and their platoons hear it's coming
  function strikeOrdered(team, x, y, name) {
    for (let i = requests.length - 1; i >= 0; i--) {
      const q = requests[i];
      if (q.team !== team || Math.hypot(q.x - x, q.y - y) > SQ.REQUEST.answer) continue;
      requests.splice(i, 1);
      for (const m of q.sq.members) if (!m.isBot) env.say(m, `${name} on the way`, 2.5);
    }
  }
  function stepDown(t) {
    const sq = t.platoon;
    if (!sq || sq.leader !== t) return 'You are not leading a platoon';
    const next = humansOf(sq).find(h => h !== t);
    if (!next) return 'Nobody else in the platoon to lead it';
    t.noLead = true; next.noLead = false;
    sq.leader = next;
    for (const m of humansOf(sq)) env.say(m, m === next ? `You lead platoon ${sq.name}` : `${next.name} leads the platoon`, 2.5);
    return null;
  }
  // a player's commands: do = 'join' (id) | 'new' | 'stepdown' | 'order' (k, x, y)
  function handle(t, m, num) {
    if (!ON || !t) return null;
    switch (m.do) {
      case 'join': return join(t, platoons.find(q => q.id === m.id));
      case 'new': {
        if (t.platoon && t.platoon.members.length === 1) return 'You are on your own already';
        leave(t); t.noLead = false; add(t, make(t.team, t));
        env.say(t, `Formed platoon ${t.platoon.name}`, 2);
        return null;
      }
      case 'stepdown': return stepDown(t);
      case 'line': return setLine(t, String(m.line));
      case 'order': return order(t, String(m.k), num(m.x), num(m.y));
    }
    return null;
  }

  // ---------- what bots do about it ----------
  // Where t's platoon wants it: null (nothing: it plays on its own), { obj } (fight for that capture point, as the
  // bot leader does), or an area { x, y: its own station in it, cx, cy, r, obj, hold }.
  function goal(t) {
    const sq = ON && t.platoon;
    if (!sq) return null;
    const L = sq.leader, mates = sq.members.filter(m => m !== L), i = Math.max(0, mates.indexOf(t));
    if (sq.order) {
      // stations spread round the area, a little in from its edge
      const o = sq.order, n = Math.max(1, mates.length + 1), a = (i / n) * Math.PI * 2 + o.n, rr = o.r * (mates.length ? 0.45 : 0);
      return { x: o.x + Math.cos(a) * rr, y: o.y + Math.sin(a) * rr, cx: o.x, cy: o.y, r: o.r, obj: o.pt, hold: o.hold };
    }
    if (!L || L === t || !L.alive) return null;
    if (!L.isBot) {
      // with no order, a player's bots keep station behind them in a wedge, out to either side in turn
      const row = Math.floor(i / 2) + 1, side = i % 2 ? 1 : -1, h = L.hullA;
      const bx = -Math.cos(h) * S.follow * row, by = -Math.sin(h) * S.follow * row;
      const sx = -Math.sin(h) * S.spacing * side * row, sy = Math.cos(h) * S.spacing * side * row;
      return { x: L.x + bx + sx, y: L.y + by + sy, cx: L.x, cy: L.y, r: S.follow * 2, obj: -1, hold: false };
    }
    // a platoon of bots: the leader's objective, closing up on it first when straggling
    if (!L.ai || L.ai.obj == null || L.ai.obj < 0) return null;
    if (!L.ai.retreat && dist(t, L) > S.straggle) return { x: L.x, y: L.y, cx: L.x, cy: L.y, r: S.straggle * 0.6, obj: L.ai.obj, hold: false };
    return { obj: L.ai.obj };
  }
  // where a bot redeploying should come in closest to: its platoon's order, or its leader
  function spawnNear(t) {
    const sq = ON && t.platoon;
    if (!sq) return null;
    if (sq.order) return { x: sq.order.x, y: sq.order.y };
    const L = sq.leader;
    return L && L !== t && L.alive ? { x: L.x, y: L.y } : null;
  }

  // ---------- what players see ----------
  // your platoon: [id, call sign, leader's id, members [[id, name, rank, nation, vehicle index (-1 none), alive,
  // bot]], order [kind index, x, y, radius, seconds left, n] or 0, seconds until you may request again, your
  // platoon's open request [x, y, seconds left] or 0, its attack line ('' none)]
  function view(t) {
    const sq = ON && t && t.platoon;
    if (!sq) return undefined;
    const now = env.now(), o = sq.order, rq = requests.find(q => q.sq === sq);
    return [sq.id, sq.name, sq.leader ? sq.leader.id : 0,
      sq.members.map(m => [m.id, m.name, m.rank, nationOf(m), m.cls ? m.cls.idx : -1, m.alive ? 1 : 0, m.isBot ? 1 : 0]),
      o ? [ORDER_IDS.indexOf(o.k), r1(o.x), r1(o.y), r1(o.r), Math.ceil(o.until - now), o.n] : 0,
      Math.max(0, Math.ceil(sq.reqAt + SQ.REQUEST.cooldown - now)),
      rq ? [r1(rq.x), r1(rq.y), Math.ceil(rq.until - now)] : 0, sq.line || ''];
  }
  // a side's platoons, for the platoon panel: [id, call sign, members, leader's name, players in it, line ('' none)],
  // and the lines it may pick from
  const sideView = team => (ON ? platoons.filter(q => q.team === team).map(q => [q.id, q.name, q.members.length, q.leader ? q.leader.name : '', humansOf(q).length, q.line || '']) : undefined);
  // the lines t's platoon may take: the open ones t's nation attacks down (all of them if none)
  const linesFor = t => { if (!ON || !S.lines) return []; const open = env.attackLines(t.team), fits = open.filter(L => (env.lineNations(L) || []).includes(nationOf(t))); return fits.length ? fits : open; };
  // the strike requests a commander sees: [id, x, y, platoon, who asked, seconds left]
  const requestsFor = team => requests.filter(q => q.team === team).map(q => [q.id, r1(q.x), r1(q.y), q.sq.name, q.by, Math.ceil(q.until - env.now())]);
  const idOf = t => (ON && t.platoon ? t.platoon.id : 0);
  const nameOf = t => (ON && t.platoon ? t.platoon.name : '');   // its call sign
  // platoon chat: the players in t's platoon
  const playersWith = t => (ON && t.platoon ? humansOf(t.platoon) : []);

  return { update, reset, handle, goal, spawnNear, strikeOrdered, view, sideView, linesFor, lineOf, requestsFor, idOf, nameOf, playersWith, leave, enabled: ON };
}

module.exports = { createPlatoons };
