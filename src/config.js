require('dotenv').config();
const v = (k) => (process.env[k] || '').trim();
const link = (explicit, chat) => explicit || (chat.startsWith('@') ? `https://t.me/${chat.slice(1)}` : '');

const cfg = {
  token: v('BOT_TOKEN'),
  ownerId: Number(v('OWNER_ID')) || 8850465900,
  ownerName: 'Emmanuelprimex',
  ownerLink: 'https://t.me/emmanuelprimex',
  channel: v('CHANNEL'),
  group: v('GROUP'),
  webappUrl: (v('WEBAPP_URL') || v('RENDER_EXTERNAL_URL')).replace(/\/+$/, '') + '/',
  port: Number(process.env.RENDER ? v('PORT') : v('WEBAPP_PORT') || v('SERVER_PORT') || v('PORT')) || 3000,
  battleHours: Number(v('BATTLE_HOURS')) || 24,
  storageChat: v('STORAGE_CHAT') || (Number(v('OWNER_ID')) || 8850465900),
  maxUploadsPerDay: 3,
  maxMb: 20,
};
cfg.channelLink = link(v('CHANNEL_LINK'), cfg.channel);
cfg.groupLink = link(v('GROUP_LINK'), cfg.group);

try { cfg.basePath = new URL(cfg.webappUrl).pathname.replace(/\/+$/, ''); } catch { cfg.basePath = ''; }

const errors = [];
if (!cfg.token) errors.push('BOT_TOKEN manquant');
if (!cfg.webappUrl.startsWith('https://')) errors.push('WEBAPP_URL doit être une URL https://');
if (!cfg.channel && !cfg.group) console.warn('[!] CHANNEL et GROUP vides : aucune adhésion obligatoire.');
if (errors.length) {
  console.error('Configuration invalide :\n - ' + errors.join('\n - '));
  process.exit(1);
}
module.exports = cfg;
