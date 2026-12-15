# Punchline : bot Telegram + Mini App

Arène de battles de talents (rap, chant, freestyle). Créateur : Emmanuelprimex (t.me/emmanuelprimex).

## 1. Préparer Telegram
1. Crée ton canal et ton groupe.
2. Ajoute **@punchlinebattleBot comme administrateur** dans les deux (obligatoire pour vérifier les membres).
3. Récupère le token avec @BotFather (`/mybots` > ton bot > API Token).

## 2. Configurer
Renomme `.env.example` en `.env` et remplis : `BOT_TOKEN`, `CHANNEL`, `GROUP`, `CHANNEL_LINK`, `GROUP_LINK`, `WEBAPP_URL`.
Ne partage jamais ton `.env` ni ton token.

## 3. Déployer sur Pterodactyl
1. Serveur avec l'egg **Node.js** (version 18 ou plus, idéalement 20+).
2. Envoie le zip dans le gestionnaire de fichiers, puis « Unarchive ». `package.json` doit être à la racine.
3. Variable de démarrage : fichier principal = `index.js`. Pterodactyl lance `npm install` tout seul.
4. Le serveur écoute sur `WEBAPP_PORT` (3002 par défaut dans `.env`). À défaut, il utilise `SERVER_PORT` ou `PORT`.
5. **HTTPS obligatoire** : Telegram exige une URL https pour les Mini Apps. Ici : `WEBAPP_URL=https://emmanuel-panel.onrender.com/m/punchline/` (garde le `/` final). Le chemin `/m/punchline/` est géré, que ton proxy retire ce préfixe ou non.
6. Démarre. Les logs doivent afficher `Punchline est en ligne`.

## 4. Utilisation
- `/start` : accueil. `/admin` (créateur seulement) : ouvre l'espace créateur.
- Mini App : Battle, Top, Publier, Profil, et **Créateur** (visible uniquement avec ton ID).
- Espace créateur : statistiques, graphique 7 jours, nouvelle battle, diffusion, bannissements, suppression de morceaux.
- Une battle dure 24 h (`BATTLE_HOURS`). Résultats annoncés dans le canal.

## Sauvegarde
Tout est dans le dossier `data/` (`db.json` + `uploads/`). Sauvegarde-le avant toute mise à jour.

## Annonces automatiques
À chaque nouveau morceau publié, le bot envoie une annonce avec un bouton « Écouter » :
- dans ton canal et ton groupe (CHANNEL / GROUP) ;
- dans tout autre groupe où tu ajoutes le bot (il les mémorise tout seul) ;
- en message privé à tous les membres (sauf ceux qui coupent les notifications dans Paramètres).
Pour que le bot écrive dans un groupe ou un canal, il doit y être membre (administrateur pour le canal).

## Version 1.1
- Noms illisibles (carrés vides) : les caractères décoratifs sont retirés automatiquement partout (noms, titres, bio, messages).
- Chat : discussion plein écran (Messages, Morceaux, Infos), partage de morceaux, emojis, accusés de lecture, blocage.
- Paramètres : son, lecture, fond d'écran animé (luminosité, flou), notifications, aide.
