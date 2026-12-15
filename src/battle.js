const db = require('./db');
const cfg = require('./config');
const D = db.data;

const artistName = (uid) => { const u = D.users[uid]; return u ? (db.clean(u.stage) || db.clean(u.name) || u.username || 'Artiste') : 'Artiste'; };

const view = (t) => ({
  id: t.id, title: t.title, genre: t.genre, artistId: t.userId, artist: artistName(t.userId),
  url: 'media/' + t.file, plays: t.plays, votes: t.votes, wins: t.wins,
  dur: t.dur || 0, likes: t.likes || 0, cover: t.cover ? 'media/' + t.cover : null, comments: (D.comments[t.id] || []).length,
});

const active = () => Object.values(D.battles).find((b) => !b.ended) || null;
const last = () => Object.values(D.battles).filter((b) => b.ended && !b.cancelled).sort((x, y) => y.id - x.id)[0] || null;

function create() {
  const list = Object.values(D.tracks).filter((t) => !t.deleted && D.users[t.userId] && !D.users[t.userId].banned);
  if (list.length < 2) return null;
  list.sort(() => Math.random() - 0.5);
  list.sort((x, y) => x.battles - y.battles);
  const a = list[0];
  const b = list.find((t) => t.userId !== a.userId);
  if (!b) return null;
  const id = ++D.seq.battle;
  const now = Date.now();
  const bt = { id, a: a.id, b: b.id, start: now, end: now + cfg.battleHours * 3600e3, va: 0, vb: 0, ended: false, winner: null };
  a.battles++; b.battles++;
  D.battles[id] = bt;
  db.save();
  return bt;
}

function finish(b) {
  b.ended = true;
  const ta = D.tracks[b.a], tb = D.tracks[b.b];
  ta.votes += b.va; tb.votes += b.vb;
  if (b.va !== b.vb) {
    const w = b.va > b.vb ? ta : tb;
    w.wins++;
    b.winner = w.id;
  }
  db.save();
}

function tick(emit) {
  const a = active();
  if (a && Date.now() >= a.end) { finish(a); emit({ type: 'end', battle: a }); }
  if (!active()) { const n = create(); if (n) emit({ type: 'start', battle: n }); }
}

function rotate(emit) {
  const a = active();
  if (a) { finish(a); emit({ type: 'end', battle: a }); }
  const n = create();
  if (n) emit({ type: 'start', battle: n });
  return n;
}

function artists() {
  const m = {};
  for (const t of Object.values(D.tracks)) {
    if (t.deleted) continue;
    const s = m[t.userId] || (m[t.userId] = { id: t.userId, name: artistName(t.userId), tracks: 0, wins: 0, votes: 0, plays: 0 });
    s.tracks++; s.wins += t.wins; s.votes += t.votes; s.plays += t.plays;
  }
  return Object.values(m).map((s) => ({ ...s, score: s.wins * 10 + s.votes })).sort((x, y) => y.score - x.score);
}

module.exports = { artistName, view, active, last, create, finish, tick, rotate, artists };
