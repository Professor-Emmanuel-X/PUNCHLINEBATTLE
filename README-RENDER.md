# Déployer Punchline sur Render

1. **GitHub** : crée un dépôt privé et envoie-y tous les fichiers de ce dossier (sans `.env`, déjà ignoré).
2. **Render** : New + > **Blueprint** > choisis ton dépôt. Render lit `render.yaml`.
3. Renseigne les variables demandées : `BOT_TOKEN`, `CHANNEL`, `GROUP`, `CHANNEL_LINK`, `GROUP_LINK`. Clique sur Apply.
4. Attends le déploiement : les logs doivent afficher **« Punchline est en ligne »**.
5. Dans ton canal et ton groupe, vérifie que le bot est **administrateur**.

L'adresse de la Mini App est détectée toute seule (`RENDER_EXTERNAL_URL`) : rien à configurer. Le bot règle lui-même son bouton de menu.

## Sans le Blueprint (création manuelle)
New + > Web Service > ton dépôt : Build `npm install`, Start `node index.js`, Health check `/health`, puis les variables ci-dessus. Pour garder les données, ajoute un **Disk** monté sur `/var/data` et la variable `DATA_DIR=/var/data`.

## Important
- **Données** : sans disque persistant, les utilisateurs, morceaux et messages sont effacés à chaque redéploiement ou redémarrage. Le disque exige un plan payant (Starter).
- **Offre gratuite** : le service s'endort sans trafic. Le bot se contacte lui-même toutes les 10 minutes pour rester éveillé, mais n'utilise pas la version gratuite pour une vraie communauté.
- Garde **une seule instance** du service (le disque l'impose).

## Données persistantes gratuites (sans carte bancaire)
1. Crée un compte sur **upstash.com** > Redis > Create Database (plan gratuit).
2. Copie **UPSTASH_REDIS_REST_URL** et **UPSTASH_REDIS_REST_TOKEN** (onglet REST API) dans les variables d'environnement Render.
3. Au démarrage, le bot recharge toute la base depuis Upstash : membres, likes, commentaires, messages, morceaux.
4. Les fichiers audio et pochettes sont copiés dans Telegram (ton chat privé avec le bot, ou le chat défini par `STORAGE_CHAT`) et récupérés automatiquement après un redémarrage.
5. Sauvegarde : toutes les 6 h, le bot t'envoie un fichier de secours. `/backup` en crée une à la demande. Pour restaurer : renvoie ce fichier au bot avec la légende `/restore`.
