/* Map: Kleinburg. Capture and hold: a small town with three points on a diagonal, the mill farm (A) outside it to
   the south-east, the market square (B) in the middle and the station (C) out to the north-west. Each side has its
   headquarters in one of the other two corners, the same distance from every point. Whoever holds the majority of
   the points drains the other side's tickets (see shared.js).
   Data only; shared/mapgen.js turns it into a battlefield. Format: see the top of mapgen.js. */
(function (root) {
'use strict';
const MAP = {
  id: 'kleinburg', name: 'Kleinburg', front: 'germany', mode: 'hold', terrain: 'town', seed: 1941, world: 8000,
  enabled: false,         // switched off for now: out of the Invasion of Germany rotation (npm run kleinburg still starts it)
  // no attacker or defender in capture and hold: these just say which side is which
  attacker: 'axis', defender: 'allies',
  nations: { axis: ['de'], allies: ['us', 'gb', 'su'] },   // the Americans, British and Soviets together against Germany
  caps: [
    { id: 'A', name: 'Mühlenhof', x: 5750, y: 5750, r: 450 },
    { id: 'B', name: 'Marktplatz', x: 4000, y: 4000, r: 480, church: true },
    { id: 'C', name: 'Bahnhof', x: 2250, y: 2250, r: 450, landmark: { kind: 'barn', w: 280, h: 95 } },
  ],
  rears: [{ team: 'axis', x: 6850, y: 1150 }, { team: 'allies', x: 1150, y: 6850 }],
  city: { x: 4000, y: 4000, r: 1450, core: 550 },
  tickets: 300,           // each side's tickets
  battleTime: 15 * 60,    // when it runs out, more tickets wins
  farmsteads: 12,
  forests: { count: 8, size: [350, 650] },
};
if (typeof module !== 'undefined' && module.exports) module.exports = MAP;
else (root.ZMAPS = root.ZMAPS || {})[MAP.id] = MAP;
})(typeof self !== 'undefined' ? self : this);
