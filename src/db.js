const fs = require('fs');
const path = require('path');

const DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const UPLOADS = path.join(DIR, 'uploads');
const FILE = path.join(DIR, 'db.json');
fs.mkdirSync(UPLOADS, { recursive: true });

const data = { users: {}, tracks: {}, battles: {}, votes: {}, likes: {}, favs: {}, follows: {}, comments: {}, msgs: {}, reads: {}, notifs: {}, feed: [], groups: {}, blocks: {}, seq: { track: 0, battle: 0 } };
try { Object.assign(data, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch { /* première exécution */ }

let timer = null;
function flush() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, FILE);
}
function save() {
  if (timer) return;
  timer = setTimeout(() => { timer = null; try { flush(); } catch (e) { console.error('Sauvegarde échouée', e); } }, 500);
}
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { try { flush(); } catch {} process.exit(0); });
}

const day = (ts) => new Date(ts || Date.now()).toISOString().slice(0, 10);

/* Ne garde que les caractères que tous les téléphones savent afficher (sinon : carrés vides) */
const OK = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Thai}\p{N}\p{Zs}\p{Emoji}\p{Emoji_Component}\u0021-\u002F\u003A-\u0040\u005B-\u0060\u007B-\u007E\u00A1-\u00BF\u00D7\u00F7\u20AC\u2010-\u2027\u2030-\u205E\u3001-\u303F]/u;
const clean = (s) => [...String(s || '').normalize('NFKC')].filter((c) => OK.test(c)).join('').replace(/\s+/g, ' ').trim();
const pref = (u, k) => (u && u.pref && u.pref[k] !== undefined ? !!u.pref[k] : !(k === 'tracks' && u && u.notif === false));

function touch(from) {
  let name = clean([from.first_name, from.last_name].filter(Boolean).join(' '));
  if (!/[\p{L}\p{N}]/u.test(name)) name = from.username || 'Anonyme';
  let u = data.users[from.id];
  if (!u) u = data.users[from.id] = { id: from.id, joined: Date.now(), banned: false, stage: '' };
  u.name = name;
  u.username = from.username || '';
  u.photo = from.photo_url || u.photo || '';
  u.last = Date.now();
  u.blocked = false;
  save();
  return u;
}

module.exports = { data, save, flush, day, touch, clean, pref, UPLOADS };
