/* ZITADELLE — platoons. Data only; loaded by the server (server/platoons.js forms the platoons, carries out orders and
   strike requests) and the client (the platoon panel, the roster, the order markers).

   Every vehicle on a side, player or bot, is in a platoon. Players join platoons that already have players with room,
   then platoons of bots (whose bots then follow them); bots fill whatever room is left. A platoon's leader is its
   longest-serving player, or a bot when it has none (a platoon of bots: its members go where the leader goes and
   close up on it when they straggle). A player leading a platoon can give it orders, which the bots in it carry out,
   and ask the side's commander for a strike.

   PLATOONS
     enabled    false: no platoons, nothing on screen
     size       the most vehicles in a platoon
     straggle   a bot further than this from its bot leader closes up on it before going on
     follow     how far behind a player leader its bots keep station, with no order given (world units)
     spacing    how far apart they keep station beside each other
     reform     seconds between passes that tidy the platoons up (fill gaps, merge bot platoons that have shrunk)
     lines      true: the attacking side's platoons are each given an attack line (one its leader's nation fights
                down, the least crowded first), and their bots fight and deploy along it (and for the objectives it
                leads into). A line that's defeated or closed hands its platoons to the others. A player leading a
                platoon can move it to another line. Defenders' platoons go wherever they're needed.

   NAMES: each nation's call signs, its spelling alphabet of the day, in order. A platoon takes the first one its side
   isn't using, from the nation of whoever formed it.

   ORDERS: what a platoon leader can order, in panel order. Each is placed on a spot (the map, the minimap or the
   world); the bots in the platoon carry it out until the leader gives another or clears it, or it runs out.
     name, short   full name, and the label on the marker
     desc          one line for the panel
     radius        the area around the spot the order covers: bots go into it and fight there. An order placed on
                   a capture point (within its radius) covers the whole point instead.
     hold          true: bots stay in the area and don't chase enemies out of it (a defence); false: they fight
                   from the area outward
     life          seconds until the order runs out
     color         its marker's colour
     request       true: not an order for the platoon, but a strike asked of the side's commander (see REQUEST)

   REQUEST: a strike request. It shows on the commander's panel, map and minimap until it's answered (a strike
   ordered within `answer` of it) or runs out after `life` seconds; a leader can ask once every `cooldown` seconds.
*/
(function (root) {
'use strict';

const PLATOONS = {
  enabled: true,
  size: 4,
  straggle: 800,
  follow: 220,
  spacing: 130,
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

const ORDERS = {
  attack:  { name: 'Attack', short: 'ATTACK', desc: 'Push into the area and fight for it.', radius: 380, hold: false, life: 240, color: '#ff7a5a' },
  defend:  { name: 'Defend', short: 'DEFEND', desc: 'Hold the area; don\'t chase out of it.', radius: 320, hold: true, life: 300, color: '#6ab0ff' },
  move:    { name: 'Move', short: 'MOVE', desc: 'Go there and wait.', radius: 200, hold: true, life: 180, color: '#f0d070' },
  strike:  { name: 'Request strike', short: 'STRIKE?', desc: 'Ask the commander for a strike on the spot.', radius: 240, life: 45, color: '#ffb050', request: true },
};

const REQUEST = { cooldown: 25, life: 45, answer: 500 };

// the orders in panel order
const orderIds = () => Object.keys(ORDERS);
// a platoon's call sign: the first of the nation's names not taken (taken: a Set of names), else numbered
function platoonName(nation, taken) {
  const list = NAMES[nation] || NAMES.de;
  for (const n of list) if (!taken.has(n)) return n;
  for (let i = 2; ; i++) for (const n of list) if (!taken.has(`${n} ${i}`)) return `${n} ${i}`;
}

const api = { PLATOONS, NAMES, ORDERS, REQUEST, orderIds, platoonName };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.ZPLATOONS = api;
})(typeof self !== 'undefined' ? self : this);
