/* ZITADELLE — runs a front's operations (shared/operations.js): who holds each town, which is being fought over, and
   what happens when a battle ends. Knows nothing of the battle itself: server.js asks it what to load and tells it who won.
     - the winner of a battle attacks next, at a random town it can reach; the loser's town changes hands if it was taken
     - each road from an enemy town is one attack line; the map's lines that point most nearly the same way are opened
     - taking the enemy's key city ends the operation, and the front's next one starts (or the same one again) */
'use strict';
const { attackLines } = require('../shared/operations.js');
const foeOf = side => (side === 'axis' ? 'allies' : 'axis');

// ops: the front's operations; maps: shared/maps; sideOf: shared.js's (a nation or side -> its side)
function createCampaign(ops, maps, sideOf, rand = Math.random) {
  let k = -1, op = null, battle = null;
  const attackable = side => Object.keys(op.towns).filter(id => op.towns[id].held !== side && attackLines(op, id).length);
  const pick = list => list[Math.floor(rand() * list.length)];

  // the fight for a town, as its enemies' towns around it make it
  function battleFor(id) {
    const t = op.towns[id], def = maps[t.map], attacker = foeOf(t.held);
    return { town: id, name: t.name, map: t.map, attacker, defender: t.held, swap: sideOf(def.attacker) !== attacker, lines: matchLines(def, t, attackLines(op, id)) };
  }
  // { line id: the town it comes from }: of all ways to pair the roads with lines, the one that turns them least
  function matchLines(def, t, froms) {
    const road = froms.map(n => Math.atan2(t.lat - op.towns[n].lat, (op.towns[n].lon - t.lon) * Math.cos(t.lat * Math.PI / 180)));
    const line = def.lines.map(l => { const g = def.goals.find(q => q.id === l.goal); return Math.atan2(l.from.y - g.y, l.from.x - g.x); });
    const off = (a, b) => { const d = Math.abs(a - b) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); };
    let best = null, bestCost = Infinity;
    (function go(i, used, cost) {
      if (cost >= bestCost) return;
      if (i === froms.length) { best = used; bestCost = cost; return; }
      line.forEach((b, j) => { if (!used.includes(j)) go(i + 1, [...used, j], cost + off(road[i], b) ** 2); });
    })(0, [], 0);
    return Object.fromEntries(best.map((j, i) => [def.lines[j].id, froms[i]]));
  }
  function begin() {
    k = (k + 1) % ops.length;
    op = Object.assign({}, ops[k], { towns: Object.fromEntries(Object.entries(ops[k].towns).map(([id, t]) => [id, { ...t }])) });
    battle = battleFor(op.first);
  }
  begin();

  return {
    get battle() { return battle; },
    // what the page needs to draw it
    state: () => ({ id: op.id, held: Object.fromEntries(Object.entries(op.towns).map(([id, t]) => [id, t.held])), battle }),
    // start on a given map instead: at a town it's served for, if one can be attacked. False if there's none
    startOn(map) {
      const list = Object.keys(op.towns).filter(id => op.towns[id].map === map && attackLines(op, id).length);
      if (!list.length) return false;
      battle = battleFor(list.includes(op.first) ? op.first : pick(list));
      return true;
    },
    // the battle is over: move the front, and set up the next one. True if that was the end of the operation
    advance(winner) {
      const id = battle.town;
      if (winner === battle.attacker) {
        op.towns[id].held = winner;
        if (op.key[winner] === id) { begin(); return true; }
      }
      battle = battleFor(pick(attackable(winner)));
      return false;
    },
  };
}
module.exports = { createCampaign };
