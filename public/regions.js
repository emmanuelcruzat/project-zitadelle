/* ZITADELLE — the faint lettering on the theatre map: a few countries, regions and seas, like on a printed atlas.
   Data only; buildHomeMap (client.js) draws it. Each: { name, lon, lat, size, gap, turn, sea }
     lon / lat  the middle of the word
     size       letter height, in map units (about 25 to a degree of latitude), so it grows as the map zooms in
     gap        extra space between letters, same units
     turn       degrees clockwise (left out: level)
     sea        true for water: a cooler colour */
window.ZREGIONS = [
  // countries and regions
  { name: 'United', lon: -1.3, lat: 53.0, size: 12, gap: 3 },   // two lines, to fit on the island
  { name: 'Kingdom', lon: -1.3, lat: 52.3, size: 12, gap: 3 },
  { name: 'Vichy France', lon: 3.9, lat: 45.9, size: 16, gap: 4 },
  { name: 'Germany', lon: 12.9, lat: 48.3, size: 24, gap: 8 },
  { name: 'Italy', lon: 12.6, lat: 42.7, size: 13, gap: 7, turn: 46 },
  { name: 'Soviet Union', lon: 36.5, lat: 55.8, size: 28, gap: 15 },
  { name: 'Baltic States', lon: 24.6, lat: 57.3, size: 9, gap: 2 },
  { name: 'Byelorussian SSR', lon: 28.4, lat: 53.2, size: 10, gap: 3 },
  { name: 'Ukrainian SSR', lon: 31.0, lat: 48.5, size: 15, gap: 5 },
  // seas
  { name: 'Atlantic Ocean', lon: -17.5, lat: 41.2, size: 18, gap: 9, sea: true },
  { name: 'North Sea', lon: 3.2, lat: 56.3, size: 14, gap: 5, sea: true },
  { name: 'Baltic Sea', lon: 19.4, lat: 56.6, size: 9, gap: 2, turn: -58, sea: true },
  { name: 'Mediterranean Sea', lon: 17.8, lat: 35.6, size: 13, gap: 5, sea: true },
  { name: 'Black Sea', lon: 34.6, lat: 43.3, size: 14, gap: 5, sea: true },
];
