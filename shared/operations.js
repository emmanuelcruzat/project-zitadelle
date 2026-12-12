/* ZITADELLE — operations: a front's towns and the roads between them, a web the two sides fight over. Data only.
   A battle is for one town. Whoever holds it defends, and each road to a town the enemy holds is an attack line, so a
   town can't have more roads than its map has lines (checkOperations, run when the server starts). Maps aren't places:
   a town's `map` only says which one is served when it's fought over.
   The server runs it (server/campaign.js) and the home screen draws it. A front whose towns have no maps yet is only drawn.
     front    the front it belongs to (fronts.js)
     towns    { id: { name, lon, lat, map (shared/maps id), held: side holding it at the start, left: label on the west side } }
     roads    [town, town] pairs
     first    the town the operation opens on
     key      { axis, allies }: the city each side has to take to win the operation */
(function (root) {
'use strict';

const OPERATIONS = [
  { id: 'elbe', front: 'germany', name: 'Drive to the Elbe', date: 'March–April 1945', first: 'kassel', key: { allies: 'berlin', axis: 'cologne' },
    towns: {
      wesel: { name: 'Wesel', lon: 6.62, lat: 51.66, map: 'bocage', held: 'allies', left: true },
      munster: { name: 'Münster', lon: 7.63, lat: 52.05, map: 'bocage', held: 'allies' },
      cologne: { name: 'Cologne', lon: 6.96, lat: 50.94, map: 'bocage', held: 'allies', left: true },
      koblenz: { name: 'Koblenz', lon: 7.59, lat: 50.36, map: 'bocage', held: 'allies' },
      trier: { name: 'Trier', lon: 6.64, lat: 49.75, map: 'bocage', held: 'allies', left: true },
      frankfurt: { name: 'Frankfurt', lon: 8.68, lat: 50.11, map: 'bocage', held: 'allies' },
      mannheim: { name: 'Mannheim', lon: 8.47, lat: 49.49, map: 'bocage', held: 'allies', left: true },
      paderborn: { name: 'Paderborn', lon: 8.45, lat: 51.65, map: 'bocage', held: 'allies' },
      bremen: { name: 'Bremen', lon: 8.8, lat: 53.08, map: 'bocage', held: 'axis', left: true },
      hamburg: { name: 'Hamburg', lon: 10, lat: 53.55, map: 'elbe', held: 'axis', left: true },
      hanover: { name: 'Hanover', lon: 9.73, lat: 52.37, map: 'bocage', held: 'axis', left: true },
      brunswick: { name: 'Brunswick', lon: 10.8, lat: 52.45, map: 'bocage', held: 'axis' },
      kassel: { name: 'Kassel', lon: 9.5, lat: 51.2, map: 'bocage', held: 'axis' },
      erfurt: { name: 'Erfurt', lon: 11.03, lat: 50.98, map: 'bocage', held: 'axis' },
      wurzburg: { name: 'Würzburg', lon: 9.93, lat: 49.79, map: 'bocage', held: 'axis' },
      stuttgart: { name: 'Stuttgart', lon: 9.18, lat: 48.78, map: 'bocage', held: 'axis' },
      nuremberg: { name: 'Nuremberg', lon: 11.08, lat: 49.45, map: 'bocage', held: 'axis' },
      regensburg: { name: 'Regensburg', lon: 12.1, lat: 49.02, map: 'bocage', held: 'axis' },
      pilsen: { name: 'Pilsen', lon: 13.38, lat: 49.75, map: 'bocage', held: 'axis' },
      prague: { name: 'Prague', lon: 14.42, lat: 50.08, map: 'bocage', held: 'axis' },
      chemnitz: { name: 'Chemnitz', lon: 12.75, lat: 50.75, map: 'bocage', held: 'axis' },
      leipzig: { name: 'Leipzig', lon: 12.2, lat: 51.3, map: 'bocage', held: 'axis' },
      magdeburg: { name: 'Magdeburg', lon: 11.75, lat: 52.1, map: 'elbe', held: 'axis' },
      torgau: { name: 'Torgau', lon: 13, lat: 51.65, map: 'elbe', held: 'axis' },
      dresden: { name: 'Dresden', lon: 13.74, lat: 51.05, map: 'elbe', held: 'axis', left: true },
      berlin: { name: 'Berlin', lon: 13.4, lat: 52.52, map: 'bocage', held: 'axis', left: true },
      schwerin: { name: 'Schwerin', lon: 11.41, lat: 53.5, map: 'bocage', held: 'axis' },
      rostock: { name: 'Rostock', lon: 12.14, lat: 54.09, map: 'bocage', held: 'axis' },
      anklam: { name: 'Anklam', lon: 13.69, lat: 53.86, map: 'bocage', held: 'axis' },
      stettin: { name: 'Stettin', lon: 14.55, lat: 53.43, map: 'bocage', held: 'axis' },
      kolberg: { name: 'Kolberg', lon: 15.58, lat: 54.1, map: 'bocage', held: 'axis' },
      schneidemuhl: { name: 'Schneidemühl', lon: 16.74, lat: 53.15, map: 'bocage', held: 'allies' },
      posen: { name: 'Posen', lon: 16.92, lat: 52.4, map: 'bocage', held: 'axis' },
      kustrin: { name: 'Küstrin', lon: 14.65, lat: 52.59, map: 'bocage', held: 'axis' },
      cottbus: { name: 'Cottbus', lon: 14.5, lat: 51.75, map: 'bocage', held: 'axis' },
      gorlitz: { name: 'Görlitz', lon: 14.99, lat: 51.1, map: 'bocage', held: 'axis' },
      glogau: { name: 'Glogau', lon: 16.09, lat: 51.66, map: 'bocage', held: 'allies' },
      breslau: { name: 'Breslau', lon: 17.03, lat: 51.11, map: 'bocage', held: 'allies' },
    },
    roads: [['wesel', 'cologne'], ['wesel', 'munster'], ['munster', 'paderborn'], ['munster', 'bremen'], ['cologne', 'koblenz'],
      ['koblenz', 'trier'], ['koblenz', 'frankfurt'], ['trier', 'mannheim'], ['frankfurt', 'mannheim'], ['frankfurt', 'kassel'],
      ['frankfurt', 'wurzburg'], ['paderborn', 'kassel'], ['paderborn', 'hanover'], ['mannheim', 'stuttgart'], ['stuttgart', 'wurzburg'],
      ['stuttgart', 'regensburg'], ['wurzburg', 'nuremberg'], ['nuremberg', 'regensburg'], ['nuremberg', 'erfurt'], ['regensburg', 'pilsen'],
      ['pilsen', 'prague'], ['pilsen', 'chemnitz'], ['chemnitz', 'dresden'], ['chemnitz', 'leipzig'], ['kassel', 'erfurt'],
      ['kassel', 'hanover'], ['hanover', 'bremen'], ['hanover', 'brunswick'], ['bremen', 'hamburg'], ['brunswick', 'magdeburg'],
      ['brunswick', 'schwerin'], ['hamburg', 'schwerin'], ['schwerin', 'rostock'], ['rostock', 'anklam'], ['anklam', 'berlin'],
      ['anklam', 'stettin'], ['magdeburg', 'berlin'], ['erfurt', 'leipzig'], ['leipzig', 'torgau'], ['torgau', 'berlin'],
      ['dresden', 'gorlitz'], ['prague', 'gorlitz'], ['gorlitz', 'cottbus'], ['gorlitz', 'breslau'], ['cottbus', 'kustrin'],
      ['cottbus', 'glogau'], ['berlin', 'kustrin'], ['stettin', 'kustrin'], ['stettin', 'kolberg'], ['stettin', 'schneidemuhl'],
      ['kolberg', 'schneidemuhl'], ['schneidemuhl', 'posen'], ['kustrin', 'posen'], ['posen', 'glogau'], ['glogau', 'breslau']] },
  { id: 'citadel', front: 'east', name: 'Operation Citadel', date: 'July–August 1943', first: 'prokhorovka', key: { allies: 'kharkov', axis: 'kursk' },
    towns: {
      bryansk: { name: 'Bryansk', lon: 34.36, lat: 53.24, map: 'kursk', held: 'axis', left: true },
      karachev: { name: 'Karachev', lon: 35.1, lat: 53.12, map: 'town', held: 'axis' },
      oryol: { name: 'Oryol', lon: 36.07, lat: 52.97, map: 'town', held: 'axis' },
      mtsensk: { name: 'Mtsensk', lon: 36.7, lat: 53.28, map: 'kursk', held: 'allies' },
      dmitrovsk: { name: 'Dmitrovsk', lon: 35.14, lat: 52.5, map: 'town', held: 'axis' },
      sevsk: { name: 'Sevsk', lon: 34.5, lat: 52.15, map: 'town', held: 'axis', left: true },
      konotop: { name: 'Konotop', lon: 33.2, lat: 51.24, map: 'town', held: 'axis' },
      romny: { name: 'Romny', lon: 33.48, lat: 50.75, map: 'town', held: 'axis', left: true },
      sumy: { name: 'Sumy', lon: 34.8, lat: 50.91, map: 'town', held: 'axis' },
      akhtyrka: { name: 'Akhtyrka', lon: 34.9, lat: 50.31, map: 'town', held: 'axis' },
      poltava: { name: 'Poltava', lon: 34.55, lat: 49.59, map: 'town', held: 'axis' },
      tomarovka: { name: 'Tomarovka', lon: 36.05, lat: 50.69, map: 'town', held: 'axis', left: true },
      belgorod: { name: 'Belgorod', lon: 36.59, lat: 50.5, map: 'town', held: 'axis' },
      kharkov: { name: 'Kharkov', lon: 36.23, lat: 49.9, map: 'town', held: 'axis' },
      kupyansk: { name: 'Kupyansk', lon: 37.6, lat: 49.7, map: 'kursk', held: 'axis' },
      rylsk: { name: 'Rylsk', lon: 34.68, lat: 51.57, map: 'kursk', held: 'allies', left: true },
      lgov: { name: 'Lgov', lon: 35.26, lat: 51.75, map: 'town', held: 'allies' },
      sudzha: { name: 'Sudzha', lon: 35.27, lat: 51.19, map: 'kursk', held: 'allies', left: true },
      ponyri: { name: 'Ponyri', lon: 36.3, lat: 52.31, map: 'town', held: 'allies' },
      livny: { name: 'Livny', lon: 37.6, lat: 52.43, map: 'kursk', held: 'allies' },
      kursk: { name: 'Kursk', lon: 36.19, lat: 51.73, map: 'town', held: 'allies' },
      oboyan: { name: 'Oboyan', lon: 36, lat: 51.2, map: 'kursk', held: 'allies' },
      prokhorovka: { name: 'Prokhorovka', lon: 37, lat: 51.1, map: 'kursk', held: 'allies' },
      korocha: { name: 'Korocha', lon: 37.19, lat: 50.75, map: 'kursk', held: 'allies', left: true },
      oskol: { name: 'Stary Oskol', lon: 37.84, lat: 51.35, map: 'town', held: 'allies' },
      novyoskol: { name: 'Novy Oskol', lon: 37.87, lat: 50.76, map: 'town', held: 'allies' },
      valuyki: { name: 'Valuyki', lon: 38.1, lat: 50.21, map: 'kursk', held: 'allies' },
      kastornoye: { name: 'Kastornoye', lon: 38.13, lat: 51.85, map: 'town', held: 'allies' },
      voronezh: { name: 'Voronezh', lon: 39.2, lat: 51.67, map: 'town', held: 'allies' },
      yelets: { name: 'Yelets', lon: 38.5, lat: 52.62, map: 'kursk', held: 'allies' },
    },
    roads: [['bryansk', 'karachev'], ['karachev', 'oryol'], ['bryansk', 'sevsk'], ['karachev', 'dmitrovsk'], ['dmitrovsk', 'sevsk'],
      ['dmitrovsk', 'ponyri'], ['oryol', 'mtsensk'], ['oryol', 'ponyri'], ['oryol', 'livny'], ['mtsensk', 'yelets'],
      ['ponyri', 'kursk'], ['livny', 'kastornoye'], ['yelets', 'voronezh'], ['voronezh', 'kastornoye'], ['voronezh', 'oskol'],
      ['kastornoye', 'kursk'], ['oskol', 'prokhorovka'], ['oskol', 'novyoskol'], ['kursk', 'oboyan'], ['kursk', 'lgov'],
      ['lgov', 'rylsk'], ['lgov', 'sudzha'], ['sevsk', 'rylsk'], ['sevsk', 'konotop'], ['konotop', 'romny'],
      ['konotop', 'sumy'], ['sumy', 'sudzha'], ['sumy', 'akhtyrka'], ['romny', 'akhtyrka'], ['romny', 'poltava'],
      ['akhtyrka', 'tomarovka'], ['akhtyrka', 'poltava'], ['poltava', 'kharkov'], ['tomarovka', 'oboyan'], ['tomarovka', 'belgorod'],
      ['belgorod', 'prokhorovka'], ['belgorod', 'korocha'], ['belgorod', 'kharkov'], ['korocha', 'novyoskol'], ['novyoskol', 'valuyki'],
      ['valuyki', 'kupyansk'], ['kupyansk', 'kharkov']] },
  { id: 'overlord', front: 'overlord', name: 'Breakout from Normandy', date: 'June–August 1944', first: 'carentan', key: { allies: 'argentan', axis: 'bayeux' },
    towns: {
      cherbourg: { name: 'Cherbourg', lon: -1.62, lat: 49.64, held: 'axis', left: true },
      valognes: { name: 'Valognes', lon: -1.47, lat: 49.51, held: 'axis', left: true },
      stemere: { name: 'Sainte-Mère-Église', lon: -1.28, lat: 49.42, held: 'allies' },
      carentan: { name: 'Carentan', lon: -1.24, lat: 49.28, held: 'axis', left: true },
      lessay: { name: 'Lessay', lon: -1.53, lat: 49.22, held: 'axis', left: true },
      coutances: { name: 'Coutances', lon: -1.44, lat: 49.05, held: 'axis', left: true },
      granville: { name: 'Granville', lon: -1.6, lat: 48.84, held: 'axis', left: true },
      avranches: { name: 'Avranches', lon: -1.36, lat: 48.68, held: 'axis', left: true },
      stlo: { name: 'Saint-Lô', lon: -1.09, lat: 49.1, held: 'axis' },
      bayeux: { name: 'Bayeux', lon: -0.7, lat: 49.28, held: 'allies' },
      villers: { name: 'Villers-Bocage', lon: -0.66, lat: 49.08, held: 'axis' },
      caen: { name: 'Caen', lon: -0.36, lat: 49.18, held: 'axis' },
      cabourg: { name: 'Cabourg', lon: -0.12, lat: 49.29, held: 'axis' },
      lisieux: { name: 'Lisieux', lon: 0.23, lat: 49.15, held: 'axis' },
      bernay: { name: 'Bernay', lon: 0.6, lat: 49.09, held: 'axis' },
      vire: { name: 'Vire', lon: -0.89, lat: 48.84, held: 'axis' },
      mortain: { name: 'Mortain', lon: -0.94, lat: 48.65, held: 'axis' },
      flers: { name: 'Flers', lon: -0.57, lat: 48.75, held: 'axis' },
      thury: { name: 'Thury-Harcourt', lon: -0.48, lat: 48.98, held: 'axis' },
      falaise: { name: 'Falaise', lon: -0.2, lat: 48.9, held: 'axis' },
      argentan: { name: 'Argentan', lon: -0.02, lat: 48.72, held: 'axis' },
      vimoutiers: { name: 'Vimoutiers', lon: 0.2, lat: 48.93, held: 'axis' },
      laigle: { name: 'L’Aigle', lon: 0.63, lat: 48.76, held: 'axis' },
      alencon: { name: 'Alençon', lon: 0.09, lat: 48.43, held: 'axis' },
    },
    roads: [['cherbourg', 'valognes'], ['valognes', 'stemere'], ['valognes', 'lessay'], ['stemere', 'carentan'], ['carentan', 'bayeux'],
      ['carentan', 'stlo'], ['carentan', 'lessay'], ['lessay', 'coutances'], ['coutances', 'granville'], ['granville', 'avranches'],
      ['stlo', 'coutances'], ['stlo', 'bayeux'], ['stlo', 'vire'], ['bayeux', 'villers'], ['bayeux', 'caen'],
      ['villers', 'caen'], ['villers', 'thury'], ['caen', 'cabourg'], ['caen', 'falaise'], ['cabourg', 'lisieux'],
      ['lisieux', 'bernay'], ['lisieux', 'vimoutiers'], ['vimoutiers', 'falaise'], ['vimoutiers', 'argentan'], ['vimoutiers', 'laigle'],
      ['bernay', 'laigle'], ['falaise', 'argentan'], ['thury', 'falaise'], ['thury', 'flers'], ['vire', 'flers'],
      ['vire', 'mortain'], ['avranches', 'mortain'], ['mortain', 'flers'], ['flers', 'argentan'], ['argentan', 'alencon'],
      ['mortain', 'alencon'], ['laigle', 'alencon']] },
];

// what a town is joined to, and from where the enemy can attack it: one attack line per road to a town it holds
const neighbours = (op, id) => op.roads.filter(r => r.includes(id)).map(r => (r[0] === id ? r[1] : r[0]));
const attackLines = (op, id) => neighbours(op, id).filter(n => op.towns[n].held !== op.towns[id].held);

// every mistake in the data, given the maps (shared/maps)
function checkOperations(maps) {
  const bad = [];
  for (const op of OPERATIONS) {
    const say = s => bad.push(`${op.id}: ${s}`);
    for (const r of op.roads) if (r[0] === r[1] || !op.towns[r[0]] || !op.towns[r[1]]) say(`bad road ${r.join('-')}`);
    for (const id in op.towns) {
      const t = op.towns[id], n = neighbours(op, id).length, m = maps[t.map];
      if (!n) say(`${id} has no roads`);
      if (t.map && !m) say(`${id}: no map "${t.map}"`);
      else if (m && !m.swapSides) say(`${id}: ${m.name} can only be attacked by one side (swapSides)`);
      else if (m && n > m.lines.length) say(`${id} has ${n} roads, but ${m.name} has only ${m.lines.length} attack lines`);
    }
    if (!op.towns[op.first] || !attackLines(op, op.first).length) say(`nobody can attack ${op.first}, its first town`);
    for (const s of ['axis', 'allies']) if (!op.towns[op.key[s]] || op.towns[op.key[s]].held === s) say(`${s} has no key city to take`);
  }
  return bad;
}

// can the server run it: does every town have a map?
const playable = op => Object.values(op.towns).every(t => t.map);

const API = { OPERATIONS, playable, neighbours, attackLines, checkOperations };
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.ZOPS = API;
})(typeof self !== 'undefined' ? self : this);
