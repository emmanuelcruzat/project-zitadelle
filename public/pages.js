/* ZITADELLE — the pages under the top bar: home, progression, nations and the dev log, each at its own address, so
   the browser's back button, a refresh and a link all work. They share the page the game runs in (the battle's
   connection stays up); this only decides which one shows. Not in battle, nor on the test range.
   To add one: an entry here, its tab in index.html (data-page) and its address in FILES in server/server.js. */
(() => {
'use strict';
const UI = window.ZUI, $ = id => document.getElementById(id);
const PAGES = {
  '/': { title: 'Zitadelle' },
  // open: fill it in as it shows; close: tidy up; back: Esc went back a step within the page (true), else it goes home
  '/progression': { title: 'Progression', el: $('progress'), open: UI.openProgress, close: UI.closeProgress },
  '/nations': { title: 'Nations', el: $('info'), open: UI.openInfo, close: UI.closeInfo, back: UI.infoBack },
  '/devlog': { title: 'Dev log', el: $('devlog'), open: window.ZSOCIAL.openDevlog },
};
const tabs = [...document.querySelectorAll('[data-page]')];
let at = '/';
function show(path) {
  const was = PAGES[at], page = PAGES[path];
  if (was.el) { was.el.classList.add('hidden'); if (was.close) was.close(); }
  at = path;
  if (page.el) { page.el.classList.remove('hidden'); page.open(); }
  document.body.classList.toggle('onpage', !!page.el);
  document.title = page.el ? `${page.title} · Zitadelle` : page.title;
  for (const t of tabs) {
    const sel = t.dataset.page === path;
    t.classList.toggle('sel', sel);
    if (sel) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  }
}
function go(path) {
  if (UI.onRange) { location.href = path; return; }
  if (!UI.homeOpen()) UI.showHome();   // from choosing a side
  if (path === at) return;
  history.pushState(null, '', path);
  show(path);
}
window.ZPAGES = { go };
// tabs and buttons with a data-page; a click meant for a new tab is left to the browser
document.addEventListener('click', e => {
  const t = e.target.closest('[data-page]');
  if (!t || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  UI.Sound.init(); UI.Sound.click([0], 3600, 0.12);
  go(t.dataset.page);
});
// a link with data-confirm asks that first, in a small dialog (Esc or a click outside: no)
const ask = document.createElement('dialog');
ask.className = 'ask';
ask.innerHTML = '<p></p><div><button class="btn" value="yes">Enter</button><button class="btn secondary" value="no">Cancel</button></div>';
document.body.appendChild(ask);
let askHref = null;
document.addEventListener('click', e => {
  const t = e.target.closest('a[data-confirm]');
  if (!t || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  askHref = t.href;
  ask.querySelector('p').textContent = t.dataset.confirm;
  ask.showModal();
});
ask.addEventListener('click', e => {
  if (e.target.value === 'yes') location.href = askHref;
  else if (e.target.value === 'no' || e.target === ask && !within(e)) ask.close();
});
const within = e => { const r = ask.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
ask.addEventListener('keydown', e => e.stopPropagation());   // Enter and Esc answer this, not the map under it

if (UI.onRange) return;
addEventListener('popstate', () => {
  if (!UI.homeOpen()) {
    if (UI.inBattle()) { history.replaceState(null, '', '/'); return; }   // the back button never pulls you out of a battle
    UI.showHome();
  }
  show(PAGES[location.pathname] ? location.pathname : '/');
});
addEventListener('keydown', e => {
  if (e.key !== 'Escape' || at === '/' || e.defaultPrevented) return;
  if (!(PAGES[at].back && PAGES[at].back())) go('/');
});
if (PAGES[location.pathname] && UI.homeOpen()) show(location.pathname);
})();
