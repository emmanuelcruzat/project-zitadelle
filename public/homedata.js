/* ZITADELLE — content for the main menu's social and news screens (public/social.js draws them). Data only.
   COMMUNITY: links shown in the top bar and on the home cards. Leave a link empty ('') and its button says
              it's coming soon instead of opening anything.
   DEVLOG:    the dev log, newest first. Each post: { date: 'YYYY-MM-DD', tag, title, summary, points: [...] }.
              tag is one of the keys of DEVLOG_TAGS (its colour on the card).
   SAMPLE_SOCIAL: placeholder people for the friends list until accounts and friends exist on the server.
              status: 'battle' (with where), 'range', 'menu' or 'offline' (with seen: how long ago). */
(function (root) {
'use strict';

const COMMUNITY = {
  discord: '',            // the community Discord invite, e.g. 'https://discord.gg/abc123'
};

const DEVLOG_TAGS = {
  feature: { name: 'Feature', c: '#9cc05a' },
  map:     { name: 'New map', c: '#d9b46b' },
  balance: { name: 'Balance', c: '#7fb0d9' },
  update:  { name: 'Update', c: '#c9bf98' },
};

const DEVLOG = [
  { date: '2026-12-01', tag: 'feature', title: 'Proving Ground: a test range',
    summary: 'Every vehicle in the game, parked as a dummy, for trying your gun against their armour. Open it from Test range in the top bar.',
    points: ['One stationary dummy of every playable vehicle, front armour toward the firing line',
      'Each hit tells you the damage done, the face you hit and your penetration against the effective armour',
      'Dummies patch themselves up when left alone, and knocked-out ones come back after a few seconds',
      'Unlimited reserves and no logistics load'] },
  { date: '2026-12-01', tag: 'update', title: 'A proper settings page',
    summary: 'Settings now open full screen with a page per group, and remember your choices in this browser.',
    points: ['Separate pages for display, sound, controls and interface', 'Rebindable keys', 'Reset a single page back to its defaults'] },
  { date: '2026-11-30', tag: 'map', title: 'Lower Austria, and an x-ray view of your tank',
    summary: 'A new map on the Invasion of Germany front, and a way to see your own armour while you drive.',
    points: ['Hold F for an x-ray of your hull: every face labelled with its effective thickness', 'Lower Austria joins the rotation'] },
  { date: '2026-11-30', tag: 'feature', title: 'Capture and hold',
    summary: 'A second way to fight: no attacker or defender, just points both sides can take at any time, and tickets that drain from whoever holds fewer.',
    points: ['Kleinburg, a small town with three points on a diagonal', 'Each side deploys at its headquarters or any point it holds', 'Switched off for now while it is tested'] },
  { date: '2026-11-30', tag: 'balance', title: 'Damage, reloads and sound',
    summary: 'A pass over how hard guns hit and how long they take to load, and plenty of new sound.',
    points: ['Main guns reload more slowly and hit harder', 'Reworked firing, impact and engine sounds', 'Clearer battle status at the top of the screen'] },
  { date: '2026-11-30', tag: 'map', title: 'The Elbe',
    summary: 'American, British and Soviet armour attack side by side against the last German defences, on two lines.',
    points: ['Each attack line has its own nations', 'A river with bridges to fight over'] },
  { date: '2026-11-27', tag: 'feature', title: 'Town, the map editor and the theatre map',
    summary: 'A town assaulted from six directions, an editor for building maps, and a map of Europe for picking your battle.',
    points: ['Town: dense streets that thin out into suburbs and farmland', 'Map editor at /editor, with the same layout checks the server runs', 'Battles grouped into fronts on a theatre map'] },
  { date: '2026-11-26', tag: 'feature', title: 'Armour, ammunition and components',
    summary: 'Shells now meet real armour: hull faces, slope and angle decide whether a round goes in.',
    points: ['Rectangular hulls with front, side and rear armour', 'AP and APCR rounds', 'Tracks, engine, ammo rack and fuel tanks can be knocked out', 'Markers show where incoming fire comes from'] },
];

const SAMPLE_SOCIAL = {
  friends: [
    { name: 'Steppenwolf', status: 'battle', where: 'Kursk', nation: 'de', level: 14 },
    { name: 'Ironside', status: 'battle', where: 'Elbe', nation: 'gb', level: 9 },
    { name: 'Kettenhund', status: 'range', nation: 'de', level: 6 },
    { name: 'RedBanner', status: 'menu', nation: 'su', level: 21 },
    { name: 'Hedgerow', status: 'offline', seen: '2 h ago', nation: 'us', level: 11 },
    { name: 'Prokhorov', status: 'offline', seen: 'yesterday', nation: 'su', level: 4 },
    { name: 'Schwarzwald', status: 'offline', seen: '3 days ago', nation: 'de', level: 17 },
  ],
  requests: [
    { name: 'DustyTrack', nation: 'us', level: 3 },
    { name: 'Wolfsschanze', nation: 'de', level: 8 },
  ],
  recent: [
    { name: 'Lt_Morozov', nation: 'su', level: 12, met: 'Kursk · 20 min ago' },
    { name: 'Gunner88', nation: 'de', level: 5, met: 'Kursk · 20 min ago' },
    { name: 'Cromwell_Kid', nation: 'gb', level: 7, met: 'Elbe · yesterday' },
  ],
};

root.ZHOME = { COMMUNITY, DEVLOG_TAGS, DEVLOG, SAMPLE_SOCIAL };
})(typeof self !== 'undefined' ? self : this);
