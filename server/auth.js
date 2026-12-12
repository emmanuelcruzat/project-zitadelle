/* ZITADELLE — signing in with Auth0 (OpenID Connect, authorization code flow with PKCE).
   The whole exchange happens here: the browser only ever holds a random session cookie that scripts can't read, and
   the same cookie identifies the player's WebSocket. Set up with AUTH0_DOMAIN, AUTH0_CLIENT_ID, AUTH0_CLIENT_SECRET
   and ZITADELLE_URL (README, Accounts); without them createAuth returns an auth that is switched off, and everyone
   plays as a guest.
   Routes: GET /auth/login[?signup], GET /auth/callback, POST /auth/logout,
           GET /api/account, PATCH /api/account { callsign, avatar }, POST /api/account/research { id } */
'use strict';
const crypto = require('crypto');
const { createRemoteJWKSet, jwtVerify } = require('jose');

const SESSION_MS = 30 * 24 * 3600e3, LOGIN_MS = 10 * 60e3, MAX_LOGINS = 5000;
const random = () => crypto.randomBytes(32).toString('base64url');
const sha256 = s => crypto.createHash('sha256').update(s).digest('base64url');

function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function redirect(res, to) { res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' }); res.end(); }
function readJson(req, max = 4096) {
  return new Promise((ok, fail) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', d => { s += d; if (s.length > max) { fail(new Error('body too large')); req.destroy(); } });
    req.on('end', () => { try { const v = JSON.parse(s || '{}'); ok(v && typeof v === 'object' ? v : {}); } catch (e) { fail(e); } });
    req.on('error', fail);
  });
}

// what auth needs from the environment, or null when it isn't set up
function authConfig(env, port) {
  const want = ['AUTH0_DOMAIN', 'AUTH0_CLIENT_ID', 'AUTH0_CLIENT_SECRET'], missing = want.filter(k => !env[k]);
  if (missing.length) {
    if (missing.length < want.length) console.warn(`Accounts are off: ${missing.join(', ')} not set`);
    return null;
  }
  return { issuer: `https://${env.AUTH0_DOMAIN}/`, clientId: env.AUTH0_CLIENT_ID, secret: env.AUTH0_CLIENT_SECRET,
    base: new URL(env.ZITADELLE_URL || `http://localhost:${port}`) };
}

function createAuth(cfg, accounts) {
  if (!cfg) {
    return {
      accountOf: () => null,
      handle(req, res, url) {
        if (url === '/api/account') { json(res, 200, { enabled: false, account: null }); return true; }
        return false;
      },
    };
  }
  const secure = cfg.base.protocol === 'https:';
  const SESSION = secure ? '__Host-zsession' : 'zsession', LOGIN = secure ? '__Host-zlogin' : 'zlogin';
  const cookie = (name, value, ms) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(ms / 1000)}${secure ? '; Secure' : ''}`;
  const callback = new URL('/auth/callback', cfg.base).href;
  const keys = createRemoteJWKSet(new URL('.well-known/jwks.json', cfg.issuer));
  const logins = new Map();   // sign-ins under way: login cookie -> { state, nonce, verifier, expires }, oldest first

  // a request another site made the browser send: never counts as the player
  const foreign = req => { const o = req.headers.origin; try { return !!o && new URL(o).host !== req.headers.host; } catch (e) { return true; } };
  function accountOf(req) {
    const token = cookies(req)[SESSION];
    return token && !foreign(req) ? accounts.session(sha256(token)) : null;
  }

  function login(req, res) {
    const query = new URL(req.url, cfg.base).search;
    // the cookies belong to one host name, so start from the one Auth0 will send the player back to
    if (req.headers.host !== cfg.base.host) return redirect(res, new URL('/auth/login' + query, cfg.base).href);
    const now = Date.now();
    for (const [k, l] of logins) { if (l.expires > now && logins.size < MAX_LOGINS) break; logins.delete(k); }
    const id = random(), l = { state: random(), nonce: random(), verifier: random(), expires: now + LOGIN_MS };
    logins.set(id, l);
    const to = new URL('authorize', cfg.issuer);
    to.search = new URLSearchParams({ response_type: 'code', client_id: cfg.clientId, redirect_uri: callback, scope: 'openid',
      state: l.state, nonce: l.nonce, code_challenge: sha256(l.verifier), code_challenge_method: 'S256',
      ...(new URLSearchParams(query).has('signup') ? { screen_hint: 'signup' } : {}) });
    res.setHeader('Set-Cookie', cookie(LOGIN, id, LOGIN_MS));
    redirect(res, to.href);
  }

  async function finish(req, res) {
    const p = new URL(req.url, cfg.base).searchParams, id = cookies(req)[LOGIN], l = logins.get(id);
    logins.delete(id);
    res.setHeader('Set-Cookie', cookie(LOGIN, '', 0));
    try {
      if (!l || l.expires < Date.now() || p.get('state') !== l.state) throw new Error('sign-in expired or not started here');
      if (p.get('error') === 'access_denied') return redirect(res, '/?signin=cancelled');
      if (!p.get('code')) throw new Error(`Auth0 answered ${p.get('error')}`);
      const r = await fetch(new URL('oauth/token', cfg.issuer), {
        method: 'POST', signal: AbortSignal.timeout(10e3),
        body: new URLSearchParams({ grant_type: 'authorization_code', client_id: cfg.clientId, client_secret: cfg.secret,
          code: p.get('code'), code_verifier: l.verifier, redirect_uri: callback }),
      });
      if (!r.ok) throw new Error(`token exchange failed (${r.status})`);
      const { payload } = await jwtVerify((await r.json()).id_token, keys,
        { issuer: cfg.issuer, audience: cfg.clientId, algorithms: ['RS256'], requiredClaims: ['sub', 'exp', 'nonce'] });
      if (payload.nonce !== l.nonce) throw new Error('nonce mismatch');
      const token = random();
      accounts.newSession(sha256(token), accounts.signIn(payload.sub), Date.now() + SESSION_MS);
      res.setHeader('Set-Cookie', [cookie(LOGIN, '', 0), cookie(SESSION, token, SESSION_MS)]);
      redirect(res, '/');
    } catch (e) {
      console.warn('Sign-in failed:', e.message);
      redirect(res, '/?signin=failed');
    }
  }

  function logout(req, res) {
    const token = cookies(req)[SESSION];
    if (token) accounts.endSession(sha256(token));
    res.setHeader('Set-Cookie', cookie(SESSION, '', 0));
    const to = new URL('v2/logout', cfg.issuer);   // Auth0's own session too, or the next sign-in would skip the password
    to.search = new URLSearchParams({ client_id: cfg.clientId, returnTo: cfg.base.origin });
    json(res, 200, { url: to.href });
  }

  async function api(req, res, url) {
    const id = accountOf(req);
    if (url === '/api/account' && req.method === 'GET') return json(res, 200, { enabled: true, account: id && accounts.get(id) });
    if (!id) return json(res, 401, { error: 'Not signed in' });
    let body;
    try { body = await readJson(req); } catch (e) { return json(res, 400, { error: 'Bad request' }); }
    let error = null;
    if (url === '/api/account' && req.method === 'PATCH') accounts.update(id, body);
    else if (url === '/api/account/research' && req.method === 'POST') error = accounts.research(id, body.id);
    else return json(res, 404, { error: 'Not found' });
    json(res, error ? 409 : 200, { error, account: accounts.get(id) });
  }

  return {
    accountOf,
    // answers the request if it's one of ours (true), else leaves it alone
    handle(req, res, url) {
      let run = null;
      if (url === '/auth/login' && req.method === 'GET') run = login;
      else if (url === '/auth/callback' && req.method === 'GET') run = finish;
      else if (url === '/auth/logout' && req.method === 'POST') run = foreign(req) ? (q, s) => json(s, 403, { error: 'Forbidden' }) : logout;
      else if (url === '/api/account' || url.startsWith('/api/account/')) run = api;
      if (!run) return false;
      (async () => run(req, res, url))().catch(e => { console.error(e); if (!res.headersSent) json(res, 500, { error: 'Server error' }); else res.end(); });
      return true;
    },
  };
}
module.exports = { createAuth, authConfig };
