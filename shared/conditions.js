/* ZITADELLE — time of day and weather. Data plus the one rule that picks a battle's conditions; loaded by the
   server (which picks them and shrinks bots' sight) and the client (which draws them).

   TIMES and WEATHER entries:
     name     its name (the settings and tooltips)
     icon     the symbol the HUD shows for it: 'sun' | 'sunrise' | 'sunset' | 'moon' | 'cloud' | 'rain' | 'storm' |
              'fog' | 'snow' (none: no symbol)
     weight   how often it comes up when nothing else says (0 = never by default)
     sight    multiplies how far you and the bots can see (bots spot at 900 x fov x sight; the client veils
              the world beyond the same distance). The time's and the weather's multiply together.
     light    the whole scene is multiplied by this colour (white = unchanged): dark blue for night, warm for dusk
     haze     a thin colour laid over everything (rgba), e.g. fog's milky white
     veil     colour that fills the world beyond your sight distance, and veilA its strongest opacity. When both
              time and weather have one, the stronger veilA wins (with its colour).
     glow     how much muzzle flashes, fires, explosions and tracers light up their surroundings (the time's or
              the weather's, whichever is stronger: a flash cuts through rain and fog even by day)
     precip   (weather) { kind: 'rain' | 'snow', n: drops on a 1600x900 screen, speed: px/s, angle: radians from
              straight down, len: streak length px (rain), size: flake radius px (snow), color }
     sound    (weather) 'rain': a soft rain hiss; 'storm': a heavier one
     lightning (weather) { every: [min, max] seconds between strikes, flash: brightness 0..1 }: the sky lights up
              (and pulls the veil back for a moment), then thunder rolls in. Drawn by each player's own client.

   SEASONS: the colours of the land. One is picked each time a map is loaded (when the server starts, and at each
   change of map), not each battle: the page bakes its colours into the scenery when it loads.
     name     its name; weight how often it comes up; palette: colours laid over the front's and the map's own
     (see PALETTE in client.js for the keys)

   A front (shared/fronts.js) or a map can set conditions: { time: { id: weight }, weather: { id: weight },
   season: { id: weight } } to
   change the odds; any id it leaves out keeps its default weight, and 0 rules one out (snow is 0 everywhere unless
   a map in winter turns it on). The test range is always clear day. */
(function (root) {
'use strict';

const TIMES = {
  day:   { name: 'Day',   icon: 'sun',     weight: 6,   sight: 1,    light: '#ffffff', glow: 0 },
  dawn:  { name: 'Dawn',  icon: 'sunrise', weight: 1,   sight: 0.8,  light: '#d8c4c8', haze: 'rgba(255,190,150,0.10)', veil: '#2a2438', veilA: 0.45, glow: 0.35 },
  dusk:  { name: 'Dusk',  icon: 'sunset',  weight: 1.5, sight: 0.75, light: '#e6b088', haze: 'rgba(255,120,50,0.10)',  veil: '#2c1c24', veilA: 0.5,  glow: 0.5 },
  night: { name: 'Night', icon: 'moon',    weight: 1,   sight: 0.5,  light: '#46557f', haze: 'rgba(40,60,120,0.08)',   veil: '#04060d', veilA: 0.82, glow: 1 },
};

const WEATHER = {
  clear:    { name: 'Clear',    weight: 5, sight: 1 },
  overcast: { name: 'Overcast', icon: 'cloud', weight: 3, sight: 0.95, light: '#c9ccd0', glow: 0.15 },
  rain:     { name: 'Rain',     icon: 'rain',  weight: 2, sight: 0.8,  light: '#a3abb4', haze: 'rgba(120,130,145,0.10)', veil: '#3c4249', veilA: 0.4, glow: 0.45,
              precip: { kind: 'rain', n: 140, speed: 1100, angle: 0.22, len: 14, color: 'rgba(205,215,230,0.2)' }, sound: 'rain' },
  storm:    { name: 'Storm',    icon: 'storm', weight: 1, sight: 0.65, light: '#7c8692', haze: 'rgba(80,92,108,0.14)',  veil: '#22272e', veilA: 0.6, glow: 0.75,
              precip: { kind: 'rain', n: 230, speed: 1500, angle: 0.38, len: 20, color: 'rgba(200,212,230,0.24)' }, sound: 'storm',
              lightning: { every: [5, 16], flash: 0.6 } },
  fog:      { name: 'Fog',      icon: 'fog',   weight: 1, sight: 0.55, light: '#d6dad8', haze: 'rgba(215,220,216,0.22)', veil: '#c6cbc6', veilA: 0.9, glow: 0.3 },
  snow:     { name: 'Snow',     icon: 'snow',  weight: 0, sight: 0.75, light: '#e4e9f0', haze: 'rgba(235,240,248,0.12)', veil: '#dde3ea', veilA: 0.55, glow: 0.3,
              precip: { kind: 'snow', n: 180, speed: 70, angle: 0.3, size: 1.8, color: 'rgba(250,252,255,0.85)' } },
};

const SEASONS = {
  summer: { name: 'Summer', weight: 3 },
  // autumn: stubble, ploughed earth and the odd late crop; woods and hedges turning gold, rust and brown
  autumn: { name: 'Autumn', weight: 1, palette: {
    ground: '#9d9558', fields: ['#b9a35d', '#9a8a4b', '#c29a55', '#86724a', '#a3743f'], fieldRows: 'rgba(70,45,20,0.12)',
    road: '#857250', forestFloor: 'rgba(98,72,36,0.8)', forestTrees: ['#8c5a2a', '#a3692b', '#6f4a23', '#b07c31', '#5f5a2d', '#7c4023'],
    trees: ['#a46c2d', '#b88530', '#8a4b27', '#6d6a32'], bushes: '#8a6b35', hedgeShrubs: ['#7f6a31', '#91602d', '#6c6331', '#9c7535'],
    hedgeTree: '#70502a', hedgeFloor: 'rgba(112,88,46,0.55)', gardens: ['#8f7f46', '#9b7a45', '#7f7441'], lawn: 'rgba(140,128,72,0.85)',
    craterA: 'rgba(90,70,40,0.4)', craterB: 'rgba(55,42,25,0.4)',
    mapBg: '#7e7043', mapGround: '#988b56', mapForest: 'rgba(122,82,40,0.8)', minimap: 'rgba(157,149,88,0.85)',
  } },
};

// weighted pick from a table, with overrides { id: weight }; rnd: () => 0..1
function pickFrom(table, over, rnd) {
  const ids = Object.keys(table), w = ids.map(id => Math.max(0, (over && over[id] !== undefined ? over[id] : table[id].weight) || 0));
  let r = rnd() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < ids.length; i++) if ((r -= w[i]) < 0) return ids[i];
  return ids[0];
}
// a battle's conditions: { t: time id, w: weather id }. over: the front's / map's conditions (the map's win)
function pickConditions(over = {}, rnd = Math.random) {
  return { t: pickFrom(TIMES, over.time, rnd), w: pickFrom(WEATHER, over.weather, rnd) };
}
// a map's season (over: the front's / map's season odds)
const pickSeason = (over, rnd = Math.random) => pickFrom(SEASONS, over, rnd);
// how far vehicles can see under these conditions, as a multiplier
const sightOf = c => ((TIMES[c && c.t] || TIMES.day).sight) * ((WEATHER[c && c.w] || WEATHER.clear).sight);

// do these conditions darken or veil the field (so headlights matter)?
const darkOf = c => !!((TIMES[c && c.t] || TIMES.day).veil || (WEATHER[c && c.w] || WEATHER.clear).veil);

// Headlights (enabled: false turns the whole feature off: no key, bots keep them off, nothing drawn) (toggled with a key; bots switch theirs on in the dark while they have nothing to shoot at). Each
// vehicle's lamps are in shared/armor.js (lights). range: beam length in world units; spread: half-angle of the
// beam, radians; color: the beam's light. A vehicle with its lights on in the dark is seen as if it were a clear
// day (bots spot it at their full sight distance; players see its lamps glowing through the dark).
const HEADLIGHTS = { enabled: false, range: 430, spread: 0.36, color: '255,236,196' };

const api = { TIMES, WEATHER, SEASONS, HEADLIGHTS, pickConditions, pickSeason, sightOf, darkOf };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.ZCOND = api;
})(typeof self !== 'undefined' ? self : this);
