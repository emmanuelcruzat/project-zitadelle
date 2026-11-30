/* ZITADELLE — fronts: what the battle selection screen offers. Data only.
   A front is a battle rotation: every map in shared/maps/ whose `front` names it takes its turn, one battle after
   another (see the map rotation in server/server.js). A front with no maps yet shows as coming soon.
   lon / lat place the marker on the theatre map; left puts its label on the marker's west side.
   sides: [Axis nations, Allied nations] that fight there.
   palette: the colours of the land on this front's maps (see PALETTE in client.js for every key and the
   defaults, which are the Eastern Front's dry steppe); a map can override any of them with its own palette. */
(function (root) {
'use strict';

const FRONTS = [
  { id: 'east', name: 'Eastern Front', date: '1941–1945', lon: 36.5, lat: 50.5,
    sides: [['de'], ['su']],
    desc: 'Germany and the Soviet Union fight across the steppe and through its towns. One battle follows another; each map takes its turn.' },
  { id: 'germany', name: 'Invasion of Germany', date: '1945', lon: 12.9, lat: 51.55,
    sides: [['de'], ['us', 'gb', 'su']],
    // spring in Saxony: green meadows, young crops, the odd ploughed or fallow field, dark mixed woods
    palette: {
      ground: '#8b9b58', fields: ['#9fb062', '#879a50', '#b2b673', '#a3a965', '#a48d5d'], fieldRows: 'rgba(40,55,20,0.1)',
      road: '#a29773', roadEdge: 'rgba(85,80,50,0.3)', grid: 'rgba(40,55,20,0.07)',
      forestFloor: 'rgba(52,72,32,0.8)', forestTrees: ['#38522a', '#3f5c2e', '#334a24', '#46632f', '#2f4420'],
      trees: ['#4a6631', '#527037', '#435e2c'], bushes: '#516b36', gardens: ['#7d9848', '#89a253', '#6f8c45'], lawn: 'rgba(110,140,65,0.85)',
      craterA: 'rgba(95,80,50,0.4)', craterB: 'rgba(60,50,30,0.4)',
      mapBg: '#6a7a44', mapGround: '#82935a', mapForest: 'rgba(52,80,35,0.8)', minimap: 'rgba(130,152,88,0.85)',
    },
    desc: 'The Allies close in on the Reich from west and east. On the Elbe, American, British and Soviet armour attack side by side against the last German defences.' },
  { id: 'overlord', name: 'Operation Overlord', date: 'June–August 1944', lon: -0.6, lat: 49.2, left: true,
    sides: [['de'], ['us', 'gb']],
    // Normandy in summer: lush pasture and orchards, golden wheat, thick hedgerow greens
    palette: {
      ground: '#7f9a4e', fields: ['#93ad58', '#7a944a', '#c4b46a', '#a8b863', '#8aa352'], fieldRows: 'rgba(35,55,15,0.1)',
      road: '#a99b74', roadEdge: 'rgba(85,80,50,0.3)', grid: 'rgba(35,55,15,0.07)',
      forestFloor: 'rgba(45,70,28,0.82)', forestTrees: ['#33502a', '#3a5a2c', '#2e4724', '#41622f', '#2a401f'],
      trees: ['#456a2e', '#4e7334', '#3f6129'], bushes: '#4a6a31', gardens: ['#77a046', '#84a650', '#6b9142'], lawn: 'rgba(105,145,60,0.85)',
      craterA: 'rgba(95,80,50,0.4)', craterB: 'rgba(60,50,30,0.4)',
      mapBg: '#627a3e', mapGround: '#7a9452', mapForest: 'rgba(45,78,32,0.8)', minimap: 'rgba(122,152,80,0.85)',
    },
    desc: 'The Allies push inland from the Normandy beaches through hedgerows and sunken lanes, and German armour holds the roads.' },
];

if (typeof module !== 'undefined' && module.exports) module.exports = { FRONTS };
else root.ZFRONTS = FRONTS;
})(typeof self !== 'undefined' ? self : this);
