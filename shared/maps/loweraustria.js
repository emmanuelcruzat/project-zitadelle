/* Map: Lower Austria. April–May 1945: after Vienna falls, the Red Army pushes west into the Alpine foreland while the
   Americans come east from Linz across the Enns; the two met at St. Valentin. A large map with one big village in the
   middle and three objectives in it, laid out in an elbow and joined by its main streets: the Stiftsplatz (O1) to the
   west, the Rathausplatz (O2) at the corner and the Bahnhof (O3) to the north, across the Danube. Two lines lead into
   each. Into the Stiftsplatz: the Americans and British, from the Enns (A) and down from the Ybbs valley (B). Into the
   Rathausplatz: the Soviets, up the Traisen valley (C) and through the Wienerwald (D). Into the Bahnhof: the Soviets
   again, along the north bank of the Danube from Stockerau (E) and down from the Waldviertel (F). Each battle only
   some of the lines are open. Germany defends from inside the elbow, on the Bahnhof's side of the river.
   Data only; shared/mapgen.js turns it into a battlefield. Format: see the top of mapgen.js. */
(function (root) {
'use strict';
const MAP = {
  id: 'loweraustria', name: 'Lower Austria', front: 'germany', terrain: 'steppe', seed: 1504, world: 15000,
  enabled: false,         // switched off for now: out of the Invasion of Germany rotation (npm run loweraustria still starts it)
  attacker: 'allies', defender: 'axis',
  nations: { allies: ['us', 'gb', 'su'], axis: ['de'] },
  lineT: [0, 0.27, 0.51, 0.74], bow: 500,
  openLines: [2, 4],      // each battle only some of the six lines are open
  goals: [
    { id: 'O1', name: 'Stiftsplatz', x: 6600, y: 8000, r: 500, capScale: 1.5, church: true },
    { id: 'O2', name: 'Rathausplatz', x: 8600, y: 8000, r: 550, capScale: 1.5, landmark: { kind: 'block', w: 230, h: 150 } },
    { id: 'O3', name: 'Bahnhof', x: 8600, y: 6000, r: 500, capScale: 1.5, landmark: { kind: 'barn', w: 300, h: 95 } },
  ],
  // the elbow: Stiftsplatz — Rathausplatz — Bahnhof (the village's main streets run along it too)
  links: [['O1', 'O2'], ['O2', 'O3']],
  lines: [
    { id: 'A', from: { x: 1150, y: 7600 }, goal: 'O1', bow: -1, bowAmp: 250, nations: ['us', 'gb'],
      names: ['St. Valentin', 'Amstetten', 'Ybbs', 'Pöchlarn'] },
    { id: 'B', from: { x: 2200, y: 14100 }, goal: 'O1', bow: 1, nations: ['us', 'gb'],
      names: ['Gaming', 'Scheibbs', 'Wieselburg', 'Mank'] },
    { id: 'C', from: { x: 8400, y: 13900 }, goal: 'O2', bow: -1, nations: ['su'],
      names: ['Lilienfeld', 'Traisen', 'Wilhelmsburg', 'Spratzern'] },
    { id: 'D', from: { x: 14100, y: 12400 }, goal: 'O2', bow: 1, nations: ['su'],
      names: ['Alland', 'Neulengbach', 'Böheimkirchen', 'Pottenbrunn'] },
    { id: 'E', from: { x: 13900, y: 4600 }, goal: 'O3', bow: 1, nations: ['su'],
      names: ['Stockerau', 'Kirchberg', 'Grafenwörth', 'Gedersdorf'] },
    { id: 'F', from: { x: 7600, y: 950 }, goal: 'O3', bow: -1, nations: ['su'],
      names: ['Horn', 'Gars', 'Langenlois', 'Stein'] },
  ],
  // in the crook of the elbow, north of the Danube
  defRears: [{ x: 6400, y: 5400 }],
  // the Danube: in from the west, through the village between the Rathausplatz and the Bahnhof, on toward Tulln
  river: { width: 300, pts: [[0, 5000], [1800, 5300], [3400, 6000], [5000, 6600], [6600, 6900], [8600, 7000], [10600, 7000], [12400, 7300], [15000, 7400]] },
  // one large village sprawling around the elbow, centred on the Rathausplatz: a small old core, then houses and gardens
  city: { x: 8600, y: 8000, r: 2900, core: 700 },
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
