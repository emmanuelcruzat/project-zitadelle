/* Map: Bocage. March–April 1945: the Western Allies break out of the Rhine bridgehead into the Münsterland,
   flat farm country of big fields walled in by hedgerows (Wallhecken) and criss-crossed by lanes. A wide-open map
   laid out as an X: two objectives side by side in the middle, Coesfeld (O1) to the west and the forward airfield at
   Dülmen (O2) to the east, joined by a road and each opening the other; a line runs into each from every corner. Into Coesfeld from the north-west (A)
   and the south-west (B), into the airfield from the north-east (C) and the south-east (D): each battle the
   Americans and British come down some of the open lines and the Soviets the others (lineGroups), any line either.
   Battle by battle the sides take turns (swapSides): every other battle Germany attacks down the
   same lines, and the Americans, British and Soviets all defend.
   A river (the Berkel, more or less) winds across the map from west to south-east, through lines A and D and between
   the objectives. Each battle only some of the lines are open. Germany deploys from a rear against each objective,
   and loses it to the attacker with the objective.
   Data only; shared/mapgen.js turns it into a battlefield. Format: see the top of mapgen.js. */
(function (root) {
'use strict';
const MAP = {
  id: 'bocage', name: 'Bocage', front: 'germany', terrain: 'steppe', seed: 1946, world: 14000,
  attacker: 'allies', defender: 'axis', swapSides: true,
  nations: { allies: ['us', 'gb', 'su'], axis: ['de'] },
  lineGroups: [['us', 'gb'], ['su']],
  // four points a line, far apart: long open stretches between them
  lineT: [0, 0.27, 0.51, 0.74], bow: 500,
  openLines: [2, 4],      // each battle two to four of the four lines are open
  goals: [
    { id: 'O1', name: 'Coesfeld', x: 5600, y: 7000, r: 550, capScale: 1.5, church: true, site: { kind: 'town', a: 0.12 } },
    // a forward airfield outside the town: a grass strip, an apron, two hangars and a hut, and nothing else
    { id: 'O2', name: 'Dülmen Flugplatz', x: 8400, y: 7000, r: 550, capScale: 1.5, site: { kind: 'airfield', a: 0.35 } },
  ],
  // joined by a road, and each opens the other: whichever lines are open, the attacker has to take both
  connect: [['O1', 'O2']],
  lines: [
    { id: 'A', from: { x: 1100, y: 1100 }, goal: 'O1', bow: -1,
      names: ['Vreden', 'Stadtlohn', 'Gescher', 'Holtwick'] },
    { id: 'B', from: { x: 1100, y: 12900 }, goal: 'O1', bow: 1,
      names: ['Bocholt', 'Borken', 'Velen', 'Lette'] },
    { id: 'C', from: { x: 12900, y: 1100 }, goal: 'O2', bow: 1,
      names: ['Rheine', 'Burgsteinfurt', 'Horstmar', 'Billerbeck'] },
    { id: 'D', from: { x: 12900, y: 12900 }, goal: 'O2', bow: -1,
      names: ['Lünen', 'Selm', 'Lüdinghausen', 'Buldern'] },
  ],
  // between the arms of the X, north and south of the objectives
  // one against each objective, on the side away from its lines; whoever holds the objective holds its rear
  defRears: [{ x: 5950, y: 8250, goal: 'O1' }, { x: 7854, y: 6162, goal: 'O2' }],
  // big fields, most of them hedged round, and a lane from every village and farm to its nearest neighbour; few farms
  // (the villages are on the points), and the Berkel winding across it all from the north-west to the south-east
  fields: { count: 150, w: [900, 1700], h: [700, 1300] },
  hedges: { field: 0.8, side: 0.9 },
  lanes: 1,
  // (between the objectives it keeps west, clear of the airfield, and swings round well south of it)
  river: { width: 230, pts: [[0, 3600], [900, 4300], [1900, 3950], [2800, 4700], [3500, 4900], [4300, 4500], [5300, 4600], [5900, 5500],
    [6450, 6200], [6750, 7000], [6850, 7750], [7150, 8550], [7850, 9050], [8600, 9300], [9300, 9550], [9800, 9500], [10700, 9300], [11700, 10200], [12600, 10400],
    [13400, 11300], [14000, 11200]] },
  farmsteads: 6,
  // open country: only a few small copses
  forests: { count: 12, size: [250, 550] },
  craters: { ring: { x: 7000, y: 7000, r0: 900, r1: 5500 }, count: 900 },
  attackerWins: 'take Coesfeld and Dülmen Flugplatz',
};
if (typeof module !== 'undefined' && module.exports) module.exports = MAP;
else (root.ZMAPS = root.ZMAPS || {})[MAP.id] = MAP;
})(typeof self !== 'undefined' ? self : this);
