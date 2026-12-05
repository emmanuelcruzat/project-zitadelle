/* Map: Bocage. March–April 1945: the Americans and British break out of the Rhine bridgehead into the Münsterland,
   flat farm country of big fields walled in by hedgerows (Wallhecken) and criss-crossed by lanes. A wide-open map
   laid out as an X: two objectives side by side in the middle, Coesfeld (O1) to the west and the forward airfield at
   Dülmen (O2) to the east, joined by a road and each opening the other; a line runs into each from every corner. Into Coesfeld: the Americans, from the
   north-west (A) and the south-west (B). Into the airfield: the British, from the north-east (C) and the south-east (D).
   A river (the Berkel, more or less) winds across the map from west to south-east, through lines A and D and between
   the objectives. Each battle only some of the lines are open. Germany defends from the north and the south, between the arms.
   Data only; shared/mapgen.js turns it into a battlefield. Format: see the top of mapgen.js. */
(function (root) {
'use strict';
const MAP = {
  id: 'bocage', name: 'Bocage', front: 'germany', terrain: 'steppe', seed: 1946, world: 14000,
  attacker: 'allies', defender: 'axis',
  nations: { allies: ['us', 'gb', 'su'], axis: ['de'] },
  // four points a line, far apart: long open stretches between them
  lineT: [0, 0.27, 0.51, 0.74], bow: 500,
  openLines: [2, 4],      // each battle two to four of the four lines are open
  goals: [
    { id: 'O1', name: 'Coesfeld', x: 5600, y: 7000, r: 550, capScale: 1.5, church: true },
    // a forward airfield outside the town: a grass strip, an apron, two hangars and a hut, and nothing else
    { id: 'O2', name: 'Dülmen Airfield', x: 8400, y: 7000, r: 550, capScale: 1.5, site: { kind: 'airfield', a: 0.35 } },
  ],
  // joined by a road, and each opens the other: whichever lines are open, the attacker has to take both
  connect: [['O1', 'O2']],
  lines: [
    { id: 'A', from: { x: 1100, y: 1100 }, goal: 'O1', bow: -1, nations: ['us'],
      names: ['Vreden', 'Stadtlohn', 'Gescher', 'Holtwick'] },
    { id: 'B', from: { x: 1100, y: 12900 }, goal: 'O1', bow: 1, nations: ['us'],
      names: ['Bocholt', 'Borken', 'Velen', 'Lette'] },
    { id: 'C', from: { x: 12900, y: 1100 }, goal: 'O2', bow: 1, nations: ['gb'],
      names: ['Rheine', 'Burgsteinfurt', 'Horstmar', 'Billerbeck'] },
    { id: 'D', from: { x: 12900, y: 12900 }, goal: 'O2', bow: -1, nations: ['gb'],
      names: ['Lünen', 'Selm', 'Lüdinghausen', 'Buldern'] },
  ],
  // between the arms of the X, north and south of the objectives
  defRears: [{ x: 7000, y: 900 }, { x: 7000, y: 13100 }],
  // big fields, most of them hedged round, and a lane from every village and farm to its nearest neighbour; few farms
  // (the villages are on the points), and the Berkel winding across it all from the north-west to the south-east
  fields: { count: 150, w: [900, 1700], h: [700, 1300] },
  hedges: { field: 0.8, side: 0.9 },
  lanes: 1,
  river: { width: 230, pts: [[0, 3600], [900, 4300], [1900, 3950], [2800, 4700], [3500, 4900], [4300, 4500], [5300, 4600], [5900, 5500],
    [6500, 6200], [7000, 7000], [7400, 7800], [8300, 8300], [9000, 9500], [9800, 9500], [10700, 9300], [11700, 10200], [12600, 10400],
    [13400, 11300], [14000, 11200]] },
  farmsteads: 6,
  // open country: only a few small copses
  forests: { count: 12, size: [250, 550] },
  craters: { ring: { x: 7000, y: 7000, r0: 900, r1: 5500 }, count: 900 },
  attackerWins: 'take Coesfeld and Dülmen Airfield',
};
if (typeof module !== 'undefined' && module.exports) module.exports = MAP;
else (root.ZMAPS = root.ZMAPS || {})[MAP.id] = MAP;
})(typeof self !== 'undefined' ? self : this);
