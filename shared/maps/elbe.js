/* Map: Elbe. April 1945: the Western Allies and the Soviets converge on the Elbe at Torgau from opposite sides.
   Laid out like Kursk: two attack lines across open farmland meeting at one objective, Torgau (O1), with Prettin
   (O2) behind it. Line A comes in from the south-west and has to cross the river between A1 and Torgau; line B
   comes in from the south-east and crosses it between B2 and B1. Each battle one is American and British, the
   other Soviet, either way round (lineGroups). Germany defends.
   Battle by battle the sides take turns (swapSides): every other battle Germany attacks down both lines, and the
   Americans, British and Soviets all defend.
   Data only; shared/mapgen.js turns it into a battlefield. Format: see the top of mapgen.js. */
(function (root) {
'use strict';
const MAP = {
  id: 'elbe', name: 'Elbe', front: 'germany', terrain: 'steppe', seed: 1945, world: 10000,
  attacker: 'allies', defender: 'axis', swapSides: true,
  nations: { allies: ['us', 'gb', 'su'], axis: ['de'] },
  lineGroups: [['us', 'gb'], ['su']],
  lineT: [0, 0.2, 0.4, 0.6, 0.78], bow: 600,
  goals: [
    { id: 'O1', name: 'Torgau', x: 5000, y: 3500, r: 600, capScale: 2, church: true },
    { id: 'O2', name: 'Prettin', x: 5150, y: 1850, r: 500, capScale: 1.5, after: 'O1' },
  ],
  lines: [
    { id: 'A', from: { x: 1000, y: 9150 }, goal: 'O1', bow: -1,
      names: ['Wurzen', 'Eilenburg', 'Doberschütz', 'Mockrehna', 'Elsnig'] },
    { id: 'B', from: { x: 9000, y: 9150 }, goal: 'O1', bow: 1,
      names: ['Mühlberg', 'Belgern', 'Strehla', 'Lorenzkirch', 'Zwethau'] },
  ],
  defRears: [{ x: 5300, y: 650 }],
  // the Elbe runs from the north-west down to the south-east: close in front of Torgau on line A's side,
  // further out on line B's
  river: { width: 260, pts: [[0, 3000], [2000, 3300], [3500, 3700], [4330, 4075], [5450, 5250], [6600, 4990], [7600, 4400], [10000, 4100]] },
  // heavily wooded: the Dübener Heide and the Elbe floodplain forests, woods running together into larger tracts
  farmsteads: 8,
  forests: { count: 70, size: [400, 1000], gap: -250 },
  craters: { along: [[0, 3200], [10000, 4600]], spread: 1800 },
  attackerWins: 'take Torgau and Prettin',
};
if (typeof module !== 'undefined' && module.exports) module.exports = MAP;
else (root.ZMAPS = root.ZMAPS || {})[MAP.id] = MAP;
})(typeof self !== 'undefined' ? self : this);
