/* ZITADELLE — accounts: what the server keeps about a signed-in player, in SQLite (data/zitadelle.db).
   An account is an Auth0 user id plus callsign, avatar colour, XP and researched vehicles; no email or real name is
   stored. Sessions are kept here too, by the hash of their cookie, so signing in outlives a restart. */
'use strict';
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { TREES } = require('../public/techtree.js');

const TECH = new Map(Object.values(TREES).flat().map(n => [n.id, n]));
const cleanCallsign = s => String(s).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16);

function openAccounts(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY, sub TEXT NOT NULL UNIQUE, callsign TEXT NOT NULL DEFAULT '', avatar INTEGER,
      xp INTEGER NOT NULL DEFAULT 0, spent INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS unlocks (
      account INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, vehicle TEXT NOT NULL, PRIMARY KEY (account, vehicle));
    CREATE TABLE IF NOT EXISTS sessions (
      hash TEXT PRIMARY KEY, account INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  `);
  const q = {
    add: db.prepare('INSERT INTO accounts (sub, created) VALUES (?, ?) ON CONFLICT (sub) DO NOTHING'),
    bySub: db.prepare('SELECT id FROM accounts WHERE sub = ?'),
    get: db.prepare('SELECT callsign, avatar, xp, spent FROM accounts WHERE id = ?'),
    owned: db.prepare('SELECT vehicle FROM unlocks WHERE account = ?'),
    callsign: db.prepare('UPDATE accounts SET callsign = ? WHERE id = ?'),
    avatar: db.prepare('UPDATE accounts SET avatar = ? WHERE id = ?'),
    xp: db.prepare('UPDATE accounts SET xp = xp + ? WHERE id = ?'),
    spend: db.prepare('UPDATE accounts SET spent = spent + ? WHERE id = ?'),
    unlock: db.prepare('INSERT INTO unlocks (account, vehicle) VALUES (?, ?)'),
    newSession: db.prepare('INSERT INTO sessions (hash, account, expires) VALUES (?, ?, ?)'),
    session: db.prepare('SELECT account FROM sessions WHERE hash = ? AND expires > ?'),
    endSession: db.prepare('DELETE FROM sessions WHERE hash = ?'),
    oldSessions: db.prepare('DELETE FROM sessions WHERE expires <= ?'),
  };
  // XP comes in many small awards: they add up here and are written once a second (flush)
  const pending = new Map();
  function flush() {
    const changed = [...pending.keys()];
    for (const [id, n] of pending) q.xp.run(n, id);
    pending.clear();
    return changed;
  }
  function get(id) {
    const a = q.get.get(id);
    return a && { callsign: a.callsign, avatar: a.avatar, xp: a.xp + (pending.get(id) || 0), spent: a.spent, owned: q.owned.all(id).map(r => r.vehicle) };
  }
  return {
    get, flush,
    // the account of an Auth0 user, made the first time they sign in
    signIn(sub) { q.add.run(sub, Date.now()); return q.bySub.get(sub).id; },
    addXp(id, n) { n = Math.round(n); if (n > 0) pending.set(id, (pending.get(id) || 0) + n); },
    update(id, { callsign, avatar }) {
      if (typeof callsign === 'string') q.callsign.run(cleanCallsign(callsign), id);
      if (Number.isInteger(avatar) && avatar >= 0 && avatar < 100) q.avatar.run(avatar, id);
    },
    // research a vehicle, by the rules of the tree (techtree.js). Returns an error, or null when it's done
    research(id, vehicle) {
      const n = TECH.get(vehicle), a = get(id);
      const owns = v => TECH.get(v).cost === 0 || a.owned.includes(v);
      if (!n || !a) return 'No such vehicle';
      if (owns(n.id)) return 'Already researched';
      if (n.from && !owns(n.from)) return 'Research the vehicle before it first';
      if (a.xp - a.spent < n.cost) return 'Not enough XP';
      db.exec('BEGIN');
      try { q.unlock.run(id, n.id); q.spend.run(n.cost, id); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
      return null;
    },
    newSession(hash, id, expires) { q.oldSessions.run(Date.now()); q.newSession.run(hash, id, expires); },
    session(hash) { const s = q.session.get(hash, Date.now()); return s ? s.account : null; },
    endSession(hash) { q.endSession.run(hash); },
    close() { flush(); db.close(); },
  };
}
module.exports = { openAccounts };
