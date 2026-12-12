/* ZITADELLE — the research tree (the progression page in client.js draws it). Data only.
   Per nation, its vehicles: { id, rank, cost, from? }
     id    a vehicle in shared.js (CLASSES)
     rank  the column it sits in (1 = RANKS[0]); a vehicle's rank must be higher than the one it's researched from
     cost  XP to research it; 0 = a starter, owned from the beginning
     from  the vehicle you must own first (none: open from the start). It can be another type: the Tiger I is
           researched from the Panzer IV, and the tree draws the branch across.
   Rows are laid out by vehicle type (light, medium, heavy, tank destroyer, heavy tank destroyer, assault gun): a vehicle
   carries on along its parent's row when it's the first of that type to come off it, otherwise it starts a
   row of its own. List them in the order they should appear. */
(function (root) {
'use strict';

const RANKS = ['I', 'II', 'III', 'IV', 'V'];
const NATIONS = ['de', 'su', 'us', 'gb'];

const TREES = {
  de: [
    { id: 'pz2c', rank: 1, cost: 0 },
    { id: 'pz38t', rank: 2, cost: 800, from: 'pz2c' },
    { id: 'luchs', rank: 3, cost: 1500, from: 'pz38t' },
    { id: 'pz3', rank: 2, cost: 0 },
    { id: 'pz4', rank: 3, cost: 1500, from: 'pz3' },
    // switched off for now (shared.js SWITCHED_OFF):
    // { id: 'wirbelwind', rank: 3, cost: 1500, from: 'pz3' },
    // { id: 'ostwind', rank: 4, cost: 3000, from: 'wirbelwind' },
    { id: 'panther', rank: 4, cost: 4000, from: 'pz4' },
    { id: 'tiger', rank: 4, cost: 3500, from: 'pz4' },
    { id: 'tiger2', rank: 5, cost: 8000, from: 'tiger' },
    { id: 'hetzer', rank: 2, cost: 0 },
    { id: 'stug', rank: 3, cost: 1500, from: 'hetzer' },
    { id: 'jgpz4', rank: 4, cost: 3000, from: 'stug' },
    { id: 'nashorn', rank: 5, cost: 4500, from: 'jgpz4' },
    { id: 'jagdpanther', rank: 5, cost: 5000, from: 'jgpz4' },
    { id: 'brummbaer', rank: 4, cost: 3000, from: 'stug' },
    { id: 'jagdtiger', rank: 5, cost: 10000, from: 'brummbaer' },
    // { id: 'sturmtiger', rank: 5, cost: 8000, from: 'brummbaer' },   // switched off (shared.js SWITCHED_OFF)
    { id: 'ferdinand', rank: 5, cost: 7000, from: 'jgpz4' },
    { id: 'blitz', rank: 1, cost: 0 },
    { id: 'bussing', rank: 2, cost: 1500, from: 'blitz' },
  ],
  su: [
    { id: 't26', rank: 1, cost: 0 },
    { id: 'bt7', rank: 2, cost: 800, from: 't26' },
    { id: 't70', rank: 3, cost: 1500, from: 'bt7' },
    { id: 't28', rank: 1, cost: 0 },
    { id: 't34', rank: 2, cost: 0, from: 't28' },
    { id: 't3485', rank: 4, cost: 4000, from: 't34' },
    { id: 'kv1s', rank: 3, cost: 2500, from: 't34' },
    { id: 'kv85', rank: 4, cost: 5000, from: 'kv1s' },
    { id: 'is2', rank: 5, cost: 8000, from: 'kv85' },
    { id: 'su76', rank: 2, cost: 0 },
    { id: 'su85', rank: 3, cost: 2500, from: 'su76' },
    { id: 'su100', rank: 4, cost: 5000, from: 'su85' },
    { id: 'su122', rank: 3, cost: 3000, from: 'su76' },
    { id: 'su152', rank: 4, cost: 7000, from: 'su122' },
    { id: 'isu152', rank: 5, cost: 10000, from: 'su152' },
    { id: 'zis5', rank: 1, cost: 0 },
    { id: 'us6', rank: 2, cost: 1500, from: 'zis5' },
  ],
  us: [
    { id: 'm3stuart', rank: 1, cost: 0 },
    { id: 'm5stuart', rank: 2, cost: 800, from: 'm3stuart' },
    { id: 'm24', rank: 3, cost: 2000, from: 'm5stuart' },
    { id: 'm3lee', rank: 1, cost: 0 },
    { id: 'm4sherman', rank: 2, cost: 1000, from: 'm3lee' },
    { id: 'm4a1_76', rank: 3, cost: 2500, from: 'm4sherman' },
    { id: 'm4a3e8', rank: 4, cost: 4500, from: 'm4a1_76' },
    { id: 'm4a3e2', rank: 4, cost: 4000, from: 'm4a1_76' },
    { id: 'm26', rank: 5, cost: 8000, from: 'm4a3e2' },
    { id: 'm10', rank: 2, cost: 0 },
    { id: 'm18', rank: 3, cost: 2000, from: 'm10' },
    { id: 'm36', rank: 4, cost: 4500, from: 'm18' },
    { id: 't28gmc', rank: 5, cost: 10000, from: 'm36' },
    { id: 'cckw', rank: 1, cost: 0 },
    { id: 'diamondt', rank: 2, cost: 1500, from: 'cckw' },
  ],
  gb: [
    { id: 'tetrarch', rank: 1, cost: 0 },
    { id: 'valentine', rank: 2, cost: 1000, from: 'tetrarch' },
    { id: 'grant', rank: 1, cost: 0 },
    { id: 'crusader3', rank: 2, cost: 800, from: 'grant' },
    { id: 'cromwell', rank: 3, cost: 1500, from: 'crusader3' },
    { id: 'firefly', rank: 4, cost: 4000, from: 'cromwell' },
    { id: 'comet', rank: 5, cost: 8000, from: 'firefly' },
    { id: 'matilda2', rank: 2, cost: 1200, from: 'tetrarch' },
    { id: 'churchill', rank: 3, cost: 3500, from: 'matilda2' },
    { id: 'archer', rank: 3, cost: 2500, from: 'valentine' },
    { id: 'achilles', rank: 4, cost: 4000, from: 'archer' },
    { id: 'tortoise', rank: 5, cost: 10000, from: 'churchill' },
    { id: 'bedford', rank: 1, cost: 0 },
    { id: 'matador', rank: 2, cost: 1500, from: 'bedford' },
  ],
};

if (typeof module !== 'undefined' && module.exports) module.exports = { RANKS, NATIONS, TREES };   // server/accounts.js checks research against it
else root.ZTECH = { RANKS, NATIONS, TREES };
})(typeof self !== 'undefined' ? self : this);
