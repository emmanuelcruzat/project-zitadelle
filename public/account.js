/* ZITADELLE — your account in the page (window.ZACCOUNT). Asks the server who is signed in (server/auth.js), hands
   the progress to the game (window.ZUI) and keeps callsign and avatar colour saved. Signed out, or on a server without
   accounts, nothing changes: you play as a guest with everything kept in this browser. */
(() => {
'use strict';
const UI = window.ZUI;
const KEY = 'zitadelle.avatar';
const A = window.ZACCOUNT = {
  enabled: false, signedIn: false,
  onChange: () => {},   // social.js redraws the profile
  signIn(signup) { location.href = '/auth/login' + (signup ? '?signup' : ''); },
  signOut() {
    return call('/auth/logout', 'POST').then(j => { location.href = j.url; });
  },
};
async function call(url, method, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error || 'Server error'), { status: r.status });
  return j;
}
const local = () => {
  let av = null;
  try { av = localStorage.getItem(KEY); } catch (e) { /* ignore */ }
  return { callsign: UI.getName(), avatar: av == null ? null : +av };
};
const same = (a, b) => a.callsign === b.callsign && a.avatar === b.avatar;

fetch('/api/account').then(r => r.json()).then(({ enabled, account }) => {
  A.enabled = enabled; A.signedIn = !!account;
  if (account) {
    // what the account has wins; anything it doesn't have yet (a new account) is taken from this browser below
    if (account.callsign) UI.setName(account.callsign);
    if (account.avatar != null) try { localStorage.setItem(KEY, account.avatar); } catch (e) { /* ignore */ }
    UI.setAccount(account, id => call('/api/account/research', 'POST', { id }).then(j => j.account));
    // callsign and colour can be changed in several places: save them once they've stopped changing
    let saved = { callsign: account.callsign, avatar: account.avatar }, last = saved;
    setInterval(() => {
      const now = local(), settled = same(now, last);
      last = now;
      if (!settled || same(now, saved)) return;
      const before = saved;
      saved = now;
      call('/api/account', 'PATCH', now).catch(e => { if (e.status !== 401) saved = before; });   // try again next time
    }, 1000);
  }
  A.onChange();
}).catch(() => { /* server unreachable: a guest for now */ });
})();
