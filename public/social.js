/* ZITADELLE — the main menu's social and news screens: your profile in the top bar, the account page, the
   friends drawer, the dev log and the community link.
   Front end only for now: there are no accounts or friends on the server yet, so the friends list shows sample
   people (homedata.js) and anything that would need a server says it's coming soon. What you can already set
   (callsign, avatar colour) is kept in this browser; level and XP come from the progression prototype.
   Reads content from window.ZHOME (homedata.js) and talks to the game only through window.ZUI (client.js). */
(() => {
'use strict';
const UI = window.ZUI, H = window.ZHOME;
if (!UI || !H) return;
const esc = UI.escapeHtml;
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('zitadelle.' + k); return v == null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('zitadelle.' + k, v); } catch (e) { /* ignore */ } },
};
const click = () => UI.Sound.click([0], 3600, 0.12);
const NATION = { de: 'Germany', su: 'Soviet Union', us: 'United States', gb: 'United Kingdom', it: 'Italy' };

// ---------- toast: one line at the bottom of the screen ----------
const toastEl = document.createElement('div');
toastEl.className = 'toast';
document.body.appendChild(toastEl);
let toastT = 0;
function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => toastEl.classList.remove('on'), 2400);
}
const soon = what => () => { click(); toast(`${what} — coming soon`); };

// ---------- you: callsign, avatar colour, level ----------
const AVATAR_COLORS = ['#7a2a1e', '#4b5a2c', '#2f4a5e', '#6b4f1d', '#4a3557', '#3d4a3a', '#5e2f3d', '#2c5650'];
const callsign = () => UI.getName() || 'Commander';
function nameHash(s) { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; }
const myColor = () => AVATAR_COLORS[+store.get('avatar', nameHash(callsign()) % AVATAR_COLORS.length) % AVATAR_COLORS.length];
const colorOf = name => AVATAR_COLORS[nameHash(name) % AVATAR_COLORS.length];
const initials = name => (name.replace(/[^A-Za-z0-9 _-]/g, '').split(/[\s_-]+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2) || name.slice(0, 1) || '?').toUpperCase();
function avatar(name, color, cls = '') {
  return `<span class="avatar ${cls}" style="--av:${color}">${esc(initials(name))}</span>`;
}
// a friend code: made once, kept in this browser (a server would hand these out)
function friendCode() {
  let c = store.get('friendcode', '');
  if (!c) {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = n => Array.from({ length: n }, () => A[Math.floor(Math.random() * A.length)]).join('');
    c = `ZT-${r(4)}-${r(4)}`;
    store.set('friendcode', c);
  }
  return c;
}
function refreshProfile() {
  const L = UI.level();
  $('navname').textContent = callsign();
  $('navlevel').textContent = `Level ${L.level}`;
  const av = $('navavatar');
  av.textContent = initials(callsign());
  av.style.setProperty('--av', myColor());
  av.style.setProperty('--lv', (L.into / L.need).toFixed(3));
}

// ---------- overlays: one open at a time over the home screen; Esc closes ----------
const overlays = [];
function overlay(id, cls) {
  const el = document.createElement('div');
  el.id = id; el.className = cls + ' hidden';
  document.body.appendChild(el);
  overlays.push(el);
  return el;
}
const isOpen = el => !el.classList.contains('hidden');
function open(el, render) { overlays.forEach(o => o !== el && o.classList.add('hidden')); render(); el.classList.remove('hidden'); UI.Sound.init(); }
function close(el) { el.classList.add('hidden'); }
addEventListener('keydown', e => {
  const top = overlays.find(isOpen);
  if (!top) return;
  if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); close(top); }
  else if (e.key === 'Enter' && e.target.tagName !== 'INPUT') e.stopImmediatePropagation();   // don't start a battle underneath
}, true);

// ---------- friends: a drawer from the right ----------
const friendsEl = overlay('friends', 'drawer');
let friendsTab = 'friends';
const STATUS = {
  battle: f => ({ dot: 'battle', text: `In battle · ${f.where}` }),
  range: () => ({ dot: 'online', text: 'On the test range' }),
  menu: () => ({ dot: 'online', text: 'In the menu' }),
  offline: f => ({ dot: 'offline', text: `Last seen ${f.seen}` }),
};
const ORDER = { battle: 0, range: 1, menu: 1, offline: 2 };
function personRow(p, sub, dot, actions) {
  return `<div class="person${dot === 'offline' ? ' off' : ''}">
    <span class="pav">${avatar(p.name, colorOf(p.name))}${dot ? `<i class="sdot ${dot}"></i>` : ''}</span>
    <span class="pmain"><b>${esc(p.name)}</b><small>${esc(sub)}</small></span>
    <span class="pmeta"><canvas width="40" height="40" data-n="${p.nation}" title="${esc(NATION[p.nation] || '')}"></canvas><em>${p.level}</em></span>
    <span class="pacts">${actions.map(([a, label, icon]) => `<button class="pact" data-a="${a}" data-who="${esc(p.name)}" title="${label}" aria-label="${label}">${icon}</button>`).join('')}</span>
  </div>`;
}
const ICON = {
  invite: '<svg viewBox="0 0 24 24"><path d="M15 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2Zm9 4c-2.7 0-8 1.3-8 4v2h16v-2c0-2.7-5.3-4-8-4Z"/></svg>',
  chat: '<svg viewBox="0 0 24 24"><path d="M4 4h16v12H7l-3 3V4Z"/></svg>',
  join: '<svg viewBox="0 0 24 24"><path d="M10 17l5-5-5-5v10Z"/><path d="M3 4h2v16H3z"/></svg>',
  yes: '<svg viewBox="0 0 24 24"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2Z"/></svg>',
  no: '<svg viewBox="0 0 24 24"><path d="M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4Z"/></svg>',
  add: '<svg viewBox="0 0 24 24"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2Z"/></svg>',
};
function renderFriends() {
  const S = H.SAMPLE_SOCIAL, online = S.friends.filter(f => f.status !== 'offline');
  const friends = S.friends.slice().sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  let list = '';
  if (friendsTab === 'friends') {
    const row = f => { const st = STATUS[f.status](f); return personRow(f, st.text, st.dot, f.status === 'offline' ? [['chat', 'Message', ICON.chat]] : [['invite', 'Invite to squad', ICON.invite], ...(f.status === 'battle' ? [['join', 'Join their battle', ICON.join]] : []), ['chat', 'Message', ICON.chat]]); };
    list = `<div class="flhead">Online <span>${online.length}</span></div>${friends.filter(f => f.status !== 'offline').map(row).join('')}
      <div class="flhead">Offline <span>${friends.length - online.length}</span></div>${friends.filter(f => f.status === 'offline').map(row).join('')}`;
  } else if (friendsTab === 'requests') {
    list = `<div class="flhead">Friend requests <span>${S.requests.length}</span></div>` + S.requests.map(r => personRow(r, `Level ${r.level} · wants to be friends`, null, [['accept', 'Accept', ICON.yes], ['decline', 'Decline', ICON.no]])).join('');
  } else {
    list = '<div class="flhead">Fought alongside recently</div>' + S.recent.map(r => personRow(r, r.met, null, [['add', 'Add friend', ICON.add]])).join('');
  }
  friendsEl.innerHTML = `<div class="drawerpanel">
    <header class="dhead2"><span>Friends</span><span class="fonline"><i class="sdot online"></i>${online.length} online</span><button class="xbtn" data-close aria-label="Close">&times;</button></header>
    <section class="squad">
      <div class="squadhead"><span>Squad</span><small>1 / 4 · fight on the same side</small></div>
      <div class="squadslots">
        <span class="slot me">${avatar(callsign(), myColor())}<small>${esc(callsign())}</small></span>
        ${[0, 1, 2].map(() => `<button class="slot empty" data-a="slot" title="Invite a friend">${ICON.add}<small>Invite</small></button>`).join('')}
      </div>
    </section>
    <div class="addfriend"><input id="addfriendin" maxlength="24" placeholder="Add by callsign or friend code" autocomplete="off" spellcheck="false"><button class="btn small" id="addfriendbtn">Add</button></div>
    <div class="fcode">Your friend code <b>${esc(friendCode())}</b><button class="linkbtn" id="copycode">Copy</button></div>
    <nav class="ftabs">
      <button data-t="friends" class="${friendsTab === 'friends' ? 'sel' : ''}">Friends <span>${S.friends.length}</span></button>
      <button data-t="requests" class="${friendsTab === 'requests' ? 'sel' : ''}">Requests <span class="${S.requests.length ? 'hot' : ''}">${S.requests.length}</span></button>
      <button data-t="recent" class="${friendsTab === 'recent' ? 'sel' : ''}">Recent</button>
    </nav>
    <div class="flist">${list}</div>
    <footer class="dfoot">Preview · sample players until friends go live</footer>
  </div>`;
  friendsEl.querySelectorAll('canvas[data-n]').forEach(cv => {
    const c = cv.getContext('2d');
    c.save(); c.translate(20, 20); UI.drawFactionMark(c, cv.dataset.n, 12); c.restore();
  });
  friendsEl.querySelectorAll('.ftabs button').forEach(b => b.addEventListener('click', () => { click(); friendsTab = b.dataset.t; renderFriends(); }));
  const ACT = { invite: 'Squad invites', join: 'Joining a friend', chat: 'Messages', accept: 'Friend requests', decline: 'Friend requests', add: 'Adding friends', slot: 'Squads' };
  friendsEl.querySelectorAll('[data-a]').forEach(b => b.addEventListener('click', soon(ACT[b.dataset.a])));
  $('addfriendbtn').addEventListener('click', soon('Adding friends'));
  $('addfriendin').addEventListener('keydown', e => { if (e.key === 'Enter') soon('Adding friends')(); });
  $('copycode').addEventListener('click', () => {
    click();
    (navigator.clipboard ? navigator.clipboard.writeText(friendCode()) : Promise.reject()).then(() => toast('Friend code copied'), () => toast(friendCode()));
  });
}
friendsEl.addEventListener('click', e => { if (e.target === friendsEl || e.target.closest('[data-close]')) close(friendsEl); });

// ---------- account ----------
const accountEl = overlay('account', 'overlay pageoverlay');
function renderAccount() {
  const L = UI.level(), name = callsign(), col = myColor();
  const stat = (v, label, muted) => `<div class="astat${muted ? ' muted' : ''}"><b>${v}</b><span>${label}</span></div>`;
  accountEl.innerHTML = `<div class="page">
    <header class="pagehead"><span class="pagetitle">Account</span><span class="pagebadge">Preview</span><button class="btn secondary hsmall" data-close>Back (Esc)</button></header>
    <div class="pagebody account">
      <section class="acard profilecard">
        <div class="bigav">${avatar(name, col, 'big')}<span class="lvring" style="--lv:${(L.into / L.need).toFixed(3)}"></span></div>
        <div class="acall">
          <label for="acallin">Callsign</label>
          <input id="acallin" maxlength="16" value="${esc(UI.getName())}" placeholder="Commander" autocomplete="off" spellcheck="false">
        </div>
        <div class="aswatches" role="radiogroup" aria-label="Avatar colour">${AVATAR_COLORS.map((c, i) => `<button class="sw${c === col ? ' sel' : ''}" style="--av:${c}" data-i="${i}" aria-label="Colour ${i + 1}"></button>`).join('')}</div>
        <div class="alevel"><span>Level <b>${L.level}</b></span><span>${UI.fmt(L.into)} / ${UI.fmt(L.need)} XP</span></div>
        <div class="abar"><i style="width:${(L.into / L.need) * 100}%"></i></div>
        <div class="aguest"><i class="sdot offline"></i>Playing as a guest · saved in this browser</div>
      </section>
      <div class="acol">
        <section class="acard">
          <h3>Service record</h3>
          <div class="astats">
            ${stat(L.level, 'Level')}${stat(UI.fmt(UI.xp()), 'XP earned')}${stat(UI.owned(), 'Vehicles unlocked')}
            ${stat('—', 'Battles', 1)}${stat('—', 'Vehicles destroyed', 1)}${stat('—', 'Win rate', 1)}
          </div>
          <p class="anote">Battle statistics are recorded once accounts go live.</p>
        </section>
        <section class="acard">
          <h3>Sign in</h3>
          <p class="anote">Keep your progress on every device and play with friends.</p>
          <div class="arow"><button class="btn" data-soon="Accounts">Create account</button><button class="btn secondary" data-soon="Signing in">Sign in</button></div>
        </section>
        <section class="acard">
          <h3>Linked accounts</h3>
          ${[['Discord', 'Show your callsign on the community server'], ['Steam', 'Sign in with Steam'], ['Google', 'Sign in with Google']].map(([n, d]) =>
            `<div class="alink"><span><b>${n}</b><small>${d}</small></span><button class="btn secondary hsmall" data-soon="Linking ${n}">Link</button></div>`).join('')}
        </section>
        <section class="acard">
          <h3>Privacy</h3>
          ${[['online', 'Show friends when I’m online'], ['invites', 'Allow squad invites from anyone']].map(([k, d]) =>
            `<label class="atoggle"><span>${d}</span><input type="checkbox" data-k="${k}" ${store.get('priv.' + k, '1') === '1' ? 'checked' : ''}><i></i></label>`).join('')}
        </section>
      </div>
    </div>
  </div>`;
  const inp = $('acallin');
  inp.addEventListener('input', () => { UI.setName(inp.value.trim().slice(0, 16)); refreshProfile(); });
  accountEl.querySelectorAll('.sw').forEach(b => b.addEventListener('click', () => { click(); store.set('avatar', b.dataset.i); renderAccount(); refreshProfile(); }));
  accountEl.querySelectorAll('[data-soon]').forEach(b => b.addEventListener('click', soon(b.dataset.soon)));
  accountEl.querySelectorAll('.atoggle input').forEach(b => b.addEventListener('change', () => store.set('priv.' + b.dataset.k, b.checked ? '1' : '0')));
  accountEl.querySelector('[data-close]').addEventListener('click', () => close(accountEl));
}

// ---------- dev log: the list on the left, the post on the right ----------
const devlogEl = overlay('devlog', 'overlay pageoverlay');
const tagOf = p => H.DEVLOG_TAGS[p.tag] || H.DEVLOG_TAGS.update;
const fmtDate = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
let devlogSel = 0;
function renderDevlog() {
  const P = H.DEVLOG, p = P[devlogSel];
  store.set('devlogSeen', P.length ? P[0].date : '');
  $('devlognew').classList.add('hidden');
  devlogEl.innerHTML = `<div class="page">
    <header class="pagehead"><span class="pagetitle">Dev log</span><span class="pagebadge">What's new</span><button class="btn secondary hsmall" data-close>Back (Esc)</button></header>
    <div class="pagebody devlog">
      <nav class="dllist">${P.map((q, i) => `<button class="dlitem${i === devlogSel ? ' sel' : ''}" data-i="${i}">
        <span class="dltag" style="--tc:${tagOf(q).c}">${esc(tagOf(q).name)}</span><b>${esc(q.title)}</b><small>${esc(fmtDate(q.date))}</small></button>`).join('')}</nav>
      <article class="dlpost">${p ? `
        <span class="dltag" style="--tc:${tagOf(p).c}">${esc(tagOf(p).name)}</span>
        <h2>${esc(p.title)}</h2>
        <div class="dldate">${esc(fmtDate(p.date))}</div>
        <p class="dlsum">${esc(p.summary)}</p>
        ${p.points && p.points.length ? `<ul>${p.points.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        <div class="dlfoot"><button class="btn secondary hsmall" data-discord>Discuss on Discord</button></div>` : '<p class="dlsum">No posts yet.</p>'}
      </article>
    </div>
  </div>`;
  devlogEl.querySelectorAll('.dlitem').forEach(b => b.addEventListener('click', () => { click(); devlogSel = +b.dataset.i; renderDevlog(); }));
  devlogEl.querySelector('[data-close]').addEventListener('click', () => close(devlogEl));
  const d = devlogEl.querySelector('[data-discord]');
  if (d) d.addEventListener('click', openDiscord);
}

// ---------- community ----------
function openDiscord() {
  click();
  if (H.COMMUNITY.discord) window.open(H.COMMUNITY.discord, '_blank', 'noopener');
  else toast('Community Discord — coming soon');
}

// ---------- live players in the battle (the top bar) ----------
function pollLive() {
  if (!UI.homeOpen()) return;
  fetch('/battles.json').then(r => r.json()).then(j => {
    const n = Object.values(j).reduce((a, b) => a + (b.humans || 0), 0), el = $('navlive');
    el.innerHTML = `<i class="sdot battle"></i>${n} ${n === 1 ? 'player' : 'players'} in battle`;
    el.classList.remove('hidden');
  }).catch(() => {});
}

// ---------- wire up ----------
$('navfriends').addEventListener('click', () => { click(); isOpen(friendsEl) ? close(friendsEl) : open(friendsEl, renderFriends); });
$('navprofile').addEventListener('click', () => { click(); open(accountEl, renderAccount); });
$('navdevlog').addEventListener('click', () => { click(); open(devlogEl, renderDevlog); });
$('navdiscord').addEventListener('click', openDiscord);
$('navplay').addEventListener('click', () => overlays.forEach(close));
$('navfriendsn').textContent = H.SAMPLE_SOCIAL.friends.filter(f => f.status !== 'offline').length;
if (H.DEVLOG.length && store.get('devlogSeen', '') < H.DEVLOG[0].date) $('devlognew').classList.remove('hidden');
refreshProfile();
pollLive();
setInterval(pollLive, 15000);
setInterval(() => { if (UI.homeOpen()) refreshProfile(); }, 2000);   // XP earned in battle, a callsign typed in the menu
})();
