/* ZITADELLE — browser client: input, interpolation, rendering, UI. The server owns the game state. */
(() => {
'use strict';
const {
  TAU, rand, pick, clamp, lerp, angDiff, lerpAngle,
  WORLD, CENTER, REARS, BUILDINGS, HAMLETS, LINES, CATS, CAT_ORDER, RESERVES,
  MAP, MAP_ID, GOALS, NPT, STREETS, PARKS, PADS, RIVER, WATER, FORESTS, WOODS, MAP_SIG, COUNTRY,
  CLASSES, CLASS_IDS, START_CLASS, OB, OB_TYPES, TEAM_IDS, KINDS, VIEW_W,
  CAP_POINTS, CAP_R, ATTACKER, DEFENDER, RANKS, RANK_SCORE,
  SIDES, SIDE_NATIONS, nationsAt, rearTeam, sideName, leadNation, classOk, startClass,
} = Z;

const INTERP_DELAY = 0.1;   // seconds behind the newest snapshot we render
const INPUT_RATE = 1 / 30;

// =====================================================================
// Helpers
// =====================================================================
const rgbCache = new Map();
function hexRgb(h) {
  let v = rgbCache.get(h);
  if (!v) { const n = parseInt(h.slice(1), 16); v = [n >> 16, (n >> 8) & 255, n & 255]; rgbCache.set(h, v); }
  return v;
}
function mix(a, b, t) {
  if (t <= 0) return a;
  const A = hexRgb(a), B = hexRgb(b);
  return `rgb(${A[0] + (B[0] - A[0]) * t | 0},${A[1] + (B[1] - A[1]) * t | 0},${A[2] + (B[2] - A[2]) * t | 0})`;
}
function fmt(n) {
  n = Math.floor(n);
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'm';
  if (n >= 1e4) return (n / 1e3).toFixed(1) + 'k';
  return String(n);
}
function rrect(c, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
function polyPath(c, pts) {
  c.beginPath();
  c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath();
}
function ngon(c, n, R, rot = 0) {
  c.beginPath();
  for (let i = 0; i < n; i++) { const a = rot + i * TAU / n; c.lineTo(Math.cos(a) * R, Math.sin(a) * R); }
  c.closePath();
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const clsByIdx = i => CLASSES[CLASS_IDS[i]];

const TEAMS = {
  de: { id: 'de', name: 'Germany', body: '#737e87', dark: '#444c52', barrel: '#5d666d', top: '#7f8a93',
        bullet: '#ece8d4', mini: '#a7b8c4', tint: 'rgba(60,74,86,0.20)', label: 'GERMANY' },
  su: { id: 'su', name: 'Soviet Union', body: '#5f7738', dark: '#374520', barrel: '#4c5f2c', top: '#6a8340',
        bullet: '#f2c95c', mini: '#9cc05a', tint: 'rgba(150,40,30,0.13)', label: 'SOVIET UNION' },
  it: { id: 'it', name: 'Italy', body: '#b39f6e', dark: '#6d5f3c', barrel: '#8f8058', top: '#bfae7c',
        bullet: '#ece2c4', mini: '#d8c48a', tint: 'rgba(150,120,60,0.15)', label: 'ITALY' },
  us: { id: 'us', name: 'United States', body: '#59613a', dark: '#353a22', barrel: '#4b5231', top: '#646d42',
        bullet: '#ece8d4', mini: '#a3b06e', tint: 'rgba(70,80,40,0.15)', label: 'UNITED STATES' },
  gb: { id: 'gb', name: 'United Kingdom', body: '#5e6446', dark: '#373b28', barrel: '#4d523a', top: '#696f4f',
        bullet: '#ece8d4', mini: '#b8bc8e', tint: 'rgba(80,80,60,0.15)', label: 'UNITED KINGDOM' },
  x: { id: 'x', bullet: '#e3e1d9', dark: '#555555' },
  wreck: { id: 'wreck', body: '#3d3832', dark: '#211e1a', barrel: '#2f2b27', top: '#46403a' },
};
// The two sides: Axis in the German colours, Allies in the Soviet ones on every map, named for this map
// ('Germany', or 'Allies' when several nations fight together). Nation entries above are for vehicles and emblems.
TEAMS.axis = Object.assign({}, TEAMS.de, { id: 'axis', name: sideName('axis'), label: sideName('axis').toUpperCase() });
TEAMS.allies = Object.assign({}, TEAMS.su, { id: 'allies', name: sideName('allies'), label: sideName('allies').toUpperCase() });
const isSide = t => t === 'axis' || t === 'allies';
const enemyOfSide = t => (t === 'axis' ? 'allies' : 'axis');
// Which nations fight on a line, when that's worth showing: only where the line has its own nations, not just
// all of its side's (Elbe: line A the US and Britain, line B the Soviet Union). Null otherwise.
const lineNations = L => {
  const ns = Z.LINE_NATIONS && Z.LINE_NATIONS[L], all = SIDE_NATIONS[ATTACKER] || [];
  return ns && ns.length && ns.join() !== all.join() ? ns : null;
};
// a row of national emblems centred on (x, y), each s across, gap apart
function drawNationRow(c, ns, x, y, s, gap = s * 1.15) {
  ns.forEach((n, i) => { c.save(); c.translate(x + (i - (ns.length - 1) / 2) * gap, y); drawFactionMark(c, n, s / 2); c.restore(); });
}
// the nation that stands for a side for you: your own vehicle's if you're on it, else the side's lead nation
const myNation = side => (you && you.team === side && clsByIdx(you.c) ? clsByIdx(you.c).faction : leadNation(side));

// =====================================================================
// Music: public/music/victory-{de,su}.mp3 and intro-{de,su}.mp3 (or .ogg/.wav/.m4a), if present
// =====================================================================
// intro songs (set false to switch them off; the files and code stay in)
const INTRO_ENABLED = true;
// all music (intro and victory songs) off for now; set true to bring it back (the files and code stay in)
const MUSIC_ENABLED = false;
// Songs fade in when they start and fade out before they end. A new song crossfades with the old one.
const Music = (() => {
  const VOL = { victory: 0.7, intro: 0.35 }, FADE_IN = 2, FADE_END = 3;   // intro sits under the battle sounds
  let files = {}, cur = null, muted = false, ducked = false;
  fetch('music.json').then(r => r.json()).then(j => { files = j || {}; }).catch(() => {});
  // ramp one track's volume to `to` over `secs`, then optionally stop it
  function fade(a, to, secs, stopAfter) {
    clearInterval(a._fadeT);
    const v0 = a.volume, t0 = performance.now();
    a._fadeT = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / (Math.max(0.05, secs) * 1000));
      a.volume = clamp(v0 + (to - v0) * k, 0, 1);
      if (k >= 1) { clearInterval(a._fadeT); if (stopAfter) { a.pause(); if (cur === a) cur = null; } }
    }, 40);
  }
  return {
    // kind = 'victory' | 'intro'; picks one of that side's songs at random
    play(kind, side) {
      if (!MUSIC_ENABLED || (kind === 'intro' && !INTRO_ENABLED)) return false;
      if (isSide(side)) side = myNation(side);
      const list = [].concat(files[`${kind}-${side}`] || []);
      if (!list.length) return false;
      if (cur) fade(cur, 0, 1.2, true);                   // crossfade out whatever was playing
      const song = list[Math.floor(Math.random() * list.length)];   // a url, or { u, g } for a song with its own gain
      const a = new Audio(song.u || song);
      a.volume = 0; a.muted = muted || ducked;
      a.addEventListener('timeupdate', () => {            // ease out before the track ends
        if (!a._ending && a.duration && a.duration - a.currentTime <= FADE_END) {
          a._ending = true; fade(a, 0, a.duration - a.currentTime, true);
        }
      });
      a.play().then(() => fade(a, (VOL[kind] || 0.6) * (song.g || 1) * SET.master * SET.music, FADE_IN)).catch(() => {});
      cur = a;
      return true;
    },
    // fade the current song out over a few seconds (e.g. once the next battle starts)
    fadeOut(secs = 4) { if (cur) fade(cur, 0, secs, true); },
    setMuted(m) { muted = m; if (cur) cur.muted = m || ducked; },
    duck(on) { ducked = on; if (cur) cur.muted = muted || on; },
    get playing() { return cur ? cur.src : null; },
  };
})();

// =====================================================================
// Canvas + input
// =====================================================================
// =====================================================================
// Settings: every player preference is one row of SETTINGS (or KEYBINDS for keys). The full-screen settings
// menu is built from these tables, values are kept in localStorage, and the game reads them through SET.
// To add a setting, add a row; give it apply() if something must happen the moment it changes, or get/set if
// the value lives elsewhere (the sound switch, the minimap size).
// =====================================================================
const pct = v => Math.round(v * 100) + '%';
const SETTINGS = [
  { group: 'Audio', id: 'sound', label: 'Sound', type: 'toggle', def: true, key: 'mute', desc: 'All game sound on or off.',
    get: () => !Sound.muted, set: v => { if (Sound.muted === v) Sound.toggle(); SET.sound = v; saveSettings(); } },
  { group: 'Audio', id: 'master', label: 'Master volume', type: 'range', def: 1, min: 0, max: 1, step: 0.05, fmt: pct, desc: 'Everything: effects and music.', apply: () => Sound.levels() },
  { group: 'Audio', id: 'effects', label: 'Effects volume', type: 'range', def: 1, min: 0, max: 1, step: 0.05, fmt: pct, desc: 'Guns, hits, engines and the battlefield.', apply: () => Sound.levels() },
  { group: 'Audio', id: 'music', label: 'Music volume', type: 'range', def: 1, min: 0, max: 1, step: 0.05, fmt: pct, desc: 'Intro and victory songs.' },
  { group: 'Audio', id: 'otherGuns', label: "Other vehicles' guns", type: 'range', def: 0.65, min: 0, max: 1, step: 0.05, fmt: pct, desc: 'Everyone else\'s guns, against your own. Lower makes yours stand out.' },
  { group: 'Audio', id: 'engine', label: 'Engine noise', type: 'range', def: 1, min: 0, max: 1.5, step: 0.05, fmt: pct, desc: 'Your own engine and tracks.' },
  { group: 'Display', id: 'shake', label: 'Screen shake', type: 'toggle', def: true, desc: 'The view jolts when you fire and when shells land close.' },
  { group: 'Display', id: 'aimLine', label: 'Aim line', type: 'toggle', def: true, desc: 'The line from your gun to the cursor: amber while the turret traverses, red when something is in the way.' },
  { group: 'Display', id: 'weatherFx', label: 'Rain and snow', type: 'toggle', def: true, desc: 'Falling rain and snow. Darkness and fog always show.' },
  { group: 'Display', id: 'floatText', label: 'Floating text', type: 'toggle', def: true, desc: 'Hit and repair callouts over vehicles: AMMO RACK DESTROYED, ENGINE REPAIRED.' },
  { group: 'Display', id: 'nameTags', label: 'Name tags', type: 'select', def: 'allies', options: [['allies', 'Allies'], ['self', 'Only me'], ['off', 'Off']], desc: 'Names and vehicles over tanks. Enemy crews always stay anonymous.' },
  { group: 'Display', id: 'bannerLang', label: 'Battle banners', type: 'select', def: 'native', options: [['native', 'Native'], ['english', 'English']], desc: 'Start and end of battle in your side\'s language (Бой начинается!, SIEG) or in English.' },
  { group: 'Display', id: 'colorblind', label: 'Colour-blind armour colours', type: 'toggle', def: false, desc: 'Armour from orange (thin) to blue (thick) instead of red to green, on the x-ray and the armour card.' },
  { group: 'Display', id: 'fps', label: 'Show FPS', type: 'toggle', def: false, desc: 'Frames per second, next to your ping.' },
  { group: 'Display', id: 'minimap', label: 'Minimap size', type: 'range', def: 1, min: 0.6, max: 2.2, step: 0.05, fmt: v => '×' + v.toFixed(2), hint: '<kbd>+</kbd><kbd>&minus;</kbd>',
    get: () => minimapScale, set: v => setMinimapScale(v) },
  { group: 'Controls', id: 'xrayMode', label: 'Armour x-ray', type: 'select', def: 'hold', key: 'xray', options: [['hold', 'Hold'], ['toggle', 'Toggle']], desc: 'Shows your armour and components on your tank.' },
  { group: 'Controls', id: 'xrayZoom', label: 'X-ray zoom', type: 'range', def: 3.2, min: 1, max: 4, step: 0.1, fmt: v => (v <= 1.001 ? 'Off' : '×' + v.toFixed(1)), desc: 'How close the camera leans in on your tank while the x-ray is up.' },
  { group: 'Controls', id: 'boardMode', label: 'Scoreboard', type: 'select', def: 'hold', key: 'board', options: [['hold', 'Hold'], ['toggle', 'Toggle']], desc: 'Hold it up, or press once to open and again to close.' },
  { group: 'Performance', id: 'effectsDetail', label: 'Effects detail', type: 'select', def: 'high', options: [['high', 'High'], ['medium', 'Medium'], ['low', 'Low']], desc: 'Dust, smoke, sparks and debris. Lower helps slower machines in big fights.' },
  { group: 'Performance', id: 'fpsCap', label: 'Frame rate limit', type: 'select', def: '0', options: [['0', 'Off'], ['30', '30'], ['60', '60']], desc: 'Most frames drawn per second. Lower keeps a laptop cooler and quieter and saves battery; Off matches your screen.' },
  { group: 'Performance', id: 'resCap', label: 'Resolution', type: 'select', def: '2', options: [['2', 'Full'], ['1.5', 'Reduced'], ['1', 'Low']], desc: 'How sharply the battlefield is drawn on high-DPI screens. Lower is faster.', apply: () => resize() },
];
// rebindable keys: [action, label, default key (KeyboardEvent.key, lower-case)]. Arrow keys always drive too.
const KEYBINDS = [
  ['forward', 'Drive forward', 'w'], ['back', 'Reverse', 's'], ['left', 'Steer left', 'a'], ['right', 'Steer right', 'd'],
  ['xray', 'Armour x-ray', 'f'], ['mark', 'Spotting wheel', 'q'], ['board', 'Scoreboard', 'tab'], ['operation', 'Operation map (hold)', '`'],
  ['ap', 'Load AP', '1'], ['apcr', 'Load APCR', '2'], ['switch', 'Switch sides', 't'], ['mute', 'Sound on/off', 'm'],
  ['lights', 'Headlights', 'l'], ['build', 'Build menu (support trucks)', 'b'],
  ['command', 'Take command / command panel', 'c'],
  ['platoon', 'Platoon panel (join a platoon)', 'g'],
  ['orders', 'Platoon order wheel (hold)', 'e'],
];
// particle budget per effects detail: at most cap alive, and keep this share of new ones
const FX_DETAIL = { high: { cap: 1500, keep: 1 }, medium: { cap: 900, keep: 0.6 }, low: { cap: 400, keep: 0.3 } };
const SET = (() => {
  const s = { keys: {} };
  for (const r of SETTINGS) if (!r.get || r.id === 'sound') s[r.id] = r.def;
  for (const [a, , k] of KEYBINDS) s.keys[a] = k;
  try {
    const j = JSON.parse(localStorage.getItem('zitadelle.settings') || '{}');
    for (const r of SETTINGS) if (r.id in s && typeof j[r.id] === typeof r.def) s[r.id] = j[r.id];
    if (j.keys) for (const [a] of KEYBINDS) if (typeof j.keys[a] === 'string' && j.keys[a]) s.keys[a] = j.keys[a];
  } catch (e) { /* ignore */ }
  return s;
})();
function saveSettings() { try { localStorage.setItem('zitadelle.settings', JSON.stringify(SET)); } catch (e) { /* ignore */ } }
const isKey = (k, a) => k === SET.keys[a];   // k: KeyboardEvent.key, lower-case
const KEY_NAMES = { ' ': 'Space', '`': '~', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', tab: 'Tab', shift: 'Shift', control: 'Ctrl', alt: 'Alt', capslock: 'Caps', backspace: 'Backspace' };
const keyLabel = k => KEY_NAMES[k] || (k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1));
let fpsAvg = 60;

// ---- the settings menu: full screen, a page per group (and Keys), rows built from the tables above ----
let setPage = 'Audio', rebinding = null;
const settingsEl = () => document.getElementById('settings');
function settingsOpen() { const el = settingsEl(); return !!el && !el.classList.contains('hidden'); }
function openSettings() { Sound.init(); buildSettings(); settingsEl().classList.remove('hidden'); }
function closeSettings() { rebinding = null; settingsEl().classList.add('hidden'); }
const settingValue = s => (s.get ? s.get() : SET[s.id]);
function setSetting(s, v) { if (s.set) s.set(v); else { SET[s.id] = v; saveSettings(); } if (s.apply) s.apply(v); }
function mkEl(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function buildSettings() {
  const nav = document.getElementById('setnav'), body = document.getElementById('setbody');
  if (!nav || !body) return;
  const pages = [...new Set(SETTINGS.map(s => s.group)), 'Keys'];
  nav.innerHTML = '';
  for (const p of pages) {
    const b = mkEl('button', p === setPage ? 'on' : '', p); b.type = 'button';
    b.onclick = () => { setPage = p; rebinding = null; buildSettings(); };
    nav.append(b);
  }
  const top = body.scrollTop;
  body.innerHTML = '';
  body.append(mkEl('h2', 'setpagettl', setPage));
  const row = (label, desc, hint) => {
    const r = mkEl('div', 'setrow'), t = mkEl('div', 'setlbl');
    t.innerHTML = `<b>${escapeHtml(label)}${hint ? ' ' + hint : ''}</b>${desc ? `<small>${escapeHtml(desc)}</small>` : ''}`;
    r.append(t); body.append(r); return r;
  };
  if (setPage === 'Keys') {
    body.append(mkEl('p', 'setintro', 'Click a key, then press the new one. A key already in use swaps with it. Esc cancels. The arrow keys always drive as well.'));
    for (const [a, label] of KEYBINDS) {
      if (a === 'lights' && !(window.ZCOND && ZCOND.HEADLIGHTS.enabled)) continue;   // headlights switched off
      const r = row(label), b = mkEl('button', 'setkey' + (rebinding && rebinding[0] === a ? ' wait' : ''), rebinding && rebinding[0] === a ? 'Press a key…' : keyLabel(SET.keys[a]));
      b.type = 'button'; b.onclick = () => { rebinding = [a]; buildSettings(); };
      r.append(b);
    }
  } else for (const s of SETTINGS) {
    if (s.group !== setPage) continue;
    const r = row(s.label, s.desc, s.key ? `<kbd>${escapeHtml(keyLabel(SET.keys[s.key]))}</kbd>` : s.hint || ''), val = settingValue(s);
    if (s.type === 'toggle') {
      const b = mkEl('button', 'settoggle' + (val ? ' on' : ''), val ? 'On' : 'Off'); b.type = 'button';
      b.onclick = () => { setSetting(s, !settingValue(s)); buildSettings(); };
      r.append(b);
    } else if (s.type === 'range') {
      const w = mkEl('span', 'setrange'), inp = mkEl('input'), out = mkEl('output', null, s.fmt(val));
      Object.assign(inp, { type: 'range', min: s.min, max: s.max, step: s.step, value: val });
      inp.oninput = () => { const v = Number(inp.value); setSetting(s, v); out.textContent = s.fmt(v); };
      w.append(inp, out); r.append(w);
    } else if (s.type === 'select') {
      const seg = mkEl('span', 'setseg');
      for (const [v, lab] of s.options) {
        const b = mkEl('button', v === val ? 'on' : '', lab); b.type = 'button';
        b.onclick = () => { setSetting(s, v); buildSettings(); };
        seg.append(b);
      }
      r.append(seg);
    }
  }
  body.scrollTop = top;
}
function resetSettingsPage() {
  if (setPage === 'Keys') { for (const [a, , k] of KEYBINDS) SET.keys[a] = k; saveSettings(); }
  else for (const s of SETTINGS) if (s.group === setPage) setSetting(s, s.def);
  buildSettings();
}
document.getElementById('setclose').addEventListener('click', closeSettings);
document.getElementById('setreset').addEventListener('click', resetSettingsPage);
document.getElementById('homesettings').addEventListener('click', openSettings);
document.getElementById('menusettings').addEventListener('click', openSettings);
// capture phase, ahead of every other key handler: while a key is being rebound it takes the next key press;
// otherwise Esc closes the settings (back to whatever was under them)
addEventListener('keydown', e => {
  if (!settingsOpen()) return;
  if (rebinding) {
    e.preventDefault(); e.stopImmediatePropagation();
    const k = e.key.toLowerCase(), [a] = rebinding;
    if (k !== 'escape' && k !== 'enter') {
      const old = SET.keys[a];
      for (const [b] of KEYBINDS) if (b !== a && SET.keys[b] === k) SET.keys[b] = old;   // taken: the two swap
      SET.keys[a] = k; saveSettings();
    }
    rebinding = null; buildSettings();
    return;
  }
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeSettings(); }
  else if (e.key === 'Tab') e.preventDefault();   // no scoreboard behind the settings
}, true);

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, Number(SET.resCap) || 2);
  W = innerWidth; H = innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  send({ t: 'view', w: W, h: H });
}
addEventListener('resize', resize);

const keys = new Set();
const mouse = { x: innerWidth / 2, y: innerHeight / 2, down: false };
let opView = false;      // ~ held in a battle: a diagram of the operation over it (drawOperationLine)
let armorView = false;   // F held: the armour and components x-ray on your tank (drawArmorXray)
let state = 'menu'; // menu | play | dead (on the battle map choosing where to deploy: knocked out, or just joined)
let devMode = false;
let rosterMismatch = false;   // server and page disagree on the vehicle list (see the welcome message)
// The front's operation as it stood when this battle began (server/campaign.js): who holds which town, and the battle:
// the town, who attacks, and which town each open line comes from. Null off the operation (the test range, /next).
const OP_LIVE = window.ZOP && window.ZOPS.OPERATIONS.find(o => o.id === window.ZOP.id) || null;
const OP_BATTLE = OP_LIVE && window.ZOP.battle;
if (OP_LIVE) for (const id in OP_LIVE.towns) OP_LIVE.towns[id].held = window.ZOP.held[id];
// where this battle is: the town fought over, or just the map
const PLACE = OP_BATTLE ? OP_BATTLE.name : MAP.name;
const listOf = a => (a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0] || '');
// Map rotation: the map is fixed when the page loads, so when the server moves to another map the page reloads.
// If you were in the battle, rejoin is set across the reload and you go straight back to the deploy map.
let rejoin = false, reloading = false;
try { rejoin = sessionStorage.getItem('zitadelle.rejoin') === '1'; sessionStorage.removeItem('zitadelle.rejoin'); } catch (e) { /* ignore */ }
function reloadForMap() {
  if (reloading) return;
  reloading = true;
  try {
    if (state !== 'menu') sessionStorage.setItem('zitadelle.rejoin', '1');
    sessionStorage.setItem('zitadelle.mapReload', String(Date.now()));
  } catch (e) { /* ignore */ }
  setStatus('Moving to the next battle…');
  location.reload();
}
// reloaded for a new map moments ago and it still doesn't match: something else is wrong, don't loop
function reloadedRecently() {
  try { return Date.now() - Number(sessionStorage.getItem('zitadelle.mapReload') || 0) < 15000; } catch (e) { return true; }
}
// Zoom: the scroll wheel zooms in (never out past the normal view). Shift toggles the gunner's sight: a
// magnified view centred on where you were aiming, which pans when the cursor is pushed to the edge.
const view2 = { zoom: 1, sight: false, sightZoom: 2.5, offX: 0, offY: 0 };
const ZOOM_MAX = 2.5, SIGHT_MIN = 1.6, SIGHT_MAX = 6;
const SIGHT_ENABLED = false;   // gunner's sight is switched off for now; flip to bring Shift back
const baseScale = () => Math.max(W, H * 16 / 9) / (VIEW_W * (you ? you.fov : 1.1));
function setSight(on) {
  const me = myTank();
  if (on && !me) return;
  view2.sight = on;
  if (on) {
    // keep the point under the cursor where it is: centre the sight so that point stays under the mouse
    const s1 = baseScale() * view2.sightZoom;
    const wx = cam.x + (mouse.x - W / 2) / cam.scale, wy = cam.y + (mouse.y - H / 2) / cam.scale;
    view2.offX = wx - (mouse.x - W / 2) / s1 - me.x;
    view2.offY = wy - (mouse.y - H / 2) / s1 - me.y;
  }
  bigMessage(on ? `Gunner's sight  ×${view2.sightZoom.toFixed(1)}` : 'Commander view', 1);
}

addEventListener('keydown', e => {
  if (state !== 'play' || e.target.tagName === 'INPUT' || escOpen()) return;
  const k = e.key.toLowerCase();
  keys.add(k);                                   // driving keeps working with the leaderboard up
  if (k.startsWith('arrow') || k === ' ') e.preventDefault();
  if (showBoard) return;                         // ...but nothing else does
  if (isKey(k, 'xray')) { if (SET.xrayMode !== 'toggle') armorView = true; else if (!e.repeat) armorView = !armorView; }
  if (isKey(k, 'mute') && !e.repeat) { Sound.toggle(); SET.sound = !Sound.muted; saveSettings(); bigMessage(Sound.muted ? 'Sound OFF' : 'Sound ON', 1.2); }
  if (SIGHT_ENABLED && k === 'shift' && !e.repeat) setSight(!view2.sight);
  if (isKey(k, 'switch') && !e.repeat) switchSides();
  if (k === 'r' && !e.repeat && you && you.alive && window.ZARMOR && ZARMOR.REPAIR_KIT.enabled) send({ t: 'kit' });
  if (isKey(k, 'ap') && !e.repeat) setAmmo('ap');
  if (isKey(k, 'apcr') && !e.repeat) setAmmo('apcr');
  if (isKey(k, 'build') && !e.repeat) toggleBuild();
  if (isKey(k, 'command') && !e.repeat) pressCommand();
  if (isKey(k, 'platoon') && !e.repeat) pressPlatoon();
  if (isKey(k, 'lights') && !e.repeat && you && you.alive && state === 'play' && CONDS.HEADLIGHTS && CONDS.HEADLIGHTS.enabled) {
    const me = myTank(), on = !(me && me.lights);
    send({ t: 'lights', on: on ? 1 : 0 });
    Sound.tone([on ? 880 : 660], 0.03, 0.04);   // the switch's click
    bigMessage(on ? 'Headlights ON' + (condDark() ? ' · you can be seen from afar' : '') : 'Headlights OFF', 1.4);
  }
  // minimap size: + / - (main keyboard or numpad)
  if (k === '+' || k === '=') setMinimapScale(minimapScale * 1.15);
  if (k === '-' || k === '_') setMinimapScale(minimapScale / 1.15);
});
addEventListener('keyup', e => {
  keys.delete(e.key.toLowerCase());
  if (isKey(e.key.toLowerCase(), 'xray') && SET.xrayMode !== 'toggle') armorView = false;
  if (isKey(e.key.toLowerCase(), 'mark') && markWheel) {
    // (a quick mark: Q tapped, or let go without picking a type: a plain ping on the spot, c -1; the slot straight
    // down cancels)
    const k = markWheel.sel != null ? MARK_SLOTS[markWheel.sel] : -1;
    if (k !== 'cancel') send({ t: 'mark', x: Math.round(markWheel.wx), y: Math.round(markWheel.wy), c: k });   // slot -> class
    markWheel = null;
  }
});
addEventListener('keydown', e => {
  if (!isKey(e.key.toLowerCase(), 'mark') || e.repeat || state !== 'play' || escOpen() || showBoard || e.target.tagName === 'INPUT' || !myTank() || orderWheel) return;
  markWheel = { sx: mouse.x, sy: mouse.y, wx: cam.x + (mouse.x - W / 2) / cam.scale, wy: cam.y + (mouse.y - H / 2) / cam.scale, sel: null };
});
addEventListener('blur', () => { keys.clear(); mouse.down = mouse.rdown = false; armorView = false; });
canvas.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('mousedown', e => {
  if (showBoard || opView) return;
  if (state === 'play' && (buildMouseDown(e) || cmdMouseDown(e) || sqMouseDown(e))) { Sound.init(); return; }
  if (e.button === 0) mouse.down = true;
  if (e.button === 2) {
    mouse.rdown = true;
    if (state === 'play' && you && !clsByIdx(you.c).mgs) bigMessage('This vehicle has no machine guns', 1.5);
  }
  Sound.init();
});
addEventListener('mouseup', e => { if (e.button === 0) { mouse.down = false; if (buildUI && buildUI.drag) placeBuild(); if (cmdUI && cmdUI.drag) placeStrike(); } if (e.button === 2) mouse.rdown = false; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  if (state !== 'play' || showBoard) return;
  if (orderWheel) { turnOrderSec(Math.sign(e.deltaY)); return; }   // which section the order is for
  if (buildUI && buildUI.sel >= 0) { buildUI.a += Math.sign(e.deltaY) * BUILD_TURN; return; }   // turn what you're about to build
  if (cmdUI) { const a = cmdAim(); if (a && strikeFlies(a.it.S)) cmdUI.h = a.h + Math.sign(e.deltaY) * BUILD_TURN; return; }   // turn the strike area (aircraft only)
  const f = Math.pow(1.15, -Math.sign(e.deltaY));
  if (view2.sight) view2.sightZoom = clamp(view2.sightZoom * f, SIGHT_MIN, SIGHT_MAX);
  else view2.zoom = clamp(view2.zoom * f, 1, ZOOM_MAX);
}, { passive: false });

// =====================================================================
// Sound (procedural, WebAudio)
// =====================================================================
// Every gunshot is layered: supersonic crack + driven muzzle blast + sub-bass concussion + a rolling
// echo off the steppe. Distance filters out the highs, delays arrival and pushes more into the reverb,
// so a far-off 88 is a dull, late thud and one next to you is a slap in the chest.
const Sound = (() => {
  let ac = null, noise = null, master = null, verbIn = null, budget = 0, engine = null;
  const api = { muted: false };
  // muffling while the battle menu or settings are up: everything through a steep low-pass, and quieter
  const MUFFLE_HZ = 300, MUFFLE_GAIN = 0.5;
  let muffleLp = null, muffleG = null, muffled = false;
  const level = () => (api.muted ? 0 : 0.85 * SET.master * SET.effects);
  const curve = (() => { const n = 1024, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(x * 3.2); } return c; })();

  function impulse(secs, decay) {
    const len = Math.floor(ac.sampleRate * secs), buf = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch); let lp = 0;
      for (let i = 0; i < len; i++) {
        lp += (Math.random() * 2 - 1 - lp) * 0.18;            // darken the tail: open-field echo, not a hall
        d[i] = lp * Math.pow(1 - i / len, decay) * (i < ac.sampleRate * 0.012 ? 0 : 1);
      }
    }
    return buf;
  }
  api.init = () => {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.3;
      comp.connect(ac.destination);
      master = ac.createGain(); master.gain.value = level();
      muffleLp = ac.createBiquadFilter(); muffleLp.type = 'lowpass'; muffleLp.Q.value = 0.9; muffleLp.frequency.value = muffled ? MUFFLE_HZ : 20000;
      muffleG = ac.createGain(); muffleG.gain.value = muffled ? MUFFLE_GAIN : 1;
      master.connect(muffleLp); muffleLp.connect(muffleG); muffleG.connect(comp);
      const verb = ac.createConvolver(); verb.buffer = impulse(3.4, 2.6);
      verbIn = ac.createGain(); verbIn.gain.value = 0.55; verbIn.connect(verb); verb.connect(master);
      const len = ac.sampleRate * 2;
      noise = ac.createBuffer(1, len, ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { ac = null; }
  };
  api.toggle = () => {
    api.muted = !api.muted;
    api.levels();
    Music.setMuted(api.muted);
  };
  api.tick = () => { budget = 0; };
  api.levels = () => { if (master) master.gain.setTargetAtTime(level(), ac.currentTime, 0.05); };
  api.muffle = on => {
    if (on === muffled) return;
    muffled = on; Music.duck(on);
    if (!muffleLp) return;
    const t = ac.currentTime;
    muffleLp.frequency.cancelScheduledValues(t); muffleG.gain.cancelScheduledValues(t);
    muffleLp.frequency.setTargetAtTime(on ? MUFFLE_HZ : 20000, t, on ? 0.07 : 0.18);
    muffleG.gain.setTargetAtTime(on ? MUFFLE_GAIN : 1, t, 0.1);
  };

  // ---- coalition hum (nation info screen): a low, slowly breathing drone, different for each side.
  // Axis: dark and ominous, detuned sawtooths on a low E with its fifth and a faint minor third through a
  // resonant, slowly sweeping low-pass, over a sub rumble. Allies: a plain, steady, friendly chord: C major
  // (C, E, G and the octave over a soft low C) on clean sine waves, no detune or filter sweep, only a very slow,
  // gentle swell. ----
  let hum = null;
  api.hum = kind => {
    if (!ac) return;
    if (ac.state === 'suspended') ac.resume();
    if (hum && hum.kind === kind) return;
    api.humStop();
    const axis = kind === 'Axis', t = ac.currentTime, srcs = [];
    const out = ac.createGain();
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(axis ? 0.08 : 0.06, t + 1.4);
    out.connect(master);
    const send = ac.createGain(); send.gain.value = 0.45; out.connect(send); send.connect(verbIn);
    // breathing: a slow swell on the level
    const breath = ac.createGain(); breath.gain.value = 0.8; breath.connect(out);
    const bl = ac.createOscillator(), blg = ac.createGain();
    bl.frequency.value = axis ? 0.12 : 0.08; blg.gain.value = axis ? 0.2 : 0.08; bl.connect(blg); blg.connect(breath.gain); srcs.push(bl);
    // the filter slowly opens and closes
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.value = axis ? 170 : 2000; lp.Q.value = axis ? 7 : 0.5; lp.connect(breath);
    if (axis) {   // the Axis filter slowly opens and closes; the Allies one stays put
      const fl = ac.createOscillator(), flg = ac.createGain();
      fl.frequency.value = 0.07; flg.gain.value = 75; fl.connect(flg); flg.connect(lp.frequency); srcs.push(fl);
    }
    const notes = axis
      ? [[41.2, 'sawtooth', 0.5], [41.55, 'sawtooth', 0.42], [61.74, 'sawtooth', 0.26], [49.0, 'triangle', 0.2]]
      : [[65.41, 'sine', 0.22], [130.81, 'sine', 0.3], [164.81, 'sine', 0.24], [196.0, 'sine', 0.22], [261.63, 'sine', 0.14]];
    for (const [f, type, v] of notes) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.value = f; g.gain.value = v;
      o.connect(g); g.connect(lp); srcs.push(o);
    }
    if (axis && noise) {   // a sub rumble under the Axis drone
      const n = ac.createBufferSource(), nf = ac.createBiquadFilter(), ng = ac.createGain();
      n.buffer = noise; n.loop = true; nf.type = 'lowpass'; nf.frequency.value = 85; ng.gain.value = 0.5;
      n.connect(nf); nf.connect(ng); ng.connect(breath); srcs.push(n);
    }
    for (const n of srcs) n.start(t);
    hum = { kind, out, srcs };
  };
  api.humStop = () => {
    if (!hum || !ac) { hum = null; return; }
    const h = hum, t = ac.currentTime;
    hum = null;
    h.out.gain.cancelScheduledValues(t); h.out.gain.setValueAtTime(h.out.gain.value, t);
    h.out.gain.linearRampToValueAtTime(0, t + 0.9);
    for (const n of h.srcs) n.stop(t + 1);
  };

  // ---- voice building blocks ----
  function voice(vol, dn, delay, pan) {   // pan: optional, -1 (left) .. 1 (right)
    const t = ac.currentTime + 0.005 + delay;
    const out = ac.createGain(); out.gain.value = vol;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700 + 17000 * Math.pow(1 - dn, 2.4);
    out.connect(lp);
    if (pan && ac.createStereoPanner) { const pn = ac.createStereoPanner(); pn.pan.value = clamp(pan, -0.85, 0.85); lp.connect(pn); pn.connect(master); }
    else lp.connect(master);
    const wet = ac.createGain(); wet.gain.value = 0.3 + 0.9 * dn;
    lp.connect(wet); wet.connect(verbIn);
    return { out, t };
  }
  function env(g, t, peak, atk, dec) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + atk + dec);
  }
  function nz(o, type, f0, f1, sweep, peak, atk, dec, drive, at = 0) {
    const t = o.t + at;
    const s = ac.createBufferSource(); s.buffer = noise; s.loop = true;
    const f = ac.createBiquadFilter(); f.type = type; f.Q.value = type === 'bandpass' ? 1.2 : 0.7;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + sweep);
    const g = ac.createGain(); env(g, t, peak, atk, dec);
    s.connect(f);
    if (drive) { const ws = ac.createWaveShaper(); ws.curve = curve; f.connect(ws); ws.connect(g); } else f.connect(g);
    g.connect(o.out);
    s.start(t, Math.random() * 1.5); s.stop(t + atk + dec + 0.05);
  }
  function osc(o, type, f0, f1, sweep, peak, atk, dec, at = 0) {
    const t = o.t + at;
    const s = ac.createOscillator(); s.type = type;
    s.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) s.frequency.exponentialRampToValueAtTime(f1, t + sweep);
    const g = ac.createGain(); env(g, t, peak, atk, dec);
    s.connect(g); g.connect(o.out);
    s.start(t); s.stop(t + atk + dec + 0.05);
  }

  // ---- gunfire ----
  // Built the way real shots sound, not from tones: no pitch sweeps anywhere. Each shot is baked once into a
  // small buffer (a few variants per gun, so repeats differ) and played back through a gain, a pan and the reverb.
  //   blast    the muzzle pressure wave: a Friedlander pulse (sharp rise, decay, then a negative phase) whose
  //            length grows with calibre, which is what makes a 152mm a deep WHUMP and a 20mm a dry crack
  //   gas      the propellant gas venting: noise that starts bright and darkens as it decays
  //   thump    low pressure you feel: noise filtered to the bottom octaves, longer on bigger guns
  //   crack    a high-velocity gun's supersonic bow shock: a sub-millisecond N-wave on top of the blast
  //   brake    a muzzle brake throws the blast sideways: harsher, louder, a second sharp report
  //   ground   the blast reflected off the ground a few milliseconds later
  // Far away the air eats the highs and the shock front spreads out, so a distant shot is a dull, rounded
  // thud, and the terrain sends it back as a train of rolling echoes. Three distance bands are baked:
  // near (sharp, full), mid (rounded, a few echoes) and far (a low boom rolling round the countryside).
  // Separately, a supersonic shell passing near you snaps overhead before its gun's report arrives.
  const shotCache = new Map();
  function lcg(seed) { let r = (seed * 2654435761) >>> 0 || 1; return () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296); }
  const pole = (fc, sr) => 1 - Math.exp(-2 * Math.PI * Math.min(fc, sr * 0.45) / sr);
  // Machine guns, each with its own voice (keyed by the MG type in armor.js MGS). The calibre comes from the gun;
  // on top: gas = how long the blast breathes, bright = how bright it is, body = two resonances [Hz] that colour
  // it (barrel, jacket, mount), mix = how strongly.
  const MG_TONE = {
    mg34:    { gas: 0.75, bright: 1.25, body: [520, 2300], mix: 0.35 },   // fast, crisp crack
    besa:    { gas: 0.8,  bright: 0.95, body: [520, 1700], mix: 0.75 },    // heavy air-cooled barrel: boxy, duller
    dt:      { gas: 1.35, bright: 0.78, body: [250, 900],  mix: 0.55 },    // 7.62x54R: deeper, thuddier
    m1919:   { gas: 1.0,  bright: 1.0,  body: [450, 1900], mix: 0.55 },   // .30-06: mid-weight with a slight ring
    breda38: { gas: 0.85, bright: 1.35, body: [640, 2700], mix: 0.4 },    // thin and bright
    dshk:    { gas: 1.35, bright: 0.8,  body: [190, 820],  mix: 0.6 },    // 12.7mm: deep heavy thump
    m2hb:    { gas: 1.55, bright: 0.9,  body: [240, 1050], mix: 0.5 },    // .50 cal: heavy, longer boom
  };
  // p = { mm, v (muzzle velocity, ~0.6 howitzer .. 1.8 long AT gun), brake, mg, type (MG type) }; band 0 near, 1 mid, 2 far
  function synthShot(p, band, variant) {
    // the far bands have nothing much above 1.5 kHz / 500 Hz left in them, so they're baked at a lower rate
    const sr = [ac.sampleRate, 24000, 12000][band], rnd = lcg(Math.round(p.mm * 131 + p.v * 977 + (p.brake ? 7 : 0) + band * 50021 + variant * 7919));
    // every gun model has its own slight signature on top of its calibre (stays the same between its shots)
    const sig = lcg(Math.round(p.mm * 31 + p.v * 1013 + (p.brake ? 3 : 0) + (p.type ? p.type.length * 101 + p.type.charCodeAt(0) * 13 : 0)));
    const sigF = 0.85 + 0.3 * sig(), sigT = 0.85 + 0.3 * sig();
    const mm = p.mm, hv = p.v >= 1.4, lv = p.v < 0.95, xv = p.v >= 1.6;              // xv: the very long, very fast guns
    // How much the big-gun traits below come through: none for small guns, fully from about 120mm
    const heavy = clamp((mm - 60) / 60, 0, 1);
    const smear = [1, 2.6, 5.5][band];
    const td = (0.0002 + mm * 0.00006) * smear * (lv ? 1.35 : 1);               // blast positive phase (s)
    const mgT = p.mg ? MG_TONE[p.type] || { gas: 1, bright: 1, body: [420, 1800], mix: 0.45 } : null;
    const tauGas = (0.022 + mm * 0.00105) * (lv ? 1.6 + 0.9 * heavy : xv ? 0.65 : hv ? 0.85 : 1) * (p.brake ? 0.8 : 1) * sigT * (mgT ? mgT.gas : 1);
    const tauLow = (0.03 + mm * 0.0019) * (lv ? 1.4 : 1) * [1, 1.3, 1.7][band];
    const gasHi = Math.min([16000, 2600, 900][band], ((p.brake ? 9500 : 7000) - mm * 22) * (mgT ? mgT.bright : 1)) * sigF;
    const gasLo = clamp(2600 - mm * 16, 160, 2400) * sigF * [1, 0.6, 0.4][band] * (mgT ? mgT.bright : 1);
    const lowFc = clamp(30 + 1800 / Math.sqrt(mm), 60, 560) * [1, 0.8, 0.7][band];
    const echoes = band === 0 ? [] : Array.from({ length: band === 1 ? 3 : 6 }, (_, k) => 0.12 + (k + rnd()) * (band === 1 ? 0.28 : 0.3)).sort((a, b) => a - b);
    const len = Math.ceil(sr * (Math.min(1.6, 0.18 + 6 * Math.max(tauGas, tauLow)) + (echoes.length ? echoes[echoes.length - 1] + 0.6 : 0)));
    const dry = new Float32Array(len);
    const big = Math.pow(mm / 75, 0.35);
    // the felt low thump scales much harder than the blast: next to the crack, it's what says "big gun"
    const thumpW = Math.pow(mm / 75, 0.8);
    // blast (with a ground reflection), and the brake's second report
    const pulse = (at, amp, tdx) => {
      const i0 = Math.floor(at * sr), n = Math.min(len - i0, Math.ceil(tdx * 7 * sr));
      for (let i = 0; i < n; i++) { const t = i / sr, rise = Math.min(1, t / (tdx * riseK + 0.00003)); dry[i0 + i] += amp * rise * (1 - t / tdx) * Math.exp(-1.7 * t / tdx); }
    };
    // a howitzer's slow propellant pushes the front up softly: a WHOOMP rather than a BANG
    const riseK = lv ? 0.04 + 0.25 * heavy : 0.04;
    pulse(0, 1.0 * big * (p.brake ? 1.3 : 1), td * (p.brake ? 0.85 : 1));
    if (band === 0) pulse(0.003 + rnd() * 0.007, 0.45 * big, td * 1.6);                      // off the ground
    // supersonic crack: an N-wave riding on the front (only close by; it doesn't carry)
    if (hv && band === 0) { const n = Math.ceil(0.00035 * sr); for (let i = 0; i < n; i++) dry[i] += (xv ? 1.5 : 0.9) * (1 - 2 * i / n); }
    // Secondary flash: on big guns the unburnt propellant leaving the muzzle ignites in the air a few tens of
    // milliseconds later, a second boom on the first: "ba-BOOM". Its delay and weight belong to the gun model.
    if (mm >= 100 || (mm >= 85 && hv)) {
      const delay = 0.016 + 0.04 * sig(), w = (0.45 + 0.35 * sig()) * (0.6 + 0.4 * heavy);
      pulse(delay, w * big, td * (1.3 + 0.6 * sig()));
    }
    // A muzzle brake throws the blast out sideways, toward you: the report is harder and brighter. That's a
    // short bright crack fused onto the front of the one blast (noise, so it can't comb against the pulse the
    // way a second, sub-millisecond copy of it would).
    if (p.brake && band < 2) {
      const n = Math.ceil(0.012 * sr), amp = (band ? 0.2 : 0.45) * big;
      let lp = 0;
      for (let i = 0; i < n && i < len; i++) { const w = rnd() * 2 - 1; lp += (w - lp) * 0.12; dry[i] += (w - lp) * amp * Math.exp(-i / (0.0025 * sr)); }
    }
    // gas and thump: shaped noise through time-varying low-passes (two poles each)
    let a1 = 0, a2 = 0, b1 = 0, b2 = 0;
    const nGas = Math.min(len, Math.ceil(sr * tauGas * 7)), nLow = Math.min(len, Math.ceil(sr * tauLow * 7));
    // envelopes and the gas filter's sweep step every 16 samples (a third of a millisecond): far cheaper than
    // per sample, and inaudible
    const kLow = pole(lowFc, sr), STEP = 16, gasAmp = 1.6 * (band ? 0.7 : 1), lowAmp = 5.5 * thumpW;
    let k = 0, eGas = 0, eLow = 0;
    for (let i = 0, n = Math.max(nGas, nLow); i < n; i++) {
      if (i % STEP === 0) {
        const t = i / sr;
        k = pole(gasLo + (gasHi - gasLo) * Math.exp(-t / (tauGas * 0.35)), sr);
        eGas = i < nGas ? gasAmp * (1 - Math.exp(-t / 0.0006)) * Math.exp(-t / tauGas) : 0;
        eLow = i < nLow ? lowAmp * (1 - Math.exp(-t / (0.002 * smear))) * Math.exp(-t / tauLow) : 0;
      }
      const w = rnd() * 2 - 1;
      a1 += (w - a1) * k; a2 += (a1 - a2) * k; b1 += (w - b1) * kLow; b2 += (b1 - b2) * kLow;
      dry[i] += a2 * eGas + b2 * eLow;
    }
    // Each gun's body: two resonances, at frequencies of its own (lower on bigger guns), colour the blast and
    // gas. This is most of what tells one big gun from another of the same calibre.
    if (band < 2 && (heavy > 0 || mgT)) {
      const sc = Math.pow(75 / mm, 0.4), mix = (mgT ? mgT.mix : 0.35 + 0.65 * heavy) * (band ? 0.6 : 1);
      const freqs = mgT ? [[mgT.body[0], 4], [mgT.body[1], 5]] : [[(140 + 300 * sig()) * sc, 4 + 3 * sig()], [(650 + 1300 * sig()) * sc, 5 + 4 * sig()]];
      const res = freqs.map(([fr, q]) => {
        const w0 = 2 * Math.PI * Math.min(fr, sr * 0.4) / sr, al = Math.sin(w0) / (2 * q), a0 = 1 + al;
        return { b0: al / a0, b2: -al / a0, a1: -2 * Math.cos(w0) / a0, a2: (1 - al) / a0, x1: 0, x2: 0, y1: 0, y2: 0 };
      });
      for (let i = 0; i < len; i++) {
        const x = dry[i]; let add = 0;
        for (const r of res) { const y = r.b0 * x + r.b2 * r.x2 - r.a1 * r.y1 - r.a2 * r.y2; r.x2 = r.x1; r.x1 = x; r.y2 = r.y1; r.y1 = y; add += y; }
        dry[i] = x + add * mix * 2.2;
      }
    }
    // the air: far away the highs are gone and the front is rounded
    if (band) { const k = pole([0, 1500, 520][band], sr); let c1 = 0, c2 = 0; for (let i = 0; i < len; i++) { c1 += (dry[i] - c1) * k; c2 += (c1 - c2) * k; dry[i] = c2 * 1.4; } }
    // rolling echoes off tree lines, villages and ridges: duller and more spread out each time
    const out = Float32Array.from(dry);
    echoes.forEach((d, k) => {
      const at = Math.floor(d * sr), g = (band === 1 ? 0.42 : 0.55) * Math.pow(0.78, k) * (0.7 + 0.6 * rnd()), kk = pole(380 + 500 * rnd(), sr);
      let c1 = 0, c2 = 0;
      for (let i = 0; at + i < len; i++) { c1 += (dry[i] - c1) * kk; c2 += (c1 - c2) * kk; out[at + i] += c2 * g * 1.6; }
    });
    // ears and microphones clip on a gunshot: a soft saturation gives it weight, then normalise
    let peak = 0; for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]));
    const drive = [2.2, 1.5, 1.2][band] * (p.brake ? 1.1 : 1), norm = 1 / Math.tanh(drive);
    const buf = ac.createBuffer(1, len, sr), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.tanh(drive * out[i] / (peak || 1)) * norm * 0.92;
    return buf;
  }
  const VARIANTS = [4, 3, 3];   // per band: a few takes of each gun, so repeats differ
  function shotBuffer(p, band, i = Math.floor(Math.random() * VARIANTS[band])) {
    const key = `${p.mm}|${p.v.toFixed(2)}|${p.brake ? 1 : 0}|${p.type || ''}|${band}`;
    let list = shotCache.get(key);
    if (!list) { list = []; shotCache.set(key, list); }
    return list[i] || (list[i] = synthShot(p, band, i));
  }
  // Baking a take costs a few tens of milliseconds, so the guns in the battle are baked ahead in the background,
  // one take at a time, rather than on the frame the first shot is heard.
  const warmQ = [], warmSeen = new Set();
  api.prewarm = p => {
    const id = `${p.mm}|${p.v.toFixed(2)}|${p.brake ? 1 : 0}|${p.type || ''}`;
    if (warmSeen.has(id)) return;
    warmSeen.add(id);
    for (let band = 0; band < 3; band++) for (let i = 0; i < VARIANTS[band]; i++) warmQ.push([p, band, i]);
  };
  setInterval(() => { if (ac && warmQ.length) { const [p, band, i] = warmQ.shift(); shotBuffer(p, band, i); } }, 60);
  // A supersonic shell passing close: its shock wave is an N-wave, a sharp dry CRACK (a jump up, a straight fall,
  // a jump back), longer for a bigger shell. No hiss after it; only a faint, low rush of displaced air. (An earlier
  // version had a long hissing tail, which with the gun's boom behind it came across as a sneeze.)
  const crackCache = new Map();
  function crackBuffer(big) {
    const key = big ? 1 : 0;
    if (crackCache.has(key)) return crackCache.get(key);
    const sr = ac.sampleRate, len = Math.ceil(sr * 0.12), d = new Float32Array(len), rnd = lcg(4242 + key);
    const nw = Math.ceil((big ? 0.0012 : 0.0004) * sr);                       // N-wave length: bigger shell, longer
    for (let i = 0; i < nw; i++) d[i] = 1 - 2 * i / nw;
    // a couple of milliseconds of bright edge as the shock passes (high-passed, gone almost at once)
    let lp = 0;
    for (let i = 0; i < Math.ceil(0.004 * sr); i++) { const w = rnd() * 2 - 1; lp += (w - lp) * 0.2; d[i] += (w - lp) * 0.35 * Math.exp(-i / (0.0008 * sr)); }
    // the air shoved aside by a big shell: low and soft
    if (big) { let a = 0, b = 0; const k = pole(220, sr); for (let i = 0; i < len; i++) { const w = rnd() * 2 - 1; a += (w - a) * k; b += (a - b) * k; d[i] += b * 1.2 * Math.min(1, i / (0.004 * sr)) * Math.exp(-i / (0.025 * sr)); } }
    const buf = ac.createBuffer(1, len, sr); buf.getChannelData(0).set(d.map(x => Math.tanh(1.3 * x) * 0.85));
    crackCache.set(key, buf);
    return buf;
  }
  // A shell striking armour without getting in, baked like the gunfire (a few takes of each, so repeats differ).
  // Ricochet (skips off and flies on) or non-penetration (stopped by the plate, shatters against it):
  //   strike   a hard, bright crack of steel on steel with a dull body under it (heavier and lower when it stops)
  //   ring     the plate is thick, so it doesn't sing like a bell: a few inharmonic partials, damped fast
  //   thump    stopped rounds: the whole hull takes the blow, a low knock, and the shell's pieces spray off
  //   tumble   ricochets: the deflected round leaves tumbling: a breathy whistle (noise through a narrow
  //            resonance with a faint tone at its centre) that flutters at the tumble rate and sags in pitch
  // Played back slower and louder for big shells, faster and lighter for small ones (playArmour).
  const armCache = new Map();
  function armourBuffer(ric, i = Math.floor(Math.random() * 4)) {
    const key = (ric ? 'r' : 'n') + i;
    if (armCache.has(key)) return armCache.get(key);
    const sr = ac.sampleRate, len = Math.ceil(sr * (ric ? 0.95 : 0.6)), d = new Float32Array(len), rnd = lcg((ric ? 9103 : 5309) + i * 7919);
    // strike: high-passed noise, a few ms
    let lp = 0;
    for (let n = 0, N = Math.ceil(0.03 * sr); n < N; n++) { const w = rnd() * 2 - 1; lp += (w - lp) * 0.25; d[n] += (w - lp) * 1.1 * Math.exp(-n / (0.004 * sr)); }
    // body: band-passed noise round 800 Hz
    const bq = (fc, q) => { const w0 = 2 * Math.PI * fc / sr, al = Math.sin(w0) / (2 * q), a0 = 1 + al; return { b0: al / a0, b2: -al / a0, a1: -2 * Math.cos(w0) / a0, a2: (1 - al) / a0, x1: 0, x2: 0, y1: 0, y2: 0 }; };
    const run = (f, x) => { const y = f.b0 * x + f.b2 * f.x2 - f.a1 * f.y1 - f.a2 * f.y2; f.x2 = f.x1; f.x1 = x; f.y2 = f.y1; f.y1 = y; return y; };
    const body = bq(ric ? 650 + 350 * rnd() : 420 + 260 * rnd(), 2.2), bTau = ric ? 0.028 : 0.045;
    for (let n = 0, N = Math.ceil(bTau * 6 * sr); n < N; n++) d[n] += run(body, rnd() * 2 - 1) * (ric ? 2.4 : 3) * Math.exp(-n / (bTau * sr));
    if (!ric) {
      // the hull taking the blow: low-passed noise
      let l1 = 0, l2 = 0; const k = pole(170, sr);
      for (let n = 0, N = Math.ceil(0.4 * sr); n < N; n++) { l1 += (rnd() * 2 - 1 - l1) * k; l2 += (l1 - l2) * k; d[n] += l2 * 9 * Math.min(1, n / (0.002 * sr)) * Math.exp(-n / (0.06 * sr)); }
      // the shell breaking up against the plate: a short, dull crunch (broadband grit, low-passed; nothing
      // narrow or tonal, which is what made it sound like chimes)
      let g1 = 0, g2 = 0; const kg = pole(1400, sr), g0 = Math.floor(0.004 * sr);
      for (let n = 0, N = Math.ceil(0.09 * sr); n < N && g0 + n < len; n++) {
        const w = (rnd() * 2 - 1) * (rnd() < 0.15 ? 2.5 : 1);
        g1 += (w - g1) * kg; g2 += (g1 - g2) * kg;
        d[g0 + n] += g2 * 2.2 * Math.min(1, n / (0.003 * sr)) * Math.exp(-n / (0.02 * sr));
      }
    }
    // ring: damped inharmonic partials
    // (ricochets only: on a stopped round the shell's crunch and the hull's knock swamp it, and alone it chimes)
    const f0 = 420 + 280 * rnd();
    if (ric) [[1, 1, 0.09], [2.32, 0.7, 0.065], [4.25, 0.5, 0.045], [6.63, 0.35, 0.03], [9.38, 0.22, 0.022]].forEach(([m, a, tau]) => {
      const fr = f0 * m * (0.98 + 0.04 * rnd()), ph = rnd() * 6.28;
      for (let n = 0, N = Math.ceil(tau * 7 * sr); n < N && n < len; n++) d[n] += 0.32 * a * Math.exp(-n / (tau * sr)) * Math.sin(ph + 6.2832 * fr * n / sr);
    });
    // tumble: the whistle of the round going away
    if (ric) {
    const at = Math.floor((0.008 + 0.01 * rnd()) * sr), fA = 1300 + 1000 * rnd(), tr0 = 16 + 22 * rnd(), tq = 0.22 + 0.12 * rnd();
    // Mostly a real tone (with a little 2nd and 3rd harmonic) and only a trace of air noise: all noise sounded
    // like whispering. Its pitch wobbles with the tumble and bends down as the round flies off.
    let res = bq(fA, 30), ph = 0, tph = rnd() * 6.28;
    for (let n = 0; at + n < len; n++) {
      const t = n / sr, fc = fA * (0.6 + 0.4 * Math.exp(-t / 0.25)) * (1 + 0.025 * Math.sin(tph * 0.5));
      if (n % 32 === 0) { const r2 = bq(fc, 30); r2.x1 = res.x1; r2.x2 = res.x2; r2.y1 = res.y1; r2.y2 = res.y2; res = r2; }
      ph += 6.2832 * fc / sr; tph += 6.2832 * tr0 * (1 - 0.3 * t) / sr;
      const flutter = 0.3 + 0.7 * Math.pow(Math.abs(Math.sin(tph)), 1.5);
      const e = Math.min(1, t / 0.02) * Math.exp(-t / tq) * flutter;
      const tone = Math.sin(ph) + 0.3 * Math.sin(2 * ph + 0.7) + 0.12 * Math.sin(3 * ph + 1.9);
      d[at + n] += (tone * 0.5 + run(res, rnd() * 2 - 1) * 2) * e * 0.6;
    }
    }
    let peak = 0; for (let n = 0; n < len; n++) peak = Math.max(peak, Math.abs(d[n]));
    const buf = ac.createBuffer(1, len, sr), out = buf.getChannelData(0);
    for (let n = 0; n < len; n++) out[n] = Math.tanh(1.6 * d[n] / (peak || 1)) * 0.9;
    armCache.set(key, buf);
    return buf;
  }
  // S: the shell's calibre / 75mm
  function playArmour(o, ric, gain, S = 1) {
    const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = armourBuffer(ric);
    g.gain.value = gain * clamp(Math.pow(S, 0.35), 0.65, 1.3);
    s.playbackRate.value = clamp(Math.pow(1 / S, 0.3), 0.78, 1.3) * (0.93 + Math.random() * 0.14);
    s.connect(g); g.connect(o.out); s.start(o.t);
  }
  // own gun: the breech slamming back and the spent case ringing on the turret floor (struck metal: decaying
  // inharmonic partials, no sweeps)
  let breechBuf = null;
  function breechBuffer() {
    if (breechBuf) return breechBuf;
    const sr = ac.sampleRate, len = Math.ceil(sr * 1.0), d = new Float32Array(len), rnd = lcg(77);
    const strike = (at, amp, modes, decay, noiseAmt) => {
      const i0 = Math.floor(at * sr);
      for (const [fr, a] of modes) { const ph = rnd() * 6.28; for (let i = 0; i0 + i < len; i++) { const t = i / sr, e = Math.exp(-t / decay); if (e < 0.001) break; d[i0 + i] += amp * a * e * Math.sin(ph + 6.2832 * fr * t); } }
      let c = 0; for (let i = 0; i < 0.012 * sr && i0 + i < len; i++) { c += ((rnd() * 2 - 1) - c) * 0.35; d[i0 + i] += c * noiseAmt * Math.exp(-i / (0.003 * sr)); }
    };
    strike(0.10, 0.5, [[180, 1], [413, 0.5], [731, 0.3]], 0.07, 0.9);                      // breech block back
    strike(0.42, 0.22, [[1380, 1], [2970, 0.6], [4630, 0.35]], 0.11, 0.4);                 // case hits the floor
    strike(0.55, 0.12, [[1420, 1], [3050, 0.5]], 0.08, 0.25);                              // and bounces
    breechBuf = ac.createBuffer(1, len, sr); breechBuf.getChannelData(0).set(d);
    return breechBuf;
  }
  // ---- loading the main gun (your own; heard inside the turret) ----
  // Heavy, greased steel moving against steel: it doesn't ring, it clunks. So every sound here is a short burst
  // of filtered noise (a dull body thud, a bright contact click), with at most a very brief, heavily damped
  // metallic edge. A gun: the round slides out of the rack, it's rammed home ("shunk", then the case rim seats),
  // and the breech block slams shut (CHUNK-clack) with the firing mechanism cocking just after. A magazine gun:
  // the empty magazine unlatched and pulled, a full one seated, the cocking handle racked. Bigger guns are slower
  // and lower. The buffer is laid out so the breech closes (or the magazine seats) LOAD_LEAD seconds in.
  const loadCache = new Map();
  const loadLead = (mm, clip) => (clip ? 1.05 : clamp(0.5 + mm * 0.004, 0.62, 1.15));
  function loadBuffer(mm, clip) {
    const key = (clip ? 'c' : 'g') + Math.round(mm / 10);
    if (loadCache.has(key)) return loadCache.get(key);
    const sr = ac.sampleRate, lead = loadLead(mm, clip), len = Math.ceil(sr * (lead + (clip ? 0.6 : 0.35))), d = new Float32Array(len), rnd = lcg(Math.round(mm * 17) + (clip ? 5 : 0));
    const heavy = clamp((mm - 20) / 130, 0, 1), low = 1 - 0.4 * heavy;
    // noise through a band (two one-pole low-passes subtracted), under an envelope: attack, then decay
    const burst = (at, amp, fLo, fHi, atk, dec) => {
      const i0 = Math.max(0, Math.floor(at * sr)), n = Math.min(len - i0, Math.ceil((atk + dec * 6) * sr));
      const kh = pole(fHi, sr), kl = pole(fLo, sr); let h1 = 0, h2 = 0, l1 = 0, l2 = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr, w = rnd() * 2 - 1;
        h1 += (w - h1) * kh; h2 += (h1 - h2) * kh; l1 += (w - l1) * kl; l2 += (l1 - l2) * kl;
        d[i0 + i] += (h2 - l2) * amp * Math.min(1, t / atk) * Math.exp(-Math.max(0, t - atk) / dec);
      }
    };
    // a dead metal edge: a couple of partials that die within a few tens of milliseconds
    const edge = (at, amp, f0, dec) => {
      const i0 = Math.floor(at * sr);
      for (const [r, a] of [[1, 1], [1.41, 0.7], [2.03, 0.45], [2.76, 0.25]]) {
        const fr = f0 * r * (0.97 + 0.06 * rnd()), ph = rnd() * 6.28;
        for (let i = 0; i0 + i < len; i++) { const t = i / sr, e = Math.exp(-t / dec); if (e < 0.003) break; d[i0 + i] += amp * a * e * Math.sin(ph + 6.2832 * fr * t); }
      }
    };
    // an impact: the body thud (heavy steel: deep and solid), the contact click, and the metal's clang, short
    // enough to stay a clank rather than a bell
    const hit = (at, amp, body, click, edgeF, edgeDec) => {
      burst(at, amp * 2.8, 20, body * 0.32, 0.003, 0.045 + 0.025 * heavy);   // thud: very deep
      burst(at, amp * 2.0, 15, 75, 0.004, 0.07 + 0.03 * heavy);              // sub punch under it
      burst(at, amp * 0.5, click * 0.25, click * 0.5, 0.0005, 0.006);        // click, dark
      if (edgeF) edge(at, amp * 0.4, edgeF * 0.35, edgeDec * 2.6);
    };
    // a slide: steady-ish friction for dur seconds
    const slide = (at, dur, amp, fLo, fHi) => burst(at, amp, fLo * 0.45, fHi * 0.45, dur * 0.35, dur * 0.25);
    if (clip) {
      // A magazine change: the empty box out and down, a full one in, the gun cocked. The magazine seats at
      // `lead` (when you're ready); the racking follows right after.
      const t0 = lead - 0.95;
      hit(t0, 0.35, 1400, 6000, 3200, 0.006);                                 // release catch: click
      slide(t0 + 0.02, 0.07, 0.25, 1200, 4000);                               // empty magazine pulled out
      // dropped: an empty steel box lands hollow on the floor plates and bounces twice
      hit(t0 + 0.12, 0.5, 520, 3500, 760, 0.03);
      hit(t0 + 0.12 + 0.085, 0.24, 560, 3500, 820, 0.022);
      hit(t0 + 0.12 + 0.14, 0.1, 600, 3500, 860, 0.015);
      // the full one lifted from the rack: its rounds shift and rattle inside
      for (let k = 0; k < 7; k++) { const at = lead - 0.48 + k * 0.022 + rnd() * 0.015; burst(at, 0.08 + 0.08 * rnd(), 2500, 7500, 0.0003, 0.004); }
      slide(lead - 0.13, 0.1, 0.32, 900, 3600);                              // slid into the feed
      hit(lead, 0.85, 650, 4500, 1700, 0.012);                                // seated: CLACK
      hit(lead + 0.016, 0.4, 1500, 7000, 3600, 0.005);                        // the latch snaps over
      slide(lead + 0.13, 0.1, 0.3, 1400, 5200);                               // cocking handle hauled back on its spring
      hit(lead + 0.24, 0.45, 600, 4000, 1400, 0.01);                          // hits the stop
      hit(lead + 0.33, 0.95, 480, 5000, 1250, 0.014);                         // let go: the bolt slams home
      hit(lead + 0.335, 0.3, 1600, 7500, 3300, 0.004);                        // and locks
    } else {
      const tRam = lead - 0.26 - 0.1 * heavy;
      slide(0.02, 0.14 + 0.06 * heavy, 0.12, 900 * low, 3500 * low);           // round out of the rack
      hit(0.12 + 0.05 * heavy, 0.18, 700 * low, 4000, 2600 * low, 0.01);     // brass taps the guard
      slide(tRam, 0.14 + 0.06 * heavy, 0.45, 500 * low, 2600 * low);          // rammed: shunk
      hit(tRam + 0.16 + 0.06 * heavy, 0.55, 380 * low, 2800 * low, 900 * low, 0.014);   // case rim seats
      hit(lead, 1.0, 320 * low, 3200, 650 * low, 0.02 + 0.01 * heavy);        // breech block: CHUNK
      hit(lead + 0.012, 0.55, 900 * low, 6000, 2100, 0.008);                  // its latch: clack
      hit(lead + 0.09 + 0.03 * heavy, 0.25, 1200, 7000, 3000, 0.006);         // firing pin cocks: tick
    }
    // inside a steel box: two very short reflections thicken it
    const out = Float32Array.from(d);
    for (const [ms, g] of [[2.7, 0.3], [6.1, 0.15]]) { const o = Math.floor(ms / 1000 * sr); for (let i = o; i < len; i++) out[i] += d[i - o] * g; }
    let pk = 0; for (const x of out) pk = Math.max(pk, Math.abs(x));
    const buf = ac.createBuffer(1, len, sr); buf.getChannelData(0).set(out.map(x => Math.tanh(1.2 * x / (pk || 1)) * 0.75));
    const r = { buf, lead }; loadCache.set(key, r);
    return r;
  }
  // play the loading of your gun so its breech closes `inSecs` from now (if that's less than the sequence's
  // lead-in, it starts part way through); slamOnly: just the closing, for a reload too quick to hear the rest
  api.load = (mm, clip, inSecs, slamOnly) => {
    if (!ac || api.muted) return;
    const { buf, lead } = loadBuffer(mm || 75, !!clip);
    const from = slamOnly ? Math.max(0, lead - 0.03) : Math.max(0, lead - inSecs);
    const src = ac.createBufferSource(), g = ac.createGain();
    src.buffer = buf; g.gain.value = 0.55; src.connect(g); g.connect(master);
    const wet = ac.createGain(); wet.gain.value = 0.11; g.connect(wet); wet.connect(verbIn);
    src.start(ac.currentTime + Math.max(0, inSecs - (lead - from)), from);
  };
  api.loadLead = loadLead;
  // the repair kit: a wrench ratcheting a few quick turns, a couple of solid knocks, and a heavy clank as the
  // last part goes home (the same dead, heavy metal as the loading sounds)
  let kitBuf = null;
  // rain: a soft, steady hiss of filtered noise, faded in and out as the battle's weather says (on: loudness, 0 = off)
  let rainNode = null;
  // Truck horns, sustained: horn(id, h, v, pan) keeps that truck's horn sounding at loudness v (0 = let go), where
  // h is its nation's entry in support.js HORNS. Called every frame for each truck that's honking.
  const horns = new Map(), HORN_LEVEL = 0.055;   // its loudness up close: well under a gun, a little over the engine
  api.horn = (id, h, v, pan = 0) => {
    if (!ac) return;
    let n = horns.get(id);
    if (v > 0.01 && !api.muted && !n) {
      const t = ac.currentTime;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = h.tone; lp.Q.value = 1.2;
      const body = ac.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 1100; body.gain.value = 6; body.Q.value = 1.4;
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t);
      const p = ac.createStereoPanner ? ac.createStereoPanner() : null;
      const trem = ac.createGain(); trem.gain.value = 1 - h.buzz * 0.5;      // the diaphragm's rattle: a fast tremolo
      const lfo = ac.createOscillator(); lfo.frequency.value = 55 + Math.random() * 10;
      const lfoG = ac.createGain(); lfoG.gain.value = h.buzz * 0.5;
      lfo.connect(lfoG); lfoG.connect(trem.gain); lfo.start(t);
      const oscs = [lfo];
      for (const f of h.tones) {
        const o = ac.createOscillator(); o.type = h.wave;
        o.frequency.setValueAtTime(f * 0.97, t); o.frequency.linearRampToValueAtTime(f, t + 0.04);   // it comes up to pitch
        o.connect(trem); o.start(t); oscs.push(o);
      }
      trem.connect(lp); lp.connect(body); body.connect(g);
      if (p) { g.connect(p); p.connect(master); } else g.connect(master);
      const wet = ac.createGain(); wet.gain.value = 0.25; g.connect(wet); wet.connect(verbIn);
      n = { g, p, oscs, wet, lvl: HORN_LEVEL / Math.sqrt(h.tones.length) };   // two-note horns aren't twice as loud
      horns.set(id, n);
    }
    if (!n) return;
    const t = ac.currentTime;
    if (v > 0.01 && !api.muted) {
      n.g.gain.setTargetAtTime(n.lvl * v, t, 0.012);
      if (n.p) n.p.pan.setTargetAtTime(clamp(pan, -1, 1), t, 0.05);
      n.wet.gain.setTargetAtTime(0.15 + 0.6 * (1 - v), t, 0.05);
    } else {   // let go: a quick release, then tear it down
      n.g.gain.setTargetAtTime(0.0001, t, 0.015);
      for (const o of n.oscs) o.stop(t + 0.12);
      horns.delete(id);
    }
  };
  api.hornIds = () => [...horns.keys()];
  api.rain = on => {
    if (!ac) return;
    if (!rainNode && on) {
      const src = ac.createBufferSource(); src.buffer = noise; src.loop = true;
      const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
      const g = ac.createGain(); g.gain.value = 0;
      src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(master); src.start();
      rainNode = { g };
    }
    if (rainNode) rainNode.g.gain.setTargetAtTime(on && !api.muted ? 0.022 * on : 0, ac.currentTime, 0.8);
  };
  // thunder (k 0..1: how near the strike was). Everything is deep, filtered noise, nothing bright: a near strike
  // opens with a heavy clap (a dull, broadband crash) and a low, gritty crackle; then the rumble, brown noise whose
  // low-pass falls as it rolls, swelling and fading in uneven waves over 4-9 s (the sound arriving from different
  // parts of the bolt) with a slow, irregular flutter, panned off to one side, with reverb. Far strikes only rumble.
  let brown = null;
  api.thunder = k => {
    if (!ac || api.muted) return;
    const t0 = ac.currentTime + 0.02, out = ac.createGain(), vol = 0.7 + 0.6 * k;
    out.gain.value = vol;
    const pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
    if (pan) { pan.pan.value = rand(-0.6, 0.6); out.connect(pan); pan.connect(master); } else out.connect(master);
    const send = ac.createGain(); send.gain.value = 0.6; out.connect(send); send.connect(verbIn);
    if (!brown) {   // brown (red) noise: deep and soft, 6 s, looped
      const len = ac.sampleRate * 6; brown = ac.createBuffer(1, len, ac.sampleRate);
      const d = brown.getChannelData(0); let v = 0;
      for (let i = 0; i < len; i++) { v = (v + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = v * 3.5; }
    }
    const src = (buf, dur, rate = 1) => { const n = ac.createBufferSource(); n.buffer = buf; n.loop = true; n.playbackRate.value = rate; n.start(t0, rand(0, 1.5)); n.stop(t0 + dur); return n; };
    const filt = (type, f, q) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    // the rumble, its gain shaped by uneven rolls and multiplied by a slow random flutter
    const dur = 4 + 5 * rand(0.5, 1) * (0.6 + 0.4 * k), r = src(brown, dur + 0.2);
    const lp = filt('lowpass', 0, 0.6);
    lp.frequency.setValueAtTime(320 + 380 * k, t0); lp.frequency.exponentialRampToValueAtTime(90, t0 + dur);   // high enough for laptop speakers
    const rg = ac.createGain(); rg.gain.setValueAtTime(0.0001, t0);
    rg.gain.exponentialRampToValueAtTime(1, t0 + (k > 0.75 ? 0.25 : rand(0.6, 1.2)));
    let t = t0 + 0.5, lvl = 1;
    const waves = 2 + Math.floor(rand(0, 4));
    for (let i = 0; i < waves && t < t0 + dur - 1; i++) {
      t += rand(0.6, 1.6); lvl *= rand(0.6, 0.88);
      rg.gain.exponentialRampToValueAtTime(Math.max(0.05, lvl * rand(0.35, 0.6)), t);
      t += rand(0.35, 0.8); rg.gain.exponentialRampToValueAtTime(lvl, t);
    }
    rg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const flutter = ac.createGain(); flutter.gain.value = 0.7;
    const mod = src(noise, dur + 0.2, 0.002), modLp = filt('lowpass', 5, 0.5), modG = ac.createGain(); modG.gain.value = 1.2;
    mod.connect(modLp); modLp.connect(modG); modG.connect(flutter.gain);
    r.connect(lp); lp.connect(rg); rg.connect(flutter); flutter.connect(out);
    if (k > 0.75) {
      // near: the clap, a dull crash with its top cut off (no hiss), and under it a deep thump
      const c = src(noise, 1.4), clp = filt('lowpass', 900, 0.5);
      const cg = ac.createGain(); cg.gain.setValueAtTime(0.0001, t0); cg.gain.exponentialRampToValueAtTime(0.9, t0 + 0.015);
      cg.gain.exponentialRampToValueAtTime(0.001, t0 + 1.3);
      c.connect(clp); clp.connect(cg); cg.connect(out);
      const b = src(brown, 1.8), blp = filt('lowpass', 110, 0.7);
      const bg = ac.createGain(); bg.gain.setValueAtTime(0.0001, t0); bg.gain.exponentialRampToValueAtTime(1.6, t0 + 0.03);
      bg.gain.exponentialRampToValueAtTime(0.001, t0 + 1.7);
      b.connect(blp); blp.connect(bg); bg.connect(out);
      // a low, gritty crackle as the bolt's nearer branches arrive
      const tr = src(brown, 2), bp = filt('bandpass', 230, 0.7);
      const tg = ac.createGain(); tg.gain.setValueAtTime(0.0001, t0);
      for (let x = 0.05; x < 1.8; x += rand(0.04, 0.12)) tg.gain.linearRampToValueAtTime(rand(0.2, 1) * (1 - x / 1.8), t0 + x);   // ramps, not steps: no clicks
      tg.gain.linearRampToValueAtTime(0, t0 + 1.9);
      tr.connect(bp); bp.connect(tg); tg.connect(out);
    }
    setTimeout(() => { try { out.disconnect(); send.disconnect(); if (pan) pan.disconnect(); } catch (e) { /* gone */ } }, (dur + 4) * 1000);
  };
  api.kit = () => {
    if (!ac || api.muted) return;
    if (!kitBuf) {
      const sr = ac.sampleRate, len = Math.ceil(sr * 1.0), d = new Float32Array(len), rnd = lcg(909);
      const burst = (at, amp, fLo, fHi, atk, dec) => {
        const i0 = Math.floor(at * sr), n = Math.min(len - i0, Math.ceil((atk + dec * 6) * sr)), kh = pole(fHi, sr), kl = pole(fLo, sr);
        let h1 = 0, h2 = 0, l1 = 0, l2 = 0;
        for (let i = 0; i < n; i++) { const t = i / sr, w = rnd() * 2 - 1; h1 += (w - h1) * kh; h2 += (h1 - h2) * kh; l1 += (w - l1) * kl; l2 += (l1 - l2) * kl; d[i0 + i] += (h2 - l2) * amp * Math.min(1, t / atk) * Math.exp(-Math.max(0, t - atk) / dec); }
      };
      const edge = (at, amp, f0, dec) => { const i0 = Math.floor(at * sr); for (const [r, a] of [[1, 1], [1.41, 0.7], [2.03, 0.45]]) { const fr = f0 * r, ph = rnd() * 6.28; for (let i = 0; i0 + i < len; i++) { const t = i / sr, e = Math.exp(-t / dec); if (e < 0.003) break; d[i0 + i] += amp * a * e * Math.sin(ph + 6.2832 * fr * t); } } };
      const hit = (at, amp, body, click, eF, eD) => { burst(at, amp * 2.6, 20, body, 0.003, 0.04); burst(at, amp * 1.8, 15, 75, 0.004, 0.06); burst(at, amp * 0.5, click * 0.25, click * 0.5, 0.0005, 0.006); edge(at, amp * 0.4, eF, eD); };
      for (let k = 0; k < 7; k++) burst(0.02 + k * 0.045 + rnd() * 0.008, 0.35, 900, 3200, 0.0004, 0.004);   // ratchet
      hit(0.38, 0.45, 160, 2400, 420, 0.03);
      hit(0.5, 0.35, 180, 2600, 470, 0.025);
      hit(0.66, 1.0, 120, 2200, 330, 0.05);                                                                   // home
      const out = Float32Array.from(d);
      for (const [ms, g] of [[2.7, 0.3], [6.1, 0.15]]) { const o = Math.floor(ms / 1000 * sr); for (let i = o; i < len; i++) out[i] += d[i - o] * g; }
      let pk = 0; for (const x of out) pk = Math.max(pk, Math.abs(x));
      kitBuf = ac.createBuffer(1, len, sr); kitBuf.getChannelData(0).set(out.map(x => Math.tanh(1.2 * x / (pk || 1)) * 0.75));
    }
    const src = ac.createBufferSource(), g = ac.createGain(); src.buffer = kitBuf; g.gain.value = 0.42; src.connect(g); g.connect(master); src.start();
  };

  // p: { mm, v, brake, mg }; vol at the source; dn 0..1 distance; x = { pan, flyby (0..1 how close the shell
  // passes, or 0), own }
  function playGun(p, vol, dn, x) {
    const own = !!x.own, band = own || dn < 0.2 ? 0 : dn < 0.5 ? 1 : 2;
    const t = ac.currentTime + 0.005 + (own ? 0 : dn * 0.6);           // sound travels: far shots arrive late
    const out = ac.createGain(); out.gain.value = vol;
    let node = out;
    if (ac.createStereoPanner && !own) { const pn = ac.createStereoPanner(); pn.pan.value = clamp(x.pan || 0, -0.85, 0.85); out.connect(pn); node = pn; }
    node.connect(master);
    const wet = ac.createGain(); wet.gain.value = 0.22 + 0.75 * dn; node.connect(wet); wet.connect(verbIn);
    const src = ac.createBufferSource(); src.buffer = shotBuffer(p, band);
    // calibre pitch: small cannon play back higher and tighter, big guns lower and longer (MGs keep their own voices)
    const calRate = p.mg ? 1 : clamp(Math.pow(75 / p.mm, 0.22), 0.82, 1.3);
    src.playbackRate.value = calRate * (0.97 + Math.random() * 0.06);
    src.connect(out); src.start(t);
    if (own && !p.mg) { const b = ac.createBufferSource(), g = ac.createGain(); b.buffer = breechBuffer(); g.gain.value = 0.55; b.connect(g); g.connect(master); b.start(t); }
    // a shell passing close: its snap arrives well before the gun's report
    if (x.flyby > 0) {
      const c = ac.createBufferSource(), g = ac.createGain(); c.buffer = crackBuffer(!p.mg && p.mm >= 60);
      g.gain.value = 0.42 * x.flyby * (p.mg ? 0.45 : 1); c.playbackRate.value = 0.95 + Math.random() * 0.1;
      c.connect(g); g.connect(node); c.start(ac.currentTime + 0.005 + dn * 0.6 * 0.3);
    }
  }

  // ---- sound recipes ----
  const R = {
    // S: 1 a rack's rocket .. 1.8 the Sturmtiger's 380mm: lower, longer, with a heavy launch thump
    // a Katyusha rocket leaving its rail: the 'Stalin organ' howl. Detuned voices like organ pipes shriek up as the
    // motor lights, then wail slowly down, warbling as the motor chugs, over a rushing roar. One every moment or
    // so (they fire one after another) and the howls run together into one long, rising and falling wail.
    launch(o0) {
      // muffled: it all goes through a low-pass (cutoff Hz), the launchers being well back behind the lines
      const MUFFLE = 900, mf = ac.createBiquadFilter(); mf.type = 'lowpass'; mf.frequency.value = MUFFLE; mf.Q.value = 0.5;
      mf.connect(o0.out);
      const o = { out: mf, t: o0.t };
      const t = o.t, dur = 1.9;
      for (const [f, v] of [[340, 0.1], [353, 0.09], [512, 0.065], [684, 0.04]]) {
        const s = ac.createOscillator(); s.type = 'sawtooth';
        s.frequency.setValueAtTime(f * 0.55, t);
        s.frequency.exponentialRampToValueAtTime(f * 1.9, t + 0.35);    // the shriek as it lights
        s.frequency.exponentialRampToValueAtTime(f * 1.25, t + dur);    // and the long wail down
        const lfo = ac.createOscillator(), lg = ac.createGain();       // the motor's chugging warble
        lfo.frequency.value = 15 + Math.random() * 8; lg.gain.value = f * 0.05;
        lfo.connect(lg); lg.connect(s.frequency);
        const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 2.2; bp.Q.value = 0.9;
        const g = ac.createGain(); env(g, t, v, 0.12, dur);
        s.connect(bp); bp.connect(g); g.connect(o.out);
        s.start(t); lfo.start(t); s.stop(t + dur + 0.2); lfo.stop(t + dur + 0.2);
      }
      nz(o, 'bandpass', 700, 2400, 0.4, 0.4, 0.05, 1.6);              // the motor's rushing roar
      nz(o, 'lowpass', 1200, 300, 1.5, 0.5, 0.03, 1.5, true);
    },
    flare(o) {   // a star shell bursting overhead: a sharp crack, then the flare catching with a long fizzing hiss
      nz(o, 'lowpass', 2400, 300, 0.25, 0.9, 0.002, 0.3, true);
      osc(o, 'sine', 160, 60, 0.2, 0.5, 0.002, 0.25);
      nz(o, 'highpass', 3200, 5200, 2.2, 0.32, 0.25, 2.2, false, 0.12);
      nz(o, 'bandpass', 1400, 900, 2.2, 0.16, 0.3, 2.0, false, 0.15);
    },
    rocket(o, S = 1) {
      const L = Math.min(1.8, S);
      osc(o, 'sine', 95 / L, 40 / L, 0.3 * L, 0.9, 0.003, 0.35 * L);
      nz(o, 'bandpass', 350 / L, 2600 / L, 0.9 * L, 0.55, 0.06, 1.1 * L);          // shriek
      nz(o, 'lowpass', 900 / L, 180 / L, 1.1 * L, 0.8 * L, 0.02, 1.4 * L, true);  // roar
      if (L > 1.2) {                                                             // the motor lighting in the tube
        nz(o, 'lowpass', 2400, 160, 0.25, 1.4, 0.001, 0.4, true);
        osc(o, 'sine', 58, 24, 0.5, 1.6, 0.002, 0.7);
      }
    },
    // Explosion, built the way a real one sounds: a near-instant shock crack, a saturated blast that darkens
    // as it expands, a ground thump you feel more than hear, fragments and dirt pattering down at random,
    // then a long rumble and a late echo off the steppe. Every layer is randomised a little so no two
    // explosions sound alike. S = size (0.7 small HE shell .. 1.8 ammo dump / depot).
    boom(o, S) {
      const j = (a = 0.15) => 1 + (Math.random() * 2 - 1) * a;       // jitter
      const L = Math.min(1.6, S);                                     // length scale
      nz(o, 'lowpass', 14000, 14000, 0, 1.7, 0.0005, 0.018 * j(), true);              // shock front: a hard crack
      nz(o, 'highpass', 2200 * j(), 2200, 0, 0.7, 0.001, 0.05 * L);                   // its bright edge
      nz(o, 'lowpass', 3800 * j(), 85 / L, 0.28 * L * j(), 2.0, 0.002, 0.55 * L * j(), true); // blast, darkening as it spreads
      nz(o, 'bandpass', 190 * j(), 85, 0.35, 1.3, 0.003, 0.45 * L, true);            // the air "whump"
      osc(o, 'sine', 62 * j(0.2), 21, 0.5 * L, 2.7, 0.002, 0.9 * L * j());            // chest punch
      osc(o, 'sine', 38 * j(0.2), 14, 0.9 * L, 1.7, 0.006, 1.5 * L * j(), 0.02);     // ground heave
      // fragments, dirt and stones landing: short random ticks thinning out over ~1 s
      const n = Math.round(9 + 7 * L);
      for (let k = 0; k < n; k++) {
        const at = 0.04 + Math.pow(Math.random(), 1.6) * (0.9 * L), f = 1200 + Math.random() * 3200;
        nz(o, 'bandpass', f, f * 0.8, 0.03, 0.22 * (1 - at / (1.2 * L)) * j(0.4), 0.001, 0.015 + Math.random() * 0.03, false, at);
      }
      nz(o, 'bandpass', 2400 * j(), 1100, 1.2, 0.12, 0.25, 1.3 * L, false, 0.25);     // fine dust and grit settling
      nz(o, 'lowpass', 220 * j(), 70, 3, 1.0, 0.05, 3.4 * L * j(), false, 0.05);     // rolling rumble
      nz(o, 'lowpass', 320, 120, 1.5, 0.45, 0.06, 2.2 * L, false, 0.45 + Math.random() * 0.35); // echo off the steppe
    },
    // a mortar firing: the bomb dropped down the tube, a hollow "thoonk" rather than a gun's crack
    mortar(o) {
      nz(o, 'lowpass', 900, 220, 0.15, 1.2, 0.002, 0.28, true);
      osc(o, 'sine', 150, 70, 0.12, 0.9, 0.002, 0.22);
      nz(o, 'bandpass', 1700, 900, 0.05, 0.35, 0.001, 0.08);
    },
    // a mortar bomb coming down (S: seconds until it lands). Not a clean tone: air rushing past the fins, with a
    // breathy whistle in it. The pitch sags slowly and then drops faster near the end (the Doppler shift as it comes
    // in), it wavers a little as the fins wobble, it swells hard over the last moments, and it stops dead on impact.
    whistle(o, S) {
      const d = Math.max(0.5, S), t = o.t, end = t + d, N = 64;
      const f0 = 1350 + Math.random() * 450, f1 = f0 * (0.36 + Math.random() * 0.08);
      const pitch = new Float32Array(N), gainC = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const u = i / (N - 1);
        pitch[i] = f0 * Math.pow(f1 / f0, Math.pow(u, 1.8));   // slow at first, falling faster as it arrives
        gainC[i] = 0.004 + Math.pow(u, 2.6);                     // faint, then swelling into the impact
      }
      const bus = ac.createGain(); bus.gain.setValueAtTime(0, t); bus.gain.setValueCurveAtTime(gainC, t, d);
      bus.gain.setValueAtTime(0, end + 0.01);   // cut off as it hits (the burst covers it)
      bus.connect(o.out);
      // the fins wobbling: a slow uneven waver on the pitch
      const lfo = ac.createOscillator(); lfo.frequency.value = 5 + Math.random() * 3;
      const lfoG = ac.createGain(); lfoG.gain.value = f0 * 0.012; lfo.connect(lfoG);
      // the whistle: a soft, slightly hollow tone (a sine, with a little of a triangle an octave down)
      const tone = ac.createOscillator(); tone.type = 'sine';
      tone.frequency.setValueCurveAtTime(pitch, t, d); lfoG.connect(tone.frequency);
      const toneG = ac.createGain(); toneG.gain.value = 0.11; tone.connect(toneG); toneG.connect(bus);
      const low = ac.createOscillator(); low.type = 'triangle';
      low.frequency.setValueCurveAtTime(pitch.map(p => p / 2), t, d);
      const lowG = ac.createGain(); lowG.gain.value = 0.035; low.connect(lowG); lowG.connect(bus);
      // the breath in it: noise through a narrow band riding on the same pitch
      const n1 = ac.createBufferSource(); n1.buffer = noise; n1.loop = true;
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 14;
      bp.frequency.setValueCurveAtTime(pitch, t, d); lfoG.connect(bp.frequency);
      const n1G = ac.createGain(); n1G.gain.value = 0.9; n1.connect(bp); bp.connect(n1G); n1G.connect(bus);
      // and the rush of air, broader and lower, coming up under it at the end
      const n2 = ac.createBufferSource(); n2.buffer = noise; n2.loop = true;
      const lp = ac.createBiquadFilter(); lp.type = 'bandpass'; lp.Q.value = 0.8;
      lp.frequency.setValueAtTime(1800, t); lp.frequency.exponentialRampToValueAtTime(600, end);
      const n2G = ac.createGain(); n2G.gain.setValueAtTime(0.0001, t);
      n2G.gain.exponentialRampToValueAtTime(0.02, t + d * 0.6); n2G.gain.exponentialRampToValueAtTime(0.18, end);
      n2.connect(lp); lp.connect(n2G); n2G.connect(bus);
      for (const src of [lfo, tone, low, n1, n2]) { src.start(t, src.buffer ? Math.random() * 1.5 : 0); src.stop(end + 0.05); }
    },
    // an artillery shell coming in (S: seconds until it lands): not a mortar bomb's long falling whistle but a fast,
    // tearing zip, air ripping past a fast shell, that rises sharply and falls in pitch as it arrives (Doppler),
    // stopping dead on impact
    zip(o, S) {
      const d = Math.max(0.15, S), t = o.t, end = t + d, N = 32;
      const bus = ac.createGain(), gc = new Float32Array(N), fc = new Float32Array(N);
      for (let i = 0; i < N; i++) { const u = i / (N - 1); gc[i] = 0.01 + Math.pow(u, 2.2); fc[i] = 4200 * Math.pow(900 / 4200, Math.pow(u, 1.6)); }
      bus.gain.setValueAtTime(0, t); bus.gain.setValueCurveAtTime(gc, t, d); bus.gain.setValueAtTime(0, end + 0.01);
      bus.connect(o.out);
      // the rip: noise through a resonant band riding down with the pitch
      const n1 = ac.createBufferSource(); n1.buffer = noise; n1.loop = true;
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 5; bp.frequency.setValueCurveAtTime(fc, t, d);
      const n1G = ac.createGain(); n1G.gain.value = 1.4; n1.connect(bp); bp.connect(n1G); n1G.connect(bus);
      // a thin tearing tone in it, a little rough
      const tone = ac.createOscillator(); tone.type = 'sawtooth'; tone.frequency.setValueCurveAtTime(fc.map(f => f * 0.45), t, d);
      const tlp = ac.createBiquadFilter(); tlp.type = 'lowpass'; tlp.frequency.value = 2600;
      const toneG = ac.createGain(); toneG.gain.value = 0.05; tone.connect(tlp); tlp.connect(toneG); toneG.connect(bus);
      for (const src of [n1, tone]) { src.start(t, src.buffer ? Math.random() * 1.5 : 0); src.stop(end + 0.05); }
    },
    hit(o) {                                                                   // penetration: crunch of steel
      nz(o, 'bandpass', 1900, 450, 0.15, 1.0, 0.001, 0.18, true);
      osc(o, 'sine', 220, 70, 0.15, 0.8, 0.002, 0.18);
    },
    ricochet(o, S) { playArmour(o, true, 1, S); },                                            // glancing strike, then the round tumbles away
    bounce(o, S, own, ric) {                                                   // shell off your own armour: a heavy bell-like clang
      nz(o, 'lowpass', 5000, 900, 0.05, 1.3, 0.001, 0.07, true);
      for (const [f, v, d] of [[190, 0.75, 0.9], [447, 0.4, 0.7], [863, 0.28, 0.55], [1390, 0.16, 0.4]]) osc(o, 'sine', f, f * 0.985, d, v, 0.002, d);
      osc(o, 'sine', 95, 50, 0.2, 1.0, 0.003, 0.25);
      if (ric) playArmour(o, true, 0.5);                                              // and the round tumbling off
    },
    clank(o, S) { playArmour(o, false, 1, S); },                               // stopped by the armour: a heavy steel knock
  };
  // how steeply each kind fades over its range (HEAR): loudness x (1 - dn)^this. Most sounds 1.5; a shell's zip is
  // only a loud tear close by, fading fast to a faint hiss
  const FALL = { zip: 2.6 };
  const COST = { launch: 1.2, flare: 1, mortar: 0.6, whistle: 0.4, zip: 0.4, ricochet: 0.8, bounce: 1.5, cannon: 1, boom: 4, rocket: 1.5, mg: 0.3, hit: 0.6, clank: 0.6, reload: 0.5 };

  // vol: loudness at the source; dn: 0 (on top of you) .. 1 (edge of hearing)
  api.play = (kind, vol = 1, dn = 0, S = 1, own = false, x1) => {
    if (!ac || api.muted || dn >= 1 || budget > 14) return;
    const v = vol * Math.pow(1 - dn, FALL[kind] || 1.5);
    if (v < 0.015) return;
    budget += COST[kind] || 1;
    if (kind === 'cannon' || kind === 'mg') {
      const x = x1 || {}, mm = kind === 'mg' ? Math.round(x.cal || 8) : x.mm || Math.round(75 * Math.pow(S, 1 / 0.55));
      playGun({ mm, v: kind === 'mg' ? 1.6 : x.v || 1.2, brake: !!x.brake, mg: kind === 'mg', type: kind === 'mg' ? x.mgt || '' : '' }, v, dn, { pan: x.pan, flyby: x.flyby, own });
      return;
    }
    // sound travels: far shots arrive late. A zip is timed to its shell's explosion (boom), so it's delayed by the
    // same distance on the boom's scale, and never arrives after its own burst
    const o = voice(v, dn, dn * 0.6 * (kind === 'zip' ? HEAR.zip / HEAR.boom : 1), kind === 'launch' && x1 ? x1.pan : 0);
    R[kind](o, S, own, x1);
  };
  // aircraft passing: n single engines' worth of rough, slightly detuned drone (they beat against each other), with
  // the propellers' throb on it and a low rumble under it. gains: its loudness over its dur seconds (nearer: louder).
  // fx (optional, curves over the same dur, see planePass): rate, the Doppler pitch ratio (high coming in, dropping
  // hard as they go over); pan, left/right; near, 0..1 how close, which opens up the engine's snarl (distance takes
  // the highs) and brings in the tearing rush of air over the airframes.
  api.planes = (gains, dur, n = 1, fx = null) => {
    if (!ac || api.muted) return;
    const t = ac.currentTime, srcs = [];
    const curveOf = (arr, f) => Float32Array.from(arr, f);
    const out = ac.createGain(); out.gain.setValueCurveAtTime(gains, t, dur);
    let dst = master;
    if (fx && fx.pan && ac.createStereoPanner) {
      const pn = ac.createStereoPanner(); pn.pan.setValueCurveAtTime(curveOf(fx.pan, p => clamp(p, -0.9, 0.9)), t, dur);
      pn.connect(master); dst = pn;
    }
    out.connect(dst);
    const rv = ac.createGain(); rv.gain.value = 0.35; out.connect(rv); rv.connect(verbIn);
    const throb = ac.createGain(); throb.gain.value = 0.75; throb.connect(out);
    const lfo = ac.createOscillator(), lg = ac.createGain(), lfoHz = 7 + Math.random() * 2; lg.gain.value = 0.25;
    if (fx && fx.rate) lfo.frequency.setValueCurveAtTime(curveOf(fx.rate, r => lfoHz * r), t, dur); else lfo.frequency.value = lfoHz;
    lfo.connect(lg); lg.connect(throb.gain); srcs.push(lfo);
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.4; lp.connect(throb);
    if (fx && fx.near) lp.frequency.setValueCurveAtTime(curveOf(fx.near, k => 300 + 2400 * k * k), t, dur); else lp.frequency.value = 380;
    for (let i = 0; i < Math.min(4, n); i++) {
      const o = ac.createOscillator(), g = ac.createGain(), f0 = 76 + i * 1.6 + Math.random() * 1.4;
      o.type = 'sawtooth'; g.gain.value = 0.2;
      if (fx && fx.rate) o.frequency.setValueCurveAtTime(curveOf(fx.rate, r => f0 * r), t, dur); else o.frequency.value = f0;
      o.connect(g); g.connect(lp); srcs.push(o);
    }
    const nz1 = ac.createBufferSource(), nf = ac.createBiquadFilter(), ng = ac.createGain();
    nz1.buffer = noise; nz1.loop = true; nf.type = 'lowpass'; nf.frequency.value = 160; ng.gain.value = 0.5;
    if (fx && fx.rate) nz1.playbackRate.setValueCurveAtTime(fx.rate, t, dur);
    nz1.connect(nf); nf.connect(ng); ng.connect(out); srcs.push(nz1);
    if (fx && fx.near) {   // the rush of air: a band of noise riding the Doppler, only there when they're close
      const nz2 = ac.createBufferSource(), bf = ac.createBiquadFilter(), wg = ac.createGain();
      nz2.buffer = noise; nz2.loop = true; bf.type = 'bandpass'; bf.Q.value = 0.9;
      bf.frequency.setValueCurveAtTime(curveOf(fx.rate || fx.near, r => 900 * (fx.rate ? r : 1)), t, dur);
      wg.gain.setValueCurveAtTime(curveOf(fx.near, k => 0.0001 + 1.6 * Math.pow(k, 2.5)), t, dur);
      nz2.connect(bf); bf.connect(wg); wg.connect(out); srcs.push(nz2);
    }
    for (const src of srcs) { src.start(t, src.buffer ? Math.random() * 1.5 : 0); src.stop(t + dur + 0.05); }
  };
  // UI tick: a tiny burst of filtered noise, like a switch or dial click. One tick per entry in `at`
  // (seconds from now), so [0, 0.05] is a quick double tick.
  api.click = (at = [0], freq = 3400, vol = 0.14) => {
    if (!ac || api.muted) return;
    for (const dt0 of at) {
      const t = ac.currentTime + dt0;
      const src = ac.createBufferSource(); src.buffer = noise;
      const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 4;
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.001); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.014);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t, Math.random() * 1.5); src.stop(t + 0.03);
    }
  };
  api.tone = (freqs, dur = 0.12, vol = 0.12) => {
    if (!ac || api.muted) return;
    freqs.forEach((fr, i) => {
      const t = ac.currentTime + i * dur * 0.8;
      const o = ac.createOscillator(); o.type = 'square'; o.frequency.value = fr;
      const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur);
    });
  };
  // own engine: low diesel/petrol rumble that climbs with speed
  api.engine = (on, spd) => {
    if (!ac) return;
    if (!engine) {
      const g = ac.createGain(); g.gain.value = 0;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160; lp.Q.value = 2;
      const o1 = ac.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 32;
      const o2 = ac.createOscillator(); o2.type = 'square'; o2.frequency.value = 16.3;
      const lfo = ac.createOscillator(); lfo.frequency.value = 9;
      const lg = ac.createGain(); lg.gain.value = 3; lfo.connect(lg); lg.connect(o1.frequency);
      o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(master);
      o1.start(); o2.start(); lfo.start();
      engine = { g, lp, o1, o2, lfo };
    }
    const t = ac.currentTime;
    engine.g.gain.setTargetAtTime(on ? (0.07 + 0.11 * spd) * SET.engine : 0, t, 0.25);
    engine.o1.frequency.setTargetAtTime(30 + 30 * spd, t, 0.5);
    engine.o2.frequency.setTargetAtTime(15 + 15 * spd, t, 0.5);
    engine.lfo.frequency.setTargetAtTime(7 + 10 * spd, t, 0.5);
    engine.lp.frequency.setTargetAtTime(140 + 260 * spd, t, 0.5);
  };
  return api;
})();
if (!SET.sound) Sound.toggle();   // remembered from last time
// Your gun's loading sound. The server only says when you're loaded, so the countdown (you.rl, 1 -> 0) is
// watched: its rate gives the time left, and the sequence starts early enough that the breech closes on zero.
const ld = { rl: 0, t: 0, rate: 0, played: true };
function trackLoading(y) {
  const t = performance.now() / 1000, cls = y && clsByIdx(y.c), g = cls && cls.guns[0];
  const rl = y && y.alive && g && g.main ? y.rl || 0 : 0;
  if (rl > ld.rl + 0.05) { ld.played = false; ld.rate = 0; }                     // a new reload began
  else if (rl > 0 && ld.rl > rl && t > ld.t) {
    const r = (ld.rl - rl) / (t - ld.t);
    ld.rate = ld.rate ? ld.rate * 0.7 + r * 0.3 : r;
  }
  ld.rl = rl; ld.t = t;
  if (ld.played || rl <= 0 || !ld.rate) return;
  const left = rl / ld.rate, lead = Sound.loadLead(g.mm || 75, !!g.clip);
  if (left <= lead + 0.05) { ld.played = true; Sound.load(g.mm || 75, !!g.clip, left); }
}
function loadDone() {
  if (ld.played) return;                       // already heard it coming
  ld.played = true;
  const cls = you && clsByIdx(you.c), g = cls && cls.guns[0];
  if (g) Sound.load(g.mm || 75, !!g.clip, 0, true);
}
// bake the gun sounds of everything on the field before they're first heard
let warmT = 0;
function warmGunSounds(dt) {
  if ((warmT -= dt) > 0) return;
  warmT = 2;
  for (const t of vTanks) {
    const g = t.cls && t.cls.guns.find(q => q.kind === 'shell');
    if (g && g.mm) Sound.prewarm({ mm: g.mm, v: g.spd, brake: !!g.brake });
    for (const m of (t.cls && t.cls.mgs) || []) Sound.prewarm({ mm: Math.round(m.cal || 8), v: 1.6, brake: false, mg: true, type: m.t });
  }
}
// how far each sound carries (world units); guns carry 1.5x as far as they used to
const HEAR = { launch: 5700, flare: 3000, mortar: 2600, whistle: 650, zip: 2000, ricochet: 2200, bounce: 400, cannon: 5700, boom: 3800, rocket: 3000, mg: 3000, hit: 1500, clank: 1500, reload: 400 };
// everyone else's guns (main guns, MGs, rockets) play at this fraction of their volume, so your own stand out
const GUN_SOUNDS = { cannon: 1, mg: 1, rocket: 1 };   // at SET.otherGuns of their volume (settings; default 0.65)
// the battle is heard once you've joined it, and from the choose-a-side menu over it; not from the theatre map
const hearBattle = () => !!you || (connected && !ui.menu.classList.contains('hidden'));
function soundAt(kind, x, y, vol = 1, S = 1, own = false, x1) {
  if (!hearBattle()) return;
  // small guns don't carry as far as big ones
  const reach = (HEAR[kind] || 1600) * (kind === 'cannon' ? clamp(S, 0.5, 1.4) : 1);
  const dn = own ? 0 : Math.hypot(x - cam.x, y - cam.y) / reach;
  if (!own && GUN_SOUNDS[kind]) vol *= SET.otherGuns;
  if ((kind === 'cannon' || kind === 'mg') && !own) {
    x1 = Object.assign({}, x1, { pan: (x - cam.x) / 1400 });
    // a supersonic round (MG bullets, fast AT guns) aimed past you: how close its path comes, ahead of the muzzle
    const fast = kind === 'mg' || (x1.v || 0) >= 1.3;
    if (fast && x1.a !== undefined) {
      const dx = cam.x - x, dy = cam.y - y, along = dx * Math.cos(x1.a) + dy * Math.sin(x1.a);
      const side = Math.abs(-dx * Math.sin(x1.a) + dy * Math.cos(x1.a));
      x1.flyby = along > 150 && along < 3500 && side < 380 ? 1 - side / 380 : 0;
    }
  }
  Sound.play(kind, vol, dn, S, own, x1);
}

// =====================================================================
// Network
// =====================================================================
let ws = null, connected = false;
let snaps = [];             // received snapshots, oldest first
let eventQ = [];            // {tm, e} waiting for render time to reach them
let offset = null;          // serverTime - localTime estimate
let renderT = 0;
let you = null, sp = null;
// conquest state from the server: per point [prog -1..1, owner 0/1/2, contested], tickets, battle phase
// per point: [prog, owner, contested, active, axis in zone, allies in zone, attacker may take, defender may take]
// (owner 1 = axis, 2 = allies; prog +1 = axis). Until the first snapshot: attackers hold the line starts, defenders the goals.
const ownCode = t => (t === 'axis' ? 1 : 2), ownProg = t => (t === 'axis' ? 1 : -1);
let tickets = null;   // capture and hold: [axis, allies]
let hqs = [];
let cps = CAP_POINTS.map(p => (Z.HOLD ? [0, 0, 0, 0, 0, 0, 0, 0] : p.line && p.k === 0 ? [ownProg(ATTACKER), ownCode(ATTACKER), 0, 0, 0, 0, 0, 0] : !p.line ? [ownProg(DEFENDER), ownCode(DEFENDER), 0, 0, 0, 0, 0, 0] : [0, 0, 0, 0, 0, 0, 0, 0]));
let lastLineGroups = null;   // (the last line groups the server sent: snap.lng)
let lineDead = [0, 0], rsv = [RESERVES.axis.slice(), RESERVES.allies.slice()], phase = 0, battleLeft = 0, suddenDeath = false;
let clockBonus = null;   // { s: seconds added, t: when } for the "+1:30" by the clock
let rsvDrops = [];   // recent reserve reductions, for the "-1" animation
let rsvLines = LINES.map(() => RESERVES[ATTACKER].map(n => Math.floor(n / LINES.length)));   // attacker's pool per line
// the reserve pool a deployment at spawn code sp would draw from (attacker: its line's pool)
function poolArr(team, sp) {
  const total = rsv[team === 'axis' ? 0 : 1];
  if (team !== ATTACKER || !LINES.length) return total;   // no lines (capture and hold, the range): one pool
  let L =sp != null && sp >= 0 ? CAP_POINTS[sp].line : sp != null && sp < 0 && REARS[-1 - sp] ? REARS[-1 - sp].line : null;
  if (!L || !rsvLines[LINES.indexOf(L)]) {       // O1 / unknown: the surviving line with the most left
    const live = LINES.filter((l, i) => rsvLines[i]).sort((a, b) => rsvLines[LINES.indexOf(b)].reduce((x, y) => x + y, 0) - rsvLines[LINES.indexOf(a)].reduce((x, y) => x + y, 0));
    L = live[0];
  }
  return L && rsvLines[LINES.indexOf(L)] ? rsvLines[LINES.indexOf(L)] : total.map(() => 0);
}
// logistics load: the server's figure (seconds) and when it arrived; it drains in real time between snapshots
let logi = 0, logiAt = 0;
const logiLoad = () => Math.max(0, logi - (performance.now() / 1000 - logiAt));
// costs and the limit live in armor.js (window.ZARMOR)
const logiCost = id => (window.ZARMOR ? window.ZARMOR.logiOf(id) : 0);
const logiLimit = () => (window.ZARMOR ? window.ZARMOR.LOGI_LIMIT : Infinity);
const logiWait = id => Math.max(0, logiLoad() + logiCost(id) - logiLimit());   // seconds until id fits
const mmss = s => { s = Math.ceil(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
// hollow logistics ring at (x, y): dark track, filled clockwise from 12 o'clock by fraction f in its gauge colour
function drawLogiRing(c, x, y, R, lw, f) {
  f = clamp(f, 0, 1);
  c.save(); c.lineWidth = lw; c.lineCap = 'butt';
  c.strokeStyle = 'rgba(0,0,0,0.55)'; c.beginPath(); c.arc(x, y, R, 0, TAU); c.stroke();
  if (f > 0) { c.strokeStyle = logiColor(f); c.beginPath(); c.arc(x, y, R, -Math.PI / 2, -Math.PI / 2 + f * TAU); c.stroke(); }
  c.restore();
}
// gauge colour for a fill fraction: green -> yellow -> red
function logiColor(f) {
  const stops = [[0, [127, 212, 106]], [0.5, [230, 200, 74]], [1, [224, 87, 63]]];
  f = clamp(f, 0, 1);
  const i = f <= 0.5 ? 1 : 2, [f0, c0] = stops[i - 1], [f1, c1] = stops[i], k = (f - f0) / (f1 - f0);
  return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * k)).join(',')})`;
}
const lineOf = i => CAP_POINTS[i].line;
const isLineDead = L => !!lineDead[LINES.indexOf(L)];          // defeated, or closed this battle
const isLineClosed = L => lineDead[LINES.indexOf(L)] === 2;   // not part of this battle
// A closed line isn't shown anywhere (ground, minimap, deploy map, HUD): its points, its rear area and, if every way
// into it is closed, the objective it leads to. Another objective counts as a way in (Bocage: O1 and O2 open each
// other), as on the server.
const pointClosed = i => {
  const p = CAP_POINTS[i];
  if (p.line) return isLineClosed(p.line);
  return p.prev.length > 0 && !p.prev.some(j => !CAP_POINTS[j].line || !isLineClosed(CAP_POINTS[j].line));
};
const rearClosed = r => !!r.line && isLineClosed(r.line);
// who holds a rear now (an objective's rear goes with the objective: shared.js rearTeam)
const rearSide = r => rearTeam(r, r.goal >= 0 ? OWNER[(cps[r.goal] || [])[1]] || null : null);
const OWNER = [null, 'axis', 'allies'];
let ping = 0;

function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }

const ON_RANGE_PAGE = location.pathname.startsWith('/range');
function connect() {
  setStatus('Connecting to server…');
  // the test range (/range/) is a game of its own on the server, beside the battle
  const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + (ON_RANGE_PAGE ? '/range' : '');
  ws = new WebSocket(url);
  ws.onopen = () => { connected = true; setStatus(''); resize(); };
  ws.onmessage = ev => { try { onMessage(JSON.parse(ev.data)); } catch (err) { console.error(err); } };
  ws.onclose = () => {
    if (reloading) return;
    connected = false; ws = null;
    snaps = []; eventQ = []; offset = null; you = null;
    if (state !== 'menu') backToMenu();
    setStatus('Connection lost — reconnecting…');
    setTimeout(connect, 2000);
  };
}

function onMessage(m) {
  if (m.t === 'welcome') {
    devMode = !!m.dev;
    showProgTools();
    if (Z.setDevTanks) Z.setDevTanks(devMode);   // developer vehicles (the T-80BVM) only on a dev server
    // vehicles are sent by index: if the server is running an older vehicle list than this page,
    // every tank would be drawn as the wrong model. Refuse to play until they match.
    if (m.roster && m.roster !== CLASS_IDS.join(',') + '|' + (window.ZARMOR ? window.ZARMOR.COMPONENT_IDS.join(',') : '')) {
      rosterMismatch = true;
      setStatus('The server is running an older version of the game — restart the server, then reload this page.');
      if (state !== 'menu') backToMenu();
    }
    // the battlefield is built on both ends from the same code: if they differ, the server would collide against
    // buildings, water or woods this page doesn't draw (or the other way round)
    // (normally just the server having moved on to another map since this page loaded: reload to pick it up)
    else if (m.mapSig && m.mapSig !== MAP_SIG && !reloadedRecently()) { reloadForMap(); return; }
    else if (m.mapSig && m.mapSig !== MAP_SIG) {
      rosterMismatch = true;
      setStatus('The server is running an older version of the map — restart the server, then reload this page.');
      if (state !== 'menu') backToMenu();
    }
    if (rejoin && !rosterMismatch) { rejoin = false; homeEl.classList.add('hidden'); startGame(); }
    return;
  }
  if (m.t === 'map') { reloadForMap(); return; }
  if (m.t === 'xp') { prog.xp = m.xp; if (progOpen()) renderProgress(); return; }
  if (m.t === 'pong') { ping = performance.now() - m.c; return; }
  if (m.t !== 's') return;
  const s = { tm: m.tm, T: new Map(), B: new Map(), O: new Map() };
  for (const a of m.T) s.T.set(a[0], { id: a[0], team: TEAM_IDS[a[1]], cls: clsByIdx(a[2]), x: a[3], y: a[4], hullA: a[5], turA: a[6], r: a[7], hp: a[8], inv: a[9], name: a[10], mgRel: Array.isArray(a[11]) ? a[11] : undefined, rank: a[12] | 0, fx: a[13] | 0, lights: !!a[14], honk: !!a[15], gunRel: a[16] || 0, sq: a[17] | 0 });
  for (const a of m.B) s.B.set(a[0], { id: a[0], x: a[1], y: a[2], r: a[3], team: TEAM_IDS[a[4]], kind: KINDS[a[5]], a: a[6], mine: a[7] === 1 });
  for (const a of m.O) s.O.set(a[0], { id: a[0], type: OB_TYPES[a[1]], x: a[2], y: a[3], a: a[4], hp: a[5], gunA: a[6], grow: a[7], r: OB[OB_TYPES[a[1]]].r, team: a[8] >= 0 ? TEAM_IDS[a[8]] : null, owner: a[9] || null, ownerId: a[10] || 0 });
  snaps.push(s);
  if (snaps.length > 60) snaps.shift();
  // "loaded" is about your own gun, not a place on the map: handle it now, in step with your reload countdown
  // (you.rl, read just below). Queued behind the render delay it could land after the next reload had already
  // started and use up that reload's sound, leaving it silent.
  for (const e of m.E) { if (e.e === 'rd') loadDone(); else eventQ.push({ tm: m.tm, e }); }
  if (eventQ.length > 800) eventQ = eventQ.filter(q => q.e.e === 'k' || q.e.e === 'die' || q.e.e === 'm' || q.e.e === 'bs' || q.e.e === 'md');

  const sample = m.tm - performance.now() / 1000;
  if (offset === null || Math.abs(sample - offset) > 1) offset = sample;
  else offset += (sample - offset) * (sample > offset ? 0.2 : 0.02);

  you = m.you || null;
  trackLoading(you);
  progTrackScore(you);
  // promotion: rank went up on the same side (it drops back when a new battle resets scores — no popup then)
  if (you && promo.lastRank != null && you.team === promo.lastTeam && you.rank > promo.lastRank) promoted(myNation(you.team), you.rank);
  promo.lastRank = you ? you.rank : null; promo.lastTeam = you ? you.team : null;
  // the server has the final say on which side we are on (it refuses switches mid-battle)
  if (you && you.team && you.team !== playerTeam && state !== 'menu') {
    playerTeam = you.team;
    if (state === 'dead') onTeamChanged();
  }
  if (m.lb) board = m.lb;
  if (m.on !== undefined) online = m.on;
  sp = m.sp === undefined ? null : m.sp;
  if (m.cp) cps = m.cp;
  hqs = m.hq || [];   // your side's forward HQs: [id, x, y, spawn code it counts as, can deploy, builder]
  if (m.ln) lineDead = m.ln;
  if (m.lng && m.lng.join() !== (lastLineGroups || []).join()) { lastLineGroups = m.lng; Z.setLineGroups(m.lng); }   // (each line's nations this battle)
  if (m.wx) cond = { t: m.wx[0], w: m.wx[1] };   // this battle's time of day and weather
  if (m.rs) {
    // a reserve went down: float a "-1" off that count in the battle bar
    m.rs.forEach((row, ti) => row.forEach((n, k) => {
      const d = (rsv[ti] && rsv[ti][k]) - n;
      if (d > 0) rsvDrops.push({ ti, k, n: d, t: now });
    }));
    rsv = m.rs;
  }
  if (m.ph !== undefined) phase = m.ph;
  if (m.rl) rsvLines = m.rl;
  if (m.bt !== undefined) battleLeft = m.bt;
  tickets = m.tk || null;
  cmd = m.cm || null;
  takePlatoon(m);
  const was = flaresV;
  flaresV = (m.fl || []).map(([x, y, r, left, burn, ti]) => ({ x, y, r, end: now + left, burn, team: TEAM_IDS[ti] }));
  // one that's just burst (new since the last snapshot, near the start of its burn): heard popping and fizzing
  for (const f of flaresV) if (f.end - now > f.burn - 1 && !was.some(q => Math.abs(q.x - f.x) < 1 && Math.abs(q.y - f.y) < 1)) soundAt('flare', f.x, f.y, 0.9);
  suddenDeath = !!m.sd;
  if (m.lg !== undefined) { logi = m.lg; logiAt = performance.now() / 1000; }
}
setInterval(() => send({ t: 'ping', c: performance.now() }), 2000);

// =====================================================================
// Client-side view state
// =====================================================================
let now = 0;                 // local seconds (drives particles/animation)
let vTanks = [], vBullets = [], vObs = [];
const bOrigin = new Map();   // round id -> where it was first seen, so tracers only trail back that far
const tstate = new Map();    // per-tank local animation state
const ostate = new Map();    // per-obstacle hit flash
const particles = [], texts = [], wrecks = [], feed = [];
const cam = { x: CENTER, y: CENTER, scale: 1, shake: 0 };
let msg = { text: '', t: 0, dur: 0 };
// team: optional side whose emblem is drawn in front of the text
// style (optional): { color, flash: true (blinks on and off, for a warning) }
function bigMessage(text, dur = 2.5, team = null, style = null) { msg = { text, t: now, dur, team, style }; }
// ---- damage direction: a red arc around your tank on the side a hit came from ----
const DMG_DIR_LEN = 1.6;
let dmgDirs = [];
function addDamageDir(e) {
  const me = myTank(); if (!me) return;
  if (e.g) Sound.play('bounce', 1, 0, 1, true, e.r);     // it bounced off you: right next to your ear
  const a = Math.atan2(e.y - me.y, e.x - me.x);
  // a hit from (nearly) the same direction refreshes that arc instead of stacking another
  const same = dmgDirs.find(d => !!d.g === !!e.g && Math.abs(angDiff(Math.atan2(d.y - me.y, d.x - me.x), a)) < 0.35);
  if (same) { same.x = e.x; same.y = e.y; same.t = now; same.s = Math.min(1, same.s + e.s); return; }
  dmgDirs.push({ x: e.x, y: e.y, t: now, s: e.s, g: !!e.g });
  if (dmgDirs.length > 6) dmgDirs.shift();
}
function drawDamageDirs() {
  dmgDirs = dmgDirs.filter(d => now - d.t < DMG_DIR_LEN);
  const me = myTank();
  if (!me || state !== 'play' || !dmgDirs.length) return;
  const cx0 = W / 2 + (me.x - cam.x) * cam.scale, cy0 = H / 2 + (me.y - cam.y) * cam.scale;
  const R = Math.min(W, H) * 0.2 + me.r * cam.scale;
  ctx.save(); ctx.lineCap = 'round';
  for (const d of dmgDirs) {
    const age = now - d.t, a = Math.atan2(d.y - me.y, d.x - me.x);
    const alpha = clamp(1 - age / DMG_DIR_LEN, 0, 1) * (0.45 + 0.55 * Math.min(1, d.s * 4));
    const span = 0.32 + 0.18 * Math.min(1, d.s * 4);            // bigger hits draw a wider arc
    const pop = 1 + 0.08 * Math.max(0, 1 - age / 0.15);          // a quick swell when it lands
    // soft outer glow, then the bright core (red: it hurt; grey: it bounced off)
    const [glow, core, tip] = d.g ? ['150,150,150', '215,215,210', '225,225,220'] : ['200,20,10', '255,60,40', '255,80,60'];
    ctx.strokeStyle = `rgba(${glow},${0.35 * alpha})`; ctx.lineWidth = 22;
    ctx.beginPath(); ctx.arc(cx0, cy0, R * pop, a - span, a + span); ctx.stroke();
    ctx.strokeStyle = `rgba(${core},${0.85 * alpha})`; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(cx0, cy0, R * pop, a - span * 0.8, a + span * 0.8); ctx.stroke();
    // small chevron pointing outward at the source
    const tx = cx0 + Math.cos(a) * (R * pop + 16), ty = cy0 + Math.sin(a) * (R * pop + 16);
    ctx.fillStyle = `rgba(${tip},${0.9 * alpha})`; ctx.beginPath();
    ctx.moveTo(tx + Math.cos(a) * 9, ty + Math.sin(a) * 9);
    ctx.lineTo(tx + Math.cos(a + 2.4) * 8, ty + Math.sin(a + 2.4) * 8);
    ctx.lineTo(tx + Math.cos(a - 2.4) * 8, ty + Math.sin(a - 2.4) * 8);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
// ---- spotting: hold Q, flick toward a vehicle type, release to mark that spot for your side; tap Q (or let go
// without picking a type) for a quick mark, a plain ping (c -1: amber, no type) ----
const SPOT_LEN = 8;
let spots = [], markWheel = null;
// the wheel's slots: the vehicle classes in the deploy order clockwise from straight up, and straight down a cancel
const MARK_SLOTS = CAT_ORDER.slice();
MARK_SLOTS.splice(Math.ceil(MARK_SLOTS.length / 2), 0, 'cancel');
function addSpot(e) {
  // id: the vehicle it's on (the marker follows it while it's in sight); d: how long it lasts
  spots.push({ x: e.x, y: e.y, c: e.c, by: e.by, t: now, id: e.id, len: e.d || SPOT_LEN });
  if (spots.length > 12) spots.shift();
  Sound.tone(e.c < 0 ? [740, 880] : [988, 740], 0.06, 0.05);
}
function drawMarkWheel() {
  const mw = markWheel;
  if (!mw) return;
  if (state !== 'play' || !myTank()) { markWheel = null; return; }
  const R = 78, r0 = 24, n = MARK_SLOTS.length, dx = mouse.x - mw.sx, dy = mouse.y - mw.sy;
  // sector under the mouse (first one straight up, going clockwise); dead zone in the middle cancels
  mw.sel = Math.hypot(dx, dy) < r0 ? null : Math.floor(((Math.atan2(dy, dx) + Math.PI / 2 + Math.PI / n + TAU * 2) % TAU) / (TAU / n));
  ctx.save();
  for (let i = 0; i < n; i++) {
    const a0 = -Math.PI / 2 - Math.PI / n + i * TAU / n, a1 = a0 + TAU / n, on = mw.sel === i, no = MARK_SLOTS[i] === 'cancel';
    ctx.beginPath(); ctx.arc(mw.sx, mw.sy, on ? R + 6 : R, a0 + 0.03, a1 - 0.03); ctx.arc(mw.sx, mw.sy, r0, a1 - 0.03, a0 + 0.03, true); ctx.closePath();
    // (the cancel slot is red all the time, brighter under the mouse)
    ctx.fillStyle = no ? (on ? 'rgba(205,30,25,0.95)' : 'rgba(130,24,20,0.85)') : on ? 'rgba(150,40,30,0.88)' : 'rgba(20,19,14,0.78)'; ctx.fill();
    ctx.strokeStyle = no ? (on ? '#ff6a5a' : 'rgba(255,110,90,0.55)') : on ? '#ff8a6a' : 'rgba(231,220,177,0.3)'; ctx.lineWidth = 1.5; ctx.stroke();
    const am = (a0 + a1) / 2, lr = (R + r0) / 2 + (on ? 3 : 0), k = MARK_SLOTS[i];   // slots go round in the deploy order
    if (k === 'cancel') {
      const cx = mw.sx + Math.cos(am) * lr, cy = mw.sy + Math.sin(am) * lr - 5, d = on ? 6 : 5;
      ctx.strokeStyle = on ? '#fff' : '#ffd9cf'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx - d, cy - d); ctx.lineTo(cx + d, cy + d); ctx.moveTo(cx + d, cy - d); ctx.lineTo(cx - d, cy + d); ctx.stroke();
      hudText('Cancel', cx, cy + 16, 9, on ? '#fff' : '#ffd9cf', 'center', 400);
      continue;
    }
    drawCatIcon(ctx, k, mw.sx + Math.cos(am) * lr, mw.sy + Math.sin(am) * lr - 5, on ? 8 : 7, on ? '#fff' : '#e8e0c0');
    hudText(CATS[k].mark || CATS[k].name.replace(' tank destroyers', ' TD').replace(' tanks', '').replace('Tank destroyers', 'TD'), mw.sx + Math.cos(am) * lr, mw.sy + Math.sin(am) * lr + 11, 9, on ? '#ffd9cf' : '#a99f78', 'center', 400);
  }
  ctx.fillStyle = 'rgba(20,19,14,0.85)'; ctx.beginPath(); ctx.arc(mw.sx, mw.sy, r0 - 3, 0, TAU); ctx.fill();
  const cancel = mw.sel != null && MARK_SLOTS[mw.sel] === 'cancel';
  hudText(mw.sel == null ? 'PING' : cancel ? 'CANCEL' : 'ENEMY', mw.sx, mw.sy, 10, mw.sel == null ? '#f0c24a' : cancel ? '#ff5a4a' : '#ff8a6a', 'center', 600);
  ctx.restore();
}
function drawSpots() {
  spots = spots.filter(mk => now - mk.t < mk.len);
  for (const mk of spots) {
    if (mk.id != null) { const t = vTanks.find(q => q.id === mk.id); if (t) { mk.x = t.x; mk.y = t.y; } }
    const age = now - mk.t, a = clamp(age / 0.2, 0, 1) * clamp((mk.len - age) / 1.5, 0, 1);
    let sx = W / 2 + (mk.x - cam.x) * cam.scale, sy = H / 2 + (mk.y - cam.y) * cam.scale;
    const s = 12, off = sx < 30 || sx > W - 30 || sy < 30 || sy > H - 30, ping = mk.c < 0;   // (ping: a quick mark, amber)
    const ang = Math.atan2(mk.y - cam.y, mk.x - cam.x), ux = Math.cos(ang), uy = Math.sin(ang);
    ctx.save(); ctx.globalAlpha = a;
    if (off) {
      // off-screen: the arrow sits at the screen edge pointing at the enemy, and the symbol trails behind
      // it, further into the screen
      const tx = clamp(sx, 12, W - 12), ty = clamp(sy, 12, H - 12), AL = 12, AW = 8;
      ctx.fillStyle = ping ? '#f0c24a' : '#ff8a6a'; ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - ux * AL - uy * AW, ty - uy * AL + ux * AW);
      ctx.lineTo(tx - ux * AL + uy * AW, ty - uy * AL - ux * AW); ctx.closePath(); ctx.fill();
      sx = tx - ux * (AL + 5 + s); sy = ty - uy * (AL + 5 + s);
    } else {      // expanding ping rings on the spot
      const ring = (age * 1.2) % 1;
      ctx.strokeStyle = ping ? `rgba(240,194,74,${0.75 * (1 - ring)})` : `rgba(235,60,45,${0.7 * (1 - ring)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sx, sy, 10 + ring * 40, 0, TAU); ctx.stroke();
    }
    // red disc with the vehicle class symbol (a ping: an amber one with a dot)
    ctx.fillStyle = ping ? 'rgba(200,150,40,0.92)' : 'rgba(190,40,30,0.92)'; ctx.strokeStyle = ping ? '#fbe8b0' : '#ffd9cf'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(sx, sy, s, 0, TAU); ctx.fill(); ctx.stroke();
    if (ping) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(sx, sy, 3.5, 0, TAU); ctx.fill(); }
    else drawCatIcon(ctx, mk.c, sx, sy + (CATS[mk.c] && CATS[mk.c].icon.shape === 'tri' && !CATS[mk.c].icon.chevron ? 0.5 : 0), 6.5, '#fff', null);
    // who marked it: under the disc, or above it when the arrow points down (so it doesn't sit on the arrow)
    hudText(mk.by, sx, off && uy > 0.5 ? sy - s - 9 : sy + s + 10, 10, ping ? '#fbe8b0' : '#ffd9cf', 'center', 400);
    ctx.restore();
  }
}
// ---- combat awards: a short stacked list above the crosshair area ("Armor Destroyed +100") ----
const AWARD_LEN = 2.6;
let awards = [];
function addAward(label, n) {
  const last = awards[0];
  // a stream of small damage awards merges into one line instead of stacking up
  if (last && last.label === label && label === 'Armor Damaged' && now - last.t < 1.2) { last.n += n; last.t = now; last.bump = now; return; }
  awards.unshift({ label, n, t: now, bump: now });
  if (awards.length > 4) awards.length = 4;
  if (label === 'Armor Destroyed' || label === 'Point Captured') Sound.tone([660, 880], 0.07, 0.05);
}
function drawAwards() {
  awards = awards.filter(a => now - a.t < AWARD_LEN);
  awards.forEach((a, i) => {
    const age = now - a.t, big = a.label === 'Armor Destroyed' || a.label === 'Point Captured';
    const alpha = clamp(age / 0.15, 0, 1) * clamp((AWARD_LEN - age) / 0.5, 0, 1) * (1 - i * 0.18);
    const pop = 1 + 0.12 * Math.max(0, 1 - (now - a.bump) / 0.15);
    const y = H * 0.3 + i * 24, size = (big ? 18 : 14) * pop;
    ctx.globalAlpha = alpha;
    ctx.font = `600 ${size}px Oswald, Impact, sans-serif`;
    const label = a.label.toUpperCase(), pts = `+${a.n}`;
    const lw = ctx.measureText(label + '  ').width, pw = ctx.measureText(pts).width, x0 = W / 2 - (lw + pw) / 2;
    hudText(label, x0, y, size, big ? '#f2ead0' : '#d6cca3', 'left', 600);
    hudText(pts, x0 + lw, y, size, a.label.startsWith('Armor Destroyed') ? '#ff5a3c' : '#f6e27a', 'left', 600);
  });
  ctx.globalAlpha = 1;
}
// =====================================================================
// Ribbons and medals (what they are: shared/awards.js)
// =====================================================================
// Every ribbon earned this battle sits in a panel at the top right with its count; a new one (or a higher count)
// flashes and is named for a moment. Medals announce themselves with a card under that panel as they're earned,
// and the end screen shows the whole battle's ribbons and medals.
const AW = window.ZAWARDS || { RIBBONS: {}, MEDALS: {}, medalTiers: () => 1, medalTitle: id => id, medalDesc: () => '' };
const RIBBON_POP = 0.3, RIBBON_LABEL = 1.8;
let ribbonPanelBottom = 16;                   // where the ribbon panel ends (the medal card goes under it)
const ribbonHud = { n: {}, t: {} };          // ribbon id -> count this battle, last time earned
let battleSummary = null;                    // { rb: {id: n}, md: [[id, class]] } from the server at the end
const medalCards = [];                       // queued medal announcements { id, k, t }
const MEDAL_CARD = 4.2;
function resetBattleAwards() { ribbonHud.n = {}; ribbonHud.t = {}; battleSummary = null; medalCards.length = 0; }
function addRibbon(id) {
  if (!AW.RIBBONS[id]) return;
  ribbonHud.n[id] = (ribbonHud.n[id] || 0) + 1; ribbonHud.t[id] = now;
  if (id === 'kill') Sound.click([0, 0.06], 2400, 0.16);
  else if (id !== 'pen' && id !== 'bounce' && id !== 'ric' && id !== 'blocked') Sound.click([0], 2900, 0.12);
}
function addMedal(id, k) {
  if (!AW.MEDALS[id]) return;
  const q = medalCards.find(c => c.id === id && c.t > now);       // a higher class before the card was shown
  if (q) { q.k = Math.max(q.k, k); return; }
  const last = medalCards.length ? medalCards[medalCards.length - 1].t : 0;
  medalCards.push({ id, k, t: Math.max(now, last + MEDAL_CARD * 0.8) });
}
// metal by class: 3rd bronze, 2nd silver, 1st (and one-class medals) gold
function medalMetal(id, k) {
  const n = AW.medalTiers(id), i = 3 - n + k - 1;
  return [['#a8683a', '#e0a26a', '#5e3618'], ['#b9bec4', '#f1f4f7', '#5d6268'], ['#d6a93a', '#ffe9a0', '#7a5a14']][Math.max(0, Math.min(2, i))];
}
// the stripes of a ribbon, mirrored about the middle: [a, b, c] -> a b c b a
function drawStripes(c, stripes, x, y, w, h) {
  const seq = stripes.concat(stripes.slice(0, -1).reverse()), sw = w / seq.length;
  seq.forEach((col, i) => { c.fillStyle = col; c.fillRect(x + i * sw, y, sw + 0.5, h); });
}
// a ribbon's emblem, centred on (x, y), about 2s across
function drawDevice(c, dev, x, y, s, col = '#f4ecd0') {
  c.save(); c.translate(x, y);
  c.fillStyle = col; c.strokeStyle = col; c.lineWidth = Math.max(1.2, s * 0.28); c.lineCap = 'round'; c.lineJoin = 'round';
  c.shadowColor = 'rgba(0,0,0,0.85)'; c.shadowBlur = 2;
  const P = pts => { c.beginPath(); pts.forEach(([a, b], i) => (i ? c.lineTo(a * s, b * s) : c.moveTo(a * s, b * s))); };
  switch (dev) {
    case 'shell': P([[0, -1], [0.35, -0.5], [0.35, 1], [-0.35, 1], [-0.35, -0.5]]); c.closePath(); c.fill(); break;
    case 'bounce': c.fillRect(-1 * s, -0.95 * s, 2 * s, 0.3 * s); P([[-0.6, 0.9], [0, -0.45], [0.6, 0.9]]); c.stroke(); break;
    case 'ric': P([[-1, 0.9], [1, 0.3]]); c.stroke(); P([[-0.9, -0.9], [-0.05, 0.45], [0.9, -0.6]]); c.stroke(); break;
    case 'cross': P([[-0.8, -0.8], [0.8, 0.8]]); c.stroke(); P([[0.8, -0.8], [-0.8, 0.8]]); c.stroke(); break;
    case 'assist': P([[0, -0.9], [0, 0.9]]); c.stroke(); P([[-0.9, 0], [0.9, 0]]); c.stroke(); break;
    case 'gear': {
      c.beginPath();
      for (let i = 0; i < 16; i++) { const a = i / 16 * TAU, r = (i % 2 ? 0.72 : 1) * s; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      c.closePath(); c.fill();
      c.globalCompositeOperation = 'destination-out'; c.beginPath(); c.arc(0, 0, 0.32 * s, 0, TAU); c.fill();
      break;
    }
    case 'track': {
      c.lineWidth = Math.max(1, s * 0.2); rrect(c, -1 * s, -0.55 * s, 2 * s, 1.1 * s, 0.55 * s); c.stroke();
      for (let i = -1; i <= 1; i++) { c.beginPath(); c.arc(i * 0.55 * s, 0, 0.2 * s, 0, TAU); c.fill(); }
      break;
    }
    case 'flame':
      c.beginPath(); c.moveTo(0, -1 * s);
      c.bezierCurveTo(0.9 * s, -0.1 * s, 0.75 * s, 1 * s, 0, 1 * s); c.bezierCurveTo(-0.75 * s, 1 * s, -0.9 * s, 0.1 * s, -0.2 * s, -0.35 * s);
      c.quadraticCurveTo(-0.05 * s, 0.1 * s, 0, -1 * s); c.fill(); break;
    case 'burst':
      c.beginPath();
      for (let i = 0; i < 16; i++) { const a = i / 16 * TAU, r = (i % 2 ? 0.42 : 1) * s; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      c.closePath(); c.fill(); break;
    case 'eye':
      c.lineWidth = Math.max(1, s * 0.2);
      c.beginPath(); c.moveTo(-1 * s, 0); c.quadraticCurveTo(0, -0.95 * s, 1 * s, 0); c.quadraticCurveTo(0, 0.95 * s, -1 * s, 0); c.stroke();
      c.beginPath(); c.arc(0, 0, 0.3 * s, 0, TAU); c.fill(); break;
    case 'flag':
      c.lineWidth = Math.max(1, s * 0.2); P([[-0.6, 1], [-0.6, -1]]); c.stroke();
      P([[-0.6, -1], [0.9, -0.6], [-0.6, -0.15]]); c.closePath(); c.fill(); break;
    case 'ring':
      c.lineWidth = Math.max(1, s * 0.22); c.beginPath(); c.arc(0, 0, 0.82 * s, 0, TAU); c.stroke();
      P([[-0.58, 0.58], [0.58, -0.58]]); c.stroke(); break;
    case 'shield':
      P([[-0.85, -0.9], [0.85, -0.9], [0.85, 0.05]]); c.quadraticCurveTo(0.8 * s, 0.75 * s, 0, 1 * s);
      c.quadraticCurveTo(-0.8 * s, 0.75 * s, -0.85 * s, 0.05 * s); c.closePath(); c.fill(); break;
    case 'dagger':
      P([[0, 1], [0.25, -0.2], [-0.25, -0.2]]); c.closePath(); c.fill();
      c.lineWidth = Math.max(1, s * 0.22); P([[-0.6, -0.3], [0.6, -0.3]]); c.stroke(); P([[0, -0.35], [0, -1]]); c.stroke(); break;
    case 'atgun': {   // a towed anti-tank gun side on, firing to the right: long barrel with a muzzle brake,
      // an upright shield it passes through, the cradle, one big wheel and the trail down to the spade
      const lw = c.lineWidth;
      c.lineWidth = Math.max(1, s * 0.2);
      P([[-0.45, -0.18], [1.3, -0.3]]); c.stroke();                                              // barrel, near level
      P([[1.12, -0.44], [1.42, -0.46], [1.43, -0.15], [1.13, -0.13]]); c.closePath(); c.fill();   // muzzle brake
      P([[-0.6, -0.05], [-0.1, -0.32], [0.1, -0.32], [0.1, 0.1], [-0.55, 0.18]]); c.closePath(); c.fill();   // cradle and recoil
      P([[0.18, -0.82], [0.4, -0.8], [0.36, 0.3], [0.14, 0.3]]); c.closePath(); c.fill();          // shield, upright
      c.lineWidth = Math.max(1, s * 0.18);
      P([[-0.4, 0.15], [-1.3, 0.9]]); c.stroke();                                                // trail
      P([[-1.38, 0.72], [-1.22, 1.02]]); c.stroke();                                             // spade
      c.beginPath(); c.arc(-0.08 * s, 0.55 * s, 0.4 * s, 0, TAU); c.stroke();                     // wheel
      c.beginPath(); c.arc(-0.08 * s, 0.55 * s, 0.11 * s, 0, TAU); c.fill();                      // hub
      c.lineWidth = lw; break;
    }
    case 'wall':
      for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) {
        const bx = -1 + k * 0.7 - (r % 2 ? 0.35 : 0), bw = 0.6, w0 = Math.max(-1, bx), w1 = Math.min(1, bx + bw);
        if (w1 > w0) c.fillRect(w0 * s, (-0.95 + r * 0.68) * s, (w1 - w0) * s, 0.55 * s);
      }
      break;
  }
  c.restore();
}
// a ribbon bar, top-left at (x, y): stripes, a thin dark frame, its emblem in the middle
function drawRibbonBar(c, id, x, y, w, h) {
  const r = AW.RIBBONS[id]; if (!r) return;
  c.save();
  rrect(c, x, y, w, h, 2); c.clip();
  drawStripes(c, r.stripes, x, y, w, h);
  const g = c.createLinearGradient(0, y, 0, y + h);        // a little sheen on the silk
  g.addColorStop(0, 'rgba(255,255,255,0.22)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.25)');
  c.fillStyle = g; c.fillRect(x, y, w, h);
  c.restore();
  c.strokeStyle = 'rgba(0,0,0,0.7)'; c.lineWidth = 1; rrect(c, x + 0.5, y + 0.5, w - 1, h - 1, 2); c.stroke();
  drawDevice(c, r.device, x + w / 2, y + h / 2, h * 0.34);
}
// a medal hanging from its ribbon; (x, y) is the top of the ribbon, s about the medal's radius
function drawMedal(c, id, k, x, y, s) {
  const m = AW.MEDALS[id]; if (!m) return;
  const [base, hi, lo] = medalMetal(id, k), rw = s * 1.2, rh = s * 1.1;
  c.save();
  // the ribbon: a folded drape, pointed at the bottom
  c.beginPath(); c.moveTo(x - rw / 2, y); c.lineTo(x + rw / 2, y); c.lineTo(x + rw / 2, y + rh); c.lineTo(x, y + rh + s * 0.25); c.lineTo(x - rw / 2, y + rh); c.closePath();
  c.save(); c.clip(); drawStripes(c, m.stripes, x - rw / 2, y, rw, rh + s * 0.3);
  c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(x - rw / 2, y + rh * 0.55, rw, rh); c.restore();
  c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 1; c.stroke();
  // the medal itself, in its class's metal
  const cy = y + rh + s * 0.85;
  const g = c.createRadialGradient(x - s * 0.35, cy - s * 0.4, s * 0.1, x, cy, s * 1.1);
  g.addColorStop(0, hi); g.addColorStop(0.55, base); g.addColorStop(1, lo);
  c.fillStyle = g; c.strokeStyle = lo; c.lineWidth = Math.max(1, s * 0.08);
  c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = s * 0.25; c.shadowOffsetY = s * 0.08;
  c.beginPath();
  if (m.shape === 'star') {
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i / 10 * TAU, r = (i % 2 ? 0.45 : 1) * s; c.lineTo(x + Math.cos(a) * r, cy + Math.sin(a) * r); }
  } else if (m.shape === 'cross') {           // four flared arms
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a), L = (u, v) => [x + (ca * u - sa * v) * s, cy + (sa * u + ca * v) * s];
      for (const [u, v] of [[0.22, -0.16], [1, -0.5], [1, 0.5], [0.22, 0.16]]) c.lineTo(...L(u, v));
    }
  } else if (m.shape === 'shield') {
    c.moveTo(x - 0.85 * s, cy - 0.9 * s); c.lineTo(x + 0.85 * s, cy - 0.9 * s); c.lineTo(x + 0.85 * s, cy);
    c.quadraticCurveTo(x + 0.8 * s, cy + 0.75 * s, x, cy + 1.05 * s); c.quadraticCurveTo(x - 0.8 * s, cy + 0.75 * s, x - 0.85 * s, cy);
  } else c.arc(x, cy, s * 0.92, 0, TAU);
  c.closePath(); c.fill();
  c.shadowColor = 'transparent'; c.stroke();
  // a raised centre boss
  c.beginPath(); c.arc(x, cy, s * 0.3, 0, TAU); c.fillStyle = lo; c.globalAlpha = 0.35; c.fill(); c.globalAlpha = 1;
  c.beginPath(); c.arc(x - s * 0.04, cy - s * 0.04, s * 0.22, 0, TAU); c.fillStyle = hi; c.globalAlpha = 0.6; c.fill();
  c.restore();
  return cy + s;                                 // bottom of the medal
}
const ribbonOrder = (a, b) => (AW.RIBBONS[a].order || 0) - (AW.RIBBONS[b].order || 0);
// in battle: every ribbon earned so far, in a grid at the top right (RIBBON_COLS across, in ribbon order), each
// with its count, straight on the battlefield (no panel behind); the newest flashes and its name shows to the left of it for a moment
const RIBBON_COLS = 3;
function drawRibbons() {
  const ids = Object.keys(ribbonHud.n).sort(ribbonOrder);
  if (!ids.length) { ribbonPanelBottom = 16; return; }
  const w = 46, h = 15, cellW = w + 34, cellH = 24, pad = 8;
  const cols = Math.min(RIBBON_COLS, ids.length), rows = Math.ceil(ids.length / RIBBON_COLS);
  const pw = cols * cellW + pad * 2 - 6, ph = rows * cellH + pad * 2 - 6, px = W - 16 - pw, py = 16;
  let newest = ids[0];
  for (const id of ids) if (ribbonHud.t[id] > ribbonHud.t[newest]) newest = id;
  ids.forEach((id, i) => {
    const age = now - ribbonHud.t[id], col = i % RIBBON_COLS, row = Math.floor(i / RIBBON_COLS);
    // fill rows from the right, so a short last row hugs the screen edge
    const inRow = Math.min(RIBBON_COLS, ids.length - row * RIBBON_COLS);
    const x = px + pad + (cols - inRow + col) * cellW, y = py + pad + row * cellH + h / 2;
    const pop = 1 + 0.4 * Math.max(0, 1 - age / RIBBON_POP);
    ctx.save(); ctx.translate(x + w / 2, y); ctx.scale(pop, pop);
    if (age < RIBBON_POP * 2) { ctx.shadowColor = 'rgba(255,236,170,0.9)'; ctx.shadowBlur = 14 * Math.max(0, 1 - age / (RIBBON_POP * 2)); }
    drawRibbonBar(ctx, id, -w / 2, -h / 2, w, h);
    ctx.restore();
    hudText('×' + ribbonHud.n[id], x + w + 4, y, 12, age < RIBBON_POP * 2 ? '#fff4c8' : '#e8e0c0', 'left', 600);
    if (id === newest && age < RIBBON_LABEL) {
      ctx.globalAlpha = clamp((RIBBON_LABEL - age) / 0.4, 0, 1) * clamp(age / 0.1, 0, 1);
      hudText(AW.RIBBONS[id].name.toUpperCase(), px - 10, y, 13, '#f2ead0', 'right', 600);
      ctx.globalAlpha = 1;
    }
  });
  ribbonPanelBottom = py + ph;
}
// a medal earned mid-battle: slides in at the right (no backing card, like the ribbons above it), then away
function drawMedalCard() {
  while (medalCards.length && now - medalCards[0].t > MEDAL_CARD) medalCards.shift();
  const q = medalCards[0];
  if (!q || now < q.t) return;
  const a = now - q.t, ease = x => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
  if (a < 0.02 && !q.rang) { q.rang = true; Sound.tone([587, 784, 988], 0.1, 0.05); }
  const inn = ease(a / 0.4), out = clamp((MEDAL_CARD - a) / 0.5, 0, 1);
  const w = 300, h = 76, x = W - w - 16 + (1 - inn) * 60, y = ribbonPanelBottom + 12;
  ctx.save(); ctx.globalAlpha = inn * out;
  const pop = 1 + 0.2 * Math.max(0, 1 - Math.abs(a - 0.35) / 0.2);
  drawMedal(ctx, q.id, q.k, x + 36, y + 8, 15 * pop);
  hudText('MEDAL EARNED', x + 68, y + 17, 11, '#d9b46b', 'left', 600);
  hudText(AW.medalTitle(q.id, q.k), x + 68, y + 38, 17, '#f2ead0', 'left', 600);
  hudText(AW.medalDesc(q.id, q.k), x + 68, y + 58, 11, '#a99f78', 'left', 400);
  ctx.restore();
}
// end screen: the battle's ribbons (with counts) and medals, centred on cx from y down, inside width; returns the bottom
function drawBattleAwards(cx, y, alpha, width = W * 0.85) {
  const s = battleSummary; if (!s) return y;
  const rb = Object.keys(s.rb || {}).filter(id => AW.RIBBONS[id]).sort(ribbonOrder);
  const md = (s.md || []).filter(([id]) => AW.MEDALS[id]);
  ctx.save(); ctx.globalAlpha = alpha;
  if (rb.length) {
    const w = 40, h = 13, gap = 26, per = Math.max(1, Math.floor((width + gap) / (w + gap))), rows = Math.ceil(rb.length / per);
    for (let r = 0; r < rows; r++) {
      const row = rb.slice(r * per, (r + 1) * per), total = row.length * w + (row.length - 1) * gap;
      row.forEach((id, i) => {
        const x = cx - total / 2 + i * (w + gap);
        drawRibbonBar(ctx, id, x, y + r * 26, w, h);
        hudText('×' + s.rb[id], x + w + 3, y + r * 26 + h / 2, 11, '#e8e0c0', 'left', 600);
      });
    }
    y += rows * 26 + 8;
  }
  if (md.length) {
    const ms = 13, cw = 92, per = Math.max(1, Math.floor(width / cw)), shown = md.slice(0, per * 2);
    for (let r = 0; r * per < shown.length; r++) {
      const row = shown.slice(r * per, (r + 1) * per);
      row.forEach(([id, k], i) => {
        const x = cx + (i - (row.length - 1) / 2) * cw;
        const by = drawMedal(ctx, id, k, x, y, ms);
        const t = AW.medalTitle(id, k), [nm, cl] = t.split(', ');
        hudText(nm, x, by + 10, 11, '#f2ead0', 'center', 600);
        if (cl) hudText(cl, x, by + 23, 10, medalMetal(id, k)[0], 'center', 400);
      });
      y += ms * 3.4 + 34;
    }
  } else if (rb.length) {
    hudText('No medals this battle', cx, y + 6, 11, '#8d8668', 'center', 400);
    y += 20;
  }
  ctx.restore();
  return y;
}
// =====================================================================
// Time of day and weather (what each one is: shared/conditions.js; the server picks them each battle)
// =====================================================================
// Drawn over the world, under the HUD: the scene multiplied by the light's colour, a thin haze, and beyond your
// sight distance a veil (darkness, fog) closing in. At night muzzle flashes, fires and tracers light up through
// it (so firing gives you away); rain and snow fall across the screen, drifting with the camera.
const CONDS = window.ZCOND || { TIMES: { day: { name: 'Day', sight: 1, light: '#ffffff' } }, WEATHER: { clear: { name: 'Clear', sight: 1 } }, sightOf: () => 1 };
let cond = { t: 'day', w: 'clear' };
let frameDt = 0.016;
const precip = { drops: [], kind: '', camX: 0, camY: 0 };
// flares burning over the field (the snapshot's fl): { x, y, r, end, burn }; how bright one is now (0..1: it
// flickers, and fades as it burns out)
let flaresV = [];
const flareBright = f => { const left = f.end - now; return left <= 0 ? 0 : clamp(left / 2, 0, 1) * (0.9 + 0.1 * Math.sin(now * 23 + f.x)); };
// is (x, y) lit by a flare?
const flareLit = (x, y) => flaresV.some(f => f.end > now && Math.hypot(x - f.x, y - f.y) < f.r);
function condParts() { return [CONDS.TIMES[cond.t] || CONDS.TIMES.day, CONDS.WEATHER[cond.w] || CONDS.WEATHER.clear]; }
// do the conditions darken or veil the ground at all (anything but a clear day)?
function condDark() { const [T, Wt] = condParts(); return !!(T.veil || Wt.veil || (T.light && T.light !== '#ffffff') || Wt.light); }
// your sight distance in world units under these conditions (the bots see as far)
const condSightR = () => 900 * (you ? you.fov : 1.1) * CONDS.sightOf(cond);
// how clearly a spot in the world shows through the veil: 1 inside your sight, down to 1 - veilA well beyond it
function condVisibility(x, y) {
  const [T, Wt] = condParts(), v = Math.max(T.veilA || 0, Wt.veilA || 0), me = myTank();
  if (!v || !me || (flaresV.length && flareLit(x, y))) return 1;   // a flare over it: seen as by day
  const R = condSightR(), d = Math.hypot(x - me.x, y - me.y);
  return 1 - v * clamp((d - R * 0.7) / (R * 0.4), 0, 1);
}
function drawConditions(fade) {
  const [T, Wt] = condParts(), sc = cam.scale;
  if (fade <= 0) return;
  ctx.save();
  ctx.globalAlpha = fade;
  // your sight circle (the same distance the bots see), centred on your tank
  const me = myTank(), cx = me ? W / 2 + (me.x - cam.x) * sc : W / 2, cy = me ? H / 2 + (me.y - cam.y) * sc : H / 2;
  const R = condSightR() * sc;
  // light: multiply the whole scene (time, then weather). The time's light eases off inside your sight circle,
  // halfway back to full light, so what you can see reads clearly while the dark closes in beyond it
  // headlight beams in view: the darkness and the veil are drawn on a layer with the beams cut out of it
  // and the pools of light under flares, the same way
  const hb = condDark() ? headBeams() : null, fp = condDark() ? flarePools() : null;
  const beams = hb || fp ? { b: hb || [], f: fp || [] } : null, dst = beams ? beamLayer() : ctx;
  if (beams) { dst.globalCompositeOperation = 'copy'; dst.fillStyle = '#ffffff'; dst.fillRect(0, 0, W, H); }
  for (const l of [T.light, Wt.light]) {
    if (!l || l === '#ffffff') continue;
    const ctx = dst;
    ctx.globalCompositeOperation = 'multiply';
    if (l === T.light && T.veil) {
      const g = ctx.createRadialGradient(cx, cy, R * 0.3, cx, cy, R);
      g.addColorStop(0, mixHex(l, '#ffffff', 0.5)); g.addColorStop(1, l);
      ctx.fillStyle = g;
    } else ctx.fillStyle = l;
    ctx.fillRect(0, 0, W, H);
  }
  if (beams) {   // the beams light the ground back up to full, then the dark layer multiplies over the scene
    dst.globalCompositeOperation = 'lighter'; drawLights(dst, beams, 1);
    ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(dst.canvas, 0, 0, W, H);
  }
  ctx.globalCompositeOperation = 'source-over';
  for (const h of [T.haze, Wt.haze]) if (h) { ctx.fillStyle = h; ctx.fillRect(0, 0, W, H); }
  // the veil beyond your sight distance
  const v = (Wt.veilA || 0) > (T.veilA || 0) ? Wt : T;
  const lit = lightningNow(Wt);                       // a lightning strike pulls the veil back for a moment
  if (v.veil && v.veilA > 0) {
    const va = v.veilA * (1 - 0.7 * lit);
    const g = dst.createRadialGradient(cx, cy, R * 0.55, cx, cy, R * 1.1);
    g.addColorStop(0, hexA(v.veil, 0)); g.addColorStop(0.6, hexA(v.veil, va * 0.6)); g.addColorStop(1, hexA(v.veil, va));
    if (beams) {   // the veil with the beams cut out of it
      dst.globalCompositeOperation = 'copy'; dst.fillStyle = g; dst.fillRect(0, 0, W, H);
      dst.globalCompositeOperation = 'destination-out'; drawLights(dst, beams, 1);
      ctx.drawImage(dst.canvas, 0, 0, W, H);
    } else { ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
  }
  if (beams) {   // the beam itself, faint in the air (stronger in rain and fog), and each lamp's glare
    ctx.globalCompositeOperation = 'lighter';
    drawBeams(ctx, beams.b, (Wt.haze ? 0.16 : 0.08));
    for (const b of beams.b) {
      const rr = 16 * sc, gl = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, rr);
      gl.addColorStop(0, `rgba(${CONDS.HEADLIGHTS.color},0.95)`); gl.addColorStop(1, `rgba(${CONDS.HEADLIGHTS.color},0)`);
      ctx.fillStyle = gl; ctx.fillRect(b.x - rr, b.y - rr, rr * 2, rr * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  if (lit > 0) { ctx.fillStyle = `rgba(225,232,255,${0.45 * lit})`; ctx.fillRect(0, 0, W, H); }
  // light sources glow through the dark, the rain and the fog
  const glow = Math.max(T.glow || 0, Wt.glow || 0);
  if (glow > 0) {
    ctx.globalCompositeOperation = 'lighter';
    const X = x => W / 2 + (x - cam.x) * sc, Y = y => H / 2 + (y - cam.y) * sc;
    for (const p of particles) {
      if (p.type !== 'flash' && p.type !== 'fire' && p.type !== 'spark') continue;
      const t = p.life / p.max, rr = (p.type === 'spark' ? 18 : p.size * (p.type === 'flash' ? 5 : 3)) * sc;
      const x = X(p.x), y = Y(p.y);
      if (x < -rr || y < -rr || x > W + rr || y > H + rr) continue;
      ctx.globalAlpha = fade * glow * t * (p.type === 'flash' ? 0.55 : p.type === 'fire' ? 0.22 : 0.3);
      ctx.drawImage(glowSprite('fire'), x - rr, y - rr, rr * 2, rr * 2);
    }
    for (const b of vBullets) {                 // tracers
      const x = X(b.x), y = Y(b.y), rr = 14 * sc;
      if (x < -rr || y < -rr || x > W + rr || y > H + rr) continue;
      ctx.globalAlpha = fade * 0.45 * glow;
      ctx.drawImage(glowSprite('tracer'), x - rr, y - rr, rr * 2, rr * 2);
    }
    ctx.globalAlpha = fade;   // back to the overlay's own fade (the rain is drawn with it)
    ctx.globalCompositeOperation = 'source-over';
  }
  drawPrecip(Wt.precip);
  ctx.restore();
}
// soft round glows, drawn once and stretched (and faded with globalAlpha) wherever one is needed
const GLOWS = { flare: ['rgba(255,250,235,1)', 'rgba(255,240,210,0)'], fire: ['rgba(255,200,120,1)', 'rgba(255,140,60,0)'], tracer: ['rgba(255,210,150,1)', 'rgba(255,160,80,0)'] };
const glowSprites = {};
function glowSprite(id) {
  const had = glowSprites[id];
  if (had && !lostCtx(had.getContext('2d'))) return had;
  const R = 64, cv = cacheCanvas(R * 2, R * 2), c = cv.getContext('2d');
  const g = c.createRadialGradient(R, R, 0, R, R, R);
  g.addColorStop(0, GLOWS[id][0]); g.addColorStop(1, GLOWS[id][1]);
  c.fillStyle = g; c.fillRect(0, 0, R * 2, R * 2);
  return (glowSprites[id] = cv);
}
// headlight beams of every vehicle in view with its lights on: [{ x, y, a }] in screen pixels (lamp, heading)
function headBeams() {
  const out = [], sc = cam.scale, L = CONDS.HEADLIGHTS.range * sc;
  for (const t of vTanks) {
    if (!t.lights || !t.cls) continue;
    const c = Math.cos(t.hullA), s = Math.sin(t.hullA), hl = t.cls.hull[0] * t.r / 2, hw = t.cls.hull[1] * t.r / 2;
    for (const off of t.cls.lights || []) {
      const wx = t.x + c * hl - s * off * hw, wy = t.y + s * hl + c * off * hw;
      const x = W / 2 + (wx - cam.x) * sc, y = H / 2 + (wy - cam.y) * sc;
      if (x < -L || y < -L || x > W + L || y > H + L) continue;
      out.push({ x, y, a: t.hullA });
    }
  }
  return out.length ? out : null;
}
// the flares themselves, over the spot they light and sinking slowly as they burn (drawn as an offset up the
// screen, like the aircraft), with a trail above in their side's tracer colour (red for the Allies, white-yellow
// for the Axis, as for shells: drawBullet)
function drawFlares() {
  for (const f of flaresV) {
    const a = flareBright(f);
    if (a <= 0 || !inView(f.x, f.y, f.r)) continue;
    const q = clamp((f.end - now) / f.burn, 0, 1), x = f.x + Math.sin(now * 0.4 + f.y) * 8, y = f.y - (60 + 220 * q);
    ctx.save();
    const su = f.team === 'allies', ty = y - 60 - 160 * (1 - q);   // the trail it leaves as it sinks
    const g = ctx.createLinearGradient(x, y, x, ty);
    g.addColorStop(0, su ? `rgba(240,60,30,${0.7 * a})` : `rgba(255,165,45,${0.7 * a})`);
    g.addColorStop(1, su ? 'rgba(240,50,25,0)' : 'rgba(255,160,40,0)');
    ctx.strokeStyle = g; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y - 3); ctx.quadraticCurveTo(x - 10, y - 60, x + 4, ty); ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';   // the burning flare: a hard white point and its glare
    const rr = 26 * a; ctx.globalAlpha = a;
    ctx.drawImage(glowSprite('flare'), x - rr, y - rr, rr * 2, rr * 2);
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, TAU); ctx.fill();
    ctx.restore();
  }
}
// the pools of light under the flares in view: [{ x, y, r, a }] in screen pixels, a: brightness
const FLARE_LIGHT = '255,246,226';
function flarePools() {
  const out = [], sc = cam.scale;
  for (const f of flaresV) {
    const a = flareBright(f), r = f.r * sc, x = W / 2 + (f.x - cam.x) * sc, y = H / 2 + (f.y - cam.y) * sc;
    if (a <= 0 || x < -r || y < -r || x > W + r || y > H + r) continue;
    out.push({ x, y, r, a });
  }
  return out.length ? out : null;
}
// the beams and the flares' pools of light together (L: { b: beams, f: pools }), at strength a
function drawLights(c, L, a) {
  drawBeams(c, L.b, a);
  for (const p of L.f) {
    const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r), k = a * p.a;
    g.addColorStop(0, `rgba(${FLARE_LIGHT},${k})`); g.addColorStop(0.55, `rgba(${FLARE_LIGHT},${k * 0.8})`); g.addColorStop(1, `rgba(${FLARE_LIGHT},0)`);
    c.fillStyle = g; c.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
  }
}
// each beam: a cone fading with distance, brightest along its middle; a = strength (1 for the masks)
function drawBeams(c, beams, a) {
  const H0 = CONDS.HEADLIGHTS, L = H0.range * cam.scale, sp = H0.spread;
  for (const b of beams) {
    const g = c.createRadialGradient(b.x, b.y, 0, b.x, b.y, L);
    g.addColorStop(0, `rgba(${H0.color},${a})`); g.addColorStop(0.45, `rgba(${H0.color},${a * 0.7})`); g.addColorStop(1, `rgba(${H0.color},0)`);
    c.fillStyle = g; c.beginPath(); c.moveTo(b.x, b.y);
    c.arc(b.x, b.y, L, b.a - sp, b.a + sp); c.closePath(); c.fill();
  }
}
// an offscreen layer the size of the screen, for the darkness and veil with the beams cut out
let beamCv = null;
function beamLayer() {
  if (!beamCv) beamCv = document.createElement('canvas');
  if (beamCv.width !== Math.round(W * DPR) || beamCv.height !== Math.round(H * DPR)) { beamCv.width = Math.round(W * DPR); beamCv.height = Math.round(H * DPR); }
  const c = beamCv.getContext('2d'); c.setTransform(DPR, 0, 0, DPR, 0, 0); c.globalAlpha = 1;
  return c;
}
// lightning: strikes at random intervals (each player's own sky); returns how bright the sky is now, 0..1. A
// strike is a quick double flicker; its thunder follows a second or few later, nearer strikes sooner and louder.
const storm = { next: 0, t: -9, k: 1 };
function lightningNow(Wt) {
  const L = Wt.lightning;
  if (!L) { storm.next = 0; return 0; }
  if (!storm.next) storm.next = now + rand(L.every[0], L.every[1]) * 0.5;
  if (now >= storm.next) {
    storm.t = now; storm.k = rand(0.6, 1); storm.next = now + rand(L.every[0], L.every[1]);
    const delay = rand(0.6, 3.5) * (1.3 - storm.k);
    setTimeout(() => Sound.thunder(storm.k), delay * 1000);
  }
  const a = now - storm.t;
  if (a > 0.45) return 0;
  const flick = a < 0.07 ? 1 : a < 0.13 ? 0.25 : a < 0.2 ? 0.85 : Math.max(0, 1 - (a - 0.2) / 0.25) * 0.6;
  return L.flash * storm.k * flick;
}
// '#rrggbb' colours a and b mixed, f of the way to b
function mixHex(a, b, f) {
  const p = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }, A = p(a), B = p(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * f).toString(16).padStart(2, '0')).join('');
}
// '#rrggbb' -> rgba with alpha a
function hexA(h, a) { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
// rain streaks / snowflakes in screen space; they shift as the camera moves, so the ground slides under them
function drawPrecip(pr) {
  if (!pr || !SET.weatherFx) { precip.drops.length = 0; precip.kind = ''; return; }
  const fx = FX_DETAIL[SET.effectsDetail] || FX_DETAIL.high;
  const n = Math.round(pr.n * fx.keep * (W * H) / (1600 * 900));
  if (precip.kind !== pr.kind) { precip.drops.length = 0; precip.kind = pr.kind; }
  const sc = cam.scale, dxc = (cam.x - precip.camX) * sc, dyc = (cam.y - precip.camY) * sc;
  precip.camX = cam.x; precip.camY = cam.y;
  const shift = Math.hypot(dxc, dyc) < 300;          // a big camera jump (deploying): just let them be
  while (precip.drops.length < n) precip.drops.push({ x: Math.random() * W, y: Math.random() * H, z: rand(0.6, 1.2), ph: rand(0, TAU) });
  if (precip.drops.length > n) precip.drops.length = n;
  const sa = Math.sin(pr.angle), ca = Math.cos(pr.angle), dt = Math.min(0.05, frameDt || 0.016);
  ctx.strokeStyle = pr.color; ctx.fillStyle = pr.color; ctx.lineCap = 'round';
  ctx.lineWidth = 0.9;
  if (pr.kind === 'rain') ctx.beginPath();
  for (const d of precip.drops) {
    const sp = pr.speed * d.z;
    d.x += sa * sp * dt - (shift ? dxc : 0); d.y += ca * sp * dt - (shift ? dyc : 0);
    if (pr.kind === 'snow') d.x += Math.sin(now * 1.3 + d.ph) * 18 * dt;
    if (d.y > H + 20) { d.y -= H + 40; d.x = Math.random() * W; }
    if (d.y < -20) d.y += H + 40;
    if (d.x > W + 20) d.x -= W + 40; else if (d.x < -20) d.x += W + 40;
    if (pr.kind === 'rain') { const L = pr.len * d.z; ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - sa * L, d.y - ca * L); }
    else { ctx.globalAlpha = 0.5 + 0.5 * (d.z - 0.6) / 0.6; ctx.beginPath(); ctx.arc(d.x, d.y, pr.size * d.z, 0, TAU); ctx.fill(); }
  }
  if (pr.kind === 'rain') ctx.stroke();
  ctx.globalAlpha = 1;
}
// HUD: this battle's conditions, small, under the logistics ring
// HUD: this battle's conditions as symbols (time of day, then the weather if it isn't clear), under the logistics ring
function drawCondLabel(y) {
  const [T, Wt] = condParts();
  let x = 26;
  for (const ic of [T.icon, Wt.icon]) if (ic) { drawCondIcon(ic, x, y + 4, 9); x += 26; }
}
// a weather/time symbol centred on (x, y), about 2s across, in the HUD's cream on a dark outline
function drawCondIcon(ic, x, y, s) {
  const c = ctx, col = '#e2d7aa';   // every symbol in the HUD's cream
  c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
  c.shadowColor = 'rgba(0,0,0,0.7)'; c.shadowBlur = 3;
  const sun = (cx, cy, r, rays) => {
    c.fillStyle = col; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.fill();
    c.strokeStyle = col; c.lineWidth = 1.4; c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU;
      if (rays === 'up' && Math.sin(a) > 0.1) continue;
      c.moveTo(cx + Math.cos(a) * r * 1.45, cy + Math.sin(a) * r * 1.45); c.lineTo(cx + Math.cos(a) * r * 1.9, cy + Math.sin(a) * r * 1.9);
    }
    c.stroke();
  };
  const cloud = (cx, cy, k, col) => {
    c.fillStyle = col; c.beginPath();
    c.arc(cx - s * 0.45 * k, cy + s * 0.1 * k, s * 0.42 * k, 0, TAU);
    c.arc(cx + s * 0.05 * k, cy - s * 0.2 * k, s * 0.55 * k, 0, TAU);
    c.arc(cx + s * 0.55 * k, cy + s * 0.12 * k, s * 0.4 * k, 0, TAU);
    c.rect(cx - s * 0.45 * k, cy + s * 0.1 * k, s * k, s * 0.42 * k); c.fill();
  };
  if (ic === 'sun') sun(x, y, s * 0.5);
  else if (ic === 'sunrise' || ic === 'sunset') {
    c.save(); c.beginPath(); c.rect(x - s * 1.2, y - s * 1.3, s * 2.4, s * 1.3); c.clip();
    sun(x, y + s * 0.25, s * 0.5, 'up'); c.restore();
    c.strokeStyle = col; c.lineWidth = 1.4; c.beginPath(); c.moveTo(x - s, y + s * 0.25); c.lineTo(x + s, y + s * 0.25); c.stroke();
    const up = ic === 'sunrise', ay = y + s * 0.85;   // arrow under the horizon: up for dawn, down for dusk
    c.beginPath(); c.moveTo(x, ay + (up ? 0.3 : -0.3) * s); c.lineTo(x, ay - (up ? 0.3 : -0.3) * s); c.stroke();
    c.beginPath(); c.moveTo(x - s * 0.25, ay + (up ? -0.05 : 0.05) * s); c.lineTo(x, ay - (up ? 0.3 : -0.3) * s); c.lineTo(x + s * 0.25, ay + (up ? -0.05 : 0.05) * s); c.stroke();
  } else if (ic === 'moon') {
    // crescent: the moon's disc less a second disc set up and to the right (cut where the two circles meet)
    const R = s * 0.75, r = s * 0.62, ox = s * 0.4, oy = -s * 0.3, d = Math.hypot(ox, oy);
    const k = (R * R - r * r + d * d) / (2 * d), h = Math.sqrt(R * R - k * k), ux = ox / d, uy = oy / d;
    const p1 = [k * ux - h * uy, k * uy + h * ux], p2 = [k * ux + h * uy, k * uy - h * ux];
    c.fillStyle = col; c.beginPath();
    c.arc(x, y, R, Math.atan2(p1[1], p1[0]), Math.atan2(p2[1], p2[0]), false);
    c.arc(x + ox, y + oy, r, Math.atan2(p2[1] - oy, p2[0] - ox), Math.atan2(p1[1] - oy, p1[0] - ox), true);
    c.fill();
  } else if (ic === 'cloud') cloud(x, y, 1, col);
  else if (ic === 'rain' || ic === 'storm') {
    cloud(x, y - s * 0.3, 0.95, col);
    if (ic === 'storm') {
      c.fillStyle = col; c.strokeStyle = 'rgba(0,0,0,0.75)'; c.lineWidth = 1.2; c.beginPath();
      c.moveTo(x + s * 0.05, y + s * 0.15); c.lineTo(x - s * 0.3, y + s * 0.7); c.lineTo(x - s * 0.02, y + s * 0.7);
      c.lineTo(x - s * 0.2, y + s * 1.2); c.lineTo(x + s * 0.35, y + s * 0.55); c.lineTo(x + s * 0.06, y + s * 0.55); c.lineTo(x + s * 0.3, y + s * 0.15);
      c.closePath(); c.stroke(); c.fill();
    }
    c.strokeStyle = col; c.lineWidth = 1.3; c.beginPath();
    for (const dx of ic === 'storm' ? [-0.65, 0.65] : [-0.5, 0, 0.5]) { c.moveTo(x + dx * s, y + s * 0.35); c.lineTo(x + dx * s - s * 0.15, y + s * 0.85); }
    c.stroke();
  } else if (ic === 'fog') {
    c.strokeStyle = col; c.lineWidth = 1.6; c.beginPath();
    [[-0.5, -0.9, 0.7], [0, -0.6, 0.9], [0.5, -0.9, 0.5]].forEach(([dy, a, b]) => { c.moveTo(x + a * s, y + dy * s); c.lineTo(x + b * s, y + dy * s); });
    c.stroke();
  } else if (ic === 'snow') {
    c.strokeStyle = col; c.lineWidth = 1.4; c.beginPath();
    for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI + Math.PI / 2; c.moveTo(x + Math.cos(a) * s * 0.85, y + Math.sin(a) * s * 0.85); c.lineTo(x - Math.cos(a) * s * 0.85, y - Math.sin(a) * s * 0.85); }
    c.stroke();
  }
  c.restore();
}
// ---- battle intro: "Die Schlacht beginnt!" / "Бой начинается!" with the side's emblem ----
const INTRO_LEN = 4.6;
const INTRO_TEXT = {
  de: { head: 'Die Schlacht beginnt!', sub: 'DEUTSCHES REICH' },
  su: { head: 'Бой начинается!', sub: 'СОВЕТСКИЙ СОЮЗ' },
  us: { head: 'The battle begins!', sub: 'UNITED STATES' },
  gb: { head: 'The battle begins!', sub: 'UNITED KINGDOM' },
};
let intro = null;
// ---- promotion popup: a small card that drops in under the battle status, then slides away ----
const PROMO_LEN = 3.8;
const promo = { lastRank: null, lastTeam: null, show: null };
function promoted(team, rank) {
  promo.show = { team, rank, t: now };
  Sound.tone([523, 659, 784], 0.09, 0.05);       // quiet rising chime
}
function drawPromo() {
  const p = promo.show;
  if (!p) return;
  const a = now - p.t;
  if (a > PROMO_LEN) { promo.show = null; return; }
  const ease = x => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
  const inn = ease(a / 0.35), out = clamp((PROMO_LEN - a) / 0.5, 0, 1);
  const w = 290, h = 58, x = W / 2 - w / 2, y = 92 - 16 * (1 - inn) - 10 * (1 - out);
  const r = RANKS[p.team][p.rank];
  if (!r) return;
  ctx.save();
  ctx.globalAlpha = inn * out;
  ctx.fillStyle = 'rgba(20,19,14,0.88)'; rrect(ctx, x, y, w, h, 4); ctx.fill();
  ctx.strokeStyle = 'rgba(231,220,177,0.35)'; ctx.lineWidth = 1; rrect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 4); ctx.stroke();
  ctx.fillStyle = TEAMS[p.team].mini; ctx.fillRect(x, y + 4, 3, h - 8);
  // a light glint sweeps across the card once it has landed
  const sw = clamp((a - 0.3) / 0.6, 0, 1);
  if (sw > 0 && sw < 1) {
    ctx.save(); rrect(ctx, x, y, w, h, 4); ctx.clip();
    const gx = x - 60 + (w + 120) * sw, g = ctx.createLinearGradient(gx - 40, 0, gx + 40, 0);
    g.addColorStop(0, 'rgba(255,245,210,0)'); g.addColorStop(0.5, 'rgba(255,245,210,0.18)'); g.addColorStop(1, 'rgba(255,245,210,0)');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h); ctx.restore();
  }
  // insignia pops slightly as it lands
  const pop = 1 + 0.25 * Math.max(0, 1 - Math.abs(a - 0.3) / 0.2);
  drawInsignia(ctx, p.team, p.rank, x + 32, y + h / 2, 34 * pop);
  hudText(p.team === 'de' ? 'BEFÖRDERT' : p.team === 'su' ? 'ПОВЫШЕНИЕ' : 'PROMOTED', x + 62, y + 18, 11, '#d9b46b', 'left', 600);
  hudText(r[1], x + 62, y + 38, 19, '#f2ead0', 'left', 600);
  ctx.restore();
}
// ---- end of battle: SIEG / NIEDERLAGE, ПОБЕДА / ПОРАЖЕНИЕ ----
const END_WORDS = {
  de: { win: 'SIEG', lose: 'NIEDERLAGE' },
  su: { win: 'ПОБЕДА', lose: 'ПОРАЖЕНИЕ' },
  us: { win: 'VICTORY', lose: 'DEFEAT' },
  gb: { win: 'VICTORY', lose: 'DEFEAT' },
};
let endScreen = null;   // { w: winning side, t: when it started }
let endSummary = null;  // both sides' battle from the server's 're' event (see teamSummary in server/game.js)
// The end screen has two stages: the banner (SIEG / ПОБЕДА...) alone for END_BANNER seconds, then it shrinks to
// the top over END_MOVE seconds and the debrief comes up under it: your battle (stats, ribbons, medals) beside
// both sides' (totals and best crews), with a Main menu button in the bottom letterbox and the next battle's countdown.
const END_BANNER = 4.5, END_MOVE = 0.8;
const easeOut = x => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
// 0 while the banner has the screen, 1 once the debrief is fully up
const endStage = () => (endScreen ? easeOut((now - endScreen.t - END_BANNER) / END_MOVE) : 0);
// both sides' battle when the server's summary is missing (joined during the break): what the scoreboard knows
function boardSummary() {
  if (!board) return null;
  const out = {};
  for (const tm of ['axis', 'allies']) {
    const l = board.filter(r => TEAM_IDS[r[1]] === tm), sum = f => l.reduce((n, r) => n + r[f], 0);
    out[tm] = { score: sum(3), kills: sum(4), losses: sum(5), crews: l.length,
      top: l.slice().sort((p, q) => q[3] - p[3]).slice(0, 5).map(r => [r[2], r[9], r[6], r[3], r[4], r[5], 1, r[0]]) };
  }
  return out;
}
function endPanel(x, y, w, h, title) {
  ctx.fillStyle = 'rgba(18,17,12,0.9)'; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(93,86,57,0.9)'; ctx.lineWidth = 1.5; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  hudText(title, x + 16, y + 20, 14, '#d9b46b', 'left', 600);
  ctx.fillStyle = 'rgba(217,180,107,0.3)'; ctx.fillRect(x + 16, y + 36, w - 32, 1);
}
// your battle: who you are, your numbers, your ribbons and medals
function drawYourBattle(x, y, w, h, side) {
  endPanel(x, y, w, h, 'Your battle');
  const st = (battleSummary && battleSummary.st) || you || {}, nat = myNation(side), rank = st.rank || 0;
  const rk = RANKS[nat] && RANKS[nat][rank];
  drawInsignia(ctx, nat, rank, x + 34, y + 66, 22);
  hudText(playerName, x + 58, y + 60, 20, '#f2ead0', 'left', 600);
  if (rk) hudText(rk[1], x + 58, y + 81, 12, '#a99f78', 'left', 400);
  const cell = (cells, cy, big) => cells.forEach(([k, v], i) => {
    const sx = x + w * (i + 0.5) / cells.length;
    hudText(v, sx, cy, big ? 30 : 19, big ? '#f2ead0' : '#e2d9b8');
    hudText(k, sx, cy + (big ? 26 : 19), big ? 11 : 10, '#8d8668', 'center', 400);
  });
  const kd = (st.kills || 0) / Math.max(1, st.deaths || 0);
  cell([['SCORE', fmt(st.score || 0)], ['KILLS', String(st.kills || 0)], ['DEATHS', String(st.deaths || 0)]], y + 124, true);
  cell([['K/D', kd.toFixed(kd >= 10 ? 0 : 1)], ['BEST STREAK', String(st.streak || 0)], ['HEAVIES', String(st.heavy || 0)], ['COMPONENTS', String(st.parts || 0)]], y + 186, false);
  ctx.fillStyle = 'rgba(217,180,107,0.3)'; ctx.fillRect(x + 16, y + 226, w - 32, 1);
  hudText('RIBBONS AND MEDALS', x + 16, y + 244, 12, '#d9b46b', 'left', 600);
  const hasAwards = battleSummary && (Object.keys(battleSummary.rb || {}).length || (battleSummary.md || []).length);
  if (hasAwards) drawBattleAwards(x + w / 2, y + 270, ctx.globalAlpha, w - 40);
  else hudText('None this battle', x + w / 2, y + 290, 12, '#8d8668', 'center', 400);
}
// both sides: totals compared row by row, then each side's best crews
function drawSidesBattle(x, y, w, h, wt) {
  endPanel(x, y, w, h, 'The battle');
  const ts = endSummary || boardSummary();
  if (!ts) { hudText('No battle report', x + w / 2, y + h / 2, 13, '#8d8668', 'center', 400); return; }
  const cx = x + w / 2, colX = { axis: x + w * 0.2, allies: x + w * 0.8 };
  for (const tm of ['axis', 'allies']) {
    // the side's own emblem (the Allies' shield, not their lead nation's star), as on the banner
    ctx.save(); ctx.translate(colX[tm], y + 64); drawFactionMark(ctx, tm, 13); ctx.restore();
    hudText(TEAMS[tm].name.toUpperCase(), colX[tm], y + 92, 16, TEAMS[tm].mini);
    hudText(tm === wt ? 'VICTORIOUS' : 'DEFEATED', colX[tm], y + 110, 10, tm === wt ? '#f6e27a' : '#8d8668', 'center', 600);
  }
  hudText('vs', cx, y + 78, 13, '#8d8668', 'center', 400);
  const rows = [['Score', 'score', fmt], ['Enemies destroyed', 'kills'], ['Vehicles lost', 'losses', null, true],
    ['Objectives captured', 'caps'], ['Objectives neutralized', 'neut'], ['Components destroyed', 'parts'],
    ['Guns emplaced', 'guns'], ['Vehicles deployed', 'used'], ['Reserves left', 'left']]
    .filter(([, k]) => ts.axis[k] !== undefined && ts.allies[k] !== undefined && !(k === 'guns' && !ts.axis[k] && !ts.allies[k]));
  let ry = y + 140;
  rows.forEach(([label, k, f, lowWins], i) => {
    if (i % 2) { ctx.fillStyle = 'rgba(255,255,255,0.035)'; ctx.fillRect(x + 12, ry - 11, w - 24, 22); }
    const a = ts.axis[k], b = ts.allies[k], lead = a === b ? null : (a > b) !== !!lowWins ? 'axis' : 'allies';
    hudText(label, cx, ry, 12, '#a99f78', 'center', 400);
    for (const tm of ['axis', 'allies']) hudText((f || String)(ts[tm][k]), colX[tm], ry, 16, lead === tm ? '#f6ecd0' : '#a8a084', 'center', lead === tm ? 600 : 400);
    ry += 22;
  });
  ry += 12;
  ctx.fillStyle = 'rgba(217,180,107,0.3)'; ctx.fillRect(x + 16, ry, w - 32, 1);
  hudText('BEST CREWS', x + 16, ry + 18, 12, '#d9b46b', 'left', 600);
  ry += 42;
  for (const tm of ['axis', 'allies']) {
    const x0 = tm === 'axis' ? x + 16 : cx + 8, x1 = tm === 'axis' ? cx - 8 : x + w - 16;
    (ts[tm].top || []).forEach((r, i) => {
      const yy = ry + i * 22, mine = you && r[7] === you.id;
      if (mine) { ctx.fillStyle = 'rgba(231,220,177,0.14)'; ctx.fillRect(x0 - 4, yy - 11, x1 - x0 + 8, 22); }
      hudText(String(i + 1), x0 + 6, yy, 11, '#8d8668', 'center', 400);
      drawInsignia(ctx, Z.FACTIONS[r[1]] ? r[1] : leadNation(tm), r[2], x0 + 26, yy, 14);
      ctx.save(); ctx.beginPath(); ctx.rect(x0 + 38, yy - 11, x1 - x0 - 120, 22); ctx.clip();
      hudText(r[0], x0 + 42, yy, 13, mine ? '#fff6c8' : '#e8e0c0', 'left', mine ? 600 : 400);
      ctx.restore();
      hudText(`${r[4]}/${r[5]}`, x1 - 58, yy, 11, '#8d8668', 'right', 400);
      hudText(fmt(r[3]), x1, yy, 13, '#e8e0c0', 'right', 400);
    });
  }
}
function drawEndScreen(myTeam) {
  const [w, secs] = phase, wt = OWNER[w];
  if (!wt) return;
  // joined during the break: show it already settled, straight to the debrief
  if (!endScreen || endScreen.w !== wt) endScreen = { w: wt, t: now - END_BANNER - END_MOVE - 2 };
  const a = now - endScreen.t, ease = easeOut, k = endStage();
  const won = myTeam ? wt === myTeam : true, side = myTeam || wt;
  const accent = won ? '#f6e27a' : '#e0573f';
  const m = Math.min(W, H), fs = Math.min(W * 0.11, 120), es0 = m * 0.06;
  const bar = H * 0.1 * ease(a / 0.5);
  // the banner settles at the screen's centre, then shrinks into the debrief's header
  const sB = 1 - 0.58 * k, cyA = H * 0.42, cyB = bar + 10 + sB * (m * 0.16 + es0), cx = W / 2, cy = cyA + (cyB - cyA) * k;
  ctx.save();
  // dim with a tinted vignette (darker once the debrief is up), letterbox bars
  const dim = ease(a / 0.6);
  ctx.fillStyle = `rgba(0,0,0,${(0.5 + 0.25 * k) * dim})`; ctx.fillRect(0, 0, W, H);
  const vg = ctx.createRadialGradient(cx, cyA, m * 0.15, cx, cyA, Math.max(W, H) * 0.75);
  vg.addColorStop(0, won ? 'rgba(246,226,122,0.10)' : 'rgba(224,87,63,0.10)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.globalAlpha = dim; ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, bar); ctx.fillRect(0, H - bar, W, bar);
  // ---- the banner, drawn about its centre and scaled down as it rises ----
  ctx.save(); ctx.translate(cx, cy); ctx.scale(sB, sB);
  // the winner's emblem drops in with a glow
  const ea = ease((a - 0.2) / 0.7), es = es0 * (1.5 - 0.5 * ea), ey = -m * 0.16;
  ctx.globalAlpha = ea;
  const g = ctx.createRadialGradient(0, ey, 0, 0, ey, es * 3);
  g.addColorStop(0, won ? 'rgba(255,236,170,0.4)' : 'rgba(255,120,90,0.3)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, ey, es * 3, 0, TAU); ctx.fill();
  ctx.save(); ctx.translate(0, ey); drawFactionMark(ctx, wt, es); ctx.restore();
  // title in your side's language, settling in from wide letter spacing
  const ta = ease((a - 0.45) / 0.6);
  const word = ((SET.bannerLang === 'english' ? null : END_WORDS[myNation(side)]) || END_WORDS.us)[won ? 'win' : 'lose'];
  ctx.globalAlpha = ta;
  ctx.font = `600 ${fs}px Oswald, Impact, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${(1 - ta) * 30 + 6}px`;
  ctx.lineJoin = 'round'; ctx.lineWidth = fs * 0.1; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.strokeText(word, 0, fs * 0.25);
  ctx.fillStyle = accent; ctx.fillText(word, 0, fs * 0.25);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  // English, then a rule that wipes out from the centre
  const english = !myTeam ? `${TEAMS[wt].name.toUpperCase()} VICTORIOUS` : won ? 'VICTORY' : 'DEFEAT';
  ctx.globalAlpha = ease((a - 0.8) / 0.5) * (1 - k);   // too small to read once the banner has shrunk
  if (english !== word) hudText(english, 0, fs * 0.85, Math.max(14, fs * 0.17), '#e8e0c0', 'center', 400);
  const lw = Math.min(W * 0.55, 620) * ease((a - 0.9) / 0.6);
  ctx.globalAlpha = 1; ctx.fillStyle = accent; ctx.fillRect(-lw / 2, fs * 1.08, lw, 2);
  ctx.restore();
  // how it was won: under the banner's rule, at full size whatever the banner's scale
  const by = cy + sB * fs * 1.08 + 24 - 6 * k;
  ctx.globalAlpha = ease((a - 1.2) / 0.5);
  // in an operation, what it means for the town, and for the operation if it was the key city
  const took = wt === ATTACKER, s = TEAMS[wt].name === 'Allies' ? '' : 's';
  const opLine = OP_BATTLE && (took && OP_LIVE.key[wt] === OP_BATTLE.town ? `${TEAMS[wt].name} take${s} ${PLACE} and win${s} the operation` : `${TEAMS[wt].name} ${took ? 'take' : 'hold'}${s} ${PLACE}`);
  hudText(opLine ? (phase[2] === 1 ? 'Time runs out — ' : phase[2] === 2 ? 'Sudden death — ' : '') + opLine
    : phase[2] === 3 ? `${TEAMS[enemyOfSide(wt)].name} has run out of tickets`
    : phase[2] === 4 ? `Time — ${TEAMS[wt].name} has more tickets left`
    : phase[2] === 2 ? `Sudden death — ${TEAMS[wt].name} retakes the last objective`
    : phase[2] === 1 ? `Time runs out — ${TEAMS[wt].name} holds the line`
    : wt === ATTACKER ? `${TEAMS[wt].name} ${MAP.attackerWins || 'takes every objective'}` : `${TEAMS[wt].name} holds the line`,
    cx, by, 17 - 2 * k, '#d9cf9f', 'center', 400);
  // ---- the debrief: your battle and both sides', laid out at a base size and scaled to the room there is ----
  if (k > 0) {
    const mineToo = !!you, Wb = mineToo ? 1080 : 660, Hb = 520, gap = 20, yourW = 400;
    const top = by + 22, bottom = H - bar - 40;
    const ks = clamp(Math.min((W - 40) / Wb, (bottom - top) / Hb), 0.5, 1.35);
    const x0 = (W - Wb * ks) / 2;
    ctx.save(); ctx.translate(x0, top + (1 - k) * 30); ctx.scale(ks, ks);
    ctx.globalAlpha = k;
    if (mineToo) drawYourBattle(0, 0, yourW, Hb, side);
    ctx.globalAlpha = easeOut((now - endScreen.t - END_BANNER - 0.2) / END_MOVE);
    drawSidesBattle(mineToo ? yourW + gap : 0, 0, mineToo ? Wb - yourW - gap : Wb, Hb, wt);
    ctx.restore();
  }
  // countdown to the next battle: a draining bar above the bottom letterbox (the Main menu button sits in it)
  ctx.globalAlpha = ease((a - 0.6) / 0.5);
  const total = Z.ROUND_END || 30, f = clamp(secs / total, 0, 1), cw = Math.min(W * 0.4, 420), cy2 = H - bar - 14;
  ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(cx - cw / 2, cy2, cw, 3);
  ctx.fillStyle = accent; ctx.fillRect(cx - cw / 2, cy2, cw * f, 3);
  hudText(`Next battle${phase[3] ? ': ' + phase[3] : ''} in ${secs}s  ·  stay to fight on  ·  T — switch sides`, cx, cy2 - 13, 13, '#b9b195', 'center', 400);
  ctx.restore();
}
// coalition shields pre-rendered once (drawCoalitionBadge clears the canvas it's given)
const coalBadgeCache = {};
function coalitionBadgeImage(coal) {
  if (!coalBadgeCache[coal]) {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 144;
    drawCoalitionBadge(cv.getContext('2d'), coal, cv.width, cv.height);
    coalBadgeCache[coal] = cv;
  }
  return coalBadgeCache[coal];
}
function battleIntro(team) {
  if (devMode) return;   // not in dev mode (npm run dev): straight into the battle
  if (isSide(team)) team = myNation(team);   // the intro is in your own nation's language
  if (!TEAMS[team] || !INTRO_TEXT[team]) return;
  intro = { team, t: now };
  msg = { text: '', t: 0, dur: 0 };   // clear any pending banner so it doesn't sit under the intro
  if (you) Sound.play('boom', 0.55, 0.45, 1.5);  // distant artillery rolling across the steppe
}
function drawIntro() {
  if (!intro) return;
  const a = now - intro.t;
  if (a > INTRO_LEN) { intro = null; return; }
  const ease = x => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
  const out = clamp((INTRO_LEN - a) / 0.8, 0, 1);              // everything fades over the last 0.8 s
  const T = SET.bannerLang === 'english' ? { head: INTRO_TEXT.us.head, sub: TEAMS[intro.team].name.toUpperCase() } : INTRO_TEXT[intro.team], col = TEAMS[intro.team].mini;
  const cx = W / 2, cy = H * 0.44;
  ctx.save();
  // dim the field and slide in letterbox bars
  ctx.fillStyle = `rgba(0,0,0,${0.45 * ease(a / 0.4) * out})`; ctx.fillRect(0, 0, W, H);
  const bar = H * 0.11 * ease(a / 0.45) * out;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, bar); ctx.fillRect(0, H - bar, W, bar);
  // emblem: scales down into place with a soft glow behind it
  const ea = ease((a - 0.15) / 0.6), es = Math.min(W, H) * 0.075 * (1.6 - 0.6 * ea);
  ctx.globalAlpha = ea * out;
  const g = ctx.createRadialGradient(cx, cy - es * 1.9, 0, cx, cy - es * 1.9, es * 2.6);
  g.addColorStop(0, 'rgba(255,240,200,0.35)'); g.addColorStop(1, 'rgba(255,240,200,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy - es * 1.9, es * 2.6, 0, TAU); ctx.fill();
  ctx.save(); ctx.translate(cx, cy - es * 1.9); drawFactionMark(ctx, intro.team, es); ctx.restore();
  // headline: settles in from wide letter spacing
  const ha = ease((a - 0.45) / 0.55), fs = Math.min(W * 0.072, 92);
  ctx.globalAlpha = ha * out;
  ctx.font = `600 ${fs}px Oswald, Impact, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${(1 - ha) * 18 + 2}px`;
  ctx.lineJoin = 'round'; ctx.lineWidth = fs * 0.12; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.strokeText(T.head, cx, cy + fs * 0.35);
  ctx.fillStyle = '#f2ead0'; ctx.fillText(T.head, cx, cy + fs * 0.35);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  // a rule wipes out from the centre, then the faction name and coalition
  const wa = ease((a - 0.9) / 0.5), lw = Math.min(W * 0.5, 560) * wa;
  ctx.globalAlpha = out;
  ctx.fillStyle = col; ctx.fillRect(cx - lw / 2, cy + fs * 0.95, lw, 3);
  ctx.globalAlpha = ease((a - 1.1) / 0.5) * out;
  // "DEUTSCHES REICH · [shield] AXIS"
  const coal = Z.FACTIONS[intro.team].coalition, ts = Math.max(13, fs * 0.2), ty = cy + fs * 0.95 + 26;
  const lead = `${T.sub}  ·  `, word = coal.toUpperCase();
  ctx.font = `400 ${ts}px Oswald, Impact, sans-serif`;
  const bh = ts * 1.5, bw = bh * 64 / 72, gap = ts * 0.4;
  const ldw = ctx.measureText(lead).width, ww = ctx.measureText(word).width, x0 = cx - (ldw + bw + gap + ww) / 2;
  hudText(lead, x0, ty, ts, '#d9cf9f', 'left', 400);
  ctx.drawImage(coalitionBadgeImage(coal), x0 + ldw, ty - bh / 2, bw, bh);
  hudText(word, x0 + ldw + bw + gap, ty, ts, '#d9cf9f', 'left', 400);
  ctx.restore();
}
let deathInfo = null;

function lerpEnt(a, b, f, angles) {
  const o = Object.assign({}, b);
  o.x = lerp(a.x, b.x, f); o.y = lerp(a.y, b.y, f);
  for (const k of angles) o[k] = lerpAngle(a[k], b[k], f);
  return o;
}
function interpolate() {
  if (!snaps.length || offset === null) { vTanks = []; vBullets = []; vObs = []; return; }
  renderT = now + offset - INTERP_DELAY;
  while (snaps.length > 2 && snaps[1].tm <= renderT) snaps.shift();
  const s0 = snaps[0], s1 = snaps[1] || s0;
  const f = s1.tm > s0.tm ? clamp((renderT - s0.tm) / (s1.tm - s0.tm), 0, 1) : 1;
  vTanks = []; vBullets = []; vObs = [];
  for (const [id, b] of s1.T) { const a = s0.T.get(id); vTanks.push(a ? lerpEnt(a, b, f, ['hullA', 'turA', 'gunRel']) : b); }
  for (const [id, b] of s1.B) {
    const a = s0.B.get(id), v = a ? lerpEnt(a, b, f, []) : b;
    // where each round was first seen (just out of the muzzle): its tracer grows from there instead of
    // reaching back through the turret
    let o = bOrigin.get(id);
    if (!o) { o = { x: v.x, y: v.y, a: v.a }; bOrigin.set(id, o); }
    // it ricocheted (its heading jumped): the tracer starts again from the plate, rather than reaching back
    // along the new heading through the tank it skipped off
    else if (Math.abs(angDiff(v.a, o.a)) > 0.2) { o.x = v.x; o.y = v.y; o.a = v.a; }
    v.trav = Math.hypot(v.x - o.x, v.y - o.y);
    vBullets.push(v);
  }
  if (bOrigin.size > 400) for (const id of bOrigin.keys()) if (!s1.B.has(id)) bOrigin.delete(id);
  for (const [id, b] of s1.O) { const a = s0.O.get(id); vObs.push(a ? lerpEnt(a, b, f, ['a', 'gunA']) : b); }

  while (eventQ.length && eventQ[0].tm <= renderT) handleEvent(eventQ.shift().e);
}

function updateLocal(dt) {
  // per-tank animation: track phase, tread marks, hit flash, recoil, smoke
  for (const t of vTanks) {
    let st = tstate.get(t.id);
    if (!st || st.cls !== t.cls) {
      st = { cls: t.cls, recoil: t.cls.guns.map(() => 0), phase: st ? st.phase : 0, px: t.x, py: t.y, dist: 0, flash: 0, hp: t.hp, seen: now };
      tstate.set(t.id, st);
    }
    const dx = t.x - st.px, dy = t.y - st.py;
    if (Math.abs(dx) + Math.abs(dy) > 300) { st.px = t.x; st.py = t.y; }  // respawn teleport
    st.phase += dx * Math.cos(t.hullA) + dy * Math.sin(t.hullA);
    st.dist += Math.hypot(dx, dy);
    if (st.dist > t.r * 0.45) { st.dist = 0; addMarks(t); }
    st.px = t.x; st.py = t.y;
    if (t.hp < st.hp - 0.005) st.flash = Math.min(1, st.flash + 0.6);
    st.hp = t.hp;
    st.flash = Math.max(0, st.flash - dt * 6);
    for (let i = 0; i < st.recoil.length; i++) st.recoil[i] = Math.max(0, st.recoil[i] - dt * 4);
    st.seen = now;
    t.st = st;
    if (t.hp < 0.35 && Math.random() < dt * 10)
      addP(t.x + rand(-6, 6), t.y + rand(-6, 6), rand(-10, 10), rand(-25, -5), rand(1, 2), t.r * 0.5, '#4a4641', 'smoke');
    // destroyed components (just effects, no damage): a small fuel fire on that side's rear third, and
    // rounds cooking off from the middle of the hull
    if (t.fx && t.cls) {
      const hl = t.cls.hull[0] * t.r / 2, hw = t.cls.hull[1] * t.r / 2, c = Math.cos(t.hullA), s = Math.sin(t.hullA);
      const at = (lx, ly) => [t.x + lx * c - ly * s, t.y + lx * s + ly * c];
      // engine knocked out: a steady plume of white smoke from the engine bay, until it's repaired
      if (t.fx & 16 && Math.random() < dt * 9) {
        const [ex, ey] = at(-hl * rand(0.45, 0.75), rand(-hw, hw) * 0.35);
        addP(ex, ey, rand(-8, 8), rand(-30, -14), rand(1.4, 2.4), t.r * rand(0.35, 0.55), pick(['#eeece6', '#e2e0d9', '#f5f3ee']), 'smoke');
      }
      if (t.fx & 1) {
        const [fx, fy] = at(-hl * 0.55, (t.fx & 4 ? 1 : -1) * hw * 0.8);
        if (Math.random() < dt * 18) addP(fx + rand(-4, 4), fy + rand(-4, 4), rand(-6, 6), rand(-26, -10), rand(0.2, 0.45), t.r * rand(0.14, 0.26), pick(['#ffb347', '#ff7b2e', '#ffd56b']), 'fire');
        if (Math.random() < dt * 5) addP(fx, fy, rand(-6, 6), rand(-22, -8), rand(0.9, 1.6), t.r * 0.3, '#3a3631', 'smoke');
      }
      // ammo cooking off: rapid bangs along the side that was hit, each spraying a fan of sparks out of it
      if (t.fx & 2 && Math.random() < dt * 11) {
        const sd = t.fx & 8 ? 1 : -1, [ax, ay] = at(rand(-0.35, 0.35) * hl, sd * hw);
        const out = t.hullA + sd * Math.PI / 2, big = Math.random() < 0.3;
        addP(ax, ay, 0, 0, big ? 0.12 : 0.08, t.r * (big ? rand(0.55, 0.8) : rand(0.3, 0.45)), '#fff1b8', 'flash');
        if (big) addP(ax, ay, 0, 0, 0.3, t.r * 0.9, '#ffe3a0', 'ring');
        for (let k = 0, n = big ? 16 : 9; k < n; k++) {
          const sa = out + rand(-0.75, 0.75), sp = rand(180, big ? 460 : 340);
          addP(ax, ay, Math.cos(sa) * sp, Math.sin(sa) * sp, rand(0.25, 0.55), t.r * rand(0.06, 0.12), pick(['#fffbe6', '#fff1b8', '#ffd56b', '#ffb347']), 'fire');
        }
        addP(ax, ay, Math.cos(out) * rand(15, 40), Math.sin(out) * rand(15, 40), rand(0.8, 1.4), t.r * 0.35, '#7d776c', 'smoke');
        if (Math.random() < 0.5) soundAt('mg', ax, ay, big ? 0.55 : 0.35, big ? 0.7 : 1.3, false);
      }
    }
  }
  for (const [id, st] of tstate) if (now - st.seen > 5) tstate.delete(id);

  for (const o of vObs) {
    let st = ostate.get(o.id);
    if (!st) { st = { hp: o.hp, flash: 0, seen: now }; ostate.set(o.id, st); }
    if (o.hp < st.hp - 0.001) st.flash = 1;
    st.hp = o.hp; st.flash = Math.max(0, st.flash - dt * 7); st.seen = now;
    o.flash = st.flash;
  }
  for (const [id, st] of ostate) if (now - st.seen > 3) ostate.delete(id);

  for (const b of vBullets) {
    if (b.kind !== 'rocket') continue;
    // a billowing smoke trail (thicker and longer-lived behind a heavy round) and the odd spark from the motor
    const heavy = b.r >= 7, ca = Math.cos(b.a), sa = Math.sin(b.a), back = b.r * (heavy ? 2 : 2.8);
    if (Math.random() < dt * (heavy ? 60 : 40))
      addP(b.x - ca * back + rand(-2, 2), b.y - sa * back + rand(-2, 2), -ca * rand(5, 20) + rand(-8, 8), -sa * rand(5, 20) + rand(-8, 8),
        rand(0.6, 1.1) * (heavy ? 1.8 : 1), b.r * rand(1.1, 1.6) * (heavy ? 1.2 : 1), pick(['#d8d3c6', '#cbc5b6', '#e2ddd0']), 'smoke');
    if (Math.random() < dt * (heavy ? 25 : 10))
      addP(b.x - ca * back, b.y - sa * back, -ca * rand(40, 90) + rand(-25, 25), -sa * rand(40, 90) + rand(-25, 25), rand(0.12, 0.25), rand(1.5, 2.5), '#ffcf70', 'spark');
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    const drag = p.type === 'smoke' ? 1.6 : p.type === 'debris' ? 3.5 : 2.5;
    const fr = Math.exp(-dt * drag);
    p.vx *= fr; p.vy *= fr;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.rot += dt * 3;
  }
  while (texts.length && now - texts[0].t > 1.4) texts.shift();
}

const myTank = () => (you ? vTanks.find(t => t.id === you.id) : null);

// =====================================================================
// Server events -> effects
// =====================================================================
const OB_COLORS = { crate: '#a57b43', drum: '#8e3a2b', depot: '#b9a877', bunker: '#8f8d86' };
function handleEvent(e) {
  switch (e.e) {
    case 'f': { // a gun fired
      const st = tstate.get(e.id);
      if (st && st.recoil[e.g] !== undefined) st.recoil[e.g] = 1;
      const mine = you && e.id === you.id;
      const kind = KINDS[e.k], r = e.r || 24, cal = e.b || 0;
      // the blast stirs up a ring of ground dust round the vehicle: more and bigger for big guns on big hulls
      if (e.du > 0 && e.tx !== undefined) {
        const du = e.du, n = Math.round(4 + du * 7), sz = r * (0.35 + 0.18 * Math.sqrt(du));
        for (let k = 0; k < n; k++) {
          const da = rand(0, TAU), sp = rand(25, 70) * (0.7 + 0.3 * du), off = r * rand(0.5, 0.9);
          addP(e.tx + Math.cos(da) * off, e.ty + Math.sin(da) * off, Math.cos(da) * sp, Math.sin(da) * sp,
            rand(0.9, 1.7) * (0.8 + 0.2 * du), sz * rand(0.7, 1.2), pick(['#c9b98f', '#bfae84', '#d4c69e']), 'smoke');
        }
      }
      const near = clamp(1 - Math.hypot(e.x - cam.x, e.y - cam.y) / 1500, 0, 1);
      if (kind === 'mg') {
        addP(e.x, e.y, Math.cos(e.a) * 60, Math.sin(e.a) * 60, 0.06, r * 0.25, '#ffe9a8', 'flash');
        const mgBy = vTanks.find(q => q.id === e.id), mount = mgBy && mgBy.cls && mgBy.cls.mgs && mgBy.cls.mgs[-1 - e.g];
        soundAt('mg', e.x, e.y, mine ? 0.8 : 0.6, 1, mine, { a: e.a, mgt: mount ? mount.t : '', cal: mount ? mount.cal : 7.9 });
      } else if (kind === 'rocket') {
        for (let k = 0; k < 4; k++) addP(e.x, e.y, -Math.cos(e.a) * rand(40, 120) + rand(-30, 30), -Math.sin(e.a) * rand(40, 120) + rand(-30, 30), rand(0.5, 1), r * 0.3, '#cfcabd', 'smoke');
        // a heavy single tube (the Sturmtiger's 380mm) is a far bigger, deeper launch than a rack's small rockets
        const S = e.mm ? clamp(Math.pow(e.mm / 150, 0.6), 1, 1.8) : 1;
        if (S > 1) {
          for (let k = 0; k < 10; k++) { const da = e.a + Math.PI + rand(-1.2, 1.2), sp = rand(30, 110); addP(e.x, e.y, Math.cos(da) * sp, Math.sin(da) * sp, rand(1, 2), r * rand(0.4, 0.7), '#cfcabd', 'smoke'); }
          if (mine) cam.shake = Math.min(18, cam.shake + 9);
        }
        soundAt('rocket', e.x, e.y, (mine ? 0.8 : 0.65) * Math.min(1.4, S), S, mine);
      } else {
        // big muzzle flash, a blast of dust thrown forward and sideways
        addP(e.x, e.y, Math.cos(e.a) * 40, Math.sin(e.a) * 40, 0.11, r * (0.6 + cal * 0.3), '#fff1b8', 'flash');
        addP(e.x, e.y, 0, 0, 0.35, r * (1 + cal * 0.5), '#fff4cc', 'ring');
        for (let k = 0; k < 3 + cal * 3; k++) {
          const sa = e.a + rand(-1.4, 1.4);
          addP(e.x, e.y, Math.cos(sa) * rand(40, 150), Math.sin(sa) * rand(40, 150), rand(0.6, 1.4), r * rand(0.3, 0.55), '#bdb7a6', 'smoke');
        }
        // weight from the actual calibre when the server sends it, else the old light/medium/heavy class
        const S = e.mm ? clamp(Math.pow(e.mm / 75, 0.55), 0.45, 1.75) : [0.8, 1, 1.4][cal];
        const shooter = vTanks.find(q => q.id === e.id), gun = shooter && shooter.cls && shooter.cls.guns[e.g];
        soundAt('cannon', e.x, e.y, (mine ? 1 : 0.9) * clamp(0.1 + 0.85 * S, 0.45, 1.5), S, mine, { mm: e.mm, v: e.v, a: e.a, brake: !!(gun && gun.brake) });
        if (mine) cam.shake = Math.min(18, cam.shake + [4, 7, 11][cal]);
        else cam.shake = Math.min(18, cam.shake + [1.5, 3, 6][cal] * near * near);
      }
      break;
    }
    case 'h':
      if (e.z === 3) {   // a shell into a house wall
        for (let k = 0; k < 6; k++) addP(e.x, e.y, -e.vx * rand(0.03, 0.12) + rand(-70, 70), -e.vy * rand(0.03, 0.12) + rand(-70, 70), rand(0.3, 0.7), rand(2, 4), rpickC(['#d8cfb4', '#9b8a68', '#bfb08a']), 'debris');
        addP(e.x, e.y, rand(-15, 15), rand(-15, 15), 1.1, 16, 'rgba(200,190,160,0.5)', 'smoke');
        soundAt('hit', e.x, e.y, 0.6);
        break;
      }
      for (let k = 0; k < 3; k++) addP(e.x, e.y, -e.vx * rand(0.05, 0.2) + rand(-60, 60), -e.vy * rand(0.05, 0.2) + rand(-60, 60), rand(0.1, 0.25), 2.5, '#ffd27a', 'spark');
      if (e.z === 4) {
        const sp = Math.hypot(e.vx, e.vy) || 1, ux = e.vx / sp, uy = e.vy / sp;
        for (let k = 0; k < 14; k++) {
          const v = rand(120, 420), a = Math.atan2(uy, ux) + rand(-0.5, 0.5);
          addP(e.x, e.y, Math.cos(a) * v, Math.sin(a) * v, rand(0.15, 0.4), rand(1.5, 3), pick(['#fff1b8', '#ffd27a', '#ffb347']), 'spark');
        }
        addP(e.x, e.y, ux * 40, uy * 40, 0.12, 14, '#fff6d8', 'flash');
        addP(e.x, e.y, rand(-10, 10), rand(-10, 10), 0.5, 10, 'rgba(210,205,190,0.5)', 'smoke');
        soundAt('ricochet', e.x, e.y, 0.75, (e.c || 75) / 75);
        break;
      }
      // MG rounds glancing off armour: sparks only, no ricochet clank
      if (!(e.z === 1 && e.m)) soundAt(e.z === 1 ? 'clank' : 'hit', e.x, e.y, 0.7, (e.c || 75) / 75);
      break;
    case 'x': {
      explosionFx(e.x, e.y, e.s);
      soundAt('boom', e.x, e.y, e.s > 30 ? 1 : 0.8, clamp(e.s / 35, 0.7, 1.8));
      const near = clamp(1 - Math.hypot(e.x - cam.x, e.y - cam.y) / 1400, 0, 1);
      cam.shake = Math.min(18, cam.shake + e.s * 0.12 * near * near);
      break;
    }
    case 'cp': {
      const p = CAP_POINTS[e.i], ours = you && e.t === you.team;
      const label = `${p.id} (${p.name})`;
      if (you) {
        bigMessage(`${TEAMS[e.t].name} ${e.n ? 'neutralized' : 'captured'} ${label}`, 3, e.t);
        Sound.tone(ours ? [392, 523, 659] : [440, 349, 262], 0.14, 0.07);
      }
      feed.push({ kn: TEAMS[e.t].name, kt: e.t, vn: label, vt: e.n ? null : e.t, sym: e.n ? '⊘' : '⚑', t: now });
      if (feed.length > 6) feed.shift();
      break;
    }
    case 're':
      endScreen = { w: e.w, t: now };
      endSummary = e.ts || null;
      // the winning side's victory song if one has been supplied, otherwise a short fanfare
      if (!Music.play('victory', e.w) && you) Sound.tone(e.w === you.team ? [392, 523, 659, 784] : [392, 330, 262, 196], 0.22, 0.09);
      break;
    case 'rn':
      resetBattleAwards(); endSummary = null;
      battleIntro(you ? you.team : playerTeam);
      if (!(you && Music.play('intro', you.team))) Music.fadeOut();
      break;
    // an objective was neutralized (or taken): the defender's points still held on the lines into it went neutral
    case 'cut': {
      const ids = e.p.map(i => CAP_POINTS[i].id).join(', '), g = CAP_POINTS[e.g];
      feed.push({ kn: TEAMS[DEFENDER].name, kt: DEFENDER, vn: `${ids} cut off`, vt: null, sym: '⊘', t: now });
      if (feed.length > 6) feed.shift();
      // after the capture banner has had its moment
      setTimeout(() => { if (you) bigMessage(`${g.name} is lost to ${TEAMS[DEFENDER].name} — cut off at ${ids} · now neutral`, 4); }, 3000);
      break;
    }
    // time added for a first capture
    case 'tb':
      clockBonus = { s: e.s, t: now };
      break;
    // sudden death starts (on: 1) or ends because new ground was taken (on: 0)
    case 'sd':
      if (e.on) {
        bigMessage(`Sudden death — ${TEAMS[ATTACKER].name} must hold an objective`, 4);
        if (you) Sound.tone(you.team === ATTACKER ? [523, 392, 523] : [392, 523, 659], 0.14, 0.07);
      } else bigMessage('New ground taken — back on the clock', 3);
      break;
    case 'ld':
      bigMessage(`Line ${e.l} defeated — ${TEAMS[DEFENDER].name} retook ${e.l}5 · its reserves are lost`, 4);
      if (you) Sound.tone(you.team === DEFENDER ? [392, 523, 659] : [440, 349, 262], 0.16, 0.08);
      feed.push({ kn: TEAMS[DEFENDER].name, kt: DEFENDER, vn: `Line ${e.l}`, vt: null, sym: '✖', t: now });
      if (feed.length > 6) feed.shift();
      break;
    case 'kit': Sound.kit(); break;
    case 'd': {
      const type = OB_TYPES[e.o], col = OB_COLORS[type];
      for (let i = 0; i < 8 + e.r / 4; i++) {
        const a = rand(0, TAU), s = rand(40, 200);
        addP(e.x, e.y, Math.cos(a) * s, Math.sin(a) * s, rand(0.4, 0.9), rand(3, e.r * 0.25), col, 'debris');
      }
      if (!OB[type].explosive) soundAt('hit', e.x, e.y, 0.5);
      break;
    }
    case 'w':
      wrecks.push({ x: e.x, y: e.y, cls: clsByIdx(e.c), r: e.r, hullA: e.h, turA: e.u, t: now });
      if (wrecks.length > 40) wrecks.shift();
      break;
    case 'gf': {   // a built anti-tank gun fired
      const S = clamp(Math.pow((e.mm || 75) / 75, 0.55), 0.45, 1.75);
      addP(e.x, e.y, Math.cos(e.a) * 40, Math.sin(e.a) * 40, 0.11, 16 + e.mm * 0.12, '#fff1b8', 'flash');
      for (let k = 0; k < 4; k++) { const sa = e.a + rand(-1.4, 1.4); addP(e.x, e.y, Math.cos(sa) * rand(40, 130), Math.sin(sa) * rand(40, 130), rand(0.6, 1.3), rand(6, 11), '#bdb7a6', 'smoke'); }
      soundAt('cannon', e.x, e.y, 0.85 * clamp(0.1 + 0.85 * S, 0.45, 1.4), S, false, { mm: e.mm, v: 1.2, a: e.a, brake: e.mm >= 75 });
      const near = clamp(1 - Math.hypot(e.x - cam.x, e.y - cam.y) / 1500, 0, 1);
      cam.shake = Math.min(18, cam.shake + 2.5 * near * near);
      break;
    }
    case 'mf':   // a mortar fired: a puff at the tube; then the bomb's flight (both ends send it)
      addP(e.x, e.y, 0, 0, 0.08, 12, '#fff1b8', 'flash');
      for (let k = 0; k < 3; k++) addP(e.x, e.y, rand(-25, 25), rand(-25, 25), rand(0.6, 1.1), rand(5, 8), '#bdb7a6', 'smoke');
      soundAt('mortar', e.x, e.y, 0.8);
      addLob(e);
      break;
    case 'ml': addLob(e); break;
    case 'sf': strafeFx(e); break;
    case 'bl': bombLanded(e); break;
    case 'af': distantGuns(e); break;
    case 'air': planesV.set(e.id, Object.assign({}, e, { t0: now })); planesHeard(e); break;
    case 'bf': addP(e.x, e.y, 0, 0, 0.1, 22, '#fff1b8', 'flash'); soundAt('cannon', e.x, e.y, 0.9, 1.2); break;
    case 'sp': addP(e.x, e.y, rand(-60, 60), rand(-60, 60), 0.2, 3, '#ffd27a', 'spark'); break;
    case 'k':
      feed.push({ kn: e.kn, kt: e.kt, kc: e.kc, kr: e.kr, vn: e.vn, vt: e.vt, vc: e.vc, vr: e.vr, t: now });
      if (feed.length > 6) feed.shift();
      break;
    // personal events
    case 't': texts.push({ x: e.x, y: e.y, text: e.text, color: e.c, size: e.s, t: now }); break;
    case 'm': bigMessage(e.text, e.d); break;
    case 'aw': addAward(e.l, e.n); break;
    case 'rb': addRibbon(e.r); break;
    case 'md': addMedal(e.m, e.k); break;
    case 'bs': battleSummary = { rb: e.rb || {}, md: e.md || [] }; break;
    case 'mk': addSpot(e); break;
    case 'chat': addChat(e); break;
    case 'intro': battleIntro(e.t); break;
    case 'sh': cam.shake = Math.min(14, cam.shake + e.a); break;
    case 'dh': addDamageDir(e); break;
    case 'die': onPlayerDeath(e); break;
  }
}

// ---------- particles ----------
function addP(x, y, vx, vy, life, size, color, type) {
  const fx = FX_DETAIL[SET.effectsDetail] || FX_DETAIL.high;
  if (particles.length > fx.cap || (fx.keep < 1 && Math.random() > fx.keep)) return;
  particles.push({ x, y, vx, vy, life, max: life, size, color, type, rot: rand(0, TAU) });
}
function explosionFx(x, y, size) {
  addP(x, y, 0, 0, 0.22, size * 1.4, '#fff4cc', 'flash');
  addP(x, y, 0, 0, 0.45, size * 1.8, '#ffd27a', 'ring');
  const n = Math.min(26, 8 + size / 3);
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), s = rand(30, 160) * (size / 40 + 0.5);
    addP(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(0.25, 0.6), size * rand(0.25, 0.5), pick(['#ffb347', '#ff7b2e', '#ffd56b']), 'fire');
  }
  for (let i = 0; i < n * 0.8; i++) {
    const a = rand(0, TAU), s = rand(10, 70);
    addP(x + rand(-size, size) * 0.3, y + rand(-size, size) * 0.3, Math.cos(a) * s, Math.sin(a) * s, rand(1.2, 2.6), size * rand(0.4, 0.8), pick(['#4b4741', '#5d5850', '#3a3732']), 'smoke');
  }
}

// tread marks: ring buffer
const MARK_MAX = 2600;
const marks = new Array(MARK_MAX);
let markIdx = 0;
function addMarks(t) {
  if (Math.abs(t.x - cam.x) > 1800 || Math.abs(t.y - cam.y) > 1400) return;
  const ca = Math.cos(t.hullA), sa = Math.sin(t.hullA);
  const off = t.cls.hull[1] * t.r * 0.38;
  const w = t.cls.hull[1] * t.r * (t.cls.style === 'truck' ? 0.12 : 0.2);
  for (const s of [-1, 1]) {
    marks[markIdx] = { x: t.x - sa * off * s, y: t.y + ca * off * s, ca, sa, w, l: t.r * 0.28, t: now };
    markIdx = (markIdx + 1) % MARK_MAX;
  }
}

// =====================================================================
// Decor (purely cosmetic, generated locally)
// =====================================================================
// The land's colours: the Eastern Front's dry steppe by default, the map's front's palette over it
// (shared/fronts.js), then the map's own palette over that, then the season's (shared/conditions.js SEASONS: the
// server picks it when the map loads, self.ZSEASON).
const PALETTE = Object.assign({
  ground: '#b8ae79', fields: ['#c3b679', '#aeab6d', '#bfae6a', '#b3a76b', '#c9bc84'], fieldRows: 'rgba(80,65,30,0.08)',
  road: '#a99a6b', roadW: 54, roadFade: 190, paved: '#8b877b', pavedW: 60, grid: 'rgba(70,58,25,0.07)',
  townGround: '#aaa595', townEdge: 'rgba(160,154,136,0.45)',
  cars: ['#3b3f3a', '#5a4a3a', '#2f3640', '#6b6250', '#4a5a48', '#7a3a30', '#2a2a2a', '#6e6a60'],
  forestFloor: 'rgba(78,86,46,0.75)', forestTrees: ['#4d5c2c', '#56662f', '#465428', '#5d6b35', '#3f4c24'],
  trees: ['#5d6b35', '#66733a', '#56632f'], bushes: '#6d7440', hedgeShrubs: ['#56652f', '#4e5d2b', '#5f6d34', '#485526'], hedgeTree: '#45532a', hedgeFloor: 'rgba(84,90,48,0.55)', gardens: ['#8e8f4f', '#9c9156', '#7f8748'], lawn: 'rgba(112,128,70,0.85)',
  craterA: 'rgba(95,80,45,0.35)', craterB: 'rgba(60,50,28,0.35)',
  mapBg: '#8e865a', mapGround: '#a39a68', mapForest: 'rgba(70,90,45,0.75)', minimap: 'rgba(184,174,121,0.85)',
}, ((window.ZFRONTS || []).find(f => f.id === MAP.front) || {}).palette, MAP.palette, ((CONDS.SEASONS || {})[window.ZSEASON] || {}).palette);
const decor = { fields: [], craters: [], bushes: [], roads: [], hedges: [], gardens: [], trees: [], lawns: [], medians: [], riverParks: [], cars: [] };
const rpickC = arr => arr[Math.floor(Math.random() * arr.length)];
(function genDecor() {
  // seeded so every player sees the same steppe
  let seed = 1943;
  const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
  const rpick = arr => arr[Math.floor(rnd(0, arr.length))];
  const nearHouse = (x, y, m) => BUILDINGS.some(b => Math.hypot(b.x - x, b.y - y) < b.br + m);
  const cols = PALETTE.fields;
  const city = MAP.city, inTown = (x, y, m = 0) => !!city && Math.hypot(x - city.x, y - city.y) < city.r + m;
  // fields, craters, scrub, country roads and hedgerows come from shared/countryside.js (the server needs the
  // hedges); the rest of the scenery carries on from where its seed left off
  decor.fields = COUNTRY.fields.map(f => Object.assign({}, f, { c: cols[Math.floor(f.u * cols.length)] }));
  decor.craters = COUNTRY.craters; decor.bushes = COUNTRY.bushes; decor.roads = roadShapes(COUNTRY.roads); decor.hedges = COUNTRY.hedges;
  seed = COUNTRY.seed;
  // a fenced kitchen garden behind most houses, orchard trees around the villages
  const hamletOf = b => HAMLETS.find(h => BUILDINGS.indexOf(b) >= h.b0 && BUILDINGS.indexOf(b) < h.b1);
  for (const b of BUILDINGS) {
    if (b.camp || b.kind === 'church' || b.kind === 'hangar' || b.kind === 'hut' || b.kind === 'radar' || b.urban || rnd(0, 1) < 0.25) continue;   // (no gardens on an airfield)
    const h = hamletOf(b);
    // "behind" = away from the street the house faces
    const nx = -Math.sin(b.a), ny = Math.cos(b.a);
    const sd = b.gs || (h && ((b.x - h.x) * nx + (b.y - h.y) * ny) < 0 ? -1 : 1);   // town houses know which side is the street
    const gd = rnd(70, 130), gw = b.w * rnd(0.9, 1.3);
    decor.gardens.push({ x: b.x + nx * sd * (b.h / 2 + gd / 2 + 6), y: b.y + ny * sd * (b.h / 2 + gd / 2 + 6), w: gw, h: gd, a: b.a, c: rpick(PALETTE.gardens) });
  }
  // woods: a canopy of crowns over each forest, packed tight, thinning at the edge
  for (const f of FORESTS) {
    f.trees = [];
    const n = Math.round(Math.PI * f.r * f.r / 2300);
    for (let i = 0; i < n; i++) {
      const a = rnd(0, TAU), d = Math.sqrt(rnd(0, 1)) * f.r * 1.2, x = f.x + Math.cos(a) * d, y = f.y + Math.sin(a) * d;
      if (!WOODS.inside(x, y)) continue;
      f.trees.push({ x, y, r: rnd(24, 42), c: rpick(PALETTE.forestTrees) });
    }
    f.trees.sort((p, q) => p.r - q.r);   // big crowns on top
  }
  for (const pk of PARKS) {   // town parks: a few trees on a lawn (a grid town's: a whole block, w x h, and more of them)
    decor.lawns.push(pk);
    if (pk.w) {
      const ca = Math.cos(pk.a), sa = Math.sin(pk.a);
      for (let i = 0; i < 7; i++) { const u = rnd(-pk.w * 0.36, pk.w * 0.36), v = rnd(-pk.h * 0.36, pk.h * 0.36); decor.trees.push({ x: pk.x + ca * u - sa * v, y: pk.y + sa * u + ca * v, r: rnd(18, 28), c: rpick(PALETTE.trees) }); }
      continue;
    }
    for (let i = 0; i < 4; i++) decor.trees.push({ x: pk.x + rnd(-pk.s / 3, pk.s / 3), y: pk.y + rnd(-pk.s / 3, pk.s / 3), r: rnd(16, 26), c: rpick(PALETTE.trees) });
  }
  // a grid town's (shared/mapgen.js SITES.town) avenue median and riverside park, their trees, and cars parked along its
  // streets (scenery only: they don't stop a tank)
  for (const h of HAMLETS) {
    if (h.site !== 'town') continue;
    for (const m of h.medians || []) {
      decor.medians.push(m);
      const ca = Math.cos(m.a), sa = Math.sin(m.a);
      for (let t = -m.l / 2 + 30; t < m.l / 2 - 20; t += rnd(62, 80)) decor.trees.push({ x: m.x + ca * t, y: m.y + sa * t, r: rnd(15, 21), c: rpick(PALETTE.trees) });
    }
    if (h.riverPark) {
      const rp = h.riverPark;
      decor.riverParks.push(rp);
      for (let k = 0; k + 1 < rp.pts.length; k++) {
        const [ax, ay] = rp.pts[k], [bx, by] = rp.pts[k + 1], l = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / l, ny = (bx - ax) / l;
        for (let i = 0; i < 3; i++) {
          if (rnd(0, 1) < 0.3) continue;
          const t = rnd(0, 1), side = rnd(0, 1) < 0.5 ? -1 : 1, o = side * rnd(32, rp.w / 2 - 22);   // (either side of the path)
          decor.trees.push({ x: ax + (bx - ax) * t + nx * o, y: ay + (by - ay) * t + ny * o, r: rnd(18, 30), c: rpick(PALETTE.trees) });
        }
      }
    }
    const segs = h.streets.map(st => ({ st, c: Math.cos(st.a), s: Math.sin(st.a) }));
    const nearOther = (x, y, me) => segs.some(o => o.st !== me && Math.abs((x - o.st.x) * o.c + (y - o.st.y) * o.s) < o.st.l / 2 + 20 && Math.abs(-(x - o.st.x) * o.s + (y - o.st.y) * o.c) < 75);
    for (const { st, c: ca, s: sa } of segs) for (const side of [-1, 1]) {
      for (let t = -st.l / 2 + 50; t < st.l / 2 - 50; t += rnd(52, 150)) {
        if (rnd(0, 1) < 0.45) continue;
        const o = side * 43, x = st.x + ca * t - sa * o, y = st.y + sa * t + ca * o;   // (at the kerb, just off the carriageway)
        const onMedian = (h.medians || []).some(m => Math.abs((x - m.x) * Math.cos(m.a) + (y - m.y) * Math.sin(m.a)) < m.l / 2 + 40 && Math.abs(-(x - m.x) * Math.sin(m.a) + (y - m.y) * Math.cos(m.a)) < m.w / 2 + 14);
        if (onMedian || nearOther(x, y, st) || nearHouse(x, y, 4) || WATER.hit(x, y, 30)) continue;
        decor.cars.push({ x, y, a: st.a + (rnd(0, 1) < 0.5 ? 0 : Math.PI) + rnd(-0.06, 0.06), l: rnd(40, 48), w: rnd(18, 21), c: rpick(PALETTE.cars), burnt: rnd(0, 1) < 0.12 });
        t += 30;
      }
    }
  }
  for (const h of HAMLETS) {
    if (h.site) continue;   // an airfield: no orchard on the runway
    const n = h.big ? 14 : 6;
    for (let i = 0; i < n; i++) {
      const a = rnd(0, TAU), d = rnd(h.len * 0.35, h.len * 0.75), x = h.x + Math.cos(a) * d, y = h.y + Math.sin(a) * d;
      if (nearHouse(x, y, 45)) continue;
      decor.trees.push({ x, y, r: rnd(16, 28), c: rpick(PALETTE.trees) });
    }
  }
})();

// =====================================================================
// Rendering — vehicles// =====================================================================
// Rendering — vehicles
// =====================================================================
function drawTrack(c, x, y, l, w, phase, r) {
  c.fillStyle = '#34352f';
  c.fillRect(x, y, l, w);
  c.strokeRect(x, y, l, w);
  const s = r * 0.22, o = ((phase % s) + s) % s;
  const lw = c.lineWidth;
  c.lineWidth = Math.max(1, r * 0.045);
  c.strokeStyle = 'rgba(0,0,0,0.5)';
  c.beginPath();
  for (let xx = x + o; xx < x + l; xx += s) { c.moveTo(xx, y + 1); c.lineTo(xx, y + w - 1); }
  c.stroke();
  c.lineWidth = lw;
}
function drawWheel(c, x, y, l, w) {
  c.fillStyle = '#2a2a26';
  rrect(c, x - l / 2, y - w / 2, l, w, w * 0.3);
  c.fill(); c.stroke();
}
function drawGun(c, g, r, rec, T) {
  const len = g.len * r * (1 - rec * 0.18), w = g.w * r;
  const y = g.off * r;
  c.save();
  c.rotate(g.ang);
  if (g.kind === 'mg') { c.fillStyle = '#3c3e39'; c.lineWidth = Math.max(1, r * 0.05); }
  else if (g.kind === 'rocket') c.fillStyle = '#56564c';
  else c.fillStyle = T.barrel;
  c.beginPath(); c.rect(0, y - w / 2, len, w); c.fill(); c.stroke();
  if (g.brake) {
    const bl = Math.max(w * 0.9, r * 0.14);
    c.beginPath(); c.rect(len - bl, y - w * 0.78, bl, w * 1.56); c.fill(); c.stroke();
  }
  if (g.kind === 'rocket' && rec < 0.5 && w < r * 0.3) {
    c.fillStyle = '#7d6c4a';
    c.beginPath(); c.rect(len * 0.25, y - w * 0.32, len * 0.6, w * 0.64); c.fill();
  }
  c.restore();
}
function drawFactionMark(c, team, s) {   // hull marking: Balkenkreuz or red star, centred on the origin
  if (isSide(team)) {
    if (SIDE_NATIONS[team] && SIDE_NATIONS[team].length > 1) { c.drawImage(coalitionBadgeImage(SIDES[team]), -s * 0.9, -s, s * 1.8, s * 2.02); return; }
    team = leadNation(team);
  }
  if (team === 'de') {
    c.fillStyle = '#f2f2ea';
    c.beginPath(); c.rect(-s, -s * 0.32, s * 2, s * 0.64); c.rect(-s * 0.32, -s, s * 0.64, s * 2); c.fill();
    c.fillStyle = '#1b1b1b';
    c.beginPath(); c.rect(-s * 0.8, -s * 0.16, s * 1.6, s * 0.32); c.rect(-s * 0.16, -s * 0.8, s * 0.32, s * 1.6); c.fill();
  } else if (team === 'su') {
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 ? s * 0.42 : s, a = -Math.PI / 2 + i * Math.PI / 5;
      c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    c.closePath();
    c.fillStyle = '#c8322a'; c.fill();
    const lw = c.lineWidth; c.lineWidth = Math.max(1, s * 0.14); c.strokeStyle = '#f2f2ea'; c.stroke(); c.lineWidth = lw;
  } else if (team === 'it') {       // red shield with a white cross (arms of Savoy)
    c.beginPath(); c.moveTo(-s * 0.8, -s); c.lineTo(s * 0.8, -s); c.lineTo(s * 0.8, s * 0.2);
    c.quadraticCurveTo(s * 0.8, s * 0.8, 0, s); c.quadraticCurveTo(-s * 0.8, s * 0.8, -s * 0.8, s * 0.2); c.closePath();
    c.fillStyle = '#b82a2a'; c.fill();
    c.lineWidth = Math.max(1, s * 0.1); c.strokeStyle = '#2a6b3c'; c.stroke();
    c.fillStyle = '#f2f2ea'; c.fillRect(-s * 0.16, -s * 0.8, s * 0.32, s * 1.5); c.fillRect(-s * 0.62, -s * 0.28, s * 1.24, s * 0.32);
  } else if (team === 'us') {       // white star in a white ring
    c.beginPath(); c.arc(0, 0, s, 0, TAU); c.lineWidth = Math.max(1, s * 0.14); c.strokeStyle = '#f2f2ea'; c.stroke();
    c.beginPath();
    for (let i = 0; i < 10; i++) { const rr = i % 2 ? s * 0.33 : s * 0.82, a = -Math.PI / 2 + i * Math.PI / 5; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    c.closePath(); c.fillStyle = '#f2f2ea'; c.fill();
  } else if (team === 'gb') {       // white-red-white recognition flash
    const w = s * 0.62, h = s * 1.5;
    c.fillStyle = '#f2f2ea'; c.fillRect(-w * 1.5, -h / 2, w, h); c.fillRect(w * 0.5, -h / 2, w, h);
    c.fillStyle = '#b82a2a'; c.fillRect(-w * 0.5, -h / 2, w, h);
    c.lineWidth = 1; c.strokeStyle = 'rgba(0,0,0,0.4)'; c.strokeRect(-w * 1.5, -h / 2, w * 3, h);
  }
}

function drawTankModel(c, cls, teamId, r, hullA, turA, recoil, phase, flash, mgRel, gunRel = 0) {
  if (isSide(teamId)) teamId = cls.faction;
  const T = TEAMS[teamId];
  const body = flash > 0 ? mix(T.body, '#ffffff', flash * 0.6) : T.body;
  const top = flash > 0 ? mix(T.top, '#ffffff', flash * 0.6) : T.top;
  const L = cls.hull[0] * r, Wd = cls.hull[1] * r;
  const lw = Math.max(1.5, r * 0.085);
  c.lineJoin = 'round';
  c.save();
  c.rotate(hullA);
  c.lineWidth = lw; c.strokeStyle = '#1f201c';
  const tw = Wd * 0.24;

  if (cls.style === 'tank' || cls.style === 'casemate') {
    drawTrack(c, -L / 2 - r * 0.04, -Wd / 2, L + r * 0.08, tw, phase, r);
    drawTrack(c, -L / 2 - r * 0.04, Wd / 2 - tw, L + r * 0.08, tw, phase, r);
  } else if (cls.style === 'halftrack') {
    const tl = L * 0.56;
    drawTrack(c, -L / 2, -Wd / 2, tl, tw, phase, r);
    drawTrack(c, -L / 2, Wd / 2 - tw, tl, tw, phase, r);
    drawWheel(c, L * 0.33, -Wd / 2 + tw * 0.45, r * 0.42, tw * 0.9);
    drawWheel(c, L * 0.33, Wd / 2 - tw * 0.45, r * 0.42, tw * 0.9);
  } else if (cls.style === 'truck') {
    for (const fx of [-0.36, -0.16, 0.33]) {
      drawWheel(c, L * fx, -Wd / 2 + tw * 0.4, r * 0.4, tw * 0.8);
      drawWheel(c, L * fx, Wd / 2 - tw * 0.4, r * 0.4, tw * 0.8);
    }
  }

  c.fillStyle = body; c.strokeStyle = T.dark;
  if (cls.style === 'halftrack') {
    const hw = Wd * 0.4;
    polyPath(c, [-L / 2, -hw, L * 0.12, -hw, L / 2, -hw * 0.55, L / 2, hw * 0.55, L * 0.12, hw, -L / 2, hw]);
    c.fill(); c.stroke();
    c.fillStyle = 'rgba(0,0,0,0.25)';
    rrect(c, -L * 0.44, -hw * 0.72, L * 0.5, hw * 1.44, r * 0.06); c.fill();
  } else if (cls.style === 'truck') {
    const hw = Wd * 0.38;
    rrect(c, -L / 2, -hw, L * 0.68, hw * 2, r * 0.08); c.fill(); c.stroke();
    c.fillStyle = top;
    rrect(c, L * 0.22, -hw * 0.9, L * 0.28, hw * 1.8, r * 0.12); c.fill(); c.stroke();
    c.fillStyle = 'rgba(30,40,45,0.55)';
    c.fillRect(L * 0.34, -hw * 0.7, L * 0.08, hw * 1.4);
    if (cls.turretShape === 'cargo') {   // canvas tilt over the cargo bed, with its hoops
      c.fillStyle = mix(T.body, '#8b8565', 0.45); c.strokeStyle = T.dark;
      rrect(c, -L / 2 + lw * 0.5, -hw * 1.02, L * 0.66, hw * 2.04, r * 0.1); c.fill(); c.stroke();
      c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = Math.max(1, r * 0.05); c.beginPath();
      for (let k = 1; k < 5; k++) { const x = -L / 2 + L * 0.66 * k / 5; c.moveTo(x, -hw * 0.95); c.lineTo(x, hw * 0.95); }
      c.stroke(); c.lineWidth = lw;
    }
  } else {
    const hw = Wd * 0.39;
    rrect(c, -L / 2, -hw, L, hw * 2, r * 0.1); c.fill(); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.22)';
    const lw2 = c.lineWidth; c.lineWidth = Math.max(1, r * 0.04);
    c.beginPath();
    for (let k = 0; k < 3; k++) { const x = -L * 0.44 + k * r * 0.12; c.moveTo(x, -hw * 0.5); c.lineTo(x, hw * 0.5); }
    c.stroke(); c.lineWidth = lw2; c.strokeStyle = T.dark;
  }
  // detailed art for this vehicle (public/vehicleart.js): its hull, its barrels, its turret
  const ART = window.ZDETAIL && ZDETAIL[cls.id];
  const kit = ART && { c, r, L, Wd, tr: cls.turret * r, T, body, top, lw, mix, rrect, polyPath };
  if (ART && ART.hull) { c.save(); ART.hull(kit); c.restore(); c.lineWidth = lw; c.strokeStyle = T.dark; c.fillStyle = body; }

  // a sponson gun (the M3 Lee's 75mm): on the hull at (x, off), with its own small traverse
  for (let i = 0; i < cls.guns.length; i++) {
    const g = cls.guns[i];
    if (g.mount !== 'hull') continue;
    c.save(); c.translate(g.x * r, g.off * r); c.rotate(gunRel);
    drawGun(c, Object.assign({}, g, { off: 0 }), r, recoil ? recoil[i] || 0 : 0, T);
    c.lineWidth = lw; c.strokeStyle = T.dark; c.fillStyle = top;
    c.beginPath(); c.arc(0, 0, r * 0.22, 0, TAU); c.fill(); c.stroke();
    c.restore();
  }
  if (cls.style === 'casemate') {
    for (let i = 0; i < cls.guns.length; i++) {
      c.save(); c.translate(cls.caseX * r, 0); c.rotate(angDiff(turA, hullA)); drawGun(c, cls.guns[i], r, recoil ? recoil[i] || 0 : 0, T); c.restore();
    }
    c.lineWidth = lw; c.strokeStyle = T.dark; c.fillStyle = top;
    const cw = cls.caseW * r, ch = Wd * 0.64;
    rrect(c, cls.caseX * r - cw / 2, -ch / 2, cw, ch, r * 0.1); c.fill(); c.stroke();
    c.fillStyle = 'rgba(0,0,0,0.18)';
    c.beginPath(); c.arc(cls.caseX * r - cw * 0.22, -ch * 0.2, r * 0.13, 0, TAU); c.fill();
    const ix = cls.caseX * r - cw * 0.5 - L * 0.12;
    if (ix > -L * 0.46) { c.save(); c.translate(ix, 0); drawFactionMark(c, teamId, r * 0.16); c.restore(); }
  } else if (teamId !== 'wreck') {
    c.save(); c.translate(-L * 0.36, 0); drawFactionMark(c, teamId, r * 0.15); c.restore();
  }
  c.restore();

  drawMgs(c, cls, teamId, r, hullA, turA, mgRel, 'hull');
  if (cls.style === 'casemate') { drawMgs(c, cls, teamId, r, hullA, turA, mgRel, 'turret'); return; }
  if (!cls.guns.length && cls.turretShape === 'cargo') return;   // support trucks: nothing on top

  const tr = cls.turret * r;
  c.save();
  c.rotate(hullA);
  c.translate(cls.turretX * r, 0);
  c.rotate(turA - hullA);
  c.lineWidth = lw; c.strokeStyle = T.dark;
  if (cls.turretShape === 'rack') {
    c.fillStyle = '#3f3f37';
    rrect(c, -tr * 0.9, -tr * 0.95, tr * 1.8, tr * 1.9, r * 0.06); c.fill(); c.stroke();
  }
  for (let i = 0; i < cls.guns.length; i++) if (cls.guns[i].mount !== 'hull') {
    drawGun(c, cls.guns[i], r, recoil ? recoil[i] || 0 : 0, T);
    if (ART && ART.gun) { c.save(); ART.gun(kit, cls.guns[i], recoil ? recoil[i] || 0 : 0); c.restore(); }
  }
  c.lineWidth = lw; c.strokeStyle = T.dark; c.fillStyle = top;
  if (ART && ART.turret) { c.save(); ART.turret(kit); c.restore(); }
  else switch (cls.turretShape) {
    case 'box':
      rrect(c, -tr * 1.05, -tr * 0.88, tr * 1.95, tr * 1.76, tr * 0.28); c.fill(); c.stroke(); break;
    case 'hex':
      polyPath(c, [tr, -tr * 0.55, tr, tr * 0.55, tr * 0.1, tr * 0.95, -tr * 0.95, tr * 0.75, -tr * 0.95, -tr * 0.75, tr * 0.1, -tr * 0.95]);
      c.fill(); c.stroke(); break;
    case 'open':
      ngon(c, 8, tr, Math.PI / 8); c.fill(); c.stroke();
      c.fillStyle = 'rgba(0,0,0,0.3)'; ngon(c, 8, tr * 0.66, Math.PI / 8); c.fill(); break;
    case 'ball':
      c.beginPath(); c.arc(0, 0, tr, 0, TAU); c.fill(); c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.12)'; c.beginPath(); c.arc(-tr * 0.3, -tr * 0.3, tr * 0.45, 0, TAU); c.fill(); break;
    case 'pintle':
      c.fillStyle = '#3c3e39'; c.beginPath(); c.arc(0, 0, tr * 0.6, 0, TAU); c.fill(); c.stroke(); break;
    case 'rack': break;
    default:
      c.beginPath(); c.arc(0, 0, tr, 0, TAU); c.fill(); c.stroke();
  }
  if (!(ART && ART.turret) && (cls.turretShape === 'box' || cls.turretShape === 'hex' || cls.turretShape === 'round')) {
    c.fillStyle = 'rgba(0,0,0,0.16)';
    c.beginPath(); c.arc(-tr * 0.4, -tr * 0.32, tr * 0.3, 0, TAU); c.fill();
  }
  c.restore();
  drawMgs(c, cls, teamId, r, hullA, turA, mgRel, 'turret');
}

// secondary MGs: ball mounts (bow / turret rear) and free pintle mounts on the roof.
// mgRel = per-mount angles relative to their frame, from the server (undefined in previews: rest bearing).
function drawMgs(c, cls, teamId, r, hullA, turA, mgRel, frame) {
  if (!cls.mgs) return;
  if (isSide(teamId)) teamId = cls.faction;
  const cas = cls.style === 'casemate', T = TEAMS[teamId], wreck = teamId === 'wreck';
  cls.mgs.forEach((m, i) => {
    if ((m.f === 'hull') !== (frame === 'hull')) return;
    c.save();
    c.rotate(hullA);
    if (m.f !== 'hull') {
      c.translate((cas ? cls.caseX : cls.turretX) * r, 0);
      if (!cas) c.rotate(turA - hullA);
    }
    c.translate(m.x * r, m.y * r);
    c.rotate(mgRel && mgRel[i] !== undefined ? mgRel[i] : m.b);
    c.lineWidth = Math.max(1, r * 0.04); c.strokeStyle = '#1f201c';
    c.fillStyle = '#2f302b';
    const w = (m.t === 'dshk' ? 0.11 : 0.08) * r;
    c.fillRect(0, -w / 2, m.len * r, w); c.strokeRect(0, -w / 2, m.len * r, w);
    if (m.ball) {
      // armoured ball mount set into the plate
      c.fillStyle = wreck ? T.top : T.dark;
      c.beginPath(); c.arc(0, 0, r * 0.09, 0, TAU); c.fill(); c.stroke();
    } else {
      c.fillStyle = wreck ? T.top : T.dark;
      c.beginPath(); c.arc(0, 0, r * 0.13, 0, TAU); c.fill(); c.stroke();
      if (cas || m.t === 'mg34') {                                 // small gun shield
        c.fillStyle = wreck ? T.body : T.barrel;
        c.fillRect(r * 0.1, -r * 0.16, r * 0.06, r * 0.32);
      }
    }
    c.restore();
  });
}

// how far a vehicle reaches ahead of and behind its centre with its guns laid the way they rest (in tank radii):
// a rear-facing casemate gun (caseA) sticks out the back
function gunReach(cls) {
  let front = cls.hull[0] / 2, back = cls.hull[0] / 2;
  for (const g of cls.guns) {
    const tip = (cls.style === 'casemate' ? cls.caseX : cls.turretX) + g.len * Math.cos(cls.caseA || 0);
    front = Math.max(front, tip); back = Math.max(back, -tip);
  }
  return { front, back };
}
function drawPreview(cv, clsId, team, t = 0) {
  const c = cv.getContext('2d');
  const cls = CLASSES[clsId];
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, cv.width, cv.height);
  const R = gunReach(cls), ext = Math.max(R.front, R.back) + 0.25;
  const r = Math.min(cv.width, cv.height) * 0.5 / ext;
  c.translate(cv.width / 2 - r * 0.25, cv.height / 2 + r * 0.15);
  drawTankModel(c, cls, team, r, -0.55, -0.55 + (cls.caseA || 0) + Math.sin(t) * 0.12, null, t * 20, 0);
}

// a vehicle pointing right, as big as fits: the research tree's cards
function drawTechIcon(cv, clsId, team) {
  const c = cv.getContext('2d'), cls = CLASSES[clsId];
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, cv.width, cv.height);
  const R = gunReach(cls), back = R.back + 0.1, front = R.front + 0.1;
  const half = cls.hull[1] / 2 + 0.15;
  const r = Math.min(cv.width * 0.92 / (back + front), cv.height * 0.92 / (2 * half));
  c.translate(cv.width / 2 + (back - front) * r / 2, cv.height / 2);
  drawTankModel(c, cls, team, r, 0, cls.caseA || 0, null, 0, 0);
}

// =====================================================================
// Rendering — world
// =====================================================================
let view = { x0: 0, y0: 0, x1: 0, y1: 0 };
const inView = (x, y, m) => x > view.x0 - m && x < view.x1 + m && y > view.y0 - m && y < view.y1 + m;

// a built-up area (maps with a city): paving that fades out into the fields, park lawns, then the streets
function drawTown(c) {
  const city = MAP.city;
  if (!city || !inView(city.x, city.y, city.r + 400)) return;
  const g = c.createRadialGradient(city.x, city.y, city.core * 0.5, city.x, city.y, city.r + 300);
  g.addColorStop(0, 'rgba(150,143,128,0.9)'); g.addColorStop(0.6, 'rgba(160,150,120,0.55)'); g.addColorStop(1, 'rgba(160,150,120,0)');
  c.fillStyle = g; c.beginPath(); c.arc(city.x, city.y, city.r + 300, 0, TAU); c.fill();
  c.fillStyle = PALETTE.lawn;
  for (const l of decor.lawns) if (!l.w && inView(l.x, l.y, l.s)) { c.beginPath(); c.arc(l.x, l.y, l.s * 0.6, 0, TAU); c.fill(); }
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (const [dw, col] of [[0, 'rgba(110,104,92,0.55)'], [-24, 'rgba(132,126,112,0.8)']]) {
    c.strokeStyle = col;
    for (const st of STREETS) {
      c.lineWidth = st.w + dw; c.beginPath();
      st.pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.stroke();
    }
  }
  c.lineCap = 'butt'; c.lineJoin = 'miter';
}
// airfields: each pad (shared/mapgen.js SITES) as flat ground: runways, the apron and its taxiway all plain packed dirt
// in the dirt roads' colour.
function drawPads(c) {
  for (const p of PADS) {
    if (p.kind === 'town' || p.kind === 'park' || p.kind === 'rail' || p.kind === 'platform') continue;   // (drawTownGround, drawRailBed)
    if (!inView(p.x, p.y, Math.max(p.w, p.h) / 2 + 20)) continue;
    const hw = p.w / 2, hh = p.h / 2;
    c.save(); c.translate(p.x, p.y); c.rotate(p.a);
    // all of it plain packed dirt in the dirt roads' colour (whatever the front's palette makes it)
    c.fillStyle = PALETTE.road; c.fillRect(-hw, -hh, p.w, p.h);
    c.restore();
  }
}
// a station's railway (shared/mapgen.js SITES.station), under the roads: each track's ballast and sleepers (the rails
// go over the roads, drawRailSteel, so a road crosses on a level crossing), the sidings' turnouts off the main line,
// and the platform with its canopy. A line that stops short of the map's edge fades out (p.fade).
const railFade = (p, u) => {   // (0..1: how solid the line is at u along it)
  const f = p.fade || [false, false], hw = p.w / 2, L = 500;
  return Math.min(f[0] ? clamp((u + hw) / L, 0, 1) : 1, f[1] ? clamp((hw - u) / L, 0, 1) : 1);
};
const railTracks = p => Array.from({ length: p.tracks }, (_, k) => (k - (p.tracks - 1) / 2) * p.gauge);
// each siding's turnout at each end: from its end out to the main line (ladder: how far off that is, + across)
const railTurnouts = p => !p.ladder ? [] : railTracks(p).flatMap(v => [-1, 1].map(sg => {
  const dv = p.ladder + (railTracks(p).slice(-1)[0] - v);
  return [sg * p.w / 2, v, sg * (p.w / 2 + dv * 2.6), v + dv];
}));
function drawRailBed(c) {
  for (const p of PADS) {
    if ((p.kind !== 'rail' && p.kind !== 'platform') || !inView(p.x, p.y, Math.max(p.w, p.h) / 2 + 400)) continue;
    c.save(); c.translate(p.x, p.y); c.rotate(p.a);
    const hw = p.w / 2, hh = p.h / 2;
    if (p.kind === 'platform') {
      // concrete, a white line along its edge, and a long canopy down the middle on its posts
      c.fillStyle = '#b6ae9c'; c.fillRect(-hw, -hh, p.w, p.h);
      c.strokeStyle = 'rgba(240,236,222,0.8)'; c.lineWidth = 2; c.beginPath(); c.moveTo(-hw + 6, -hh + 4); c.lineTo(hw - 6, -hh + 4); c.stroke();
      c.fillStyle = '#5c5a55'; c.fillRect(-hw * 0.72, -hh + 9, p.w * 0.72, p.h - 18);
      c.strokeStyle = 'rgba(255,255,255,0.12)'; c.lineWidth = 1.5; c.beginPath();
      for (let x = -hw * 0.72 + 30; x < hw * 0.72; x += 30) { c.moveTo(x, -hh + 9); c.lineTo(x, hh - 9); }
      c.stroke();
      c.strokeStyle = 'rgba(30,28,22,0.5)'; c.lineWidth = 1.5; c.strokeRect(-hw, -hh, p.w, p.h);
      c.restore(); continue;
    }
    // the ballast, in pieces (only those in view; each as solid as the line is there)
    const step = 160;
    for (let u = -hw; u < hw; u += step) {
      const u1 = Math.min(hw, u + step), m = (u + u1) / 2, ca = Math.cos(p.a), sa = Math.sin(p.a);
      if (!inView(p.x + ca * m, p.y + sa * m, step + p.h)) continue;
      const al = railFade(p, m);
      if (al <= 0) continue;
      c.globalAlpha = al;
      c.fillStyle = '#8f887a'; c.fillRect(u, -hh + 6, u1 - u + 0.5, p.h - 12);
      // the sleepers under each track
      c.fillStyle = '#5a4a3a';
      for (const v of railTracks(p)) for (let x = Math.ceil(u / 13) * 13; x < u1; x += 13) c.fillRect(x, v - 13, 5, 26);
    }
    c.globalAlpha = 1;
    // the turnouts' ballast
    c.strokeStyle = '#8f887a'; c.lineWidth = 34; c.lineCap = 'round';
    for (const [x0, y0, x1, y1] of railTurnouts(p)) { c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }
    c.lineCap = 'butt';
    c.restore();
  }
}
function drawRailSteel(c) {
  for (const p of PADS) {
    if (p.kind !== 'rail' || !inView(p.x, p.y, p.w / 2 + 400)) continue;
    c.save(); c.translate(p.x, p.y); c.rotate(p.a);
    const hw = p.w / 2, step = 160, ca = Math.cos(p.a), sa = Math.sin(p.a);
    for (const [col, lw] of [['#4c4842', 3.5], ['#a6a299', 1.2]]) {
      c.strokeStyle = col; c.lineWidth = lw;
      for (let u = -hw; u < hw; u += step) {
        const u1 = Math.min(hw, u + step), m = (u + u1) / 2;
        if (!inView(p.x + ca * m, p.y + sa * m, step + p.h)) continue;
        const al = railFade(p, m);
        if (al <= 0) continue;
        c.globalAlpha = al; c.beginPath();
        for (const v of railTracks(p)) for (const r of [-9, 9]) { c.moveTo(u, v + r); c.lineTo(u1, v + r); }
        c.stroke();
      }
      c.globalAlpha = 1; c.beginPath();
      for (const [x0, y0, x1, y1] of railTurnouts(p)) for (const r of [-9, 9]) { c.moveTo(x0, y0 + r); c.lineTo(x1, y1 + r); }
      c.stroke();
    }
    c.restore();
  }
}
// a grid town's ground (shared/mapgen.js SITES.town): one paved square under its streets and blocks, its edge
// softened into the grass
function drawTownGround(c) {
  // its riverside park first, under the town (so the town's ground covers the lawn where they meet): a band of lawn
  // along the bank, a gravel path down the middle
  for (const rp of decor.riverParks) {
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const [w, col] of [[rp.w, PALETTE.lawn], [16, 'rgba(190,180,150,0.75)']]) {
      c.strokeStyle = col; c.lineWidth = w; c.beginPath();
      rp.pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
    }
    c.lineCap = 'butt'; c.lineJoin = 'miter';
  }
  // (one pad per block: all their soft edges first, then the ground over them, so no edge tints a neighbour)
  for (const [m, col] of [[50, PALETTE.townEdge], [0, PALETTE.townGround]]) for (const p of PADS) {
    if (p.kind !== 'town' || !inView(p.x, p.y, Math.max(p.w, p.h) / 2 + 60)) continue;
    c.save(); c.translate(p.x, p.y); c.rotate(p.a);
    c.fillStyle = col; c.fillRect(-p.w / 2 - m, -p.h / 2 - m, p.w + 2 * m, p.h + 2 * m);
    c.restore();
  }
  // its squares (the plaza, the town hall's forecourt): plain stone paving inside a kerb, and a fountain
  for (const h of HAMLETS) for (const q of h.squares || []) {
    if (!inView(q.x, q.y, Math.max(q.w, q.h))) continue;
    c.save(); c.translate(q.x, q.y); c.rotate(q.a);
    const w = q.w - 24, d = q.h - 24;
    c.fillStyle = '#c4bca6'; c.fillRect(-w / 2, -d / 2, w, d);
    c.strokeStyle = '#a69d86'; c.lineWidth = 5; c.strokeRect(-w / 2, -d / 2, w, d);
    if (q.fountain) {
      const r = Math.min(w, d) * 0.3;
      c.fillStyle = '#b3aa92'; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
      c.fillStyle = '#6f909b'; c.beginPath(); c.arc(0, 0, r - 6, 0, TAU); c.fill();
      c.fillStyle = 'rgba(200,225,230,0.5)'; c.beginPath(); c.arc(0, 0, r * 0.45, 0, TAU); c.fill();
      c.fillStyle = '#c9c0a9'; c.beginPath(); c.arc(0, 0, r * 0.2, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(70,62,45,0.5)'; c.lineWidth = 1.5; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke();
    }
    c.restore();
  }
  // the avenue's median: a strip of grass between its carriageways, a kerb along it
  for (const m of decor.medians) {
    if (!inView(m.x, m.y, m.l / 2)) continue;
    c.save(); c.translate(m.x, m.y); c.rotate(m.a);
    c.fillStyle = '#c9c3b0'; c.fillRect(-m.l / 2 - 4, -m.w / 2 - 4, m.l + 8, m.w + 8);
    c.fillStyle = PALETTE.lawn; c.fillRect(-m.l / 2, -m.w / 2, m.l, m.w);
    c.restore();
  }
  // its park blocks: a lawn the size of the block, with a gravel path round it
  for (const l of decor.lawns) {
    if (!l.w || !inView(l.x, l.y, l.w)) continue;
    c.save(); c.translate(l.x, l.y); c.rotate(l.a);
    c.fillStyle = PALETTE.lawn; c.fillRect(-l.w / 2, -l.h / 2, l.w, l.h);
    c.strokeStyle = 'rgba(190,180,150,0.7)'; c.lineWidth = 8; c.strokeRect(-l.w / 2 + 18, -l.h / 2 + 18, l.w - 36, l.h - 36);
    c.restore();
  }
}
// cars parked along a grid town's streets (decor.cars): a 1940s saloon from above, its shadow, the bonnet and boot
// either side of the cabin, the windscreen; a burnt-out one charred black with its glass gone
function drawCars(c) {
  for (const k of decor.cars) {
    if (!inView(k.x, k.y, 40)) continue;
    const hl = k.l / 2, hw = k.w / 2;
    c.save(); c.translate(k.x, k.y); c.rotate(k.a);
    c.fillStyle = 'rgba(30,25,15,0.3)'; c.fillRect(-hl + 3, -hw + 4, k.l, k.w);
    c.fillStyle = k.burnt ? '#2b2724' : k.c;
    c.beginPath(); c.roundRect(-hl, -hw, k.l, k.w, 6); c.fill();
    c.strokeStyle = 'rgba(15,12,8,0.6)'; c.lineWidth = 1.5; c.stroke();
    // the cabin roof, a shade lighter, and the windscreen ahead of it
    c.fillStyle = k.burnt ? '#3a3330' : 'rgba(255,255,255,0.13)'; c.fillRect(-hl * 0.32, -hw + 2.5, k.l * 0.42, k.w - 5);
    c.fillStyle = k.burnt ? '#1c1a18' : 'rgba(170,190,200,0.75)'; c.fillRect(hl * 0.12, -hw + 3, 5, k.w - 6);
    if (k.burnt) { c.fillStyle = 'rgba(120,70,40,0.5)'; c.beginPath(); c.arc(-hl * 0.5, 0, hw * 0.6, 0, TAU); c.fill(); }   // rust
    c.restore();
  }
}
// rivers: banks, water, then the bridges
function drawRiver(c) {
  if (!RIVER) return;
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (const [w, col] of [[RIVER.hw * 2 + 34, 'rgba(96,88,60,0.55)'], [RIVER.hw * 2, '#4f6f7c'], [RIVER.hw * 1.1, 'rgba(90,128,142,0.6)']]) {
    c.strokeStyle = col; c.lineWidth = w; c.beginPath();
    RIVER.pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.stroke();
  }
  c.lineCap = 'butt'; c.lineJoin = 'miter';
  // decks (the trusses over them stand above the vehicles: drawTrusses). A truss bridge has a steel-and-concrete
  // deck on piers; the others are stone arch bridges: a paved deck between parapet walls, on piers with pointed
  // cutwaters breaking the current.
  for (const b of RIVER.bridges) {
    if (!inView(b.x, b.y, RIVER.hw + 120)) continue;
    const len = RIVER.hw * 2 + 70, hw = b.hw * Math.hypot(1, b.sk || 0);   // (half width along the river)
    c.save(); c.translate(b.x, b.y); c.rotate(b.a); c.transform(1, 0, b.sk || 0, 1, 0, 0);   // skewed with its road
    c.fillStyle = 'rgba(25,30,30,0.35)'; c.fillRect(-hw + 10, -len / 2 + 12, hw * 2, len);   // shadow on the water
    if (b.truss) {
      c.fillStyle = '#6f7069'; for (const v of [-len / 6, len / 6]) c.fillRect(-hw - 10, v - 9, hw * 2 + 20, 18);   // piers
      c.fillStyle = PALETTE.paved; c.fillRect(-hw, -len / 2, hw * 2, len);
      c.strokeStyle = 'rgba(50,50,45,0.25)'; c.lineWidth = 2; c.beginPath();
      for (let y = -len / 2 + len / 6; y < len / 2 - 1; y += len / 6) { c.moveTo(-hw, y); c.lineTo(hw, y); }   // expansion joints
      c.stroke();
    } else {
      const P = 12;   // parapet thickness
      for (const v of [-len / 6, len / 6]) for (const sg of [-1, 1]) {   // cutwaters, up- and downstream of each pier
        c.fillStyle = 'rgba(25,30,30,0.3)';
        c.beginPath(); c.moveTo(sg * hw + 6, v - 20 + 8); c.lineTo(sg * (hw + 34) + 6, v + 8); c.lineTo(sg * hw + 6, v + 20 + 8); c.fill();
        c.fillStyle = '#9d957f';
        c.beginPath(); c.moveTo(sg * hw, v - 20); c.lineTo(sg * (hw + 34), v); c.lineTo(sg * hw, v + 20); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(60,55,40,0.45)'; c.lineWidth = 2; c.stroke();
      }
      c.fillStyle = PALETTE.paved; c.fillRect(-hw, -len / 2, hw * 2, len);
      for (const sg of [-1, 1]) {   // parapet walls, with the joints of their coping stones
        const x0 = sg < 0 ? -hw : hw - P;
        c.fillStyle = '#b1a88f'; c.fillRect(x0, -len / 2, P, len);
        c.strokeStyle = 'rgba(70,62,45,0.5)'; c.lineWidth = 1.5; c.strokeRect(x0, -len / 2, P, len);
        c.beginPath(); for (let y = -len / 2 + 22; y < len / 2; y += 22) { c.moveTo(x0, y); c.lineTo(x0 + P, y); } c.stroke();
      }
      c.fillStyle = 'rgba(60,55,40,0.25)'; c.fillRect(-hw + P, -len / 2, 4, len); c.fillRect(hw - P - 4, -len / 2, 4, len);   // the walls' shade on the deck
    }
    c.restore();
  }
}
// the steel of a truss bridge, over the vehicles crossing it: a girder each side, and across the top the cross
// beams and their diagonal bracing, open enough to see the tanks through
function drawTrusses(c) {
  if (!RIVER) return;
  for (const b of RIVER.bridges) {
    if (!b.truss || !inView(b.x, b.y, RIVER.hw + 120)) continue;
    const len = RIVER.hw * 2 + 70, hw = (b.hw + 4) * Math.hypot(1, b.sk || 0), n = 6, bay = len / n;
    c.save(); c.translate(b.x, b.y); c.rotate(b.a); c.transform(1, 0, b.sk || 0, 1, 0, 0);
    c.strokeStyle = 'rgba(20,22,20,0.3)'; c.lineWidth = 9; c.lineCap = 'butt';   // their shadow, offset as the buildings' is
    c.beginPath(); c.moveTo(-hw + 9, -len / 2 + 11); c.lineTo(-hw + 9, len / 2 + 11); c.moveTo(hw + 9, -len / 2 + 11); c.lineTo(hw + 9, len / 2 + 11); c.stroke();
    c.strokeStyle = '#59605c'; c.lineWidth = 4; c.beginPath();
    for (let k = 0; k <= n; k++) { const y = -len / 2 + k * bay; c.moveTo(-hw, y); c.lineTo(hw, y); }       // cross beams
    for (let k = 0; k < n; k++) {                                                                         // bracing
      const y0 = -len / 2 + k * bay, y1 = y0 + bay;
      c.moveTo(-hw, y0); c.lineTo(hw, y1); c.moveTo(hw, y0); c.lineTo(-hw, y1);
    }
    c.globalAlpha = 0.8; c.stroke(); c.globalAlpha = 1;
    c.strokeStyle = '#4b514e'; c.lineWidth = 10; c.beginPath();                                          // girders
    c.moveTo(-hw, -len / 2); c.lineTo(-hw, len / 2); c.moveTo(hw, -len / 2); c.lineTo(hw, len / 2); c.stroke();
    c.strokeStyle = 'rgba(200,205,195,0.35)'; c.lineWidth = 2; c.beginPath();                          // light on their tops
    c.moveTo(-hw - 2, -len / 2); c.lineTo(-hw - 2, len / 2); c.moveTo(hw - 2, -len / 2); c.lineTo(hw - 2, len / 2); c.stroke();
    c.restore();
  }
}
// Country roads, ready to draw: each Bézier as a polyline, and whether each end fades out. A road ends in a fade
// unless it runs into another road there (a junction, or a village where lanes meet), so tracks peter out into the
// fields instead of stopping in a rounded stub. A dirt track always fades at both ends.
function roadShapes(roads) {
  const bez = (r, t) => { const u = 1 - t; return [u * u * u * r[0] + 3 * u * u * t * r[2] + 3 * u * t * t * r[4] + t * t * t * r[6], u * u * u * r[1] + 3 * u * u * t * r[3] + 3 * u * t * t * r[5] + t * t * t * r[7]]; };
  const shapes = roads.map((r, i) => {
    const len = Math.hypot(r[2] - r[0], r[3] - r[1]) + Math.hypot(r[4] - r[2], r[5] - r[3]) + Math.hypot(r[6] - r[4], r[7] - r[5]);
    const n = Math.max(4, Math.ceil(len / 40)), pts = [];
    for (let i = 0; i <= n; i++) pts.push(bez(r, i / n));
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return { pts, paved: !!r.paved, bb: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  // (a paved road only counts as joined to another paved one: where it meets a track it still fades)
  const joined = (me, x, y) => shapes.some(o => o !== me && (o.paved || !me.paved) && x > o.bb[0] - 60 && x < o.bb[2] + 60 && y > o.bb[1] - 60 && y < o.bb[3] + 60
    && o.pts.some(p => Math.hypot(p[0] - x, p[1] - y) < 40));
  for (const sh of shapes) {
    const a = sh.pts[0], b = sh.pts[sh.pts.length - 1];
    if (!sh.paved) { sh.fade0 = sh.fade1 = true; continue; }   // (a dirt track always fades out at both ends)
    sh.fade0 = !joined(sh, a[0], a[1]); sh.fade1 = !joined(sh, b[0], b[1]);
  }
  return shapes;
}
// one road: solid where it's joined up, with a gradient into the ground over the last stretch where it isn't. The
// road is opaque and has no verge, so crossings and overlaps merge into one surface.
// One road, in short pieces, each shaded by a gradient between the opacities at its two ends, so the opacity changes
// smoothly along the road: it fades out over the last stretch where the road ends on its own (a dirt track at both
// ends always). Opaque and without a verge otherwise, so crossings merge into one surface. Pieces meet with flat ends (nothing painted twice); a joined end gets a
// half-disc cap.
const rgbOf = hex => { const v = parseInt(hex.slice(1), 16); return [v >> 16, (v >> 8) & 255, v & 255]; };
function drawRoad(c, sh) {
  const P = sh.pts, n = P.length - 1, S = [0];
  for (let i = 1; i <= n; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const total = S[n], f = Math.min(PALETTE.roadFade, total / (sh.fade0 && sh.fade1 ? 2.2 : 1.2));
  const alpha = s => clamp(Math.min(1, sh.fade0 ? s / f : 1, sh.fade1 ? (total - s) / f : 1), 0, 1);
  const [r, g, b] = rgbOf(sh.paved ? PALETTE.paved : PALETTE.road), rgba = a => `rgba(${r},${g},${b},${a.toFixed(3)})`;
  c.lineWidth = sh.paved ? PALETTE.pavedW : PALETTE.roadW; c.lineCap = 'butt'; c.lineJoin = 'round';
  // pieces of ~120 or more, split only where the road runs straight (a bend is drawn inside one piece, joined
  // smoothly; split at one, two flat ends would leave a crack on its outside)
  const turn = k => { const a1 = Math.atan2(P[k][1] - P[k - 1][1], P[k][0] - P[k - 1][0]), a2 = Math.atan2(P[k + 1][1] - P[k][1], P[k + 1][0] - P[k][0]); return Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1))); };
  for (let i = 0, j; i < n; i = j) {
    j = i + 1;
    while (j < n && (S[j] - S[i] < 120 || turn(j) > 0.04)) j++;
    const a0 = alpha(S[i]), a1 = alpha(S[j]);
    if (a0 < 0.01 && a1 < 0.01) continue;
    const gr = c.createLinearGradient(P[i][0], P[i][1], P[j][0], P[j][1]);
    gr.addColorStop(0, rgba(a0)); gr.addColorStop(1, rgba(a1));
    c.strokeStyle = gr; c.beginPath(); c.moveTo(P[i][0], P[i][1]);
    for (let k = i + 1; k <= j; k++) c.lineTo(P[k][0], P[k][1]);
    c.stroke();
  }
  for (const [e, o] of [[0, 1], [n, n - 1]]) {
    if (!sh.paved || (e === 0 ? sh.fade0 : sh.fade1)) continue;   // (a dirt track never ends in a rounded cap)
    const a = Math.atan2(P[e][1] - P[o][1], P[e][0] - P[o][0]);
    c.fillStyle = rgba(alpha(S[e])); c.beginPath(); c.arc(P[e][0], P[e][1], c.lineWidth / 2, a - Math.PI / 2, a + Math.PI / 2); c.fill();
  }
  c.lineJoin = 'miter';
}

// all the country roads: dirt tracks first, then the paved roads over them
function drawRoads(c) {
  const seen = sh => sh.bb[2] > view.x0 - 60 && sh.bb[0] < view.x1 + 60 && sh.bb[3] > view.y0 - 60 && sh.bb[1] < view.y1 + 60;
  for (const sh of decor.roads) if (!sh.paved && seen(sh)) drawRoad(c, sh);
  for (const sh of decor.roads) if (sh.paved && seen(sh)) drawRoad(c, sh);
  c.lineCap = 'butt';
}
// everything on the ground that never changes during a battle (drawn into the scenery tiles below)
function drawGroundStatic(c) {
  c.fillStyle = PALETTE.ground;
  c.fillRect(0, 0, WORLD, WORLD);
  for (const f of decor.fields) {
    if (!inView(f.x, f.y, 700)) continue;
    c.save(); c.translate(f.x, f.y); c.rotate(f.a);
    c.fillStyle = f.c; c.globalAlpha = 0.55;
    c.fillRect(-f.w / 2, -f.h / 2, f.w, f.h);
    if (f.rows) {
      c.globalAlpha = 1; c.strokeStyle = PALETTE.fieldRows; c.lineWidth = 3;
      c.beginPath();
      for (let y = -f.h / 2 + 8; y < f.h / 2; y += 16) { c.moveTo(-f.w / 2, y); c.lineTo(f.w / 2, y); }
      c.stroke();
    }
    c.restore();
  }
  c.globalAlpha = 1;
  drawTown(c);
  for (const f of FORESTS) {   // forest floor, under the canopy (and the roads through it)
    if (!inView(f.x, f.y, f.r * 1.3)) continue;
    c.fillStyle = PALETTE.forestFloor; c.beginPath(); f.pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill();
  }
  // the villages' garden plots, under the roads (a road runs over a plot rather than stopping at it)
  for (const g of decor.gardens) {
    if (!inView(g.x, g.y, 120)) continue;
    c.save(); c.translate(g.x, g.y); c.rotate(g.a);
    c.fillStyle = g.c; c.globalAlpha = 0.55; c.fillRect(-g.w / 2, -g.h / 2, g.w, g.h);
    c.globalAlpha = 1; c.strokeStyle = 'rgba(70,60,30,0.25)'; c.lineWidth = 3; c.beginPath();
    for (let x = -g.w / 2 + 10; x < g.w / 2; x += 14) { c.moveTo(x, -g.h / 2 + 6); c.lineTo(x, g.h / 2 - 6); }
    c.stroke();
    c.strokeStyle = 'rgba(90,70,40,0.75)'; c.lineWidth = 2; c.setLineDash([7, 5]);
    c.strokeRect(-g.w / 2, -g.h / 2, g.w, g.h); c.setLineDash([]);
    c.restore();
  }
  drawRailBed(c);
  drawTownGround(c);
  drawRoads(c);   // under the river: a road goes into the water, and over on a bridge's deck
  drawCars(c);
  drawRailSteel(c);
  drawRiver(c);

  c.lineCap = 'butt';
  drawHedgeFloor(c);
  drawPads(c);
  const step = 64;
  c.strokeStyle = PALETTE.grid; c.lineWidth = 1.5;
  c.beginPath();
  const gx0 = Math.max(0, Math.floor(view.x0 / step) * step), gx1 = Math.min(WORLD, view.x1);
  const gy0 = Math.max(0, Math.floor(view.y0 / step) * step), gy1 = Math.min(WORLD, view.y1);
  for (let x = gx0; x <= gx1; x += step) { c.moveTo(x, Math.max(0, view.y0)); c.lineTo(x, gy1); }
  for (let y = gy0; y <= gy1; y += step) { c.moveTo(Math.max(0, view.x0), y); c.lineTo(gx1, y); }
  c.stroke();
  for (const cr of decor.craters) {
    if (!inView(cr.x, cr.y, cr.r)) continue;
    c.fillStyle = PALETTE.craterA;
    c.beginPath(); c.arc(cr.x, cr.y, cr.r, 0, TAU); c.fill();
    c.fillStyle = PALETTE.craterB;
    c.beginPath(); c.arc(cr.x + cr.r * 0.12, cr.y + cr.r * 0.12, cr.r * 0.62, 0, TAU); c.fill();
  }
  c.strokeStyle = 'rgba(40,35,20,0.5)'; c.lineWidth = 8;
  c.strokeRect(0, 0, WORLD, WORLD);
}
// the rear assembly areas: drawn live, as a line's can be lost
// ---- the camps round the rear areas (shared/mapgen.js lays them out, as buildings): each nation's tents and stores
// in its own colours (a nation not listed gets the default)
const CAMP_KIT = {
  de: { canvas: '#6e6b58', canvasDark: '#57554a', crate: '#6b5c42', drum: '#3e4540' },
  us: { canvas: '#6c6c44', canvasDark: '#555634', crate: '#7b6a46', drum: '#4a5233' },
  gb: { canvas: '#7b7453', canvasDark: '#625c40', crate: '#806d49', drum: '#4f5339' },
  su: { canvas: '#6e6b48', canvasDark: '#575437', crate: '#76613f', drum: '#4a4f36' },
  default: { canvas: '#6f6c50', canvasDark: '#58563e', crate: '#766444', drum: '#474c38' },
};
function rearNation(r) {
  if (r.team !== ATTACKER) return (SIDE_NATIONS[r.team] || [])[0];
  return ((Z.LINE_NATIONS && Z.LINE_NATIONS[r.line]) || SIDE_NATIONS[ATTACKER] || [])[0];
}
function drawTent(c, w, h, K, nation) {
  c.fillStyle = 'rgba(30,28,18,0.3)'; c.fillRect(-w / 2 + 6, -h / 2 + 8, w, h);   // shadow
  c.fillStyle = K.canvas; c.fillRect(-w / 2, -h / 2, w, h / 2);                  // the sunny side of the ridge
  c.fillStyle = K.canvasDark; c.fillRect(-w / 2, 0, w, h / 2);
  c.strokeStyle = 'rgba(30,28,18,0.45)'; c.lineWidth = 2; c.strokeRect(-w / 2, -h / 2, w, h);
  c.beginPath(); c.moveTo(-w / 2, 0); c.lineTo(w / 2, 0); c.stroke();             // ridge
  c.fillStyle = 'rgba(30,28,18,0.5)';
  for (const [x, y] of [[-w / 2 - 8, -h / 2 - 8], [w / 2 + 8, -h / 2 - 8], [-w / 2 - 8, h / 2 + 8], [w / 2 + 8, h / 2 + 8]]) c.fillRect(x - 2, y - 2, 4, 4);   // pegs
  if (nation) { c.save(); c.globalAlpha = 0.8; c.translate(0, -h / 4); drawFactionMark(c, nation, h * 0.2); c.restore(); }
}
// one of a rear area's camp structures (shared/mapgen.js: b.camp), in its rear's nation's colours
function drawCampStructure(c, b) {
  const nation = rearNation(REARS[b.rear] || {}), K = CAMP_KIT[nation] || CAMP_KIT.default;
  c.save(); c.translate(b.x, b.y); c.rotate(b.a);
  if (b.kind === 'tent') drawTent(c, b.w, b.h, K, null);
  else if (b.kind === 'command') drawTent(c, b.w, b.h, K, nation);
  else if (b.kind === 'crates') {
    for (let i = 0; i < 6; i++) {
      const x = (i % 3 - 1) * 26, y = ((i / 3) | 0) * 26 - 13;
      c.fillStyle = 'rgba(30,28,18,0.3)'; c.fillRect(x - 11 + 4, y - 11 + 5, 22, 22);
      c.fillStyle = K.crate; c.fillRect(x - 11, y - 11, 22, 22);
      c.strokeStyle = 'rgba(40,30,15,0.55)'; c.lineWidth = 1.5; c.strokeRect(x - 11, y - 11, 22, 22);
      c.beginPath(); c.moveTo(x - 11, y); c.lineTo(x + 11, y); c.stroke();
    }
  } else if (b.kind === 'drums') {
    for (let i = 0; i < 7; i++) {
      const x = (i % 4 - 1.5) * 21 + ((i / 4) | 0) * 10, y = ((i / 4) | 0) * 19 - 9;
      c.fillStyle = 'rgba(30,28,18,0.3)'; c.beginPath(); c.arc(x + 3, y + 4, 10, 0, TAU); c.fill();
      c.fillStyle = K.drum; c.beginPath(); c.arc(x, y, 10, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(200,200,180,0.25)'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 6, 0, TAU); c.stroke();
    }
  } else if (b.kind === 'sandbags') {
    const n = Math.round(b.w / 24);
    for (let i = 0; i < n; i++) {
      const x = -b.w / 2 + 12 + i * (b.w - 24) / Math.max(1, n - 1);
      c.fillStyle = 'rgba(30,28,18,0.3)'; rrect(c, x - 12 + 3, -8 + 4, 24, 16, 6); c.fill();
      c.fillStyle = '#a3936c'; rrect(c, x - 12, -8, 24, 16, 6); c.fill();
      c.strokeStyle = 'rgba(70,60,35,0.5)'; c.lineWidth = 1.5; c.stroke();
    }
  }
  c.restore();
}
function drawRears(c) {
  for (const r of REARS) {
    if (!inView(r.x, r.y, 500) || rearClosed(r)) continue;
    const lost = r.line && isLineDead(r.line);
    c.strokeStyle = lost ? 'rgba(150,40,30,0.4)' : 'rgba(40,35,25,0.35)'; c.lineWidth = 3; c.setLineDash([14, 10]);
    c.beginPath(); c.arc(r.x, r.y, 380, 0, TAU); c.stroke(); c.setLineDash([]);
    c.fillStyle = 'rgba(30,30,25,0.14)'; c.font = '600 54px Oswald, Impact, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(TEAMS[rearSide(r)].label, r.x, r.y - 20);
    const glns = r.line && lineNations(r.line);
    if (glns) { c.save(); c.globalAlpha = 0.55; drawNationRow(c, glns, r.x, r.y - 110, 64, 80); c.restore(); }
    c.font = '600 26px Oswald, Impact, sans-serif';
    c.fillText(lost ? `LINE ${r.line} — LOST` : r.line ? `LINE ${r.line} ASSEMBLY AREA` : Z.RANGE ? 'FIRING LINE' : Z.HOLD ? 'HEADQUARTERS' : 'ASSEMBLY AREA', r.x, r.y + 26);
  }
}

// capture-point colours: steel grey-blue for Germany, red for the Soviet Union
const PT_COL = { axis: '#8fa6b8', allies: '#c4553f', none: '#d8cfa8' };
const ptColor = owner => PT_COL[owner || 'none'];

// the attack route: a dashed track from point to point, in the attacker's order
// objectives joined to each other (the map's links and connections): pairs of CAP_POINTS indexes
const GOAL_LINKS = (MAP.links || []).concat(MAP.connect || []).map(pair => pair.map(id => CAP_POINTS.findIndex(p => !p.line && p.id === id)))
  .filter(([a, b]) => a >= 0 && b >= 0);
function drawRoute(c, k, ox, oy, w, solid) {   // (solid: a plain line instead of dashes)
  c.lineWidth = w; c.setLineDash(solid ? [] : [w * 3, w * 2]);
  c.strokeStyle = 'rgba(70,58,38,0.45)';
  for (const [a, b] of GOAL_LINKS) {
    if (pointClosed(a) || pointClosed(b)) continue;
    c.beginPath(); c.moveTo(ox + CAP_POINTS[a].x * k, oy + CAP_POINTS[a].y * k); c.lineTo(ox + CAP_POINTS[b].x * k, oy + CAP_POINTS[b].y * k); c.stroke();
  }
  for (const L of LINES) {
    if (isLineClosed(L)) continue;   // not part of this battle
    c.strokeStyle = isLineDead(L) ? 'rgba(150,40,30,0.35)' : 'rgba(70,58,38,0.45)';
    c.beginPath();
    const pts = CAP_POINTS.filter(p => p.line === L);
    pts.concat([CAP_POINTS[pts[pts.length - 1].next]])
      .forEach((p, i) => (i ? c.lineTo(ox + p.x * k, oy + p.y * k) : c.moveTo(ox + p.x * k, oy + p.y * k)));
    c.stroke();
  }
  c.setLineDash([]);
}
function drawLock(c, x, y, s, col) {
  c.fillStyle = col; c.strokeStyle = col; c.lineWidth = s * 0.22;
  c.beginPath(); c.arc(x, y - s * 0.35, s * 0.42, Math.PI, 0); c.stroke();
  rrect(c, x - s * 0.65, y - s * 0.35, s * 1.3, s * 1.0, s * 0.15); c.fill();
}
function drawPoints() {
  const c = ctx;
  CAP_POINTS.forEach((p, i) => {
    if (!inView(p.x, p.y, p.r + 120) || pointClosed(i)) return;
    const [prog, ow, contested, active] = cps[i] || [0, 0, 0, 0];
    const owner = OWNER[ow], col = ptColor(owner);
    const [cr, cg, cb] = hexRgb(col);
    c.fillStyle = `rgba(${cr},${cg},${cb},${active ? 0.16 : 0.06})`;
    c.beginPath(); c.arc(p.x, p.y, p.r, 0, TAU); c.fill();
    if (!condDark()) drawPointRing(p, i);   // otherwise drawn over the weather, with the other world UI
    // letter + name painted on the ground
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = `rgba(${cr * 0.35 | 0},${cg * 0.35 | 0},${cb * 0.35 | 0},0.28)`;
    c.font = '600 150px Oswald, Impact, sans-serif';
    c.fillText(p.id, p.x, p.y + 6);
    c.font = '600 30px Oswald, Impact, sans-serif';
    c.fillText(p.name.toUpperCase(), p.x, p.y + p.r * 0.62);
  });
}
// Each point's flagpole, over everything (buildings, trees, vehicles). The flag runs up and down the pole with the
// capture: the holder's flag at the top, coming down as the needle swings back toward neutral, and then the
// other side's going up as it swings their way (prog: -1 Allies .. +1 Axis). A neutral point flies a pale flag at
// the foot of the pole.
// a radar's antenna (an airfield's: shared/mapgen.js SITES): a lattice array on a mast over its bunker, turning
// slowly, high enough to cast its shadow well off to the side, and drawn over the vehicles
const RADARS = BUILDINGS.filter(b => b.kind === 'radar');
function drawRadars(c) {
  for (const b of RADARS) {
    if (!inView(b.x, b.y, 140)) continue;
    const a = now * 0.5 + b.s * TAU, W = 128, D = 22;
    for (const shade of [true, false]) {
      c.save(); c.translate(b.x + (shade ? 30 : 0), b.y + (shade ? 36 : 0)); c.rotate(a);
      if (shade) {
        c.fillStyle = 'rgba(30,25,10,0.22)'; c.fillRect(-W / 2, -D / 2, W, D);
      } else {
        c.fillStyle = 'rgba(70,72,64,0.35)'; c.fillRect(-W / 2, -D / 2, W, D);
        c.strokeStyle = '#3d3f38'; c.lineWidth = 3; c.strokeRect(-W / 2, -D / 2, W, D);
        c.lineWidth = 1.5; c.beginPath();
        for (let x = -W / 2 + 8; x < W / 2; x += 8) { c.moveTo(x, -D / 2); c.lineTo(x, D / 2); }   // the dipoles
        c.moveTo(-W / 2, 0); c.lineTo(W / 2, 0); c.stroke();
        c.fillStyle = '#55574e'; c.fillRect(-8, D / 2, 16, 10);   // the operator's cab behind it
        c.fillStyle = '#2f302b'; c.beginPath(); c.arc(0, 0, 6, 0, TAU); c.fill();
      }
      c.restore();
    }
  }
}
function drawPointFlags() {
  const c = ctx;
  CAP_POINTS.forEach((p, i) => {
    if (!inView(p.x, p.y, p.r + 120) || pointClosed(i)) return;
    const prog = (cps[i] || [0])[0] || 0, h = Math.min(1, Math.abs(prog));
    const col = h < 0.02 ? ptColor(null) : ptColor(prog > 0 ? 'axis' : 'allies');
    const fx = p.flag ? p.flag.x : p.x + 70, fy = p.flag ? p.flag.y : p.y - 60, top = fy - 40,   // (a site puts its own flag: mapgen p.flag)
    foot = fy + 50, FH = 28;
    const y0 = (foot - FH - 4) + (top - (foot - FH - 4)) * h;   // the flag's top edge
    c.strokeStyle = '#3a352a'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(fx, foot); c.lineTo(fx, top - 4); c.stroke();
    c.fillStyle = '#3a352a'; c.beginPath(); c.arc(fx, top - 5, 3.5, 0, TAU); c.fill();   // finial
    c.fillStyle = col; c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(fx, y0);
    for (let k = 0; k <= 6; k++) c.lineTo(fx + k * 9, y0 + Math.sin(now * 5 + k * 0.9) * 3 * k / 6);
    for (let k = 6; k >= 0; k--) c.lineTo(fx + k * 9, y0 + FH + Math.sin(now * 5 + k * 0.9) * 3 * k / 6);
    c.closePath(); c.fill(); c.stroke();
  });
}

// a capture point's dashed perimeter (marching while contested; locked points get a faint solid ring and a padlock)
// and its capture progress arc, in the colour of whoever the needle leans toward
function drawPointRing(p, i) {
  const c = ctx, [prog, ow, contested, active] = cps[i] || [0, 0, 0, 0];
  const [cr, cg, cb] = hexRgb(ptColor(OWNER[ow]));
  c.strokeStyle = contested ? `rgba(230,80,50,${0.55 + 0.35 * Math.sin(now * 8)})` : `rgba(${cr},${cg},${cb},${active ? 0.85 : 0.35})`;
  c.lineWidth = active ? 5 : 3; c.setLineDash(active ? [26, 16] : []); c.lineDashOffset = contested ? -now * 60 : 0;
  c.beginPath(); c.arc(p.x, p.y, p.r, 0, TAU); c.stroke();
  if (!active) drawLock(c, p.x, p.y - p.r * 0.55, 26, `rgba(${cr * 0.4 | 0},${cg * 0.4 | 0},${cb * 0.4 | 0},0.4)`);
  c.setLineDash([]); c.lineDashOffset = 0;
  if (Math.abs(prog) > 0.01 && Math.abs(prog) < 0.999) {
    c.strokeStyle = ptColor(prog > 0 ? 'axis' : 'allies'); c.lineWidth = 12;
    c.beginPath(); c.arc(p.x, p.y, p.r - 14, -Math.PI / 2, -Math.PI / 2 + TAU * Math.abs(prog)); c.stroke();
  }
}

function drawMarks() {
  const buckets = [[], [], [], [], [], []];
  const life = 14;
  for (let i = 0; i < MARK_MAX; i++) {
    const m = marks[i];
    if (!m) continue;
    const age = now - m.t;
    if (age > life || !inView(m.x, m.y, 20)) continue;
    buckets[Math.min(5, (age / life * 6) | 0)].push(m);
  }
  for (let b = 0; b < 6; b++) {
    const list = buckets[b];
    if (!list.length) continue;
    ctx.fillStyle = `rgba(70,58,32,${0.22 * (1 - b / 6)})`;
    ctx.beginPath();
    for (const m of list) {
      const ax = m.ca * m.l, ay = m.sa * m.l, bx = -m.sa * m.w / 2, by = m.ca * m.w / 2;
      ctx.moveTo(m.x + ax + bx, m.y + ay + by);
      ctx.lineTo(m.x + ax - bx, m.y + ay - by);
      ctx.lineTo(m.x - ax - bx, m.y - ay - by);
      ctx.lineTo(m.x - ax + bx, m.y - ay + by);
      ctx.closePath();
    }
    ctx.fill();
  }
}

// top-down houses: shadow, two-pitch roof with a ridge, thatch/plank texture; ruins are roofless shells
const ROOFS = { hangar: [['#7f8578', '#656b60'], ['#868a7a', '#6b6f61']], hut: [['#8a7a62', '#706350']], house: [['#bba366', '#9d874f'], ['#c7b27a', '#a8925c'], ['#a7905a', '#8a7545']], barn: [['#7d6a52', '#635341']], church: [['#7f9a86', '#62796a']],
  block: [['#a0624c', '#83503e'], ['#8f8a80', '#76716a'], ['#a87a5a', '#8a6248'], ['#7e6f62', '#665a50']],   // town: tiled and slate roofs
  // a grid town's (shared/mapgen.js SITES.town) terraces: red tile, brown tile and slate, mixed along a street
  townhouse: [['#a8604a', '#8a4d3b'], ['#b26d50', '#93573f'], ['#7d7a74', '#64615c'], ['#9a6a4e', '#7d543d'], ['#8b8378', '#706960']],
  townhall: [['#7a7f86', '#61666c']], signalbox: [['#8a4e3a', '#6f3e2e']] };
function drawBuilding(c, b) {
  const hw = b.w / 2, hh = b.h / 2;
  c.save(); c.translate(b.x + 9, b.y + 11); c.rotate(b.a);
  c.fillStyle = 'rgba(45,35,15,0.3)'; c.fillRect(-hw, -hh, b.w, b.h);
  c.restore();
  c.save(); c.translate(b.x, b.y); c.rotate(b.a);
  c.lineJoin = 'round';
  if (b.kind === 'ruin') {
    c.fillStyle = '#8a7d63'; c.fillRect(-hw, -hh, b.w, b.h);
    c.fillStyle = 'rgba(60,50,35,0.55)';
    for (let i = 0; i < 6; i++) { const u = (b.s * 7 + i * 0.37) % 1, v = (b.s * 3 + i * 0.61) % 1; c.beginPath(); c.arc(-hw + u * b.w, -hh + v * b.h, 6 + 5 * ((i * b.s * 9) % 1), 0, TAU); c.fill(); }
    c.strokeStyle = '#d9d0b6'; c.lineWidth = 7; c.lineCap = 'square';
    const g = 0.25 + b.s * 0.4;   // broken wall line with a gap
    c.beginPath();
    c.moveTo(-hw, -hh + b.h * g); c.lineTo(-hw, -hh); c.lineTo(hw * (0.2 + b.s * 0.5), -hh);
    c.moveTo(hw, -hh + b.h * 0.3); c.lineTo(hw, hh); c.lineTo(-hw * 0.3, hh);
    c.stroke(); c.lineCap = 'butt';
    c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 1.5; c.strokeRect(-hw, -hh, b.w, b.h);
    c.restore(); return;
  }
  const hip = (x0, y0, w, h, lt, md, dk) => {   // a hipped roof over the rectangle: its four faces
    const r = Math.min(w, h) / 2, xa = x0 + r, xb = x0 + w - r, ym = y0 + h / 2;
    c.fillStyle = lt; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x0 + w, y0); c.lineTo(xb, ym); c.lineTo(xa, ym); c.closePath(); c.fill();
    c.fillStyle = dk; c.beginPath(); c.moveTo(x0, y0 + h); c.lineTo(x0 + w, y0 + h); c.lineTo(xb, ym); c.lineTo(xa, ym); c.closePath(); c.fill();
    c.fillStyle = md; c.beginPath(); c.moveTo(x0, y0); c.lineTo(xa, ym); c.lineTo(x0, y0 + h); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(x0 + w, y0); c.lineTo(xb, ym); c.lineTo(x0 + w, y0 + h); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(20,22,26,0.45)'; c.lineWidth = 1.5; c.beginPath();
    c.moveTo(x0, y0); c.lineTo(xa, ym); c.lineTo(x0, y0 + h); c.moveTo(x0 + w, y0); c.lineTo(xb, ym); c.lineTo(x0 + w, y0 + h); c.moveTo(xa, ym); c.lineTo(xb, ym); c.stroke();
    c.strokeStyle = 'rgba(20,18,12,0.6)'; c.lineWidth = 2; c.strokeRect(x0, y0, w, h);
  };
  if (b.kind === 'station') {
    // a station building (shared/mapgen.js SITES.station), its front (+y) to the forecourt: a tall booking hall in the
    // middle under a red tile hipped roof, lower slate wings either side, a canopy over the entrance and the clock
    c.fillStyle = '#d6cdb6'; c.fillRect(-hw, -hh, b.w, b.h);
    const mw = b.w * 0.38;
    for (const x of [-hw, mw / 2]) hip(x, -hh + 10, hw - mw / 2, b.h - 20, '#80868c', '#6e747a', '#5f6469');
    hip(-mw / 2, -hh, mw, b.h, '#b06a50', '#9a5a43', '#874d39');
    c.fillStyle = '#4f4d48'; c.fillRect(-mw * 0.4, hh, mw * 0.8, 12);   // (the entrance canopy)
    c.fillStyle = '#efe9da'; c.beginPath(); c.arc(0, hh - 14, 7, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(30,25,15,0.7)'; c.lineWidth = 1.5; c.stroke();
    c.beginPath(); c.moveTo(0, hh - 14); c.lineTo(0, hh - 19); c.moveTo(0, hh - 14); c.lineTo(4, hh - 14); c.stroke();
    c.strokeStyle = 'rgba(30,22,10,0.55)'; c.lineWidth = 2; c.strokeRect(-hw, -hh, b.w, b.h);
    c.restore(); return;
  }
  if (b.kind === 'wagon') {
    // a goods wagon: a box van, its curved roof lighter along the middle, the ends marked
    const cols = ['#6e3b2c', '#5b4a3a', '#5e6158', '#7a4a34'], col = cols[Math.floor(b.s * cols.length) % cols.length];
    c.fillStyle = col; c.fillRect(-hw, -hh, b.w, b.h);
    c.fillStyle = 'rgba(255,255,255,0.14)'; c.fillRect(-hw + 3, -hh * 0.35, b.w - 6, b.h * 0.35);
    c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 1.5; c.beginPath();
    for (const x of [-hw + 5, hw - 5, -b.w * 0.12, b.w * 0.12]) { c.moveTo(x, -hh); c.lineTo(x, hh); }
    c.stroke();
    c.strokeStyle = 'rgba(20,15,10,0.7)'; c.lineWidth = 2; c.strokeRect(-hw, -hh, b.w, b.h);
    c.restore(); return;
  }
  if (b.kind === 'watertower') {
    // a water tower: the round tank seen from above, its roof a shallow cone with a vent
    const r = Math.min(hw, hh);
    c.fillStyle = '#6f6b62'; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
    c.fillStyle = '#858077'; c.beginPath(); c.arc(-r * 0.15, -r * 0.15, r * 0.72, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(30,28,22,0.45)'; c.lineWidth = 1.5; c.beginPath();
    for (let k = 0; k < 8; k++) { const t = k / 8 * TAU; c.moveTo(0, 0); c.lineTo(Math.cos(t) * r, Math.sin(t) * r); }
    c.stroke();
    c.fillStyle = '#4a4741'; c.beginPath(); c.arc(0, 0, 5, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(20,18,12,0.7)'; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke();
    c.restore(); return;
  }
  if (b.kind === 'goodsshed') {
    // a goods shed: a long pitched roof in corrugated iron, a covered loading dock along its front (+y)
    c.fillStyle = '#8a8274'; c.fillRect(-hw, -hh, b.w, b.h);
    c.fillStyle = '#7d7a72'; c.fillRect(-hw + 3, -hh + 3, b.w - 6, hh - 3);
    c.fillStyle = '#69665f'; c.fillRect(-hw + 3, 0, b.w - 6, hh - 14);
    c.fillStyle = '#5a5751'; c.fillRect(-hw + 3, hh - 14, b.w - 6, 11);
    c.strokeStyle = 'rgba(0,0,0,0.16)'; c.lineWidth = 1.5; c.beginPath();
    for (let x = -hw + 10; x < hw - 3; x += 7) { c.moveTo(x, -hh + 3); c.lineTo(x, hh - 14); }
    c.stroke();
    c.strokeStyle = 'rgba(40,30,15,0.6)'; c.lineWidth = 3; c.beginPath(); c.moveTo(-hw + 3, 0); c.lineTo(hw - 3, 0); c.stroke();
    c.strokeStyle = 'rgba(30,22,10,0.55)'; c.lineWidth = 2; c.strokeRect(-hw, -hh, b.w, b.h);
    c.restore(); return;
  }
  if (b.kind === 'townhall') {
    // a town hall (shared/mapgen.js SITES.town), its front (+y) to its forecourt: a slate hipped roof, a pavilion at
    // each end with its own pyramid roof, a clock tower over the middle, and a columned portico across the front
    const pv = Math.min(b.h, b.w * 0.24), inset = 10;
    c.fillStyle = '#cfc6b0'; c.fillRect(-hw, -hh, b.w, b.h);   // (stone walls under the eaves)
    hip(-hw + pv - 4, -hh + inset, b.w - 2 * pv + 8, b.h - 2 * inset, '#7d838a', '#6c7279', '#5d6268');   // the main range
    for (const x of [-hw, hw - pv]) hip(x, -hh, pv, b.h, '#727880', '#62676e', '#53585e');            // the end pavilions
    // the portico across the front: a stone pediment over a row of columns
    const pw = b.w * 0.34;
    c.fillStyle = '#ddd5c2'; c.beginPath(); c.moveTo(-pw / 2, hh); c.lineTo(pw / 2, hh); c.lineTo(0, hh - 26); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(70,60,40,0.55)'; c.lineWidth = 1.5; c.stroke();
    c.fillStyle = '#efe9da';
    for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(-pw / 2 + 6 + i * (pw - 12) / 5, hh + 5, 3.4, 0, TAU); c.fill(); }
    // the clock tower: a square of stone, a copper pyramid roof gone green, a finial
    const t = 20;
    c.fillStyle = '#bdb39c'; c.fillRect(-t - 3, -t - 3, 2 * t + 6, 2 * t + 6);
    for (const [col, pts] of [['#7fa08c', [[-t, -t], [t, -t]]], ['#5f806d', [[-t, t], [t, t]]], ['#6f907c', [[-t, -t], [-t, t]]], ['#6f907c', [[t, -t], [t, t]]]]) {
      c.fillStyle = col; c.beginPath(); c.moveTo(...pts[0]); c.lineTo(...pts[1]); c.lineTo(0, 0); c.closePath(); c.fill();
    }
    c.strokeStyle = 'rgba(25,35,28,0.6)'; c.lineWidth = 1.5; c.strokeRect(-t, -t, 2 * t, 2 * t);
    c.beginPath(); c.moveTo(-t, -t); c.lineTo(t, t); c.moveTo(t, -t); c.lineTo(-t, t); c.stroke();
    c.fillStyle = '#d8c66a'; c.beginPath(); c.arc(0, 0, 3.5, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(30,22,10,0.55)'; c.lineWidth = 2; c.strokeRect(-hw, -hh, b.w, b.h);
    c.restore(); return;
  }
  if (b.kind === 'radar') {
    // a flat concrete roof, its slabs, a parapet, and the antenna's turntable (the antenna: drawRadars)
    c.fillStyle = '#9d9a8e'; c.fillRect(-hw, -hh, b.w, b.h);
    c.fillStyle = '#b1aea1'; c.fillRect(-hw + 5, -hh + 5, b.w - 10, b.h - 10);
    c.strokeStyle = 'rgba(0,0,0,0.12)'; c.lineWidth = 1.5; c.beginPath();
    for (let x = -hw + 5 + 25; x < hw - 5; x += 25) { c.moveTo(x, -hh + 5); c.lineTo(x, hh - 5); }
    c.stroke();
    c.fillStyle = '#6f6d64'; c.beginPath(); c.arc(0, 0, Math.min(hw, hh) * 0.55, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(30,28,20,0.6)'; c.lineWidth = 2; c.stroke();
    c.fillStyle = '#4c4a43'; c.fillRect(hw - 26, -hh + 9, 14, 12);   // a ventilator
    c.strokeStyle = 'rgba(30,22,10,0.6)'; c.lineWidth = 2; c.strokeRect(-hw, -hh, b.w, b.h);
    c.restore(); return;
  }
  const set = ROOFS[b.kind] || ROOFS.house, [lt, dk] = set[Math.floor(b.s * set.length) % set.length];
  // whitewashed wall edge peeking out under the eaves
  c.fillStyle = b.kind === 'barn' ? '#5a4a38' : b.kind === 'block' || b.kind === 'townhouse' || b.kind === 'townhall' ? '#b5aa96' : b.kind === 'hangar' ? '#55584f' : '#e4dcc4'; c.fillRect(-hw, -hh, b.w, b.h);
  const e = 3;
  c.fillStyle = lt; c.fillRect(-hw + e, -hh + e, b.w - 2 * e, hh - e);
  c.fillStyle = dk; c.fillRect(-hw + e, 0, b.w - 2 * e, hh - e);
  c.strokeStyle = 'rgba(0,0,0,0.18)'; c.lineWidth = 1.5; c.beginPath();
  const stepX = b.kind === 'barn' ? 12 : b.kind === 'hangar' ? 9 : 7;
  for (let x = -hw + e + stepX; x < hw - e; x += stepX) { c.moveTo(x, -hh + e); c.lineTo(x, hh - e); }
  c.stroke();
  c.strokeStyle = 'rgba(40,30,15,0.6)'; c.lineWidth = 3;
  c.beginPath(); c.moveTo(-hw + e, 0); c.lineTo(hw - e, 0); c.stroke();
  if (b.kind === 'church') {
    c.fillStyle = '#5d7a68'; c.strokeStyle = '#2f3d33'; c.lineWidth = 2;
    c.beginPath(); c.arc(hw * 0.45, 0, hh * 0.62, 0, TAU); c.fill(); c.stroke();
    c.strokeStyle = '#d8c66a'; c.lineWidth = 3; c.beginPath();
    c.moveTo(hw * 0.45 - 9, 0); c.lineTo(hw * 0.45 + 9, 0); c.moveTo(hw * 0.45, -13); c.lineTo(hw * 0.45, 13); c.stroke();
  } else if (b.kind === 'house' || b.kind === 'townhouse') {
    c.fillStyle = '#6b5a4a'; c.fillRect(hw * (0.15 + b.s * 0.4) - 4, -hh * 0.55, 9, 9);   // chimney
  }
  c.strokeStyle = 'rgba(30,22,10,0.55)'; c.lineWidth = 2; c.strokeRect(-hw, -hh, b.w, b.h);
  c.restore();
}
function drawBuildings(c) {
  for (const b of BUILDINGS) if (inView(b.x, b.y, b.br + 20)) (b.camp ? drawCampStructure : drawBuilding)(c, b);
}
// the woods' canopy goes over vehicles, so what's under the trees is hidden, except a clearing round your own tank
function drawCanopy(ctx) {
  if (!FORESTS.length) return;
  for (const f of FORESTS) {
    if (!inView(f.x, f.y, f.r * 1.3)) continue;
    ctx.fillStyle = 'rgba(30,32,15,0.3)';
    for (const t of f.trees) if (inView(t.x, t.y, t.r + 20)) { ctx.beginPath(); ctx.arc(t.x + 8, t.y + 10, t.r, 0, TAU); ctx.fill(); }
    for (const t of f.trees) {
      if (!inView(t.x, t.y, t.r + 10)) continue;
      ctx.fillStyle = t.c; ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,200,0.08)'; ctx.beginPath(); ctx.arc(t.x - t.r * 0.25, t.y - t.r * 0.3, t.r * 0.55, 0, TAU); ctx.fill();
    }
  }
}
// the woods on the minimap and the battle map (scale k, offset ox/oy)
function drawForestMap(c, k, ox, oy) {
  c.fillStyle = PALETTE.mapForest;
  for (const f of FORESTS) { c.beginPath(); f.pts.forEach(([x, y], i) => (i ? c.lineTo(ox + x * k, oy + y * k) : c.moveTo(ox + x * k, oy + y * k))); c.closePath(); c.fill(); }
}
function drawTrees(ctx) {
  for (const t of decor.trees) {
    if (!inView(t.x, t.y, t.r + 20)) continue;
    ctx.fillStyle = 'rgba(40,35,15,0.25)';
    ctx.beginPath(); ctx.arc(t.x + 7, t.y + 9, t.r, 0, TAU); ctx.fill();
    ctx.fillStyle = t.c;
    ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,200,0.1)';
    ctx.beginPath(); ctx.arc(t.x - t.r * 0.25, t.y - t.r * 0.3, t.r * 0.55, 0, TAU); ctx.fill();
  }
}

// Hedgerows (shared/countryside.js), built like the woods: a strip of undergrowth on the ground (drawHedgeFloor,
// under vehicles), and over it the hedge itself, a row of separate crowns: shrubs of a few greens and sizes and now
// and then a bigger hedgerow tree (drawHedges, over vehicles, so they half hide what's tucked in against them).
// Crowns are laid out once (their own seed: the same for everyone, and none of the other scenery moves) and drawn a
// colour at a time, every crown of that colour in view in one path: a handful of fills a frame, however many.
const HEDGE_LOOK = { step: [13, 22], shrub: [0.34, 0.56], tree: 0.07, treeR: [0.7, 0.95], wander: 0.22, floor: 1.5 };
(function genHedgeCrowns() {
  let seed = 7121;
  const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
  const W = Z.HEDGES.W, L = HEDGE_LOOK, nc = PALETTE.hedgeShrubs.length;
  for (const h of decor.hedges) {
    h.crowns = [];
    const p = h.pts;
    // walk the line in uneven steps
    for (let walked = rnd(0, L.step[1]); ; walked += rnd(L.step[0], L.step[1])) {
      let left = walked, i = 0;
      for (; i < p.length - 1; i++) { const l = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]); if (left <= l) break; left -= l; }
      if (i >= p.length - 1) break;
      const [ax, ay] = p[i], [bx, by] = p[i + 1], l = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / l, uy = (by - ay) / l;
      const off = rnd(-1, 1) * W * L.wander, x = ax + ux * left - uy * off, y = ay + uy * left + ux * off;
      const tree = rnd(0, 1) < L.tree;
      h.crowns.push({ x, y, r: W * (tree ? rnd(L.treeR[0], L.treeR[1]) : rnd(L.shrub[0], L.shrub[1])), k: tree ? nc : Math.floor(rnd(0, nc)) });
    }
    h.bb = [h.bb[0] - W, h.bb[1] - W, h.bb[2] + W, h.bb[3] + W];   // (crowns reach past the line)
  }
})();
const hedgesInView = () => decor.hedges.filter(h => h.bb[2] > view.x0 && h.bb[0] < view.x1 && h.bb[3] > view.y0 && h.bb[1] < view.y1);
// the undergrowth strip along each hedge line, on the ground
function drawHedgeFloor(c) {
  const vis = hedgesInView();
  if (!vis.length) return;
  c.save();
  c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = PALETTE.hedgeFloor; c.lineWidth = Z.HEDGES.W * HEDGE_LOOK.floor;
  c.beginPath();
  for (const { pts } of vis) {   // smoothed through the midpoints
    c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) c.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
    const e = pts[pts.length - 1]; c.lineTo(e[0], e[1]);
  }
  c.stroke();
  c.restore();
}
function drawHedges(ctx) {
  const vis = hedgesInView();
  if (!vis.length) return;
  const layer = (fill, pick, dx, dy, rk) => {
    ctx.fillStyle = fill; ctx.beginPath();
    for (const h of vis) for (const t of h.crowns) if (pick(t)) { const x = t.x + dx * (rk ? t.r : 1), y = t.y + dy * (rk ? t.r : 1), r = t.r * (rk || 1); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); }
    ctx.fill();
  };
  const nc = PALETTE.hedgeShrubs.length;
  layer('rgba(30,32,15,0.3)', () => true, 7, 9);                                     // shadows
  for (let k = 0; k < nc; k++) layer(PALETTE.hedgeShrubs[k], t => t.k === k, 0, 0);   // shrubs, a colour at a time
  layer(PALETTE.hedgeTree, t => t.k === nc, 0, 0);                                    // the odd tree, on top
  layer('rgba(255,255,200,0.09)', () => true, -0.25, -0.3, 0.55);                    // sunlit tops
}
function drawBushes(ctx) {
  for (const b of decor.bushes) {
    if (!inView(b.x, b.y, 60)) continue;
    ctx.fillStyle = PALETTE.bushes;
    ctx.beginPath();
    for (const [dx, dy, r] of b.blobs) { ctx.moveTo(b.x + dx + r, b.y + dy); ctx.arc(b.x + dx, b.y + dy, r, 0, TAU); }
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,200,0.08)';
    ctx.beginPath();
    for (const [dx, dy, r] of b.blobs) { ctx.moveTo(b.x + dx + r * 0.3, b.y + dy - r * 0.25); ctx.arc(b.x + dx - r * 0.2, b.y + dy - r * 0.25, r * 0.5, 0, TAU); }
    ctx.fill();
  }
}

// ---- static scenery, cached in tiles ----
// The ground (drawGroundStatic), the buildings, and everything that stands over the vehicles (bushes, hedges, trees,
// the woods' canopy) never change during a battle (another map reloads the page), so each layer is drawn once into
// tiles of TILE_PX pixels and a frame only copies the tiles in view. A tile's resolution follows the zoom in powers
// of two, so zooming in stays sharp. A layer with `boxes` is sparse: tiles with nothing of it in them stay empty.
const TILE_PX = 512, TILE_PAD = 8, TILE_CULL = 64;   // pad: real content round each tile, so smoothing never samples an empty edge; cull: extra reach, for shadows
const TILES_PER_FRAME = 6;                            // new tiles drawn in one frame before falling back to a coarser cached one
const SCENERY = {
  ground: { draw: c => drawGroundStatic(c) },
  buildings: { draw: c => drawBuildings(c), boxes: () => BUILDINGS.map(b => [b.x, b.y, b.br + 20]) },
  overhead: {
    draw: c => { drawBushes(c); drawHedges(c); drawTrees(c); drawCanopy(c); drawTrusses(c); },
    boxes: () => [
      ...(RIVER ? RIVER.bridges.filter(b => b.truss).map(b => [b.x, b.y, RIVER.hw + 80]) : []),
      ...decor.bushes.map(b => [b.x, b.y, 60]),
      ...decor.hedges.map(h => [(h.bb[0] + h.bb[2]) / 2, (h.bb[1] + h.bb[3]) / 2, Math.max(h.bb[2] - h.bb[0], h.bb[3] - h.bb[1]) / 2 + 20]),
      ...decor.trees.map(t => [t.x, t.y, t.r + 20]),
      ...FORESTS.map(f => [f.x, f.y, f.r * 1.3 + 60]),
    ],
  },
};
const tileCache = new Map();   // key -> { cv (null: nothing there), c (its context), used (frame) }
const tilePool = [];           // evicted tiles' canvases, reused rather than left for the garbage collector
let tileFrame = 0, tilesMade = 0;
function sceneryTile(id, L, tx, ty) {
  const key = id + ':' + L + ':' + tx + ':' + ty;
  let e = tileCache.get(key);
  if (!e) {
    const layer = SCENERY[id], TW = TILE_PX / L, x0 = tx * TW, y0 = ty * TW, m = TILE_PAD / L + TILE_CULL;
    if (layer.boxes && !layer.bx) layer.bx = layer.boxes();
    let cv = null, c = null;
    if (!layer.bx || layer.bx.some(([x, y, r]) => x + r > x0 - m && x - r < x0 + TW + m && y + r > y0 - m && y - r < y0 + TW + m)) {
      cv = tilePool.pop();
      if (cv) { c = cv.getContext('2d'); if (c.reset) c.reset(); else cv.width = cv.width; }   // cleared, default state
      else { cv = cacheCanvas(TILE_PX + 2 * TILE_PAD, TILE_PX + 2 * TILE_PAD); c = cv.getContext('2d'); }
      c.setTransform(L, 0, 0, L, TILE_PAD - x0 * L, TILE_PAD - y0 * L);
      const keep = view;
      view = { x0: x0 - m, y0: y0 - m, x1: x0 + TW + m, y1: y0 + TW + m };
      layer.draw(c);
      view = keep;
    }
    tileCache.set(key, e = { cv, c, used: 0 });
    tilesMade++;
  }
  e.used = tileFrame;
  return e;
}
// a cached tile from a coarser level that covers this one, as [canvas, sx, sy, sw]; or null
function coarserTile(id, L, tx, ty) {
  for (let k = 2; L / k >= 1 / 64; k *= 2) {
    const e = tileCache.get(id + ':' + L / k + ':' + Math.floor(tx / k) + ':' + Math.floor(ty / k));
    if (e) { e.used = tileFrame; return e.cv ? [e.cv, TILE_PAD + (tx % k) * TILE_PX / k, TILE_PAD + (ty % k) * TILE_PX / k, TILE_PX / k] : [null]; }
  }
  return null;
}
function drawScenery(id) {
  const m = ctx.getTransform(), s = m.a;   // device pixels per world unit (no rotation in the world transform)
  const L = clamp(2 ** Math.ceil(Math.log2(s) - 0.1), 1 / 32, 8), TW = TILE_PX / L, N = Math.ceil(WORLD / TW);
  const tx0 = Math.max(0, Math.floor(view.x0 / TW)), tx1 = Math.min(N - 1, Math.floor(view.x1 / TW));
  const ty0 = Math.max(0, Math.floor(view.y0 / TW)), ty1 = Math.min(N - 1, Math.floor(view.y1 / TW));
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  // the tiles are opaque pictures of the scenery: drawn as they are, whatever the last drawing left set
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.shadowBlur = 0; ctx.shadowColor = 'rgba(0,0,0,0)';
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    // device-pixel edges, rounded, so neighbouring tiles meet exactly: no seams, no overlap
    const dx = Math.round(m.e + tx * TW * s), dy = Math.round(m.f + ty * TW * s);
    const dw = Math.round(m.e + (tx + 1) * TW * s) - dx, dh = Math.round(m.f + (ty + 1) * TW * s) - dy;
    const key = id + ':' + L + ':' + tx + ':' + ty;
    let src = null;
    if (!tileCache.has(key) && tilesMade >= TILES_PER_FRAME) src = coarserTile(id, L, tx, ty);
    if (!src) {
      let e = sceneryTile(id, L, tx, ty);
      if (lostCtx(e.c)) { dropCaches(); e = sceneryTile(id, L, tx, ty); }
      src = [e.cv, TILE_PAD, TILE_PAD, TILE_PX];
    }
    if (src[0]) ctx.drawImage(src[0], src[1], src[2], src[3], src[3], dx, dy, dw, dh);
  }
  ctx.restore();
}
// once a frame: forget the tiles least recently used past what the screen needs
function trimScenery() {
  tileFrame++; tilesMade = 0;
  let live = 0;
  for (const e of tileCache.values()) if (e.cv) live++;
  const keep = Math.max(96, Math.ceil(W * H * DPR * DPR / (TILE_PX * TILE_PX) * 6));
  if (live <= keep) return;
  const old = [...tileCache.entries()].filter(([, e]) => e.cv && e.used < tileFrame - 1).sort((a, b) => a[1].used - b[1].used);
  for (let i = 0; i < old.length && live > keep; i++, live--) {
    tileCache.delete(old[i][0]);
    if (tilePool.length < 24) tilePool.push(old[i][1].cv);
  }
}
// Canvases drawn once and kept (scenery tiles, the minimap's background, glows). The browser can wipe a canvas's
// pixels when the GPU resets or runs short of memory (a "lost context"); the screen is redrawn every frame so it
// recovers by itself, but a kept canvas would stay blank. So on any sign of that, every cache is dropped and
// drawn again.
function cacheCanvas(w, h) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  cv.addEventListener('contextlost', dropCaches);
  cv.addEventListener('contextrestored', dropCaches);
  return cv;
}
const lostCtx = c => !!(c && c.isContextLost && c.isContextLost());
function dropCaches() {
  tileCache.clear(); tilePool.length = 0;
  miniBase = null;
  for (const id in glowSprites) delete glowSprites[id];
}
canvas.addEventListener('contextlost', dropCaches);
canvas.addEventListener('contextrestored', dropCaches);

function drawWrecks() {
  for (let i = wrecks.length - 1; i >= 0; i--) {
    const w = wrecks[i], age = now - w.t;
    if (age > 40) { wrecks.splice(i, 1); continue; }
    if (!inView(w.x, w.y, 120)) continue;
    ctx.save();
    ctx.globalAlpha = age > 30 ? (40 - age) / 10 : 1;
    ctx.translate(w.x, w.y);
    drawTankModel(ctx, w.cls, 'wreck', w.r, w.hullA, w.turA, null, 0, 0);
    ctx.restore();
    if (age < 12 && Math.random() < 0.25) addP(w.x + rand(-8, 8), w.y + rand(-8, 8), rand(-8, 8), rand(-30, -10), rand(1.5, 3), w.r * 0.6, '#3e3a35', 'smoke');
    if (age < 5 && Math.random() < 0.3) addP(w.x + rand(-w.r, w.r) * 0.5, w.y + rand(-w.r, w.r) * 0.5, 0, rand(-30, -10), rand(0.2, 0.5), w.r * 0.35, '#ff9a3c', 'fire');
  }
  ctx.globalAlpha = 1;
}

// ---- mortar bombs in the air (server: lobs). Each comes from the 'mf' and 'ml' events (whichever arrives);
// drawn climbing and falling between the tube and where it lands, with its shadow on the ground, and a small
// marker on the landing spot (a ring filling up) until it bursts (the burst itself is the server's explosion event) ----
const lobsV = new Map();   // id -> { sx, sy, tx, ty, t0, dur, s, wh }
function addLob(e) {
  if (lobsV.has(e.id)) return;
  const L = { sx: e.sx, sy: e.sy, tx: e.tx, ty: e.ty, t0: now, dur: e.d, s: e.s || 70, wh: false, team: e.t, mk: e.mk || 14, fa: !!e.fa, shell: e.k === 's' || e.k === 'r', rocket: e.k === 'r', fl: e.fl || e.d, h0: PLANE_H };
  // a bomb: from under its aircraft as that's drawn in the air (planeAt), at its height
  const P = e.fa && e.f ? planesV.get(e.f) : null;
  if (P) {
    const AC = ZCOMMAND.AIRCRAFT, A = AC[P.na] || AC[leadNation(P.t)] || Object.values(AC)[0];
    const p = planeAt(P, e.i || 0, now - P.t0, A.span * ZCOMMAND.AIR_SCALE * (ZCOMMAND.AIR_NEAR || 1));
    L.sx = p.x; L.sy = p.y; L.h0 = PLANE_H * p.h;
  }
  lobsV.set(e.id, L);
}
function lobAt(L, p) {   // ground position, and height (drawn as an offset up the screen)
  if (L.fa) return { x: lerp(L.sx, L.tx, p), y: lerp(L.sy, L.ty, p), h: (L.h0 || PLANE_H) * (1 - p * p) };   // dropped from an aircraft
  if (L.shell) {   // an artillery shell: only its last fl seconds, fast and flat, dropping a little on the way in
    const q = clamp(1 - (1 - p) * L.dur / L.fl, 0, 1);
    return { x: lerp(L.sx, L.tx, q), y: lerp(L.sy, L.ty, q), h: 110 * (1 - q) + 25 * Math.sin(Math.PI * q), q };
  }
  const dist = Math.hypot(L.tx - L.sx, L.ty - L.sy);
  return { x: lerp(L.sx, L.tx, p), y: lerp(L.sy, L.ty, p), h: Math.sin(Math.PI * p) * Math.min(420, 120 + dist * 0.35) };
}
// a salvo of artillery firing, behind the lines (the 'af' events: e.n guns of e.mm, at e.gx, e.gy): each gun a
// deep, heavy boom, heard by everyone, a little apart, panned toward where the guns are (so you can tell whose
// side they're on). ARTY_HEARD: how far off they sound (0 on top of you .. 1 the edge of hearing) and how loud
const ARTY_HEARD = { dn: 0.5, vol: 1.1 };
// the same for a Katyusha's launches: further off than the guns sound (a long howl carries, so it's set further
// back to sound as distant as a gun's short boom: quieter, darker, more echo, arriving later)
const ROCKETS_HEARD = { dn: 0.72, vol: 1.1 };
function distantGuns(e) {
  if (!hearBattle()) return;
  const dx = e.gx != null ? e.gx - cam.x : rand(-1, 1), pan = clamp(dx / 2500, -0.75, 0.75);
  let at = 0;
  if (e.r) {   // rockets: the launchers' howl, a rocket every moment or so, rippling off
    for (let i = 0; i < (e.n || 1); i++) {
      at += rand(60, 160);
      setTimeout(() => Sound.play('launch', ROCKETS_HEARD.vol, ROCKETS_HEARD.dn, 1, false, { pan: pan + rand(-0.08, 0.08) }), at);
    }
    return;
  }
  for (let i = 0; i < (e.n || 1); i++) {
    at += rand(90, 320);
    setTimeout(() => Sound.play('cannon', ARTY_HEARD.vol, ARTY_HEARD.dn, 1.6, false, { mm: e.mm || 105, v: 1, pan: pan + rand(-0.08, 0.08) }), at);
  }
}
// bombs that have landed and lie there, their fuzes burning (the 'bl' events), until they go off
const bombsDown = new Map();
function bombLanded(e) {
  bombsDown.set(e.id, { x: e.x, y: e.y, t0: now, f: e.f, a: rand(0, TAU) });
  for (let n = 0; n < 4; n++) addP(e.x, e.y, rand(-40, 40), rand(-40, 40), rand(0.5, 0.9), rand(5, 9), 'rgba(140,120,90,0.6)', 'smoke');
  soundAt('mortar', e.x, e.y, 0.45);   // the thud of it hitting the ground
}
function drawBombsDown() {
  for (const [id, B] of bombsDown) {
    const age = now - B.t0;
    if (age > B.f + 0.1) { bombsDown.delete(id); continue; }
    if (!inView(B.x, B.y, 40)) continue;
    ctx.save(); ctx.translate(B.x, B.y);
    ctx.fillStyle = 'rgba(70,55,35,0.45)'; ctx.beginPath(); ctx.ellipse(0, 0, 15, 10, B.a, 0, TAU); ctx.fill();   // the scuffed earth
    const blink = Math.sin(age * 30) > 0;   // a red ring flickering round it: it's about to go off
    ctx.strokeStyle = blink ? 'rgba(255,80,50,0.9)' : 'rgba(255,80,50,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 18, 0, TAU); ctx.stroke();
    ctx.rotate(B.a);
    ctx.fillStyle = '#3a3c30'; ctx.strokeStyle = '#111'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(0, 0, 9, 3.6, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillRect(-13, -3.2, 4, 6.4);   // the tail fins
    ctx.fillStyle = '#c8b03a'; ctx.fillRect(4, -3.4, 1.5, 6.8);   // a painted band
    ctx.restore();
  }
}
// the landing markers, over everything on the ground (vehicles, bushes, trees), in the colour of the side that
// fired it
function drawLobMarks() {
  for (const [id, L] of lobsV) {
    const p = (now - L.t0) / L.dur;
    if (p >= 1.15) { lobsV.delete(id); continue; }
    if (p >= 1 || !inView(L.tx, L.ty, 60 + L.mk)) continue;
    // the whistle, for anyone near where it comes down
    const left = L.dur * (1 - p);
    if (!L.wh && (L.shell ? left <= L.fl : left < 2.4)) { L.wh = true; soundAt(L.shell ? 'zip' : 'whistle', L.tx, L.ty, L.shell ? 0.8 : 0.7, left); }   // a shell zips in, a bomb whistles
    // a ring, and a disc inside it that grows from nothing to fill it as the bomb comes down
    const R = L.mk, col = (TEAMS[L.team] && TEAMS[L.team].mini) || '#ff6e46';
    ctx.save();
    ctx.fillStyle = hexA(col, 0.6);
    ctx.beginPath(); ctx.arc(L.tx, L.ty, R * clamp(p, 0, 1), 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(L.tx, L.ty, R, 0, TAU); ctx.stroke();
    ctx.strokeStyle = hexA(col, 0.95); ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
}
// the bombs themselves, over everything (they fly above the trees)
// body: only the mortar bombs, shells and rockets themselves, no shadows or smoke (drawn again over their tracers when
// those glow through the dark, so a shell still looks like a shell)
function drawLobs(body) {
  for (const L of lobsV.values()) {
    const p = (now - L.t0) / L.dur;
    if (p < 0 || p >= 1 || (body && L.fa)) continue;
    const a = lobAt(L, p), b = lobAt(L, Math.min(1, p + 0.02));
    if (L.shell) { if (a.q > 0) (L.rocket ? drawRocketIn : drawArtyShell)(a, b, body); continue; }
    if (!inView(a.x, a.y - a.h, 40) && !inView(a.x, a.y, 40)) continue;
    const k = 1 + a.h / 300;   // nearer the camera at the top of its arc
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.25)';   // the shadow
    if (!body) { ctx.beginPath(); ctx.ellipse(a.x, a.y, 4, 2.5, 0, 0, TAU); ctx.fill(); }
    ctx.translate(a.x, a.y - a.h); ctx.rotate(Math.atan2((b.y - b.h) - (a.y - a.h), b.x - a.x)); ctx.scale(k, k);
    ctx.fillStyle = '#2b2c28'; ctx.strokeStyle = '#111'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(0, 0, 5, 2.6, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillRect(-8, -1.6, 3, 3.2);   // the tail fins
    ctx.restore();
  }
}
// a mortar bomb's or artillery shell's tracer, like a tank shell's (drawBullet): a trail along the way it has
// just come, red for the Allies' rounds and white-yellow for the Axis', with a hot core near its head. Drawn
// over the time of day and weather when those darken the field (they give off light). Rockets (a Katyusha's)
// too, behind their motor's flame. Not for air-dropped bombs.
const LOB_TRACER = { mortar: 0.22, shell: 0.12, width: 2.4 };   // seconds of flight the trail spans, its core's width
function drawLobTracers() {
  for (const L of lobsV.values()) {
    if (L.fa) continue;
    const p = (now - L.t0) / L.dur;
    if (p <= 0 || p >= 1) continue;
    const span = (L.shell ? LOB_TRACER.shell : LOB_TRACER.mortar) / L.dur, N = 8, pts = [];
    for (let i = N; i >= 0; i--) {
      const q = p - span * i / N;
      if (q < 0) continue;
      const a = lobAt(L, q);
      if (L.shell && !(a.q > 0)) continue;
      pts.push([a.x, a.y - a.h]);
    }
    if (pts.length < 2) continue;
    {   // it ends at the round's tail, not over the round itself
      const h = pts[pts.length - 1], g = pts[pts.length - 2], d = Math.hypot(h[0] - g[0], h[1] - g[1]), back = L.rocket ? 22 : L.shell ? 7 : 6;   // (a rocket's: behind its flame)
      if (d > 0) { const f = Math.min(back, d * 0.9) / d; h[0] -= (h[0] - g[0]) * f; h[1] -= (h[1] - g[1]) * f; }
    }
    const [hx, hy] = pts[pts.length - 1], [tx, ty] = pts[0];
    if (!inView(hx, hy, 160)) continue;
    const su = L.team === 'allies', w = LOB_TRACER.width;
    const path = from => { ctx.beginPath(); ctx.moveTo(pts[from][0], pts[from][1]); for (let i = from + 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); };
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const grad = ctx.createLinearGradient(tx, ty, hx, hy);
    grad.addColorStop(0, su ? 'rgba(240,50,25,0)' : 'rgba(255,160,40,0)');
    grad.addColorStop(1, su ? 'rgba(240,60,30,0.7)' : 'rgba(255,165,45,0.7)');
    ctx.strokeStyle = grad; ctx.lineWidth = w * 3; path(0); ctx.stroke();
    const mid = Math.floor(pts.length / 2), [mx, my] = pts[mid];
    const core = ctx.createLinearGradient(mx, my, hx, hy);
    core.addColorStop(0, su ? 'rgba(255,150,120,0)' : 'rgba(255,245,200,0)');
    core.addColorStop(1, su ? '#ffd0bc' : '#fffbe6');
    ctx.strokeStyle = core; ctx.lineWidth = w; path(mid); ctx.stroke();
    ctx.restore();
  }
}
// a rocket coming in (a Katyusha's: round 'rocket'; a: where it is, b: a moment later): a long finned body, its
// motor's flame and a trail of smoke behind it, and its shadow on the ground
function drawRocketIn(a, b, body) {   // body: only the rocket and its flame (no shadow, no smoke)
  if (!inView(a.x, a.y - a.h, 220) && !inView(a.x, a.y, 220)) return;
  const ang = Math.atan2((b.y - b.h) - (a.y - a.h), b.x - a.x), x = a.x, y = a.y - a.h;
  ctx.save();
  if (!body) {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(a.x, a.y, 9, 2.5, Math.atan2(b.y - a.y, b.x - a.x), 0, TAU); ctx.fill();
  }
  ctx.translate(x, y); ctx.rotate(ang);
  if (!body) {
    const g = ctx.createLinearGradient(-150, 0, -10, 0);   // the smoke trail
    g.addColorStop(0, 'rgba(200,195,185,0)'); g.addColorStop(1, 'rgba(200,195,185,0.55)');
    ctx.strokeStyle = g; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-150, 0); ctx.lineTo(-10, 0); ctx.stroke();
  }
  const fl = 8 + Math.random() * 5;   // the motor's flame
  ctx.fillStyle = 'rgba(255,200,90,0.95)';
  ctx.beginPath(); ctx.moveTo(-9, -2.2); ctx.lineTo(-9 - fl, 0); ctx.lineTo(-9, 2.2); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5a5e4a'; ctx.strokeStyle = '#151511'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(12, 0); ctx.quadraticCurveTo(9, -2.6, 6, -2.6); ctx.lineTo(-9, -2.6); ctx.lineTo(-9, 2.6); ctx.lineTo(6, 2.6); ctx.quadraticCurveTo(9, 2.6, 12, 0);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#3a3c30'; ctx.fillRect(-10, -4.5, 4, 9);   // the fins
  ctx.restore();
}
// an artillery shell in flight (a: where it is, b: a moment later): a pointed shell with a copper band and a faint
// streak of hot air behind it, and its shadow racing along the ground
function drawArtyShell(a, b, noShadow) {
  if (!inView(a.x, a.y - a.h, 140) && !inView(a.x, a.y, 140)) return;
  const ang = Math.atan2((b.y - b.h) - (a.y - a.h), b.x - a.x), x = a.x, y = a.y - a.h;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  if (!noShadow) { ctx.beginPath(); ctx.ellipse(a.x, a.y, 7, 2.5, Math.atan2(b.y - a.y, b.x - a.x), 0, TAU); ctx.fill(); }
  ctx.translate(x, y); ctx.rotate(ang);
  const g = ctx.createLinearGradient(-70, 0, -6, 0);
  g.addColorStop(0, 'rgba(230,220,200,0)'); g.addColorStop(1, 'rgba(230,220,200,0.45)');
  ctx.strokeStyle = g; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-70, 0); ctx.lineTo(-6, 0); ctx.stroke();
  ctx.fillStyle = '#4a4d3c'; ctx.strokeStyle = '#151511'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(9, 0); ctx.quadraticCurveTo(5, -3, 1, -3); ctx.lineTo(-7, -3); ctx.lineTo(-7, 3); ctx.lineTo(1, 3); ctx.quadraticCurveTo(5, 3, 9, 0);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#b87333'; ctx.fillRect(-5.5, -3, 1.6, 6);   // the driving band
  ctx.restore();
}
// a mortar: sandbags all round, the baseplate, the bipod and the tube, pointing where it last fired
function drawMortar(o, E, c, r, fr, building) {
  c.fillStyle = '#a89a72'; c.strokeStyle = '#6d6247'; c.lineWidth = 1.5;
  for (let i = 0; i < 12; i++) {
    c.save(); c.rotate(i / 12 * TAU); c.translate(r * 1.3, 0);
    c.beginPath(); c.ellipse(0, 0, r * 0.18, r * 0.32, 0, 0, TAU); c.fill(); c.stroke(); c.restore();
  }
  c.save(); c.rotate(o.gunA);
  c.fillStyle = '#3a3b35'; c.strokeStyle = '#161612'; c.lineWidth = 1.5;
  c.beginPath(); c.arc(-r * 0.35, 0, r * 0.45, 0, TAU); c.fill(); c.stroke();   // baseplate
  c.strokeStyle = '#2b2c28'; c.lineWidth = Math.max(1.5, r * 0.1); c.lineCap = 'round';
  c.beginPath(); c.moveTo(r * 0.45, 0); c.lineTo(r * 0.75, -r * 0.45); c.moveTo(r * 0.45, 0); c.lineTo(r * 0.75, r * 0.45); c.stroke();   // bipod
  c.lineCap = 'butt';
  const T = TEAMS[E.faction] || TEAMS.x;
  c.fillStyle = T.barrel || '#4a4b44'; c.strokeStyle = '#161612'; c.lineWidth = 1.5;
  c.fillRect(-r * 0.35, -r * 0.15, r * 1.15, r * 0.3); c.strokeRect(-r * 0.35, -r * 0.15, r * 1.15, r * 0.3);   // the tube
  c.fillStyle = '#111'; c.beginPath(); c.arc(r * 0.8, 0, r * 0.11, 0, TAU); c.fill();   // its mouth
  c.restore();
  if (o.ghost && !o.thumb) {   // placing it: the ring too close to it to hit
    c.strokeStyle = 'rgba(255,120,90,0.4)'; c.lineWidth = 2; c.setLineDash([8, 10]);
    c.beginPath(); c.arc(0, 0, E.minRange, 0, TAU); c.stroke(); c.setLineDash([]);
  }
}
// an anti-tank gun built by a support truck: sandbags round its front, split trails and wheels (fixed the way it
// was set down), the shield and barrel on top (traversing). Being built: faint, with a progress ring. Your own
// side's guns show the edges of their arc of fire.
function drawEmplacement(o) {
  const c = ctx, E = OB[o.type].E, T = TEAMS[E.faction] || TEAMS.x, r = o.r, building = o.grow < 1;
  const fr = o.team && you && o.team === you.team, A0 = c.globalAlpha;   // A0: the build preview draws it see-through
  c.save(); c.translate(o.x, o.y);
  if (building) c.globalAlpha = A0 * (0.35 + 0.35 * o.grow);
  c.lineJoin = 'round';
  if (E.kind === 'mortar') {
    drawMortar(o, E, c, r, fr, building);
  } else {
  c.save(); c.rotate(o.a);
  if (fr && !building && !o.thumb) {   // arc of fire
    c.strokeStyle = 'rgba(230,225,200,0.22)'; c.lineWidth = 2; c.setLineDash([8, 10]);
    c.beginPath();
    for (const sd of [-1, 1]) { c.moveTo(Math.cos(E.arc * sd) * r * 1.8, Math.sin(E.arc * sd) * r * 1.8); c.lineTo(Math.cos(E.arc * sd) * r * 7, Math.sin(E.arc * sd) * r * 7); }
    c.stroke(); c.setLineDash([]);
  }
  // sandbags: a crescent of bags across the front
  c.fillStyle = '#a89a72'; c.strokeStyle = '#6d6247'; c.lineWidth = 1.5;
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = -E.arc - 0.35 + (i / (n - 1)) * (E.arc + 0.35) * 2;
    c.save(); c.rotate(a); c.translate(r * 1.35, 0);
    c.beginPath(); c.ellipse(0, 0, r * 0.2, r * 0.36, 0, 0, TAU); c.fill(); c.stroke(); c.restore();
  }
  // split trails, back from the axle, and the wheels
  c.strokeStyle = T.dark; c.lineWidth = Math.max(2, r * 0.16); c.lineCap = 'round';
  c.beginPath();
  for (const sd of [-1, 1]) { c.moveTo(0, sd * r * 0.15); c.lineTo(-r * 1.6, sd * r * 0.75); }
  c.stroke(); c.lineCap = 'butt';
  for (const sd of [-1, 1]) drawWheel(c, -r * 0.05, sd * r * 0.62, r * 0.55, r * 0.22);
  c.restore();
  // shield and barrel
  c.save(); c.rotate(o.gunA);
  const bl = E.barrel[0] * r, bw = E.barrel[1] * r, sw = E.shield * r / 2;
  c.fillStyle = '#2b2c28'; c.strokeStyle = '#151512'; c.lineWidth = 1.5;
  c.fillRect(0, -bw / 2, bl, bw); c.strokeRect(0, -bw / 2, bl, bw);
  if (E.calMm >= 75) { c.fillRect(bl - bw * 1.2, -bw * 0.85, bw * 1.2, bw * 1.7); }   // muzzle brake
  c.fillStyle = T.body; c.strokeStyle = T.dark; c.lineWidth = 2.5;
  polyPath(c, [r * 0.28, -sw, r * 0.42, -sw * 0.35, r * 0.42, sw * 0.35, r * 0.28, sw, r * 0.12, sw, r * 0.25, 0, r * 0.12, -sw]);
  c.fill(); c.stroke();
  c.fillStyle = T.top; c.beginPath(); c.arc(0, 0, r * 0.26, 0, TAU); c.fill(); c.stroke();
  c.restore();
  }   // (not a mortar)
  c.globalAlpha = A0;
  if (building) {   // build progress
    c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 5; c.beginPath(); c.arc(0, 0, r * 2, 0, TAU); c.stroke();
    c.strokeStyle = '#e6c86a'; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, r * 2, -Math.PI / 2, -Math.PI / 2 + TAU * o.grow); c.stroke();
  }
  c.restore();
  if (!building && !o.ghost && o.hp < 0.999) hpBar(o.x, o.y + r * 1.9, r * 2.4, o.hp, !you || fr ? '#86c25a' : '#d6553f');
}
function hpBar(x, y, w, f, color) {
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  rrect(ctx, x - w / 2 - 2, y - 4, w + 4, 8, 4); ctx.fill();
  ctx.fillStyle = color;
  rrect(ctx, x - w / 2, y - 2, Math.max(4, w * clamp(f, 0, 1)), 4, 2); ctx.fill();
}

function drawObstacle(o) {
  if (OB[o.type] && OB[o.type].E) { drawEmplacement(o); return; }
  if (OB[o.type] && OB[o.type].W) { drawWork(o); return; }
  const c = ctx;
  const s = o.grow < 1 ? 0.4 + 0.6 * o.grow : 1;
  const fl = (o.flash || 0) * 0.5, r = o.r;
  c.save();
  c.translate(o.x, o.y);
  c.rotate(o.a);
  c.scale(s, s);
  c.lineWidth = 3; c.lineJoin = 'round';
  if (o.type === 'crate') {
    const h = r * 0.82;
    c.fillStyle = mix('#b38a4c', '#ffffff', fl); c.strokeStyle = '#6e4f24';
    c.beginPath(); c.rect(-h, -h, h * 2, h * 2); c.fill(); c.stroke();
    c.lineWidth = 2.5;
    c.beginPath(); c.rect(-h * 0.7, -h * 0.7, h * 1.4, h * 1.4); c.stroke();
    c.beginPath(); c.moveTo(-h * 0.7, -h * 0.7); c.lineTo(h * 0.7, h * 0.7); c.stroke();
  } else if (o.type === 'drum') {
    c.fillStyle = mix('#a3402f', '#ffffff', fl); c.strokeStyle = '#5c1f15';
    c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill(); c.stroke();
    c.lineWidth = 2; c.strokeStyle = 'rgba(0,0,0,0.3)';
    c.beginPath(); c.arc(0, 0, r * 0.68, 0, TAU); c.stroke();
    c.fillStyle = '#3a2a22'; c.beginPath(); c.arc(r * 0.35, -r * 0.3, r * 0.17, 0, TAU); c.fill();
  } else if (o.type === 'depot') {
    c.fillStyle = mix('#c9b886', '#ffffff', fl); c.strokeStyle = '#86774c'; c.lineWidth = 4;
    ngon(c, 6, r, 0); c.fill(); c.stroke();
    c.lineWidth = 2; c.strokeStyle = 'rgba(100,85,50,0.6)';
    for (let i = 0; i < 6; i++) {
      const a0 = i * TAU / 6, a1 = (i + 1) * TAU / 6;
      for (let k = 1; k < 3; k++) {
        const t = k / 3;
        const px = lerp(Math.cos(a0) * r, Math.cos(a1) * r, t), py = lerp(Math.sin(a0) * r, Math.sin(a1) * r, t);
        c.beginPath(); c.moveTo(px, py); c.lineTo(px * 0.72, py * 0.72); c.stroke();
      }
    }
    c.fillStyle = '#8d7a52'; ngon(c, 6, r * 0.66, 0); c.fill();
    c.fillStyle = mix('#5e6b3a', '#ffffff', fl); c.strokeStyle = '#2f3a1a'; c.lineWidth = 2;
    for (const [dx, dy] of [[-0.25, -0.2], [0.2, -0.22], [-0.02, 0.24]]) {
      c.beginPath(); c.rect(dx * r - r * 0.17, dy * r - r * 0.12, r * 0.34, r * 0.24); c.fill(); c.stroke();
    }
  } else if (o.type === 'bunker') {
    c.fillStyle = mix('#9b998f', '#ffffff', fl); c.strokeStyle = '#5c5a53'; c.lineWidth = 5;
    ngon(c, 8, r, Math.PI / 8); c.fill(); c.stroke();
    c.fillStyle = 'rgba(0,0,0,0.12)'; ngon(c, 8, r * 0.75, Math.PI / 8); c.fill();
    c.restore();
    c.save(); c.translate(o.x, o.y); c.scale(s, s); c.rotate(o.gunA);
    c.fillStyle = '#4e4d47'; c.strokeStyle = '#2b2a26'; c.lineWidth = 4;
    c.beginPath(); c.rect(0, -r * 0.13, r * 1.2, r * 0.26); c.fill(); c.stroke();
    c.fillStyle = mix('#85837a', '#ffffff', fl);
    c.beginPath(); c.arc(0, 0, r * 0.45, 0, TAU); c.fill(); c.stroke();
    c.fillStyle = '#222'; c.fillRect(r * 0.15, -r * 0.24, r * 0.12, r * 0.48);
  }
  c.restore();
  if (o.hp < 0.999) hpBar(o.x, o.y + o.r * s + 10, o.r * 1.6, o.hp, '#86c25a');
}

// your own shell or rocket: an extra cyan streak, longer than any side's tracer, so you can follow it
// tracer length, never longer than the round has travelled (so it grows out of the muzzle)
const trailLen = (b, len) => Math.min(len, b.trav === undefined ? len : b.trav);
// (When the time of day or weather darkens the ground, every round is drawn over it, in renderWorldUI.)
function drawOwnTracer(b, len, w) {
  len = trailLen(b, len);
  if (len < 1) return;
  const ca = Math.cos(b.a), sa = Math.sin(b.a), tx = b.x - ca * len, ty = b.y - sa * len;
  const g = ctx.createLinearGradient(tx, ty, b.x, b.y);
  g.addColorStop(0, 'rgba(120,230,255,0)'); g.addColorStop(1, 'rgba(170,242,255,0.95)');
  ctx.lineCap = 'round'; ctx.strokeStyle = g; ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(b.x, b.y); ctx.stroke();
  ctx.lineCap = 'butt';
}
// A rocket in flight, nose along +x. Two kinds, told apart by size: a rack's rocket (slim body, pointed ogive
// nose, four tail fins, one exhaust) and a heavy rocket-mortar round (the Sturmtiger's 380mm: a fat, short,
// round-nosed shell with no fins, spun by a ring of angled nozzles round its base, so its exhaust is several
// jets splayed out behind it). Bodies are shaded as cylinders; a band in the side's colour behind the nose.
function drawRocket(b, T) {
  const r = b.r, heavy = r >= 7, fl = 0.8 + 0.4 * Math.random();
  const hw = heavy ? r * 0.95 : r * 0.6;                    // body half-width
  const nose = heavy ? r * 1.4 : r * 1.9, tail = heavy ? -r * 1.6 : -r * 2.6;
  ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a);
  // exhaust: a soft glow, then flame (orange outside, white-hot inside)
  const jet = (ang, len, w) => {
    ctx.save(); ctx.translate(tail, 0); ctx.rotate(ang);
    const fg = ctx.createLinearGradient(0, 0, -len, 0);
    fg.addColorStop(0, 'rgba(255,200,90,0.95)'); fg.addColorStop(0.5, 'rgba(255,120,30,0.6)'); fg.addColorStop(1, 'rgba(255,80,20,0)');
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.moveTo(0, -w); ctx.quadraticCurveTo(-len * 0.4, -w * 1.25, -len, 0); ctx.quadraticCurveTo(-len * 0.4, w * 1.25, 0, w); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,252,230,0.95)';
    ctx.beginPath(); ctx.moveTo(0, -w * 0.45); ctx.quadraticCurveTo(-len * 0.2, 0, 0, w * 0.45); ctx.lineTo(-len * 0.38, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  };
  const glow = ctx.createRadialGradient(tail, 0, 0, tail, 0, r * (heavy ? 4.5 : 3.2));
  glow.addColorStop(0, 'rgba(255,180,80,0.45)'); glow.addColorStop(1, 'rgba(255,140,40,0)');
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(tail, 0, r * (heavy ? 4.5 : 3.2), 0, TAU); ctx.fill();
  if (heavy) for (const ang of [-0.5, -0.17, 0.17, 0.5]) jet(ang + (Math.random() - 0.5) * 0.06, r * 2.6 * fl, r * 0.28);
  else jet(0, r * 3.4 * fl, hw * 0.75);
  // tail fins (rack rockets): one above, one below, a stub of the side pair seen edge-on
  if (!heavy) {
    ctx.fillStyle = '#3f3e38'; ctx.strokeStyle = '#1e1d1a'; ctx.lineWidth = 1;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(tail + r * 1.1, s * hw); ctx.lineTo(tail - r * 0.15, s * hw * 2.1); ctx.lineTo(tail, s * hw * 0.9); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.fillRect(tail, -r * 0.08, r * 1.0, r * 0.16);
  }
  // body: a cylinder (dark at the edges, a highlight along the top), ending in its nose
  const bg = ctx.createLinearGradient(0, -hw, 0, hw);
  bg.addColorStop(0, '#2c2b27'); bg.addColorStop(0.3, heavy ? '#8a8676' : '#7c7a6e'); bg.addColorStop(0.45, heavy ? '#a9a593' : '#9a978a'); bg.addColorStop(1, '#25241f');
  ctx.fillStyle = bg; ctx.strokeStyle = '#1b1a17'; ctx.lineWidth = Math.max(1, r * 0.12);
  const shoulder = heavy ? nose - r * 0.9 : nose - r * 1.5;
  ctx.beginPath();
  ctx.moveTo(tail, -hw); ctx.lineTo(shoulder, -hw);
  if (heavy) ctx.bezierCurveTo(shoulder + r * 0.6, -hw, nose, -hw * 0.55, nose, 0), ctx.bezierCurveTo(nose, hw * 0.55, shoulder + r * 0.6, hw, shoulder, hw);
  else ctx.quadraticCurveTo(shoulder + r * 1.1, -hw * 0.85, nose, 0), ctx.quadraticCurveTo(shoulder + r * 1.1, hw * 0.85, shoulder, hw);
  ctx.lineTo(tail, hw); ctx.closePath(); ctx.fill(); ctx.stroke();
  // the side's colour band behind the nose, and (heavy) the nozzle ring at the base
  ctx.fillStyle = T.bullet; ctx.globalAlpha = 0.9;
  ctx.fillRect(shoulder - r * (heavy ? 0.45 : 0.4), -hw + 0.5, r * (heavy ? 0.3 : 0.25), hw * 2 - 1);
  ctx.globalAlpha = 1;
  if (heavy) {
    ctx.fillStyle = '#1f1e1b'; ctx.fillRect(tail - r * 0.12, -hw * 0.92, r * 0.32, hw * 1.84);
    ctx.fillStyle = '#4a4840';
    for (const y of [-0.6, -0.2, 0.2, 0.6]) ctx.fillRect(tail - r * 0.18, y * hw - r * 0.08, r * 0.14, r * 0.16);
  }
  ctx.restore();
}
function drawBullet(b) {
  const T = TEAMS[b.team] || TEAMS.x;
  if (b.kind === 'rocket') {
    if (b.mine) drawOwnTracer(b, 160 + b.r * 18, Math.max(1.5, b.r * 0.6));
    drawRocket(b, T);
    return;
  }
  if (b.kind === 'mg') {
    // MG tracers are always smaller than any shell's (the smallest shell trail is ~97 px long, its glow ~8 px wide).
    // Heavy MG (12.7mm; the server sends its rounds bigger): longer and thicker than a rifle-calibre one, with a
    // white-hot core and a small bright slug at its head. Rifle-calibre: a short, thin streak.
    const ca = Math.cos(b.a), sa = Math.sin(b.a), heavy = b.r >= 4, al = b.team === 'allies';
    const len = trailLen(b, heavy ? 42 : 24);
    if (len < 1) return;
    ctx.lineCap = 'round';
    ctx.strokeStyle = al ? 'rgba(255,80,50,0.32)' : 'rgba(255,195,80,0.32)'; ctx.lineWidth = heavy ? 5 : 3.2;
    ctx.beginPath(); ctx.moveTo(b.x - ca * len, b.y - sa * len); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.strokeStyle = al ? '#ffa48a' : '#ffe6a0'; ctx.lineWidth = heavy ? 2 : 1.2;
    ctx.beginPath(); ctx.moveTo(b.x - ca * len * (heavy ? 0.85 : 0.7), b.y - sa * len * (heavy ? 0.85 : 0.7)); ctx.lineTo(b.x, b.y); ctx.stroke();
    if (heavy) {
      ctx.strokeStyle = '#fffaf0'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(b.x - ca * len * 0.45, b.y - sa * len * 0.45); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.fillStyle = '#fffdf4';
      ctx.beginPath(); ctx.ellipse(b.x + ca * 0.6, b.y + sa * 0.6, 2.4, 1.1, b.a, 0, TAU); ctx.fill();
    }
    ctx.lineCap = 'butt';
    return;
  }
  // tank shell: a long, fading tracer trail (red for Soviet rounds, white-yellow for German), a hot
  // glowing core and the projectile itself at the head
  const ca = Math.cos(b.a), sa = Math.sin(b.a), full = 70 + b.r * 9, len = Math.max(0.5, trailLen(b, full)), w = Math.max(2.2, b.r * 0.9);
  const su = b.team === 'allies', tx = b.x - ca * len, ty = b.y - sa * len;
  const grad = ctx.createLinearGradient(tx, ty, b.x, b.y);
  grad.addColorStop(0, su ? 'rgba(240,50,25,0)' : 'rgba(255,160,40,0)');
  grad.addColorStop(1, su ? 'rgba(240,60,30,0.7)' : 'rgba(255,165,45,0.7)');
  ctx.lineCap = 'round';
  ctx.strokeStyle = grad; ctx.lineWidth = w * 3;
  ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(b.x, b.y); ctx.stroke();
  const core = ctx.createLinearGradient(b.x - ca * len * 0.55, b.y - sa * len * 0.55, b.x, b.y);
  core.addColorStop(0, su ? 'rgba(255,150,120,0)' : 'rgba(255,245,200,0)');
  core.addColorStop(1, su ? '#ffd0bc' : '#fffbe6');
  ctx.strokeStyle = core; ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(b.x - ca * len * 0.55, b.y - sa * len * 0.55); ctx.lineTo(b.x, b.y); ctx.stroke();
  ctx.lineCap = 'butt';
  if (b.mine) drawOwnTracer(b, full * 2.8, Math.max(1.5, w * 0.7));
  if (b.air) return;   // an aircraft's cannon round: just its tracer, no shell body
  ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a);
  ctx.fillStyle = '#3b3227';
  ctx.beginPath(); ctx.ellipse(0, 0, w * 1.6, w * 0.6, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = su ? '#ff8a5c' : '#ffe9a0';
  ctx.beginPath(); ctx.arc(-w * 1.2, 0, w * 0.55, 0, TAU); ctx.fill();
  ctx.restore();
}

// things that give off light: drawn over the time of day and weather (in renderWorldUI) when those darken the field
const LUMINOUS = { flash: 1, fire: 1, spark: 1 };
// layer: 'bottom' | 'top' | 'lit' (only the luminous ones, over the weather)
function drawParticles(layer) {
  const split = condDark();
  for (const p of particles) {
    if (layer === 'lit') { if (!LUMINOUS[p.type]) continue; }
    else {
      if (split && LUMINOUS[p.type]) continue;
      const isTop = p.type === 'smoke' || p.type === 'fire' || p.type === 'flash' || p.type === 'ring';
      if (isTop !== (layer === 'top')) continue;
    }
    if (!inView(p.x, p.y, p.size * 2)) continue;
    const t = p.life / p.max;
    switch (p.type) {
      case 'smoke':
        ctx.globalAlpha = 0.45 * t; ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.8 - t), 0, TAU); ctx.fill(); break;
      case 'fire':
        ctx.globalAlpha = Math.min(1, t * 1.5); ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.4 + t * 0.6), 0, TAU); ctx.fill(); break;
      case 'flash':
        ctx.globalAlpha = t; ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.2 - t * 0.4), 0, TAU); ctx.fill(); break;
      case 'ring':
        ctx.globalAlpha = t * 0.7; ctx.strokeStyle = p.color; ctx.lineWidth = 4 * t + 1;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.1 - t), 0, TAU); ctx.stroke(); break;
      case 'spark':
        ctx.globalAlpha = t; ctx.strokeStyle = p.color; ctx.lineWidth = p.size;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); ctx.stroke(); break;
      case 'debris':
        ctx.globalAlpha = Math.min(1, t * 2); ctx.fillStyle = p.color;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size); ctx.restore(); break;
    }
  }
  ctx.globalAlpha = 1;
}

function drawTankWorld(t) {
  const st = t.st;
  ctx.save();
  ctx.translate(t.x, t.y);
  if (t.inv) ctx.globalAlpha = 0.55 + 0.3 * Math.sin(now * 14);
  drawTankModel(ctx, t.cls, t.team, t.r, t.hullA, t.turA, st ? st.recoil : null, st ? st.phase : 0, st ? st.flash : 0, t.mgRel, t.gunRel);
  ctx.restore();
  ctx.globalAlpha = 1;
}

function drawLabels(t) {
  const isMe = you && t.id === you.id;
  if (isMe && armorView && state === 'play') return;   // the x-ray labels the faces instead
  const ally = you && t.team === you.team;
  const y0 = t.y - t.r * 1.45 - 6;
  const tags = Z.RANGE && !isMe ? true : SET.nameTags === 'allies' ? !you || ally : SET.nameTags === 'self' && isMe;
  if (tags) {   // enemy crews stay anonymous
    const fs = Math.round(15 + t.r * 0.12);
    // you and your allies: the vehicle as a small subtitle under the name (the name moves up to make room)
    const sub = you && ally && t.cls && !(Z.RANGE && t.name === t.cls.name) ? t.cls.name : null, ss = Math.round(fs * 0.62);
    const y = sub ? y0 - ss - 1 : y0;
    if (sub) {
      ctx.font = `400 ${ss}px Oswald, Impact, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineJoin = 'round';
      ctx.strokeText(sub, t.x, y0);
      ctx.fillStyle = 'rgba(232,226,200,0.85)'; ctx.fillText(sub, t.x, y0);
    }
    ctx.font = `600 ${fs}px Oswald, Impact, sans-serif`;
    const tw = ctx.measureText(t.name).width;
    const tx = t.x + 9;   // shift right to make room for the insignia
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineJoin = 'round';
    ctx.strokeText(t.name, tx, y);
    ctx.fillStyle = isMe ? '#ffffff' : !you ? '#f0ead2' : isMate(t) ? PLATOON_COL : '#e6f2d8';   // your platoon stands out
    ctx.fillText(t.name, tx, y);
    if (ally && platoon && platoon[2] === t.id) drawStar(ctx, tx + tw / 2 + 10, y - fs * 0.5, fs * 0.42, '#f0d078');   // its leader
    drawInsignia(ctx, t.cls.faction, t.rank, tx - tw / 2 - 10, y - fs * 0.5, fs * 1.05);
  }
  if (t.hp < 0.999 || isMe) hpBar(t.x, t.y + t.r * 1.3 + 8, t.r * 2.2, t.hp, !you || ally ? '#86c25a' : '#d6553f');
}

// your side's built anti-tank guns: "Anti-Tank Gun (builder)" over the gun type, under the same Name tags setting as vehicles (Only me: just
// your own guns). Enemy guns stay unlabelled.
function drawGunLabel(o) {
  const E = OB[o.type] && OB[o.type].E;
  if (!E || !you || o.team !== you.team || o.grow < 1) return;
  const mine = o.ownerId === you.id;
  if (SET.nameTags === 'off' || (SET.nameTags === 'self' && !mine)) return;
  // laid out like a vehicle's tag: the name line above, the gun type as a small subtitle under it
  const fs = 14, ss = Math.round(fs * 0.62), y0 = o.y - o.r * 1.6 - 4, y = y0 - ss - 1;
  ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.lineJoin = 'round';
  ctx.font = `400 ${ss}px Oswald, Impact, sans-serif`;
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.strokeText(E.name, o.x, y0);
  ctx.fillStyle = 'rgba(232,226,200,0.85)'; ctx.fillText(E.name, o.x, y0);
  const txt = `${E.kind === 'mortar' ? 'Mortar' : 'Anti-Tank Gun'} (${o.owner})`;
  ctx.font = `600 ${fs}px Oswald, Impact, sans-serif`;
  ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.strokeText(txt, o.x, y);
  ctx.fillStyle = mine ? '#ffffff' : '#e6f2d8'; ctx.fillText(txt, o.x, y);
}

function updateCamera(dt) {
  if (state === 'dead' && dmap.open) {
    // whole battlefield; or swooping down onto the chosen point (centred in the space left of the
    // vehicle panel on the right)
    let tx = CENTER, ty = CENTER, ts = Math.min(W / WORLD, (H - 170) / WORLD) * 0.94;
    ty -= 20 / ts;
    if (dmap.sel != null) {
      ts = Math.max(W, H * 16 / 9) / (VIEW_W * 1.1) * 0.8;
      tx = dmap.selX + deployPanelW() / 2 / ts; ty = dmap.selY;
    }
    const k = 1 - Math.exp(-dt * 4);
    cam.scale = Math.exp(Math.log(cam.scale) + (Math.log(ts) - Math.log(cam.scale)) * k);
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
    cam.shake = 0;
    if (dmap.stage === 'zoom' && Math.abs(Math.log(cam.scale / ts)) < 0.12 && Math.hypot(tx - cam.x, ty - cam.y) * cam.scale < 40) showDeployPanel();
    return;
  }
  let tx = cam.x, ty = cam.y, fov = 1.1, rate = 1.5;
  const me = myTank();
  if (you) {
    fov = you.fov;
    if (me) {
      tx = me.x; ty = me.y; rate = 12;
      if (view2.sight) {
        // push the cursor to the screen edge to pan the sight
        const ex = (mouse.x - W / 2) / (W / 2), ey = (mouse.y - H / 2) / (H / 2);
        const pan = 700 / view2.sightZoom * dt, edge = v => (Math.abs(v) > 0.82 ? Math.sign(v) * (Math.abs(v) - 0.82) / 0.18 : 0);
        view2.offX += edge(ex) * pan; view2.offY += edge(ey) * pan;
        const d = Math.hypot(view2.offX, view2.offY), lim = 1500;
        if (d > lim) { view2.offX *= lim / d; view2.offY *= lim / d; }
        tx += view2.offX; ty += view2.offY; rate = 14;
      }
    } else if (view2.sight) view2.sight = false;
  } else if (sp != null) {
    const f = vTanks.find(t => t.id === sp);
    if (f) { tx = f.x; ty = f.y; }
  }
  const k = 1 - Math.exp(-dt * rate);
  cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
  const zoom = view2.sight ? view2.sightZoom : state === 'play' ? (armorView ? Math.max(view2.zoom, SET.xrayZoom) : view2.zoom) : 1;   // F leans in on your tank
  const target = Math.max(W, H * 16 / 9) / (VIEW_W * fov) * zoom;
  cam.scale += (target - cam.scale) * (1 - Math.exp(-dt * (view2.sight ? 9 : 5)));
  cam.shake = SET.shake ? Math.max(0, cam.shake - dt * 30) : 0;
}

// gunner's sight: dark scope vignette and a German-style triangle reticle at the cursor
function drawSightOverlay() {
  const R = Math.min(W, H) * 0.47, cx = W / 2, cy = H / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(8,8,6,0.82)';
  ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(cx, cy, R, 0, TAU, true); ctx.fill();
  const g = ctx.createRadialGradient(cx, cy, R * 0.75, cx, cy, R);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(20,20,15,0.9)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
  // reticle: big aiming triangle on the cursor, smaller ones either side, fine horizontal bar
  const mx = mouse.x, my = mouse.y, s = 16;
  const tri = (x, y, h) => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - h * 0.55, y + h); ctx.lineTo(x + h * 0.55, y + h); ctx.closePath(); ctx.fill(); };
  ctx.fillStyle = 'rgba(15,15,12,0.92)';
  tri(mx, my, s * 1.6);
  for (const k of [1, 2, 3]) { tri(mx - k * s * 2.6, my, s * 0.8); tri(mx + k * s * 2.6, my, s * 0.8); }
  ctx.strokeStyle = 'rgba(15,15,12,0.85)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(mx - s * 10, my + s * 0.8); ctx.lineTo(mx - s * 1.3, my + s * 0.8);
  ctx.moveTo(mx + s * 1.3, my + s * 0.8); ctx.lineTo(mx + s * 10, my + s * 0.8); ctx.stroke();
  ctx.restore();
  hudText(`×${view2.sightZoom.toFixed(1)}`, cx + R * 0.62, cy + R * 0.72, 18, '#e8e0c0');
  hudText('SHIFT — leave sight · WHEEL — magnification', cx, cy + R + 22 > H - 120 ? 96 : cy + R + 22, 12, '#b9b195', 'center', 400);
}

function render() {
  const sc = cam.scale;
  const shx = cam.shake ? rand(-cam.shake, cam.shake) * 0.5 : 0, shy = cam.shake ? rand(-cam.shake, cam.shake) * 0.5 : 0;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#857d52';
  ctx.fillRect(0, 0, W, H);
  const worldT = [DPR * sc, 0, 0, DPR * sc, DPR * (W / 2 - cam.x * sc + shx), DPR * (H / 2 - cam.y * sc + shy)];
  ctx.setTransform(...worldT);
  view = { x0: cam.x - W / 2 / sc, x1: cam.x + W / 2 / sc, y0: cam.y - H / 2 / sc, y1: cam.y + H / 2 / sc };
  // battle map: fully drawn when zoomed out, fading away as the camera swoops in on a point
  const mapA = state === 'dead' && dmap.open ? clamp((0.5 - sc) / 0.2, 0, 1) : 0;
  if (mapA < 1) renderWorld();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawConditions(1 - mapA);   // time of day and weather over the world, under the HUD
  if (mapA < 1) { ctx.setTransform(...worldT); renderWorldUI(); ctx.setTransform(DPR, 0, 0, DPR, 0, 0); }
  if (mapA > 0) drawDeployMap(mapA);
  if (state === 'dead' && dmap.open && dmap.stage === 'pick') drawDeployButton();
  if (view2.sight && state === 'play') drawSightOverlay();
  // choosing a side: just the battle behind the menu, and the front line on the right
  if (!ui.menu.classList.contains('hidden')) { if (connected && !Z.RANGE) drawFrontLine(); return; }
  if (opView) { drawOperationLine(); return; }   // ~ held: in place of the HUD
  // between battles the end screen replaces the whole HUD (minimap, feed, crosshair...), like the intro does
  if (phase) drawEndScreen(you ? you.team : null);
  else { endScreen = null; drawHUD(); }
  drawPromo();
  drawMedalCard();
  drawIntro();
  drawBoard();
}
function renderWorld() {
  trimScenery();
  drawScenery('ground');
  drawRears(ctx);
  drawPoints();
  drawMarks();
  drawWrecks();
  drawScenery('buildings');
  drawParticles('bottom');
  for (const o of vObs) if (inView(o.x, o.y, o.r * 1.5)) drawObstacle(o);
  drawBombsDown();
  if (!condDark()) for (const b of vBullets) if (inView(b.x, b.y, 30)) drawBullet(b);   // else over the weather
  for (const t of vTanks) if (inView(t.x, t.y, t.r * 4)) drawTankWorld(t);
  drawScenery('overhead');   // bushes, hedges, trees and the woods' canopy
  drawParticles('top');
  drawLobMarks();   // over the vehicles and the trees, so a warning is never hidden
  if (!condDark()) drawLobTracers();   // else over the weather
  drawLobs();
  drawStrafes();
  drawPlanes();
  drawRadars(ctx);
  drawPointFlags();   // over everything
}
// drawn over the time of day and weather so it always reads the same, when those darken the field: rounds and
// their tracers, muzzle flashes, fire and sparks (they give off light), and zone rings; and always the x-ray, nametags and health bars, floating text
function renderWorldUI() {
  if (condDark()) {   // rounds, tracers, muzzle flashes, fire and sparks shine through the dark and the weather
    for (const b of vBullets) if (inView(b.x, b.y, 30)) drawBullet(b);
    drawLobTracers();
    drawLobs(true);   // the shells and bombs back over their tracers
    drawParticles('lit');
    ctx.globalAlpha = 1;
  }
  drawFlares();   // over the dark: they're what lights it
  if (condDark()) CAP_POINTS.forEach((p, i) => { if (inView(p.x, p.y, p.r + 120) && !pointClosed(i)) drawPointRing(p, i); });
  xrayA = clamp(xrayA + ((armorView && state === 'play' && !escOpen()) ? 1 : -1) * 0.12, 0, 1);   // ~150 ms in, ~150 ms out
  if (xrayA > 0 && you && state === 'play') drawArmorXray();
  // enemies' labels fade with them into the dark beyond your sight, so a health bar can't give one away
  for (const t of vTanks) {
    if (!inView(t.x, t.y, t.r * 4)) continue;
    ctx.globalAlpha = you && t.team !== you.team && !t.lights ? condVisibility(t.x, t.y) : 1;
    if (ctx.globalAlpha > 0.02) drawLabels(t);
  }
  ctx.globalAlpha = 1;
  for (const o of vObs) if (o.owner && inView(o.x, o.y, o.r * 4)) drawGunLabel(o);
  drawBuildGhost();
  drawCommandWorld();
  drawPlatoonWorld();

  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  for (const tx of SET.floatText ? texts : []) {
    const age = now - tx.t;
    ctx.globalAlpha = clamp(1.4 - age, 0, 1);
    ctx.font = `600 ${tx.size}px Oswald, Impact, sans-serif`;
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText(tx.text, tx.x, tx.y - age * 30);
    ctx.fillStyle = tx.color; ctx.fillText(tx.text, tx.x, tx.y - age * 30);
  }
  ctx.globalAlpha = 1;
}

// =====================================================================
// HUD
// =====================================================================
// Rank insignia, centred on (x, y), about s pixels tall. German: shoulder straps (Panzer pink piping;
// NCO braid, officers' silver cord, gold pips) and sleeve chevrons for the lowest ranks. Soviet: 1943
// pogony with crimson stripes and gold stars.
function drawInsignia(c, team, rank, x, y, s) {
  if (rank == null || rank < 0) return;
  const w = s * 0.46, h = s, x0 = x - w / 2, y0 = y - h / 2;
  c.save(); c.lineJoin = 'round'; c.lineCap = 'round';
  const pip = (px, py, r, col) => { c.fillStyle = col; c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 1; c.fillRect(px - r, py - r, r * 2, r * 2); c.strokeRect(px - r, py - r, r * 2, r * 2); };
  const star = (px, py, r) => {
    c.fillStyle = '#f2cf4a'; c.strokeStyle = 'rgba(0,0,0,0.55)'; c.lineWidth = 0.8; c.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; c.lineTo(px + Math.cos(a) * rr, py + Math.sin(a) * rr); }
    c.closePath(); c.fill(); c.stroke();
  };
  const strap = (fill, edge) => {
    c.fillStyle = fill; c.strokeStyle = edge; c.lineWidth = Math.max(1.5, s * 0.1);
    c.beginPath(); c.moveTo(x0, y0 + h); c.lineTo(x0, y0 + w * 0.5); c.lineTo(x, y0); c.lineTo(x0 + w, y0 + w * 0.5); c.lineTo(x0 + w, y0 + h); c.closePath();
    c.fill(); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.7)'; c.lineWidth = 1; c.stroke();
  };
  if (team === 'de') {
    if (rank <= 1) {        // Gefreiter / Obergefreiter: silver sleeve chevrons
      c.strokeStyle = 'rgba(0,0,0,0.75)'; c.lineWidth = s * 0.26;
      for (let k = 0; k <= rank; k++) { const yy = y - s * 0.2 + k * s * 0.3; c.beginPath(); c.moveTo(x - s * 0.32, yy - s * 0.2); c.lineTo(x, yy + s * 0.1); c.lineTo(x + s * 0.32, yy - s * 0.2); c.stroke(); }
      c.strokeStyle = '#d6d8d4'; c.lineWidth = s * 0.13;
      for (let k = 0; k <= rank; k++) { const yy = y - s * 0.2 + k * s * 0.3; c.beginPath(); c.moveTo(x - s * 0.32, yy - s * 0.2); c.lineTo(x, yy + s * 0.1); c.lineTo(x + s * 0.32, yy - s * 0.2); c.stroke(); }
    } else if (rank <= 3) { // Unteroffizier / Feldwebel: dark strap, pink piping, silver braid
      strap('#3e464a', '#e48aa6');
      c.strokeStyle = '#cfd2cc'; c.lineWidth = Math.max(1.2, s * 0.09);
      c.beginPath(); c.moveTo(x0 + s * 0.08, y0 + w * 0.55); c.lineTo(x0 + s * 0.08, y0 + h - s * 0.08); c.lineTo(x0 + w - s * 0.08, y0 + h - s * 0.08); c.lineTo(x0 + w - s * 0.08, y0 + w * 0.55); c.stroke();
      if (rank === 3) pip(x, y + s * 0.08, s * 0.07, '#cfd2cc');
    } else {                // officers: silver cord, gold pips
      strap('#b9bdb6', '#e48aa6');
      c.strokeStyle = 'rgba(80,80,80,0.6)'; c.lineWidth = 1; c.beginPath();
      for (let k = 0; k < 4; k++) { const yy = y0 + w * 0.6 + k * h * 0.17; c.moveTo(x0 + 1, yy); c.lineTo(x0 + w - 1, yy + h * 0.08); }
      c.stroke();
      if (rank >= 5) pip(x, y + s * 0.05, s * 0.075, '#e8c34a');
      if (rank >= 6) pip(x, y + s * 0.3, s * 0.075, '#e8c34a');
    }
  } else if (team === 'it' || team === 'us' || team === 'gb') {
    // chevrons (up for the US, down for the British and Italians) for NCOs; bars, pips or stars for officers
    const chev = (n, up, col, y1) => {
      for (const [lw, cc] of [[s * 0.24, 'rgba(0,0,0,0.75)'], [s * 0.12, col]]) {
        c.strokeStyle = cc; c.lineWidth = lw;
        for (let k = 0; k < n; k++) {
          const yy = y1 + k * s * 0.24, d = up ? -1 : 1;
          c.beginPath(); c.moveTo(x - s * 0.34, yy - d * s * 0.14); c.lineTo(x, yy + d * s * 0.14); c.lineTo(x + s * 0.34, yy - d * s * 0.14); c.stroke();
        }
      }
    };
    if (rank <= 3) {
      if (team === 'us') {
        chev(rank === 0 ? 1 : rank === 1 ? 2 : 3, true, '#c9c08a', y - s * 0.3);
        if (rank === 3) { c.strokeStyle = '#c9c08a'; c.lineWidth = s * 0.12; c.beginPath(); c.arc(x, y + s * 0.05, s * 0.36, 0.25 * Math.PI, 0.75 * Math.PI); c.stroke(); }
      } else if (team === 'gb') {
        chev(rank === 0 ? 1 : rank === 1 ? 2 : 3, false, '#e8e2c8', y - s * 0.18);
        if (rank === 3) { c.fillStyle = '#d9b24a'; c.beginPath(); c.arc(x, y - s * 0.42, s * 0.12, Math.PI, 0); c.lineTo(x + s * 0.12, y - s * 0.34); c.lineTo(x - s * 0.12, y - s * 0.34); c.closePath(); c.fill(); }
      } else {   // Italy: red chevrons for corporals, gold for sergeants
        chev(rank % 2 === 0 ? 1 : 2, false, rank <= 1 ? '#c0392b' : '#d9b24a', y - s * 0.12);
      }
    } else {
      strap(team === 'it' ? '#8a8a6a' : team === 'us' ? '#6b6a4a' : '#7b7650', team === 'it' ? '#5c5c44' : '#3f3e2c');
      const n = rank - 3;
      if (team === 'us') {     // gold bar, silver bar, two silver bars
        const col = rank === 4 ? '#d9b24a' : '#d4d6d2';
        for (let k = 0; k < (rank === 6 ? 2 : 1); k++) { c.fillStyle = col; c.fillRect(x - w * 0.18, y - s * 0.05 + k * s * 0.24, w * 0.36, s * 0.16); }
      } else {                 // British pips / Italian stars, one to three
        for (let k = 0; k < n; k++) {
          const py = y + s * 0.3 - k * s * 0.24;
          if (team === 'gb') { c.fillStyle = '#d9b24a'; c.beginPath(); c.moveTo(x, py - s * 0.09); c.lineTo(x + s * 0.09, py); c.lineTo(x, py + s * 0.09); c.lineTo(x - s * 0.09, py); c.closePath(); c.fill(); }
          else { c.fillStyle = '#d4d6d2'; c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? s * 0.04 : s * 0.1; c.lineTo(x + Math.cos(a) * rr, py + Math.sin(a) * rr); } c.closePath(); c.fill(); }
        }
      }
    }
  } else {
    strap('#8a8455', '#b5282c');
    c.strokeStyle = '#b5282c';
    if (rank <= 1) {        // junior sergeant / sergeant: 2 / 3 narrow transverse stripes
      c.lineWidth = Math.max(1.2, s * 0.08);
      for (let k = 0; k <= rank + 1; k++) { const yy = y + s * 0.05 + k * s * 0.13; c.beginPath(); c.moveTo(x0 + 1, yy); c.lineTo(x0 + w - 1, yy); c.stroke(); }
    } else if (rank <= 3) { // senior sergeant: one wide stripe; starshina: wide stripe + a long one
      c.lineWidth = s * 0.17; c.lineCap = 'butt';
      c.beginPath(); c.moveTo(x0 + 1, y + s * 0.18); c.lineTo(x0 + w - 1, y + s * 0.18); c.stroke();
      if (rank === 3) { c.lineWidth = s * 0.12; c.beginPath(); c.moveTo(x, y0 + w * 0.5); c.lineTo(x, y + s * 0.1); c.stroke(); }
    } else {                // officers: one crimson line, 2 / 3 / 4 stars
      c.lineWidth = Math.max(1, s * 0.06); c.lineCap = 'butt';
      c.beginPath(); c.moveTo(x, y0 + w * 0.45); c.lineTo(x, y0 + h - 1); c.stroke();
      const r = s * 0.1;
      if (rank === 4) { star(x - w * 0.27, y + s * 0.2, r); star(x + w * 0.27, y + s * 0.2, r); }
      else if (rank === 5) { star(x - w * 0.27, y + s * 0.25, r); star(x + w * 0.27, y + s * 0.25, r); star(x, y - s * 0.05, r); }
      else { star(x - w * 0.27, y + s * 0.3, r); star(x + w * 0.27, y + s * 0.3, r); star(x, y + s * 0.03, r); star(x, y - s * 0.22, r); }
    }
  }
  c.restore();
}
function hudText(s, x, y, size, color, align = 'center', weight = 600) {
  ctx.font = `${weight} ${size}px Oswald, Impact, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(3, size * 0.22); ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.strokeText(s, x, y);
  ctx.fillStyle = color; ctx.fillText(s, x, y);
}
// ---- armour and components x-ray (hold F) ----
// Drawn over your own tank in the world, turning with the hull, over everything (trees and canopy too). Each hull
// face carries a plate as thick as its armour, coloured like the armour card (armorColor: red thin .. green thick),
// with a chip just outside it in mm (the front: the thickness a shot meets head-on, and the plate and its slope). Inside the hull each
// component is tinted in the zone where hits reach it (the same zones as hitParts in server/game.js), by its
// health; a destroyed one blinks red with its repair countdown. Sizes are in screen pixels, whatever the zoom.
const ARMOR_ZONES = {   // [u0, u1, v0, v1]: u along the hull, rear (-1) .. front (1); v out from the centre line (0 .. 1), both sides
  tracks: [-1, 1, 0.78, 1],
  ammo:   [-0.35, 0.35, 0, 0.78],
  engine: [-1, -0.35, 0, 0.5],
  fuel:   [-1, -0.35, 0.5, 0.78],
};
// a component's colour by health: calm x-ray cyan when whole, amber when hurt, red when nearly gone
function xrayHealthCol(f, alpha) {
  const stops = [[0, [215, 70, 50]], [0.5, [230, 160, 60]], [1, [140, 210, 225]]];
  const i = f > 0.5 ? 2 : 1, [f0, c0] = stops[i - 1], [f1, c1] = stops[i], t = clamp((f - f0) / (f1 - f0), 0, 1);
  return `rgba(${c0.map((v, k) => Math.round(v + (c1[k] - v) * t)).join(',')},${alpha})`;
}
let xrayA = 0;   // fades in while F is held, out after
function drawArmorXray() {
  const A = window.ZARMOR, me = myTank();
  if (!A || !me || !me.cls) return;
  const cls = me.cls, px = 1 / cam.scale;   // px: one screen pixel in world units
  const arm = A.armorOf(cls.id) || [50, 30, 20], slope = A.slopeOf(cls.id);
  const eff = Math.round(arm[0] / Math.cos(slope * Math.PI / 180));
  const ids = A.COMPONENT_IDS, pt = Array.isArray(you.pt) ? you.pt : ids.map(() => 0), ph = Array.isArray(you.ph) ? you.ph : ids.map(() => 1);
  const hl = cls.hull[0] * me.r / 2, hw = cls.hull[1] * me.r / 2;
  const fade = xrayA, blink = 0.55 + 0.45 * Math.sin(now * 9);
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.translate(me.x, me.y); ctx.rotate(me.hullA);   // hull frame: +x the front, y across
  // the hull's shell: a dark see-through plate with a pale blueprint edge and faint scan lines
  const rr = Math.min(hl, hw) * 0.12;
  ctx.beginPath(); ctx.roundRect(-hl, -hw, hl * 2, hw * 2, rr);
  ctx.fillStyle = 'rgba(10,22,28,0.62)'; ctx.fill();
  ctx.save(); ctx.clip();
  ctx.strokeStyle = 'rgba(150,215,230,0.07)'; ctx.lineWidth = px;
  for (let y = -hw + 3 * px; y < hw; y += 4 * px) { ctx.beginPath(); ctx.moveTo(-hl, y); ctx.lineTo(hl, y); ctx.stroke(); }
  ctx.restore();
  ctx.beginPath(); ctx.roundRect(-hl, -hw, hl * 2, hw * 2, rr);
  ctx.strokeStyle = 'rgba(170,225,235,0.85)'; ctx.lineWidth = 1.5 * px; ctx.stroke();
  // components: rounded cells inside the hull, outlined and lightly filled by health
  const named = [];
  const inset = 2.5 * px, cr = 3 * px;
  ids.forEach((k, i) => {
    const z = ARMOR_ZONES[k];
    if (A.COMPONENTS[k].disabled || !z) return;
    const [u0, u1, v0, v1] = z, down = pt[i] > 0, hp = down ? 0 : ph[i];
    const x0 = u0 * hl + inset, w = (u1 - u0) * hl - 2 * inset;
    const cells = v0 === 0 ? [[-v1 * hw, 2 * v1 * hw]] : [[-v1 * hw, (v1 - v0) * hw], [v0 * hw, (v1 - v0) * hw]];
    for (const [y0, h] of cells) {
      ctx.beginPath(); ctx.roundRect(x0, y0 + inset, w, h - 2 * inset, cr);
      ctx.fillStyle = down ? `rgba(215,70,50,${0.35 + 0.3 * blink})` : xrayHealthCol(hp, 0.16 + (1 - hp) * 0.3);
      ctx.fill();
      ctx.strokeStyle = down ? `rgba(255,110,80,${0.6 + 0.4 * blink})` : xrayHealthCol(hp, 0.85);
      ctx.lineWidth = 1.2 * px; ctx.stroke();
    }
    // every cell named: the centre ones across the screen, the narrow side pairs (tracks, fuel tanks) along the hull
    if (v0 === 0) named.push([k, down ? pt[i] : 0, hp, (u0 + u1) / 2 * hl, 0, false]);
    else for (const sd of [-1, 1]) named.push([k, down ? pt[i] : 0, hp, (u0 + u1) / 2 * hl, sd * (v0 + v1) / 2 * hw, true]);
  });
  // armour: a plate along each face, as thick as the plate (rounded ends, dark edge), coloured like the armour card
  const bar = mm => (2.5 + clamp(mm / 150, 0, 1) * 7) * px, gap = 3 * px;
  const plate = (x1, y1, x2, y2, t, mm) => {
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = t + 2 * px;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = armorColor(mm); ctx.lineWidth = t;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  };
  const fb = bar(eff), sb = bar(arm[1]), rb = bar(arm[2]), e = hw * 0.82, s2 = hl * 0.88;
  plate(hl + gap + fb / 2, -e, hl + gap + fb / 2, e, fb, eff);
  plate(-hl - gap - rb / 2, -e, -hl - gap - rb / 2, e, rb, arm[2]);
  plate(-s2, -hw - gap - sb / 2, s2, -hw - gap - sb / 2, sb, arm[1]);
  plate(-s2, hw + gap + sb / 2, s2, hw + gap + sb / 2, sb, arm[1]);
  ctx.restore();
  // labels: small dark chips that stay upright and the same size whatever the zoom
  const c = Math.cos(me.hullA), sn = Math.sin(me.hullA);
  const at = (u, v) => [me.x + u * c - v * sn, me.y + u * sn + v * c];
  // a chip sits just off its face, pushed out along (ux, uy) by its own half-size in that direction so it never
  // overlaps the plate, whichever way the hull is turned
  const chip = ([ax, ay], [ux, uy], main, col, sub = null, size = 13) => {
    ctx.font = `600 ${size}px Oswald, Impact, sans-serif`;
    const w1 = ctx.measureText(main).width;
    ctx.font = '400 10px Oswald, Impact, sans-serif';
    const w2 = sub ? ctx.measureText(sub).width : 0, w = Math.max(w1, w2) + 14, h = sub ? size + 17 : size + 8;
    const push = (6 + w / 2 * Math.abs(ux) + h / 2 * Math.abs(uy)) * px, x = ax + ux * push, y = ay + uy * push;
    ctx.save(); ctx.translate(x, y); ctx.scale(px, px); ctx.globalAlpha = fade;
    ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, 4);
    ctx.fillStyle = 'rgba(14,16,14,0.82)'; ctx.fill();
    ctx.strokeStyle = col; ctx.globalAlpha = fade * 0.55; ctx.lineWidth = 1; ctx.stroke(); ctx.globalAlpha = fade;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `600 ${size}px Oswald, Impact, sans-serif`; ctx.fillStyle = col;
    ctx.fillText(main, 0, sub ? -h / 2 + size / 2 + 4 : 0.5);
    if (sub) { ctx.font = '400 10px Oswald, Impact, sans-serif'; ctx.fillStyle = '#a99f78'; ctx.fillText(sub, 0, h / 2 - 8); }
    ctx.restore();
  };
  // along the hull, but never upside down
  const alongA = Math.cos(me.hullA) >= 0 ? me.hullA : me.hullA + Math.PI;
  const tag = ([x, y], txt, col, along = false) => {   // component names: plain letter-spaced caps, no box, inside the hull
    ctx.save(); ctx.translate(x, y); if (along) ctx.rotate(alongA); ctx.scale(px, px); ctx.globalAlpha = fade;
    ctx.font = `600 ${along ? 8 : 9}px Oswald, Impact, sans-serif`; ctx.letterSpacing = along ? '1px' : '1.5px';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(5,12,16,0.9)'; ctx.strokeText(txt, 0, 0);
    ctx.fillStyle = col; ctx.fillText(txt, 0, 0);
    ctx.restore();
  };
  // front: the thickness a shot meets head-on, with the plate and its slope underneath
  chip(at(hl + gap + fb, 0), [c, sn], `${eff} mm`, armorColor(eff), slope ? `${arm[0]} mm @ ${slope}°` : null, 14);
  chip(at(-hl - gap - rb, 0), [-c, -sn], `${arm[2]} mm`, armorColor(arm[2]));
  chip(at(0, -hw - gap - sb), [sn, -c], `${arm[1]} mm`, armorColor(arm[1]));
  chip(at(0, hw + gap + sb), [-sn, c], `${arm[1]} mm`, armorColor(arm[1]));
  for (const [k, secs, hp, u, v, along] of named) {
    const name = PART_SHORT[k] || k.toUpperCase();
    tag(at(u, v), secs ? `${name} ${mmss(secs)}` : name, secs ? '#ffb4a0' : xrayHealthCol(hp, 1), along);
  }
}
function pill(x, y, w, h, f, color) {
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  rrect(ctx, x, y, w, h, h / 2); ctx.fill();
  if (f > 0) {
    ctx.fillStyle = color;
    rrect(ctx, x + 2, y + 2, Math.max(h - 4, (w - 4) * clamp(f, 0, 1)), h - 4, (h - 4) / 2); ctx.fill();
  }
}

// Vehicle class symbols, from each category's icon in CATS (shared.js): diamonds for tanks (hollow = light,
// solid = medium, solid inside a ring = heavy), downward triangles for tank destroyers (hollow = TD, solid = heavy TD; a chevron
// under it = assault gun), a square for support. s = half-height. Dark edge keeps them readable on any background.
function drawCatIcon(c, cat, x, y, s, col, edge = 'rgba(0,0,0,0.75)') {
  const ic = (CATS[cat] && CATS[cat].icon) || { shape: 'tri', fill: 'none' };
  c.save(); c.translate(x, y); c.lineJoin = 'round'; c.lineCap = 'round';
  // with a chevron the triangle rides higher and smaller, the chevron parallel to its sides below it
  const tri = ic.chevron ? [-s * 0.82, -s * 0.95, s * 0.12] : [-s * 0.95, -s * 0.75, s * 0.85];   // half-width, top, tip
  const shape = (k = ic.ring ? 0.22 : 1) => {     // k: size (a ringed symbol's inner one: small, for the assault gun's gap)
    c.beginPath();
    if (ic.shape === 'diamond') { c.moveTo(0, -s * k); c.lineTo(s * 0.8 * k, 0); c.lineTo(0, s * k); c.lineTo(-s * 0.8 * k, 0); }
    else if (ic.shape === 'square') { const h = s * 0.72; c.rect(-h, -h, h * 2, h * 2); }
    else { c.moveTo(tri[0], tri[1]); c.lineTo(-tri[0], tri[1]); c.lineTo(0, tri[2]); }
    c.closePath();
  };
  const chevron = () => {
    const k = (tri[2] - tri[1]) / -tri[0], hw = s * 0.62, tip = s * 0.92;   // k: the triangle's side slope
    c.beginPath(); c.moveTo(-hw, tip - hw * k); c.lineTo(0, tip); c.lineTo(hw, tip - hw * k);
  };
  const lw = Math.max(1.2, s * 0.22), cw = Math.max(1.4, s * 0.3);
  if (edge) {
    c.strokeStyle = edge;
    shape(); c.lineWidth = lw + 2.2; c.stroke();
    if (ic.chevron) { chevron(); c.lineWidth = cw + 2.2; c.stroke(); }
    if (ic.ring) { shape(1); c.lineWidth = cw + 2.2; c.stroke(); }
  }
  shape();
  if (ic.fill === 'solid') { c.fillStyle = col; c.fill(); }
  if (ic.fill === 'half') { c.save(); c.clip(); c.fillStyle = col; c.fillRect(-s, 0, s * 2, s); c.restore(); }
  c.strokeStyle = col; c.lineWidth = lw; c.stroke();
  if (ic.chevron) { chevron(); c.lineWidth = cw; c.stroke(); }
  if (ic.ring) { shape(1); c.lineWidth = cw; c.stroke(); }   // as thick as the chevron
  c.restore();
}
function drawPointIcon(i, x, y, R) {
  const [prog, ow, contested, active] = cps[i] || [0, 0, 0, 0];
  const owner = OWNER[ow];
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath(); ctx.arc(x, y, R + 3, 0, TAU); ctx.fill();
  ctx.globalAlpha = active ? 1 : 0.45;
  ctx.fillStyle = owner ? ptColor(owner) : '#59553f';
  ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
  if (Math.abs(prog) > 0.01 && Math.abs(prog) < 0.999) {
    ctx.strokeStyle = ptColor(prog > 0 ? 'axis' : 'allies'); ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, R + 1.5, -Math.PI / 2, -Math.PI / 2 + TAU * Math.abs(prog)); ctx.stroke();
  }
  if (contested) {
    ctx.strokeStyle = `rgba(255,90,60,${0.5 + 0.5 * Math.sin(now * 10)})`; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(x, y, R + 5, 0, TAU); ctx.stroke();
  }
  hudText(CAP_POINTS[i].id, x, y + 1, R * 0.95, '#fff');
  ctx.globalAlpha = 1;
  if (active) {
    ctx.strokeStyle = 'rgba(246,226,122,0.9)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, R + 6, 0, TAU); ctx.stroke();
  }
}

// =====================================================================
// Build menu (support trucks). The build key opens it; pick a structure with its number key or a click, then
// set it down within reach of the truck: the wheel turns it, or hold the left button and drag the way it
// should face; let go to build. Right click goes back to the menu; the build key or Esc closes it. While the
// truck is building, the build key stops it. What's on the menu is support.js buildsOf.
// =====================================================================
let buildUI = null;      // { sel: menu index (-1: none yet), a: facing, drag: { wx, wy, sx, sy } while the button is held }
let buildCards = [];     // the menu's cards on screen, for clicks: { i, x, y, w, h }
const BUILD_TURN = Math.PI / 12;   // one wheel notch
const buildOk = () => !!(you && you.alive && you.sv && state === 'play' && !phase && window.ZSUPPORT);
// your truck's menu: [{ id, S (its data), cost, up (standing), lim }], or null
function buildMenu() {
  const SUP = window.ZSUPPORT, cls = you && clsByIdx(you.c);
  if (!SUP || !cls || !you.sv) return null;
  return SUP.buildsOf(cls.id).map((id, i) => ({ id, S: SUP.structOf(id), cost: SUP.costOf(id), up: you.sv[3 + i * 2] | 0, lim: you.sv[4 + i * 2] ?? 0 }));
}
// why item can't be built now ('' if it can)
const buildBlock = it => (you.sv[0] < it.cost ? 'NOT ENOUGH SUPPLIES' : it.up >= it.lim ? `${it.lim} STANDING · LIMIT` : '');
function toggleBuild() {
  if (!buildOk()) return;
  if (you.sv[1] > 0) { send({ t: 'build' }); buildUI = null; return; }   // building: stop
  buildUI = buildUI ? null : { sel: -1, a: 0, drag: null };
  if (buildUI) cmdUI = sqUI = null;
}
function pickBuild(i) {
  const m = buildMenu(), it = m && m[i];
  if (!it || !buildUI) return;
  const why = buildBlock(it);
  if (why) { bigMessage(why.charAt(0) + why.slice(1).toLowerCase(), 1.2); return; }
  const me = myTank();
  buildUI.sel = i; buildUI.a = me ? me.hullA : 0; buildUI.drag = null;
  Sound.tone([740], 0.03, 0.035);
}
const mouseWorld = () => ({ wx: cam.x + (mouse.x - W / 2) / cam.scale, wy: cam.y + (mouse.y - H / 2) / cam.scale });
// where the chosen structure would go (the mouse, or where the drag started, pulled in to the truck's reach),
// which way it faces, and whether the server should take it (the same room test, against what you can see)
function buildSpot() {
  const me = myTank(), m = buildUI && buildUI.sel >= 0 && buildMenu(), it = m && m[buildUI.sel];
  if (!me || !it) return null;
  const R = ZSUPPORT.BUILD.reach, r = OB[it.id].r;
  let { wx: x, wy: y } = buildUI.drag || mouseWorld();
  const dx = x - me.x, dy = y - me.y, d = Math.hypot(dx, dy);
  if (d > R) { x = me.x + dx / d * R; y = me.y + dy / d * R; }
  const dr = buildUI.drag;
  if (dr && Math.hypot(mouse.x - dr.sx, mouse.y - dr.sy) > 14) { const w = mouseWorld(); buildUI.a = Math.atan2(w.wy - y, w.wx - x); }
  const ok = !buildBlock(it) && x > r && y > r && x < WORLD - r && y < WORLD - r && !Z.bldHit(x, y, r + 6) && !WATER.hit(x, y, r + 4)
    && !vObs.some(o => Math.hypot(o.x - x, o.y - y) < o.r + r + 6)
    && !vObs.some(o => (OB[o.type].E || OB[o.type].W) && Math.hypot(o.x - x, o.y - y) < ZSUPPORT.BUILD.spacing)   // too close to another emplacement
    && !vTanks.some(t => Math.hypot(t.x - x, t.y - y) < t.r + r);
  return { it, x, y, a: buildUI.a, ok, me };
}
// with the menu up and nothing picked: the structure of yours under the mouse that the truck could dismantle
function salvageTarget() {
  const me = myTank();
  if (!buildUI || buildUI.sel >= 0 || !me) return null;
  const { wx, wy } = mouseWorld();
  return vObs.find(o => o.ownerId === you.id && o.grow >= 1 && ZSUPPORT.salvageOf(o.type)
    && Math.hypot(o.x - wx, o.y - wy) < o.r + 8 && Math.hypot(o.x - me.x, o.y - me.y) <= ZSUPPORT.BUILD.reach + o.r) || null;
}
function placeBuild() {
  const p = buildSpot();
  if (buildUI) buildUI.drag = null;
  if (!p) return;
  if (!p.ok) { Sound.tone([196], 0.06, 0.04); return; }
  send({ t: 'build', k: p.it.id, x: Math.round(p.x), y: Math.round(p.y), a: Math.round(p.a * 1000) / 1000 });
  buildUI = null;
}
addEventListener('keydown', e => {   // capture: ahead of the AP/APCR keys and the Esc menu while the menu is up
  if (!buildUI || state !== 'play' || e.target.tagName === 'INPUT' || escOpen()) return;
  const k = e.key.toLowerCase();
  if (k === 'escape') { e.preventDefault(); e.stopImmediatePropagation(); buildUI = null; return; }
  if (/^[1-9]$/.test(k)) { e.stopImmediatePropagation(); if (!e.repeat) pickBuild(+k - 1); }
}, true);
// mouse: true if the build menu took the event
function buildMouseDown(e) {
  if (!buildUI) return false;
  if (e.button === 2) { if (buildUI.sel >= 0) buildUI.sel = -1; else buildUI = null; return true; }
  if (e.button !== 0) return false;
  const card = buildCards.find(c => mouse.x >= c.x && mouse.x <= c.x + c.w && mouse.y >= c.y && mouse.y <= c.y + c.h);
  if (card) { pickBuild(card.i); return true; }
  const sv = salvageTarget();
  if (sv) { send({ t: 'salvage', id: sv.id }); buildUI = null; return true; }
  const p = buildSpot();
  if (p) buildUI.drag = { wx: p.x, wy: p.y, sx: mouse.x, sy: mouse.y };
  return true;   // never the horn while the menu is up
}
// the ghost of what you're about to build, the truck's reach, and which way it will face (world coordinates)
function drawBuildGhost() {
  if (!buildUI || !buildOk()) return;
  const me = myTank();
  if (!me) return;
  const R = ZSUPPORT.BUILD.reach;
  ctx.save();
  ctx.strokeStyle = 'rgba(230,200,106,0.35)'; ctx.lineWidth = 2 / Math.max(0.4, cam.scale); ctx.setLineDash([10, 10]);
  ctx.beginPath(); ctx.arc(me.x, me.y, R, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
  ctx.restore();
  // the no-build zone round each emplacement standing near here, whenever the menu is open: a filled red disc
  // (stronger when the preview is in it)
  const p = buildSpot(), SPC = ZSUPPORT.BUILD.spacing;
  ctx.save();
  for (const o of vObs) {
    if (!(OB[o.type].E || OB[o.type].W) || Math.hypot(o.x - me.x, o.y - me.y) > R + SPC * 2) continue;
    ctx.fillStyle = p && Math.hypot(o.x - p.x, o.y - p.y) < SPC ? 'rgba(230,60,40,0.32)' : 'rgba(230,60,40,0.18)';
    ctx.beginPath(); ctx.arc(o.x, o.y, SPC, 0, TAU); ctx.fill();
  }
  ctx.restore();
  const sv = salvageTarget();
  if (sv) {   // dismantle: an amber ring and what it gives back
    ctx.save();
    ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 3; ctx.setLineDash([6, 5]);
    ctx.beginPath(); ctx.arc(sv.x, sv.y, sv.r + 10, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.font = '600 14px Oswald, Impact, sans-serif'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    const txt = `DISMANTLE · +${ZSUPPORT.costOf(sv.type)} SUPPLIES`;
    ctx.strokeText(txt, sv.x, sv.y - sv.r - 24); ctx.fillStyle = '#ffd08a'; ctx.fillText(txt, sv.x, sv.y - sv.r - 24);
    ctx.restore();
  }
  if (!p) return;
  const r = OB[p.it.id].r, col = p.ok ? '#9fe08a' : '#ff6a4a';
  ctx.save();
  ctx.globalAlpha = 0.6;
  drawObstacle({ id: -1, type: p.it.id, x: p.x, y: p.y, a: p.a, gunA: p.a, grow: 1, hp: 1, r, team: you.team, owner: null, ownerId: 0, ghost: true });
  ctx.globalAlpha = 1;
  ctx.strokeStyle = col; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(p.x, p.y, r + 8, 0, TAU); ctx.stroke();
  // facing arrow
  const L = r + 34, ax = p.x + Math.cos(p.a) * L, ay = p.y + Math.sin(p.a) * L;
  ctx.beginPath(); ctx.moveTo(p.x + Math.cos(p.a) * (r + 8), p.y + Math.sin(p.a) * (r + 8)); ctx.lineTo(ax, ay); ctx.stroke();
  ctx.fillStyle = col; ctx.beginPath();
  ctx.moveTo(ax + Math.cos(p.a) * 10, ay + Math.sin(p.a) * 10);
  ctx.lineTo(ax + Math.cos(p.a + 2.4) * 9, ay + Math.sin(p.a + 2.4) * 9);
  ctx.lineTo(ax + Math.cos(p.a - 2.4) * 9, ay + Math.sin(p.a - 2.4) * 9);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}
// =====================================================================
// Commander (shared/command.js). The command key takes command when your side has none; for the commander it
// opens the command panel. Pick a strike (its number key or a click), then click where it should land: in the
// world or on the minimap. The aircraft come in from your side's rear unless you turn the area with the wheel, or
// hold the left button and drag out their heading. Right click, Esc or the command key closes the panel.
// =====================================================================
let cmd = null;            // from the server: [stockpile, commander's name, 1 if you, cooldowns, strikes on their way]
let cmdUI = null;          // { sel: strike index, drag: { wx, wy, sx, sy } while the button is held, h: heading once turned with the wheel }
let cmdCards = [];         // the panel's clickable boxes: { i: strike index or 'resign', x, y, w, h }
const planesV = new Map(); // aircraft overhead (the 'air' events)
const PLANE_H = 260;       // how high the aircraft fly, drawn as an offset up the screen (their bombs fall from it)
const cmdOk = () => !!(cmd && window.ZCOMMAND && state === 'play' && !phase && you);
const strikeList = () => ZCOMMAND.strikeIds().map((id, i) => ({ id, i, S: ZCOMMAND.STRIKES[id], cool: (cmd && cmd[3][i]) || 0 }));
// the ones your nation's commander gets (command.js strikeFor), in panel order: what the panel lists and the number keys pick
const myStrikes = () => { const na = you ? myNation(you.team) : null; return strikeList().filter(it => ZCOMMAND.strikeFor(it.S, na)); };
// the battle's weather and time of day on a strike (command.js strikeWeather), at (x, y) if given (a flare over
// it can lift the night), and the name of what grounds it
const strikeWx = (it, x, y) => ZCOMMAND.strikeWeather(it.S, cond, x != null && flareLit(x, y));
const condName = id => ((CONDS.TIMES[id] || CONDS.WEATHER[id] || {}).name || id || '').toUpperCase();
// why it can't be ordered (at (x, y), if given), or ''
const strikeBlock = (it, x, y) => {
  if (it.S.needs === 'dark' && !(CONDS.darkOf && CONDS.darkOf(cond))) return 'ONLY IN THE DARK';
  const w = strikeWx(it, x, y);
  if (w.grounded) return x == null && !ZCOMMAND.strikeWeather(it.S, cond, true).grounded ? `${condName(w.why)} · ONLY UNDER FLARES` : `GROUNDED · ${condName(w.why)}`;
  return cmd[0] < it.S.cost ? 'NOT ENOUGH SUPPLIES' : it.cool > 0 ? `READY IN ${it.cool} S` : '';
};
function pressCommand() {
  if (!cmdOk()) return;
  if (cmd[2]) { cmdUI = cmdUI ? null : { sel: (myStrikes()[0] || { i: 0 }).i, drag: null }; if (cmdUI) buildUI = sqUI = null; Sound.tone([cmdUI ? 660 : 520], 0.03, 0.035); return; }
  if (cmd[1] && !cmd[7]) { bigMessage(`${cmd[1]} is in command`, 1.5); return; }   // (a bot's command you can take over)
  send({ t: 'command', do: 'claim' });
}
function pickStrike(i) {   // i: the strike's index in strikeIds
  if (!cmdUI || !myStrikes().some(it => it.i === i)) return;
  cmdUI.sel = i; cmdUI.drag = null;
  Sound.tone([740], 0.03, 0.035);
}
// the world point under the cursor on the minimap (null: not over it)
function minimapWorld(mx, my) {
  const s = minimapSize(), x = W - s - 12, y = H - s - 12;
  if (mx < x || my < y || mx > x + s || my > y + s) return null;
  return { wx: (mx - x) / s * WORLD, wy: (my - y) / s * WORLD };
}
const cmdPoint = () => minimapWorld(mouse.x, mouse.y) || mouseWorld();
// the heading the aircraft take when the commander doesn't drag one out: from the side's open rears, on average
function rearHeading(x, y) {
  const own = REARS.filter(r => !rearClosed(r) && rearSide(r) === you.team);
  if (!own.length) return 0;
  const ox = own.reduce((m, r) => m + r.x, 0) / own.length, oy = own.reduce((m, r) => m + r.y, 0) / own.length;
  return Math.hypot(x - ox, y - oy) > 1 ? Math.atan2(y - oy, x - ox) : 0;
}
// what the commander is aiming: { it, x, y, h, ok }
function cmdAim() {
  if (!cmdUI || !cmdOk() || !cmd[2]) return null;
  const it = strikeList()[cmdUI.sel];
  if (!it) return null;
  const d = cmdUI.drag, p = d || cmdPoint(), x = clamp(p.wx, 0, WORLD), y = clamp(p.wy, 0, WORLD);
  // aircraft: turned with the wheel or dragged out, else from the rear; artillery always fires from the rear
  const fly = strikeFlies(it.S);
  let h = (fly && cmdUI.h) ?? rearHeading(x, y);
  if (fly && d && Math.hypot(mouse.x - d.sx, mouse.y - d.sy) > 14) { const q = cmdPoint(); h = Math.atan2(q.wy - y, q.wx - x); }
  return { it, x, y, h, ok: !strikeBlock(it, x, y) };
}
// a platoon's strike request (platoons.js): the strike picked on the panel, on the spot they asked for, from the rear
function answerRequest(r) {
  const it = cmdUI && strikeList()[cmdUI.sel];
  if (!it) return;
  const why = strikeBlock(it, r[1], r[2]);
  if (why) { bigMessage(why.charAt(0) + why.slice(1).toLowerCase(), 1.2); Sound.tone([196], 0.06, 0.04); return; }
  send({ t: 'command', do: 'strike', k: it.id, x: Math.round(r[1]), y: Math.round(r[2]), h: Math.round(rearHeading(r[1], r[2]) * 1000) / 1000 });
  cmdUI = null;
}
function placeStrike() {
  const a = cmdAim();
  if (cmdUI) cmdUI.drag = null;
  if (!a) return;
  if (!a.ok) { const why = strikeBlock(a.it, a.x, a.y); bigMessage(why.charAt(0) + why.slice(1).toLowerCase(), 1.2); Sound.tone([196], 0.06, 0.04); return; }
  send({ t: 'command', do: 'strike', k: a.it.id, x: Math.round(a.x), y: Math.round(a.y), h: Math.round(a.h * 1000) / 1000 });
  cmdUI = null;
}
addEventListener('keydown', e => {   // capture: ahead of the AP/APCR keys and the Esc menu while the panel is up
  if (!cmdUI || state !== 'play' || e.target.tagName === 'INPUT' || escOpen()) return;
  const k = e.key.toLowerCase();
  if (k === 'escape') { e.preventDefault(); e.stopImmediatePropagation(); cmdUI = null; return; }
  if (/^[1-9]$/.test(k)) { e.stopImmediatePropagation(); if (!e.repeat) { const it = myStrikes()[+k - 1]; if (it) pickStrike(it.i); } }
}, true);
// mouse: true if the command panel took the event
function cmdMouseDown(e) {
  if (!cmdUI) return false;
  if (e.button === 2) { cmdUI = null; return true; }
  if (e.button !== 0) return false;
  const card = cmdCards.find(c => mouse.x >= c.x && mouse.x <= c.x + c.w && mouse.y >= c.y && mouse.y <= c.y + c.h);
  if (card) {
    if (card.i === 'resign') { send({ t: 'command', do: 'resign' }); cmdUI = null; }
    else if (card.i === 'req') answerRequest(card.r);
    else pickStrike(card.i);
    return true;
  }
  const p = cmdPoint();
  cmdUI.drag = { wx: p.wx, wy: p.wy, sx: mouse.x, sy: mouse.y };
  return true;
}
// a strike's target area: a pill S.length long along heading h and S.width wide, centred on (x, y); k: scale
// (1 in the world, the minimap's on it), ox/oy: where the world's origin is drawn
function pillPath(S, x, y, h, k = 1, ox = 0, oy = 0) {
  const R = S.width / 2 * k, hl = Math.max(0, S.length / 2 * k - R), ca = Math.cos(h), sa = Math.sin(h);
  const cx = ox + x * k, cy = oy + y * k;
  ctx.beginPath();
  ctx.arc(cx + ca * hl, cy + sa * hl, R, h - Math.PI / 2, h + Math.PI / 2);
  ctx.arc(cx - ca * hl, cy - sa * hl, R, h + Math.PI / 2, h + Math.PI * 1.5);
  ctx.closePath();
}
// does strike S fly in (aircraft, with a heading the commander can set), or is it the artillery's (no direction)?
const strikeFlies = S => S.kind !== 'barrage' && S.kind !== 'flare';
// the area, and for aircraft its centre line and an arrowhead past its far end the way they are going
// (an outline, not filled in). left: how much of an artillery strike is still to come, 1..0: its circle empties
// clockwise from twelve o'clock as it runs out
function drawStick(S, x, y, h, line, left = 1) {
  const L = S.length / 2 + 70, sc = Math.max(0.4, cam.scale);
  ctx.save();
  ctx.strokeStyle = line; ctx.lineWidth = 3 / sc;
  if (!strikeFlies(S)) {
    if (left > 0) { ctx.beginPath(); ctx.arc(x, y, S.width / 2, -Math.PI / 2 + (1 - left) * TAU, Math.PI * 1.5); ctx.stroke(); }
    ctx.restore(); return;
  }
  pillPath(S, x, y, h); ctx.stroke();
  ctx.lineWidth = 2 / sc; ctx.setLineDash([14, 10]);
  ctx.beginPath(); ctx.moveTo(x - Math.cos(h) * L, y - Math.sin(h) * L); ctx.lineTo(x + Math.cos(h) * L, y + Math.sin(h) * L); ctx.stroke();
  ctx.setLineDash([]);
  const ax = x + Math.cos(h) * L, ay = y + Math.sin(h) * L, s = 18 / Math.max(0.5, cam.scale);
  ctx.fillStyle = line; ctx.beginPath();
  ctx.moveTo(ax + Math.cos(h) * s, ay + Math.sin(h) * s);
  ctx.lineTo(ax + Math.cos(h + 2.5) * s, ay + Math.sin(h + 2.5) * s);
  ctx.lineTo(ax + Math.cos(h - 2.5) * s, ay + Math.sin(h - 2.5) * s);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}
// in the world: your side's strikes on their way (with a countdown), and the one being aimed
function drawCommandWorld() {
  if (!cmd || !window.ZCOMMAND || phase) return;
  const list = strikeList();
  for (const [x, y, h, left, si, rest] of cmd[4]) {
    const it = list[si];
    if (!it || !inView(x, y, it.S.length)) continue;
    drawStick(it.S, x, y, h, 'rgba(255,190,90,0.85)', rest ?? 1);
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.font = '600 16px Oswald, Impact, sans-serif'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    const txt = left > 0 ? `${it.S.short.toUpperCase()} · ${Math.ceil(left)}` : it.S.short.toUpperCase();
    const ty = y - it.S.width / 2 - 24;
    ctx.strokeText(txt, x, ty); ctx.fillStyle = '#ffd08a'; ctx.fillText(txt, x, ty);
    ctx.restore();
  }
  const a = cmdAim();
  if (a) drawStick(a.it.S, a.x, a.y, a.h, a.ok ? 'rgba(255,110,80,0.9)' : 'rgba(180,180,180,0.8)');
}
// the same on the minimap (x, y: its top left, k: its scale)
function drawCommandMinimap(x, y, k) {
  if (!cmd || !window.ZCOMMAND || phase) return;
  const list = strikeList(), a = cmdAim(), mark = (wx, wy, h, S, col, left = 1) => {
    ctx.strokeStyle = col; ctx.lineWidth = 2;
    if (strikeFlies(S)) { pillPath(S, wx, wy, h, k, x, y); ctx.stroke(); }
    else if (left > 0) { ctx.beginPath(); ctx.arc(x + wx * k, y + wy * k, S.width / 2 * k, -Math.PI / 2 + (1 - left) * TAU, Math.PI * 1.5); ctx.stroke(); }
  };
  ctx.save(); ctx.globalAlpha = 1;
  for (const [wx, wy, h, , si, rest] of cmd[4]) if (list[si]) mark(wx, wy, h, list[si].S, 'rgba(255,190,90,0.95)', rest ?? 1);
  if (a) mark(a.x, a.y, a.h, a.it.S, a.ok ? 'rgba(255,110,80,0.95)' : 'rgba(180,180,180,0.9)');
  ctx.restore();
}
// The command badge, right edge above the minimap: your side's stockpile and who's in command. The commander's
// panel opens above it: one row per strike, and a button to give up command.
function drawCommandHud() {
  cmdCards = [];
  if (!cmdOk()) { cmdUI = null; return; }
  if (!cmd[2]) cmdUI = null;
  const C = ZCOMMAND.COMMAND, key = keyLabel(SET.keys.command || 'c').toUpperCase();
  const pw = 250, px = W - 12 - pw, bottom = H - minimapSize() - 30;
  const box = (x, y, w, h, on) => {
    ctx.fillStyle = on ? 'rgba(40,36,22,0.88)' : 'rgba(16,16,12,0.78)'; rrect(ctx, x, y, w, h, 6); ctx.fill();
    ctx.strokeStyle = on ? 'rgba(240,208,120,0.7)' : 'rgba(230,224,192,0.2)'; ctx.lineWidth = 1; rrect(ctx, x, y, w, h, 6); ctx.stroke();
  };
  // the badge
  const bh = 46, by = bottom - bh;
  box(px, by, pw, bh, false);
  drawSupplyIcon(ctx, px + 20, by + 23, 20, cmd[0] <= 0);
  const stockTxt = `${cmd[0]}/${cmd[5] || C.cap}`;
  hudText(stockTxt, px + 38, by + 16, 16, '#f0e8c8', 'left', 600);
  if (cmd[6] != null) {   // how fast it's filling, a minute's worth (or FULL at the cap)
    ctx.font = '600 16px Oswald, Impact, sans-serif';
    const full = cmd[0] >= (cmd[5] || C.cap);
    hudText(full ? 'FULL' : `+${Math.round(cmd[6] * 60)}/MIN`, px + 38 + ctx.measureText(stockTxt).width + 8, by + 17, 11, full ? '#b9b195' : '#9fd27a', 'left', 600);
  }
  const sub = cmd[2] ? (cmdUI ? 'IN COMMAND' : `IN COMMAND · [${key}] ORDERS`) : cmd[1] ? `COMMANDER: ${cmd[1].toUpperCase()}${cmd[7] ? ` · [${key}] TAKE OVER` : ''}` : `NO COMMANDER · [${key}] TAKE COMMAND`;
  hudText(sub, px + 38, by + 33, 10, cmd[2] ? '#f0d078' : '#b9b195', 'left', 500);
  const list = strikeList();
  if (cmd[4].length) {   // a strike on its way: its countdown on the badge
    const [, , , left, si] = cmd[4][0];
    hudText(left > 0 ? `${Math.ceil(left)} S` : 'NOW', px + pw - 12, by + 16, 14, '#ffd08a', 'right', 600);
    hudText(list[si] ? list[si].S.short.toUpperCase() : '', px + pw - 12, by + 33, 9, '#d0a860', 'right', 500);
  } else if (cmd[2] && strikeReqs.length) {   // platoons asking for a strike
    hudText(`${strikeReqs.length}`, px + pw - 12, by + 16, 14, '#ffb050', 'right', 600);
    hudText(strikeReqs.length > 1 ? 'REQUESTS' : 'REQUEST', px + pw - 12, by + 33, 9, '#ffb050', 'right', 500);
  }
  if (!cmdUI) return;
  // the panel: rows, the platoons' requests, the resign button, the hint, stacked up from the badge
  const rowH = 62, gap = 6, hintH = 30, resH = 26, reqH = 28, reqs = strikeReqs.slice(0, 4);
  const rows = myStrikes();
  if (!rows.some(it => it.i === cmdUI.sel) && rows.length) cmdUI.sel = rows[0].i;   // (a strike of another nation's: you changed vehicle)
  let y = by - gap - hintH - gap - resH - gap - rows.length * (rowH + gap) - (reqs.length ? 18 + reqs.length * (reqH + gap) : 0);
  hudText('COMMAND', px + 4, y - 12, 14, '#f0d078', 'left', 600);
  for (const [n, it] of rows.entries()) {
    const why = strikeBlock(it), sel = cmdUI.sel === it.i;
    box(px, y, pw, rowH, sel);
    cmdCards.push({ i: it.i, x: px, y, w: pw, h: rowH });
    hudText(`${n + 1}`, px + 14, y + 16, 13, '#b9b195', 'center', 600);
    hudText(it.S.name.toUpperCase(), px + 28, y + 16, 14, why ? '#9a9480' : '#f0e8c8', 'left', 600);
    drawSupplyIcon(ctx, px + pw - 44, y + 16, 14, cmd[0] < it.S.cost);
    hudText(`${it.S.cost}`, px + pw - 32, y + 16, 13, cmd[0] < it.S.cost ? '#ff9a7a' : '#f0e8c8', 'left', 600);
    ctx.font = '400 10px Oswald, Impact, sans-serif';
    wrapText(it.S.desc, pw - 40, 2).forEach((l, j) => hudText(l, px + 28, y + 32 + j * 12, 10, '#b9b195', 'left', 400));
    if (why) hudText(why, px + pw - 12, y + rowH - 9, 9, '#ff9a7a', 'right', 500);
    else { const w = strikeWx(it); if (w.miss > 0 || w.scatter > 1) hudText('POOR VISIBILITY · LESS ACCURATE', px + pw - 12, y + rowH - 9, 9, '#e0c070', 'right', 500); }
    y += rowH + gap;
  }
  if (reqs.length) {
    // each request: the selected strike goes on the spot the platoon asked for
    hudText('REQUESTS · CLICK ONE TO SEND THE STRIKE PICKED ABOVE', px + 4, y + 7, 9, '#ffb050', 'left', 500);
    y += 18;
    for (const r of reqs) {
      box(px, y, pw, reqH, false);
      cmdCards.push({ i: 'req', r, x: px, y, w: pw, h: reqH });
      hudText(`PLATOON ${r[3].toUpperCase()}`, px + 12, y + reqH / 2, 12, '#ffd08a', 'left', 600);
      hudText(r[4], px + 120, y + reqH / 2, 11, '#d8cfa8', 'left', 400);
      hudText(`${r[5]} S`, px + pw - 12, y + reqH / 2, 11, '#b9b195', 'right', 500);
      y += reqH + gap;
    }
  }
  box(px, y, pw, resH, false);
  cmdCards.push({ i: 'resign', x: px, y, w: pw, h: resH });
  hudText('GIVE UP COMMAND', px + pw / 2, y + resH / 2, 11, '#d08a6a', 'center', 500);
  y += resH + gap;
  hudText('CLICK THE MAP OR MINIMAP TO ORDER', px + pw / 2, y + 8, 10, '#e8dfb8', 'center', 500);
  const selS = list[cmdUI.sel] && list[cmdUI.sel].S;
  hudText(selS && strikeFlies(selS) ? 'WHEEL OR DRAG TURNS IT · RIGHT CLICK CLOSES' : 'RIGHT CLICK CLOSES', px + pw / 2, y + 22, 9, '#a99f78', 'center', 400);
}
// =====================================================================
// Platoons (shared/platoons.js, server/platoons.js). Everyone on a side is in a platoon, players and bots. The platoon key
// opens the platoon panel: your platoon, and your side's other platoons to join. If you lead it, holding the order key
// opens the order wheel. With the panel closed a small roster sits at the
// left. Your platoon's order shows as a ring in the world and on the minimap, and as a marker at the screen's edge.
// =====================================================================
const PLATOON_COL = '#b8f27e';
let platoon = null;          // from the server (platoons.view): [id, call sign, leader's id, members, each section's order, request cooldown, open request, line]
let platoonsSide = [];       // your side's platoons: [id, call sign, members, leader's name, players in it, attack line]
let sideLines = [];          // the lines your side attacks down now (none: it's defending)
let strikeReqs = [];       // in command: the platoons' strike requests [id, x, y, platoon, who asked, seconds left]
let sqUI = false;          // the panel is open
let sqCards = [];          // its clickable boxes: { k: 'stepdown' | 'join' | 'new' | 'line', id, line, x, y, w, h }
const sqSeen = { order: 0, reqs: new Set() };
const sqOn = () => !!(window.ZPLATOONS && ZPLATOONS.PLATOONS.enabled);
const isMate = t => !!(platoon && t.sq && t.sq === platoon[0]);
const sqLead = () => !!(platoon && you && platoon[2] === you.id);
const spotless = O => !!(O.formation || O.loose);   // an order with no spot of its own
const sqOrders = () => (sqOn() ? ZPLATOONS.orderIds().map((id, i) => ({ id, i, O: ZPLATOONS.ORDERS[id] })) : []);
const fmtLeft = s => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} S`);
function takePlatoon(m) {
  platoon = m.sq || null;
  if (m.sql) platoonsSide = m.sql;
  if (m.sll) sideLines = m.sll;
  const me = platoon && you && platoon[3].find(q => q[0] === you.id), reqs = m.rq || [], o = me && platoon[4][me[7]];
  // a new order from your leader, or a new request for you in command: a short call
  if (o && o[5] !== sqSeen.order && !sqLead()) Sound.tone([520, 780], 0.05, 0.05);
  sqSeen.order = o ? o[5] : 0;
  if (reqs.some(r => !sqSeen.reqs.has(r[0]))) Sound.tone([880, 660, 880], 0.05, 0.05);
  sqSeen.reqs = new Set(reqs.map(r => r[0]));
  strikeReqs = reqs;
}
function pressPlatoon() {
  if (!sqOn() || !platoon || state !== 'play') return;
  sqUI = !sqUI;
  if (sqUI) buildUI = cmdUI = null;
  Sound.tone([sqUI ? 660 : 520], 0.03, 0.035);
}
// the platoon's orders, each once: { o, secs: the sections under it }
function sqCurrent() {
  const list = [];
  platoon[4].forEach((o, i) => { if (!o) return; const had = list.find(q => q.o[5] === o[5]); if (had) had.secs.push(i); else list.push({ o, secs: [i] }); });
  return list;
}
// its sections: { i, members, o: its order or 0 }
const sqSections = () => platoon[4].map((o, i) => ({ i, o, members: platoon[3].filter(m => m[7] === i) })).filter(s => s.members.length);
// why an order can't be given now ('' if it can)
function orderBlock(it) {
  if (phase) return 'BETWEEN BATTLES';
  if (!it.O.request) return '';
  if (!cmd || !cmd[1]) return 'NO COMMANDER';
  if (cmd[7]) return 'A BOT IS IN COMMAND';   // (bots don't take requests)
  if (cmd[2]) return 'YOU ARE IN COMMAND';
  return platoon[5] > 0 ? `AGAIN IN ${platoon[5]} S` : '';
}
// ---- the order wheel (a platoon's leader): point at a spot (the world or the minimap), hold the order key, flick toward
// an order and let go: it's given on that spot. Let go in the middle, or right click, and nothing is. The same gesture as
// the spotting wheel. It's for the whole platoon unless 1, 2.. or the mouse wheel picks a section. Its slots come from
// ZPLATOONS.ORDERS, the formations all under one that fans them out round the rim (push on out to pick one), with Clear in the middle of the list (straight down). ----
let orderWheel = null;       // { sx, sy: its centre, mx, my: the mouse when it opened, x, y: the spot, ax, ay: where the gun stays laid, sec: section (-1: all), fan: the slot fanned out (-1: none) }
const OW_R = 96, OW_R0 = 32, OW_FAN = 60, OW_STEP = 0.46;   // (fan: how deep, and each of its slots' angle)
function orderSlots() {
  const list = [];
  let forms = null;
  for (const it of sqOrders()) {
    const s = { id: it.id, it, label: it.O.short, name: it.O.name, color: it.O.color };
    if (!spotless(it.O)) { list.push(s); continue; }
    if (!forms) list.push(forms = { id: 'formation', label: 'FORMATION', name: 'Formation', color: s.color, subs: [] });
    forms.subs.push(s);
  }
  list.splice(Math.ceil(list.length / 2), 0, { id: 'clear', label: 'CLEAR', name: 'Drop the order', color: '#d0b070' });
  return list;
}
// why a slot can't be picked now ('' if it can)
const slotBlock = s => (s.subs ? slotBlock(s.subs[0]) : s.it ? orderBlock(s.it) : !platoon[4].some((o, i) => o && (orderWheel.sec < 0 || i === orderWheel.sec)) ? 'NO ORDER TO CLEAR' : '');
// the section the wheel's order is for: -1 all of them, then each in turn
function turnOrderSec(d) { const n = platoon[4].length + 1; orderWheel.sec = (orderWheel.sec + 1 + d + n) % n - 1; Sound.tone([620], 0.03, 0.03); }
// what's under the mouse: { i: the slot (-1: the middle, or the mouse hasn't moved yet), j: the one of its fan (-1: none) }
function orderSel() {
  const w = orderWheel, dx = mouse.x - w.sx, dy = mouse.y - w.sy, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx), slots = orderSlots(), n = slots.length;
  if (Math.hypot(mouse.x - w.mx, mouse.y - w.my) < 8 || d < OW_R0) { w.fan = -1; return { i: -1, j: -1 }; }
  const i = Math.floor(((a + Math.PI / 2 + Math.PI / n + TAU * 2) % TAU) / (TAU / n)), out = d > OW_R + 6;
  // (out past the rim an open fan keeps the mouse, as far round as it reaches)
  const fanAt = f => { const m = slots[f].subs.length, b = -Math.PI / 2 + f * TAU / n, j = Math.floor(Math.atan2(Math.sin(a - b), Math.cos(a - b)) / OW_STEP + m / 2); return j >= 0 && j < m ? j : -1; };
  if (out && w.fan >= 0 && fanAt(w.fan) >= 0) return { i: w.fan, j: fanAt(w.fan) };
  w.fan = slots[i].subs ? i : -1;
  return { i, j: out && w.fan >= 0 ? fanAt(i) : -1 };
}
// the slot picked (null: none). A fanned slot with none of its own picked gives its first.
function orderPicked() {
  const { i, j } = orderSel(), s = orderSlots()[i];
  return !s ? null : s.subs ? s.subs[Math.max(0, j)] : s;
}
function openOrderWheel() {
  if (!sqOn() || !platoon || !myTank() || markWheel) return;
  if (!sqLead()) { bigMessage('Only the platoon leader gives orders', 1.5); Sound.tone([196], 0.06, 0.04); return; }
  buildUI = cmdUI = sqUI = null;
  const p = cmdPoint(), g = mouseWorld(), m = OW_R + OW_FAN + 14;
  orderWheel = { sx: clamp(mouse.x, m, Math.max(m, W - m)), sy: clamp(mouse.y, m, Math.max(m, H - m)), mx: mouse.x, my: mouse.y,
    x: clamp(p.wx, 0, WORLD), y: clamp(p.wy, 0, WORLD), ax: g.wx, ay: g.wy, sec: -1, fan: -1 };
  Sound.tone([660], 0.03, 0.035);
}
function releaseOrderWheel() {
  if (!orderWheel) return;
  const s = orderPicked(), w = orderWheel, why = s && sqLead() ? slotBlock(s) : '';
  orderWheel = null;
  if (!s || !sqLead()) return;
  if (why) { bigMessage(why.charAt(0) + why.slice(1).toLowerCase(), 1.2); Sound.tone([196], 0.06, 0.04); return; }
  send({ t: 'platoon', do: 'order', k: s.id, x: Math.round(w.x), y: Math.round(w.y), s: w.sec });
  Sound.tone([740], 0.03, 0.035);
}
// the order picked on the wheel: { it, x, y, r } (an order on a capture point covers the whole point)
function sqAim() {
  if (!orderWheel || !sqLead()) return null;
  const s = orderPicked();
  if (!s || !s.it || spotless(s.it.O) || slotBlock(s)) return null;
  const it = s.it;
  let { x, y } = orderWheel, r = it.O.radius;
  if (!it.O.request) {
    const i = CAP_POINTS.findIndex((q, j) => !pointClosed(j) && Math.hypot(q.x - x, q.y - y) < q.r);
    if (i >= 0) { x = CAP_POINTS[i].x; y = CAP_POINTS[i].y; r = CAP_POINTS[i].r; }
  }
  return { it, x, y, r };
}
function drawOrderWheel() {
  const w = orderWheel;
  if (!w) return;
  if (state !== 'play' || !myTank() || !sqLead() || showBoard) { orderWheel = null; return; }
  const slots = orderSlots(), n = slots.length, { i: sel, j: sub } = orderSel(), cur = orderPicked();
  ctx.save();
  // one slot: from angle a0 to a1, radius r0 to r1
  const draw = (s, a0, a1, r0, r1, on) => {
    const am = (a0 + a1) / 2, dim = !!slotBlock(s);
    ctx.beginPath(); ctx.arc(w.sx, w.sy, on ? r1 + 6 : r1, a0 + 0.025, a1 - 0.025); ctx.arc(w.sx, w.sy, r0, a1 - 0.025, a0 + 0.025, true); ctx.closePath();
    ctx.fillStyle = on && !dim ? hexA(s.color, 0.45) : 'rgba(20,19,14,0.82)'; ctx.fill();
    ctx.strokeStyle = on && !dim ? s.color : 'rgba(231,220,177,0.3)'; ctx.lineWidth = 1.5; ctx.stroke();
    const lr = (r1 + r0) / 2 + (on ? 3 : 0), x = w.sx + Math.cos(am) * lr, y = w.sy + Math.sin(am) * lr - 6, d = on ? 8 : 7;
    ctx.globalAlpha = dim ? 0.4 : 1;
    ctx.beginPath();
    const F = s.subs ? ZPLATOONS.FORMATIONS.wedge || ZPLATOONS.FORMATIONS[s.subs[0].id] : s.it && ZPLATOONS.FORMATIONS[s.it.O.formation];
    if (F || (s.it && s.it.O.icon)) {   // a formation: its vehicles as dots, the leader's gold
      const at = F ? [[0, 0]] : s.it.O.icon;
      if (F) for (let i = 0; i < 3; i++) at.push(ZPLATOONS.formSpot(F, i));
      const mid = k => (Math.min(...at.map(p => p[k])) + Math.max(...at.map(p => p[k]))) / 2, mb = mid(0), mr = mid(1);
      at.forEach(([b, r], i) => { ctx.beginPath(); ctx.arc(x + (r - mr) * 5.5, y + (b - mb) * 5.5, i ? 2.1 : 2.8, 0, TAU); ctx.fillStyle = i ? s.color : '#f0d078'; ctx.fill(); });
    } else if (s.it) {   // an order: its marker's diamond
      ctx.moveTo(x, y - d); ctx.lineTo(x + d, y); ctx.lineTo(x, y + d); ctx.lineTo(x - d, y); ctx.closePath(); ctx.fillStyle = s.color; ctx.fill();
    } else {
      ctx.moveTo(x - 5, y - 5); ctx.lineTo(x + 5, y + 5); ctx.moveTo(x + 5, y - 5); ctx.lineTo(x - 5, y + 5);
      ctx.strokeStyle = s.color; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.stroke();
    }
    hudText(s.label, x, y + 17, 10, on ? '#fff' : '#e8e0c0', 'center', on ? 600 : 500);
    ctx.globalAlpha = 1;
  };
  slots.forEach((s, i) => { const a0 = -Math.PI / 2 - Math.PI / n + i * TAU / n; draw(s, a0, a0 + TAU / n, OW_R0, OW_R, i === sel); });
  const fan = slots[orderWheel.fan];
  if (fan) {
    const b = -Math.PI / 2 + orderWheel.fan * TAU / n - fan.subs.length * OW_STEP / 2;
    fan.subs.forEach((s, j) => draw(s, b + j * OW_STEP, b + (j + 1) * OW_STEP, OW_R + 9, OW_R + OW_FAN, j === Math.max(0, sub)));
  }
  ctx.fillStyle = 'rgba(20,19,14,0.85)'; ctx.beginPath(); ctx.arc(w.sx, w.sy, OW_R0 - 3, 0, TAU); ctx.fill();
  hudText(w.sec < 0 ? 'PLATOON' : `SECTION ${w.sec + 1}`, w.sx, w.sy, 11, w.sec < 0 ? '#f0d078' : PLATOON_COL, 'center', 600);
  if (platoon[4].length > 1) hudText(`${platoon[4].map((_, i) => i + 1).join(' / ')} OR MOUSE WHEEL: ONE SECTION`, w.sx, w.sy - OW_R - (w.fan >= 0 ? OW_FAN : 0) - 18, 10, '#b9b195', 'center', 500);
  // under it: what the picked order does, or why it can't be given
  const why = cur && slotBlock(cur);
  const text = why || (cur ? (cur.it ? (spotless(cur.it.O) ? `${cur.name}: ${cur.it.O.desc}` : cur.it.O.desc) : cur.name) : 'Flick toward an order, then let go');
  hudText(text, w.sx, w.sy + OW_R + (fan ? OW_FAN : 0) + 20, 12, why ? '#ff9a7a' : '#f0e8c8', 'center', 500);
  ctx.restore();
}
addEventListener('keydown', e => {
  if (!isKey(e.key.toLowerCase(), 'orders') || e.repeat || state !== 'play' || escOpen() || showBoard || e.target.tagName === 'INPUT') return;
  openOrderWheel();
});
addEventListener('keyup', e => { if (isKey(e.key.toLowerCase(), 'orders')) releaseOrderWheel(); });
addEventListener('blur', () => { orderWheel = null; });
addEventListener('keydown', e => {   // capture: ahead of the Esc menu while the wheel or the panel is up
  if (orderWheel && /^[1-9]$/.test(e.key) && state === 'play') {   // a section (again: the whole platoon), not a round
    const i = +e.key - 1;
    e.stopImmediatePropagation();
    if (!e.repeat && i < platoon[4].length) { orderWheel.sec = orderWheel.sec === i ? -1 : i; Sound.tone([620], 0.03, 0.03); }
    return;
  }
  if ((!sqUI && !orderWheel) || e.key !== 'Escape' || state !== 'play' || e.target.tagName === 'INPUT' || escOpen()) return;
  e.preventDefault(); e.stopImmediatePropagation(); sqUI = orderWheel = null;
}, true);
// mouse: true if the platoon panel took the event
function sqMouseDown(e) {
  if (orderWheel) { if (e.button === 2) orderWheel = null; return true; }   // (right click: never mind)
  if (!sqUI) return false;
  if (e.button === 2) { sqUI = null; return true; }
  if (e.button !== 0) return false;
  const c = sqCards.find(b => mouse.x >= b.x && mouse.x <= b.x + b.w && mouse.y >= b.y && mouse.y <= b.y + b.h);
  if (c) {
    Sound.tone([620], 0.03, 0.03);
    if (c.k === 'stepdown') send({ t: 'platoon', do: 'stepdown' });
    else if (c.k === 'join') send({ t: 'platoon', do: 'join', id: c.id });
    else if (c.k === 'new') send({ t: 'platoon', do: 'new' });
    else if (c.k === 'line') send({ t: 'platoon', do: 'line', line: c.line });
    return true;
  }
  return false;
}
function drawStar(c, x, y, r, col) {
  c.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  c.closePath(); c.fillStyle = col; c.fill();
  c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 1; c.stroke();
}
// in the world: your platoon's order, your platoon's open strike request, the requests you have to answer in command,
// and the order picked on the wheel
function drawPlatoonWorld() {
  if (!sqOn() || !platoon || !you) return;
  const sc = Math.max(0.4, cam.scale), list = sqOrders(), pulse = 0.5 + 0.5 * Math.sin(now * 4);
  const ring = (x, y, r, col, dash, fill) => {
    if (!inView(x, y, r)) return;
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = hexA(col, fill); ctx.fill();
    ctx.strokeStyle = hexA(col, 0.85); ctx.lineWidth = 3 / sc; ctx.setLineDash(dash.map(d => d / sc)); ctx.stroke();
    ctx.restore();
  };
  for (const { o } of sqCurrent()) if (list[o[0]] && !spotless(list[o[0]].O)) ring(o[1], o[2], o[3], list[o[0]].O.color, [18, 12], 0.04 + 0.04 * pulse);
  const S = ZPLATOONS.ORDERS.strike;
  if (platoon[6]) ring(platoon[6][0], platoon[6][1], S.radius, S.color, [8, 8], 0.06);
  if (cmd && cmd[2]) for (const r of strikeReqs) ring(r[1], r[2], S.radius, S.color, [8, 8], 0.06 + 0.06 * pulse);
  const a = sqAim();
  if (a) ring(a.x, a.y, a.r, a.it.O.color, [], 0.12);
}
// the same on the minimap (x, y: its top left, k: its scale)
function drawPlatoonMinimap(x, y, k) {
  if (!sqOn() || !platoon || !you) return;
  const list = sqOrders(), S = ZPLATOONS.ORDERS.strike;
  const ring = (wx, wy, r, col, w) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(x + wx * k, y + wy * k, Math.max(5, r * k), 0, TAU); ctx.stroke(); };
  ctx.save(); ctx.globalAlpha = 1;
  for (const { o } of sqCurrent()) if (list[o[0]] && !spotless(list[o[0]].O)) ring(o[1], o[2], o[3], list[o[0]].O.color, 2);
  if (platoon[6]) ring(platoon[6][0], platoon[6][1], S.radius, S.color, 1.5);
  if (cmd && cmd[2]) for (const r of strikeReqs) ring(r[1], r[2], S.radius, S.color, 2);
  const a = sqAim();
  if (a) ring(a.x, a.y, a.r, a.it.O.color, 1.5);
  ctx.restore();
}
// a marker on the screen for a spot in the world: a diamond on it with a label, or at the screen's edge, pointing
// at it, when it's off screen
function edgeMarker(wx, wy, col, label) {
  let sx = W / 2 + (wx - cam.x) * cam.scale, sy = H / 2 + (wy - cam.y) * cam.scale;
  const off = sx < 40 || sx > W - 40 || sy < 40 || sy > H - 40;
  ctx.save();
  if (off) {
    const ang = Math.atan2(wy - cam.y, wx - cam.x), ux = Math.cos(ang), uy = Math.sin(ang);
    const tx = clamp(sx, 14, W - 14), ty = clamp(sy, 14, H - 14), AL = 12, AW = 7;
    ctx.fillStyle = col; ctx.beginPath();
    ctx.moveTo(tx, ty); ctx.lineTo(tx - ux * AL - uy * AW, ty - uy * AL + ux * AW); ctx.lineTo(tx - ux * AL + uy * AW, ty - uy * AL - ux * AW);
    ctx.closePath(); ctx.fill();
    sx = tx - ux * 28; sy = ty - uy * 28;
  }
  const s = 8;
  ctx.fillStyle = col; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(sx, sy - s); ctx.lineTo(sx + s, sy); ctx.lineTo(sx, sy + s); ctx.lineTo(sx - s, sy); ctx.closePath(); ctx.fill(); ctx.stroke();
  hudText(label, sx, sy - s - 9, 11, col, 'center', 600);
  ctx.restore();
}
// one platoon member: leader's star, insignia, name, and their vehicle (or KO)
function sqMemberRow(m, x, y, w) {
  const [id, name, rank, nat, ci, alive, bot] = m, me = you && id === you.id, c = ci >= 0 ? clsByIdx(ci) : null;
  if (platoon[2] === id) drawStar(ctx, x + 5, y, 5.5, '#f0d078');
  drawInsignia(ctx, nat, rank, x + 19, y, 13);
  hudText(name, x + 31, y, 12, !alive ? '#7d7766' : me ? '#ffffff' : PLATOON_COL, 'left', me ? 600 : 500);
  ctx.font = `${me ? 600 : 500} 12px Oswald, Impact, sans-serif`;
  if (bot) hudText('AI', x + 35 + ctx.measureText(name).width, y + 1, 8, '#8d8668', 'left', 500);
  hudText(!alive ? 'KNOCKED OUT' : c ? c.name : '', x + w, y, 10, !alive ? '#d08a6a' : '#a99f78', 'right', 400);
}
function drawPlatoonHud() {
  sqCards = [];
  if (!sqOn() || !platoon || !you || state !== 'play') { sqUI = null; return; }
  const list = sqOrders(), sections = sqSections(), members = platoon[3], lead = sqLead(), key = keyLabel(SET.keys.platoon || 'g').toUpperCase(), ordKey = keyLabel(SET.keys.orders || 'e').toUpperCase();
  // markers: your platoon's order, its open request, and in command the requests to answer
  for (const { o, secs } of sqCurrent()) if (list[o[0]] && !spotless(list[o[0]].O)) edgeMarker(o[1], o[2], list[o[0]].O.color, `${list[o[0]].O.short}${secs.length < platoon[4].length ? ` · SECTION ${secs.map(i => i + 1).join(', ')}` : ''} · ${fmtLeft(o[4])}`);
  // a section's heading: its number, and its order
  const secHead = (s, x, y, w) => {
    hudText(`SECTION ${s.i + 1}`, x, y, 9, '#8d8668', 'left', 600);
    const it = s.o && list[s.o[0]];
    if (it) hudText(it.O.short + (s.o[4] >= 0 ? ` · ${fmtLeft(s.o[4])}` : ''), x + w, y, 9, it.O.color, 'right', 600);
  };
  if (cmd && cmd[2]) for (const r of strikeReqs) edgeMarker(r[1], r[2], ZPLATOONS.ORDERS.strike.color, `STRIKE? · ${r[3].toUpperCase()}`);
  else if (platoon[6]) edgeMarker(platoon[6][0], platoon[6][1], ZPLATOONS.ORDERS.strike.color, `STRIKE REQUESTED · ${platoon[6][2]} S`);
  const box = (x, y, w, h, on, dim) => {
    ctx.fillStyle = on ? 'rgba(40,36,22,0.88)' : 'rgba(16,16,12,0.78)'; rrect(ctx, x, y, w, h, 6); ctx.fill();
    ctx.strokeStyle = on ? 'rgba(240,208,120,0.7)' : dim ? 'rgba(230,224,192,0.08)' : 'rgba(230,224,192,0.2)'; ctx.lineWidth = 1; rrect(ctx, x, y, w, h, 6); ctx.stroke();
  };
  const px = 16;
  if (!sqUI) {
    // the roster (the build panel has the left edge while it's open)
    if (buildUI) return;
    const rw = 236, y0 = 112, rh = 28 + members.length * 18 + sections.length * 15 + (lead ? 16 : 0);
    box(px, y0, rw, rh, false);
    hudText(`PLATOON ${platoon[1].toUpperCase()}${platoon[7] ? ` · LINE ${platoon[7]}` : ''}`, px + 10, y0 + 13, 12, PLATOON_COL, 'left', 600);
    hudText(`[${key}] PLATOON`, px + rw - 10, y0 + 13, 9, '#8d8668', 'right', 500);
    let ry = y0 + 31;
    for (const s of sections) {
      secHead(s, px + 10, ry, rw - 20); ry += 15;
      for (const m of s.members) { sqMemberRow(m, px + 10, ry, rw - 20); ry += 18; }
    }
    if (lead) hudText(`HOLD [${ordKey}] ORDERS`, px + 10, ry, 9, '#8d8668', 'left', 500);
    return;
  }
  // the panel
  const pw = 284, others = platoonsSide.filter(q => q[0] !== platoon[0]), size = ZPLATOONS.PLATOONS.size;
  const otherPlayers = members.filter(m => !m[6] && m[0] !== you.id).length;
  const btnH = 24, gap = 4;
  const lineRow = platoon[7] ? 30 : 0;   // attacking: its line (the leader picks it here)
  const ph = 34 + members.length * 20 + sections.length * 16 + 8 + lineRow
    + (lead ? otherPlayers ? btnH + gap : 0 : 22)
    + 22 + others.length * (btnH + gap) + btnH + gap + 34;
  const py = Math.round(clamp(H * 0.42 - ph / 2, 100, Math.max(100, H - ph - 20)));
  ctx.fillStyle = 'rgba(14,14,10,0.86)'; rrect(ctx, px, py, pw, ph, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(230,224,192,0.22)'; ctx.lineWidth = 1; rrect(ctx, px, py, pw, ph, 8); ctx.stroke();
  let y = py + 18;
  hudText(`PLATOON ${platoon[1].toUpperCase()}`, px + 14, y, 15, PLATOON_COL, 'left', 600);
  hudText(lead ? 'YOU LEAD' : '', px + pw - 14, y, 10, '#f0d078', 'right', 600);
  y += 22;
  for (const s of sections) {
    secHead(s, px + 14, y, pw - 28); y += 16;
    for (const m of s.members) { sqMemberRow(m, px + 14, y, pw - 28); y += 20; }
  }
  y += 8;
  if (lineRow) {
    hudText('ATTACK LINE', px + 14, y + 12, 11, '#f0d078', 'left', 600);
    const opts = lead ? sideLines : [platoon[7]], bw = 34;
    opts.forEach((L, j) => {
      const bx = px + pw - 10 - (opts.length - j) * (bw + 4), on = L === platoon[7];
      box(bx, y, bw, 24, on);
      if (lead) sqCards.push({ k: 'line', line: L, x: bx, y, w: bw, h: 24 });
      hudText(L, bx + bw / 2, y + 12, 13, on ? '#f0e8c8' : '#a99f78', 'center', 600);
    });
    y += lineRow;
  }
  const button = (k, label, col, extra = {}) => {
    box(px + 10, y, pw - 20, btnH, false);
    sqCards.push(Object.assign({ k, x: px + 10, y, w: pw - 20, h: btnH }, extra));
    hudText(label, px + pw / 2, y + btnH / 2, 11, col, 'center', 500);
    y += btnH + gap;
  };
  if (lead) {
    if (otherPlayers) button('stepdown', 'HAND THE LEAD TO ANOTHER PLAYER', '#d08a6a');
  } else {
    const L = members.find(m => m[0] === platoon[2]);
    hudText(L ? `LED BY ${L[1].toUpperCase()}` : '', px + 14, y + 8, 11, '#b9b195', 'left', 500); y += 22;
  }
  hudText('PLATOONS', px + 14, y + 8, 11, '#f0d078', 'left', 600); y += 22;
  for (const q of others) {
    const full = q[2] >= size && q[4] >= size;   // full of players: no room (a bot would make way)
    box(px + 10, y, pw - 20, btnH, false, full);
    if (!full) sqCards.push({ k: 'join', id: q[0], x: px + 10, y, w: pw - 20, h: btnH });
    hudText(q[1].toUpperCase(), px + 20, y + btnH / 2, 12, full ? '#7d7766' : '#e8dfb8', 'left', 600);
    hudText(`${q[2]}/${size} · ${q[3]}${q[5] ? ` · LINE ${q[5]}` : ''}`, px + 120, y + btnH / 2, 10, '#a99f78', 'left', 400);
    hudText(full ? 'FULL' : 'JOIN', px + pw - 20, y + btnH / 2, 10, full ? '#7d7766' : PLATOON_COL, 'right', 600);
    y += btnH + gap;
  }
  button('new', 'FORM A NEW PLATOON', '#e8dfb8');
  hudText(lead ? `HOLD [${ordKey}] TO GIVE ORDERS` : 'ONLY THE LEADER GIVES ORDERS', px + pw / 2, y + 8, 10, '#e8dfb8', 'center', 500);
  hudText(`RIGHT CLICK OR [${key}] CLOSES`, px + pw / 2, y + 22, 9, '#a99f78', 'center', 400);
}
// one nation's ground-attack aircraft from above (command.js AIRCRAFT), nose along +x, centred on (0, 0);
// shadow: only its outline, as a flat dark patch
function drawAircraft(c, A, shadow) {
  const L = A.len, hs = A.span / 2, [cr, ct] = A.chord, le = L * A.wingX, tipLE = le - A.sweep, tipTE = tipLE - ct;
  const tf = c.getTransform(), lw = Math.min(0.8, 1.5 / Math.max(0.01, Math.hypot(tf.a, tf.b) / DPR));   // outlines ~1.5 px when drawn big
  const paint = col => {
    c.fillStyle = shadow ? 'rgba(0,0,0,0.22)' : col; c.fill();
    if (!shadow) { c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = lw; c.stroke(); }
  };
  // a pair of flying surfaces in one outline: root leading edge at x0 with chord r, tips (half span h) of chord t,
  // swept back by sw
  const surface = (x0, r, t, h, sw, round) => {
    const a = x0 - sw, b = a - t;
    c.beginPath(); c.moveTo(x0, 0);
    for (const s of [-1, 1]) {
      if (s === 1) c.lineTo(x0 - r, 0);
      const [p, q] = s === -1 ? [a, b] : [b, a];
      c.lineTo(p, s * h * (round ? 0.96 : 1));
      if (round) c.quadraticCurveTo((a + b) / 2, s * h * 1.06, q, s * h * 0.96); else c.lineTo(q, s * h);
      if (s === -1) c.lineTo(x0 - r, 0);
    }
    c.closePath();
  };
  // the mottle on top of the camouflage, inside the current path
  const mottle = blobs => {
    if (shadow) return;
    c.save(); c.clip(); c.fillStyle = A.under;
    for (const [x, y, rx, ry] of blobs) { c.beginPath(); c.ellipse(x, y, rx, ry, 0.5, 0, TAU); c.fill(); }
    c.restore();
  };
  // black and white invasion stripes across x from x0 to x1, over |y| from y0 to y1, inside the current path
  const stripes = (x0, x1, y0, y1, across) => {
    c.save(); c.clip();
    for (let i = 0; i < 5; i++) {
      c.fillStyle = i % 2 ? '#141414' : '#ecebe4';
      if (across) { const w = (x1 - x0) / 5; c.fillRect(x0 + i * w, -y1, w, y1 * 2); }
      else { const w = (y1 - y0) / 5; for (const s of [-1, 1]) c.fillRect(x1, s === -1 ? -y0 - (i + 1) * w : y0 + i * w, x0 - x1, w); }
    }
    c.restore();
  };
  // wings
  surface(le, cr, ct, hs, A.sweep, A.tip === 'round'); paint(A.color);
  mottle([[le - cr * 0.5, -hs * 0.55, hs * 0.18, cr * 0.35], [tipLE - ct * 0.4, hs * 0.75, hs * 0.14, ct * 0.4], [le - cr * 0.6, hs * 0.25, hs * 0.1, cr * 0.3]]);
  if (!shadow && A.stripes) { surface(le, cr, ct, hs, A.sweep, A.tip === 'round'); stripes(le + 2, tipTE - 4, hs * 0.28, hs * 0.5, false); }
  // tailplane
  const tx = -L * 0.36, th = A.tail / 2;
  surface(tx, 6, 3.5, th, 1.5, A.tip === 'round'); paint(A.color);
  // fuselage: a blunt round cowling (radial) or a long tapering nose (inline), widest at the cockpit
  const nw = A.noseW / 2, bw = A.body / 2, nx = L / 2;
  c.beginPath(); c.moveTo(nx, -nw);
  c.quadraticCurveTo(L * 0.18, -bw, L * 0.02, -bw);
  c.quadraticCurveTo(-L * 0.28, -bw * 0.7, -L / 2, -1.3);
  c.lineTo(-L / 2, 1.3);
  c.quadraticCurveTo(-L * 0.28, bw * 0.7, L * 0.02, bw);
  c.quadraticCurveTo(L * 0.18, bw, nx, nw);
  c.closePath(); paint(A.color);
  mottle([[L * 0.2, -bw * 0.4, L * 0.08, bw * 0.5], [-L * 0.2, bw * 0.3, L * 0.1, bw * 0.45]]);
  if (shadow) return;
  if (A.stripes) { c.beginPath(); c.rect(-L * 0.32, -bw, L * 0.14, bw * 2); stripes(-L * 0.32, -L * 0.18, 0, bw, true); }
  if (A.band) { c.fillStyle = A.band; c.fillRect(-L * 0.27, -bw * 0.62, 3, bw * 1.24); }
  // the nose: a radial's dark cowling ring, or an inline's spinner; and the propeller's blur
  if (A.nose === 'radial') {
    c.fillStyle = '#2a2b27'; c.beginPath(); c.ellipse(nx - 0.6, 0, 1.8, nw, 0, 0, TAU); c.fill();
    c.fillStyle = A.spinner; c.beginPath(); c.arc(nx + 0.6, 0, nw * 0.35, 0, TAU); c.fill();
  } else {
    c.fillStyle = A.spinner; c.beginPath(); c.moveTo(nx + 4, 0); c.lineTo(nx, -nw * 0.75); c.lineTo(nx, nw * 0.75); c.closePath(); c.fill();
  }
  c.fillStyle = 'rgba(225,222,210,0.28)'; c.beginPath(); c.ellipse(nx + 1.5, 0, 1.1, A.span * 0.16, 0, 0, TAU); c.fill();
  // canopy
  const cl = 4.5 * (A.canopy || 1);
  c.fillStyle = 'rgba(150,180,190,0.85)'; c.strokeStyle = 'rgba(30,35,35,0.7)'; c.lineWidth = 0.6;
  c.beginPath(); c.ellipse(L * 0.04 - (cl - 4.5) / 2, 0, cl, bw * 0.5, 0, 0, TAU); c.fill(); c.stroke();
  // national markings, out on each wing
  const f = 0.66, mx = le - A.sweep * f - (cr + (ct - cr) * f) / 2, m = (cr + (ct - cr) * f) * 0.38;
  for (const s of [-1, 1]) drawAirMark(c, A.mark, mx, s * hs * f, m);
}
function starPath(c, x, y, R, r) {
  c.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? r : R; c.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k); }
  c.closePath();
}
function drawAirMark(c, kind, x, y, m) {
  c.save(); c.translate(x, y);
  if (kind === 'cross') {   // the Balkenkreuz: black, edged white
    for (const [col, w, l] of [['#f0f0ea', m * 0.62, m * 1.1], ['#151515', m * 0.36, m * 0.95]]) { c.fillStyle = col; c.fillRect(-l, -w / 2, l * 2, w); c.fillRect(-w / 2, -l, w, l * 2); }
  } else if (kind === 'redstar') {
    starPath(c, 0, 0, m * 1.15, m * 0.46); c.fillStyle = '#f0f0ea'; c.fill();
    starPath(c, 0, 0, m * 0.95, m * 0.38); c.fillStyle = '#c0281e'; c.fill();
  } else if (kind === 'usstar') {   // star and bars
    c.fillStyle = '#f0f0ea'; c.fillRect(-m * 0.45, -m * 1.5, m * 0.9, m * 3);
    c.fillStyle = '#1f2f5e'; c.beginPath(); c.arc(0, 0, m * 0.85, 0, TAU); c.fill();
    starPath(c, 0, 0, m * 0.8, m * 0.32); c.fillStyle = '#f0f0ea'; c.fill();
  } else if (kind === 'roundel') {   // upper-wing roundel: blue and red
    c.fillStyle = '#1f2f5e'; c.beginPath(); c.arc(0, 0, m, 0, TAU); c.fill();
    c.fillStyle = '#a8282a'; c.beginPath(); c.arc(0, 0, m * 0.45, 0, TAU); c.fill();
  } else if (kind === 'fasces') {   // the fasces roundel: white, black ring
    c.fillStyle = '#151515'; c.beginPath(); c.arc(0, 0, m * 0.85, 0, TAU); c.fill();
    c.fillStyle = '#f0f0ea'; c.beginPath(); c.arc(0, 0, m * 0.65, 0, TAU); c.fill();
    c.fillStyle = '#151515'; c.fillRect(-m * 0.1, -m * 0.45, m * 0.2, m * 0.9);
  }
  c.restore();
}
// a flight of up to four in a finger-four: [ahead, to the side], in wingspans
const PLANE_MAX = () => ZCOMMAND.FORMATION.length;   // a formation's places (command.js FORMATION, formSlot)
// One aircraft of a flight `el` seconds after the order (command.js FLIGHT_SHOW): where it is, its heading, how high it
// flies (x PLANE_H) and how solid it's drawn. sp: its formation's gap (world units per wingspan).
const smooth01 = v => { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); };
function planeAt(P, i, el, sp) {
  const F = ZCOMMAND.FLIGHT_SHOW || {}, S = ZCOMMAND.STRIKES[P.k] || {};
  const delay = S.delay != null ? S.delay : 0, over = delay + (S.length || 0) / P.v;   // reaching the area, leaving it
  const formedAt = delay - (S.strafe ? S.strafe.time : 0) - (F.formed || 0), showAt = formedAt - (F.formUp || 0);
  const breakAt = over + (F.breakAfter || 0);
  const ca = Math.cos(P.a), sa = Math.sin(P.a), [fx, fy] = ZCOMMAND.formSlot(i, P.n || 1);
  // forming up: loose and strung out at first (k 1), in formation from formedAt (k 0)
  const k = 1 - smooth01((el - showAt) / Math.max(0.01, formedAt - showAt));
  let along = P.v * el + fx * sp - k * (F.lag || 0) * sp * Math.hypot(fx, fy);
  let side = fy * sp * (1 + ((F.loose || 1) - 1) * k);
  let h = 1 + (F.high || 0) * k;
  // breaking up: a turn of its own (rate w, outward: the side it flies on; the leader the other way from the
  // first wingman), climbing away
  const u = el - breakAt;
  if (u > 0) {
    const n = Math.max(1, (P.n || 1) - 1), T = F.turn || [0.5, 1], w = T[0] + (T[1] - T[0]) * (i / n);
    const dir = fy ? Math.sign(fy) : i % 2 ? -1 : 1, R = P.v / w;
    along += R * Math.sin(w * u) - P.v * u;
    side += dir * R * (1 - Math.cos(w * u));
    h += (F.climb || 0) * u;
  }
  const a = clamp((el - showAt) / Math.max(0.01, F.fadeIn || 0.01), 0, 1) * (1 - clamp(u / Math.max(0.01, F.fadeOut || 0.01), 0, 1));
  return { x: P.x0 + ca * along - sa * side, y: P.y0 + sa * along + ca * side, h, a };
}
// an aircraft (or its shadow) drawn once onto its own canvas: faded as one piece, its parts don't show through
// each other. R: pixels per unit, enough for the closest zoom.
const planeSprites = new Map();
function planeSprite(A, shadow) {
  const key = A.name + (shadow ? ':shadow' : '');
  let sp = planeSprites.get(key);
  if (!sp) {
    const R = 12, m = 12, w = Math.ceil((A.len + 2 * m) * R), h = Math.ceil((A.span + 2 * m) * R);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const c = cv.getContext('2d'); c.translate(w / 2, h / 2); c.scale(R, R); drawAircraft(c, A, shadow);
    sp = { cv, w: w / R, h: h / R }; planeSprites.set(key, sp);
  }
  return sp;
}
function drawPlanes() {
  for (const [id, P] of planesV) {
    const el = now - P.t0;
    if (el > P.d) { planesV.delete(id); continue; }
    const AC = ZCOMMAND.AIRCRAFT, A = AC[P.na] || AC[leadNation(P.t)] || Object.values(AC)[0];
    const lead = planeAt(P, 0, el, 0);
    if (!P.warned && lead.a > 0.3 && you && P.t !== you.team && Math.hypot(lead.x - cam.x, lead.y - cam.y) < 1800) { P.warned = true; bigMessage('ENEMY AIRCRAFT OVERHEAD', 2.5, null, { color: '#ff4a3a' }); }
    // the warning flyby, for anyone looking at the target area (either side), once
    if (P.fb && !P.fbDone && el >= P.fb[0]) { P.fbDone = true; if (Math.hypot(P.tx - cam.x, P.ty - cam.y) < P.fb[1]) startFlyby(P, A); }
    if (!inView(lead.x, lead.y, 2500)) continue;
    for (const shadow of [true, false]) {
      for (let i = 0; i < Math.min(PLANE_MAX(), P.n || 1); i++) {
        // in the air: bigger, nearer the camera (AIR_NEAR), and so is the gap between them; shadows to scale
        const z = ZCOMMAND.AIR_SCALE * (shadow ? 1 : ZCOMMAND.AIR_NEAR || 1), sp = A.span * z;
        const p = planeAt(P, i, el, sp), q = planeAt(P, i, el + 0.05, sp);   // (its heading: the way it's going)
        if (p.a <= 0.01) continue;
        // higher up: the aircraft further up the screen and a little smaller, its shadow fainter
        const lift = shadow ? 0 : PLANE_H * p.h, zz = shadow ? z : z / (1 + (p.h - 1) * 0.35);
        ctx.save(); ctx.globalAlpha = p.a * (shadow ? 1 / (1 + (p.h - 1) * 0.8) : 1);
        ctx.translate(p.x, p.y - lift); ctx.rotate(Math.atan2(q.y - p.y, q.x - p.x));
        ctx.scale(zz, zz);
        if (ctx.globalAlpha >= 0.999) drawAircraft(ctx, A, shadow);
        else { const sp = planeSprite(A, shadow); ctx.drawImage(sp.cv, -sp.w / 2, -sp.h / 2, sp.w, sp.h); }
        ctx.restore();
      }
    }
  }
}
// The warning flyby (command.js STRIKES flyby): the flight roars across the screen corner to corner, huge and
// low, along whichever diagonal is nearest their heading, with a loud engine pass and a jolt. Screen space, over
// the world and under the HUD.
let flybys = [];
function startFlyby(P, A) {
  const sx = Math.cos(P.a) < 0 ? -1 : 1, sy = Math.sin(P.a) < 0 ? -1 : 1;
  flybys.push({ t0: now, dur: P.fb[2], A, n: P.n || 1, sx, sy });
  // heard along the same path as drawFlybys draws it (screen pixels), just over your head: a scream building in,
  // a slam as they cross the middle, the pitch falling away as they go
  const dur = P.fb[2], T = dur + 0.6, N = 64, g = new Float32Array(N);
  const span = Math.min(W, H) * 0.45, half = Math.hypot(W, H) / 2, ux = sx * W / (2 * half), uy = sy * H / (2 * half);
  const d0 = -(half + span), v = (2 * half + 4 * span) / dur, alt = half * 0.7;
  const pos = tt => { const d = d0 + v * tt; return [ux * d, uy * d, alt]; };
  for (let i = 0; i < N; i++) {
    const tt = T * i / (N - 1), d = d0 + v * tt;
    g[i] = 0.0001 + 0.95 * (alt / Math.hypot(d, alt)) * Math.min(1, i / 3, (N - 1 - i) / 6);
  }
  Sound.planes(g, T, P.n || 1, planePass(N, T, pos, v / 0.42, alt * 2.5));
  cam.shake = Math.min(18, cam.shake + 8);
}
function drawFlybys() {
  flybys = flybys.filter(f => now - f.t0 < f.dur);
  for (const f of flybys) {
    const p = (now - f.t0) / f.dur, A = f.A;
    const span = Math.min(W, H) * 0.45, k = span / A.span;   // each aircraft's wingspan on screen
    const half = Math.hypot(W, H) / 2, ang = Math.atan2(f.sy * H, f.sx * W), ux = Math.cos(ang), uy = Math.sin(ang);
    // the lead flies from beyond one corner to far enough past the other that the whole flight has gone
    const d = lerp(-(half + span), half + 3 * span, p), lx = W / 2 + ux * d, ly = H / 2 + uy * d;
    for (const pass of ['shadow', 'ghost', 'plane']) {
      for (let i = 0; i < Math.min(PLANE_MAX(), f.n); i++) {
        const [fx, fy] = ZCOMMAND.formSlot(i, f.n);
        const ox = fx * span, oy = fy * span;
        let x = lx + ux * ox - uy * oy, y = ly + uy * ox + ux * oy;
        if (pass === 'shadow') { x += span * 0.3; y += span * 0.45; }
        for (const g of pass === 'ghost' ? [0.16, 0.08] : [0]) {   // a smear behind it: it's going fast
          ctx.save();
          ctx.globalAlpha = pass === 'ghost' ? 0.18 : 1;
          ctx.translate(x - ux * span * g, y - uy * span * g); ctx.rotate(ang);
          ctx.scale(k * (pass === 'shadow' ? 0.85 : 1), k * (pass === 'shadow' ? 0.85 : 1));
          drawAircraft(ctx, A, pass === 'shadow');
          ctx.restore();
        }
      }
    }
  }
}
// Strafing (the 'sf' events): each round flies from the aircraft, up in the air, down to where it lands, one after
// another along the burst, drawn as the rounds of the aircraft's own guns are on the ground (command.js AIRCRAFT
// guns): an autocannon's as a small shell's tracer, a machine gun's as an MG tracer. Where they land: an autocannon
// round's spark, flash and puff, an MG round's spurt of dirt; and each kind of gun heard firing.
const STRAFE_FLY = 0.2, STRAFE_STEP = 0.035;   // a round's flight time, and the gap between rounds
let strafesV = [];
const strafeGuns = na => { const A = window.ZCOMMAND && ZCOMMAND.AIRCRAFT[na]; return (A && A.guns && A.guns.length) ? A.guns : [['mg', 12.7]]; };
function strafeFx(e) {
  const guns = strafeGuns(e.na);
  strafesV.push({ sx: e.sx, sy: e.sy - PLANE_H, p: e.p, t0: now, hit: 0, team: e.t, guns, f: e.f, i: e.i || 0, o: [] });
  for (const [kind, cal] of guns.filter((g, i) => guns.findIndex(h => h[0] === g[0] && h[1] === g[1]) === i)) {   // each gun once
    if (kind === 'cannon') { const S = clamp(Math.pow(cal / 75, 0.55), 0.45, 1.75); soundAt('cannon', e.sx, e.sy, 0.75, S, false, { mm: cal, v: 1.5 }); }
    else soundAt('mg', e.sx, e.sy, 0.9, 1, false, { cal });
  }
}
// where a strafing aircraft's guns are now, as drawn in the air (its nose, PLANE_H up the screen); without its
// flight (joined after it was ordered) the spot the server fired from
function strafeMuzzle(f) {
  const P = planesV.get(f.f);
  if (!P) return { x: f.sx, y: f.sy };
  const AC = ZCOMMAND.AIRCRAFT, A = AC[P.na] || AC[leadNation(P.t)] || Object.values(AC)[0];
  const el = now - P.t0, z = ZCOMMAND.AIR_SCALE * (ZCOMMAND.AIR_NEAR || 1), sp = A.span * z;
  const p = planeAt(P, f.i, el, sp), q = planeAt(P, f.i, el + 0.05, sp), a = Math.atan2(q.y - p.y, q.x - p.x);
  const nose = A.len * z / (1 + (p.h - 1) * 0.35) * 0.5;
  return { x: p.x + Math.cos(a) * nose, y: p.y + Math.sin(a) * nose - PLANE_H * p.h };
}
function drawStrafes() {
  strafesV = strafesV.filter(f => now - f.t0 < STRAFE_FLY + f.p.length * STRAFE_STEP + 0.1);
  for (const f of strafesV) {
    f.p.forEach(([x, y], j) => {
      const q = (now - f.t0 - j * STRAFE_STEP) / STRAFE_FLY, [kind, cal] = f.guns[j % f.guns.length];
      if (q < 0) return;
      if (q >= 1) {   // landed, once
        if (f.hit <= j) {
          f.hit = j + 1;
          if (kind === 'cannon') {
            addP(x, y, 0, 0, 0.08, 10, '#fff1b8', 'flash');
            for (let n = 0; n < 3; n++) addP(x, y, rand(-90, 90), rand(-90, 90), rand(0.1, 0.25), 2.5, '#ffd27a', 'spark');
            addP(x, y, rand(-15, 15), rand(-15, 15), rand(0.6, 1), rand(7, 10), 'rgba(150,130,100,0.6)', 'smoke');
          } else {
            for (let n = 0; n < 2; n++) addP(x, y, rand(-30, 30), rand(-30, 30), rand(0.4, 0.7), rand(3, 6), 'rgba(140,120,90,0.6)', 'smoke');
            if (Math.random() < 0.4) addP(x, y, rand(-70, 70), rand(-70, 70), 0.12, 2.5, '#ffd27a', 'spark');
          }
        }
        return;
      }
      // a round in flight, as drawBullet draws one (a tracer, with no shell body: air: true): from where its
      // aircraft's guns were as it fired, down to where it lands; its trail grows with the way it has come (trav)
      const o = f.o[j] || (f.o[j] = strafeMuzzle(f));
      const dist = Math.hypot(x - o.x, y - o.y);
      drawBullet({ x: lerp(o.x, x, q), y: lerp(o.y, y, q), a: Math.atan2(y - o.y, x - o.x), team: f.team, air: true,
        kind: kind === 'cannon' ? 'shell' : 'mg', r: kind === 'cannon' ? 2.5 : cal >= 12 ? 4 : 3, trav: dist * q, mine: false });
    });
  }
}
// The shape of a pass, for Sound.planes: N samples over dur seconds of where the aircraft are from you, pos(tt) ->
// [dx (+ right), dy, dz] in some unit; mach the speed of sound in that unit per second (their speed over it sets
// how hard the pitch drops as they go over); nearR the distance at which they're on top of you. Gives the Doppler
// pitch ratio (from how fast they're closing), the pan, and how near they are, 0..1.
function planePass(N, dur, pos, mach, nearR) {
  const rate = new Float32Array(N), pan = new Float32Array(N), near = new Float32Array(N), dt = dur / (N - 1);
  const dist = tt => Math.hypot(...pos(tt));
  for (let i = 0; i < N; i++) {
    const tt = i * dt, [dx] = pos(tt), r = dist(tt), closing = (dist(tt - 0.02) - dist(tt + 0.02)) / 0.04;
    rate[i] = clamp(1 / (1 - clamp(closing / mach, -0.6, 0.6)), 0.55, 2);
    pan[i] = clamp(dx / Math.max(1, r) * 1.2, -0.9, 0.9);
    near[i] = clamp(1 - r / nearR, 0, 1);
  }
  return { rate, pan, near };
}
// aircraft heard as they pass: an engine drone, louder the nearer they come to where you are, its pitch dropping as
// they go over and sweeping from side to side
const PLANE_MACH = 3400, PLANE_ALT = 450;   // the speed of sound in world units per second; their height, for the sound
function planesHeard(e) {
  const N = Math.max(48, Math.ceil(e.d * 25)), g = new Float32Array(N);
  const ca = Math.cos(e.a), sa = Math.sin(e.a), lx = cam.x, ly = cam.y;   // where you are when they come in
  const pos = tt => [e.x0 + ca * e.v * tt - lx, e.y0 + sa * e.v * tt - ly, PLANE_ALT];
  for (let i = 0; i < N; i++) {
    const [dx, dy] = pos(e.d * i / (N - 1));
    const near = clamp(1 - Math.hypot(dx, dy) / 4500, 0, 1);
    g[i] = 0.0001 + near * near * 0.45 * Math.min(1, i / 4, (N - 1 - i) / 4);
  }
  Sound.planes(g, e.d, e.n || 1, planePass(N, e.d, pos, PLANE_MACH, 1600));
}
// the supply symbol: a little pyramid of three boxes (two side by side, one on top), solid white with a dark
// edge so it reads on anything; grey when dim. (x, y) its centre, s its size
function drawSupplyIcon(c, x, y, s, dim) {
  const b = s * 0.44, g = Math.max(1, s * 0.06);   // box size, gap between boxes
  const boxes = [[-b - g / 2, 0], [g / 2, 0], [-b / 2, -b - g]];   // top-left corners, bottom row then the top one
  c.save(); c.translate(x, y + s * 0.02);
  c.lineJoin = 'round';
  c.fillStyle = dim ? '#8d8a80' : '#ffffff'; c.strokeStyle = 'rgba(0,0,0,0.7)'; c.lineWidth = Math.max(1.5, s * 0.1);
  for (const [bx, by] of boxes) { c.beginPath(); c.rect(bx, by, b, b); c.stroke(); }
  for (const [bx, by] of boxes) {
    c.fillRect(bx, by, b, b);
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(bx + b * 0.2, by + b * 0.42, b * 0.6, Math.max(1, b * 0.16));   // the handle slot
    c.fillStyle = dim ? '#8d8a80' : '#ffffff';
  }
  c.restore();
}
// a picture of structure id, filling a box of size s at (x, y) (its top left): drawn as in the world, from above,
// facing up the screen
function drawStructThumb(id, x, y, s, dim) {
  const r = OB[id].r, k = (s * 0.36) / r;
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, s, s); ctx.clip();
  ctx.fillStyle = 'rgba(120,112,74,0.35)'; ctx.fillRect(x, y, s, s);   // a patch of ground
  ctx.translate(x + s / 2, y + s / 2 + s * 0.04); ctx.scale(k, k);
  if (dim) ctx.globalAlpha = 0.45;
  drawObstacle({ id: -1, type: id, x: 0, y: 0, a: -Math.PI / 2, gunA: -Math.PI / 2, grow: 1, hp: 1, r, team: you ? you.team : null, owner: null, ownerId: 0, ghost: true, thumb: true });
  ctx.restore();
}
// wrap text to width w (in the current font), at most max lines
function wrapText(s, w, max = 2) {
  const out = []; let line = '';
  for (const word of s.split(' ')) {
    const t = line ? line + ' ' + word : word;
    if (ctx.measureText(t).width > w && line) { out.push(line); line = word; } else line = t;
  }
  if (line) out.push(line);
  return out.slice(0, max);
}
// Support truck. Closed: a small badge on the left edge (supplies, the build key, any work in progress).
// Open: a panel down the left edge, one row per structure with its picture, cost and what it does; clear of the
// battle status at the top, the capture bar and readouts at the bottom centre, and the chat at the bottom left.
function drawSupportHud() {
  buildCards = [];
  if (!buildOk()) { buildUI = null; return; }
  const menu = buildMenu();
  if (!menu || !menu.length) return;
  const [left, prog, carry] = you.sv, key = keyLabel(SET.keys.build || 'b').toUpperCase();
  if (prog > 0) buildUI = null;
  const px = 16, pw = 268;
  const empty = menu.every(it => it.cost > left);
  if (!buildUI) {
    // the badge
    const bh = prog > 0 ? 58 : 44, by = Math.round(H * 0.42 - bh / 2);
    ctx.fillStyle = 'rgba(16,16,12,0.78)'; rrect(ctx, px, by, 176, bh, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(230,224,192,0.2)'; ctx.lineWidth = 1; rrect(ctx, px, by, 176, bh, 6); ctx.stroke();
    drawSupplyIcon(ctx, px + 20, by + 22, 20, !left);
    hudText(`${left}/${carry}`, px + 36, by + 16, 16, left ? '#f0e8c8' : '#ff9a7a', 'left', 600);
    hudText(prog > 0 ? `WORKING · [${key}] STOP` : empty ? 'RELOAD AT YOUR REAR' : `[${key}] BUILD`, px + 36, by + 32, 10, empty && !prog ? '#d08a6a' : '#b9b195', 'left', 500);
    if (prog > 0) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; rrect(ctx, px + 10, by + 44, 156, 7, 3); ctx.fill();
      ctx.fillStyle = '#e6c86a'; rrect(ctx, px + 10, by + 44, Math.max(4, 156 * prog), 7, 3); ctx.fill();
    }
    return;
  }
  // the panel
  const rowH = 66, head = 40, sel = buildUI.sel >= 0 ? menu[buildUI.sel] : null;
  const ph = head + menu.length * rowH + 62, py = Math.round(clamp(H * 0.45 - ph / 2, 110, H - ph - 200));
  ctx.fillStyle = 'rgba(14,14,10,0.86)'; rrect(ctx, px, py, pw, ph, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(230,224,192,0.22)'; ctx.lineWidth = 1; rrect(ctx, px, py, pw, ph, 8); ctx.stroke();
  hudText('BUILD', px + 14, py + 20, 15, '#f0e8c8', 'left', 600);
  drawSupplyIcon(ctx, px + pw - 66, py + 20, 18, !left);
  hudText(`${left}/${carry}`, px + pw - 52, py + 20, 15, left ? '#f0e8c8' : '#ff9a7a', 'left', 600);
  let hover = null;
  menu.forEach((it, i) => {
    const x = px + 6, y = py + head + i * rowH, w = pw - 12, h = rowH - 6, why = buildBlock(it), on = buildUI.sel === i;
    const hv = mouse.x >= x && mouse.x <= x + w && mouse.y >= y && mouse.y <= y + h;
    if (hv) hover = it;
    buildCards.push({ i, x, y, w, h });
    if (on || hv) {
      ctx.fillStyle = on ? 'rgba(120,100,40,0.38)' : 'rgba(255,255,255,0.06)'; rrect(ctx, x, y, w, h, 6); ctx.fill();
      if (on) { ctx.strokeStyle = '#e6c86a'; ctx.lineWidth = 1.5; rrect(ctx, x, y, w, h, 6); ctx.stroke(); }
    }
    const ts = h - 8;
    drawStructThumb(it.id, x + 4, y + 4, ts, !!why);
    hudText(String(i + 1), x + 8, y + 12, 11, why ? '#7d7864' : '#e6c86a', 'center', 700);
    const tx = x + ts + 14, dim = why ? '#7d7864' : null;
    hudText((it.S.short || it.S.name).toUpperCase(), tx, y + 13, 13, dim || '#f0e8c8', 'left', 600);
    // cost (supply crate) and build time, then for guns the penetration
    drawSupplyIcon(ctx, tx + 7, y + 33, 14, !!why || left < it.cost);
    hudText(String(it.cost), tx + 18, y + 33, 13, left < it.cost ? '#ff9a7a' : dim || '#f0d08a', 'left', 600);
    hudText(`${ZSUPPORT.timeOf(it.id)}s`, tx + 38, y + 33, 11, dim || '#b9b195', 'left', 400);
    if (it.S.penMm) hudText(`PEN ${it.S.penMm} mm`, tx + 66, y + 33, 11, dim || '#e8c27a', 'left', 500);
    else if (it.S.kind === 'mortar') hudText('HE · INDIRECT', tx + 66, y + 33, 11, dim || '#e8c27a', 'left', 500);
    hudText(why || `${it.up}/${it.lim} built`, tx, y + 50, 10, why ? '#d08a6a' : '#8d8668', 'left', 400);
  });
  // footer: what the hovered (or chosen) one does, then how to place it
  const fy = py + head + menu.length * rowH + 2, show = hover || sel;
  ctx.font = '400 11px Oswald, Impact, sans-serif';
  const lines = show ? wrapText(buildDesc(show), pw - 28) : [`Pick one (1–${menu.length}), or click one of yours to dismantle`];
  lines.forEach((l, k) => hudText(l, px + 14, fy + 10 + k * 15, 11, show ? '#e8e0c0' : '#a99f78', 'left', 400));
  hudText(sel ? 'CLICK PLACE · WHEEL/DRAG TURN · RMB BACK' : `[${key}] / ESC CLOSE`, px + 14, fy + 46, 10, '#8d8668', 'left', 500);
}
// one line on what a structure does
function buildDesc(it) {
  const S = it.S;
  if (S.desc) return S.desc;
  if (S.kind === 'mortar') return `${S.name}: lobs bombs over buildings onto any enemy your side can see, ${S.minRange}–${S.maxRange} away. Slow: a moving target can dodge`;
  return `${S.name}: ${S.reload} s reload, ${Math.round(S.arc * 360 / Math.PI)}° arc of fire. Dismantle for its supplies back`;
}

// ---- field works (support.js WORKS), drawn by their draw key. Your own side's mines are the only ones you ever get ----
const WORK_DRAW = {
  // Czech hedgehogs: three crossed steel beams each, in a little cluster
  hedgehog(c, o, r) {
    for (const [dx, dy, s, rot] of [[-0.42, -0.36, 0.5, 0.2], [0.45, -0.22, 0.48, 1.1], [0.0, 0.42, 0.52, 0.6]]) {
      c.save(); c.translate(dx * r, dy * r); c.rotate(rot);
      const L = r * s;
      c.lineCap = 'round';
      c.strokeStyle = 'rgba(0,0,0,0.28)'; c.lineWidth = r * 0.2;   // shadow
      c.beginPath(); for (let k = 0; k < 3; k++) { const a = k * Math.PI / 3; c.moveTo(Math.cos(a) * L + 3, Math.sin(a) * L + 3); c.lineTo(-Math.cos(a) * L + 3, -Math.sin(a) * L + 3); } c.stroke();
      c.strokeStyle = '#3c3a36'; c.lineWidth = r * 0.16;
      c.beginPath(); for (let k = 0; k < 3; k++) { const a = k * Math.PI / 3; c.moveTo(Math.cos(a) * L, Math.sin(a) * L); c.lineTo(-Math.cos(a) * L, -Math.sin(a) * L); } c.stroke();
      c.strokeStyle = '#6d6a62'; c.lineWidth = r * 0.06;
      c.beginPath(); for (let k = 0; k < 3; k++) { const a = k * Math.PI / 3; c.moveTo(Math.cos(a) * L * 0.9, Math.sin(a) * L * 0.9); c.lineTo(-Math.cos(a) * L * 0.9, -Math.sin(a) * L * 0.9); } c.stroke();
      c.restore();
    }
  },
  // a marked patch of buried mines: a dashed edge, a warning sign, and the mines' lids
  mines(c, o, r) {
    c.strokeStyle = 'rgba(220,70,50,0.55)'; c.lineWidth = 2; c.setLineDash([5, 6]);
    c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke(); c.setLineDash([]);
    for (const [dx, dy] of [[-0.45, -0.3], [0.1, -0.5], [0.5, 0.05], [-0.15, 0.25], [-0.5, 0.45], [0.3, 0.55]]) {
      c.fillStyle = '#4e4b38'; c.strokeStyle = '#2a2920'; c.lineWidth = 1.5;
      c.beginPath(); c.arc(dx * r, dy * r, r * 0.15, 0, TAU); c.fill(); c.stroke();
      c.fillStyle = '#7a7558'; c.beginPath(); c.arc(dx * r, dy * r, r * 0.06, 0, TAU); c.fill();
    }
    c.fillStyle = '#e8d27a'; c.strokeStyle = '#3a2a10'; c.lineWidth = 1.5;   // the sign, at the back edge
    c.beginPath(); c.moveTo(-r * 1.05, -r * 0.18); c.lineTo(-r * 0.75, 0); c.lineTo(-r * 1.05, r * 0.18); c.closePath(); c.fill(); c.stroke();
  },
  // a repair depot: a tarpaulin over the stores, crates and drums round it; your side sees how far it reaches
  depot(c, o, r, W) {
    if (o.team && you && o.team === you.team && o.grow >= 1 && !o.ghost) {
      c.strokeStyle = 'rgba(159,224,138,0.28)'; c.lineWidth = 2; c.setLineDash([6, 10]);
      c.beginPath(); c.arc(0, 0, W.radius, 0, TAU); c.stroke(); c.setLineDash([]);
    }
    if (o.ghost && !o.thumb) {
      c.strokeStyle = 'rgba(159,224,138,0.5)'; c.lineWidth = 2; c.setLineDash([6, 10]);
      c.beginPath(); c.arc(0, 0, W.radius, 0, TAU); c.stroke(); c.setLineDash([]);
    }
    c.fillStyle = '#5c5f3c'; c.strokeStyle = '#2f3120'; c.lineWidth = 2.5;
    rrect(c, -r * 0.8, -r * 0.6, r * 1.3, r * 1.2, 4); c.fill(); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.3)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(-r * 0.15, -r * 0.6); c.lineTo(-r * 0.15, r * 0.6); c.stroke();   // the ridge pole
    c.fillStyle = '#b38a4c'; c.strokeStyle = '#6e4f24'; c.lineWidth = 1.5;
    for (const [dx, dy] of [[0.72, -0.32], [0.72, 0.18]]) { c.beginPath(); c.rect(dx * r - r * 0.17, dy * r - r * 0.17, r * 0.34, r * 0.34); c.fill(); c.stroke(); }
    c.fillStyle = '#6b7040'; c.strokeStyle = '#33361c';
    for (const [dx, dy] of [[-0.95, 0.62], [-0.62, 0.8]]) { c.beginPath(); c.arc(dx * r, dy * r, r * 0.16, 0, TAU); c.fill(); c.stroke(); }
    c.fillStyle = '#f0f0e8'; c.fillRect(-r * 0.3, -r * 0.08, r * 0.3, r * 0.16); c.fillRect(-r * 0.23, -r * 0.15, r * 0.16, r * 0.3);   // white cross: repairs
  },
  // an ammunition dump: shell crates stacked inside a ring of sandbags; your side sees how far it reaches
  ammo(c, o, r, W) {
    if (!o.thumb && (o.ghost || (o.team && you && o.team === you.team && o.grow >= 1))) {
      c.strokeStyle = `rgba(230,200,106,${o.ghost ? 0.5 : 0.28})`; c.lineWidth = 2; c.setLineDash([6, 10]);
      c.beginPath(); c.arc(0, 0, W.radius, 0, TAU); c.stroke(); c.setLineDash([]);
    }
    c.fillStyle = '#a89a72'; c.strokeStyle = '#6d6247'; c.lineWidth = 1.5;
    for (let i = 0; i < 12; i++) {
      c.save(); c.rotate(i / 12 * TAU); c.translate(r * 0.95, 0);
      c.beginPath(); c.ellipse(0, 0, r * 0.14, r * 0.26, 0, 0, TAU); c.fill(); c.stroke(); c.restore();
    }
    for (const [dx, dy, w, h] of [[-0.45, -0.38, 0.5, 0.3], [0.1, -0.38, 0.5, 0.3], [-0.45, 0.02, 0.5, 0.3], [0.1, 0.02, 0.5, 0.3], [-0.2, 0.42, 0.5, 0.26]]) {
      c.fillStyle = '#5d6238'; c.strokeStyle = '#2e3119'; c.lineWidth = 1.5;
      c.fillRect(dx * r, dy * r, w * r, h * r); c.strokeRect(dx * r, dy * r, w * r, h * r);
      c.fillStyle = '#c8a24a'; c.fillRect(dx * r + w * r * 0.15, dy * r + h * r * 0.35, w * r * 0.7, h * r * 0.3);   // the stencilled band
    }
  },
  // a supply node: wooden crates stacked on pallets, half under a tarpaulin, fuel drums at one end
  supply(c, o, r) {
    c.fillStyle = 'rgba(0,0,0,0.25)'; rrect(c, -r * 0.95 + 3, -r * 0.7 + 3, r * 1.9, r * 1.4, 4); c.fill();   // shadow
    c.fillStyle = '#7a6440'; c.strokeStyle = '#4a3a22'; c.lineWidth = 1.5;   // the pallets
    rrect(c, -r * 0.95, -r * 0.7, r * 1.9, r * 1.4, 3); c.fill(); c.stroke();
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {   // the crates
      const x = -r * 0.85 + i * r * 0.5, y = -r * 0.6 + j * r * 0.6, s = r * 0.46;
      c.fillStyle = '#c29a5a'; c.strokeStyle = '#6e4f24'; c.fillRect(x, y, s, s * 0.95); c.strokeRect(x, y, s, s * 0.95);
      c.strokeStyle = 'rgba(80,55,25,0.6)'; c.beginPath(); c.moveTo(x, y); c.lineTo(x + s, y + s * 0.95); c.stroke();   // the brace
    }
    c.fillStyle = 'rgba(78,84,52,0.92)'; c.strokeStyle = '#2f3220'; c.lineWidth = 2;   // tarpaulin over half of them
    c.beginPath(); c.moveTo(-r * 0.92, -r * 0.66); c.lineTo(-r * 0.05, -r * 0.7); c.lineTo(r * 0.02, r * 0.68); c.lineTo(-r * 0.92, r * 0.64); c.closePath(); c.fill(); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.moveTo(-r * 0.45, -r * 0.68); c.lineTo(-r * 0.45, r * 0.66); c.stroke();
    c.fillStyle = '#5d6a3a'; c.strokeStyle = '#2d331b'; c.lineWidth = 1.5;   // fuel drums
    for (const dy of [-0.4, 0, 0.4]) { c.beginPath(); c.arc(r * 0.82, dy * r, r * 0.17, 0, TAU); c.fill(); c.stroke(); }
  },
  // a forward HQ: a command tent with a radio mast and the side's pennant, in a ring of sandbags
  hq(c, o, r) {
    const T = TEAMS[o.team] || TEAMS.x;
    c.fillStyle = '#a89a72'; c.strokeStyle = '#6d6247'; c.lineWidth = 1.5;
    for (let i = 0; i < 16; i++) {
      if (i === 0 || i === 15) continue;   // the way in, at the front
      c.save(); c.rotate(i / 16 * TAU); c.translate(r * 1.0, 0);
      c.beginPath(); c.ellipse(0, 0, r * 0.11, r * 0.2, 0, 0, TAU); c.fill(); c.stroke(); c.restore();
    }
    c.fillStyle = '#6b6a44'; c.strokeStyle = '#33321e'; c.lineWidth = 2.5;
    rrect(c, -r * 0.6, -r * 0.5, r * 1.1, r * 1.0, 3); c.fill(); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.3)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(-r * 0.6, 0); c.lineTo(r * 0.5, 0); c.stroke();   // the ridge
    c.strokeStyle = '#2a2a24'; c.lineWidth = 2;   // radio mast and its pennant
    c.beginPath(); c.moveTo(-r * 0.55, -r * 0.62); c.lineTo(-r * 0.55, -r * 0.62); c.stroke();
    c.fillStyle = '#2a2a24'; c.beginPath(); c.arc(-r * 0.75, -r * 0.62, r * 0.07, 0, TAU); c.fill();
    c.fillStyle = T.body || '#888'; c.strokeStyle = T.dark || '#333'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(-r * 0.75, -r * 0.62); c.lineTo(-r * 0.3, -r * 0.82); c.lineTo(-r * 0.75, -r * 0.95); c.closePath(); c.fill(); c.stroke();
  },
};
function drawWork(o) {
  const c = ctx, W = OB[o.type].W, r = o.r, building = o.grow < 1, A0 = c.globalAlpha;
  const f = WORK_DRAW[W.draw];
  c.save(); c.translate(o.x, o.y);
  if (building) c.globalAlpha = A0 * (0.35 + 0.35 * o.grow);
  c.save(); c.rotate(o.a); c.lineJoin = 'round';
  if (f) f(c, o, r, W);
  else { c.fillStyle = '#777'; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill(); }
  c.restore();
  c.globalAlpha = A0;
  if (building) {   // build progress
    c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 5; c.beginPath(); c.arc(0, 0, r * 1.6, 0, TAU); c.stroke();
    c.strokeStyle = '#e6c86a'; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, r * 1.6, -Math.PI / 2, -Math.PI / 2 + TAU * o.grow); c.stroke();
  }
  c.restore();
  if (!building && !o.ghost && o.hp < 0.999 && !W.hidden) hpBar(o.x, o.y + r * 1.5, r * 2, o.hp, !you || (o.team && o.team === you.team) ? '#86c25a' : '#d6553f');
}
function drawHUD() {
  const cx = W / 2;
  drawFlybys();
  drawSupportHud();
  drawCommandHud();
  drawPlatoonHud();
  rsvDrops = rsvDrops.filter(d => now - d.t < 1.2);
  // ---- battle status: one group per goal with its attack lines converging on it, and both sides' reserves ----
  const myTeam = you ? you.team : null;
  if (Z.RANGE) {
    hudText(PLACE.toUpperCase(), cx, 30, 24, '#e8e0c0', 'center', 600);
    hudText('TEST RANGE · DUMMIES RESET WHEN LEFT ALONE', cx, 52, 11, '#a99f78', 'center', 400);
  } else {
    const step = 40, rowY = [24, 62], midY = 43, gap = 26, chainStep = 56;
    // a group per objective that attack lines lead into; an objective behind it (Elbe: O2 behind O1) follows
    // in the same group, joined to it
    // (closed lines, and objectives only they lead to, are left out)
    const groups = GOALS.filter(gi => CAP_POINTS[gi].prev.some(j => CAP_POINTS[j].line && !isLineClosed(CAP_POINTS[j].line))).map(gi => {
      const chain = [];
      for (let j = CAP_POINTS[gi].next; j >= 0 && !CAP_POINTS[j].line && !chain.includes(j); j = CAP_POINTS[j].next) if (!pointClosed(j)) chain.push(j);
      return { gi, chain, lines: CAP_POINTS[gi].prev.filter(j => CAP_POINTS[j].line && !isLineClosed(CAP_POINTS[j].line)).map(j => CAP_POINTS[j].line) };
    });
    // an objective joined to one of these (Bocage: O1 and O2) with no open lines of its own goes on behind it, as
    // Elbe's O2 behind O1; with lines open into both, the two are drawn face to face (below)
    for (const g of groups) for (const [a, b] of GOAL_LINKS) {
      const j = a === g.gi ? b : b === g.gi ? a : -1;
      if (j >= 0 && !pointClosed(j) && !groups.some(h => h.gi === j || h.chain.includes(j))) g.chain.push(j);
    }
    const longest = Math.max(0, ...groups.map(g => g.chain.length));
    // one group: its lines' points, the elbow, the goal and what's behind it (and room to clear it)
    const gw = NPT * step + 20 + longest * chainStep + (groups.length > 1 ? 40 : 0);
    const holdW = Z.HOLD ? (CAP_POINTS.length - 1) * 64 + 2 * 130 : 0;
    const natPad = LINES.some(lineNations) ? 40 : 0;   // room before each line's row for its nations' emblems
    // Objectives joined to each other (Bocage: O1 and O2, each opening the other) are drawn as one unit, face to
    // face: the first one's lines come in from the left, the second's, mirrored, from the right, and the two
    // objectives meet in the middle on a bar.
    const LINK = 110, side = NPT * step + 40;   // the bar between them; a goal's lines and elbow, out to its far point
    const units = [];
    for (const g of groups) {
      if (units.some(u => u.includes(g))) continue;
      const mate = !g.chain.length && groups.find(h => h !== g && !h.chain.length && !units.some(u => u.includes(h))
        && GOAL_LINKS.some(([a, b]) => (a === g.gi && b === h.gi) || (a === h.gi && b === g.gi)));
      units.push(mate ? [g, mate] : [g]);
    }
    const unitW = u => (u.length === 2 ? 2 * side + LINK + natPad - 20 : gw);
    const panelW = units.reduce((w, u) => w + unitW(u), 0) + (units.length - 1) * gap + natPad;
    const x0 = Z.HOLD ? cx - holdW / 2 : cx - panelW / 2;
    let ox = 0;                            // the last goal's x: the clock goes just right of it
    if (Z.HOLD) {
      // capture and hold: the points in a row, each side's tickets either side (the one being drained pulses red)
      const px0 = x0 + 130, held = [0, 0, 0];
      for (const c of cps) held[c[1] || 0]++;
      const drained = held[1] * 2 > CAP_POINTS.length ? 'allies' : held[2] * 2 > CAP_POINTS.length ? 'axis' : null;
      ctx.strokeStyle = 'rgba(230,220,190,0.4)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(px0, midY); ctx.lineTo(px0 + (CAP_POINTS.length - 1) * 64, midY); ctx.stroke();
      CAP_POINTS.forEach((p, i) => drawPointIcon(i, px0 + i * 64, midY, 17));
      const tk = tickets || [Z.TICKETS, Z.TICKETS];
      [['axis', x0 + 58, tk[0]], ['allies', x0 + holdW - 58, tk[1]]].forEach(([side, x, n]) => {
        const drain = drained === side, f = clamp(n / Z.TICKETS, 0, 1), bw = 96;
        ctx.globalAlpha = drain ? 0.7 + 0.3 * Math.sin(now * 8) : 1;
        hudText(String(n), x, midY - 6, 24, drain ? '#ff6a4a' : '#f0e8c8', 'center', 600);
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x - bw / 2, midY + 12, bw, 6);
        ctx.fillStyle = TEAMS[side].mini; ctx.fillRect(side === 'axis' ? x + bw / 2 - bw * f : x - bw / 2, midY + 12, bw * f, 6);
        hudText('TICKETS', x, midY + 27, 9, '#8d8668', 'center', 400);
      });
      ox = x0 + holdW;
    }
    // a goal at gx with its lines coming in from the left (dir 1) or, mirrored, from the right (dir -1); returns
    // how far right it reaches
    const drawGroup = (g, goalX, dir) => {
      const iconX = k => goalX - dir * (80 + (NPT - 1 - k) * step);
      const ex = goalX - dir * 40;           // where the lines bend toward it
      g.lines.forEach((L, li) => {
        const y = g.lines.length === 1 ? midY : rowY[li], dead = isLineDead(L);
        ctx.strokeStyle = dead ? 'rgba(220,70,50,0.6)' : 'rgba(230,220,190,0.4)'; ctx.lineWidth = 2;
        // elbow connector: along the row, a right angle to the goal's height, then straight into it
        ctx.beginPath(); ctx.moveTo(iconX(0), y); ctx.lineTo(ex, y); ctx.lineTo(ex, midY); ctx.lineTo(goalX, midY); ctx.stroke();
        CAP_POINTS.forEach((p, i) => { if (p.line === L) drawPointIcon(i, iconX(p.k), y, 14); });
        const lns = lineNations(L);
        if (lns) drawNationRow(ctx, lns, iconX(0) - dir * (22 + (lns.length - 1) * 7), y, 14, 15);
        if (dead) {
          ctx.strokeStyle = 'rgba(230,70,50,0.9)'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(iconX(0) - dir * 18, y); ctx.lineTo(iconX(NPT - 1) + dir * 18, y); ctx.stroke();
          hudText('DEFEATED', (iconX(0) + iconX(NPT - 1)) / 2, y, 13, '#ff8a6a');
        }
      });
      // the objectives behind this one, each joined to the one before it
      let px = goalX;
      for (const j of g.chain) {
        const nx = px + chainStep;
        ctx.strokeStyle = 'rgba(230,220,190,0.4)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(px, midY); ctx.lineTo(nx, midY); ctx.stroke();
        drawPointIcon(j, nx, midY, 17);
        px = nx;
      }
      drawPointIcon(g.gi, goalX, midY, 17);
      ctx.globalAlpha = 1;
      return dir > 0 ? px : iconX(0) + (natPad ? natPad - 6 : 0);
    };
    let ux = x0 + natPad;
    for (const u of units) {
      if (u.length === 1) { ox = drawGroup(u[0], ux + side, 1); ux += gw + gap; continue; }
      // the pair: a solid bar between the two objectives, a chain link on it, and what it means under it
      const aX = ux + side, bX = aX + LINK, mx = (aX + bX) / 2;
      const taken = i => OWNER[(cps[i] || [])[1]] === ATTACKER;
      ctx.strokeStyle = 'rgba(240,230,200,0.85)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(aX, midY); ctx.lineTo(bX, midY); ctx.stroke();
      ctx.fillStyle = 'rgba(20,20,14,0.9)'; rrect(ctx, mx - 15, midY - 9, 30, 18, 9); ctx.fill();
      ctx.strokeStyle = '#f0e8c8'; ctx.lineWidth = 2;
      for (const d of [-5, 5]) { rrect(ctx, mx + d - 7, midY - 5, 14, 10, 5); ctx.stroke(); }
      const both = taken(u[0].gi) && taken(u[1].gi);
      hudText(myTeam === DEFENDER ? 'HOLD EITHER' : 'TAKE BOTH', mx, midY + 22, 9, both ? '#ff8a6a' : '#b9b195', 'center', 600);
      drawGroup(u[0], aX, 1);
      ox = drawGroup(u[1], bX, -1);
      ux += unitW(u) + gap;
    }
    // reserves, one row per side, right-aligned against the objective panel: the side's emblem, then a
    // column per vehicle class with its symbol on top and the count underneath
    const colW = 30;
    // deploying as the attacker at a chosen point: its row shows that line's pool (what you'll draw from)
    const deployLine = state === 'dead' && dmap.open && dmap.sel != null && playerTeam === ATTACKER
      ? (dmap.sel >= 0 ? CAP_POINTS[dmap.sel].line : REARS[-1 - dmap.sel] && REARS[-1 - dmap.sel].line) : null;
    ['axis', 'allies'].forEach((team, ti) => {
      const lineView = team === ATTACKER && deployLine && rsvLines[LINES.indexOf(deployLine)];
      const r = lineView ? rsvLines[LINES.indexOf(deployLine)] : rsv[ti], y = rowY[ti];
      let x = x0 - 34 - colW / 2;
      for (let j = CAT_ORDER.length - 1; j >= 0; j--) {
        const k = CAT_ORDER[j];
        if (!RESERVES[team][k]) continue;
        const col = r[k] <= 0 ? '#ff7a5c' : team === myTeam ? '#f6e27a' : '#e8e0c0';
        drawCatIcon(ctx, k, x, y - 7, 5.5, col);
        hudText(String(r[k]), x, y + 9, 12, col, 'center', 400);
        // "-1" rising off the count and fading
        for (const d of rsvDrops) {
          if (lineView || d.ti !== ti || d.k !== k) continue;
          const a = (now - d.t) / 1.2;
          ctx.globalAlpha = clamp(1 - a, 0, 1) * clamp(a * 8, 0, 1);
          hudText(`-${d.n}`, x + 12, y + 9 - a * 16, 12 + 3 * Math.max(0, 1 - a * 4), '#ff6a4a', 'left', 600);
          ctx.globalAlpha = 1;
        }
        x -= colW;
      }
      // [emblem] NAME, right next to the first class column
      // while deploying on a line, a small "A RESERVES" under the name says which pool is shown
      const lx = x + colW / 2 - 4, label = TEAMS[team].label;
      ctx.font = '600 13px Oswald, Impact, sans-serif';
      const lw = ctx.measureText(label).width;
      hudText(label, lx, lineView ? y - 4 : y, 13, TEAMS[team].mini, 'right', 600);
      if (lineView) hudText(`${deployLine} RESERVES`, lx, y + 9, 9, '#b9b195', 'right', 400);
      ctx.save(); ctx.translate(lx - lw - 15, y); drawFactionMark(ctx, team, 9); ctx.restore();
    });
    // battle clock just right of the last goal (red and pulsing in the last two minutes), then ATTACK / DEFEND
    let tx = ox + 34;
    if (!phase && suddenDeath) {
      // no clock: the attacker is hanging on to an objective
      ctx.globalAlpha = 0.7 + 0.3 * Math.sin(now * 6);
      hudText('SUDDEN DEATH', tx, midY + 1, 24, '#ff6a4a', 'left', 600);
      ctx.globalAlpha = 1;
      ctx.font = '600 24px Oswald, Impact, sans-serif';
      tx += ctx.measureText('SUDDEN DEATH').width + 22;
    } else if (!phase && battleLeft > 0) {
      const mm = Math.floor(battleLeft / 60), ss = String(battleLeft % 60).padStart(2, '0'), late = battleLeft <= 120;
      const txt = `${mm}:${ss}`, fs = late ? 30 : 27;
      ctx.globalAlpha = late ? 0.75 + 0.25 * Math.sin(now * 6) : 1;
      hudText(txt, tx, midY + 1, fs, late ? '#ff6a4a' : '#e8e0c0', 'left', 600);
      ctx.globalAlpha = 1;
      ctx.font = `600 ${fs}px Oswald, Impact, sans-serif`;
      // time just added: "+1:30" rising off the clock
      if (clockBonus && now - clockBonus.t < 2.5) {
        const a = (now - clockBonus.t) / 2.5;
        ctx.globalAlpha = clamp((1 - a) * 2, 0, 1);
        hudText(`+${mmss(clockBonus.s)}`, tx + ctx.measureText(txt).width / 2, midY + 26 + a * 10, 15, '#9fe0a0', 'center', 600);
        ctx.globalAlpha = 1;
        ctx.font = `600 ${fs}px Oswald, Impact, sans-serif`;
      }
      tx += ctx.measureText('00:00').width + 22;              // fixed width so ATTACK/DEFEND doesn't jiggle as digits change
    }
    if (myTeam && !Z.HOLD) hudText(myTeam === ATTACKER ? 'ATTACK' : 'DEFEND', tx, midY, 20, myTeam === ATTACKER ? '#f6e27a' : '#d9e3ea', 'left');
  }

  // ---- kill feed: right edge, just above the minimap, plain outlined text, newest at the bottom ----
  const live = feed.filter(f => now - f.t <= 8);
  let fy = H - minimapSize() - 12 - 18 - (live.length - 1) * 24;
  const fx = W - 16;
  for (const f of live) {
    const age = now - f.t;
    ctx.globalAlpha = clamp(8 - age, 0, 1);
    ctx.font = '400 15px Oswald, Impact, sans-serif';
    const kText = f.kc ? `${f.kn} (${f.kc})` : f.kn, vText = f.vc ? `${f.vn} (${f.vc})` : f.vn;
    const kIns = f.kt && f.kr >= 0 && f.kr !== undefined ? 16 : 0, vIns = f.vt && f.vr >= 0 && f.vr !== undefined && !f.sym ? 16 : 0;
    const lw = ctx.measureText(kText).width, rw = ctx.measureText(vText).width;
    const x0 = fx - (kIns + lw + 34 + vIns + rw);
    if (kIns) drawInsignia(ctx, f.kt, f.kr, x0 + 5, fy, 15);
    hudText(kText, x0 + kIns, fy, 15, f.kt ? TEAMS[f.kt].mini : '#d9b46b', 'left', 400);
    hudText(f.sym || '✕', x0 + kIns + lw + 17, fy, 14, '#e0d6b0', 'center', 400);
    if (vIns) drawInsignia(ctx, f.vt, f.vr, fx - rw - 11, fy, 15);
    hudText(vText, fx, fy, 15, f.vt ? TEAMS[f.vt].mini : '#bbb', 'right', 400);
    fy += 24;
  }
  ctx.globalAlpha = 1;

  if (msg.text && now - msg.t < msg.dur) {
    const age = now - msg.t;
    const st = msg.style || {}, col = st.color || '#f3ead0';
    ctx.globalAlpha = clamp(msg.dur - age, 0, 1) * clamp(age * 6, 0, 1) * (st.flash && Math.floor(age * 6) % 2 ? 0.25 : 1);
    if (msg.team && TEAMS[msg.team]) {
      ctx.font = '600 22px Oswald, Impact, sans-serif';
      const tw = ctx.measureText(msg.text).width, es = 11, gap = 10, x0 = cx - (tw + es * 2 + gap) / 2;
      ctx.save(); ctx.translate(x0 + es, H * 0.24); drawFactionMark(ctx, msg.team, es); ctx.restore();
      hudText(msg.text, x0 + es * 2 + gap, H * 0.24, 22, col, 'left');
    } else hudText(msg.text, cx, H * 0.24, 22, col);
    ctx.globalAlpha = 1;
  }
  drawAwards();
  drawRibbons();
  drawDamageDirs();
  drawSpots();
  drawMarkWheel();

  if (!(state === 'dead' && dmap.open)) drawMinimap();
  drawOrderWheel();   // (over the minimap: it can be opened on it)
  // connection: players online and ping, top left
  if (connected) {
    const pm = Math.round(ping), pc = pm < 80 ? '#7fd46a' : pm < 150 ? '#e6c84a' : '#e0573f';
    ctx.fillStyle = '#7fd46a'; ctx.beginPath(); ctx.arc(18, 18, 3.5, 0, TAU); ctx.fill();
    hudText(`${online} online`, 28, 18, 12, '#e8e0c0', 'left', 400);
    ctx.font = '400 12px Oswald, Impact, sans-serif';
    const ox = 28 + ctx.measureText(`${online} online`).width + 10;
    hudText(`${pm} ms`, ox, 18, 12, pc, 'left', 400);
    if (SET.fps) hudText(`${Math.round(fpsAvg)} fps`, ox + ctx.measureText(`${pm} ms`).width + 10, 18, 12, '#e8e0c0', 'left', 400);
  }
  if (connected && state !== 'menu') drawCondLabel(84);   // time of day and weather, under the logistics ring
  // logistics load, top left under the connection line: a hollow ring filling clockwise from 12 o'clock
  if (connected && state !== 'menu' && !Z.RANGE) {
    const load = logiLoad(), f = clamp(load / logiLimit(), 0, 1), x = 30, y = 52, R = 14, col = logiColor(f);
    drawLogiRing(ctx, x, y, R, 5, f);
    hudText('LOGISTICS', x + R + 10, y - 7, 10, '#a99f78', 'left', 400);
    hudText(mmss(load), x + R + 10, y + 7, 13, f > 0 ? col : '#e8e0c0', 'left', 600);
  }

  if (you && state === 'play') {
    const cls = clsByIdx(you.c);
    const by = H - 64;   // anchor for the capture-status readout below

    const me = myTank();
    // ---- capture status while standing in a zone ----
    if (me) {
      const i = CAP_POINTS.findIndex(p => Math.hypot(me.x - p.x, me.y - p.y) < p.r);
      if (i >= 0) {
        const p = CAP_POINTS[i], [prog, ow, contested, active] = cps[i], owner = OWNER[ow];
        const mine = you.team === 'axis' ? prog : -prog;       // -1 enemy .. +1 ours
        let text, col = '#f3ead0';
        const canMe = you.team === ATTACKER ? cps[i][6] : cps[i][7];
        const need = you.team === ATTACKER ? CAP_POINTS[i].prev.map(j => CAP_POINTS[j].id).join(' or ') : CAP_POINTS[CAP_POINTS[i].next] ? CAP_POINTS[CAP_POINTS[i].next].id : '';
        if (p.line && isLineDead(p.line)) { text = isLineClosed(p.line) ? `LINE ${p.line} CLOSED THIS BATTLE` : `LINE ${p.line} DEFEATED`; col = '#ff8a6a'; }
        else if (!active || (!canMe && owner !== you.team)) {
          text = owner === you.team ? `${p.id} SECURE` : `${p.id} LOCKED — hold ${need} first`;
          col = '#b9b195';
        } else if (contested) { text = `CONTESTED — ${p.id} · even strength`; col = '#ff8a6a'; }
        else if (((you.team === 'axis' ? cps[i][4] : cps[i][5]) || 0) < ((you.team === 'axis' ? cps[i][5] : cps[i][4]) || 0)) {
          text = `OUTNUMBERED — ${p.id}`; col = '#ff8a6a';
        }
        else if (owner === you.team && mine >= 0.999) text = `HOLDING ${p.id} · ${p.name}`;
        else if (owner === you.team) text = `SECURING ${p.id}`;
        else if (owner) text = `NEUTRALIZING ${p.id}`;
        else text = `CAPTURING ${p.id} · ${p.name}`;
        const sw = 260, sy = by - 92;
        hudText(text, cx, sy, 17, col);
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; rrect(ctx, cx - sw / 2, sy + 12, sw, 10, 5); ctx.fill();
        ctx.fillStyle = ptColor(mine >= 0 ? you.team : (you.team === 'axis' ? 'allies' : 'axis'));
        if (mine >= 0) ctx.fillRect(cx, sy + 14, (sw / 2 - 2) * mine, 6);
        else ctx.fillRect(cx + (sw / 2 - 2) * mine, sy + 14, -(sw / 2 - 2) * mine, 6);
        ctx.fillStyle = '#fff'; ctx.fillRect(cx - 1, sy + 11, 2, 12);
        // who's in the circle: your side at the right end of the bar (the way your progress grows), the enemy at the left
        // the side's capturing strength (what decides who pushes the bar: vehicles that count double, light tanks and
        // support trucks, count 2), then (+n): how much of it those add beyond 1 each
        const enemy = you.team === 'axis' ? 'allies' : 'axis', cnt = t => (t === 'axis' ? cps[i][4] : cps[i][5]) || 0;
        const svOf = t => (t === 'axis' ? cps[i][8] : cps[i][9]) || 0;
        [[you.team, cx + sw / 2 + 16, 'left'], [enemy, cx - sw / 2 - 16, 'right']].forEach(([t, ex, al]) => {
          const sv = svOf(t), n = cnt(t), nx = ex + (al === 'left' ? 14 : -14);
          ctx.globalAlpha = n ? 1 : 0.45;
          ctx.save(); ctx.translate(ex, sy + 17); drawFactionMark(ctx, t, 8); ctx.restore();
          if (sv && al === 'left') {
            hudText(String(n), nx, sy + 17, 16, '#f3ead0', 'left', 600);
            ctx.font = '600 16px Oswald, Impact, sans-serif';
            hudText(`(+${sv})`, nx + ctx.measureText(String(n)).width + 5, sy + 17, 13, '#c8a24a', 'left', 400);
          } else if (sv) {
            hudText(`(+${sv})`, nx, sy + 17, 13, '#c8a24a', 'right', 400);
            ctx.font = '400 13px Oswald, Impact, sans-serif';
            hudText(String(n), nx - ctx.measureText(`(+${sv})`).width - 5, sy + 17, 16, '#f3ead0', 'right', 600);
          } else hudText(String(n), nx, sy + 17, 16, n ? '#f3ead0' : '#8d8668', al, 600);
          ctx.globalAlpha = 1;
        });
      }
    }

    const mx = mouse.x, my = mouse.y;
    // cursor: a small dot
    if (!view2.sight) {
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.arc(mx, my, 3.5, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.arc(mx, my, 2.25, 0, TAU); ctx.fill();
    }
    // ---- main gun state around the cursor: a reload ring (fills clockwise in amber while loading, a thin
    // green ring when ready; magazine guns show one segment per round left), and the loaded ammo type below ----
    if (cls.guns.length && cls.guns[0].kind !== 'mg') {
      // the band sits right against the dot's dark outline (radius 3.5), with no gap
      const rl = you.rl || 0, clip = cls.guns[0].clip, BW = 4, R = 3.5 + BW / 2, top = -Math.PI / 2;
      ctx.save();
      ctx.lineCap = 'butt'; ctx.lineWidth = BW;
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.beginPath(); ctx.arc(mx, my, R, 0, TAU); ctx.stroke();
      if (clip && rl === 0) {
        const am = you.am == null ? clip : you.am, seg = TAU / clip, gap = Math.min(0.12, seg * 0.25);
        ctx.strokeStyle = '#7fd46a';
        for (let k = 0; k < am; k++) { ctx.beginPath(); ctx.arc(mx, my, R, top + k * seg + gap / 2, top + (k + 1) * seg - gap / 2); ctx.stroke(); }
      } else {
        ctx.strokeStyle = rl > 0 ? '#e6a03c' : '#7fd46a';
        ctx.beginPath(); ctx.arc(mx, my, R, top, top + TAU * (rl > 0 ? 1 - rl : 1)); ctx.stroke();
      }
      if (cls.grp2 >= 0) {   // a second main gun: a thinner ring just outside, in blue
        const rl2 = you.rl2 || 0, R2 = R + BW / 2 + 2.5;
        ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.beginPath(); ctx.arc(mx, my, R2, 0, TAU); ctx.stroke();
        ctx.strokeStyle = rl2 > 0 ? '#5a9ad6' : '#9fd1ff';
        ctx.beginPath(); ctx.arc(mx, my, R2, top, top + TAU * (rl2 > 0 ? 1 - rl2 : 1)); ctx.stroke();
      }
      ctx.restore();
      const name = a => (a ? 'APCR' : 'AP');
      if (you.ap === 0 && you.ar === 0) hudText('OUT OF AMMO', mx, my + R + 13, 11, '#ff7a5c', 'center', 600);
      else if (you.ap !== undefined) {
        const loaded = name(you.as), next = you.aq !== you.as ? ' \u203a ' + name(you.aq) : '';
        hudText(loaded + next, mx, my + R + 13, 11, you.as ? '#9fd1ff' : '#e8e0c0', 'center', 600);
      }
    }
    if (me && me.cls.guns.length) {
      // ---- aim lines: from each main gun's muzzle to the cursor (a second gun, the M3 Lee's turret 37mm,
      // gets its own, in blue, since it can be laid on a different bearing from the sponson 75mm) ----
      const c0 = me.cls, sc = cam.scale;
      for (const gi of c0.grp2 >= 0 ? [0, c0.grp2] : [0]) {
        const g0 = c0.guns[gi], hull = g0.mount === 'hull', second = gi !== 0;
        const ga = hull ? me.hullA + (me.gunRel || 0) : me.turA;
        // pivot: the sponson on the hull, or the turret / casemate centre
        const ch = Math.cos(me.hullA), sh = Math.sin(me.hullA), pv = hull ? g0.x * me.r : (c0.style === 'casemate' ? c0.caseX : c0.turretX) * me.r;
        const po = hull ? g0.off * me.r : 0;
        const wx = me.x + ch * pv - sh * po + Math.cos(ga) * g0.len * me.r;
        const wy = me.y + sh * pv + ch * po + Math.sin(ga) * g0.len * me.r;
        const bx = W / 2 + (wx - cam.x) * sc, by2 = H / 2 + (wy - cam.y) * sc;
        const dx = mx - bx, dy = my - by2, dist = Math.hypot(dx, dy);
        const off = Math.abs(angDiff(Math.atan2(dy, dx), ga));
        const onTarget = off < 0.035;
        if (!(dist > 30 && SET.aimLine)) continue;
        // only the line the barrel is actually laid on, out to the cursor's range
        const wd = dist / sc, ex = wx + Math.cos(ga) * wd, ey = wy + Math.sin(ga) * wd;
        // stopped by a house, or a crate/drum/depot in the way?
        let f = Z.bldRay(wx, wy, ex, ey);
        for (const o of vObs) {
          const ox = o.x - wx, oy = o.y - wy, along = ox * Math.cos(ga) + oy * Math.sin(ga);
          if (along < 0 || along > wd * f) continue;
          const perp = ox * Math.sin(ga) - oy * Math.cos(ga);
          if (Math.abs(perp) < o.r) f = Math.min(f, (along - Math.sqrt(o.r * o.r - perp * perp)) / wd);
        }
        const blocked = f < 0.999, ld = dist * Math.max(0, f);
        const gx = bx + Math.cos(ga) * ld, gy = by2 + Math.sin(ga) * ld;
        // plain grey line (blue for a second gun); amber while still traversing; red and cut short when blocked
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = blocked ? 'rgba(235,60,45,0.9)' : !onTarget ? 'rgba(255,190,90,0.8)' : second ? 'rgba(159,209,255,0.7)' : 'rgba(200,200,200,0.6)';
        ctx.beginPath(); ctx.moveTo(bx, by2); ctx.lineTo(gx, gy); ctx.stroke();
        if (blocked) {
          ctx.lineWidth = 2.5; ctx.beginPath();
          ctx.moveTo(gx - 6, gy - 6); ctx.lineTo(gx + 6, gy + 6); ctx.moveTo(gx + 6, gy - 6); ctx.lineTo(gx - 6, gy + 6);
          ctx.stroke();
        }
      }
    }
  }
}

// minimap size multiplier, changed with + / - and remembered between visits
let minimapScale = 1;
try { minimapScale = clamp(+localStorage.getItem('zitadelle.minimap') || 1, 0.6, 2.2); } catch (e) { /* ignore */ }
function setMinimapScale(v) {
  minimapScale = clamp(v, 0.6, 2.2);
  try { localStorage.setItem('zitadelle.minimap', minimapScale.toFixed(2)); } catch (e) { /* ignore */ }
}
const minimapSize = () => Math.min(170 * minimapScale, W * 0.45, H * 0.6);
// the river on the minimap and the battle map (scale k, offset ox/oy)
function drawRiverMap(c, k, ox, oy) {
  if (!RIVER) return;
  c.strokeStyle = 'rgba(70,105,120,0.9)'; c.lineWidth = Math.max(2, RIVER.hw * 2 * k); c.lineJoin = 'round';
  c.beginPath(); RIVER.pts.forEach(([x, y], i) => (i ? c.lineTo(ox + x * k, oy + y * k) : c.moveTo(ox + x * k, oy + y * k))); c.stroke();
  c.fillStyle = '#8f7a5a';
  for (const b of RIVER.bridges) { c.beginPath(); c.arc(ox + b.x * k, oy + b.y * k, Math.max(2, 80 * k), 0, TAU); c.fill(); }
}
// the minimap's fixed part (frame, ground, woods, river, buildings), drawn once per size onto a clear canvas with
// the same see-through alpha, so laying it over the screen looks exactly like drawing each layer there
let miniBase = null;
function minimapBase(s, MA) {
  const key = s + ':' + DPR;
  if (miniBase && miniBase.key === key && !lostCtx(miniBase.c)) return miniBase.cv;
  const n = Math.ceil((s + 6) * DPR), cv = cacheCanvas(n, n), c = cv.getContext('2d'), k = s / WORLD;
  c.setTransform(DPR, 0, 0, DPR, 3 * DPR, 3 * DPR);   // the map's corner at (3, 3): room for the frame
  c.globalAlpha = MA;
  c.fillStyle = 'rgba(40,36,22,0.7)'; c.fillRect(-3, -3, s + 6, s + 6);
  c.fillStyle = PALETTE.minimap; c.fillRect(0, 0, s, s);
  drawForestMap(c, k, 0, 0);
  drawRiverMap(c, k, 0, 0);
  c.fillStyle = 'rgba(70,58,38,0.6)';
  for (const b of BUILDINGS) c.fillRect(b.x * k - 1, b.y * k - 1, 2, 2);
  miniBase = { key, cv, c };
  return cv;
}
function drawMinimap() {
  const s = minimapSize(), x = W - s - 12, y = H - s - 12, k = s / WORLD;
  ctx.save();
  const MA = 0.72;   // see the battlefield through it
  // the background carries its own see-through alpha: drawn as it is, whatever the HUD before it left set
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.shadowBlur = 0; ctx.shadowColor = 'rgba(0,0,0,0)';
  ctx.drawImage(minimapBase(s, MA), x - 3, y - 3, Math.ceil((s + 6) * DPR) / DPR, Math.ceil((s + 6) * DPR) / DPR);
  ctx.globalAlpha = MA;
  for (const r of REARS) {
    if (rearClosed(r)) continue;
    ctx.fillStyle = r.line && isLineDead(r.line) ? 'rgba(60,40,30,0.35)' : rearSide(r) === 'axis' ? 'rgba(80,95,108,0.6)' : 'rgba(160,50,35,0.5)';
    ctx.beginPath(); ctx.arc(x + r.x * k, y + r.y * k, 380 * k, 0, TAU); ctx.fill();
  }
  drawRoute(ctx, k, x, y, 1.5, true);
  CAP_POINTS.forEach((p, i) => {
    if (pointClosed(i)) return;
    const owner = OWNER[(cps[i] || [])[1]];
    ctx.globalAlpha = MA * (cps[i] && cps[i][3] ? 0.95 : 0.45);
    ctx.fillStyle = owner ? ptColor(owner) : '#6d6a55';
    ctx.beginPath(); ctx.arc(x + p.x * k, y + p.y * k, Math.max(6, p.r * k), 0, TAU); ctx.fill();
    ctx.globalAlpha = MA;
    if (cps[i] && cps[i][2]) {
      ctx.strokeStyle = `rgba(255,90,60,${0.5 + 0.5 * Math.sin(now * 10)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x + p.x * k, y + p.y * k, Math.max(6, p.r * k) + 2, 0, TAU); ctx.stroke();
    }
    hudText(p.id, x + p.x * k, y + p.y * k + 0.5, 10, '#fff', 'center', 600);
  });
  if (you) {
    for (const t of vTanks) {
      if (t.id === you.id || t.team !== you.team) continue;
      const mate = isMate(t);   // your platoon: brighter and bigger, its leader ringed
      ctx.fillStyle = mate ? PLATOON_COL : TEAMS[t.team].mini;
      ctx.beginPath(); ctx.arc(x + t.x * k, y + t.y * k, mate ? 3.5 : 2.5, 0, TAU); ctx.fill();
      if (mate && platoon[2] === t.id) { ctx.strokeStyle = PLATOON_COL; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x + t.x * k, y + t.y * k, 6, 0, TAU); ctx.stroke(); }
    }
    const me = myTank();
    if (me) {
      ctx.save(); ctx.translate(x + me.x * k, y + me.y * k); ctx.rotate(me.hullA);
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
      polyPath(ctx, [6, 0, -4, -4, -2, 0, -4, 4]); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }
  // spotted enemies (and quick marks, amber)
  for (const mk of spots) {
    const pulse = 0.5 + 0.5 * Math.sin((now - mk.t) * 8);
    ctx.fillStyle = mk.c < 0 ? `rgba(240,194,74,${0.75 + 0.25 * pulse})` : `rgba(235,60,45,${0.75 + 0.25 * pulse})`;
    ctx.beginPath(); ctx.arc(x + mk.x * k, y + mk.y * k, 3.5 + pulse * 1.5, 0, TAU); ctx.fill();
  }
  drawCommandMinimap(x, y, k);
  drawPlatoonMinimap(x, y, k);
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1;
  ctx.strokeRect(x + view.x0 * k, y + view.y0 * k, (view.x1 - view.x0) * k, (view.y1 - view.y0) * k);
  ctx.restore();
}

// =====================================================================
// Player actions
// =====================================================================
let playerName = 'Commander', playerTeam = 'axis';
let inputT = 0;
// chosen vehicle per side, remembered between sessions
const selCls = { axis: startClass('axis', null), allies: startClass('allies', null) };
// the vehicle you'd deploy as team at sp: your pick if it fights there, else your last pick of a nation that
// does, else that spot's starting vehicle
function pickFor(team, sp) {
  if (classOk(selCls[team], team, sp)) return selCls[team];
  for (const n of nationsAt(team, sp)) if (classOk(selCls['n:' + n], team, sp)) return selCls['n:' + n];
  return startClass(team, sp);
}
function sendInput(dt) {
  inputT -= dt;
  if (inputT > 0 || state !== 'play' || !you || !you.alive) return;
  inputT = INPUT_RATE;
  // hull-relative: W/S throttle, A/D (or ←/→) steer the hull
  const k = c => (keys.has(c) ? 1 : 0);
  const th = (k(SET.keys.forward) || k('arrowup')) - (k(SET.keys.back) || k('arrowdown'));
  const rot = (k(SET.keys.right) || k('arrowright')) - (k(SET.keys.left) || k('arrowleft'));
  // while the spotting or order wheel is open the gun stays laid where it was when the key went down
  const ax = markWheel ? markWheel.wx : orderWheel ? orderWheel.ax : cam.x + (mouse.x - W / 2) / cam.scale;
  const ay = markWheel ? markWheel.wy : orderWheel ? orderWheel.ay : cam.y + (mouse.y - H / 2) / cam.scale;
  send({ t: 'in', th, rot, ax: Math.round(ax), ay: Math.round(ay), f: mouse.down && !showBoard && !escOpen() && !markWheel && !orderWheel ? 1 : 0, m: mouse.rdown && !showBoard ? 1 : 0, cx: Math.round(cam.x), cy: Math.round(cam.y) });
}

// switch sides: only allowed in the break between battles
function switchSides() {
  // still choosing where to join: just pick the other side (the server enforces the mid-battle lock)
  if (!you) { playerTeam = playerTeam === 'axis' ? 'allies' : 'axis'; selectFaction(playerTeam); onTeamChanged(); return; }
  if (!phase) { bigMessage('You can only switch sides between battles', 2); return; }
  playerTeam = playerTeam === 'axis' ? 'allies' : 'axis';
  send({ t: 'switch', c: selCls[playerTeam] });
  try { localStorage.setItem('zitadelle.team', playerTeam); } catch (e) { /* ignore */ }
  if (state === 'dead') onTeamChanged();
}
function deploy(team) {
  if (!connected || dmap.sel == null) return;
  playerTeam = team;
  saveSel();
  dmap.last = { code: dmap.sel, hq: dmap.hq, team };   // remembered so the next redeploy starts zoomed in here
  const hq = dmap.hq || undefined;   // a forward HQ: the server sets you down by it
  if (you) send({ t: 'respawn', team, sp: dmap.sel, hq, c: selCls[team] });
  else {
    send({ t: 'join', name: playerName, team, sp: dmap.sel, hq, c: selCls[team] });
    // first spawn into a battle already under way: play your side's intro (during the break it waits for the next battle)
    // (the nation of the vehicle you chose: `you` isn't set yet, so the side alone would give its lead nation)
    if (!phase) Music.play('intro', CLASSES[selCls[team]] ? CLASSES[selCls[team]].faction : team);
  }
  state = 'play';
  closeDeployMap();
  document.body.classList.add('playing');
  ui.menu.classList.add('hidden');
  Sound.init();
}
// ---- battle menu (Esc while driving): the battle carries on underneath; your tank stops and holds fire ----
const escEl = () => document.getElementById('escmenu');
function escOpen() { const el = escEl(); return !!el && !el.classList.contains('hidden'); }
function openEscMenu() {
  const el = escEl();
  if (!el || state !== 'play') return;
  opView = false;
  keys.clear(); mouse.down = mouse.rdown = false; armorView = false; markWheel = orderWheel = null;
  document.body.classList.remove('playing');   // show the cursor
  const sw = document.getElementById('escswitch');
  sw.disabled = !phase; sw.title = phase ? 'Switch sides (T)' : 'You can only switch sides between battles';
  el.classList.remove('hidden');
}
function closeEscMenu() {
  const el = escEl();
  document.getElementById('settings').classList.add('hidden');
  if (!el || el.classList.contains('hidden')) return;
  el.classList.add('hidden');
  if (state === 'play') document.body.classList.add('playing');
}
function backToMenu() {
  state = 'menu';
  closeEscMenu();
  closeDeployMap();
  document.body.classList.remove('playing');
  ui.menu.classList.remove('hidden');
}
function onPlayerDeath(e) {
  state = 'dead';
  closeEscMenu();
  document.body.classList.remove('playing');
  mouse.down = false;
  // who got you: their vehicle, their nation's emblem and rank, their name and vehicle (or, if it wasn't a
  // tank, just what happened)
  const killer = e.ki >= 0 && clsByIdx(e.ki), lost = e.vi != null && clsByIdx(e.vi);
  document.getElementById('dkill').classList.toggle('hidden', !killer);
  document.getElementById('dreason').classList.toggle('hidden', !!killer);
  if (killer) {
    drawPreview(document.getElementById('dkcv'), killer.id, e.kt || killer.faction, 0);
    const bc = document.getElementById('dkbadge'), c = bc.getContext('2d');
    c.clearRect(0, 0, bc.width, bc.height);
    c.save(); c.translate(bc.height / 2, bc.height / 2); drawFactionMark(c, killer.faction, bc.height * 0.34); c.restore();
    if (e.kr >= 0) drawInsignia(c, killer.faction, e.kr, bc.height * 1.55, bc.height / 2, bc.height * 0.8);
    const nm = document.getElementById('dkname');
    nm.textContent = e.kn; nm.style.color = e.kt ? TEAMS[e.kt].mini : '#f6ecd0';
    document.getElementById('dkveh').textContent = killer.name;
  } else document.getElementById('dreason').textContent = e.kn;
  document.getElementById('dlost').textContent = lost ? lost.name : '—';
  document.getElementById('dscore').textContent = fmt(e.score);
  document.getElementById('ddeaths').textContent = e.deaths;
  document.getElementById('dkills').textContent = e.kills;
  document.getElementById('dtime').textContent = `${Math.floor(e.secs / 60)}:${String(e.secs % 60).padStart(2, '0')}`;
  // a moment on the wreck, then pull back to the battle map
  setTimeout(() => { if (state === 'dead' && !dmap.open) { openDeployMap(); ui.death.classList.remove('hidden'); } }, 1300);
}

// =====================================================================
// Battle map: choose where to deploy
// =====================================================================
// stage 'map': the whole battlefield, hover a highlighted point and click it; 'zoom': the camera swoops in;
// 'pick': the vehicle panel is up. Used both when knocked out and when first joining.
const dmap = { open: false, stage: 'map', sel: null, selX: 0, selY: 0, hover: null, opts: [], lookT: 0, last: null };
// every rear area and capture point of your side, and whether you can deploy there right now
// (mirrors the server's spawnOk, including enemies within reach of the point)
function spawnOptions() {
  const out = [];
  REARS.forEach((r, k) => {
    if (rearSide(r) !== playerTeam || rearClosed(r)) return;
    const lost = r.line && isLineDead(r.line);
    const empty = !lost && !poolArr(playerTeam, -1 - k).some(n => n > 0);
    out.push({ code: -1 - k, x: r.x, y: r.y, r: 380, id: r.name, name: Z.RANGE ? 'Firing line' : Z.HOLD ? 'Headquarters' : 'Assembly area', rear: true, ok: !lost && !empty, why: lost ? (isLineClosed(r.line) ? 'line closed' : 'lost') : empty ? 'out of reserves' : '' });
  });
  CAP_POINTS.forEach((p, i) => {
    if (pointClosed(i)) return;
    const c = cps[i] || [], owner = OWNER[c[1]];
    let why = '';
    if (p.line && isLineDead(p.line)) why = isLineClosed(p.line) ? 'line closed this battle' : 'line defeated';
    else if (owner !== playerTeam) why = owner ? 'enemy held' : 'not held';
    else if (c[2]) why = 'contested';
    else if (vTanks.some(t => t.team !== playerTeam && Math.hypot(t.x - p.x, t.y - p.y) < p.r + 300)) why = 'enemies nearby';
    else if (!poolArr(playerTeam, i).some(n => n > 0)) why = 'out of reserves';
    out.push({ code: i, x: p.x, y: p.y, r: p.r, id: p.id, name: p.name, owner, ok: !why, why });
  });
  // forward HQs built by your side's trucks: they draw on the reserves (and nations) of the rear they count as
  for (const [id, x, y, code, ok, by] of hqs) {
    const empty = code == null || !poolArr(playerTeam, code).some(n => n > 0);
    const why = !ok ? 'enemies nearby' : empty ? 'out of reserves' : '';
    out.push({ code, hq: id, x, y, r: 70, id: 'HQ', name: by ? `Forward HQ · ${by}` : 'Forward HQ', owner: playerTeam, ok: !why, why });
  }
  return out;
}
// the same spawn option: rears and points by code, HQs by their id
const sameSpawn = (o, code, hq) => o.code === code && (o.hq || null) === (hq || null);
function openDeployMap() {
  state = 'dead';
  dmap.open = true; dmap.stage = 'map'; dmap.sel = null; dmap.hq = null; dmap.hover = null;
  document.body.classList.remove('playing');
  ui.menu.classList.add('hidden');
  ui.panel.classList.add('hidden');
  ui.mapbar.classList.remove('hidden');
  ui.death.classList.add('hidden');
  buildPicker(ui.deathPicker, playerTeam);
  // go straight back to where you last deployed, if that spot is still yours and safe
  if (dmap.last && dmap.last.team === playerTeam) {
    const o = spawnOptions().find(q => sameSpawn(q, dmap.last.code, dmap.last.hq));
    if (o && o.ok) chooseSpawn(o);
  }
}
function closeDeployMap() {
  dmap.open = false; dmap.sel = null; dmap.hq = null; dmap.hover = null;
  ui.death.classList.add('hidden'); ui.panel.classList.add('hidden'); ui.mapbar.classList.add('hidden');
  canvas.style.cursor = '';
}
function chooseSpawn(o) {
  dmap.sel = o.code; dmap.hq = o.hq || null; dmap.selX = o.x; dmap.selY = o.y; dmap.stage = 'zoom'; dmap.hover = null; dmap.lookT = 0;
  canvas.style.cursor = '';
  ui.mapbar.classList.add('hidden');
  ui.dpname.textContent = o.rear || o.hq ? (o.hq ? o.name : o.id) : `${o.id} · ${o.name}`;
  if (ui.deathPicker && ui.deathPicker.dataset.nations !== nationsAt(playerTeam, o.code).join()) buildPicker(ui.deathPicker, playerTeam, o.code);
}
function showDeployPanel() {
  dmap.stage = 'pick';
  ui.panel.classList.remove('hidden');
}
function backToMap() {
  dmap.stage = 'map'; dmap.sel = null; dmap.hq = null;
  ui.panel.classList.add('hidden');
  ui.mapbar.classList.remove('hidden');
}
// side changed while on the map: the chosen point (if any) belonged to the other side
function onTeamChanged() {
  buildPicker(ui.deathPicker, playerTeam);
  if (dmap.open && dmap.stage !== 'map') backToMap();
}
function updateDeployMap(dt) {
  dmap.opts = spawnOptions();
  if (showBoard) { dmap.hover = null; dmap.btnHover = false; canvas.style.cursor = ''; return; }
  if (dmap.stage === 'map') {
    // hover: the point under the cursor (small ones get a minimum target size)
    let best = null, bd = Infinity;
    for (const o of dmap.opts) {
      const d = Math.hypot(W / 2 + (o.x - cam.x) * cam.scale - mouse.x, H / 2 + (o.y - cam.y) * cam.scale - mouse.y);
      if (d < Math.max(22, o.r * cam.scale) && d < bd) { best = o; bd = d; }
    }
    if (best && best.ok && (!dmap.hover || !sameSpawn(dmap.hover, best.code, best.hq))) Sound.click([0], 3600, 0.12);
    dmap.hover = best;
    canvas.style.cursor = best && best.ok ? 'pointer' : '';
  } else {
    // keep the server streaming the area around the chosen point (obstacles, fire)
    if ((dmap.lookT -= dt) <= 0) { dmap.lookT = 0.5; send({ t: 'look', x: Math.round(dmap.selX), y: Math.round(dmap.selY) }); }
    const o = dmap.opts.find(q => sameSpawn(q, dmap.sel, dmap.hq));
    dmap.canDeploy = !!(o && o.ok); dmap.why = o ? o.why : 'unavailable';
    // the point is fine but the chosen vehicle is still held back by your logistics load
    dmap.logiWait = logiWait(selCls[playerTeam]);
    dmap.go = dmap.canDeploy && !dmap.logiWait;
    // the point stopped being usable (lost, contested, enemies arrived): after a short grace period so a
    // passing flicker doesn't throw you out, pull back to the map and say why
    dmap.badT = dmap.canDeploy ? 0 : (dmap.badT || 0) + dt;
    if (dmap.badT > 0.4) {
      dmap.badT = 0;
      bigMessage(`${o ? o.id : 'That point'} is no longer available — ${dmap.why}`, 3);
      backToMap();
      return;
    }
    const wasOver = dmap.btnHover;
    dmap.btnHover = dmap.stage === 'pick' && overDeployButton(mouse.x, mouse.y);
    if (dmap.btnHover && !wasOver && dmap.go) Sound.click([0], 3600, 0.12);
    canvas.style.cursor = dmap.btnHover && dmap.go ? 'pointer' : '';
  }
}
// width the vehicle panel takes on the right (matches .deploypanel in style.css)
const deployPanelW = () => Math.min(440, W * 0.42) + 32;
const DEPLOY_BTN_R = 30;
function deployButtonPos() {
  return { x: W / 2 + (dmap.selX - cam.x) * cam.scale, y: H / 2 + (dmap.selY - cam.y) * cam.scale };
}
function overDeployButton(mx, my) {
  const b = deployButtonPos();
  return Math.hypot(mx - b.x, my - b.y) < DEPLOY_BTN_R + 6;
}
// round button on the chosen point with your side's emblem: click it to deploy
function drawDeployButton() {
  const { x, y } = deployButtonPos(), ok = dmap.go, hov = dmap.btnHover && ok;
  const R = DEPLOY_BTN_R * (hov ? 1.08 : 1), pulse = 0.5 + 0.5 * Math.sin(now * 4);
  ctx.save();
  if (ok) {   // inviting ripple
    ctx.strokeStyle = `rgba(246,226,122,${0.5 * (1 - pulse)})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, R + 6 + pulse * 10, 0, TAU); ctx.stroke();
  }
  ctx.fillStyle = ok ? (hov ? 'rgba(48,46,34,0.95)' : 'rgba(24,23,17,0.9)') : 'rgba(40,38,34,0.75)';
  ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
  ctx.strokeStyle = ok ? (hov ? '#fff6c8' : '#f6e27a') : 'rgba(150,145,130,0.6)'; ctx.lineWidth = hov ? 3.5 : 2.5;
  ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.stroke();
  ctx.globalAlpha = ok ? 1 : 0.4;
  const cls = CLASSES[selCls[playerTeam]];
  // the emblem of the nation you're about to deploy as (your chosen vehicle's)
  ctx.translate(x, y); drawFactionMark(ctx, cls ? cls.faction : playerTeam, R * 0.5); ctx.translate(-x, -y);
  ctx.globalAlpha = 1;
  if (ok) hudText(`Deploy in ${cls ? cls.name : 'vehicle'}`, x, y + R + 18, 16, hov ? '#fff6c8' : '#f0e8c8');
  else if (dmap.canDeploy) hudText(`${cls ? cls.name : 'Vehicle'} ready in ${mmss(dmap.logiWait)} — logistics load`, x, y + R + 18, 14, '#ffb86a', 'center', 400);
  else hudText(`Can't deploy — ${dmap.why}`, x, y + R + 18, 14, '#ff8a6a', 'center', 400);
  ctx.restore();
}
function drawDeployMap(a) {
  const sc = cam.scale, X = x => W / 2 + (x - cam.x) * sc, Y = y => H / 2 + (y - cam.y) * sc;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = PALETTE.mapBg; ctx.fillRect(0, 0, W, H);
  // the steppe, villages, the two attack routes
  ctx.fillStyle = PALETTE.mapGround; ctx.fillRect(X(0), Y(0), WORLD * sc, WORLD * sc);
  ctx.strokeStyle = '#5d5639'; ctx.lineWidth = 3; ctx.strokeRect(X(0), Y(0), WORLD * sc, WORLD * sc);
  if (MAP.city) { ctx.fillStyle = 'rgba(130,124,108,0.55)'; ctx.beginPath(); ctx.arc(X(MAP.city.x), Y(MAP.city.y), MAP.city.r * sc, 0, TAU); ctx.fill(); }
  drawForestMap(ctx, sc, X(0), Y(0));
  drawRiverMap(ctx, sc, X(0), Y(0));
  ctx.fillStyle = 'rgba(70,58,38,0.55)';
  for (const b of BUILDINGS) ctx.fillRect(X(b.x) - 2, Y(b.y) - 2, 4, 4);
  drawRoute(ctx, sc, X(0), Y(0), 1.5, true);
  // the other side's rear areas, for orientation
  for (const r of REARS) {
    if (rearSide(r) === playerTeam || rearClosed(r)) continue;
    ctx.fillStyle = r.line && isLineDead(r.line) ? 'rgba(60,40,30,0.25)' : rearSide(r) === 'axis' ? 'rgba(80,95,108,0.35)' : 'rgba(160,50,35,0.3)';
    ctx.beginPath(); ctx.arc(X(r.x), Y(r.y), 380 * sc, 0, TAU); ctx.fill();
  }
  // your side's vehicles
  ctx.fillStyle = TEAMS[playerTeam].mini;
  for (const t of vTanks) if (t.team === playerTeam) { ctx.beginPath(); ctx.arc(X(t.x), Y(t.y), 3, 0, TAU); ctx.fill(); }
  // spawn points: valid ones pulse, the hovered one lifts and names itself
  const pulse = 0.5 + 0.5 * Math.sin(now * 4);
  for (const o of dmap.opts) {
    const hov = dmap.hover === o || (dmap.stage !== 'map' && sameSpawn(o, dmap.sel, dmap.hq)), x = X(o.x), y = Y(o.y);
    const R = Math.max(14, o.r * sc) * (hov && o.ok ? 1.12 : 1);
    const col = o.rear ? TEAMS[playerTeam].mini : o.owner ? ptColor(o.owner) : '#6d6a55';
    ctx.globalAlpha = a * (o.ok ? 0.95 : 0.4);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
    ctx.globalAlpha = a;
    if (o.ok) {
      ctx.strokeStyle = hov ? '#fff6c8' : `rgba(246,226,122,${0.55 + 0.4 * pulse})`;
      ctx.lineWidth = hov ? 4 : 2.5;
      ctx.beginPath(); ctx.arc(x, y, R + 4 + (hov ? 0 : pulse * 3), 0, TAU); ctx.stroke();
    } else if (!o.rear && cps[o.code] && cps[o.code][2]) {
      ctx.strokeStyle = `rgba(255,90,60,${0.5 + 0.5 * Math.sin(now * 10)})`; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(x, y, R + 4, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = a * (o.ok ? 1 : 0.6);
    hudText(o.rear ? o.id.toUpperCase() : o.id, x, y, o.rear ? 12 : Math.max(12, Math.min(22, R * 0.7)), '#fff');
    ctx.globalAlpha = a;
    if (dmap.hover === o) {
      hudText(o.name, x, y + R + 14, 13, '#e8e0c0', 'center', 400);
      hudText(o.ok ? 'Click to deploy here' : `Unavailable — ${o.why}`, x, y + R + 30, 12, o.ok ? '#f6e27a' : '#ff8a6a', 'center', 400);
    }
  }
  // which nations come down which line: a tag with the line's letter and its nations' emblems, just outside each
  // line's rear area (pushed away from the middle of the map so it clears the points)
  for (const r of REARS) {
    const lns = r.line && lineNations(r.line);
    if (!lns || rearClosed(r)) continue;
    const dx = r.x - WORLD / 2, dy = r.y - WORLD / 2, dl = Math.hypot(dx, dy) || 1, off = Math.max(14, 380 * sc) + 44;
    const w = lns.length * 26 + 36, x = clamp(X(r.x) + dx / dl * off, w / 2 + 6, W - w / 2 - 6), y = clamp(Y(r.y) + dy / dl * off, 20, H - 20);
    ctx.globalAlpha = a * (isLineDead(r.line) ? 0.4 : 1);
    ctx.fillStyle = 'rgba(14,14,10,0.75)'; rrect(ctx, x - w / 2, y - 16, w, 32, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(231,220,177,0.35)'; ctx.lineWidth = 1; rrect(ctx, x - w / 2, y - 16, w, 32, 6); ctx.stroke();
    hudText(r.line, x - w / 2 + 14, y + 1, 16, '#f0e8c8', 'center', 600);
    drawNationRow(ctx, lns, x + 10, y, 20, 26);
    ctx.globalAlpha = a;
  }
  if (dmap.stage === 'map') {
    hudText('CHOOSE WHERE TO DEPLOY', W / 2, 104, 24, '#e8e0c0');
    hudText(`${TEAMS[playerTeam].name} · click a highlighted point`, W / 2, 128, 13, '#b9b195', 'center', 400);
  }
  ctx.restore();
}
// the choose-a-side screen's front line, on the right: every point where it is on the map, joined along the
// routes, coloured by who holds it (a red ring: being fought over), with a legend under it. No card behind it.
function drawFrontLine() {
  const S = clamp(Math.min(W * 0.24, H * 0.46), 200, 320), pad = 20, head = 0, foot = 40;
  const x0 = W - S - pad * 2 - clamp(W * 0.03, 24, 56), y0 = H / 2 - (S + head + foot + pad * 2) / 2;
  const bw = S + pad * 2, bh = S + head + foot + pad * 2;
  // the points, fitted into the square (keeping the map's proportions)
  const xs = CAP_POINTS.map(p => p.x), ys = CAP_POINTS.map(p => p.y);
  const mx0 = Math.min(...xs), mx1 = Math.max(...xs), my0 = Math.min(...ys), my1 = Math.max(...ys);
  const k = S * 0.86 / Math.max(mx1 - mx0, my1 - my0, 1), cx = x0 + pad + S / 2, cy = y0 + pad + head + S / 2;
  const P = p => [cx + (p.x - (mx0 + mx1) / 2) * k, cy + (p.y - (my0 + my1) / 2) * k];
  const owner = i => OWNER[cps[i] ? cps[i][1] : 0];
  const off = p => pointClosed(CAP_POINTS.indexOf(p));   // (not shown)
  // routes, and the links between objectives
  ctx.lineWidth = 2;
  CAP_POINTS.map((p, i) => [p, p.next >= 0 ? CAP_POINTS[p.next] : null]).concat(GOAL_LINKS.map(([a, b]) => [CAP_POINTS[a], CAP_POINTS[b]])).forEach(([p, q]) => {
    if (!q || off(p) || off(q)) return;
    const [ax, ay] = P(p), [bx, by] = P(q);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    ctx.strokeStyle = 'rgba(240,232,200,0.7)'; ctx.lineWidth = 2; ctx.stroke();
  });
  ctx.globalAlpha = 1;
  // points: objectives bigger, named
  CAP_POINTS.forEach((p, i) => {
    if (off(p)) return;
    const [x, y] = P(p), goal = !p.line, r = goal ? 10 : 7;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = ptColor(owner(i)); ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.stroke();
    if (cps[i] && cps[i][2]) { ctx.strokeStyle = `rgba(255,90,60,${0.55 + 0.45 * Math.sin(now * 8)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r + 4, 0, TAU); ctx.stroke(); }
    hudText(p.id, x + r + 5, y, goal ? 13 : 10, goal ? '#f0e8c8' : '#b9b195', 'left', goal ? 600 : 400);
    ctx.globalAlpha = 1;
  });
  // legend: each side's colour, then neutral
  let lx = x0 + pad;
  const ly = y0 + bh - pad - 6;
  for (const [col, label] of [[ptColor('axis'), sideName('axis')], [ptColor('allies'), sideName('allies')], [ptColor(null), 'Neutral']]) {
    ctx.beginPath(); ctx.arc(lx + 5, ly, 5, 0, TAU); ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.stroke();
    hudText(label.toUpperCase(), lx + 15, ly + 1, 10, '#e8e0c0', 'left', 400);
    ctx.font = '400 10px Oswald, Impact, sans-serif';
    lx += 15 + ctx.measureText(label.toUpperCase()).width + 16;
  }
}
// the operation the same way, over a battle while ~ is held: its towns joined by their roads, coloured by who holds
// them, the attack on this battle's town in red. As it stood when the battle began, which is how it stays until the next.
function drawOperationLine() {
  const op = OP_LIVE, ids = Object.keys(op.towns), at = {};
  ctx.save();
  ctx.fillStyle = `rgba(12,13,9,${state === 'dead' ? 0.9 : 0.62})`; ctx.fillRect(0, 0, W, H);   // (nearly hides the deploy map, a diagram itself)
  // fitted into the middle of the screen, clear of the HUD above and below and with room for the names
  for (const id of ids) at[id] = euProj(op.towns[id].lon, op.towns[id].lat);
  const xs = ids.map(id => at[id][0]), ys = ids.map(id => at[id][1]);
  const mx0 = Math.min(...xs), mx1 = Math.max(...xs), my0 = Math.min(...ys), my1 = Math.max(...ys);
  const top = 70, bottom = H - 150, k = Math.min((W * 0.8 - 160) / (mx1 - mx0), Math.max(120, bottom - top) / (my1 - my0));
  const P = id => [W / 2 + (at[id][0] - (mx0 + mx1) / 2) * k, (top + bottom) / 2 + (at[id][1] - (my0 + my1) / 2) * k];
  const battle = OP_BATTLE ? OP_BATTLE.town : null;
  const line = (a, b, col, w) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); };
  const attack = [];
  for (const [a, b] of op.roads) {
    const front = op.towns[a].held !== op.towns[b].held;
    if (front && (a === battle || b === battle)) { attack.push(a === battle ? b : a); continue; }
    // (dotted: where the two sides meet)
    ctx.setLineDash(front ? [2, 6] : []);
    line(P(a), P(b), 'rgba(0,0,0,0.45)', 4); line(P(a), P(b), `rgba(240,232,200,${front ? 0.75 : 0.45})`, 2);
  }
  ctx.setLineDash([]);
  for (const from of attack) {
    const a = P(from), b = P(battle), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    line(a, b, 'rgba(0,0,0,0.5)', 6); line(a, b, '#ff5a3c', 3);
    ctx.save(); ctx.translate(mx, my); ctx.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
    ctx.fillStyle = '#ff5a3c'; ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-6, -7); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill(); ctx.restore();
  }
  for (const id of ids) {
    const t = op.towns[id], [x, y] = P(id), key = OP_SIDES.some(s => op.key[s] === id), big = key || id === battle, r = big ? 10 : 7;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = ptColor(t.held); ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.stroke();
    if (key) { ctx.strokeStyle = '#e7c65a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r + 3, 0, TAU); ctx.stroke(); }
    if (id === battle) { ctx.strokeStyle = `rgba(255,90,60,${0.55 + 0.45 * Math.sin(now * 8)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r + (key ? 7 : 4), 0, TAU); ctx.stroke(); }
    const d = r + (key ? 8 : 6);
    hudText(t.name, t.left ? x - d : x + d, y, big ? 15 : 12, big ? '#f0e8c8' : '#b9b195', t.left ? 'right' : 'left', big ? 600 : 400);
  }
  // under it: each side's colour and how many towns it holds, and what the gold rings are
  const parts = OP_SIDES.map(s => [ptColor(s), `${opSide(op, s)} ${ids.filter(id => op.towns[id].held === s).length}`.toUpperCase()]).concat([[null, 'KEY CITY']]);
  ctx.font = '400 12px Oswald, Impact, sans-serif';
  let x = W / 2 - parts.reduce((n, [, l]) => n + 15 + ctx.measureText(l).width + 20, -20) / 2;
  const y = bottom + 40;
  for (const [col, label] of parts) {
    ctx.beginPath(); ctx.arc(x + 5, y, 5, 0, TAU);
    if (col) { ctx.fillStyle = col; ctx.fill(); }
    ctx.lineWidth = col ? 1.5 : 2; ctx.strokeStyle = col ? 'rgba(0,0,0,0.6)' : '#e7c65a'; ctx.stroke();
    hudText(label, x + 15, y + 1, 12, '#e8e0c0', 'left', 400);
    ctx.font = '400 12px Oswald, Impact, sans-serif';
    x += 15 + ctx.measureText(label).width + 20;
  }
  ctx.restore();
}

// =====================================================================
// Leaderboard (hold Tab)
// =====================================================================
let board = null, showBoard = false, online = 0;
// ---- battle briefing on the Tab board: the map and conditions above it, how the clock works, sudden death,
// and what your side has to do below it. All of it worded from the battle's own rules (shared.js), so any map reads right.
const BRIEF_H = 142;      // the briefing under the board, at the board's base size, gap included
const BRIEF_TITLE = 40;   // the map line above it
// line icons on a 16x16 grid (SVG paths, stroked)
const BRIEF_ICONS = {
  clock: 'M8 1.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13M8 4.5V8l2.5 1.8',
  sudden: 'M4 1.5h8M4 14.5h8M5 1.5c0 3 3 4.5 3 6.5s-3 3.5-3 6.5M11 1.5c0 3-3 4.5-3 6.5s3 3.5 3 6.5',
  attack: 'M2 14L11.5 4.5M8 3.5h4.5V8M2 10l4 4',
  defend: 'M8 1.5l5.5 2v4.2c0 3.2-2.4 5.6-5.5 6.8C4.9 13.3 2.5 10.9 2.5 7.7V3.5z',
  eye: 'M1.5 8S4 3.5 8 3.5S14.5 8 14.5 8S12 12.5 8 12.5S1.5 8 1.5 8zM8 6a2 2 0 1 0 0 4a2 2 0 1 0 0-4',
  map: 'M1.5 3.5l4-1.5l5 1.5l4-1.5v10l-4 1.5l-5-1.5l-4 1.5zM5.5 2v10M10.5 3.5v10',
};
const briefPaths = {};
function briefIcon(id, x, y, size, col, lw = 1.5) {
  const p = briefPaths[id] || (briefPaths[id] = new Path2D(BRIEF_ICONS[id]));
  ctx.save(); ctx.translate(x - size / 2, y - size / 2); ctx.scale(size / 16, size / 16);
  ctx.lineWidth = lw * 16 / size; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = col; ctx.stroke(p); ctx.restore();
}
// the three cards: { icon, title, value, hot (in red: it's happening now), pts: key points }. A point is a list of
// pieces: plain text, { n } a number (in gold), { side } a side (its nations' symbols and name, in its colour)
function briefCards(team) {
  const A = { side: ATTACKER };
  const goals = GOALS.map(i => CAP_POINTS[i]);
  const goalPieces = goals.flatMap((p, i) => [...(i ? [i === goals.length - 1 ? ' and ' : ', '] : []), { n: p.id }, ...(p.name ? [' ' + p.name] : [])]);
  const lines = LINES.filter(L => !isLineClosed(L)).length;
  if (Z.HOLD) return [
    { icon: 'clock', title: 'Battle clock', value: phase ? 'Battle over' : `${mmss(battleLeft)} left`,
      pts: [['Lasts ', { n: mmss(Z.BATTLE_TIME) }], ['No time is added']] },
    { icon: 'sudden', title: 'Sudden death', value: 'None',
      pts: [['At ', { n: '0:00' }, ' more tickets wins']] },
    { icon: 'attack', title: 'Your objective', value: 'Hold the majority',
      pts: [['Hold most of the points'], ['Drains enemy tickets: ', { n: `${Z.TICKET_DRAIN}/s` }, ', ', { n: `${Z.TICKET_DRAIN * 2}/s` }, ' holding all'], [{ n: '0' }, ' tickets loses']] },
  ];
  const mine = team === ATTACKER;
  return [
    { icon: 'clock', title: 'Battle clock', value: phase ? 'Battle over' : suddenDeath ? 'Out of time' : `${mmss(battleLeft)} left`,
      pts: [['Starts at ', { n: mmss(Z.BATTLE_TIME) }],
        Z.CAP_BONUS > 0 ? [{ n: `+${mmss(Z.CAP_BONUS)}` }, ' for each new point ', A, ' take'] : ['No time is added']] },
    { icon: 'sudden', title: 'Sudden death', value: suddenDeath && !phase ? 'Now' : 'Not yet', hot: suddenDeath && !phase,
      pts: [['At ', { n: '0:00' }, ' if ', A, ' hold an objective'], ['A new point restarts the clock'], ['Holding none ends the battle']] },
    mine
      ? { icon: 'attack', title: 'Your objective', value: 'Attack',
          pts: [['Capture ', ...goalPieces], ['Lose: time runs out, no objective held'], ['Lose: every line pushed back, or no reserves']] }
      : { icon: 'defend', title: 'Your objective', value: 'Defend',
          pts: [['Hold until ', { n: '0:00' }], ['Retake a line’s start to defeat it'], ['Win early: defeat all ', { n: String(lines) }, ' lines or drain ', A, ' reserves']] },
  ];
}
// one key point: a bullet, then its pieces, wrapped to width w from (x, y); returns the y under it
function briefPoint(pieces, x, y, w, size, lh) {
  const font = wgt => `${wgt} ${size}px Oswald, Impact, sans-serif`;
  // break the pieces into word-sized units that wrap as one: { kind, txt, w }
  const units = [];
  for (const p of pieces) {
    if (typeof p === 'string') {
      ctx.font = font(400);
      for (const tok of p.split(/(\s+)/)) if (tok) units.push({ kind: /^\s+$/.test(tok) ? 'sp' : 't', txt: tok, w: ctx.measureText(tok).width });
    } else if (p.n != null) {
      ctx.font = font(600); units.push({ kind: 'n', txt: p.n, w: ctx.measureText(p.n).width });
    } else if (p.side) {
      const nats = SIDE_NATIONS[p.side] && SIDE_NATIONS[p.side].length ? SIDE_NATIONS[p.side] : [leadNation(p.side)];
      ctx.font = font(600);
      const name = TEAMS[p.side].name, mark = size * 1.05;
      units.push({ kind: 'side', side: p.side, nats, txt: name, mark, w: nats.length * mark + 3 + ctx.measureText(name).width });
    }
  }
  // the bullet
  ctx.fillStyle = 'rgba(231,198,90,0.7)';
  ctx.save(); ctx.translate(x + 3, y); ctx.rotate(Math.PI / 4); ctx.fillRect(-2, -2, 4, 4); ctx.restore();
  const x0 = x + 12, maxX = x + w;
  let cx = x0, cy = y;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.kind === 'sp') { if (cx > x0) cx += u.w; continue; }
    if (cx + u.w > maxX && cx > x0) { cx = x0; cy += lh; }
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    if (u.kind === 't') { ctx.font = font(400); ctx.fillStyle = '#cfc6a0'; ctx.fillText(u.txt, cx, cy); }
    else if (u.kind === 'n') { ctx.font = font(600); ctx.fillStyle = '#f2cf63'; ctx.fillText(u.txt, cx, cy); }
    else {
      u.nats.forEach((n, j) => { ctx.save(); ctx.translate(cx + u.mark * (j + 0.5), cy); drawFactionMark(ctx, n, u.mark * 0.42); ctx.restore(); });
      ctx.font = font(600); ctx.fillStyle = TEAMS[u.side].mini; ctx.fillText(u.txt, cx + u.nats.length * u.mark + 3, cy);
    }
    cx += u.w;
  }
  return cy + lh;
}
// above the board, no panel: the map and its front on the left; time of day, weather and visibility on the right
function drawBriefTitle(x0, ty, w, k) {
  const f = v => v * k;
  const front = OP_BATTLE ? `${MAP.name} map, attacked from ${listOf(Object.values(OP_BATTLE.lines).map(n => OP_LIVE.towns[n].name))}`
    : ((window.ZFRONTS || []).find(q => q.id === MAP.front) || {}).name;
  briefIcon('map', x0 + f(10), ty, f(17), '#d9cf9f');
  hudText(PLACE.toUpperCase(), x0 + f(26), ty, 22, '#f0e8c8', 'left');
  ctx.font = '600 22px Oswald, Impact, sans-serif';
  const nameW = ctx.measureText(PLACE.toUpperCase()).width;
  if (front) hudText(front, x0 + f(26) + nameW + f(12), ty + 1, 14, '#a99f78', 'left', 400);
  const [T, Wt] = condParts(), sight = Math.round(CONDS.sightOf(cond) * 100);
  const chips = [{ ic: T.icon, label: T.name }, { ic: Wt.icon, label: Wt.name }, { eye: true, label: `Visibility ${sight}%` }];
  let cx = x0 + w;
  ctx.font = '400 13px Oswald, Impact, sans-serif';
  for (let i = chips.length - 1; i >= 0; i--) {
    const c = chips[i], icon = c.eye || c.ic, tw = ctx.measureText(c.label).width, cw = tw + (icon ? f(36) : f(20)), chH = f(24);
    const bx = cx - cw;
    ctx.fillStyle = 'rgba(22,21,15,0.7)'; ctx.fillRect(bx, ty - chH / 2, cw, chH);
    ctx.strokeStyle = 'rgba(240,232,200,0.16)'; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, ty - chH / 2 + 0.5, cw - 1, chH - 1);
    if (c.eye) briefIcon('eye', bx + f(14), ty, f(14), sight < 100 ? '#ffb86a' : '#d9cf9f');
    else if (c.ic) drawCondIcon(c.ic, bx + f(14), ty, f(6.5));
    hudText(c.label, bx + (icon ? f(26) : f(10)), ty + 1, 13, '#e8e0c0', 'left', 400);
    cx = bx - f(6);
  }
}
// under the board: three compact cards (battle clock, sudden death, your objective)
function drawBattleBrief(x0, y0, w, h, k) {
  const f = v => v * k;
  ctx.fillStyle = 'rgba(22,21,15,0.94)'; ctx.fillRect(x0, y0, w, h);
  ctx.strokeStyle = 'rgba(93,86,57,0.9)'; ctx.lineWidth = 2; ctx.strokeRect(x0, y0, w, h);
  const cards = briefCards(playerTeam), cw = (w - f(16)) / cards.length;
  cards.forEach((c, i) => {
    const cx0 = x0 + f(8) + i * cw, px = cx0 + f(12), iy = y0 + f(24);
    if (i) { ctx.fillStyle = 'rgba(240,232,200,0.08)'; ctx.fillRect(cx0, y0 + f(12), 1, h - f(24)); }
    const accent = c.hot ? '#ff6a4a' : '#e7c65a';
    ctx.beginPath(); ctx.arc(px + f(12), iy, f(12), 0, TAU);
    ctx.fillStyle = c.hot ? 'rgba(224,87,63,0.16)' : 'rgba(231,198,90,0.1)'; ctx.fill();
    ctx.strokeStyle = c.hot ? 'rgba(255,106,74,0.6)' : 'rgba(231,198,90,0.35)'; ctx.lineWidth = 1; ctx.stroke();
    briefIcon(c.icon, px + f(12), iy, f(13), accent, 1.6);
    hudText(c.title.toUpperCase(), px + f(32), iy - f(7), 10, '#8d8668', 'left', 400);
    hudText(c.value, px + f(32), iy + f(8), 14, c.hot ? '#ff8a6a' : '#f0e8c8', 'left');
    let py = iy + f(27);
    for (const pt of c.pts) py = briefPoint(pt, px + f(2), py, cw - f(26), Math.round(12 * Math.min(k, 1.2)), f(15)) + f(1);
  });
}
function drawBoard() {
  if (!showBoard || !board) return;
  // darken everything behind it
  ctx.fillStyle = 'rgba(8,8,5,0.62)'; ctx.fillRect(0, 0, W, H);
  const teams = ['axis', 'allies'].map(tm => board.filter(r => TEAM_IDS[r[1]] === tm).sort((p, q) => q[3] - p[3]));
  const n = Math.max(1, ...teams.map(t => t.length));
  // laid out at a base size, then scaled up as far as the screen allows (rows get cut only if it still won't fit)
  const extra = Z.RANGE ? 0 : BRIEF_TITLE + BRIEF_H;   // the map line above, the briefing below
  const k = clamp(Math.min((W - 48) / (2 * 380 + 16), (H - 60) / (58 + n * 22 + 10 + extra)), 0.85, 1.6);
  const colW = 380 * k, rowH = 22 * k, head = 58 * k, gap = 8 * k;
  const maxRows = Math.max(1, Math.floor((H - 60 - extra * k - head - 10 * k) / rowH));
  const rows = Math.min(maxRows, n);
  const h = head + rows * rowH + 10 * k, top = Math.max(30, (H - h - extra * k) / 2);
  const y0 = top + (Z.RANGE ? 0 : BRIEF_TITLE * k), bx = W / 2 - gap - colW, bw = 2 * (colW + gap);
  if (!Z.RANGE) {
    drawBriefTitle(bx, top + BRIEF_TITLE * k * 0.42, bw, k);
    drawBattleBrief(bx, y0 + h + gap * 1.5, bw, (BRIEF_H - 12) * k, k);
  }
  const f = v => v * k;   // font / offset sizes
  teams.forEach((list, ti) => {
    const tm = ti ? 'allies' : 'axis', x0 = W / 2 + (ti ? gap : -gap - colW);
    // a side of several nations (Elbe's Allies): each row leads with its nation's emblem, then rank, then name
    const mixed = SIDE_NATIONS[tm] && SIDE_NATIONS[tm].length > 1, rankX = x0 + f(mixed ? 36 : 22), nameX = x0 + f(mixed ? 54 : 40);
    ctx.fillStyle = 'rgba(22,21,15,0.94)'; ctx.fillRect(x0, y0, colW, h);
    ctx.strokeStyle = 'rgba(93,86,57,0.9)'; ctx.lineWidth = 2; ctx.strokeRect(x0, y0, colW, h);
    ctx.fillStyle = TEAMS[tm].mini; ctx.fillRect(x0, y0, colW, f(4));
    const kills = list.reduce((m, r) => m + r[4], 0);
    hudText(TEAMS[tm].name.toUpperCase(), x0 + f(12), y0 + f(21), 18, '#f0e8c8', 'left');
    hudText(`${list.length} tanks · ${kills} kills`, x0 + colW - f(12), y0 + f(21), 12, '#a99f78', 'right', 400);
    const cS = x0 + colW - f(92), cK = x0 + colW - f(50), cD = x0 + colW - f(16), cL = cS - f(66);   // cL: logistics ring (allies)
    // your own side: each row's platoon (call sign) just left of the logistics ring, yours in the platoon's colour
    const plat = list.some(r => r[10]), cP = cL - f(14), myPlat = you && platoon ? platoon[1] : '';
    hudText('COMMANDER', nameX, y0 + f(45), 10, '#8d8668', 'left', 400);
    if (plat) hudText('PLATOON', cP, y0 + f(45), 10, '#8d8668', 'right', 400);
    hudText('SCORE', cS, y0 + f(45), 10, '#8d8668', 'right', 400);
    hudText('K', cK, y0 + f(45), 10, '#8d8668', 'right', 400);
    hudText('D', cD, y0 + f(45), 10, '#8d8668', 'right', 400);
    list.slice(0, rows).forEach((r, i) => {
      const y = y0 + head + i * rowH + rowH / 2 - f(2), mine = you && r[0] === you.id;
      if (mine) { ctx.fillStyle = 'rgba(231,220,177,0.16)'; ctx.fillRect(x0 + 3, y - rowH / 2, colW - 6, rowH); }
      else if (i % 2) { ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.fillRect(x0 + 3, y - rowH / 2, colW - 6, rowH); }
      ctx.globalAlpha = r[7] ? 1 : 0.5;     // knocked out: dimmed
      // ranks are per nation (Feldwebel, Starshina, Staff Sergeant...)
      const nat = Z.FACTIONS[r[9]] ? r[9] : leadNation(tm);
      if (mixed) { ctx.save(); ctx.translate(x0 + f(16), y); drawFactionMark(ctx, nat, f(6.5)); ctx.restore(); }
      drawInsignia(ctx, nat, r[6], rankX, y, f(15));
      // clip long names short of the score column
      const mate = !mine && myPlat && r[10] === myPlat;
      const nameEnd = plat ? cP - f(96) : cL - f(12);
      ctx.save(); ctx.beginPath(); ctx.rect(nameX - f(6), y - rowH / 2, nameEnd - (nameX - f(6)), rowH); ctx.clip();
      hudText(r[2], nameX, y, 13, mine ? '#fff6c8' : mate ? PLATOON_COL : '#e8e0c0', 'left', mine ? 600 : 400);
      ctx.restore();
      if (r[10]) hudText(r[10].toUpperCase() + (r[11] ? ` · ${r[11]}` : ''), cP, y, 11, r[10] === myPlat ? PLATOON_COL : '#a99f78', 'right', r[10] === myPlat ? 600 : 400);
      if (r[12]) {   // in command of their side (Company Commander): a gold CC tag after the name (kept clear of the columns)
        ctx.font = `${mine ? 600 : 400} 13px Oswald, Impact, sans-serif`;
        const tw = f(22), th = f(14), tx = Math.min(nameX + ctx.measureText(r[2]).width + f(8), nameEnd - tw);
        ctx.fillStyle = 'rgba(200,162,58,0.95)'; rrect(ctx, tx, y - th / 2, tw, th, f(3)); ctx.fill();
        ctx.font = `600 ${Math.round(f(9))}px Oswald, Impact, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#231d0c'; ctx.fillText('CC', tx + tw / 2, y + f(0.5));   // Company Commander
      }
      // an ally's logistics load (the server only sends your own side's)
      if (r[8] >= 0) drawLogiRing(ctx, cL, y, f(6), f(2.5), r[8] / logiLimit());
      hudText(fmt(r[3]), cS, y, 13, '#e8e0c0', 'right', 400);
      hudText(String(r[4]), cK, y, 13, '#e8e0c0', 'right', 400);
      hudText(String(r[5]), cD, y, 13, '#e8e0c0', 'right', 400);
      ctx.globalAlpha = 1;
    });
    if (list.length > rows) hudText(`+${list.length - rows} more`, x0 + colW / 2, y0 + h - f(6), 11, '#8d8668', 'center', 400);
  });
}

// =====================================================================
// Faction info: each side's role, ranks and vehicles
// =====================================================================
// each nation's official name in its own language, as of 1943
const NATIVE_NAME = {
  de: 'Deutsches Reich',
  su: 'Союз Советских Социалистических Республик',
  it: "Regno d'Italia",
  us: 'United States of America',
  gb: 'United Kingdom of Great Britain and Northern Ireland',
};
const FACTION_INFO = {
  de: { coalition: 'Axis', desc: 'Germany began the war with fast, lightly armoured Panzers and a doctrine built around them. '
    + 'By 1943 it was fielding heavier, better-armed machines, the Tiger, the Panther and a family of low tank destroyers, but never '
    + 'in the numbers it needed. At Kursk it threw them against the Soviet salient; from 1944 it fought on the defensive on every '
    + 'front, from the hedgerows of Normandy to the Elbe, using its long 75mm and 88mm guns to make every attack costly.' },
  su: { coalition: 'Allies', desc: 'The Soviet Union bore the heaviest share of the war against Germany. Its tanks were simple, '
    + 'tough and built in enormous numbers: the T-34 above all, backed by heavy KVs and IS tanks and the SU self-propelled guns. '
    + 'After stopping the German offensive at Kursk in 1943, the Red Army went over to the attack and did not stop until it '
    + 'reached the Elbe and Berlin in the spring of 1945.' },
  it: { coalition: 'Axis', desc: 'Germany\'s main European ally. Italian armour had been designed for the deserts of North Africa '
    + 'and was thinly protected and under-gunned by 1943. After the Allied landings in Sicily that July, Mussolini was overthrown '
    + 'and Italy left the war in September, leaving its Semoventi to serve on under German command.' },
  us: { coalition: 'Allies', desc: 'American factories out-built every other nation, nearly 50,000 Shermans alone, and supplied '
    + 'Britain and the Soviet Union through Lend-Lease. From Normandy in June 1944 US armoured divisions drove across France and '
    + 'into Germany, relying on numbers, reliability and fast tank destroyers like the Hellcat, until they met the Red Army on the Elbe.' },
  gb: { coalition: 'Allies', desc: 'Britain built two kinds of tank: fast cruisers like the Cromwell and Comet, and slow, heavily '
    + 'armoured infantry tanks like the Churchill. Its 17-pounder gun, fitted to the Sherman Firefly and the Achilles, could defeat '
    + 'any German tank. British and Commonwealth armour landed in Normandy in 1944 and fought through the Reichswald and over the '
    + 'Rhine into Germany.' },
};
// coalition badge: a shield. Axis: black with a silver rim and a gold X; Allies: olive with an olive branch.
function drawCoalitionBadge(c, coalition, w, h) {
  const axis = coalition === 'Axis';
  c.clearRect(0, 0, w, h);
  const sx = w * 0.1, sw = w * 0.8, sy = h * 0.06, sh = h * 0.88;
  c.beginPath();
  c.moveTo(sx, sy); c.lineTo(sx + sw, sy); c.lineTo(sx + sw, sy + sh * 0.55);
  c.quadraticCurveTo(sx + sw, sy + sh * 0.85, sx + sw / 2, sy + sh);
  c.quadraticCurveTo(sx, sy + sh * 0.85, sx, sy + sh * 0.55); c.closePath();
  c.fillStyle = axis ? '#1c1c1c' : '#4f5a2e'; c.fill();
  c.lineWidth = w * 0.06; c.strokeStyle = axis ? '#bfc3c4' : '#d9cf9f'; c.stroke();
  const cx = w / 2, cy = sy + sh * 0.45;
  if (axis) {
    // a bold gold X
    const r = w * 0.2;
    c.lineCap = 'butt'; c.strokeStyle = '#d4ad47'; c.lineWidth = w * 0.1;
    c.beginPath(); c.moveTo(cx - r, cy - r); c.lineTo(cx + r, cy + r); c.moveTo(cx + r, cy - r); c.lineTo(cx - r, cy + r); c.stroke();
  } else {
    // olive branch: a gently curving stem with paired leaves and two olives, in white
    const u = w * 0.01;
    const P = t => ({ x: cx - 18 * u + 36 * u * t, y: cy + 26 * u - 52 * u * t - Math.sin(t * Math.PI) * 6 * u });   // point along the stem
    c.strokeStyle = '#f2f2ea'; c.lineWidth = 2.6 * u; c.lineCap = 'round';
    c.beginPath(); for (let i = 0; i <= 20; i++) { const q = P(i / 20); if (i) c.lineTo(q.x, q.y); else c.moveTo(q.x, q.y); } c.stroke();
    const leaf = (t, side, len) => {
      const q = P(t), q2 = P(Math.min(1, t + 0.02)), ang = Math.atan2(q2.y - q.y, q2.x - q.x) + side * 0.75;
      c.save(); c.translate(q.x, q.y); c.rotate(ang);
      c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(len * 0.5, -len * 0.28, len, 0); c.quadraticCurveTo(len * 0.5, len * 0.28, 0, 0);
      c.fillStyle = '#f2f2ea'; c.fill(); c.restore();
    };
    for (const [t, side] of [[0.22, 1], [0.32, -1], [0.45, 1], [0.55, -1], [0.68, 1], [0.78, -1]]) leaf(t, side, 15 * u);
    leaf(0.97, 0, 13 * u);
    c.fillStyle = '#f2f2ea';
    for (const [t, side] of [[0.38, -1], [0.62, 1]]) { const q = P(t); c.beginPath(); c.arc(q.x + side * 6 * u, q.y + 4 * u, 2.6 * u, 0, TAU); c.fill(); }
  }
}
// real-life background for each vehicle, shown on hover in the faction info screen
const VEHICLE_HISTORY = {
  pz2c: 'Light tank from 1937, armed with a 20mm KwK 30 autocannon fed by 10-round magazines. Obsolete by 1943 and mostly used for reconnaissance and security duties.',
  pz38t: 'The Czechoslovak LT vz. 38, taken over after the occupation of 1939. A reliable 37mm-armed light tank that made up much of the panzer force in 1940–41; its chassis later carried the Marder III and the Hetzer.',
  luchs: 'The Panzer II Ausf. L "Luchs" (lynx), a purpose-built reconnaissance tank of 1943 with a 20mm KwK 38 and a fast, interleaved-wheel suspension. Only about 100 were built.',
  pz3: 'Intended as Germany\'s main battle tank. By Kursk most carried the long 50mm KwK 39; outclassed by the T-34, it was being withdrawn from the front line and production ended in 1943.',
  pz4: 'Germany\'s most-produced tank of the war, at around 8,500. From 1942 the long 75mm KwK 40 let it fight the T-34 on equal terms, and it was the most numerous German tank at Kursk.',
  hetzer: 'The Jagdpanzer 38(t): a small, low tank destroyer on the Panzer 38(t) chassis with a 75mm PaK 39. Entered service in 1944, after Kursk; cheap to build, with about 2,800 made.',
  stug: 'Sturmgeschütz III: a turretless assault gun on the Panzer III chassis, built for infantry support. With the long 75mm it became Germany\'s most-produced armoured vehicle, around 10,000, and one of its most effective tank killers.',
  jgpz4: 'A low-slung tank destroyer on the Panzer IV chassis, introduced in 1944. Later versions carried the Panther\'s long 75mm L/70 gun.',
  jagdpanther: 'A tank destroyer on the Panther chassis with the 88mm PaK 43, introduced in 1944. Often called the best tank destroyer of the war; only about 415 were built.',
  ferdinand: '91 were built on Porsche\'s rejected Tiger chassis, with the 88mm PaK 43 and 200mm of frontal armour. They made their combat debut at Kursk, destroying many tanks but suffering for having no machine gun against infantry. Later rebuilt as the Elefant.',
  brummbaer: 'Sturmpanzer IV: a Panzer IV chassis with a 150mm StuH 43 howitzer in a heavily armoured superstructure, built for knocking out fortifications. It first saw combat at Kursk.',
  tiger: 'Heavy tank with the 88mm KwK 36 and 100mm of frontal armour, in service from 1942. Feared for its gun and protection, but complex and expensive; about 1,350 were built.',
  panther: 'A medium tank designed in answer to the T-34, with sloped armour and a high-velocity 75mm KwK 42. Rushed into service for Kursk, where mechanical breakdowns crippled its debut.',
  tiger2: 'The King Tiger: the heaviest German tank in series production, with the long 88mm KwK 43 and 150mm of sloped frontal armour. In service from 1944; about 490 were built.',
  jagdtiger: 'At around 72 tonnes, the heaviest armoured vehicle of the war to reach production, armed with a 128mm PaK 44. Only some 80–90 were built, from 1944.',
  sturmtiger: 'A Tiger I rebuilt around a 380mm rocket-propelled mortar, made to destroy buildings and bunkers in street fighting. It carried 14 rounds, each loaded with a small crane on the roof. Only 18 were built, in 1944.',
  t26: 'A Soviet development of the British Vickers 6-ton tank and the world\'s most numerous tank in the late 1930s. A thinly armoured infantry tank with a 45mm gun; a few survivors still served in 1943.',
  bt7: 'A "fast tank" built on American J. Walter Christie\'s suspension, able to run on its road wheels with the tracks removed. Very quick but lightly armoured, and lost in large numbers in 1941.',
  t70: 'A two-man light tank with a 45mm gun, built in large numbers in 1942–43, about 8,200 in all. The commander also had to load and fire the gun.',
  t28: 'A pre-war multi-turreted medium tank with a short 76mm gun in the main turret and two machine-gun turrets at the front. About 500 were built; most were lost in 1941.',
  t34: 'Sloped armour, a 76mm gun, wide tracks and a diesel engine made it a shock to the Germans in 1941. The most numerous tank at Kursk, and with the T-34-85 the most-produced tank of the war.',
  t3485: 'The T-34 upgunned with an 85mm gun in a larger three-man turret, introduced in early 1944 in answer to the Tiger and Panther.',
  kv1s: 'A lightened, faster version of the KV-1 heavy tank; the "S" stands for skorostnoy, "fast". Introduced in 1942 with thinner armour and a 76mm gun.',
  kv85: 'A stop-gap heavy tank of late 1943: the KV-1S hull with a new turret and 85mm gun to counter the Tiger. Only about 150 were made before the IS-2 replaced it.',
  t80bvm: 'A developer easter egg forty years out of place: the 2017 modernisation of the gas-turbine T-80, with Relikt reactive armour and a 125mm 2A46M-4 fed by an autoloader. Only on dev servers.',
  is2: 'A heavy breakthrough tank named after Iosif Stalin, with a 122mm D-25T gun able to knock out Tigers and Panthers, in service from 1944. Slow to reload, and it carried only 28 rounds.',
  su76: 'A light self-propelled gun on a lengthened T-70 chassis, with the 76mm ZiS-3 field gun in an open-topped compartment. Over 14,000 were built, second only to the T-34 among Soviet armoured vehicles.',
  su85: 'A tank destroyer on the T-34 chassis with an 85mm gun, introduced in late 1943 after Kursk showed the need to fight Tigers and Panthers at range.',
  su100: 'Successor to the SU-85 with a 100mm D-10S gun, from late 1944. One of the most powerful Soviet tank destroyers of the war.',
  su122: 'An assault gun on the T-34 chassis with a 122mm M-30 howitzer for infantry support. It fought at Kursk, and production gave way to the SU-85 later in 1943.',
  su152: 'Built in weeks in early 1943 by mounting a 152mm ML-20 gun-howitzer on the KV-1S chassis. Its success against German heavy armour at Kursk earned it the nickname Zveroboy, "beast killer".',
  isu152: 'The 152mm gun-howitzer on the heavier IS chassis, from late 1943. Used as a heavy assault gun, tank destroyer and bunker buster, and kept in service long after the war.',
  l640: 'Italy\'s last light tank, in service from 1941 with a 20mm Breda autocannon. Too lightly armoured for front-line fighting by 1943; about 280 were built.',
  m1340: 'The most numerous Italian tank of the war, with a 47mm gun and riveted armour. Effective in the early desert battles, but cramped, slow and outclassed by 1942.',
  p2640: 'Italy\'s heaviest tank, with a 75mm gun. Only a handful were ready before the armistice of September 1943; most were completed and used by German forces.',
  sem7518: 'A low assault gun with a short 75mm howitzer on the M13/40-family chassis. Built as a stop-gap, it became one of Italy\'s most effective armoured vehicles in North Africa.',
  m3stuart: 'American light tank with a 37mm gun, valued for its speed and reliability; British crews nicknamed it the "Honey". Thousands went to Britain and the Soviet Union under Lend-Lease.',
  m4sherman: 'The main American tank of the war, with nearly 50,000 built. Reliable, easy to maintain and quick to bring its gun to bear, it equipped the US, British, Soviet and many other armies.',
  m26: 'Heavy tank with a 90mm gun, rushed to Europe in early 1945 to counter the Tiger and Panther. Only a few hundred reached the front before the war ended.',
  m10: 'Tank destroyer on the Sherman chassis with a 3-inch gun in an open-topped turret, in service from 1942. It traded armour for speed and a powerful gun.',
  tetrarch: 'Light tank with a 2-pounder gun, later adapted to be carried into battle by glider. Tetrarchs landed with British airborne troops in Normandy in June 1944.',
  cromwell: 'Fast British cruiser tank with a 75mm gun, in service from 1944. Its Meteor engine, derived from the Spitfire\'s Merlin, made it one of the fastest tanks of the war.',
  matilda2: "The 'Queen of the Desert': a slow infantry tank with up to 78mm of armour that almost no German or Italian anti-tank gun could stop in 1940-41, until the 88mm was turned on it. Its 2-pounder had no high-explosive shell. Over a thousand went to the Soviet Union under Lend-Lease.",
  churchill: 'Heavily armoured infantry tank built to climb rough ground and obstacles; the Mark VII had up to 152mm of frontal armour. Churchills sent to the Soviet Union fought at Kursk.',
  achilles: 'The British conversion of the American M10 with the 17-pounder, one of the few Allied guns that could defeat the Tiger and Panther from the front at range.',
  nashorn: "The 'Rhinoceros': the long 88mm PaK 43 on a Panzer III/IV chassis with a thin, open-topped fighting compartment. First used in battle at Kursk, it could kill any Soviet tank from well beyond their reach, but had to stay out of return fire.",
  m1139: "Italy's first medium tank, with its 37mm gun in the hull and only machine guns in the small turret. Outclassed in North Africa within months of its arrival in 1940; most were lost by early 1941.",
  m1441: "The M13/40 with a more powerful diesel engine and desert air filters. Italy's most numerous tank, the backbone of its armoured divisions in North Africa through 1942.",
  m1542: "A lengthened M14/41 with a petrol engine and the longer 47/40 gun. Built in 1943 just before the armistice; many were taken over by the Germans.",
  sem4732: "The 47/32 anti-tank gun in an open box on the L6/40 light tank chassis. Used in North Africa and on the Eastern Front, including by Italian units on the Don in 1942.",
  sem7534: "The Semovente 75/18 rearmed with the higher-velocity 75/34 gun, giving Italy a self-propelled gun that could fight Allied tanks rather than only support infantry.",
  sem10525: "Nicknamed 'Bassotto' (dachshund) for its low, wide build. A powerful 105mm assault gun on the M43 chassis, mostly completed after the armistice and used by German units in Italy.",
  sem9053: "The powerful 90/53 anti-aircraft gun mounted at the back of an M14/41 chassis, with almost no protection for the crew. Only 30 were built, and they fought in Sicily in 1943.",
  m5stuart: "The M3 Stuart redesigned around two Cadillac car engines and an automatic gearbox, with a sloped front. Quick and dependable; by 1944 its 37mm gun was only good for scouting.",
  m24: "The Stuart's replacement from late 1944: a lightweight 75mm gun, wide tracks and torsion-bar suspension. One of the best light tanks of the war, still in service decades later.",
  m4a1_76: "The cast-hull Sherman with the T23 turret and the 76mm M1 gun, from 1944. Better against armour than the 75mm, though its HE shell was weaker.",
  m4a3e8: "'Easy Eight': the late-war Sherman with horizontal volute spring suspension and wide tracks, a Ford V8 and the muzzle-braked 76mm gun. Arrived in Europe at the turn of 1945.",
  m18: "A purpose-built tank destroyer that could top 80 km/h, trading armour for speed under the US 'seek, strike and destroy' doctrine. It had the highest kill ratio of any US armoured vehicle.",
  m36: "The M10 hull with a new open-topped turret carrying the 90mm M3 gun. From late 1944 it was the only US vehicle that could reliably defeat a Panther from the front.",
  m4a3e2: "An assault Sherman with extra armour welded on and a thick new turret, built in 1944 to lead breakthroughs. Only 254 were made, and they were prized by the crews who had them.",
  t28gmc: "A 95-tonne casemate gun with 305mm of frontal armour and a 105mm gun, designed to crack the Siegfried Line. The two prototypes were finished after the war in Europe had ended.",
  crusader3: "The Crusader cruiser tank rearmed with the 6-pounder in a cramped two-man turret. Fast on the desert and fought at El Alamein in 1942, but unreliable in service.",
  firefly: "A British conversion that squeezed the 17-pounder into the Sherman's turret. Usually one per troop of four in Normandy, it was the one tank German crews tried to knock out first.",
  comet: "Developed from the Cromwell, with a shortened 17-pounder (the 77mm HV) in a new turret. In service from early 1945 and one of the best British tanks of the war.",
  archer: "The 17-pounder mounted facing backwards over the Valentine's engine deck, which kept the vehicle short and low. Crews fired from ambush, then simply drove off forwards.",
  tortoise: "A 78-tonne assault gun with 228mm of armour and the 32-pounder, designed to break the Siegfried Line. Six were built after the war and only ever tested.",
  valentine: "Vickers' private-venture infantry tank of 1940. Over 8,000 were built in Britain and Canada, more than any other British tank of the war, and some 3,800 went to the Soviet Union under Lend-Lease. The Mk IX swapped the 2-pounder for the 6-pounder, which left room for only two men in the turret and no coaxial machine gun.",
  blitz: "Opel's 3-ton truck, built from 1937 at Brandenburg in a factory owned by General Motors. Well over 100,000 were made, more than any other German truck, and it hauled supplies, troops and guns on every front.",
  bussing: "A 4.5-ton heavy truck built from 1942, one of the few German designs meant to replace the many civilian types pressed into service. Big enough to haul the heavy 8.8 cm Pak 43/41, the \"barn door\" anti-tank gun.",
  zis5: "The Moscow ZiS factory's 3-ton truck from 1933, the backbone of Red Army transport. The wartime ZiS-5V was stripped to the minimum: a wooden cab, one headlight and brakes on the rear wheels only.",
  us6: "Around 150,000 of these American 6x6 trucks reached the Soviet Union under Lend-Lease, where the troops called them \"Studers\". Rugged and powerful, they towed the heaviest guns and carried the Katyusha rocket launchers.",
  cckw: "The \"Deuce and a Half\", a 2.5-ton 6x6 built by GMC in over half a million copies. It carried the US Army across Europe, most famously on the Red Ball Express that kept the advance supplied after Normandy.",
  diamondt: "A 4-ton 6x6 cargo truck and prime mover from Chicago's Diamond T company. Strong enough to tow heavy artillery and anti-aircraft guns, including the 90 mm that also served against tanks.",
  bedford: "The British Army's standard four-wheel-drive 3-ton truck, with over 50,000 built from 1941. Nicknamed the \"Queen Lizzie\", it served as troop carrier, workshop, fuel tanker and gun tower.",
  matador: "AEC's four-wheel-drive artillery tractor, built in some 9,000 copies. It towed medium guns and the 3.7-inch anti-aircraft gun, and its winch could drag a gun out of mud that stopped everything else.",
  fiat626: "Italy's standard medium truck from 1939, a 3-ton cab-over-engine design. It served in North Africa, Russia and the Balkans, and the Germans kept building and using it after 1943.",
  fiat666: "A 6-ton heavy truck from 1939 with the cab over the engine, the Italian army's workhorse for heavy loads. Production carried on after the war.",
  m3lee: "The stopgap of 1941: the US had no turret that could take a 75mm yet, so the gun went into a sponson on the right of the hull, with a 37mm turret on top. Tall and awkward, but in the desert at Gazala in 1942 it gave the British their first tank that could fight the Panzer IV with high explosive and armour-piercing alike. The British called it the Lee or, with their own turret, the Grant.",
  grant: "The M3 built to a British order, with a lower, roomier turret that carried the radio in a rear bustle and dropped the American cupola machine gun. Arriving in the desert in 1942, the Grant gave the Eighth Army a 75mm gun that could fire high explosive at the German anti-tank guns its 2-pounders could not touch.",
};
function placeInfoTip(x, y) {
  const t = ui.infotip, w = t.offsetWidth, h = t.offsetHeight;
  t.style.left = Math.max(8, Math.min(innerWidth - w - 8, x + 16)) + 'px';
  t.style.top = (y + 18 + h > innerHeight - 8 ? y - h - 12 : y + 18) + 'px';
}
// opens on the two coalitions; clicking one shows its nations (your own side's coalition opens on your nation)
const COALITION_ORDER = { Axis: ['de', 'it'], Allies: ['su', 'us', 'gb'] };
const heroOpen = () => !document.getElementById('infohero').classList.contains('hidden');
// (opened by a click, so audio can start here: browsers only allow it after a user gesture, and the coalition
// hums play on hover)
// (public/pages.js shows and hides the page itself)
function openInfo() { showHero(); }
function closeInfo() { Sound.humStop(); ui.infotip.classList.add('hidden'); }
// ---- the Axis vs Allies page: slow battlefield smoke drifting across behind the two coalitions, low and heavy,
// with a few embers rising through it. Soft puffs, each drawn once and then scaled, turned and faded; it only runs
// while the page is open. ----
const heroSmoke = (() => {
  const hero = document.getElementById('infohero'), cv = document.createElement('canvas');
  cv.className = 'herosmoke'; cv.setAttribute('aria-hidden', 'true');
  const panel = hero.parentElement; panel.insertBefore(cv, panel.firstChild);   // the whole page, edge to edge
  const c = cv.getContext('2d');
  // a soft puff in a few tones: soot, grey and dust caught by firelight
  const puff = (r, g, b) => {
    const p = document.createElement('canvas'); p.width = p.height = 160;
    const pc = p.getContext('2d'), gr = pc.createRadialGradient(80, 80, 0, 80, 80, 80);
    gr.addColorStop(0, `rgba(${r},${g},${b},1)`); gr.addColorStop(0.35, `rgba(${r},${g},${b},0.6)`); gr.addColorStop(0.7, `rgba(${r},${g},${b},0.18)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
    pc.fillStyle = gr; pc.fillRect(0, 0, 160, 160);
    return p;
  };
  const tones = [puff(46, 42, 36), puff(92, 86, 74), puff(140, 128, 108), puff(150, 92, 60)];
  let parts = [], embers = [], raf = 0, last = 0, W0 = 0, H0 = 0;
  const smoke = (w, h, anywhere) => ({
    x: anywhere ? Math.random() * w * 1.2 - w * 0.1 : -w * 0.15 - Math.random() * w * 0.1, y: h * (0.25 + Math.random() * 0.85),
    r: h * (0.18 + Math.random() * 0.32), vx: w * (0.006 + Math.random() * 0.014), vy: -h * (0.002 + Math.random() * 0.008),
    rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 0.06, a: 0.08 + Math.random() * 0.12,
    t: anywhere ? Math.random() : 0, life: 18 + Math.random() * 16,
    tone: Math.random() < 0.12 ? 3 : Math.floor(Math.random() * 3),
  });
  const ember = (w, h) => ({ x: Math.random() * w, y: h * (0.9 + Math.random() * 0.2), vx: (Math.random() - 0.3) * 12, vy: -(14 + Math.random() * 26),
    t: 0, life: 4 + Math.random() * 5, s: 1 + Math.random() * 1.6, f: Math.random() * TAU });
  function frame(ms) {
    const info = document.getElementById('info');
    if (hero.classList.contains('hidden') || info.classList.contains('hidden')) { raf = 0; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height); return; }
    const dt = Math.min(0.05, last ? (ms - last) / 1000 : 0); last = ms;
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
    if (w !== W0 || h !== H0) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); W0 = w; H0 = h;
      parts = Array.from({ length: 40 }, () => smoke(w, h, true)); embers = [];
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      p.t += dt / p.life; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.r *= 1 + 0.012 * dt;
      if (p.t >= 1 || p.x - p.r > w * 1.1) { parts[i] = smoke(w, h, false); continue; }
      const fade = Math.min(1, p.t * 4) * Math.min(1, (1 - p.t) * 3);       // in, hold, out
      c.globalAlpha = p.a * fade;
      c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.drawImage(tones[p.tone], -p.r, -p.r, p.r * 2, p.r * 2); c.restore();
    }
    // embers: a few at a time, flickering as they rise and drift
    if (embers.length < 14 && Math.random() < dt * 3) embers.push(ember(w, h));
    c.globalCompositeOperation = 'lighter';
    embers = embers.filter(e => (e.t += dt / e.life) < 1);
    for (const e of embers) {
      e.x += (e.vx + Math.sin(e.f + e.t * 9) * 6) * dt; e.y += e.vy * dt;
      c.globalAlpha = Math.min(1, e.t * 6) * (1 - e.t) * (0.55 + 0.45 * Math.sin(e.f + e.t * 40));
      c.fillStyle = '#ffb35c'; c.beginPath(); c.arc(e.x, e.y, e.s, 0, TAU); c.fill();
    }
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    raf = requestAnimationFrame(frame);
  }
  return { start() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } } };
})();
function showHero() {
  const hero = document.getElementById('infohero');
  hero.classList.remove('hidden');
  heroSmoke.start();
  document.getElementById('infonation').classList.add('hidden');
  ui.infotip.classList.add('hidden');
  // replay the entrance animation every time
  hero.classList.remove('enter'); void hero.offsetWidth; hero.classList.add('enter');
}
// Clicking a coalition: the picked half lights up and zooms toward you while the other slides off its side,
// then the coalition's page fades and scales in (instant when the system asks for reduced motion).
const COAL_LEAVE_MS = 380;
let coalLeaving = false;
function openCoalition(coal) {
  const hero = document.getElementById('infohero');
  if (coalLeaving) return;
  Sound.humStop();
  if (hero.classList.contains('hidden') || matchMedia('(prefers-reduced-motion: reduce)').matches) { showCoalition(coal); return; }
  coalLeaving = true;
  hero.querySelectorAll('.herohalf').forEach(b => b.classList.toggle('picked', b.dataset.coal === coal));
  hero.classList.remove('enter'); hero.classList.add('leaving');
  setTimeout(() => {
    coalLeaving = false;
    hero.classList.remove('leaving');
    hero.querySelectorAll('.herohalf').forEach(b => b.classList.remove('picked'));
    showCoalition(coal);
  }, COAL_LEAVE_MS);
}
// Switching nation tabs: the current content slides out the way you're moving and the new nation slides in
// from the other side (dir +1 = to a tab further right, -1 = back). Instant with reduced motion.
function swapContent(el, dir, render) {
  if (!dir || matchMedia('(prefers-reduced-motion: reduce)').matches) { render(); return; }
  clearTimeout(el._swapT);
  el.style.setProperty('--dir', dir);
  el.classList.remove('swapin'); el.classList.add('swapout');
  el._swapT = setTimeout(() => {
    el.classList.remove('swapout');
    render(); el.scrollTop = 0;
    void el.offsetWidth; el.classList.add('swapin');
  }, 160);
}
let infoTeam = null;
function showCoalition(coal) {
  document.getElementById('infohero').classList.add('hidden');
  const page = document.getElementById('infonation');
  page.classList.remove('hidden');
  page.classList.remove('enter'); void page.offsetWidth; page.classList.add('enter');
  const cv = document.getElementById('coalbadge');
  drawCoalitionBadge(cv.getContext('2d'), coal, cv.width, cv.height);
  document.getElementById('coalname').textContent = coal;
  const tabs = document.getElementById('nationtabs'), list = COALITION_ORDER[coal];
  // each tab: the nation's emblem (popping in like the coalition shield) and its name
  tabs.innerHTML = list.map(t => `<button class="${t}" data-team="${t}"><canvas width="48" height="48"></canvas><span>${escapeHtml(TEAMS[t].name)}</span></button>`).join('');
  tabs.querySelectorAll('button').forEach(b => {
    const cv = b.querySelector('canvas'), c = cv.getContext('2d');
    c.clearRect(0, 0, cv.width, cv.height); c.save(); c.translate(cv.width / 2, cv.height / 2);
    drawFactionMark(c, b.dataset.team, cv.width * 0.36); c.restore();
  });
  tabs.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    const to = b.dataset.team;
    if (to === infoTeam) return;
    const dir = Math.sign(list.indexOf(to) - list.indexOf(infoTeam)) || 1;
    tabs.querySelectorAll('button').forEach(x => x.classList.toggle('sel', x.dataset.team === to));   // tab lights at once
    const mk = b.querySelector('canvas'); mk.classList.remove('pop'); void mk.offsetWidth; mk.classList.add('pop');   // its emblem pops
    swapContent(document.getElementById('infobody'), dir, () => showInfo(to));
  }));
  showInfo(list.includes(playerTeam) ? playerTeam : list[0]);
}
function showInfo(team) {
  infoTeam = team;
  document.querySelectorAll('#nationtabs button').forEach(b => b.classList.toggle('sel', b.dataset.team === team));
  const body = document.getElementById('infobody');
  const F = FACTION_INFO[team];
  let html = `<div class="infohead">
    <canvas width="160" height="160" data-mark="${team}"></canvas>
    <div class="infotext">
      <div class="infoname">${escapeHtml(TEAMS[team].name)}${Z.FACTIONS[team].playable ? '' : '<span class="infosoon">Coming soon</span>'}</div>
      <div class="infonative">${escapeHtml(NATIVE_NAME[team] || '')}</div>
      <div class="infocoal"><canvas width="64" height="72" data-coal="${F.coalition}"></canvas>${F.coalition}</div>
      <p>${escapeHtml(F.desc)}</p>
    </div>
  </div>`;
  // ranks: the first two are only held by AI crews; players start at the third and climb with score
  // ranks left to right, lowest first, numbered
  html += '<div class="infosec">Ranks</div><div class="rranks">';
  RANKS[team].forEach((r, i) => {
    const req = i < 2 ? '<span class="rscore muted">AI crews only</span>'
      : i === 2 ? '<span class="rscore">Starting rank</span>'
      : `<span class="rscore">${fmt(RANK_SCORE[i])} score</span>`;
    html += `<div class="rcard"><span class="rnum">${i + 1}</span><canvas width="120" height="120" data-rank="${i}"></canvas>` +
      `<b>${escapeHtml(r[1])}</b><small>${escapeHtml(r[0])}</small>${req}</div>`;
  });
  html += '</div>';
  // vehicles by category; hover one for a little of its real history
  html += '<div class="infosec">Vehicles</div>';
  CAT_ORDER.forEach(ci => {
    const cat = CATS[ci];
    const ids = CLASS_IDS.filter(id => CLASSES[id].faction === team && CLASSES[id].cat === ci && (CLASSES[id].enabled || !Z.FACTIONS[team].playable))
      .sort((a, b) => CLASSES[a].idx - CLASSES[b].idx);
    if (!ids.length) return;
    html += `<div class="infocat">${escapeHtml(cat.name)}</div><div class="infoveh">`;
    for (const id of ids) html += `<div data-id="${id}"><canvas width="320" height="240" data-veh="${id}"></canvas>${escapeHtml(CLASSES[id].name)}</div>`;
    html += '</div>';
  });
  body.innerHTML = html;
  body.querySelectorAll('canvas[data-mark]').forEach(cv => {
    const c = cv.getContext('2d'); c.save(); c.translate(cv.width / 2, cv.height / 2);
    drawFactionMark(c, team, cv.width * 0.36); c.restore();
  });
  body.querySelectorAll('canvas[data-coal]').forEach(cv => drawCoalitionBadge(cv.getContext('2d'), cv.dataset.coal, cv.width, cv.height));
  body.querySelectorAll('canvas[data-rank]').forEach(cv => {
    const c = cv.getContext('2d');
    drawInsignia(c, team, +cv.dataset.rank, cv.width / 2, cv.height / 2, cv.height * 0.7);
  });
  body.querySelectorAll('canvas[data-veh]').forEach(cv => drawPreview(cv, cv.dataset.veh, team, 0));
  // history tooltip that follows the cursor
  body.querySelectorAll('.infoveh > div').forEach(d => {
    const txt = VEHICLE_HISTORY[d.dataset.id];
    if (!txt) return;
    d.addEventListener('mouseenter', () => {
      ui.infotip.innerHTML = `<b>${escapeHtml(CLASSES[d.dataset.id].name)}</b>${escapeHtml(txt)}`;
      ui.infotip.classList.remove('hidden');
    });
    d.addEventListener('mousemove', e => placeInfoTip(e.clientX, e.clientY));
    d.addEventListener('mouseleave', () => ui.infotip.classList.add('hidden'));
  });
}

// =====================================================================
// DOM UI
// =====================================================================
const ui = {
  menu: document.getElementById('menu'),
  death: document.getElementById('death'),
  deathPicker: document.getElementById('deathpick'),
  status: document.getElementById('status'),
  deployBtn: document.getElementById('deploy'),
  panel: document.getElementById('deploypanel'),
  mapbar: document.getElementById('mapbar'),
  info: document.getElementById('info'),
  infotip: document.getElementById('infotip'),
  chat: document.getElementById('chat'),
  chatlog: document.getElementById('chatlog'),
  chatbar: document.getElementById('chatbar'),
  chatmode: document.getElementById('chatmode'),
  chatinput: document.getElementById('chatinput'),
  chathint: document.getElementById('chathint'),
  dpname: document.getElementById('dpname'),
};
let lastStatus = '';   // connection trouble, shown on the menu and the theatre map
function setStatus(text) {
  lastStatus = text;
  ui.status.textContent = text;
  ui.deployBtn.disabled = !!text;
  renderHomeEnter();
}

// Vehicle picker: every vehicle of the chosen side, grouped by role. Used on the menu and the death screen.
function sideClasses(team, sp = null) {
  return CLASS_IDS.filter(id => classOk(id, team, sp))
    .sort((a, b) => CLASSES[a].cat - CLASSES[b].cat || CLASSES[a].idx - CLASSES[b].idx);
}
// a class symbol (drawCatIcon) on a small canvas, drawn at 2x for crispness
function catSymbol(cv, cat, col = '#d9cf9f') {
  const g = cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
  drawCatIcon(g, cat, cv.width / 2, cv.height / 2, cv.width * 0.27, col);
}
// the footer: the vehicle you have selected (click a tile): its class, what's left of it, its logistics,
// its traits, gun and armour
function pickerDetail(el, id) {
  const c = CLASSES[id], box = el.querySelector('.vdetail');
  if (!c || !box) return;
  const left = poolArr(el.dataset.team || playerTeam, dmap.sel)[c.cat], cost = logiCost(id), wait = left > 0 ? logiWait(id) : 0;
  const stock = Z.RANGE ? '<b class="vcount">∞</b> in reserve' : `<b class="vcount${left > 0 ? '' : ' none'}">${left}</b> in reserve`;
  const lf = clamp(cost / logiLimit(), 0, 1);   // the same logistics ring as on the tiles
  const logi = `<span class="vdlogi"><i class="lring" style="--f:${lf};--c:${logiColor(lf)}"></i>+${mmss(cost)}</span>`
    + (wait > 0 ? `<span class="vdwait">Ready in ${mmss(wait)}</span>` : '');
  const gun = gunHtml(id);
  box.innerHTML = `<div class="vdhead"><canvas class="vsym" width="40" height="40"></canvas><div class="vdtext"><b>${escapeHtml(c.name)}</b>`
    + `<span class="vdmeta"><span class="vdstock">${stock}</span>${logi}</span></div></div>`
    + `<div class="vdbody"><div class="vdleft"><div class="vtraits">${traitsHtml(id)}</div>${gun ? `<div class="vdgun">${gun}</div>` : ''}</div>`
    + `<canvas class="vdarmor" width="300" height="250"></canvas></div>`
    + (tierOf(id) ? `<span class="vtier">${(window.ZTECH && window.ZTECH.RANKS[tierOf(id) - 1]) || tierOf(id)}</span>` : '');
  catSymbol(box.querySelector('.vsym'), c.cat, '#f0e8c8');
  const av = box.querySelector('.vdarmor');
  if (!drawArmorDiagram(av, id)) av.remove();
}
// ---- vehicle card (the picker's footer): traits (2 strengths, 1 weakness), gun, and a top-down armour diagram ----
// colour for an effective thickness: thin red -> orange -> yellow -> thick green
function armorColor(mm) {
  const stops = SET.colorblind   // orange (thin) -> pale -> blue (thick): readable without red/green
    ? [[0, [215, 105, 25]], [40, [235, 160, 70]], [80, [225, 220, 190]], [130, [110, 170, 235]], [200, [55, 115, 225]]]
    : [[0, [200, 60, 45]], [40, [220, 120, 50]], [80, [225, 195, 70]], [130, [140, 200, 90]], [200, [90, 190, 120]]];
  let i = 1; while (i < stops.length - 1 && mm > stops[i][0]) i++;
  const [m0, c0] = stops[i - 1], [m1, c1] = stops[i], f = clamp((mm - m0) / (m1 - m0), 0, 1);
  return `rgb(${c0.map((v, k) => Math.round(v + (c1[k] - v) * f)).join(',')})`;
}
// traits.js: the vehicle's two strengths and one weakness, each with its symbol
function traitsHtml(id) {
  const TR = window.ZTRAITS, tr = TR ? TR.traitsOf(id) : null;
  if (!tr) return '';
  return [...tr.pro, ...(tr.con ? [tr.con] : [])].map(t =>
    `<div class="attrait ${t.kind}"><svg viewBox="0 0 16 16" aria-hidden="true"><path fill-rule="evenodd" d="${TR.ICONS[t.icon] || ''}"/></svg>`
    + `<span>${escapeHtml(t.name)}</span></div>`).join('');
}
// the main gun's penetration (and APCR, and a second gun's)
function gunHtml(id) {
  const A = window.ZARMOR, c = CLASSES[id];
  if (!A || !c || !c.guns.length || c.support) return '';
  const apcr = A.ammoOf(id).apcr, g2 = c.grp2 >= 0 ? c.guns[c.grp2] : null;
  return `<span>Penetration <b>${A.penOf(id)} mm</b> AP</span>` + (apcr ? `<span><b>${A.apcrPenOf(id)} mm</b> APCR</span>` : '')
    + (g2 ? `<span>${g2.mm} mm gun <b>${g2.penMm} mm</b></span>` : '');
}
// top-down hull on a 150x125 canvas (drawn at 2x), front up, each side a plate coloured by its effective armour
function drawArmorDiagram(cv, id) {
  const A = window.ZARMOR, c = CLASSES[id];
  const g = cv.getContext('2d'), S = 2;
  g.setTransform(S, 0, 0, S, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
  if (!A || !c || !A.armorOf(id)) return false;
  const [front, side, rear] = A.armorOf(id), slope = A.slopeOf(id);
  const effFront = Math.round(front / Math.cos(slope * Math.PI / 180));
  const cx = 75, cy = 66, k = 40 / Math.max(c.hull[0], c.hull[1] * 1.2);
  const L = c.hull[0] * k, Wd = c.hull[1] * k, x0 = cx - Wd / 2, y0 = cy - L / 2, pw = 6;
  g.fillStyle = 'rgba(231,220,177,0.08)'; g.fillRect(x0, y0, Wd, L);
  const plate = (x, y, w, h, mm) => { g.fillStyle = armorColor(mm); g.fillRect(x, y, w, h); };
  plate(x0, y0 - pw, Wd, pw, effFront);                // front
  plate(x0, y0 + L, Wd, pw, rear);                     // rear
  plate(x0 - pw, y0, pw, L, side); plate(x0 + Wd, y0, pw, L, side);   // sides
  // a turret hint so the front reads at a glance
  g.fillStyle = 'rgba(231,220,177,0.18)';
  g.beginPath(); g.arc(cx, cy - L * 0.05, Wd * 0.28, 0, TAU); g.fill();
  g.fillRect(cx - 1, y0 - pw - 7, 2, cy - L * 0.05 - (y0 - pw - 7));
  const label = (txt, x, y, col, size = 12, align = 'center', weight = 600) => {
    g.font = `${weight} ${size}px Oswald, Impact, sans-serif`; g.textAlign = align; g.textBaseline = 'middle';
    g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.8)'; g.strokeText(txt, x, y); g.fillStyle = col; g.fillText(txt, x, y);
  };
  label(`${effFront} mm`, cx, y0 - pw - 15, armorColor(effFront), 13);
  if (slope) label(`${front} mm @ ${slope}°`, cx, y0 - pw - 28, '#a99f78', 9, 'center', 400);
  label(`${rear} mm`, cx, y0 + L + pw + 11, armorColor(rear));
  label(`${side}`, x0 - pw - 5, cy, armorColor(side), 12, 'right');
  label(`${side}`, x0 + Wd + pw + 5, cy, armorColor(side), 12, 'left');
  return true;
}

function buildPicker(el, team, sp = null) {
  if (!el) return;
  const nations = nationsAt(team, sp);
  el.dataset.nations = nations.join();
  selCls[team] = pickFor(team, sp);
  // more than one nation here (Elbe's line A: the US and Britain): a tab for each, opening on your pick's
  const tabs = nations.length > 1;
  el.innerHTML = (tabs ? '<div class="vtabs">' + nations.map(n => `<button class="vtab" data-n="${n}"><canvas width="40" height="40"></canvas>${escapeHtml(Z.FACTIONS[n].name)}</button>`).join('') + '</div>' : '')
    + '<div class="vgroups"></div><div class="vdetail"></div>';
  if (tabs) {
    el.querySelectorAll('.vtab').forEach(b => {
      const cv = b.querySelector('canvas'), c = cv.getContext('2d');
      c.save(); c.translate(cv.width / 2, cv.height / 2); drawFactionMark(c, b.dataset.n, cv.width * 0.36); c.restore();
      b.addEventListener('click', () => { Sound.click([0], 3600, 0.12); fillPicker(el, team, sp, b.dataset.n); });
    });
  }
  fillPicker(el, team, sp, tabs ? (CLASSES[selCls[team]] && nations.includes(CLASSES[selCls[team]].faction) ? CLASSES[selCls[team]].faction : nations[0]) : null);
}
// the vehicle list for one nation (nat), or for everyone who fights there (null)
function fillPicker(el, team, sp, nat) {
  hideClassTip();
  el.dataset.nat = nat || '';
  el.querySelectorAll('.vtab').forEach(b => b.classList.toggle('sel', b.dataset.n === nat));
  // on a nation's tab, your pick is one of its vehicles: the last one you chose of it, else its first
  if (nat && (!CLASSES[selCls[team]] || CLASSES[selCls[team]].faction !== nat)) {
    const mem = selCls['n:' + nat];
    selCls[team] = classOk(mem, team, sp) ? mem : sideClasses(team, sp).find(id => CLASSES[id].faction === nat) || selCls[team];
  }
  const groups = el.querySelector('.vgroups'), grids = {};
  groups.innerHTML = '';
  const catPos = id => CAT_ORDER.indexOf(CLASSES[id].cat);   // sections in CAT_ORDER, vehicles in their usual order within
  for (const id of sideClasses(team, sp).filter(id => !nat || CLASSES[id].faction === nat).map((id, i) => [id, i])
    .sort((a, b) => catPos(a[0]) - catPos(b[0]) || a[1] - b[1]).map(a => a[0])) {
    const cat = CLASSES[id].cat;
    if (!grids[cat]) {
      const sec = document.createElement('div');
      sec.className = 'vgroup';
      sec.innerHTML = `<div class="vgrouphead" data-cat="${cat}"><canvas class="vsym" width="36" height="36"></canvas>`
        + `<span class="vgname">${escapeHtml(CATS[cat].name)}</span>`
        + classHelp(cat)
        + `<span class="vcount"></span></div><div class="vgrid"></div>`;
      groups.appendChild(sec);
      catSymbol(sec.querySelector('canvas'), cat);
      const help = sec.querySelector('.vhelp');
      if (help) {
        wireClassHelp(help, cat);
      }
      grids[cat] = sec.querySelector('.vgrid');
    }
    const grid = grids[cat];
    const b = document.createElement('button');
    b.className = 'veh' + (id === selCls[team] ? ' sel' : '');
    b.dataset.id = id;
    // logistics cost: how much of the top-left ring this vehicle fills, and the time it adds
    const cost = logiCost(id), lf = clamp(cost / logiLimit(), 0, 1);
    b.innerHTML = `<canvas width="160" height="120"></canvas><div class="vtext"><span class="vname">${escapeHtml(CLASSES[id].name)}</span>`
      + `<em class="vlogi"><i class="lring" style="--f:${lf};--c:${logiColor(lf)}"></i>+${mmss(cost)}</em>`
      + `<em class="vcat"></em></div>` + (CLASSES[id].dev ? '<span class="vtier vdev">DEV</span>'
        : tierOf(id) ? `<span class="vtier">${(window.ZTECH && window.ZTECH.RANKS[tierOf(id) - 1]) || tierOf(id)}</span>` : '');
    b.title = CATS[CLASSES[id].cat].name;
    // a vehicle with none left can still be clicked, to look at it: it shows in the footer but isn't picked
    b.addEventListener('click', () => {
      if (b.classList.contains('empty')) { el.dataset.view = id; pickerMarks(el); pickerDetail(el, id); return; }
      selCls[team] = id; selCls['n:' + CLASSES[id].faction] = id; saveSel();
      el.dataset.view = ''; pickerMarks(el);
      pickerDetail(el, id);
    });
    grid.appendChild(b);
    drawPreview(b.querySelector('canvas'), id, team, 0);
  }
  el.dataset.view = '';
  pickerDetail(el, selCls[team]);
  el.dataset.team = team; el.dataset.sig = '';
  refreshPicker(el);
}
// a vehicle's tier: its rank in the research tree (techtree.js), or 0 when it isn't in one
function tierOf(id) {
  const T = window.ZTECH;
  if (!T) return 0;
  for (const n of T.NATIONS) { const q = (T.TREES[n] || []).find(x => x.id === id); if (q) return q.rank; }
  return 0;
}
// the picked tile, and the one only being looked at
function pickerMarks(el) {
  const sel = selCls[el.dataset.team], view = el.dataset.view;
  el.querySelectorAll('.veh').forEach(v => { v.classList.toggle('sel', v.dataset.id === sel); v.classList.toggle('viewing', !!view && v.dataset.id === view); });
}
// the (?) beside a class: its role in a sentence or two and three traits, beside the panel
const classTip = document.createElement('div');
classTip.className = 'classtip hidden';
document.body.appendChild(classTip);
// a class's (?) (the vehicle picker and the research tree): its card on hover, or on a click
const classHelp = cat => (CATS[cat].about ? '<button class="vhelp" type="button" aria-label="About this class">?</button>' : '');
function wireClassHelp(help, cat) {
  help.addEventListener('mouseenter', () => showClassTip(help, cat));
  help.addEventListener('mouseleave', hideClassTip);
  help.addEventListener('click', e => { e.stopPropagation(); classTip.classList.contains('hidden') ? showClassTip(help, cat) : hideClassTip(); });
}
function showClassTip(btn, cat) {
  const C = CATS[cat], TR = window.ZTRAITS;
  const tags = TR && C.tags ? C.tags.map(TR.traitTag).filter(Boolean) : [];
  classTip.innerHTML = `<div class="cthead"><canvas class="vsym" width="40" height="40"></canvas><b>${escapeHtml(C.name)}</b></div>`
    + `<p>${escapeHtml(C.about || '')}</p>`
    + `<div class="vtraits">${tags.map(t => `<div class="attrait ${t.kind}"><svg viewBox="0 0 16 16" aria-hidden="true"><path fill-rule="evenodd" d="${TR.ICONS[t.icon] || ''}"/></svg><span>${escapeHtml(t.name)}</span></div>`).join('')}</div>`;
  catSymbol(classTip.querySelector('canvas'), cat, '#f0e8c8');
  classTip.classList.remove('hidden');
  const r = btn.getBoundingClientRect(), panel = btn.closest('.deploypanel, .panel') || btn;
  const pr = panel.getBoundingClientRect(), w = classTip.offsetWidth, h = classTip.offsetHeight;
  let x = pr.left - w - 10; if (x < 8) x = Math.min(innerWidth - w - 8, pr.right + 10);
  classTip.style.left = x + 'px';
  classTip.style.top = clamp(r.top + r.height / 2 - h / 2, 8, innerHeight - h - 8) + 'px';
}
function hideClassTip() { classTip.classList.add('hidden'); }
// keep the reserve badges current; an empty category can't be picked. A vehicle held back by the
// logistics load can still be selected (you deploy once its countdown runs out).
function refreshPicker(el) {
  if (!el || !el.dataset.team) return;
  const team = el.dataset.team, r = poolArr(team, dmap.sel);
  const sig = r.join(',') + '|' + Math.ceil(logiLoad());
  if (sig === el.dataset.sig) return;
  el.dataset.sig = sig;
  el.querySelectorAll('.veh').forEach(b => {
    const c = CLASSES[b.dataset.id], n = r[c.cat], wait = n > 0 ? logiWait(c.id) : 0;
    b.querySelector('.vcat').textContent = n <= 0 ? 'none left' : '';
    b.classList.toggle('empty', n <= 0);
    b.classList.toggle('wait', wait > 0);
  });
  el.querySelectorAll('.vgrouphead').forEach(h => {
    const n = r[+h.dataset.cat], cnt = h.querySelector('.vcount');
    cnt.textContent = Z.RANGE ? '∞' : n; cnt.title = Z.RANGE ? 'Unlimited' : `${n} in reserve`;
    h.classList.toggle('none', !Z.RANGE && n <= 0);
  });
  const cur = CLASSES[selCls[team]];
  if (cur && r[cur.cat] <= 0) {
    const alt = sideClasses(team, dmap.sel).filter(id => !el.dataset.nat || CLASSES[id].faction === el.dataset.nat).find(id => r[CLASSES[id].cat] > 0);
    if (alt) selCls[team] = alt;
  }
  pickerMarks(el);
  pickerDetail(el, el.dataset.view || selCls[team]);
}
function saveSel() {
  try { localStorage.setItem('zitadelle.cls', JSON.stringify(selCls)); } catch (e) { /* ignore */ }
}
// ---- chat ----
const CHAT_LINES = 8;          // messages kept on screen
let chatOpen = false, chatMode = 'team';   // team chat by default; Tab goes team, platoon, all
const chatMsgs = [];
function openChat() {
  chatOpen = true;
  keys.clear(); mouse.down = mouse.rdown = false;      // stop driving/firing while typing
  ui.chatbar.classList.remove('hidden');
  ui.chatinput.value = '';
  updateChatMode();
  ui.chatinput.focus();
}
function closeChat() {
  if (!chatOpen) return;
  chatOpen = false;
  ui.chatbar.classList.add('hidden');
  ui.chatinput.blur();
}
function updateChatMode() {
  if (chatMode === 'platoon' && !platoon) chatMode = 'all';
  ui.chatmode.textContent = chatMode.toUpperCase();
  ui.chatmode.className = 'chatmode ' + chatMode;
}
function addChat(e) {
  const team = TEAM_IDS[e.t], el = document.createElement('div');
  el.className = 'chatline';
  // team-only messages are written in the team's colour; all-chat text stays plain
  const col = TEAMS[team] ? TEAMS[team].mini : '#ddd';
  // platoon messages: tagged, and in the platoon's colour
  el.innerHTML = e.sq ? `<span class="sqtag">[PLATOON]</span> <b style="color:${PLATOON_COL}">${escapeHtml(e.n)}</b>: <span style="color:${PLATOON_COL}">${escapeHtml(e.x)}</span>`
    : `<b style="color:${col}">${escapeHtml(e.n)}</b>: <span${e.tm ? ` style="color:${col}"` : ''}>${escapeHtml(e.x)}</span>`;
  ui.chatlog.appendChild(el);
  chatMsgs.push({ el, t: now });
  while (chatMsgs.length > 40) chatMsgs.shift().el.remove();
}
function updateChat() {
  ui.chat.classList.toggle('hidden', state === 'menu');
  ui.chathint.classList.toggle('hidden', chatOpen);
  // the last few messages stay up (no fading); older ones scroll away
  chatMsgs.forEach((m, i) => { m.el.style.display = i >= chatMsgs.length - CHAT_LINES ? '' : 'none'; });
}
ui.chatinput.addEventListener('keydown', e => {
  e.stopPropagation();                                     // typing never reaches the game's key handlers
  if (e.key === 'Tab') { e.preventDefault(); chatMode = chatMode === 'team' ? (platoon ? 'platoon' : 'all') : chatMode === 'platoon' ? 'all' : 'team'; updateChatMode(); }
  else if (e.key === 'Enter') {
    const x = ui.chatinput.value.trim();
    if (x) send({ t: 'chat', x, tm: chatMode !== 'all' ? 1 : 0, sq: chatMode === 'platoon' ? 1 : 0 });
    closeChat();
  } else if (e.key === 'Escape') closeChat();
});
ui.chatinput.addEventListener('blur', closeChat);
// Enter opens the chat while driving or looking at the battle map (on the vehicle panel Enter still deploys)
addEventListener('keydown', e => {
  if (e.key !== 'Enter' || chatOpen || showBoard || e.target.tagName === 'INPUT') return;
  if (state === 'play' || (state === 'dead' && dmap.open && dmap.stage === 'map')) { e.preventDefault(); openChat(); }
});

// ---- main gun ammo bar ----
const ammoBar = document.getElementById('ammobar');
const ammoBtn = { ap: ammoBar.querySelector('[data-a="ap"]'), apcr: ammoBar.querySelector('[data-a="apcr"]') };
// ---- component rack, left of the ammo: each component's health as a fill rising from the bottom, green when
// healthy through yellow to red; destroyed ones blink red with their repair countdown. Built from armor.js
// COMPONENT_IDS. ----
const PART_ICON = {
  tracks: '<rect x="2" y="7" width="20" height="10" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="7" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="17" cy="12" r="1.8" fill="currentColor"/>',
  engine: '<path d="M4 9h3V7h7v2h3l3 3v4h-3v2H7v-2H4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M1 11v4" stroke="currentColor" stroke-width="2"/>',
  ammo: '<path d="M12 2c2.8 3 3.8 6 3.8 9.5V20H8.2v-8.5C8.2 8 9.2 5 12 2z" fill="currentColor"/><rect x="7.4" y="20.4" width="9.2" height="2" fill="currentColor"/>',
  fuel: '<path d="M6 7l3-4h8l2 2v16H6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M9.5 11l6 6M15.5 11l-6 6" stroke="currentColor" stroke-width="1.8"/>',
};
const PART_SHORT = { tracks: 'TRACKS', engine: 'ENGINE', ammo: 'AMMO', fuel: 'FUEL' };
const partsRack = (() => {
  const A = window.ZARMOR, el = document.createElement('div');
  el.className = 'parts';
  el.innerHTML = (A ? A.COMPONENT_IDS.filter(k => !A.COMPONENTS[k].disabled) : []).map(k =>
    `<div class="part" data-k="${k}" title="${A.COMPONENTS[k].name}"><svg viewBox="0 0 24 24" aria-hidden="true">${PART_ICON[k] || ''}</svg><span>${PART_SHORT[k] || k.toUpperCase()}</span></div>`).join('');
  ammoBar.insertBefore(el, ammoBar.firstChild);
  return el;
})();
// ---- machine guns, right of the ammo: one small dial per MG, its ring emptying counterclockwise as the belt
// is used up, refilling (red) while the belt is changed; bright when it can bear on the cursor ----
const mgRack = document.createElement('div');
mgRack.className = 'mgrack';
ammoBar.appendChild(mgRack);
const MG_POS_SHORT = p => ({ coax: 'COAX', bow: 'BOW', roof: 'ROOF', 'rear turret': 'REAR', 'left MG turret': 'L TUR', 'right MG turret': 'R TUR' }[p] || p.toUpperCase());
let mgCls = null, mgSig = '';
function updateMgRack(cls) {
  if (cls.id !== mgCls) {
    mgCls = cls.id; mgSig = '';
    mgRack.innerHTML = (cls.mgs || []).map((m, i) =>
      `<div class="mg" title="${escapeHtml(m.pos)} ${escapeHtml(m.name)}"><div class="mgdial"><i></i><b>${escapeHtml(m.name)}</b></div><span>${escapeHtml(MG_POS_SHORT(m.pos))}</span></div>`).join('');
  }
  if (!cls.mgs) return;
  const sig = [you.ma, you.mr, you.mb].map(v => (Array.isArray(v) ? v.join(',') : v)).join('|');
  if (sig === mgSig) return;
  mgSig = sig;
  cls.mgs.forEach((m, i) => {
    const el = mgRack.children[i];
    if (!el) return;
    const n = Array.isArray(you.ma) ? you.ma[i] : m.clip, rl = Array.isArray(you.mr) ? you.mr[i] : 0;
    const changing = rl > 0, f = changing ? 1 - rl : clamp(n / m.clip, 0, 1);
    el.style.setProperty('--f', f);
    el.classList.toggle('changing', changing);
    el.classList.toggle('low', !changing && f < 0.25);
    el.classList.toggle('on', !!((you.mb >> i) & 1));
  });
}
// ---- repair kit, between the components and the ammo ----
const kitSlot = (() => {
  const el = document.createElement('div');
  el.className = 'aslot kit';
  el.innerHTML = '<div class="abadge"><span class="aname">KIT</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.2 5.2L3.8 17.2a1.6 1.6 0 0 0 2.3 2.3l5.7-5.7a4 4 0 0 0 5.2-5.2l-2.5 2.5-2.1-.6-.6-2.1z" fill="currentColor"/></svg></div><span class="apen"></span><span class="akey">R</span>';
  ammoBar.insertBefore(el, partsRack.nextSibling);
  if (!(window.ZARMOR && ZARMOR.REPAIR_KIT && ZARMOR.REPAIR_KIT.enabled)) el.style.display = 'none';   // switched off in armor.js
  return el;
})();
let kitSig = '';
function updateKitSlot() {
  const A = window.ZARMOR, total = (A && A.REPAIR_KIT && A.REPAIR_KIT.cooldown) || 75, cd = you.kc || 0;
  const broken = Array.isArray(you.pt) && (you.pt.some(v => v > 0) || (Array.isArray(you.ph) && you.ph.some(v => v < 0.999)));
  const sig = cd + '|' + broken;
  if (sig === kitSig) return;
  kitSig = sig;
  kitSlot.classList.toggle('cooling', cd > 0);
  kitSlot.classList.toggle('ready', !cd && broken);
  kitSlot.style.setProperty('--p', cd > 0 ? 1 - cd / total : 0);
  kitSlot.querySelector('.apen').textContent = cd > 0 ? mmss(cd) : '';
  kitSlot.title = cd > 0 ? `Repair kit: ready in ${cd} s` : 'Repair kit (R): fix every component at once';
}
let partsSig = '';
function updatePartsRack() {
  const A = window.ZARMOR;
  if (!A || !you || !Array.isArray(you.pt)) return;
  const ph = Array.isArray(you.ph) ? you.ph : you.pt.map(() => 1);
  const sig = you.pt.join(',') + '|' + ph.join(',');
  if (sig === partsSig) return;
  partsSig = sig;
  A.COMPONENT_IDS.forEach((k, i) => {
    const el = partsRack.querySelector(`[data-k="${k}"]`), down = you.pt[i] > 0;
    if (!el) return;
    const f = down ? 0 : clamp(ph[i], 0, 1);
    el.style.setProperty('--f', f);
    el.style.setProperty('--c', logiColor(1 - f));
    el.classList.toggle('down', down);
    el.querySelector('span').textContent = down ? mmss(you.pt[i]) : (PART_SHORT[k] || k.toUpperCase());
  });
}
let ammoSig = '';
function setAmmo(s) {
  if (state !== 'play' || !you || !you.alive) return;
  if (s === 'apcr' && !you.ar) { bigMessage('No APCR rounds for this gun', 1.2); return; }
  send({ t: 'ammo', s });
}
// (a display only: switched with 1 / 2)
function updateAmmoBar() {
  const cls = you ? clsByIdx(you.c) : null;
  const show = state === 'play' && you && you.alive && cls && cls.guns.length && cls.guns[0].main && you.ap !== undefined;
  ammoBar.classList.toggle('hidden', !show);
  if (!show) { ammoSig = ''; partsSig = ''; mgSig = ''; kitSig = ''; return; }
  updatePartsRack();
  updateKitSlot();
  updateMgRack(cls);
  // reload progress of the round going in (magazine guns: only while changing magazines)
  const prog = you.rl > 0 ? Math.round((1 - you.rl) * 50) / 50 : 0;
  const sig = [cls.id, you.ap, you.ar, you.as, you.aq, prog].join(',');
  if (sig === ammoSig) return;
  ammoSig = sig;
  const A = window.ZARMOR;
  for (const [s, b] of Object.entries(ammoBtn)) {
    const n = s === 'ap' ? you.ap : you.ar, pen = A ? (s === 'ap' ? A.penOf(cls.id) : A.apcrPenOf(cls.id)) : null;
    // (no count shown; an empty type just dims)
    b.querySelector('.apen').innerHTML = pen ? `${pen}<small>mm</small>` : '';
    const loaded = (s === 'apcr') === !!you.as, queued = (s === 'apcr') === !!you.aq && !loaded;
    b.classList.toggle('sel', loaded);
    b.classList.toggle('queued', queued);
    b.classList.toggle('loading', loaded && prog > 0);
    b.style.setProperty('--p', loaded ? prog : 0);
    b.classList.toggle('empty', !n);
  }
  // a gun that never had APCR: hide that button
  ammoBtn.apcr.style.display = A && A.ammoOf(cls.id).apcr ? '' : 'none';
}

function updateUI(dt) {
  updateAmmoBar();
  updateChat();
  document.body.classList.toggle('end-open', !!phase);   // hides the deploy-screen panels behind the end screen
  // the debrief's Main menu button (and a visible cursor), while you're in the battle rather than on the menu
  document.body.classList.toggle('debrief', !!phase && state !== 'menu' && endStage() > 0.5);
  if (state === 'dead') {
    if (dmap.open) updateDeployMap(dt);
    refreshPicker(ui.deathPicker);
    const b = document.getElementById('tohq');
    const can = !you || phase;
    b.disabled = !can; b.title = can ? 'Switch sides (T)' : 'You can only switch sides between battles';
  }
}

// menu
const nameInput = document.getElementById('name');
try {
  nameInput.value = localStorage.getItem('zitadelle.name') || '';
  playerTeam = Z.sideOf(localStorage.getItem('zitadelle.team') || 'axis');
  Object.assign(selCls, JSON.parse(localStorage.getItem('zitadelle.cls') || '{}'));
} catch (e) { /* storage unavailable */ }
const factionBtns = [...document.querySelectorAll('.faction')];
// each side's button shows its emblem: Balkenkreuz or red star
factionBtns.forEach(b => {
  b.querySelector('.fname').textContent = sideName(b.dataset.team);
  // under the side's name: the nations fighting for it here, or for a single nation its coalition (Germany: Axis)
  const nats = SIDE_NATIONS[b.dataset.team] || [];
  b.querySelector('.fnat').textContent = nats.length > 1 ? nats.map(n => Z.FACTIONS[n].name).join(' \u00b7 ') : nats.length ? Z.FACTIONS[nats[0]].coalition || '' : '';
  const cv = b.querySelector('canvas'), c = cv.getContext('2d');
  c.clearRect(0, 0, cv.width, cv.height);
  c.save(); c.translate(cv.width / 2, cv.height / 2);
  drawFactionMark(c, b.dataset.team, Math.min(cv.width, cv.height) * 0.36);
  c.restore();
});
// =====================================================================
// Progression (prototype): account level and a research tree of vehicles to unlock, per nation. Every point of
// battle score you earn becomes account XP; total XP sets your level, and unspent XP researches vehicles. The
// tree (public/techtree.js) has columns by rank and rows by vehicle type; each vehicle needs the one it comes
// from. Saved in this browser only, and it doesn't lock anything in battle yet.
// =====================================================================
const TECH = window.ZTECH || { RANKS: [], NATIONS: [], TREES: {} };
const TYPE_ORDER = CAT_ORDER.map(k => CATS[k].key);
// a nation's tree laid out: each vehicle's row (by type: carrying on along its parent's row where it can) and
// the type bands down the left
function techLayout(nation) {
  const nodes = (TECH.TREES[nation] || []).filter(n => CLASSES[n.id]).map(n => ({ ...n, cat: CLASSES[n.id].cat }));
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]));
  const bands = [];
  let rows = 0;
  for (const key of TYPE_ORDER) {
    const k = CATS.findIndex(c => c.key === key), r0 = rows;
    for (const n of nodes.filter(q => q.cat === k)) {
      const p = byId[n.from];
      if (p && p.cat === k && p.row != null && !p.cont) { n.row = p.row; p.cont = true; } else n.row = rows++;
    }
    if (rows > r0) bands.push({ cat: k, r0, r1: rows });
  }
  return { nodes, byId, bands, rows };
}
const PROG_KEY = 'zitadelle.progress';
// XP needed to go from level n to n + 1
const levelCost = n => 500 + 250 * (n - 1);
function levelOf(xp) {
  let n = 1, need = levelCost(1);
  while (xp >= need) { xp -= need; n++; need = levelCost(n); }
  return { level: n, into: xp, need };
}
let prog = { xp: 0, spent: 0, owned: [] };
try { Object.assign(prog, JSON.parse(localStorage.getItem(PROG_KEY) || '{}')); } catch (e) { /* storage unavailable */ }
let account = null;   // signed in: { research(id) -> the account after it }. The server then keeps the progress, not this browser
const saveProg = () => { if (account) return; try { localStorage.setItem(PROG_KEY, JSON.stringify({ xp: prog.xp, spent: prog.spent, owned: prog.owned })); } catch (e) { /* ignore */ } };
const progFree = () => prog.xp - prog.spent;
const techOwns = n => !!n && (n.cost === 0 || prog.owned.includes(n.id));
// 'owned' | 'next' (its parent is owned) | 'locked'; short: researchable but not enough XP
const techState = (L, n) => (techOwns(n) ? 'owned' : !n.from || techOwns(L.byId[n.from]) ? 'next' : 'locked');
let progNation = 'de', progSel = null, progLastScore = null, progLastTeam = null;
// battle score -> account XP (called with each snapshot's "you"; score drops back to 0 each battle)
function progTrackScore(y) {
  if (account || !y || typeof y.score !== 'number') return;   // signed in: the server counts it ('xp' messages)
  if (progLastScore != null && y.team === progLastTeam && y.score > progLastScore) {
    prog.xp += y.score - progLastScore; saveProg();
    if (progOpen()) renderProgress();
  }
  progLastScore = y.score; progLastTeam = y.team;
}
const progEl = document.getElementById('progress');
const progOpen = () => !progEl.classList.contains('hidden');
// the grid: card size, column and row pitch, the type labels on the left and the rank headers on top
const RT = { cw: 154, ch: 84, col: 186, row: 100, lbl: 176, head: 40 };
const ROMAN = r => TECH.RANKS[r - 1] || String(r);
function renderProgress() {
  const L = levelOf(prog.xp);
  document.getElementById('plevel').textContent = L.level;
  document.getElementById('pbar').style.width = `${(L.into / L.need) * 100}%`;
  document.getElementById('pxptext').textContent = `${fmt(L.into)} / ${fmt(L.need)} XP`;
  document.getElementById('pfree').textContent = fmt(progFree());
  // nation tabs: emblem, name, vehicles owned of the tree
  const tabs = document.getElementById('rnations');
  tabs.innerHTML = TECH.NATIONS.filter(n => TECH.TREES[n]).map(n => {
    const T = techLayout(n), own = T.nodes.filter(techOwns).length;
    return `<button class="rnat${n === progNation ? ' sel' : ''}" data-n="${n}"><canvas width="44" height="44"></canvas><span>${escapeHtml(Z.FACTIONS[n].name)}<small>${own} / ${T.nodes.length}</small></span></button>`;
  }).join('');
  tabs.querySelectorAll('.rnat').forEach(b => {
    const c = b.querySelector('canvas').getContext('2d');
    c.save(); c.translate(22, 22); drawFactionMark(c, b.dataset.n, 13); c.restore();
    b.addEventListener('click', () => switchProgNation(b.dataset.n));
  });
  renderTree();
  renderTechDetail();
}
function renderTree() {
  const T = techLayout(progNation), box = document.getElementById('ptree'), free = progFree();
  if (!progSel || !T.byId[progSel]) progSel = (T.nodes.find(n => techState(T, n) === 'next') || T.nodes[0] || {}).id || null;
  const ranks = Math.max(1, ...T.nodes.map(n => n.rank));
  const W = RT.lbl + ranks * RT.col, Hh = RT.head + T.rows * RT.row + 8;
  const X = n => RT.lbl + (n.rank - 1) * RT.col + (RT.col - RT.cw) / 2, Y = n => RT.head + n.row * RT.row + (RT.row - RT.ch) / 2;
  box.style.width = W + 'px'; box.style.height = Hh + 'px';
  // branches: out of the parent's right side, across to just before the child's column, then in
  let lines = '';
  for (const n of T.nodes) {
    const p = T.byId[n.from];
    if (!p) continue;
    const x1 = X(p) + RT.cw, y1 = Y(p) + RT.ch / 2, x2 = X(n), y2 = Y(n) + RT.ch / 2, xm = x2 - (RT.col - RT.cw) / 2;
    const st = techState(T, n);
    lines += `<path class="rl ${st}" d="${y1 === y2 ? `M${x1} ${y1}H${x2}` : `M${x1} ${y1}H${xm}V${y2}H${x2}`}"/>`;
  }
  box.innerHTML = `
    <div class="rcols">${Array.from({ length: ranks }, (_, i) => `<span style="left:${RT.lbl + i * RT.col}px;width:${RT.col}px">Rank ${ROMAN(i + 1)}</span>`).join('')}</div>
    ${T.bands.map(b => `<div class="rband" style="top:${RT.head + b.r0 * RT.row}px;height:${(b.r1 - b.r0) * RT.row}px"><span class="rbandlbl"><canvas width="40" height="40" data-cat="${b.cat}"></canvas><span>${escapeHtml(CATS[b.cat].name)}</span>${classHelp(b.cat)}</span></div>`).join('')}
    <svg class="rlines" width="${W}" height="${Hh}">${lines}</svg>
    ${T.nodes.map(n => {
      const st = techState(T, n), short = st === 'next' && free < n.cost;
      const foot = st === 'owned' ? (n.cost === 0 ? 'Starter' : 'Owned') : `${fmt(n.cost)} XP`;
      return `<button class="rnode ${st}${short ? ' short' : ''}${n.id === progSel ? ' sel' : ''}" data-id="${n.id}" style="left:${X(n)}px;top:${Y(n)}px;width:${RT.cw}px;height:${RT.ch}px">
        <span class="rnhead"><small>${ROMAN(n.rank)}</small><canvas class="rnsym" width="36" height="36" title="${escapeHtml(CATS[n.cat].name)}"></canvas><span class="rnname">${escapeHtml(CLASSES[n.id].name)}</span></span>
        <canvas class="rnimg" width="304" height="100"></canvas>
        <span class="rnfoot">${foot}</span></button>`;
    }).join('')}`;
  box.querySelectorAll('canvas[data-cat]').forEach(cv => {
    const cat = +cv.dataset.cat, help = cv.parentElement.querySelector('.vhelp');
    drawCatIcon(cv.getContext('2d'), cat, 20, 20, 9, '#d9cf9f');
    if (help) wireClassHelp(help, cat);
  });
  box.querySelectorAll('.rnode').forEach(b => {
    drawTechIcon(b.querySelector('.rnimg'), b.dataset.id, progNation);
    drawCatIcon(b.querySelector('.rnsym').getContext('2d'), CLASSES[b.dataset.id].cat, 18, 18, 12, '#d9cf9f');
    b.addEventListener('click', () => { progSel = b.dataset.id; Sound.click([0], 3600, 0.12); box.querySelectorAll('.rnode').forEach(x => x.classList.toggle('sel', x === b)); renderTechDetail(); });
    b.addEventListener('dblclick', () => researchTech(b.dataset.id));
  });
}
// the selected vehicle: picture, what it is, the research button and its numbers
function renderTechDetail() {
  const el = document.getElementById('rdetail'), T = techLayout(progNation), n = T.byId[progSel];
  if (!n) { el.innerHTML = ''; return; }
  const c = CLASSES[n.id], A = window.ZARMOR, st = techState(T, n), free = progFree();
  const arm = (A && A.armorOf(n.id)) || [0, 0, 0], pen = A ? A.penOf(n.id) : 0, apcr = A && A.apcrPenOf ? A.apcrPenOf(n.id) : 0;
  const g = c.guns[0] || { reload: 1, dmg: 0, kind: 'shell' };
  const reload = 0.5 * g.reload * Z.RELOAD_MULT[g.kind], dmg = Math.round(13 * g.dmg * Z.DMG_MULT[g.kind]);
  const SUP = window.ZSUPPORT, builds = c.support && SUP ? SUP.buildsOf(c.id) : [], built = builds.length ? builds : null;
  const row = (label, txt) => `<div class="rstat"><span>${label}</span><b>${txt}</b></div>`;
  const parent = T.byId[n.from];
  let action;
  if (st === 'owned') action = `<button class="btn rbtn owned" disabled>${n.cost === 0 ? 'Starter vehicle' : 'Researched'}</button>`;
  else if (st === 'locked') action = `<button class="btn rbtn" disabled>Research the ${escapeHtml(CLASSES[parent.id].name)} first</button>`;
  else if (free < n.cost) action = `<button class="btn rbtn" disabled>Need ${fmt(n.cost - free)} more XP</button>`;
  else action = `<button class="btn rbtn go" id="rresearch">Research · ${fmt(n.cost)} XP</button>`;
  el.innerHTML = `
    <div class="rdimg"><canvas width="560" height="300"></canvas></div>
    <h2>${escapeHtml(c.name)}</h2>
    <div class="rdkind">${escapeHtml(c.role || CATS[c.cat].name)} · Rank ${ROMAN(n.rank)}</div>
    ${action}
    ${c.desc ? `<p class="rddesc">${escapeHtml(c.desc)}</p>` : ''}
    <div class="vtraits rdtraits">${traitsHtml(n.id)}</div>
    ${row('Front armour', `${arm[0]} mm`)}
    ${row('Side armour', `${arm[1]} mm`)}
    ${built ? '' : row('Penetration', `${pen} mm${apcr ? ` · ${apcr} APCR` : ''}`) + row('Gun', `${g.mm || '?'} mm`) + row('Damage', dmg) + row('Reload', `${reload.toFixed(1)} s`)}
    ${row('Health', Math.round(c.hp * 100))}
    ${row('Speed', `${c.kph} km/h`)}
    ${built ? `<div class="rdsec">Builds</div>
    ${built.filter(id => SUP.EMPLACEMENTS[id]).map(id => { const E = SUP.EMPLACEMENTS[id]; return `<div class="rdfrom"><b>${escapeHtml(E.name)}</b>: ${E.kind === 'mortar' ? `mortar, fires over buildings out to ${E.maxRange}` : `${E.penMm} mm penetration`}, ${E.reload} s reload${E.kind === 'mortar' ? '' : `, ${Math.round(E.arc * 360 / Math.PI)}° arc of fire`}. ${SUP.costOf(id)} supplies, ${SUP.timeOf(id)} s to emplace.</div>`; }).join('')}
    <div class="rdfrom">${SUP.worksOn().length ? `Also ${SUP.worksOn().map(id => `<b>${escapeHtml(SUP.WORKS[id].name.toLowerCase())}</b> (${SUP.costOf(id)})`).join(', ')}. ` : ''}Carries ${SUP.carryOf(c.id)} supplies per trip.</div>` : `
    ${c.grp2 >= 0 ? (g2 => `<div class="rdfrom">Second gun (fires with the main gun): <b>${g2.mm} mm</b> in the turret, ${g2.penMm} mm penetration, ${Math.round(13 * g2.dmg * Z.DMG_MULT[g2.kind])} damage, ${(0.5 * g2.reload * Z.RELOAD_MULT[g2.kind]).toFixed(1)} s reload.</div>`)(c.guns[c.grp2]) : ''}`}`;
  drawPreview(el.querySelector('.rdimg canvas'), n.id, progNation, 0);
  const go = document.getElementById('rresearch');
  if (go) go.addEventListener('click', () => researchTech(n.id));
}
const setProg = a => { prog = { xp: a.xp, spent: a.spent, owned: a.owned }; };
function researchTech(id) {
  const T = techLayout(progNation), n = T.byId[id];
  if (!n || techState(T, n) !== 'next' || progFree() < n.cost) return;
  if (account) account.research(id).then(a => { setProg(a); researched(id); }, () => renderProgress());
  else { prog.spent += n.cost; prog.owned.push(id); saveProg(); researched(id); }
}
function researched(id) {
  Sound.tone([523, 659, 784], 0.09, 0.06);
  const wrap = document.getElementById('rtreewrap'), sx = wrap.scrollLeft, sy = wrap.scrollTop;
  renderProgress();
  wrap.scrollLeft = sx; wrap.scrollTop = sy;
  const b = document.querySelector(`.rnode[data-id="${id}"]`);
  if (b) b.classList.add('flash');
}
function switchProgNation(to) {
  if (to === progNation) return;
  Sound.click([0], 3600, 0.12);
  const dir = Math.sign(TECH.NATIONS.indexOf(to) - TECH.NATIONS.indexOf(progNation)) || 1;
  progNation = to; progSel = null;
  document.querySelectorAll('.rnat').forEach(x => x.classList.toggle('sel', x.dataset.n === to));   // tab lights at once
  const wrap = document.getElementById('rtreewrap');
  swapContent(wrap, dir, () => { renderProgress(); wrap.scrollLeft = 0; });
}
function openProgress() {
  progNation = TECH.TREES[myNation(playerTeam)] ? myNation(playerTeam) : 'de';
  progSel = null;
  renderProgress();
}
// test tools: free XP and a reset, for guests on a dev server (npm run dev)
function showProgTools() { document.getElementById('ptools').classList.toggle('hidden', !devMode || !!account); }
document.getElementById('pgive').addEventListener('click', () => { prog.xp += 1000; saveProg(); renderProgress(); });
document.getElementById('preset').addEventListener('click', () => { prog = { xp: 0, spent: 0, owned: [] }; saveProg(); renderProgress(); });

function selectFaction(team) {
  playerTeam = team;
  factionBtns.forEach(b => b.classList.toggle('sel', b.dataset.team === team));
}
factionBtns.forEach(b => b.addEventListener('click', () => selectFaction(b.dataset.team)));
selectFaction(playerTeam === 'allies' ? 'allies' : 'axis');
function startGame() {
  if (!connected || rosterMismatch) return;
  playerName = (nameInput.value.trim() || 'Commander').slice(0, 16);
  try { localStorage.setItem('zitadelle.name', nameInput.value.trim()); localStorage.setItem('zitadelle.team', playerTeam); } catch (e) { /* ignore */ }
  Sound.init();
  openDeployMap();
}
ui.deployBtn.addEventListener('click', startGame);
nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') startGame(); });

// =====================================================================
// Home: a theatre map of Europe. Pick a front (shared/fronts.js), then the menu above picks a name and a side.
// A front is a battle rotation: this server runs one front and plays its maps in turn (ZFRONT / ZROTATION
// come with the map in /map.js). The fronts it isn't running show as coming soon.
// =====================================================================
// ready: the front has maps, but this server is running another one
const FRONTS = (window.ZFRONTS || []).map(f => ({ ...f, live: f.id === window.ZFRONT, ready: !!(window.ZFRONT_MAPS || {})[f.id] }));
// a map that belongs to no front (one being made in the editor) still gets a marker, so it can be played
if (!FRONTS.some(f => f.live)) {
  const th = MAP.theatre || {};
  FRONTS.unshift({ id: MAP_ID, name: MAP.name, date: th.date || '', live: true,
    lon: th.lon != null ? th.lon : 24, lat: th.lat != null ? th.lat : 50, sides: [SIDE_NATIONS.axis, SIDE_NATIONS.allies],
    desc: th.desc || (Z.RANGE ? 'A test range: every vehicle parked as a dummy, for trying out your guns against their armour.' : `${TEAMS[ATTACKER].name} attacks; ${TEAMS[DEFENDER].name} defends.`) });
}
const ROTATION = window.ZROTATION && window.ZROTATION.length ? window.ZROTATION : [{ id: MAP_ID, name: MAP.name }];
const homeEl = document.getElementById('home'), euSvg = document.getElementById('eumap'), briefEl = document.getElementById('brief');
const EU = window.EUROPE;
const euProj = (lon, lat) => [(lon - EU.lon0) * EU.c * EU.k, (EU.lat1 - lat) * EU.k];
const SVGNS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs, parent) => {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
};
let homeSel = (FRONTS.find(f => f.live) || FRONTS[0]).id;
const homeOpen = () => !homeEl.classList.contains('hidden');
// labels and markers live in screen pixels: each sits in a group counter-scaled by the map's zoom
const pinned = [];
function pin(lon, lat, parent) {
  const [x, y] = euProj(lon, lat), g = svgEl('g', {}, parent);
  pinned.push({ g, x, y });
  return g;
}
// a nation's emblem as a picture the map can hold
function markImage(n) {
  const cv = document.createElement('canvas'), c = cv.getContext('2d');
  cv.width = cv.height = 80;
  c.translate(40, 40); drawFactionMark(c, n, 30);
  return cv.toDataURL();
}
// the names of countries and seas on the map (public/regions.js): switched off for now. Set true to bring them back.
const MAP_NAMES = false;
function buildHomeMap() {
  const ns = { 'vector-effect': 'non-scaling-stroke' };
  svgEl('rect', { class: 'sea', x: 0, y: 0, width: EU.w, height: EU.h }, euSvg);
  svgEl('path', { class: 'land', d: EU.land, ...ns }, euSvg);
  // countries, regions and seas: faint words, part of the map itself (they zoom with it)
  for (const r of (MAP_NAMES && window.ZREGIONS) || []) {
    const [x, y] = euProj(r.lon, r.lat);
    svgEl('text', { class: 'region' + (r.sea ? ' sea' : ''), transform: `translate(${x} ${y}) rotate(${r.turn || 0})`,
      'font-size': r.size, 'letter-spacing': r.gap, 'text-anchor': 'middle' }, euSvg).textContent = r.name;
  }
  const over = svgEl('g', {}, euSvg);
  FRONTS.forEach(b => {
    const g = pin(b.lon, b.lat, over);
    g.setAttribute('class', 'bt ' + (b.live ? 'live' : 'planned'));
    g.dataset.id = b.id;
    svgEl('rect', { class: 'hit', x: b.left ? -254 : -16, y: -18, width: 270, height: b.live ? 76 : 56 }, g);
    // drawn like the battle map's objectives: a dot (red where the fighting is), a yellow ring on the one picked
    const r = b.live ? 11 : 7;
    if (b.live) {   // the fighting: rings spreading out from it
      const p = svgEl('circle', { class: 'pulse', r }, g);
      svgEl('animate', { attributeName: 'r', values: `${r};34`, dur: '2.2s', repeatCount: 'indefinite' }, p);
      svgEl('animate', { attributeName: 'opacity', values: '.9;0', dur: '2.2s', repeatCount: 'indefinite' }, p);
    }
    svgEl('circle', { class: 'dot', r }, g);
    svgEl('circle', { class: 'ring', r: r + 5 }, g);
    const nm = svgEl('text', { class: 'name', x: (r + 11) * (b.left ? -1 : 1), y: 6, 'text-anchor': b.left ? 'end' : 'start' }, g);   // left: label on the marker's west side
    nm.textContent = b.name;
    // under it: the emblems of who fights on which side, and on the live front the maps in its rotation (the one being
    // fought now lit)
    const x0 = +nm.getAttribute('x'), size = 20, step = size + 3, marks = svgEl('g', {}, g);
    const row = [...b.sides[0], null, ...b.sides[1]];   // null: the "vs"
    let x = b.left ? x0 - row.length * step : x0;
    for (const n of row) {
      if (n) svgEl('title', {}, svgEl('image', { href: markImage(n), x, y: 13, width: size, height: size }, marks)).textContent = Z.FACTIONS[n].name;
      else svgEl('text', { class: 'info', x: x + size / 2, y: 27, 'text-anchor': 'middle' }, marks).textContent = 'vs';
      x += step;
    }
    if (b.live) {
      const t = svgEl('text', { class: 'info', x: x0, y: 49, 'text-anchor': b.left ? 'end' : 'start' }, g);
      ROTATION.forEach((m, i) => { svgEl('tspan', { class: m.id === MAP_ID ? 'now' : '' }, t).textContent = (i ? ' \u00b7 ' : '') + m.name; });
    }
    g.addEventListener('click', () => selectFront(b.id));
    g.addEventListener('mouseenter', () => Sound.click([0], 3600, 0.12));
  });
  OPS.forEach(buildOperation);
}
// ---- operations (shared/operations.js): flying in on a front swaps the fronts' markers for its towns and the roads
// between them, and the column for the town picked. A town's holder defends it; every road to a town the enemy holds is
// an attack line. The live front's is as the server has it (OP_LIVE, OP_BATTLE); the others as they'd start. ----
const OPS = window.ZOPS.OPERATIONS.filter(o => FRONTS.some(f => f.id === o.front) && (!OP_LIVE || o === OP_LIVE || o.front !== OP_LIVE.front));
const { attackLines } = window.ZOPS;
const opOf = front => (OP_LIVE && OP_LIVE.front === front ? OP_LIVE : OPS.find(o => o.front === front));
let townSel = null;
const OP_SIDES = ['axis', 'allies'];
const opBattle = op => (op === OP_LIVE && OP_BATTLE ? OP_BATTLE.town : null);   // the town being fought over, if this server runs it
// a side by its nation if it has only one on this front (the Soviet star, not the Allied shield)
const opNation = (op, side) => { const s = FRONTS.find(f => f.id === op.front).sides[OP_SIDES.indexOf(side)]; return s.length === 1 ? s[0] : null; };
const opMark = (op, side) => opNation(op, side) || side;
const opSide = (op, side) => (opNation(op, side) ? Z.FACTIONS[opNation(op, side)] : TEAMS[side]).name;
// the side that wins the operation by taking this town, if any
const keyFor = (op, id) => OP_SIDES.find(s => op.key[s] === id);
const foeOf = side => (side === 'axis' ? 'allies' : 'axis');
function buildOperation(op) {
  const layer = svgEl('g', { class: 'op' }, euSvg), at = id => euProj(op.towns[id].lon, op.towns[id].lat), battle = opBattle(op);
  layer.dataset.front = op.front;
  for (const [a, b] of op.roads) {
    const [x1, y1] = at(a), [x2, y2] = at(b), held = op.towns[a].held, front = held !== op.towns[b].held;
    const l = svgEl('line', { class: 'road ' + (front ? 'front' : held), x1, y1, x2, y2, 'vector-effect': 'non-scaling-stroke' }, layer);
    l.dataset.a = a; l.dataset.b = b;
    if (!front) continue;
    // the way the attack goes, one arrow each way: lit when that end is the town under attack
    for (const [from, to] of [[a, b], [b, a]]) {
      const [fx, fy] = at(from), [tx, ty] = at(to), p = svgEl('g', {}, layer);
      pinned.push({ g: p, x: (fx + tx) / 2, y: (fy + ty) / 2 });
      const c = svgEl('path', { class: 'atk', d: 'M-8,-8 L7,0 L-8,8 Z', transform: `rotate(${Math.atan2(ty - fy, tx - fx) * 180 / Math.PI})` }, p);
      c.dataset.to = to;
    }
  }
  const marks = Object.fromEntries(OP_SIDES.map(s => [s, markImage(opMark(op, s))]));
  for (const id in op.towns) {
    const t = op.towns[id], g = pin(t.lon, t.lat, layer), now = id === battle;
    g.setAttribute('class', `bn ${t.held}${now ? ' now' : ''}${keyFor(op, id) ? ' key' : ''}`);
    g.dataset.id = id;
    if (now) {
      const p = svgEl('circle', { class: 'pulse', r: 14 }, g);
      svgEl('animate', { attributeName: 'r', values: '14;38', dur: '2.2s', repeatCount: 'indefinite' }, p);
      svgEl('animate', { attributeName: 'opacity', values: '.9;0', dur: '2.2s', repeatCount: 'indefinite' }, p);
    }
    svgEl('circle', { class: 'dot', r: 14 }, g);
    svgEl('image', { href: marks[t.held], x: -10, y: -10, width: 20, height: 20 }, g);
    svgEl('circle', { class: 'ring', r: 18 }, g);
    const x = t.left ? -24 : 24, anchor = t.left ? 'end' : 'start';
    svgEl('text', { class: 'name', x, y: 5, 'text-anchor': anchor }, g).textContent = t.name;
    const info = [now ? 'Fighting now' : '', keyFor(op, id) ? 'Key city' : ''].filter(Boolean).join(' \u00b7 ');
    if (info) svgEl('text', { class: 'info', x, y: 22, 'text-anchor': anchor }, g).textContent = info;
    g.addEventListener('click', () => selectTown(id));
  }
}
function selectTown(id) { townSel = id; Sound.click([0], 3600, 0.12); renderBrief(); }
function renderOperation(op) {
  const battle = opBattle(op), t = op.towns[townSel], foe = foeOf(t.held), lines = attackLines(op, townSel), now = townSel === battle;
  const map = (ROTATION.find(m => m.id === t.map) || {}).name, count = s => Object.values(op.towns).filter(q => q.held === s).length;
  const layer = euSvg.querySelector(`.op[data-front="${op.front}"]`);
  layer.querySelectorAll('.bn').forEach(g => g.classList.toggle('sel', g.dataset.id === townSel));
  // the lines into the town being fought over in red, into the one picked in yellow
  const into = (id, l) => id && (l.dataset.a === id || l.dataset.b === id);
  layer.querySelectorAll('.road.front').forEach(l => { l.classList.toggle('sel', into(townSel, l) && !now); l.classList.toggle('now', into(battle, l)); });
  layer.querySelectorAll('.atk').forEach(c => { c.classList.toggle('sel', c.dataset.to === townSel && !now); c.classList.toggle('now', c.dataset.to === battle); });
  const mark = s => `<canvas width="64" height="64" data-t="${opMark(op, s)}"></canvas>`;
  briefEl.innerHTML = `<button class="tohome" id="opback">&larr; All fronts</button>
    <h2 class="opname">${escapeHtml(op.name)}</h2>
    <div class="opsub">${escapeHtml(op.date)}</div>
    <div class="opscore">${OP_SIDES.map(s => `<div>${mark(s)}<span>${escapeHtml(opSide(op, s))}<small>to win: ${escapeHtml(op.towns[op.key[s]].name)}</small></span><b title="Towns held">${count(s)}</b></div>`).join('')}</div>
    <div class="town">
      <div class="tname">${escapeHtml(t.name)}${now ? '<span class="flive">Fighting now</span>' : ''}</div>
      ${map || keyFor(op, townSel) ? `<div class="tmap">${[keyFor(op, townSel) ? 'Key city' : '', map ? escapeHtml(map) + ' map' : ''].filter(Boolean).join(' \u00b7 ')}</div>` : ''}
      <div class="tside">${mark(t.held)}<span>${lines.length ? 'Defending' : 'Held by'}: ${escapeHtml(opSide(op, t.held))}</span></div>
      ${lines.length ? `<div class="tside">${mark(foe)}<span>${now ? 'Attacking' : 'Can attack'}: ${escapeHtml(opSide(op, foe))}, ${lines.length} line${lines.length > 1 ? 's' : ''}</span></div>
      ${lines.map(n => `<button class="tline" data-id="${n}">from ${escapeHtml(op.towns[n].name)}</button>`).join('')}`
      : '<div class="tnone">Behind the lines: no road leads here from an enemy town.</div>'}
    </div>
    ${battle && !now ? `<button class="tline tgo" data-id="${battle}">Go to the battle for ${escapeHtml(op.towns[battle].name)}</button>` : ''}`;
  briefEl.querySelectorAll('canvas[data-t]').forEach(cv => { const c = cv.getContext('2d'); c.translate(32, 32); drawFactionMark(c, cv.dataset.t, 24); });
  briefEl.querySelectorAll('.tline').forEach(el => el.addEventListener('click', () => selectTown(el.dataset.id)));
  document.getElementById('opback').addEventListener('click', () => { Sound.click([0], 3600, 0.12); homeOverview(); });
}
// The view: s = screen pixels per map unit, (vx, vy) = map point at the screen's top-left corner.
// The overview frames the core of the theatre in the part of the screen the column doesn't cover;
// clicking a front flies in on it, and clicking the empty map (or Esc) flies back out.
const hv = { s: 1, vx: 0, vy: 0, focus: null, anim: 0 };
function homeFrame() {
  const W = innerWidth, H = innerHeight, dock = homeEl.querySelector('.panel').offsetWidth || 420;
  const left = dock < W * 0.8 ? dock : 0, aw = W - left;   // on a phone the column covers the map
  const top = document.querySelector('.topnav').offsetHeight || 56;
  return { W, H, aw, ah: H - top, cx: left + aw / 2, cy: (H + top) / 2 };
}
// target view: { s, mx, my } = scale and the map point shown at the centre of the free area
function homeTarget() {
  const f = homeFrame(), [x0, y0] = euProj(-10, 61.5), [x1, y1] = euProj(47, 36);
  const fitS = Math.min(f.aw / (x1 - x0), f.ah / (y1 - y0));
  if (!hv.focus) {
    // in a narrow window, slide over so the easternmost labels still fit
    const mid = (x0 + x1) / 2, over = Math.max(0, ...FRONTS.filter(b => !b.left).map(b => (euProj(b.lon, b.lat)[0] - mid) * fitS + 130 - f.aw / 2));
    return { s: fitS, mx: mid + over / fitS, my: (y0 + y1) / 2 };
  }
  const op = opOf(hv.focus.id);
  if (op) {   // all its towns, with room for their names
    const P = Object.values(op.towns).map(b => euProj(b.lon, b.lat)), xs = P.map(p => p[0]), ys = P.map(p => p[1]);
    const ax = Math.min(...xs), bx = Math.max(...xs), ay = Math.min(...ys), by = Math.max(...ys);
    const s = Math.min(fitS * 14, Math.max(200, f.aw - 260) / (bx - ax), Math.max(160, f.ah - 200) / (by - ay));
    return { s, mx: (ax + bx) / 2 + 45 / s, my: (ay + by) / 2 };
  }
  const [mx, my] = euProj(hv.focus.lon, hv.focus.lat);
  return { s: fitS * 3, mx, my };
}
function setHomeView(t) {
  const f = homeFrame();
  hv.s = t.s; hv.vx = t.mx - f.cx / t.s; hv.vy = t.my - f.cy / t.s;
  const vw = f.W / hv.s, vh = f.H / hv.s;
  euSvg.setAttribute('viewBox', `${hv.vx} ${hv.vy} ${vw} ${vh}`);
  pinned.forEach(p => p.g.setAttribute('transform', `translate(${p.x} ${p.y}) scale(${1 / hv.s})`));
}
function fitHomeMap() { cancelAnimationFrame(hv.anim); setHomeView(homeTarget()); }
// glide from the current view to the target: scale eases in log space, the centre point slides across
function flyHome() {
  cancelAnimationFrame(hv.anim);
  const f = homeFrame(), a = { s: hv.s, mx: hv.vx + f.cx / hv.s, my: hv.vy + f.cy / hv.s }, b = homeTarget();
  const t0 = performance.now(), dur = 750;
  const step = ms => {
    const u = Math.min(1, (ms - t0) / dur), e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    setHomeView({ s: Math.exp(lerp(Math.log(a.s), Math.log(b.s), e)), mx: lerp(a.mx, b.mx, e), my: lerp(a.my, b.my, e) });
    if (u < 1) hv.anim = requestAnimationFrame(step);
  };
  hv.anim = requestAnimationFrame(step);
}
function focusBattle(b) { hv.focus = b; flyHome(); }
function homeOverview() { if (hv.focus) { hv.focus = null; flyHome(); renderBrief(); } }
homeEl.addEventListener('pointerdown', () => Sound.init());   // audio can only start from a click
euSvg.addEventListener('click', e => { if (!e.target.closest('.bt, .bn')) homeOverview(); });
// the fronts as rows, the picked one lit, and the same on the map
function renderBrief() {
  euSvg.querySelectorAll('.bt').forEach(g => g.classList.toggle('sel', g.dataset.id === homeSel));
  const op = hv.focus && opOf(hv.focus.id);
  euSvg.classList.toggle('inop', !!op);
  euSvg.querySelectorAll('.op').forEach(g => g.classList.toggle('on', !!op && g.dataset.front === op.front));
  document.getElementById('brieflbl').classList.toggle('hidden', !!op);
  if (op) { renderOperation(op); renderHomeEnter(); return; }
  briefEl.innerHTML = FRONTS.map(b => `<button class="front${b.live ? ' live' : ''}${b.id === homeSel ? ' sel' : ''}" data-id="${escapeHtml(b.id)}" aria-pressed="${b.id === homeSel}">
      <span class="ftext"><span class="fname">${escapeHtml(b.name)}</span><small class="fnat">${escapeHtml([b.date, b.live ? PLACE : b.ready ? 'Not running' : 'Coming soon'].filter(Boolean).join(' \u00b7 '))}</small></span>
      ${b.live ? '<span class="flive">Live</span>' : ''}</button>`).join('');
  briefEl.querySelectorAll('.front').forEach(el => el.addEventListener('click', () => { Sound.click([0], 3600, 0.12); selectFront(el.dataset.id); }));
  renderHomeEnter();
}
document.getElementById('enterbtn').addEventListener('click', () => enterFront(homeSel));
// cycle through the fronts (← / →)
function stepFront(d) {
  const i = FRONTS.findIndex(q => q.id === homeSel), n = FRONTS.length;
  Sound.click([0], 3600, 0.12);
  selectFront(FRONTS[(i + d + n) % n].id);
}
function renderHomeEnter() {
  const btn = document.getElementById('enterbtn');
  const b = FRONTS.find(q => q.id === homeSel);
  btn.disabled = !b.live || !!lastStatus;
  document.getElementById('bnote').textContent = b.live ? lastStatus : b.ready ? 'This server is running another front.' : 'This front is not yet available.';
}
function selectFront(id) {
  homeSel = id;
  // start on the battle; on a front that isn't running, the first town that could be attacked
  const op = opOf(id);
  if (op) townSel = opBattle(op) || Object.keys(op.towns).find(t => attackLines(op, t).length);
  focusBattle(FRONTS.find(q => q.id === id));
  renderBrief();
}
// The theatre map of Europe (choosing a front) can be switched off: then the game opens straight on choosing a
// side, and everything that would go back to the theatre map goes there instead. Set true to bring it back.
const THEATRE_MAP = true;
function showHome() {
  opView = false;
  if (ON_RANGE_PAGE) { location.href = '/'; return; }   // the range's way back is the battle's theatre map
  state = 'menu';
  if (!THEATRE_MAP) { homeEl.classList.add('hidden'); ui.menu.classList.remove('hidden'); return; }
  ui.menu.classList.add('hidden');
  homeEl.classList.remove('hidden');
  renderBrief(); fitHomeMap();
}
// ---- the operation from inside a battle: hold ~ for a simple diagram of it over the field (drawOperationLine) ----
const isOpKey = e => (SET.keys.operation === '`' ? e.code === 'Backquote' : isKey(e.key.toLowerCase(), 'operation'));   // (by its place: ~ with Shift, other layouts)
addEventListener('keydown', e => {
  if (!isOpKey(e) || e.target.tagName === 'INPUT' || !OP_LIVE || state === 'menu' || escOpen() || settingsOpen()) return;
  e.preventDefault();
  opView = true;
  mouse.down = mouse.rdown = false;   // no crosshair under it: the gun is quiet, the tank drives on
});
addEventListener('keyup', e => { if (isOpKey(e)) opView = false; });
addEventListener('blur', () => { opView = false; });
function enterFront(id) {
  const b = FRONTS.find(q => q.id === id);
  if (!b || !b.live || lastStatus) return;
  Sound.init();
  // the map's name big, the front (the battle it belongs to) under it
  document.getElementById('menumap').textContent = PLACE;
  document.getElementById('menusub').textContent = b.name === PLACE ? '' : b.name;
  homeEl.classList.add('hidden');
  ui.menu.classList.remove('hidden');
  nameInput.focus();
}
buildHomeMap();
renderBrief();
fitHomeMap();
// the test range page skips the theatre map: straight to picking a side
if (ON_RANGE_PAGE) {
  document.getElementById('menumap').textContent = PLACE;
  document.getElementById('menusub').textContent = 'Test range';
  document.getElementById('tohome').innerHTML = '&larr; Back to the war';
  homeEl.classList.add('hidden');
  ui.menu.classList.remove('hidden');
}
// no theatre map: straight to picking a side, with no way "back" to it
if (!THEATRE_MAP && !ON_RANGE_PAGE) {
  const live = FRONTS.find(q => q.live);
  document.getElementById('menumap').textContent = PLACE;
  document.getElementById('menusub').textContent = live && live.name !== PLACE ? live.name : '';
  document.getElementById('tohome').style.display = 'none';
  homeEl.classList.add('hidden');
  ui.menu.classList.remove('hidden');
}
addEventListener('resize', () => { if (homeOpen()) fitHomeMap(); });
document.getElementById('tohome').addEventListener('click', showHome);
window.ZUI = {
  Sound, escapeHtml, drawFactionMark, fmt, openSettings, homeOpen, showHome, inBattle: () => state !== 'menu',
  // the progression and nations pages, for pages.js (infoBack: from a coalition's nations back to the two coalitions)
  openProgress, closeProgress: hideClassTip, openInfo, closeInfo, infoBack: () => !heroOpen() && (showHero(), true),
  level: () => levelOf(prog.xp), xp: () => prog.xp, owned: () => prog.owned.length,
  getName: () => nameInput.value.trim(),
  setName: n => { nameInput.value = n; try { localStorage.setItem('zitadelle.name', n); } catch (e) { /* ignore */ } },
  // signed in (account.js): progress comes from the server, and the test tools go
  setAccount: (a, research) => {
    account = { research }; setProg(a);
    showProgTools();
    if (progOpen()) renderProgress();
  },
  team: () => playerTeam, onRange: ON_RANGE_PAGE,
};
addEventListener('keydown', e => {
  if (document.body.classList.contains('onpage')) return;   // a page over the map (pages.js)
  if (homeOpen() && e.key === 'Enter') enterFront(homeSel);
  else if (homeOpen() && e.key === 'Escape') homeOverview();
  else if (homeOpen() && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) stepFront(e.key === 'ArrowLeft' ? -1 : 1);
  else if (e.key === 'Escape' && state === 'menu' && !ui.menu.classList.contains('hidden')) showHome();
});
document.getElementById('tohq').addEventListener('click', switchSides);
document.getElementById('infoback').addEventListener('click', showHero);
ui.info.querySelectorAll('.herohalf').forEach(b => {
  b.addEventListener('click', () => openCoalition(b.dataset.coal));
  // hovering a coalition: its low cinematic hum fades in (and out when the mouse leaves)
  b.addEventListener('mouseenter', () => { Sound.init(); Sound.hum(b.dataset.coal); });
  b.addEventListener('mouseleave', () => Sound.humStop());
});
// member nations' emblems on the hero
ui.info.querySelectorAll('.heronations [data-n] canvas').forEach(cv => {
  const c = cv.getContext('2d'); c.save(); c.translate(cv.width / 2, cv.height / 2);
  drawFactionMark(c, cv.parentElement.dataset.n, cv.width * 0.36); c.restore();
});
ui.info.querySelectorAll('canvas[data-coalhead]').forEach(cv => drawCoalitionBadge(cv.getContext('2d'), cv.dataset.coalhead, cv.width, cv.height));
// the battle menu: Esc opens and closes it
addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.target.tagName === 'INPUT') return;
  if (escOpen()) closeEscMenu(); else if (state === 'play' && !showBoard) openEscMenu();
});
document.getElementById('escresume').addEventListener('click', closeEscMenu);
document.getElementById('escsettings').addEventListener('click', openSettings);
document.getElementById('escswitch').addEventListener('click', () => { switchSides(); closeEscMenu(); });
document.getElementById('escleave').addEventListener('click', () => {
  closeEscMenu();
  if (you) { send({ t: 'leave' }); you = null; }
  backToMenu();
});
// the debrief's Main menu: out of the battle and all the way back to the theatre map of Europe
document.getElementById('endmenu').addEventListener('click', () => {
  if (you) { send({ t: 'leave' }); you = null; }
  backToMenu();
  showHome();
});
document.getElementById('tomenu').addEventListener('click', () => {
  if (you) { send({ t: 'leave' }); you = null; }
  backToMenu();
});
canvas.addEventListener('click', () => {
  if (state !== 'dead' || !dmap.open || showBoard || opView || phase) return;
  if (dmap.stage === 'map') { if (dmap.hover && dmap.hover.ok) chooseSpawn(dmap.hover); }
  else if (dmap.stage === 'pick' && overDeployButton(mouse.x, mouse.y)) { if (dmap.go) deploy(playerTeam); }
  else backToMap();   // zoomed in on a point: clicking anywhere else off the vehicle panel pulls back out
});
addEventListener('keydown', e => {
  if (isKey(e.key.toLowerCase(), 'board') && e.target.tagName !== 'INPUT') {
    // the board takes over the mouse: stop firing until it's put away (driving carries on). Hold, or toggle (settings)
    e.preventDefault();
    if (SET.boardMode !== 'toggle' || !e.repeat) showBoard = SET.boardMode === 'toggle' ? !showBoard : true;
    document.body.classList.toggle('board-open', showBoard);
    mouse.down = mouse.rdown = false;
    if (SET.boardMode === 'toggle') return;
  }
  if (showBoard) return;
  if (state !== 'dead' || !dmap.open || e.target.tagName === 'INPUT') return;
  if (e.key === 'Enter' && dmap.stage === 'pick' && dmap.go) deploy(playerTeam);
  if (e.key === 'Escape') { if (dmap.stage !== 'map') backToMap(); else if (!you) backToMenu(); }
  if (isKey(e.key.toLowerCase(), 'switch') && !e.repeat) switchSides();
});
addEventListener('keydown', e => { if (devMode && e.key === 'F9') { e.preventDefault(); send({ t: 'dev_end', w: you ? you.team : playerTeam }); } });
addEventListener('keyup', e => { if (isKey(e.key.toLowerCase(), 'board') && SET.boardMode !== 'toggle') { showBoard = false; document.body.classList.remove('board-open'); } });
addEventListener('blur', () => { showBoard = false; document.body.classList.remove('board-open'); });

// =====================================================================
// Main loop
// =====================================================================
// engine note follows our own tank's ground speed
let engSpd = 0, engT = 0, engPrev = null;
function updateEngine(dt) {
  const me = state === 'play' ? myTank() : null;
  if (me && engPrev) engSpd += (clamp(Math.hypot(me.x - engPrev.x, me.y - engPrev.y) / Math.max(dt, 1e-3) / 170, 0, 1) - engSpd) * (1 - Math.exp(-dt * 3));
  engPrev = me ? { x: me.x, y: me.y } : null;
  if ((engT -= dt) > 0) return;
  engT = 0.1;
  Sound.engine(!!me, engSpd);
}

// truck horns: each honking truck in the snapshot keeps its horn going, louder the nearer it is; the rest stop
const HORN_HEAR = 1800;
function updateHorns() {
  const H = window.ZSUPPORT && ZSUPPORT.HORNS, on = new Set();
  if (H && you && state !== 'menu') for (const t of vTanks) {
    if (!t.honk || !t.cls) continue;
    const own = t.id === you.id, dn = own ? 0 : Math.hypot(t.x - cam.x, t.y - cam.y) / HORN_HEAR;
    if (dn >= 1) continue;
    on.add(t.id);
    Sound.horn(t.id, H[t.cls.faction] || H.de, Math.pow(1 - dn, 1.5), own ? 0 : (t.x - cam.x) / 1400);
  }
  for (const id of Sound.hornIds()) if (!on.has(id)) Sound.horn(id, null, 0);
}

resize();
connect();
let last = performance.now(), lastDraw = 0;
function frame(ms) {
  // frame rate limit: skip this screen refresh if the last frame was drawn too recently (1 ms slack, as refresh
  // times jitter); the next one keeps to the limit's grid, so 60 on a 144 Hz screen averages 60
  const cap = Number(SET.fpsCap) || 0;
  if (cap) {
    const iv = 1000 / cap;
    if (ms - lastDraw < iv - 1) { requestAnimationFrame(frame); return; }
    lastDraw = Math.max(lastDraw + iv, ms - iv);
  }
  const raw = (ms - last) / 1000, dt = Math.min(0.05, raw);
  if (raw > 0) fpsAvg += (1 / raw - fpsAvg) * 0.05;
  last = ms;
  now = ms / 1000;
  Sound.tick();
  Sound.muffle(escOpen() || settingsOpen());
  interpolate();
  if (you) warmGunSounds(dt);
  updateLocal(dt);
  updateCamera(dt);
  sendInput(dt);
  updateUI(dt);
  updateEngine(dt);
  updateHorns();
  frameDt = dt;
  Sound.rain(state === 'menu' && !hearBattle() ? 0 : condParts()[1].sound === 'storm' ? 1.4 : condParts()[1].sound === 'rain' ? 1 : 0);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
})();
