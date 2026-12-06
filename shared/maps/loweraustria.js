/* Map: Lower Austria. April–May 1945: after Vienna falls, the Red Army pushes west into the Alpine foreland while the
   Americans come east from Linz across the Enns; the two met at St. Valentin. A large map with one long grid town,
   St. Pölten, on the south bank of the Danube, and three objectives laid out in an elbow: the Stiftsplatz (O1, the
   square in front of the abbey church) at the town's west end, the Rathausplatz (O2, the town hall's square) at its
   east end, the two joined by the main avenue, and the Bahnhof (O3), the railway station across the river to the
   north, on the line along the north bank. Two lines lead into
   each. Into the Stiftsplatz: from the Enns (A) and down from the Ybbs valley (B). Into the Rathausplatz: up the
   Traisen valley (C) and through the Wienerwald (D). Into the Bahnhof: along the north bank of the Danube from
   Stockerau (E) and down from the Waldviertel (F). Each battle only some of the lines are open, the Americans and
   British on some and the Soviets on the others, any line either (lineGroups). Germany defends from inside the elbow, on the Bahnhof's side of the river.
   Data only; shared/mapgen.js turns it into a battlefield. Format: see the top of mapgen.js. */
(function (root) {
'use strict';
const MAP = {
  id: 'loweraustria', name: 'Lower Austria', front: 'germany', terrain: 'steppe', seed: 1504, world: 15000,
  enabled: false,         // switched off for now: out of the Invasion of Germany rotation (npm run loweraustria still starts it)
  attacker: 'allies', defender: 'axis', swapSides: true,
  nations: { allies: ['us', 'gb', 'su'], axis: ['de'] },
  lineGroups: [['us', 'gb'], ['su']],   // (each battle dealt out over the lines: any line either)
  lineT: [0, 0.27, 0.51, 0.74], bow: 500,
  openLines: [2, 4],      // each battle only some of the six lines are open
  goals: [
    { id: 'O1', name: 'Stiftsplatz', x: 6600, y: 8000, r: 500, capScale: 1.5, church: true },
    // the town: nine blocks long, the Rathausplatz the seventh from the west, the Stiftsplatz's block fitted onto O1
    { id: 'O2', name: 'Rathausplatz', x: 8600, y: 8000, r: 550, capScale: 1.5,
      site: { kind: 'town', a: 0, name: 'St. Pölten', cols: 9, rows: 5, plaza: [6, 2], also: ['O1'], parks: 2 } },
    { id: 'O3', name: 'Bahnhof', x: 8600, y: 6000, r: 500, capScale: 1.5, site: { kind: 'station', a: 0, track: 2600 } },
  ],
  // the elbow: Stiftsplatz — Rathausplatz — Bahnhof (the first two joined by the town's own avenue)
  links: [['O1', 'O2'], ['O2', 'O3']],
  lines: [
    { id: 'A', from: { x: 1150, y: 7600 }, goal: 'O1', bow: -1, bowAmp: 250,
      names: ['St. Valentin', 'Amstetten', 'Ybbs', 'Pöchlarn'] },
    { id: 'B', from: { x: 2200, y: 14100 }, goal: 'O1', bow: 1,
      names: ['Gaming', 'Scheibbs', 'Wieselburg', 'Mank'] },
    { id: 'C', from: { x: 8400, y: 13900 }, goal: 'O2', bow: -1,
      names: ['Lilienfeld', 'Traisen', 'Wilhelmsburg', 'Spratzern'] },
    { id: 'D', from: { x: 14100, y: 12400 }, goal: 'O2', bow: 1,
      names: ['Alland', 'Neulengbach', 'Böheimkirchen', 'Pottenbrunn'] },
    { id: 'E', from: { x: 13900, y: 4600 }, goal: 'O3', bow: 1,
      names: ['Stockerau', 'Kirchberg', 'Grafenwörth', 'Gedersdorf'] },
    { id: 'F', from: { x: 7600, y: 950 }, goal: 'O3', bow: -1,
      names: ['Horn', 'Gars', 'Langenlois', 'Stein'] },
  ],
  // in the crook of the elbow, north of the Danube
  defRears: [{ x: 6300, y: 5100 }],
  // the railway along the north bank of the Danube (the Franz-Josefs-Bahn's line to Vienna), edge to edge through the
  // Bahnhof
  railway: { station: 'O3', pts: [[-150, 4250], [1800, 4600], [3400, 5100], [5000, 5480], [6300, 5760], [11300, 5800], [13000, 6080], [15150, 6450]] },
  // the Danube: in from the west, through the village between the Rathausplatz and the Bahnhof, on toward Tulln
  river: { width: 300, pts: [[0, 5000], [1800, 5300], [3400, 6000], [5000, 6600], [6600, 6900], [8600, 7000], [10600, 7000], [12400, 7300], [15000, 7400]] },
  // the Wienerwald in the east and the wooded foothills of the Alps in the south: big woods running together
  farmsteads: 20,
  forests: { count: 110, size: [450, 1000], gap: -150 },
  // the fighting closes in on the elbow from every side
  craters: { ring: { x: 7800, y: 7200, r0: 1500, r1: 5200 }, count: 1100 },
  attackerWins: 'takes the village',
};
if (typeof module !== 'undefined' && module.exports) module.exports = MAP;
else (root.ZMAPS = root.ZMAPS || {})[MAP.id] = MAP;
})(typeof self !== 'undefined' ? self : this);
