/* ZITADELLE — platoons. Data only; loaded by the server (server/platoons.js forms the platoons, carries out orders and
   strike requests) and the client (the platoon panel, the roster, the order markers).

   Every vehicle on a side, player or bot, is in a platoon. Players join platoons that already have players with room,
   then platoons of bots (whose bots then follow them); bots fill whatever room is left. A platoon's leader is its
   longest-serving player, or a bot when it has none. A platoon with no players fights as its sections (below), each
   under a bot of its own and going for its own objective, on the platoon's line. A player leading a platoon can give it orders, which the bots in it carry out,
   and ask the side's commander for a strike.

   PLATOONS
     enabled    false: no platoons, nothing on screen
     size       the most vehicles in a platoon
     sections   how many sections a platoon splits into, as evenly as it can (its leader is in section 1); the leader
                can give an order to the whole platoon or to one section
     drill      the formation (FORMATIONS) a platoon's bots keep round their leader with no order given, bot-led or
                player-led: loosely, breaking off to fight near it
     reach      how far from the leader they'll fight before closing up again (world units)
     wait       a bot leader slows for anyone further behind than this (up to three times it: past that they're
                left to catch up)
     reform     seconds between passes that tidy the platoons up (fill gaps, merge bot platoons that have shrunk)
     lines      true: the attacking side's platoons are each given an attack line (one its leader's nation fights
                down, the least crowded first), and their bots fight and deploy along it (and for the objectives it
                leads into). A line that's defeated or closed hands its platoons to the others. A player leading a
                platoon can move it to another line. Defenders' platoons go wherever they're needed.

   NAMES: each nation's call signs, its spelling alphabet of the day, in order. A platoon takes the first one its side
   isn't using, from the nation of whoever formed it.

   ORDERS: what a platoon leader can order, in order round the order wheel. Each is placed on a spot (the map, the minimap or the
   world); the bots in the platoon carry it out until the leader gives another or clears it, or it runs out.
     name, short   full name, and the label on the marker and the wheel
     desc          one line, shown under the wheel
     radius        the area around the spot the order covers: bots go into it and fight there. An order placed on
                   a capture point (within its radius) covers the whole point instead.
     hold          true: bots stay in the area and don't chase enemies out of it (a defence); false: they fight
                   from the area outward
     life          seconds until the order runs out
     color         its marker's colour
     formation     a formation (FORMATIONS, below; each is an order by itself, all under one slot of the wheel): no spot;
                   the bots take station on their leader and keep it as they drive, shooting on the move, until
                   another order or it's cleared (no radius, hold or life)
     loose         no spot either, and on the Formation slot too. 'all': the bots break up and each fights on its own.
                   'section': every section but the leader's breaks off as a unit, its bots fighting together (behind
                   its first player, if it has one); the leader's carries on with whatever it's ordered
     icon          its picture on the wheel, for a loose order: vehicles' places [back, right], the first drawn gold
     request       true: not an order for the platoon, but a strike asked of the side's commander (see REQUEST)

   FORMATIONS: where the bots go round their leader, in wheel order. The first is what the Formation slot gives when
   none is picked.
     name, short, desc   as an order's
     gap           how far apart vehicles keep (world units)
     back, side    each place's step from the one before it, in gaps: back (minus: ahead) and to the side
     wings         'both': places alternate right and left of the leader; 'left' / 'right': all on that side
     tracks        true: strung out behind along the tracks the leader has left, instead (back, side aren't used)

   REQUEST: a strike request. It shows on the commander's panel, map and minimap until it's answered (a strike
   ordered within `answer` of it) or runs out after `life` seconds; a leader can ask once every `cooldown` seconds.
*/
(function (root) {
'use strict';

const PLATOONS = {
  enabled: true,
  size: 4,
  sections: 2,
  drill: 'wedge',
  reach: 400,
  wait: 350,
  reform: 3,
  lines: true,
};

const NAMES = {
  de: ['Anton', 'Berta', 'Cäsar', 'Dora', 'Emil', 'Friedrich', 'Gustav', 'Heinrich', 'Ida', 'Julius', 'Konrad', 'Ludwig', 'Martha', 'Nordpol', 'Otto', 'Paula'],
  su: ['Anna', 'Boris', 'Vasily', 'Grigory', 'Dmitry', 'Elena', 'Zhenya', 'Zinaida', 'Ivan', 'Konstantin', 'Leonid', 'Mikhail', 'Nikolai', 'Olga', 'Pavel', 'Roman'],
  us: ['Able', 'Baker', 'Charlie', 'Dog', 'Easy', 'Fox', 'George', 'How', 'Item', 'Jig', 'King', 'Love', 'Mike', 'Nan', 'Oboe', 'Peter'],
  gb: ['Ack', 'Beer', 'Charlie', 'Don', 'Edward', 'Freddie', 'George', 'Harry', 'Ink', 'Johnnie', 'King', 'London', 'Monkey', 'Nuts', 'Orange', 'Pip'],
  it: ['Ancona', 'Bari', 'Como', 'Domodossola', 'Empoli', 'Firenze', 'Genova', 'Imola', 'Livorno', 'Milano', 'Napoli', 'Otranto', 'Palermo', 'Roma', 'Savona', 'Torino'],
};

const FORMATIONS = {
  column:       { name: 'Column', short: 'COLUMN', desc: 'In your tracks, one behind another.', gap: 150, tracks: true },
  line:         { name: 'Line abreast', short: 'LINE', desc: 'Level with you, out to both sides.', gap: 150, back: 0, side: 1, wings: 'both' },
  wedge:        { name: 'Wedge', short: 'WEDGE', desc: 'Back and out to both sides, you at the point.', gap: 140, back: 1, side: 1, wings: 'both' },
  vee:          { name: 'Vee', short: 'VEE', desc: 'Ahead and out to both sides, you behind.', gap: 140, back: -1, side: 1, wings: 'both' },
  echelonLeft:  { name: 'Echelon left', short: 'ECH. LEFT', desc: 'Stepped back to your left.', gap: 140, back: 1, side: 1, wings: 'left' },
  echelonRight: { name: 'Echelon right', short: 'ECH. RIGHT', desc: 'Stepped back to your right.', gap: 140, back: 1, side: 1, wings: 'right' },
};
const FORMATION_COLOR = '#b8f27e';

const ORDERS = {
  attack:  { name: 'Attack', short: 'ATTACK', desc: 'Push into the area and fight for it.', radius: 380, hold: false, life: 240, color: '#ff7a5a' },
  defend:  { name: 'Defend', short: 'DEFEND', desc: 'Hold the area; don\'t chase out of it.', radius: 320, hold: true, life: 300, color: '#6ab0ff' },
  move:    { name: 'Move', short: 'MOVE', desc: 'Go there and wait.', radius: 200, hold: true, life: 180, color: '#f0d070' },
  ...Object.fromEntries(Object.entries(FORMATIONS).map(([id, F]) => [id, { name: F.name, short: F.short, desc: F.desc, color: FORMATION_COLOR, formation: id }])),
  disperse: { name: 'Disperse', short: 'DISPERSE', desc: 'Break up: every tank fights on its own.', color: '#f0d070', loose: 'all', icon: [[0, 0], [-1, -1.4], [1, -1.2], [0.3, 1.6]] },
  split:    { name: 'Split sections', short: 'SPLIT', desc: 'The other section breaks off on its own; yours stays with you.', color: '#f0d070', loose: 'section', icon: [[0.5, -1.4], [-0.5, -1.4], [0.5, 1.4], [-0.5, 1.4]] },
  strike:  { name: 'Request strike', short: 'STRIKE?', desc: 'Ask the commander for a strike on the spot.', radius: 240, life: 45, color: '#ffb050', request: true },
};

const REQUEST = { cooldown: 25, life: 45, answer: 500 };

// the orders, in wheel order
const orderIds = () => Object.keys(ORDERS);
// place i (0, 1..) in formation F, from the leader: [back, right] in gaps
function formSpot(F, i) {
  if (F.tracks) return [i + 1, 0];
  const both = F.wings === 'both', n = both ? Math.floor(i / 2) + 1 : i + 1, left = both ? i % 2 === 1 : F.wings === 'left';
  return [F.back * n, F.side * n * (left ? -1 : 1)];
}
// a platoon's call sign: the first of the nation's names not taken (taken: a Set of names), else numbered
function platoonName(nation, taken) {
  const list = NAMES[nation] || NAMES.de;
  for (const n of list) if (!taken.has(n)) return n;
  for (let i = 2; ; i++) for (const n of list) if (!taken.has(`${n} ${i}`)) return `${n} ${i}`;
}

const api = { PLATOONS, NAMES, FORMATIONS, ORDERS, REQUEST, orderIds, formSpot, platoonName };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.ZPLATOONS = api;
})(typeof self !== 'undefined' ? self : this);
