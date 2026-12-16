const { Bot, InlineKeyboard, InputFile } = require('grammy');
const cfg = require('./config');
const db = require('./db');
const battle = require('./battle');
const D = db.data;

const bot = new Bot(cfg.token);
const esc = (s = '') => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const timeLeft = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
const links = () => ({ channel: cfg.channelLink, group: cfg.groupLink });
const appKb = (label = '🎤 Ouvrir Punchline', q = '') => new InlineKeyboard().webApp(label, cfg.webappUrl + q);

/* ---------- Adhésion obligatoire (canal + groupe) ---------- */
const okCache = new Map();
async function isMember(uid) {
  if (uid === cfg.ownerId) return true;
  const c = okCache.get(uid);
  if (c && Date.now() - c < 60000) return true;
  for (const chat of [cfg.channel, cfg.group].filter(Boolean)) {
    try {
      const m = await bot.api.getChatMember(chat, uid);
      if (m.status === 'left' || m.status === 'kicked' || (m.status === 'restricted' && m.is_member === false)) return false;
    } catch (e) {
      console.error(`[gate] getChatMember(${chat}) a échoué : ${e.description || e.message} (le bot est-il admin ?)`);
      return false;
    }
  }
  okCache.set(uid, Date.now());
  return true;
}

function joinKb() {
  const kb = new InlineKeyboard();
  if (cfg.channelLink) kb.url('📢 Rejoindre le canal', cfg.channelLink).row();
  if (cfg.groupLink) kb.url('💬 Rejoindre le groupe', cfg.groupLink).row();
  return kb.text("✅ J'ai rejoint", 'recheck');
}
const sendJoin = (ctx) => ctx.reply(
  '🔒 <b>Accès réservé</b>\n\nPour utiliser Punchline, rejoins notre canal et notre groupe, puis appuie sur « J\'ai rejoint ».',
  { parse_mode: 'HTML', reply_markup: joinKb() },
);

/* ---------- Textes ---------- */
const RULES = `📜 <b>Règles de Punchline</b>

1. Publie uniquement tes propres créations.
2. Aucun contenu haineux, violent ou illégal.
3. Pas de triche : faux comptes et votes achetés sont interdits.
4. Un morceau non conforme est supprimé, le compte peut être banni.

Support : <a href="${cfg.ownerLink}">${cfg.ownerName}</a>`;

function battleText() {
  const b = battle.active();
  if (!b) return '⚔️ Aucune battle en cours pour le moment.\nPublie un morceau pour lancer la prochaine !';
  const ta = D.tracks[b.a], tb = D.tracks[b.b];
  return `⚔️ <b>Battle en cours</b>\n\n🔴 ${esc(battle.artistName(ta.userId))} : « ${esc(ta.title)} »\n🔵 ${esc(battle.artistName(tb.userId))} : « ${esc(tb.title)} »\n\n⏳ Fin dans ${timeLeft(b.end - Date.now())}`;
}
function topText() {
  const list = battle.artists().slice(0, 10);
  if (!list.length) return '🏆 Le classement est vide : sois le premier à publier !';
  const medals = ['🥇', '🥈', '🥉'];
  return '🏆 <b>Top artistes</b>\n\n' + list.map((a, i) => `${medals[i] || `${i + 1}.`} ${esc(a.name)} : ${a.wins} victoire(s), ${a.votes} vote(s)`).join('\n');
}
function profileText(uid) {
  const u = D.users[uid];
  const s = battle.artists().find((a) => a.id === uid);
  return `👤 <b>${esc(battle.artistName(uid))}</b>\n\n🎵 Morceaux : ${s ? s.tracks : 0}\n▶️ Écoutes : ${s ? s.plays : 0}\n🗳 Votes reçus : ${s ? s.votes : 0}\n🏆 Victoires : ${s ? s.wins : 0}`;
}

const reply = (ctx, text, kb) => ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb || appKb(), link_preview_options: { is_disabled: true } });

function sendStart(ctx) {
  const kb = appKb().row().text('⚔️ Battle', 'battle').text('🏆 Classement', 'top').row().text('📜 Règles', 'rules');
  return reply(ctx, `✨🌸 <b>PUNCHLINE</b> 🌸✨\n<i>パンチライン</i>\n\n🎤 Bienvenue dans l'arène, <b>${esc(ctx.from.first_name)}</b> !\n\nIci, les talents s'affrontent : rap, chant, freestyle.\n\n⚔️ <b>Affronte</b> d'autres artistes en battle\n🗳 <b>Vote</b> pour tes favoris\n🏆 <b>Grimpe</b> au classement\n\nAppuie sur le bouton pour entrer 👇`, kb);
}

/* ---------- Groupes où le bot est présent (pour les annonces) ---------- */
bot.on('my_chat_member', (ctx) => {
  const c = ctx.chat;
  if (c.type !== 'group' && c.type !== 'supergroup') return;
  const st = ctx.myChatMember.new_chat_member.status;
  if (st === 'member' || st === 'administrator') D.groups[c.id] = { title: c.title };
  else delete D.groups[c.id];
  db.save();
});

/* ---------- Middleware : inscription, bannissement, adhésion ---------- */
bot.use(async (ctx, next) => {
  if (ctx.chat?.type !== 'private' || !ctx.from) return;
  const u = db.touch(ctx.from);
  if (u.banned) return ctx.reply('🚫 Ton accès à Punchline est suspendu.');
  if (ctx.callbackQuery?.data === 'recheck') return next();
  if (!(await isMember(ctx.from.id))) return sendJoin(ctx);
  return next();
});

bot.command('start', (ctx) => {
  const m = /^t(\d+)$/.exec(ctx.match || '');
  const t = m && D.tracks[m[1]];
  if (t && !t.deleted) return reply(ctx, `🎵 « ${esc(t.title)} » de <b>${esc(battle.artistName(t.userId))}</b>`, appKb('▶️ Écouter', `?track=${t.id}`));
  return sendStart(ctx);
});
bot.command('battle', (ctx) => reply(ctx, battleText()));
bot.command('classement', (ctx) => reply(ctx, topText()));
bot.command('profil', (ctx) => reply(ctx, profileText(ctx.from.id)));
bot.command('regles', (ctx) => reply(ctx, RULES));
bot.command('admin', (ctx) => {
  if (ctx.from.id !== cfg.ownerId) return;
  return reply(ctx, '🛡 <b>Panneau créateur</b>', appKb('🛡 Ouvrir le panneau', '?tab=admin'));
});

bot.callbackQuery('recheck', async (ctx) => {
  if (await isMember(ctx.from.id)) {
    await ctx.answerCallbackQuery({ text: 'Bienvenue ! 🎉' });
    return sendStart(ctx);
  }
  return ctx.answerCallbackQuery({ text: "Tu n'as pas encore tout rejoint.", show_alert: true });
});
bot.callbackQuery('battle', async (ctx) => { await ctx.answerCallbackQuery(); return reply(ctx, battleText()); });
bot.callbackQuery('top', async (ctx) => { await ctx.answerCallbackQuery(); return reply(ctx, topText()); });
bot.callbackQuery('rules', async (ctx) => { await ctx.answerCallbackQuery(); return reply(ctx, RULES); });
async function sendBackup() {
  try {
    await bot.api.sendDocument(cfg.ownerId, new InputFile(Buffer.from(JSON.stringify(D)), `punchline-backup-${db.day()}.json`), {
      caption: `💾 Sauvegarde Punchline : ${Object.keys(D.users).length} membres, ${Object.keys(D.tracks).length} morceaux.\nPour restaurer : renvoie ce fichier avec la légende /restore`, disable_notification: true,
    });
    return true;
  } catch (e) { console.warn('[sauvegarde]', e.description || e.message); return false; }
}
bot.command('backup', async (ctx) => { if (ctx.from.id === cfg.ownerId) await ctx.reply((await sendBackup()) ? '✅ Sauvegarde envoyée ci-dessus.' : '❌ Échec de la sauvegarde.'); });
bot.on('message:document', async (ctx, next) => {
  if (ctx.from.id !== cfg.ownerId || !(ctx.msg.caption || '').startsWith('/restore')) return next();
  try {
    const f = await ctx.getFile();
    const obj = JSON.parse(await (await fetch(`https://api.telegram.org/file/bot${cfg.token}/${f.file_path}`)).text());
    if (!obj.users || !obj.tracks) throw new Error('fichier invalide');
    db.restore(obj);
    await ctx.reply(`✅ Base restaurée : ${Object.keys(D.users).length} membres, ${Object.keys(D.tracks).length} morceaux.`);
  } catch (e) { await ctx.reply('❌ Restauration impossible : ' + e.message); }
});
bot.on('message', (ctx) => reply(ctx, 'Utilise le bouton ci-dessous pour ouvrir Punchline 👇'));
bot.catch((err) => console.error('[bot] erreur :', err.error?.description || err.error || err));

/* ---------- Annonces de battles ---------- */
async function onBattleEvent({ type, battle: b }) {
  const ta = D.tracks[b.a], tb = D.tracks[b.b];
  const na = battle.artistName(ta.userId), nb = battle.artistName(tb.userId);
  let text;
  if (type === 'start') {
    text = `⚔️ <b>Nouvelle battle !</b>\n\n🔴 ${esc(na)} : « ${esc(ta.title)} »\n🔵 ${esc(nb)} : « ${esc(tb.title)} »\n\n🗳 Vote dans l'app, tu as ${cfg.battleHours} h.`;
  } else if (b.winner) {
    const w = D.tracks[b.winner];
    text = `🏆 <b>Battle terminée !</b>\n\nVictoire de ${esc(battle.artistName(w.userId))} avec « ${esc(w.title)} »\n${esc(na)} ${b.va} - ${b.vb} ${esc(nb)}`;
  } else {
    text = `🤝 <b>Battle terminée : égalité</b>\n${esc(na)} ${b.va} - ${b.vb} ${esc(nb)}`;
  }
  const opts = (kb) => ({ parse_mode: 'HTML', reply_markup: kb });
  if (cfg.channel) {
    const kb = new InlineKeyboard().url('🎤 Voter sur Punchline', `https://t.me/${bot.botInfo.username}`);
    await bot.api.sendMessage(cfg.channel, text, opts(kb)).catch((e) => console.warn('[annonce canal]', e.description || e.message));
  }
  for (const uid of new Set([ta.userId, tb.userId])) {
    await bot.api.sendMessage(uid, text, opts(appKb())).catch(() => {});
  }
}

/* ---------- Annonce d'un nouveau morceau : canal, groupes, messages privés ---------- */
let annQ = Promise.resolve();
function announceTrack(t) {
  annQ = annQ.then(async () => {
    const name = battle.artistName(t.userId);
    const text = `🎵 <b>Nouveau son sur Punchline</b>\n« ${esc(t.title)} » de <b>${esc(name)}</b>\nViens l'écouter !`;
    const targets = new Set(Object.keys(D.groups));
    for (const chat of [cfg.channel, cfg.group].filter(Boolean)) {
      try { targets.add(String((await bot.api.getChat(chat)).id)); } catch { targets.add(chat); }
    }
    const link = new InlineKeyboard().url('▶️ Écouter', `https://t.me/${bot.botInfo.username}?start=t${t.id}`);
    for (const chat of targets) {
      await bot.api.sendMessage(chat, text, { parse_mode: 'HTML', reply_markup: link }).catch((e) => console.warn('[annonce]', chat, e.description || e.message));
    }
    const kb = appKb('▶️ Écouter', `?track=${t.id}`);
    for (const u of Object.values(D.users)) {
      if (u.id === t.userId || u.banned || u.blocked || !db.pref(u, 'tracks')) continue;
      try { await bot.api.sendMessage(u.id, text, { parse_mode: 'HTML', reply_markup: kb }); }
      catch (e) {
        if (e.error_code === 403) u.blocked = true;
        if (e.error_code === 429) await sleep((e.parameters?.retry_after || 5) * 1000);
      }
      await sleep(45);
    }
    db.save();
  }).catch((e) => console.error('[annonce morceau]', e));
}

/* ---------- Diffusion (réservée au créateur) ---------- */
let sending = false;
function startBroadcast(text) {
  if (sending) return { error: 'Une diffusion est déjà en cours.' };
  const ids = Object.values(D.users).filter((u) => !u.banned && !u.blocked).map((u) => u.id);
  sending = true;
  (async () => {
    let ok = 0, fail = 0;
    for (const id of ids) {
      try { await bot.api.sendMessage(id, text); ok++; }
      catch (e) {
        fail++;
        if (e.error_code === 403) D.users[id].blocked = true;
        if (e.error_code === 429) await sleep((e.parameters?.retry_after || 5) * 1000);
      }
      await sleep(45);
    }
    sending = false;
    db.save();
    bot.api.sendMessage(cfg.ownerId, `📣 Diffusion terminée : ${ok} envoyé(s), ${fail} échec(s).`).catch(() => {});
  })();
  return { started: true, total: ids.length };
}

/* ---------- Vérifications au démarrage ---------- */
async function setup() {
  for (const chat of [cfg.channel, cfg.group].filter(Boolean)) {
    try {
      const m = await bot.api.getChatMember(chat, bot.botInfo.id);
      if (m.status === 'administrator') console.log(`[ok] Le bot est admin de ${chat}`);
      else console.warn(`[!] Le bot n'est pas admin de ${chat} (statut : ${m.status}). Rends-le admin.`);
    } catch (e) { console.warn(`[!] Accès impossible à ${chat} : ${e.description || e.message}`); }
  }
  try {
    await bot.api.setMyCommands([
      { command: 'start', description: 'Lancer Punchline' },
      { command: 'battle', description: 'Voir la battle du jour' },
      { command: 'classement', description: 'Top des artistes' },
      { command: 'profil', description: 'Mon profil' },
      { command: 'regles', description: 'Les règles' },
    ]);
    await bot.api.setChatMenuButton({ menu_button: { type: 'web_app', text: 'Punchline', web_app: { url: cfg.webappUrl } } });
  } catch (e) { console.warn('[!] Configuration des commandes :', e.description || e.message); }
}

const notify = (uid, text, q = '?tab=chat') => bot.api.sendMessage(uid, text, { reply_markup: appKb('🎤 Ouvrir Punchline', q) }).then(() => true).catch(() => false);

module.exports = { bot, isMember, links, onBattleEvent, startBroadcast, setup, notify, announceTrack, sendBackup };
