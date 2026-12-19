const express = require('express');
const { InputFile } = require('grammy');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const cfg = require('./config');
const db = require('./db');
const battle = require('./battle');
const { bot, isMember, links, onBattleEvent, startBroadcast, notify, announceTrack } = require('./bot');
const D = db.data;

const GENRES = ['Rap', 'Chant', 'Freestyle', 'Slam', 'Autre'];
const EXT = ['.mp3', '.m4a', '.aac', '.ogg', '.wav'];
const IMG = ['.jpg', '.jpeg', '.png', '.webp'];
const emit = (ev) => onBattleEvent(ev).catch((e) => console.error('[annonce]', e));

/* Vérifie la signature Telegram (initData) */
function verify(initData) {
  const p = new URLSearchParams(initData);
  const hash = p.get('hash');
  if (!hash) return null;
  p.delete('hash');
  const str = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(cfg.token).digest();
  const calc = crypto.createHmac('sha256', secret).update(str).digest('hex');
  if (calc.length !== hash.length || !crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash))) return null;
  if (Date.now() / 1000 - Number(p.get('auth_date')) > 86400) return null;
  try { return JSON.parse(p.get('user')); } catch { return null; }
}

const auth = (req, res, next) => {
  const from = verify(req.get('x-init-data') || '');
  if (!from) return res.status(401).json({ error: 'Ouvre Punchline depuis Telegram.' });
  const u = db.touch(from);
  if (u.banned) return res.status(403).json({ error: 'Ton accès est suspendu.' });
  req.u = u;
  req.owner = u.id === cfg.ownerId;
  next();
};
const gate = async (req, res, next) => {
  if (await isMember(req.u.id)) return next();
  res.status(403).json({ error: 'Rejoins le canal et le groupe pour continuer.', gate: false });
};
const own = (req, res, next) => (req.owner ? next() : res.status(403).json({ error: 'Réservé au créateur.' }));
const h = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => { console.error(e); res.status(500).json({ error: 'Erreur serveur.' }); });
const fail = (res, code, error) => res.status(code).json({ error });

const pub = (u) => pu(u);

function bview(b, uid) {
  const my = (D.votes[`${b.id}:${uid}`] || {}).pick || null;
  const ta = D.tracks[b.a], tb = D.tracks[b.b];
  const show = b.ended || my;
  return {
    id: b.id, end: b.end, ended: b.ended, winner: b.winner, my,
    mine: ta.userId === uid || tb.userId === uid,
    a: battle.view(ta), b: battle.view(tb),
    va: show ? b.va : null, vb: show ? b.vb : null,
  };
}

function stats() {
  const us = Object.values(D.users), now = Date.now(), today = db.day();
  const tracks = Object.values(D.tracks).filter((t) => !t.deleted);
  const votes = Object.values(D.votes);
  const days = [...Array(7)].map((_, i) => db.day(now - (6 - i) * 864e5));
  return {
    users: us.length,
    newToday: us.filter((u) => db.day(u.joined) === today).length,
    active24h: us.filter((u) => now - u.last < 864e5).length,
    banned: us.filter((u) => u.banned).length,
    artists: new Set(tracks.map((t) => t.userId)).size,
    tracks: tracks.length,
    plays: tracks.reduce((s, t) => s + t.plays, 0),
    battles: Object.keys(D.battles).length,
    votes: votes.length,
    activeBattle: !!battle.active(),
    daily: days.map((d) => ({ day: d.slice(5), users: us.filter((u) => db.day(u.joined) === d).length, votes: votes.filter((v) => db.day(v.t) === d).length })),
    topArtists: battle.artists().slice(0, 5),
    recentUsers: [...us].sort((a, b) => b.joined - a.joined).slice(0, 15).map((u) => ({ id: u.id, name: pu(u).name, username: u.username, banned: u.banned })),
    recentTracks: [...tracks].sort((a, b) => b.id - a.id).slice(0, 10).map(battle.view),
  };
}

const upload = multer({
  storage: multer.diskStorage({
    destination: db.UPLOADS,
    filename: (req, f, cb) => cb(null, crypto.randomBytes(12).toString('hex') + path.extname(f.originalname).toLowerCase()),
  }),
  limits: { fileSize: cfg.maxMb * 1024 * 1024, files: 2 },
  fileFilter: (req, f, cb) => (f.fieldname !== 'cover' || IMG.includes(path.extname(f.originalname).toLowerCase()) ? cb(null, true) : cb(new Error('Pochette : jpg, png ou webp.'))),
});

const pu = (u) => ({
  id: u.id, name: db.clean(u.stage) || db.clean(u.name) || u.username || 'Membre', real: db.clean(u.name) || u.username || 'Membre', stage: db.clean(u.stage), username: u.username || '', photo: u.photo || '', bio: db.clean(u.bio),
  online: Date.now() - (u.last || 0) < 300000, last: u.last || 0, artist: Object.values(D.tracks).some((t) => t.userId === u.id && !t.deleted),
});
const tog = (m, k) => (m[k] ? (delete m[k], false) : ((m[k] = Date.now()), true));
const mineIds = (m, uid) => Object.keys(m).filter((k) => k.startsWith(uid + ':')).map((k) => +k.split(':')[1]);
const followers = (id) => Object.keys(D.follows).filter((k) => k.endsWith(':' + id)).length;
const card = (u) => { const s = battle.artists().find((a) => a.id === u.id) || {}; return { ...pu(u), tracks: s.tracks || 0, wins: s.wins || 0, votes: s.votes || 0, followers: followers(u.id) }; };
const ck = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);

const live = (t) => t && !t.deleted;
const pushN = (uid, n) => {
  const u = D.users[uid];
  if (!u || !db.pref(u, 'activity')) return;
  const l = (D.notifs[uid] = D.notifs[uid] || []);
  l.push({ ...n, t: Date.now() });
  if (l.length > 40) l.shift();
  if (db.pref(u, 'tg') && Date.now() - (u.last || 0) > 120000) notify(uid, n.text, '');
};
const prefsOf = (u) => ({ tracks: db.pref(u, 'tracks'), activity: db.pref(u, 'activity'), dm: db.pref(u, 'dm'), tg: db.pref(u, 'tg') });
const unreadTotal = (me) => Object.entries(D.msgs).reduce((n, [k, ms]) => {
  const p = k.split(':'); if (!p.includes(String(me))) return n;
  const o = +p.find((x) => +x !== me); if (D.blocks[`${me}:${o}`]) return n;
  const rd = D.reads[`${me}:${o}`] || 0;
  return n + ms.filter((m) => m.from !== me && m.t > rd).length;
}, 0);
const notifList = (u) => {
  const own = (D.notifs[u.id] || []).map((n) => ({ ...n, track: n.tid && live(D.tracks[n.tid]) ? battle.view(D.tracks[n.tid]) : undefined }));
  const feed = D.feed.filter((f) => f.uid !== u.id && live(D.tracks[f.tid])).map((f) => ({ type: 'track', t: f.t, tid: f.tid, text: `🎵 ${battle.artistName(f.uid)} a publié « ${D.tracks[f.tid].title} »`, track: battle.view(D.tracks[f.tid]) }));
  return [...own, ...feed].sort((a, b) => b.t - a.t).slice(0, 40);
};

/* Les fichiers audio/pochettes sont aussi copiés dans Telegram, pour survivre aux redéploiements */
async function storeTrackFiles(t, audioPath, coverPath) {
  if (!bot || !bot.api) return;
  try {
    const m = await bot.api.sendDocument(cfg.storageChat, new InputFile(audioPath, t.file), { caption: `🎵 ${t.title} #${t.id}`, disable_notification: true });
    t.fid = m.document.file_id;
    if (coverPath) { const c = await bot.api.sendDocument(cfg.storageChat, new InputFile(coverPath, t.cover), { caption: `🖼 #${t.id}`, disable_notification: true }); t.cid = c.document.file_id; }
    db.save();
  } catch (e) { console.warn('[stockage]', e.description || e.message); }
}
/* Détecte le vrai format audio grâce aux premiers octets (les fichiers sans extension sont acceptés) */
function sniff(fp) {
  const b = Buffer.alloc(16), fd = fs.openSync(fp, 'r');
  fs.readSync(fd, b, 0, 16, 0); fs.closeSync(fd);
  const s = b.toString('latin1');
  if (s.startsWith('ID3')) return '.mp3';
  if (b[0] === 0xFF && (b[1] & 0xE0) === 0xE0) return (b[1] & 0x06) === 0 ? '.aac' : '.mp3';
  if (s.slice(4, 8) === 'ftyp') return '.m4a';
  if (s.startsWith('OggS')) return '.ogg';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WAVE') return '.wav';
  if (s.startsWith('fLaC')) return '.flac';
  if (b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3) return '.webm';
  return null;
}
const pendingMedia = new Map();
async function restoreMedia(req, res, next) {
  const name = path.basename(req.path), fp = path.join(db.UPLOADS, name);
  if (fs.existsSync(fp)) return next();
  const t = Object.values(D.tracks).find((x) => x.file === name || x.cover === name);
  const fid = t && (t.file === name ? t.fid : t.cid);
  if (!fid || !bot || !bot.api) return next();
  try {
    let p = pendingMedia.get(name);
    if (!p) {
      p = (async () => {
        const f = await bot.api.getFile(fid);
        const r = await fetch(`https://api.telegram.org/file/bot${cfg.token}/${f.file_path}`);
        if (!r.ok) throw new Error('téléchargement impossible');
        fs.writeFileSync(fp, Buffer.from(await r.arrayBuffer()));
      })().finally(() => pendingMedia.delete(name));
      pendingMedia.set(name, p);
    }
    await p;
  } catch (e) { console.warn('[media]', e.message); }
  next();
}

const playSeen = new Map();

function createApp() {
  const root = express();
  root.set('trust proxy', 1);
  root.disable('x-powered-by');
  const app = express.Router();
  app.use(express.json({ limit: '20kb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use('/media', restoreMedia);
  app.use('/media', express.static(db.UPLOADS, { maxAge: '7d', index: false }));
  app.get('/health', (req, res) => res.json({ ok: true }));

  app.get('/api/me', auth, h(async (req, res) => {
    res.json({ me: pub(req.u), likes: mineIds(D.likes, req.u.id), favs: mineIds(D.favs, req.u.id), following: mineIds(D.follows, req.u.id), botName: (bot && bot.botInfo && bot.botInfo.username) || '', unread: notifList(req.u).filter((n) => n.t > (req.u.seen || 0)).length, prefs: prefsOf(req.u), unreadChats: unreadTotal(req.u.id), owner: req.owner, gate: { ok: await isMember(req.u.id), ...links() }, genres: GENRES, maxMb: cfg.maxMb, contact: cfg.ownerLink, ownerName: cfg.ownerName });
  }));

  app.get('/api/battle', auth, gate, h(async (req, res) => {
    const a = battle.active(), l = battle.last();
    res.json({ battle: a ? bview(a, req.u.id) : null, last: l ? bview(l, req.u.id) : null });
  }));

  app.post('/api/vote', auth, gate, h(async (req, res) => {
    const b = D.battles[req.body.battleId];
    const pick = req.body.pick;
    if (!b || b.ended || Date.now() >= b.end) return fail(res, 400, 'Cette battle est terminée.');
    if (pick !== 'a' && pick !== 'b') return fail(res, 400, 'Choix invalide.');
    if (D.tracks[b.a].userId === req.u.id || D.tracks[b.b].userId === req.u.id) return fail(res, 403, 'Tu ne peux pas voter dans ta propre battle.');
    const key = `${b.id}:${req.u.id}`;
    if (D.votes[key]) return fail(res, 409, 'Tu as déjà voté.');
    D.votes[key] = { pick, t: Date.now() };
    b['v' + pick]++;
    db.save();
    res.json({ battle: bview(b, req.u.id) });
  }));

  app.get('/api/top', auth, gate, h(async (req, res) => {
    const tracks = Object.values(D.tracks).filter((t) => !t.deleted);
    const sounds = [...tracks].sort((x, y) => (y.votes + y.wins * 10) - (x.votes + x.wins * 10) || y.plays - x.plays).slice(0, 20).map(battle.view);
    const recent = [...tracks].sort((x, y) => y.id - x.id).slice(0, 30).map(battle.view);
    res.json({ artists: battle.artists().slice(0, 20), sounds, recent });
  }));

  app.post('/api/play/:id', auth, gate, h(async (req, res) => {
    const t = D.tracks[req.params.id];
    const key = `${req.u.id}:${req.params.id}`;
    if (t && !t.deleted && Date.now() - (playSeen.get(key) || 0) > 600000) { playSeen.set(key, Date.now()); t.plays++; db.save(); }
    res.json({ ok: true });
  }));

  app.get('/api/mine', auth, gate, h(async (req, res) => {
    const tracks = Object.values(D.tracks).filter((t) => t.userId === req.u.id && !t.deleted).sort((a, b) => b.id - a.id).map(battle.view);
    const s = battle.artists().find((a) => a.id === req.u.id);
    res.json({ tracks, stats: { tracks: tracks.length, plays: s ? s.plays : 0, votes: s ? s.votes : 0, wins: s ? s.wins : 0 } });
  }));

  app.post('/api/upload', auth, gate, (req, res) => {
    upload.fields([{ name: 'audio', maxCount: 1 }, { name: 'cover', maxCount: 1 }])(req, res, (err) => {
      req.file = ((req.files || {}).audio || [])[0];
      const cv = ((req.files || {}).cover || [])[0];
      const rm = () => [req.file, cv].forEach((f) => f && fs.unlink(f.path, () => {}));
      try {
        if (err) return fail(res, 400, err.code === 'LIMIT_FILE_SIZE' ? `Fichier trop lourd (max ${cfg.maxMb} Mo).` : err.message);
        if (!req.file) { rm(); return fail(res, 400, 'Choisis un fichier audio.'); }
        const aext = sniff(req.file.path);
        if (!aext) { rm(); return fail(res, 400, 'Format audio non reconnu (mp3, m4a, aac, ogg, wav, flac ou webm).'); }
        if (path.extname(req.file.filename).toLowerCase() !== aext) {
          const nf = path.basename(req.file.filename, path.extname(req.file.filename)) + aext;
          fs.renameSync(req.file.path, path.join(db.UPLOADS, nf));
          req.file.filename = nf; req.file.path = path.join(db.UPLOADS, nf);
        }
        if (cv && cv.size > 3 * 1024 * 1024) { rm(); return fail(res, 400, 'Pochette trop lourde (3 Mo max).'); }
        const title = db.clean(req.body.title).slice(0, 60);
        const stage = db.clean(req.body.stage).slice(0, 30);
        const genre = GENRES.includes(req.body.genre) ? req.body.genre : 'Autre';
        if (!title) { rm(); return fail(res, 400, 'Ajoute un titre.'); }
        if (req.body.accept !== 'true') { rm(); return fail(res, 400, 'Accepte les règles pour publier.'); }
        const today = db.day();
        const n = Object.values(D.tracks).filter((t) => t.userId === req.u.id && db.day(t.created) === today).length;
        if (n >= cfg.maxUploadsPerDay) { rm(); return fail(res, 429, `Limite atteinte : ${cfg.maxUploadsPerDay} morceaux par jour.`); }
        if (stage) req.u.stage = stage;
        const id = ++D.seq.track;
        D.tracks[id] = { id, userId: req.u.id, title, genre, file: req.file.filename, cover: cv ? cv.filename : null, dur: Math.round(Number(req.body.dur)) > 0 && Math.round(Number(req.body.dur)) < 7200 ? Math.round(Number(req.body.dur)) : 0, likes: 0, created: Date.now(), plays: 0, votes: 0, wins: 0, battles: 0, deleted: false };
        db.save();
        D.feed.push({ t: Date.now(), uid: req.u.id, tid: id });
        if (D.feed.length > 40) D.feed.shift();
        announceTrack(D.tracks[id]);
        storeTrackFiles(D.tracks[id], req.file.path, cv && cv.path);
        res.json({ ok: true, track: battle.view(D.tracks[id]) });
      } catch (e) { rm(); console.error(e); fail(res, 500, 'Erreur serveur.'); }
    });
  });

  app.delete('/api/track/:id', auth, gate, h(async (req, res) => {
    const t = D.tracks[req.params.id];
    if (!t || t.deleted) return fail(res, 404, 'Morceau introuvable.');
    if (t.userId !== req.u.id && !req.owner) return fail(res, 403, 'Action non autorisée.');
    const a = battle.active();
    if (a && (a.a === t.id || a.b === t.id)) { a.ended = true; a.cancelled = true; }
    t.deleted = true;
    fs.unlink(path.join(db.UPLOADS, t.file), () => {});
    if (t.cover) fs.unlink(path.join(db.UPLOADS, t.cover), () => {});
    db.save();
    res.json({ ok: true });
  }));

  /* ----- Espace créateur ----- */
  app.get('/api/admin/stats', auth, own, h(async (req, res) => res.json(stats())));

  app.post('/api/admin/broadcast', auth, own, h(async (req, res) => {
    const text = String(req.body.text || '').trim();
    if (!text || text.length > 3500) return fail(res, 400, 'Message vide ou trop long (3500 caractères max).');
    const r = startBroadcast(text);
    if (r.error) return fail(res, 409, r.error);
    res.json(r);
  }));

  app.post('/api/admin/ban', auth, own, h(async (req, res) => {
    const u = D.users[req.body.id];
    if (!u) return fail(res, 404, 'Utilisateur introuvable.');
    if (u.id === cfg.ownerId) return fail(res, 400, 'Tu ne peux pas te bannir toi-même.');
    u.banned = !!req.body.ban;
    db.save();
    res.json({ ok: true });
  }));

  app.post('/api/admin/battle', auth, own, h(async (req, res) => {
    const n = battle.rotate(emit);
    if (!n) return fail(res, 400, 'Il faut au moins 2 morceaux de 2 artistes différents.');
    res.json({ ok: true });
  }));


  /* ----- Social : accueil, profils, likes, favoris, commentaires, chat ----- */
  const V = battle.view;
  app.get('/api/home', auth, gate, h(async (req, res) => {
    const tr = Object.values(D.tracks).filter((t) => !t.deleted);
    const sc = (t) => (t.likes || 0) * 3 + t.plays + t.votes * 2;
    res.json({
      featured: [...tr].sort((a, b) => (b.likes || 0) - (a.likes || 0) || b.plays - a.plays).slice(0, 3).map(V),
      trending: [...tr].sort((a, b) => sc(b) - sc(a)).slice(0, 10).map(V),
      recent: [...tr].sort((a, b) => b.id - a.id).slice(0, 20).map(V),
      artists: battle.artists().slice(0, 10).map((a) => pu(D.users[a.id])),
    });
  }));
  app.get('/api/artists', auth, gate, h(async (req, res) => res.json({ artists: battle.artists().slice(0, 60).map((a) => card(D.users[a.id])) })));
  app.get('/api/artist/:id', auth, gate, h(async (req, res) => {
    const u = D.users[req.params.id];
    if (!u || u.banned) return fail(res, 404, 'Profil introuvable.');
    res.json({ user: card(u), tracks: Object.values(D.tracks).filter((t) => t.userId === u.id && !t.deleted).sort((a, b) => b.id - a.id).map(V) });
  }));
  app.post('/api/like/:id', auth, gate, h(async (req, res) => {
    const t = D.tracks[req.params.id];
    if (!live(t)) return fail(res, 404, 'Morceau introuvable.');
    const on = tog(D.likes, `${req.u.id}:${t.id}`);
    t.likes = Math.max(0, (t.likes || 0) + (on ? 1 : -1));
    if (on && t.userId !== req.u.id) pushN(t.userId, { type: 'like', tid: t.id, text: `♥ ${pu(req.u).name} a aimé « ${t.title} »` });
    db.save();
    res.json({ on, likes: t.likes });
  }));
  app.post('/api/fav/:id', auth, gate, h(async (req, res) => {
    if (!live(D.tracks[req.params.id])) return fail(res, 404, 'Morceau introuvable.');
    const on = tog(D.favs, `${req.u.id}:${req.params.id}`);
    db.save();
    res.json({ on });
  }));
  app.get('/api/favs', auth, gate, h(async (req, res) => res.json({ tracks: mineIds(D.favs, req.u.id).map((i) => D.tracks[i]).filter(live).map(V) })));
  app.post('/api/follow/:id', auth, gate, h(async (req, res) => {
    const u = D.users[req.params.id];
    if (!u || u.id === req.u.id) return fail(res, 400, 'Action impossible.');
    const on = tog(D.follows, `${req.u.id}:${u.id}`);
    if (on) pushN(u.id, { type: 'follow', text: `➕ ${pu(req.u).name} s'est abonné à toi` });
    db.save();
    res.json({ on, followers: followers(u.id) });
  }));
  app.get('/api/comments/:id', auth, gate, h(async (req, res) => {
    res.json({ comments: (D.comments[req.params.id] || []).slice(-100).map((c) => ({ ...c, user: D.users[c.uid] ? pu(D.users[c.uid]) : { id: c.uid, name: 'Membre' } })) });
  }));
  app.post('/api/comments/:id', auth, gate, h(async (req, res) => {
    const text = db.clean(req.body.text).slice(0, 300);
    if (!live(D.tracks[req.params.id])) return fail(res, 404, 'Morceau introuvable.');
    if (!text) return fail(res, 400, 'Commentaire vide.');
    const tk = D.tracks[req.params.id];
    if (tk.userId !== req.u.id) pushN(tk.userId, { type: 'comment', tid: tk.id, text: `💬 ${pu(req.u).name} a commenté « ${tk.title} »` });
    (D.comments[req.params.id] = D.comments[req.params.id] || []).push({ id: crypto.randomBytes(4).toString('hex'), uid: req.u.id, text, t: Date.now() });
    db.save();
    res.json({ ok: true });
  }));
  app.delete('/api/comments/:id/:cid', auth, gate, h(async (req, res) => {
    const list = D.comments[req.params.id] || [];
    const c = list.find((x) => x.id === req.params.cid);
    if (!c) return fail(res, 404, 'Commentaire introuvable.');
    if (c.uid !== req.u.id && !req.owner) return fail(res, 403, 'Action non autorisée.');
    D.comments[req.params.id] = list.filter((x) => x !== c);
    db.save();
    res.json({ ok: true });
  }));
  app.get('/api/search', auth, gate, h(async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase().slice(0, 40);
    if (!q) return res.json({ tracks: [], users: [] });
    const tracks = Object.values(D.tracks).filter((t) => !t.deleted && `${t.title} ${t.genre} ${battle.artistName(t.userId)}`.toLowerCase().includes(q)).slice(0, 15).map(V);
    const users = Object.values(D.users).filter((u) => !u.banned && u.id !== req.u.id && !isBlocked(req.u.id, u.id) && `${u.stage || ''} ${u.name} ${u.username}`.toLowerCase().includes(q.replace(/^@/, ''))).slice(0, 15).map(pu);
    res.json({ tracks, users });
  }));
  app.post('/api/profile', auth, gate, h(async (req, res) => {
    req.u.stage = db.clean(req.body.stage).slice(0, 30);
    req.u.bio = db.clean(req.body.bio).slice(0, 160);
    db.save();
    res.json({ me: pu(req.u) });
  }));
  const isBlocked = (a, b) => !!(D.blocks[`${a}:${b}`] || D.blocks[`${b}:${a}`]);
  const msgView = (m) => ({ from: m.from, t: m.t, type: m.type || 'text', text: m.text || '', track: m.tid && live(D.tracks[m.tid]) ? V(D.tracks[m.tid]) : undefined });
  app.get('/api/chats', auth, gate, h(async (req, res) => {
    const me = req.u.id, now = Date.now();
    const chats = Object.entries(D.msgs).filter(([k]) => k.split(':').includes(String(me))).map(([k, ms]) => {
      const o = +k.split(':').find((x) => +x !== me), u = D.users[o], l = ms[ms.length - 1], rd = D.reads[`${me}:${o}`] || 0;
      return u && { user: pu(u), last: l.type === 'track' ? '🎵 Morceau partagé' : l.text.slice(0, 80), t: l.t, mine: l.from === me, unread: ms.filter((m) => m.from !== me && m.t > rd).length, blocked: !!D.blocks[`${me}:${o}`] };
    }).filter(Boolean).sort((a, b) => b.t - a.t);
    const active = Object.values(D.users).filter((u) => u.id !== me && !u.banned && !isBlocked(me, u.id) && now - u.last < 900000).sort((a, b) => b.last - a.last).slice(0, 12).map(pu);
    res.json({ chats, active });
  }));
  app.get('/api/chat/:uid', auth, gate, h(async (req, res) => {
    const o = D.users[req.params.uid];
    if (!o) return fail(res, 404, 'Utilisateur introuvable.');
    const me = req.u.id, ms = D.msgs[ck(me, o.id)] || [];
    D.reads[`${me}:${o.id}`] = Date.now();
    db.save();
    res.json({
      user: pu(o), msgs: ms.slice(-150).map(msgView), blocked: !!D.blocks[`${me}:${o.id}`], otherRead: D.reads[`${o.id}:${me}`] || 0,
      stats: { messages: ms.length, tracks: Object.values(D.tracks).filter((t) => t.userId === o.id && !t.deleted).length },
      shared: ms.filter((m) => m.type === 'track' && live(D.tracks[m.tid])).map((m) => V(D.tracks[m.tid])),
    });
  }));
  app.post('/api/chat/:uid', auth, gate, h(async (req, res) => {
    const o = D.users[req.params.uid], me = req.u.id;
    const text = db.clean(req.body.text).slice(0, 500), tid = Number(req.body.tid) || 0;
    if (!o || o.id === me || o.banned) return fail(res, 400, 'Destinataire invalide.');
    if (isBlocked(me, o.id)) return fail(res, 403, 'Tu ne peux pas écrire à cette personne.');
    let msg;
    if (tid) { if (!live(D.tracks[tid])) return fail(res, 404, 'Morceau introuvable.'); msg = { from: me, type: 'track', tid, text: '', t: Date.now() }; }
    else { if (!text) return fail(res, 400, 'Message vide.'); msg = { from: me, type: 'text', text, t: Date.now() }; }
    const k = ck(me, o.id);
    (D.msgs[k] = D.msgs[k] || []).push(msg);
    if (D.msgs[k].length > 300) D.msgs[k].shift();
    D.reads[`${me}:${o.id}`] = Date.now();
    db.save();
    if (db.pref(o, 'dm') && Date.now() - (o.last || 0) > 120000) notify(o.id, `💬 ${pu(req.u).name} ${tid ? "t'a partagé un morceau" : "t'a écrit"} sur Punchline :\n\n${tid ? '« ' + D.tracks[tid].title + ' »' : text.slice(0, 200)}`);
    res.json({ ok: true });
  }));
  app.post('/api/block/:id', auth, gate, h(async (req, res) => {
    const u = D.users[req.params.id];
    if (!u || u.id === req.u.id) return fail(res, 400, 'Action impossible.');
    const on = tog(D.blocks, `${req.u.id}:${u.id}`);
    db.save();
    res.json({ on });
  }));

  /* ----- Notifications, réglages, fiche morceau ----- */
  app.get('/api/notifs', auth, gate, h(async (req, res) => {
    const items = notifList(req.u), seen = req.u.seen || 0;
    res.json({ items, unread: items.filter((n) => n.t > seen).length });
  }));
  app.post('/api/notifs/seen', auth, h(async (req, res) => { req.u.seen = Date.now(); db.save(); res.json({ ok: true }); }));
  app.post('/api/settings', auth, h(async (req, res) => {
    const p = (req.u.pref = req.u.pref || {});
    for (const k of ['tracks', 'activity', 'dm', 'tg']) if (typeof req.body[k] === 'boolean') p[k] = req.body[k];
    db.save();
    res.json({ prefs: prefsOf(req.u) });
  }));
  app.post('/api/notifs/test', auth, gate, h(async (req, res) => {
    const ok = await Promise.resolve(notify(req.u.id, '✅ Test réussi : tu recevras tes notifications Punchline ici.', ''));
    res.json({ ok: ok !== false });
  }));
  app.get('/api/counts', auth, h(async (req, res) => res.json({ notifs: notifList(req.u).filter((n) => n.t > (req.u.seen || 0)).length, chats: unreadTotal(req.u.id) })));
  app.get('/api/track/:id', auth, gate, h(async (req, res) => {
    const t = D.tracks[req.params.id];
    if (!t || t.deleted) return fail(res, 404, 'Morceau introuvable.');
    res.json({ track: V(t) });
  }));

  app.use('/api', (req, res) => fail(res, 404, 'Route inconnue.'));
  app.use((err, req, res, next) => fail(res, 400, 'Requête invalide.'));
  root.use('/', app);
  if (cfg.basePath) root.use(cfg.basePath, app); // proxy qui ne retire pas le préfixe (ex. /m/punchline)
  return root;
}

module.exports = { createApp, emit, verify };
