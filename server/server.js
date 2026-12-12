/* ZITADELLE — HTTP + WebSocket server. Run with: npm start */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');
// vehicle lists and timing don't depend on the map, so these come from the first load and never change
const { TICK_RATE, SNAP_RATE, CLASS_IDS } = require('../shared/shared.js');
const { checkMap } = require('../shared/mapcheck.js');
const { COMPONENT_IDS } = require('../shared/armor.js');
const { createAuth, authConfig } = require('./auth.js');

const ROOT = path.join(__dirname, '..');
if (fs.existsSync(path.join(ROOT, '.env'))) process.loadEnvFile(path.join(ROOT, '.env'));   // what's already set wins
const PORT = Number(process.env.PORT) || 3000;
const DEV = process.env.ZITADELLE_DEV === '1';

// ---------- accounts ----------
// Off (everyone's a guest, no database) unless Auth0 is set up: see server/auth.js
const AUTH = authConfig(process.env, PORT);
const accounts = AUTH && require('./accounts.js').openAccounts(process.env.ZITADELLE_DB || path.join(ROOT, 'data/zitadelle.db'));
const auth = createAuth(AUTH, accounts);
// battle score is account XP, counted here so the page can't make it up (the test range doesn't count)
const onAward = (client, n) => { if (client.account) accounts.addXp(client.account, n); };

// Only these files are served — no directory traversal possible.
const FILES = {
  // the landing page (public/landing.html) is hidden for now; '/' goes straight to the game
  '/':           ['public/index.html', 'text/html; charset=utf-8'],
  '/play':       ['public/index.html', 'text/html; charset=utf-8'],
  '/index.html': ['public/index.html', 'text/html; charset=utf-8'],
  // the pages under the top bar (public/pages.js): the same page, opened on that one
  '/progression': ['public/index.html', 'text/html; charset=utf-8'],
  '/nations':    ['public/index.html', 'text/html; charset=utf-8'],
  '/devlog':     ['public/index.html', 'text/html; charset=utf-8'],
  '/style.css':  ['public/style.css', 'text/css; charset=utf-8'],
  '/client.js':  ['public/client.js', 'application/javascript; charset=utf-8'],
  '/homedata.js': ['public/homedata.js', 'application/javascript; charset=utf-8'],
  '/account.js': ['public/account.js', 'application/javascript; charset=utf-8'],
  '/pages.js':  ['public/pages.js', 'application/javascript; charset=utf-8'],
  '/social.js':  ['public/social.js', 'application/javascript; charset=utf-8'],
  '/techtree.js': ['public/techtree.js', 'application/javascript; charset=utf-8'],
  '/vehicleart.js': ['public/vehicleart.js', 'application/javascript; charset=utf-8'],
  '/europe.js':  ['public/europe.js', 'application/javascript; charset=utf-8'],
  '/regions.js': ['public/regions.js', 'application/javascript; charset=utf-8'],
  '/shared.js':  ['shared/shared.js', 'application/javascript; charset=utf-8'],
  '/armor.js':   ['shared/armor.js', 'application/javascript; charset=utf-8'],
  '/traits.js':  ['shared/traits.js', 'application/javascript; charset=utf-8'],
  '/awards.js':  ['shared/awards.js', 'application/javascript; charset=utf-8'],
  '/conditions.js': ['shared/conditions.js', 'application/javascript; charset=utf-8'],
  '/support.js': ['shared/support.js', 'application/javascript; charset=utf-8'],
  '/command.js': ['shared/command.js', 'application/javascript; charset=utf-8'],
  '/platoons.js':  ['shared/platoons.js', 'application/javascript; charset=utf-8'],
  '/water.js':   ['shared/water.js', 'application/javascript; charset=utf-8'],
  // the map editor: the generator and checks run in the page for its live preview
  '/editor':     ['public/editor.html', 'text/html; charset=utf-8'],
  '/editor.js':  ['public/editor.js', 'application/javascript; charset=utf-8'],
  '/mapgen.js':  ['shared/mapgen.js', 'application/javascript; charset=utf-8'],
  '/mapcheck.js': ['shared/mapcheck.js', 'application/javascript; charset=utf-8'],
  '/forest.js':  ['shared/forest.js', 'application/javascript; charset=utf-8'],
  '/countryside.js': ['shared/countryside.js', 'application/javascript; charset=utf-8'],
  '/operations.js': ['shared/operations.js', 'application/javascript; charset=utf-8'],
  '/fronts.js':  ['shared/fronts.js', 'application/javascript; charset=utf-8'],
};

// ---------- test range ----------
// The test range (a map with mode: 'range', shared/maps/range.js) runs all the time beside the battle, as a game of
// its own: the same page at /range/ (its files resolve under /range/, so its /range/map.js is the range's map and
// its WebSocket connects to /range). It never changes map. It only runs while someone is connected to it.
const RANGE_PREFIX = '/range';
let RANGE = null;   // { id, script, game }
// The season a map is loaded in (shared/conditions.js SEASONS): the front's and the map's odds, or ZITADELLE_SEASON
// (testing); the test range is always summer. Picked once per load: the page bakes its colours into the scenery.
function pickSeasonFor(MAP) {
  const COND = require('../shared/conditions.js'), forced = process.env.ZITADELLE_SEASON;
  if (MAP.mode === 'range') return 'summer';
  if (forced && COND.SEASONS[forced]) return forced;
  const front = (require('../shared/fronts.js').FRONTS.find(f => f.id === MAP.front) || {}).conditions || {};
  return COND.pickSeason(Object.assign({}, front.season, (MAP.conditions || {}).season));
}
function mapScript(MAPS, MAP, MAP_ID, MAP_SIG, MAP_BUILT, rot, op) {
  // /map.js: the map definition file as written, plus the finished layout. Coordinates are rounded to a
  // hundredth for size; the page only draws them, the server keeps full precision for collisions.
  const src = fs.readFileSync(path.join(ROOT, 'shared/maps', MAPS[MAP_ID].file), 'utf8');
  const built = JSON.stringify(MAP_BUILT, (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 100) / 100 : v));
  return `${src}
self.ZITADELLE_MAP = ${JSON.stringify(MAP_ID)};
self.ZSIDES = ${JSON.stringify(MAP.swapped ? 'swap' : null)};
self.ZMAP_SIG = ${JSON.stringify(MAP_SIG)};
self.ZMAP_BUILT = ${built};
self.ZFRONT = ${JSON.stringify(MAP.front || null)};
self.ZOP = ${JSON.stringify(op || null)};
self.ZSEASON = ${JSON.stringify(pickSeasonFor(MAP))};
self.ZROTATION = ${JSON.stringify(rot.map(id => ({ id, name: MAPS[id].name || id })))};
self.ZFRONT_MAPS = ${JSON.stringify(Object.values(MAPS).reduce((o, m) => { if (m.front && m.enabled !== false) (o[m.front] = o[m.front] || []).push(m.name || m.id); return o; }, {}))};
`;
}
// a fresh copy of shared.js and game.js for one map (both build the map into constants when they load)
function freshLoad(id) {
  for (const k of Object.keys(require.cache)) if (k.startsWith(SHARED_DIR) || k === GAME_FILE) delete require.cache[k];
  const was = process.env.ZITADELLE_MAP;
  if (id) process.env.ZITADELLE_MAP = id;
  const maps = require('../shared/maps'), Z = require('../shared/shared.js'), gameMod = require('./game.js');
  return { maps, Z, gameMod, restore: () => { if (was === undefined) delete process.env.ZITADELLE_MAP; else process.env.ZITADELLE_MAP = was; } };
}
function loadRange() {
  const probe = require('../shared/maps');
  const id = Object.keys(probe).find(k => probe[k].mode === 'range');
  if (!id) return;
  const { maps, Z, gameMod, restore } = freshLoad(id);
  restore();
  RANGE = { id, sig: Z.MAP_SIG, script: mapScript(maps, Z.MAP, Z.MAP_ID, Z.MAP_SIG, Z.MAP_BUILT, [id]), game: gameMod.createGame({ dev: DEV }) };
}

// ---------- map rotation ----------
// shared.js builds the map into constants when it loads (and game.js reads them), so changing map means loading
// both again: drop them, and every map file, from Node's module cache, set ZITADELLE_MAP and require them afresh.
// The battle in progress runs to its end on the old map; the new one starts when the break between battles ends.
let MAPS, MAP, MAP_ID, MAP_SIG, MAP_BUILT, MAP_SCRIPT, game;
const SHARED_DIR = path.join(ROOT, 'shared') + path.sep, GAME_FILE = path.join(__dirname, 'game.js');
// swap: fight it the other way round (a map with swapSides: shared.js); left out, as ZITADELLE_SIDES says
// lines: the attack lines open in it (left out: the map's own choice)
function loadMap(id, swap, cond, lines) {
  for (const k of Object.keys(require.cache)) if (k.startsWith(SHARED_DIR) || k === GAME_FILE) delete require.cache[k];
  if (id) process.env.ZITADELLE_MAP = id;
  if (swap != null) process.env.ZITADELLE_SIDES = swap ? 'swap' : '';
  MAPS = require('../shared/maps');                       // re-read too, so a map added since startup joins the rotation
  ({ MAP, MAP_ID, MAP_SIG, MAP_BUILT } = require('../shared/shared.js'));
  // the operation's battle is part of the fingerprint: the next town may be on the same map, and pages have to reload then too
  if (campaign) MAP_SIG += ':' + (++battleNo);
  MAP_SCRIPT = mapScript(MAPS, MAP, MAP_ID, MAP_SIG, MAP_BUILT, rotation(), campaign && Object.assign(campaign.state(), onOp ? {} : { battle: null }));
  game = require('./game.js').createGame({ dev: DEV, cond, lines, onAward, pickNext: pickNextMap, chooseNext, onSwitch: id => { pendingMap = id; } });
  // anything wrong with the map's layout (the editor at /editor shows the same checks while you design)
  for (const it of checkMap(MAP, MAP_BUILT)) console.log(`  map ${it.level}: ${it.msg}`);
}
// the operations' webs of towns have to fit the maps' attack lines
for (const e of require('../shared/operations.js').checkOperations(require('../shared/maps'))) console.warn('operations.js: ' + e);
// The front's operation, if it has one the server can run (server/campaign.js): it decides every battle's town, and so
// its map, which side attacks and the lines open. onOp: is this battle part of it? (Not one /next or /map asked for,
// nor a start on a map no town of the front line uses: those change nothing, and the operation goes on after them.)
let campaign = null, onOp = false, nextOnOp = false, battleNo = Date.now() % 1e6;
// The server runs one front (shared/fronts.js): the one the map it started on belongs to. Its rotation is every
// map in shared/maps/ with that front. A map with no front (one still being made in the editor, say) can be
// started with ZITADELLE_MAP and just plays again and again.
// (a map with enabled: false is left out of every rotation; it can still be started with ZITADELLE_MAP)
const rotation = () => (MAP.front ? Object.keys(MAPS).filter(id => MAPS[id].front === MAP.front && (MAPS[id].enabled !== false || id === MAP_ID)) : [MAP_ID]);
// the next battle's map, given who won this one (left out: /next or /map changing their mind in the break). Without an
// operation: another map of the front at random; with nothing else to pick, the same map again. Battle
// by battle the sides take turns attacking (on maps that can be fought either way round: swapSides): whichever way
// round this one is, the next is the other.
let nextSwap = false, forcedNext = null, nextCond = null;   // nextCond: the next battle's time and weather, if /map or /next set them
function pickNextMap(winner) {
  if (campaign && winner && onOp && campaign.advance(winner)) console.log(`Operation won by ${winner}`);
  nextOnOp = !!campaign && !forcedNext;
  if (nextOnOp) {
    const b = campaign.battle;
    nextSwap = b.swap; nextCond = null;
    return { id: b.map, name: `${b.name} (${MAPS[b.map].name})`, reload: true };
  }
  const ids = rotation().filter(id => id !== MAP_ID);
  const id = forcedNext ? forcedNext.id : ids.length ? ids[Math.floor(Math.random() * ids.length)] : MAP_ID;
  nextSwap = !!MAPS[id].swapSides && (forcedNext && forcedNext.swap != null ? forcedNext.swap : !MAP.swapped);
  nextCond = (forcedNext && forcedNext.cond) || null;
  forcedNext = null;
  return { id, name: MAPS[id].name || id, reload: !!campaign || nextSwap !== !!MAP.swapped, cond: nextCond };
}
// the test command /next (or /map): the next battle on this map (an id or a name), and which way round (swap: true /
// false; null: as the rotation would have it), and its conditions (cond: { t: time, w: weather }, either optional;
// null: at random). Returns { name } or { error }.
function chooseNext(want, swap, cond) {
  const w = String(want).toLowerCase(), id = Object.keys(MAPS).find(k => k === w || (MAPS[k].name || '').toLowerCase() === w);
  if (!id || MAPS[id].mode === 'range') return { error: `No map "${want}". Maps: ${Object.keys(MAPS).filter(k => MAPS[k].mode !== 'range').join(', ')}` };
  if (swap && !MAPS[id].swapSides) return { error: `${MAPS[id].name || id} can't be fought the other way round.` };
  forcedNext = { id, swap, cond: cond || null };
  const when = cond ? [cond.t, cond.w].filter(Boolean).join(', ') : '';
  return { name: (MAPS[id].name || id) + (swap ? ' (sides swapped)' : swap === false ? ' (usual sides)' : '') + (when ? ` (${when})` : '') };
}
// Switch between ticks, never inside one. Every connected page is told and reloads to fetch the new map
// (its map is fixed when it loads too); players in the battle rejoin straight onto the deploy map.
let pendingMap = null;
function switchMap(id) {
  const next = MAPS[id] ? MAPS[id].name : id;
  console.log(`Next battle: ${next}`);
  for (const ws of wss.clients) {
    const c = clientOf.get(ws);
    if (c && RANGE && c.game === RANGE.game) continue;      // the range carries on
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'map', id, name: next }));
    ws.close(4000, 'map change');
  }
  onOp = nextOnOp;
  loadMap(id, nextSwap, nextCond, onOp ? Object.keys(campaign.battle.lines) : null);
}
loadRange();
// a plain start (no ZITADELLE_MAP, or one that doesn't exist) opens the default map's front: its operation, or without
// one, one of its maps at random. Started on a map, the operation opens at a town fought over on it, if there is one
(() => {
  const maps = require('../shared/maps'), { DEFAULT_MAP, sideOf } = require('../shared/shared.js'), { OPERATIONS, playable } = require('../shared/operations.js');
  const asked = maps[process.env.ZITADELLE_MAP] ? process.env.ZITADELLE_MAP : null, home = maps[asked || DEFAULT_MAP];
  const ops = home && home.front ? OPERATIONS.filter(o => o.front === home.front && playable(o)) : [];
  if (ops.length) {
    campaign = require('./campaign.js').createCampaign(ops, maps, sideOf);
    onOp = !asked || (!process.env.ZITADELLE_SIDES && campaign.startOn(asked));
    const b = campaign.battle;
    return onOp ? loadMap(b.map, b.swap, null, Object.keys(b.lines)) : loadMap();
  }
  if (maps[process.env.ZITADELLE_MAP] || !maps[DEFAULT_MAP]) return loadMap();
  const front = maps[DEFAULT_MAP].front, ids = Object.keys(maps).filter(id => front && maps[id].front === front && maps[id].enabled !== false);
  loadMap(ids.length ? ids[Math.floor(Math.random() * ids.length)] : DEFAULT_MAP);
})();

// Music in public/music/. Each slot lists one or more file names there (the client picks one at random);
// only these files are ever served. A song can be { file, gain } instead of a name: gain scales its volume
// (1 normal, 2 twice as loud), for a recording that is quieter or louder than the rest.
const MUSIC = {
  'intro-de':   ['wacht_am_rhein_intro.mp3'],
  'victory-de': ['erika.mp3'],
  'intro-su':   ['lets_go_intro.mp3'],
  'victory-su': ['invincible_and_legendary.mp3'],
  'intro-us':   [{ file: 'trimmed_stars_forever.mp3', gain: 2 }],
  'victory-us': ['over_there.mp3'],
};
const MUSIC_TYPES = { mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4' };
// /music/<slot>/<n> -> [file, content type]
function musicFile(url) {
  const m = /^\/music\/([a-z]+-[a-z]+)\/(\d+)$/.exec(url);
  const song = m && MUSIC[m[1]] && MUSIC[m[1]][+m[2]], name = song && (song.file || song);
  if (!name) return null;
  const ext = name.split('.').pop().toLowerCase();
  return MUSIC_TYPES[ext] ? ['public/music/' + name, MUSIC_TYPES[ext]] : null;
}
// which files are present per slot, e.g. { 'intro-de': ['music/intro-de/0', { u: 'music/intro-de/1', g: 2 }], ... }
// (a song with a gain other than 1 comes as { u, g }; the client asks once)
function musicList() {
  const out = {};
  for (const key in MUSIC) {
    const urls = MUSIC[key].map((song, i) => ({ u: `/music/${key}/${i}`, g: song.gain || 1 }))
      .filter(({ u }) => { const f = musicFile(u); return f && fs.existsSync(path.join(ROOT, f[0])); })
      .map(({ u, g }) => (g === 1 ? u.slice(1) : { u: u.slice(1), g }));
    if (urls.length) out[key] = urls;
  }
  return out;
}

const server = http.createServer((req, res) => {
  let url = req.url.split('?')[0];
  if (auth.handle(req, res, url)) return;
  // the test range: /range/... is the same site, with the range's map
  const onRange = !!RANGE && (url === RANGE_PREFIX || url.startsWith(RANGE_PREFIX + '/'));
  if (url === RANGE_PREFIX && RANGE) { res.writeHead(302, { Location: RANGE_PREFIX + '/' }); res.end(); return; }
  if (onRange) url = url.slice(RANGE_PREFIX.length) || '/';
  if (onRange && url === '/map.js' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(RANGE.script);
    return;
  }
  if (url === '/music.json' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(musicList()));
    return;
  }
  // the map in play, for browsers: its definition, which map it is, and the layout this server built from it
  // (shared.js reads ZITADELLE_MAP, ZMAPS, ZMAP_BUILT and ZMAP_SIG)
  if (url === '/map.js' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(MAP_SCRIPT);
    return;
  }
  // every map definition in shared/maps/, for the editor to start from
  if (url === '/maps.json' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(Object.fromEntries(Object.entries(MAPS).map(([id, d]) => { const { file, ...rest } = d; return [id, rest]; }))));
    return;
  }
  // live state of each running battle, keyed by map id, for the theatre map
  if (url === '/battles.json' && req.method === 'GET') {
    const st = game.stats();
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify({ [MAP_ID]: { humans: st.humans, tanks: st.tanks, phase: game.phase } }));
    return;
  }
  const f = FILES[url] || musicFile(url);
  if (!f || req.method !== 'GET') { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
  fs.readFile(path.join(ROOT, f[0]), (err, data) => {
    if (err) { res.writeHead(err.code === 'ENOENT' ? 404 : 500); res.end(err.code === 'ENOENT' ? 'Not found' : 'Server error'); return; }
    res.writeHead(200, { 'Content-Type': f[1], 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// snapshots are repetitive JSON, so they're compressed (browsers all support it); level 3 is cheap on the CPU, and
// small messages (pongs, inputs) aren't worth it
const wss = new WebSocketServer({ server, maxPayload: 4 * 1024, perMessageDeflate: { zlibDeflateOptions: { level: 3 }, threshold: 256 } });
const clientOf = new WeakMap(); // ws -> client record

wss.on('connection', (ws, req) => {
  // the game it joined (the range, or the battle: after a map change that one is gone)
  const g = RANGE && (req.url || '').startsWith(RANGE_PREFIX) ? RANGE.game : game;
  const client = { ws, msgs: 0, game: g, account: auth.accountOf(req) };
  clientOf.set(ws, client);
  g.addClient(client);
  // roster: vehicles and components go over the wire by index, so the client checks it has the same lists in
  // the same order (a page left open across an update would otherwise show the wrong vehicles or components)
  ws.send(JSON.stringify({ t: 'welcome', dev: DEV, tickRate: TICK_RATE, snapRate: SNAP_RATE, roster: CLASS_IDS.join(',') + '|' + COMPONENT_IDS.join(','), mapSig: g === game ? MAP_SIG : RANGE.sig }));

  ws.on('message', data => {
    if (++client.msgs > 120) return; // crude flood guard: max ~120 msgs per second
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (m && m.t === 'ping') { ws.send(JSON.stringify({ t: 'pong', c: m.c })); return; }
    if (client.game === game || (RANGE && client.game === RANGE.game)) client.game.handle(client, m);
  });
  ws.on('close', () => client.game.removeClient(client));
  ws.on('error', () => {});
});

// ---------- fixed-timestep loop ----------
const DT = 1 / TICK_RATE;
const TICKS_PER_SNAP = Math.round(TICK_RATE / SNAP_RATE);
const BOARD_EVERY = 15; // leaderboard every 15 snapshots (~0.5 s)
let last = process.hrtime.bigint();
let acc = 0, tick = 0, snaps = 0;

setInterval(() => {
  const now = process.hrtime.bigint();
  acc = Math.min(acc + Number(now - last) / 1e9, 0.25);
  last = now;
  while (acc >= DT) {
    game.step(DT);
    if (RANGE && RANGE.game.stats().clients) RANGE.game.step(DT);   // the range only runs while someone's there
    acc -= DT;
    if (pendingMap) { const id = pendingMap; pendingMap = null; switchMap(id); continue; }
    if (++tick % TICKS_PER_SNAP === 0) broadcast();
  }
}, 4);

function broadcast() {
  const board = ++snaps % BOARD_EVERY === 1;
  for (const ws of wss.clients) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    const client = clientOf.get(ws);
    if (!client || (client.game !== game && !(RANGE && client.game === RANGE.game))) continue;
    if (ws.bufferedAmount > 512 * 1024) continue; // slow connection: skip a frame rather than queue forever
    ws.send(JSON.stringify(client.game.snapshotFor(client, board)));
  }
  game.endSnapshotRound();
  if (RANGE) RANGE.game.endSnapshotRound();
}

setInterval(() => { for (const ws of wss.clients) { const c = clientOf.get(ws); if (c) c.msgs = 0; } }, 1000);

// write the XP earned this second, and tell those players their new total
if (accounts) {
  setInterval(() => {
    const changed = new Set(accounts.flush());
    if (!changed.size) return;
    for (const ws of wss.clients) {
      const c = clientOf.get(ws);
      if (c && changed.has(c.account) && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'xp', xp: accounts.get(c.account).xp }));
    }
  }, 1000);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { accounts.close(); process.exit(0); });
}

server.listen(PORT, () => {
  console.log(`Zitadelle server running — open http://localhost:${PORT}  (map: ${MAP.name}${DEV ? ', dev mode' : ''}, accounts ${AUTH ? 'on' : 'off'})`);
});
