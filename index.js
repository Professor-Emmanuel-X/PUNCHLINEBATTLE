const cfg = require('./src/config');
const battle = require('./src/battle');
const db = require('./src/db');
const { bot, setup, sendBackup } = require('./src/bot');
const { createApp, emit } = require('./src/api');

process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));
process.on('uncaughtException', (e) => console.error('[uncaughtException]', e));

(async () => {
  await db.init();
  await bot.init();
  console.log(`[ok] Bot connecté : @${bot.botInfo.username}`);
  await setup();

  createApp().listen(cfg.port, '0.0.0.0', () => console.log(`[ok] Serveur Mini App sur le port ${cfg.port} -> ${cfg.webappUrl}`));

  setInterval(sendBackup, 6 * 3600 * 1000);
  battle.tick(emit);
  setInterval(() => { try { battle.tick(emit); } catch (e) { console.error('[battle]', e); } }, 60000);

  if (process.env.RENDER_EXTERNAL_URL) {
    // Render (offre gratuite) endort le service sans trafic : on se contacte toutes les 10 minutes
    setInterval(() => { fetch(process.env.RENDER_EXTERNAL_URL + '/health').catch(() => {}); }, 10 * 60 * 1000);
  }
  for (;;) {
    try { await bot.start({ drop_pending_updates: true, onStart: () => console.log('[ok] Punchline est en ligne 🎤') }); return; }
    catch (e) {
      if (e.error_code === 409) { console.warn('[bot] une autre instance est active, nouvel essai dans 5 s'); await new Promise((r) => setTimeout(r, 5000)); continue; }
      console.error('[bot] arrêt :', e.description || e.message); process.exit(1);
    }
  }
})().catch((e) => { console.error('Démarrage impossible :', e.description || e.message || e); process.exit(1); });
