/* Map: Proving Ground. A test range, not a battle: one stationary dummy of every vehicle in the game, parked in
   rows on open ground, for trying out guns against armour. Both sides deploy at the firing line along the south
   edge, from unlimited reserves with no logistics load. No bots, no clock, no objectives. Shells hit every dummy,
   your own side's too; each hit tells you what it did (damage, penetration against effective armour). A dummy
   that's left alone for a while is patched back up, and one that's knocked out comes back a few seconds later.
   Not in any front's rotation: start it with npm run range.
   Data only; shared/mapgen.js turns it into a battlefield. Format: see the top of mapgen.js. */
(function (root) {
'use strict';
const MAP = {
  id: 'range', name: 'Proving Ground', mode: 'range', terrain: 'steppe', seed: 1937, world: 6000,
  // no attacker or defender on the range: these just say which side is which
  attacker: 'axis', defender: 'allies',
  // where each side deploys
  rears: [{ team: 'axis', x: 2300, y: 4400 }, { team: 'allies', x: 3700, y: 4400 }],
  // the dummies: rows of `cols` centred on (x, y), `gap` apart, every hull facing `face` degrees (0 = east,
  // 90 = south: toward the firing line, front armour first). Grouped by side, then by vehicle class.
  dummies: { x: 3000, y: 2500, cols: 10, gap: 320, rowGap: 380, face: 90 },
  reset: 8,               // seconds after its last hit that a damaged dummy is put right
  respawn: 3,             // seconds before a knocked-out dummy is back
  farmsteads: 0,
};
if (typeof module !== 'undefined' && module.exports) module.exports = MAP;
else (root.ZMAPS = root.ZMAPS || {})[MAP.id] = MAP;
})(typeof self !== 'undefined' ? self : this);
