/* ZITADELLE — detailed vehicle art. Per vehicle id, optional drawing hooks that client.js drawTankModel calls on top
   of (or instead of) its generic shapes:
     hull(k)        after the hull plate, before the markings (hull frame: x forward, y to the right, origin the centre)
     gun(k, g, rec) after each turret barrel is drawn (turret frame), with that barrel and its recoil (0..1)
     turret(k)      instead of the generic turret shape (turret frame, origin its pivot)
   k: { c (canvas context), r (tank radius px), L, Wd (hull length / width px), tr (turret radius px), T (team palette),
        body, top (this frame's fill colours, flashed when hit), lw (outline width), mix, rrect, polyPath }
   Everything is drawn in tank radii (r) or turret radii (tr), so it scales from the picker to the battlefield. */
(function (root) {
'use strict';

// a dark grille of n slats across (vertical lines), its top-left at (x, y)
function louvre(k, x, y, w, h, n, across) {
  const { c, r, T } = k;
  c.fillStyle = 'rgba(20,22,18,0.55)'; c.strokeStyle = T.dark; c.lineWidth = Math.max(0.6, r * 0.025);
  c.fillRect(x, y, w, h); c.strokeRect(x, y, w, h);
  c.strokeStyle = 'rgba(0,0,0,0.6)'; c.beginPath();
  for (let i = 1; i < n; i++) {
    if (across) { const yy = y + h * i / n; c.moveTo(x, yy); c.lineTo(x + w, yy); }
    else { const xx = x + w * i / n; c.moveTo(xx, y); c.lineTo(xx, y + h); }
  }
  c.stroke();
}
// one reactive-armour block centred on (x, y), turned a: a raised box with a lit edge and a bolt
function eraBlock(k, x, y, l, w, a, fill) {
  const { c, r, T, rrect } = k;
  c.save(); c.translate(x, y); c.rotate(a);
  c.fillStyle = fill; c.strokeStyle = T.dark; c.lineWidth = Math.max(0.5, r * 0.022);
  rrect(c, -l / 2, -w / 2, l, w, Math.min(l, w) * 0.15); c.fill(); c.stroke();
  c.fillStyle = 'rgba(255,255,255,0.13)'; c.fillRect(-l / 2, -w / 2, l, w * 0.22);
  c.fillStyle = 'rgba(0,0,0,0.35)'; c.beginPath(); c.arc(0, 0, Math.max(0.4, Math.min(l, w) * 0.09), 0, Math.PI * 2); c.fill();
  c.restore();
}
// a hatch: a ring with its lid and hinge
function hatch(k, x, y, rad, a) {
  const { c, r, T, top } = k;
  c.save(); c.translate(x, y); c.rotate(a || 0);
  c.fillStyle = top; c.strokeStyle = T.dark; c.lineWidth = Math.max(0.6, r * 0.03);
  c.beginPath(); c.arc(0, 0, rad, 0, Math.PI * 2); c.fill(); c.stroke();
  c.strokeStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.arc(0, 0, rad * 0.72, 0, Math.PI * 2); c.stroke();
  c.fillStyle = T.dark; c.fillRect(-rad * 0.95, -rad * 0.14, rad * 0.35, rad * 0.28);
  c.restore();
}

// ---- T-80BVM (2017): gas-turbine MBT, Relikt ERA, 125mm 2A46M-4, Sosna-U sight, PK-5 panoramic sight, Kord ----
const t80bvm = {
  hull(k) {
    const { c, r, L, Wd, T, mix, rrect, polyPath } = k, hw = Wd * 0.39, tw = Wd * 0.24, thin = Math.max(0.6, r * 0.028);
    const era = mix(T.body, '#000000', 0.1), plate = mix(T.body, '#000000', 0.05), steel = mix(T.body, '#ffffff', 0.06);
    // fenders over the tracks (the outer edge of the track still shows, so it's seen moving), stowage bins at the rear
    for (const s of [-1, 1]) {
      const y0 = s < 0 ? -Wd / 2 + tw * 0.35 : Wd / 2 - tw;
      c.fillStyle = plate; c.strokeStyle = T.dark; c.lineWidth = thin;
      c.fillRect(-L / 2 + r * 0.04, y0, L - r * 0.08, tw * 0.65); c.strokeRect(-L / 2 + r * 0.04, y0, L - r * 0.08, tw * 0.65);
      for (let i = 0; i < 3; i++) {   // stowage boxes and the external fuel cells on the rear fenders
        c.fillStyle = i === 1 ? mix(T.body, '#000000', 0.2) : steel;
        rrect(c, -L / 2 + r * (0.12 + i * 0.27), y0 + tw * 0.06, r * 0.23, tw * 0.53, r * 0.03); c.fill(); c.stroke();
      }
      // Relikt side skirts: a row of boxes along the front 55% of the track, rubber flaps behind
      const n = 6, x0 = -L * 0.02, x1 = L / 2 - r * 0.06, bl = (x1 - x0) / n, ys = s * (Wd / 2 - tw * 0.18);
      c.fillStyle = 'rgba(25,26,22,0.8)'; c.fillRect(-L / 2 + r * 0.06, ys - tw * 0.12, x0 + L / 2 - r * 0.06, tw * 0.24);
      for (let i = 0; i < n; i++) eraBlock(k, x0 + bl * (i + 0.5), ys, bl * 0.92, tw * 0.42, 0, era);
    }
    // front glacis: a darker wedge plate with two rows of Relikt blocks in a shallow V
    c.fillStyle = mix(T.body, '#000000', 0.12); c.strokeStyle = T.dark; c.lineWidth = thin;
    polyPath(c, [L / 2 - r * 0.02, -hw * 0.92, L / 2 - r * 0.02, hw * 0.92, L / 2 - r * 0.5, hw * 0.98, L / 2 - r * 0.5, -hw * 0.98]); c.fill(); c.stroke();
    const cols = 5, bw = hw * 1.8 / cols;
    for (let row = 0; row < 2; row++) for (let i = 0; i < cols; i++) {
      const y = -hw * 0.9 + bw * (i + 0.5), x = L / 2 - r * (0.13 + row * 0.22) - Math.abs(y) / hw * r * 0.07;
      eraBlock(k, x, y, r * 0.19, bw * 0.94, 0, era);
    }
    // tow hooks and the driver's hatch with his periscope, centred behind the glacis
    c.fillStyle = T.dark;
    for (const s of [-1, 1]) c.fillRect(L / 2 - r * 0.02, s * hw * 0.7 - r * 0.04, r * 0.07, r * 0.08);
    hatch(k, L / 2 - r * 0.62, 0, r * 0.1, Math.PI);
    c.fillStyle = 'rgba(30,40,45,0.8)'; c.fillRect(L / 2 - r * 0.55, -r * 0.08, r * 0.05, r * 0.16);
    // engine deck: the gas turbine's big centre intake, the side louvres, and the wide exhaust grille at the back
    c.fillStyle = plate; c.strokeStyle = T.dark; c.lineWidth = thin;
    rrect(c, -L / 2 + r * 0.05, -hw * 0.9, L * 0.44, hw * 1.8, r * 0.05); c.fill(); c.stroke();
    louvre(k, -L * 0.4, -hw * 0.38, L * 0.24, hw * 0.76, 10);
    for (const s of [-1, 1]) louvre(k, -L * 0.42, s < 0 ? -hw * 0.82 : hw * 0.5, L * 0.3, hw * 0.32, 12);
    louvre(k, -L / 2 + r * 0.02, -hw * 0.75, r * 0.1, hw * 1.5, 6, true);
    // the unditching log across the back, strapped on, and the tow cables down each side of the deck
    c.fillStyle = '#5b4a33'; c.strokeStyle = '#2c2418'; c.lineWidth = thin;
    rrect(c, -L / 2 - r * 0.1, -hw * 0.95, r * 0.1, hw * 1.9, r * 0.05); c.fill(); c.stroke();
    c.fillStyle = '#2a2a26';
    for (const s of [-1, 1]) c.fillRect(-L / 2 - r * 0.11, s * hw * 0.55 - r * 0.02, r * 0.12, r * 0.04);
    c.strokeStyle = '#2d2e29'; c.lineWidth = Math.max(0.8, r * 0.035);
    for (const s of [-1, 1]) { c.beginPath(); c.moveTo(-L / 2 + r * 0.1, s * hw * 0.96); c.lineTo(-L * 0.02, s * hw * 0.96); c.stroke(); }
  },

  gun(k, g, rec) {
    const { c, r, T } = k, len = g.len * r * (1 - rec * 0.18), w = g.w * r, thin = Math.max(0.5, r * 0.022);
    c.save(); c.rotate(g.ang || 0);
    // the thermal sleeve: banded along the barrel
    c.strokeStyle = 'rgba(0,0,0,0.38)'; c.lineWidth = thin; c.beginPath();
    for (let i = 0; i < 9; i++) { const x = len * (0.3 + i * 0.075); c.moveTo(x, -w / 2); c.lineTo(x, w / 2); }
    c.stroke();
    // the fume extractor, a fat collar part way down
    c.fillStyle = T.barrel; c.strokeStyle = T.dark; c.lineWidth = Math.max(0.6, r * 0.03);
    k.rrect(c, len * 0.44, -w * 0.7, len * 0.13, w * 1.4, w * 0.3); c.fill(); c.stroke();
    // the muzzle: a plain ring (no brake) and the muzzle reference sensor on top
    c.fillStyle = T.dark; c.fillRect(len - w * 0.25, -w * 0.55, w * 0.25, w * 1.1);
    c.fillStyle = T.barrel; c.fillRect(len - w * 0.9, -w * 0.95, w * 0.4, w * 0.35); c.strokeRect(len - w * 0.9, -w * 0.95, w * 0.4, w * 0.35);
    c.restore();
  },

  turret(k) {
    const { c, r, tr, T, top, mix, rrect, polyPath } = k, thin = Math.max(0.6, r * 0.028);
    const era = mix(T.top, '#000000', 0.2);
    // the rear stowage basket, wrapped round the back, with the snorkel tube lashed along it
    c.fillStyle = mix(T.top, '#000000', 0.25); c.strokeStyle = T.dark; c.lineWidth = thin;
    rrect(c, -tr * 1.32, -tr * 0.86, tr * 0.6, tr * 1.72, tr * 0.12); c.fill(); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.35)'; c.beginPath();
    for (let i = 1; i < 6; i++) { const y = -tr * 0.86 + tr * 1.72 * i / 6; c.moveTo(-tr * 1.3, y); c.lineTo(-tr * 0.8, y); }
    c.stroke();
    c.fillStyle = mix(T.top, '#ffffff', 0.05); c.strokeStyle = T.dark;
    rrect(c, -tr * 1.28, -tr * 0.78, tr * 0.14, tr * 1.1, tr * 0.07); c.fill(); c.stroke();
    // the cast turret: low and rounded, wide at the cheeks
    c.fillStyle = top; c.strokeStyle = T.dark; c.lineWidth = k.lw;
    polyPath(c, [tr * 0.72, -tr * 0.3, tr * 0.48, -tr * 0.84, tr * 0.02, -tr * 1.0, -tr * 0.58, -tr * 0.96, -tr * 0.94, -tr * 0.62,
      -tr * 1.02, 0, -tr * 0.94, tr * 0.62, -tr * 0.58, tr * 0.96, tr * 0.02, tr * 1.0, tr * 0.48, tr * 0.84, tr * 0.72, tr * 0.3]);
    c.fill(); c.stroke();
    c.fillStyle = 'rgba(0,0,0,0.12)'; c.beginPath(); c.ellipse(-tr * 0.35, tr * 0.1, tr * 0.55, tr * 0.7, 0, 0, Math.PI * 2); c.fill();
    // Relikt: the 'brow', big wedge-shaped cassettes either side of the mantlet, swept back round the cheeks
    for (const s of [-1, 1]) {
      c.fillStyle = era; c.strokeStyle = T.dark; c.lineWidth = thin;
      polyPath(c, [tr * 0.98, s * tr * 0.22, tr * 0.6, s * tr * 1.02, tr * 0.08, s * tr * 1.14, tr * 0.02, s * tr * 0.86, tr * 0.36, s * tr * 0.7, tr * 0.58, s * tr * 0.22]);
      c.fill(); c.stroke();
      // the cassettes' seams, and the lit top edge
      c.strokeStyle = 'rgba(0,0,0,0.4)'; c.beginPath();
      for (const f of [0.3, 0.55, 0.78]) {
        const ax = tr * (0.98 + (0.08 - 0.98) * f), ay = s * tr * (0.22 + (1.14 - 0.22) * f), bx = tr * (0.58 + (0.02 - 0.58) * f), by = s * tr * (0.22 + (0.86 - 0.22) * f);
        c.moveTo(ax, ay); c.lineTo(bx, by);
      }
      c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.18)'; c.beginPath(); c.moveTo(tr * 0.96, s * tr * 0.26); c.lineTo(tr * 0.6, s * tr * 1.0); c.lineTo(tr * 0.1, s * tr * 1.11); c.stroke();
    }
    // two flat ERA plates on the roof, ahead of the hatches
    for (const s of [-1, 1]) {
      c.fillStyle = era; c.strokeStyle = T.dark; c.lineWidth = thin;
      rrect(c, tr * 0.14, s > 0 ? tr * 0.1 : -tr * 0.4, tr * 0.36, tr * 0.3, tr * 0.04); c.fill(); c.stroke();
      c.strokeStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.moveTo(tr * 0.32, s > 0 ? tr * 0.1 : -tr * 0.4); c.lineTo(tr * 0.32, s > 0 ? tr * 0.4 : -tr * 0.1); c.stroke();
    }
    // the mantlet
    c.fillStyle = mix(T.top, '#000000', 0.18); c.strokeStyle = T.dark; c.lineWidth = thin;
    rrect(c, tr * 0.55, -tr * 0.2, tr * 0.38, tr * 0.4, tr * 0.08); c.fill(); c.stroke();
    // 902B smoke dischargers: four tubes on each cheek
    c.fillStyle = '#3a3d33';
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
      c.beginPath(); c.arc(tr * (-0.1 - i * 0.14), s * tr * 1.02, tr * 0.065, 0, Math.PI * 2); c.fill(); c.stroke();
    }
    // gunner's side (left): the Sosna-U sight box with its glass to the front, and his hatch
    c.fillStyle = mix(T.top, '#000000', 0.3); c.strokeStyle = T.dark; c.lineWidth = thin;
    rrect(c, tr * 0.06, -tr * 0.8, tr * 0.36, tr * 0.28, tr * 0.05); c.fill(); c.stroke();
    c.fillStyle = '#4f7f93'; c.fillRect(tr * 0.37, -tr * 0.76, tr * 0.06, tr * 0.2);
    hatch(k, -tr * 0.3, -tr * 0.45, tr * 0.2, 0);
    // commander's side (right): the cupola (the Kord rides on it, drawn with the MGs) and the PK-5 panoramic sight
    hatch(k, -tr * 0.3, tr * 0.55, tr * 0.24, Math.PI);
    c.fillStyle = mix(T.top, '#000000', 0.2); c.strokeStyle = T.dark;
    c.beginPath(); c.arc(tr * 0.06, tr * 0.6, tr * 0.14, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#4f7f93'; c.fillRect(tr * 0.12, tr * 0.53, tr * 0.06, tr * 0.14);
    // the wind sensor mast at the back of the roof
    c.strokeStyle = '#2a2b25'; c.lineWidth = Math.max(0.6, r * 0.025);
    c.beginPath(); c.moveTo(-tr * 0.72, -tr * 0.1); c.lineTo(-tr * 0.9, -tr * 0.1); c.stroke();
    c.fillStyle = '#2a2b25'; c.beginPath(); c.arc(-tr * 0.9, -tr * 0.1, tr * 0.05, 0, Math.PI * 2); c.fill();
  },
};

const VEHICLE_ART = { t80bvm };
root.ZDETAIL = VEHICLE_ART;
})(typeof window !== 'undefined' ? window : globalThis);
