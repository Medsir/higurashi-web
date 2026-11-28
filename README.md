# Higurashi Web

Lecteur web (React + Vite + TypeScript) pour *Higurashi no Naku Koro ni* (épisodes 1 à 8), jouable dans le navigateur à partir de **votre propre copie du jeu**, avec sauvegardes locales.

> **Aucun asset du jeu n'est fourni** (scripts, images, musiques, voix, vidéos). Ils appartiennent à 07th Expansion / MangaGamer et sont ignorés par git (`public/assets/`). Il faut les générer depuis votre installation, voir ci-dessous. Ne les publiez pas.

## Fonctionnalités

- Lecture des scripts du jeu : texte, fonds, sprites, musiques, voix, effets, secousses, fondus, choix.
- Écran d'accueil : nouvelle partie (depuis l'épisode 1, chapitres puis épisodes enchaînés automatiquement), continuer (autosave), charger, réglages.
- Opening vidéo de chaque épisode, passable d'un clic.
- 12 slots de sauvegarde + autosave, dans le `localStorage` du navigateur.
- Historique, mode Auto, Skip (Ctrl maintenu), langue du texte (traduction de votre installation ou japonais).

## Prérequis

- [Node.js](https://nodejs.org) 22 ou plus récent.
- Une installation des épisodes (testé avec les versions modées 07th-Mod et GOG). L'app lit `StreamingAssets/` de chaque `HigurashiEp0X_Data`.
- Environ **6 Go** d'espace disque libre pour les assets convertis.

## Installation

```powershell
git clone <url-du-depot> higurashi-web
cd higurashi-web
npm install
```

## Générer les assets depuis le jeu

Indiquez le dossier qui contient `HigurashiEp01_Data`, `HigurashiEp02_Data`, etc. L'épisode 3 est cherché automatiquement dans un sous-dossier (version GOG).

```powershell
npm run assets -- "D:/chemin/vers/Higurashi"
```

Ce que fait le script ([tools/prepare-assets.mjs](tools/prepare-assets.mjs)) :

1. compile les scripts `Update/*.txt` (repli sur `Scripts/*.txt`) en JSON ([tools/compile-script.mjs](tools/compile-script.mjs)) ;
2. copie les CG et sprites, BGM, SE, voix et la vidéo d'opening de chaque épisode dans `public/assets/` ;
3. écrit `public/assets/manifest.json` (ordre de lecture, vidéos, index des images).

Options :

| Option | Effet |
|---|---|
| `--eps 1,2,5` | ne traiter que ces épisodes |
| `--no-voice` | ne pas copier les voix (gain d'environ 2,7 Go) |
| `--no-movies` | ne pas copier les vidéos (gain d'environ 420 Mo) |

Le script n'écrase pas les fichiers déjà copiés : on peut le relancer pour ajouter un épisode ou recompiler les scripts. Ordre de grandeur complet : 5,8 Go, environ 62 000 fichiers.

## Lancer en local

```powershell
npm run dev
```

Ouvrez l'adresse affichée (par défaut http://localhost:5173). Si la page indique « Aucun asset trouvé », la génération des assets n'a pas été faite ou n'est pas terminée.

## Compiler

```powershell
npm run build
```

Attention : `npm run build` copie tout `public/assets/` dans `dist/` (environ 6 Go). Pour ne produire que l'application, sans les assets :

```powershell
npm run build:app
```

`dist/` contient alors quelques centaines de Ko. L'aperçu local du build : `npm run preview`.

## Héberger gratuitement (assets compris, environ 6 Go)

Les hébergeurs statiques gratuits ne suffisent pas pour tout servir au même endroit (limites de taille de site, de nombre de fichiers ou de taille par fichier). La solution est de **séparer l'application et les assets** :

| Rôle | Service gratuit | Pourquoi |
|---|---|---|
| Application (`dist/`, léger) | Cloudflare Pages, GitHub Pages, Netlify | quelques Ko, aucune limite gênante |
| Assets (environ 6 Go) | **Cloudflare R2** (10 Go gratuits, sortie réseau gratuite) | tient dans le quota, pas de limite par fichier gênante |

Vérifiez les quotas actuels sur le site du fournisseur, ils peuvent évoluer.

### 1. Envoyer les assets sur Cloudflare R2

1. Créez un compte Cloudflare, puis un bucket R2 (par exemple `higurashi-assets`).
2. Dans les réglages du bucket, activez un accès public (domaine `r2.dev` ou domaine personnalisé) et notez l'URL publique.
3. Ajoutez une règle CORS au bucket pour autoriser votre site :

   ```json
   [{ "AllowedOrigins": ["https://votre-site.pages.dev"], "AllowedMethods": ["GET", "HEAD"], "AllowedHeaders": ["*"], "MaxAgeSeconds": 86400 }]
   ```

4. Créez une clé API R2 et configurez [rclone](https://rclone.org) (type `s3`, fournisseur `Cloudflare`), puis envoyez le dossier :

   ```powershell
   rclone copy public/assets r2:higurashi-assets --transfers 32 --progress
   ```

   Environ 62 000 fichiers : prévoyez du temps, mais le nombre d'opérations reste dans le quota gratuit.

### 2. Déployer l'application

1. Dans `.env.local` (ignoré par git), indiquez où sont les assets :

   ```
   VITE_ASSETS_BASE=https://pub-xxxxxxxx.r2.dev
   ```

2. Compilez sans les assets, puis publiez `dist/` :

   ```powershell
   npm run build:app
   npx wrangler pages deploy dist
   ```

   (ou connectez le dépôt à Cloudflare Pages avec la commande de build `npm run build:app` et le dossier de sortie `dist`, en définissant `VITE_ASSETS_BASE` dans les variables d'environnement du projet).

### Alléger le stockage (optionnel)

- `--no-voice` à la génération supprime les voix (environ 2,7 Go) : le jeu reste jouable, sans doublage.
- Convertir les PNG en WebP réduirait fortement les CG (environ 2,4 Go), mais demande de modifier la résolution des noms dans [src/engine/assets.ts](src/engine/assets.ts).

## Légalité

Les assets du jeu sont protégés. Rendre un bucket public avec ces fichiers revient à les redistribuer. Pour un usage personnel, gardez le bucket privé (par exemple derrière Cloudflare Access) ou hébergez en local. Ce dépôt ne contient que le code du lecteur, et `public/assets/` est dans le `.gitignore`.

## Structure

```
tools/compile-script.mjs   compilateur de scripts (.txt -> JSON)
tools/prepare-assets.mjs   copie des assets + manifeste
src/engine/                interpréteur, audio, stockage, résolution d'assets
src/App.tsx, App.css       interface (accueil, jeu, sauvegardes, réglages)
public/assets/             assets générés (ignorés par git)
```

## Dépannage

- **Page noire ou « Aucun asset trouvé »** : relancez `npm run assets -- "<dossier>"` et rechargez la page.
- **Un fond ou un sprite manque** : certains noms référencés par les scripts n'existent pas dans le jeu. Ouvrez la console du navigateur, la commande concernée y est signalée.
- **Pas de son au début** : le navigateur exige un clic avant de jouer de l'audio ; cliquez une fois sur la page.
- **Réinitialiser les sauvegardes** : effacez les clés `higurashi:*` du `localStorage` du site.
