![Cedge Foundry Platform](../brand/cedge-foundry-platform-card.svg)

<p align="center">
  <a href="https://www.cedge.co">Ouvrir Cedge</a> ·
  <a href="../getting-started/fr-FR/README.md">Premiers pas</a> ·
  <a href="#démarrage-rapide-pile-docker-complète">Démarrage Docker</a> ·
  <a href="../deployment/fr-FR/source-deployment.md">Déploiement source</a> ·
  <a href="#structure-du-dépôt">Architecture</a> ·
  <a href="#licence">Licence</a> ·
  <a href="https://www.linkedin.com/company/cedgeco">LinkedIn</a> ·
  <a href="mailto:info@cedge.co">Contact</a>
</p>

<p align="center"><strong>Code source disponible</strong> · Docker-first · Ontologie gouvernée · Opérations IA</p>

<p align="center">
  <a href="../../README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文（中国大陆）</a> ·
  <a href="README.zh-HK.md">繁體中文（香港）</a> ·
  <a href="README.de-DE.md">Deutsch</a> ·
  <strong>Français</strong>
</p>

Cedge Foundry Platform est une plateforme gouvernée de données et d'opérations,
construite avec Node.js, TypeScript, React, PostgreSQL, Redis, Milvus et des
services compatibles avec MapLibre. L'application web et l'API partagent les
mêmes contrats d'identité, de locataire, d'ontologie et de stockage.

Cette distribution publique n'inclut ni l'arborescence privée `client`, ni les
guides de déploiement propres aux clients, ni les données de test privées liées
au chiffrage de travaux.

## Vue d'ensemble de la plateforme

- **Opérations centrées sur l'ontologie** — objets, relations, actions et workflows
  gouvernés forment une couche opérationnelle commune.
- **Socle de données connecté** — les sources d'entreprise sont ingérées et
  synchronisées au moyen de connecteurs contrôlés et de règles explicites de réécriture.
- **IA en production** — agents, modèles, recherche, évaluation, validations et
  observabilité restent intégrés à la gouvernance opérationnelle.
- **Un contrat de plateforme unique** — navigateur, API, automatisation et futurs
  clients mobiles partagent identité, locataire, autorisation et stockage durable.

## Structure du dépôt

```text
apps/api             API et hébergement web de production
apps/foundry-web     application web React/Vite
apps/connectors      runtimes des connecteurs gouvernés
packages             contrats, SDK et paquets d'exécution partagés
tools                outils de build, qualité, base de données et exploitation
```

## Prérequis

- Git
- Node.js `22.12+` ou `24+` (Node.js 24 est recommandé)
- npm `11.x`
- Docker Desktop ou Docker Engine avec Compose v2
- PowerShell 7 sous Windows pour les commandes de développement gérées

Ne validez jamais dans Git les fichiers `.env`, `.env.docker`, `compose.env`,
`.secrets/`, les sauvegardes de base de données ou les identifiants de fournisseurs.
L'initialisation génère des secrets locaux et ces fichiers sont ignorés par Git.

## Démarrage rapide : pile Docker complète

Vous souhaitez d'abord découvrir Cedge ? Ouvrez
**[www.cedge.co](https://www.cedge.co)**. Pour exécuter la plateforme complète en
local, utilisez le workflow Docker suivant.

Depuis PowerShell :

```powershell
git clone <your-repository-url> foundry-platform
Set-Location foundry-platform
npm ci
npm run docker:init
docker compose --env-file compose.env up -d --build
npm run docker:status
```

Ouvrez <http://127.0.0.1:8790/foundry>. L'état de santé de l'API est disponible à
l'adresse <http://127.0.0.1:8790/api/health>.

La pile par défaut démarre l'application, PostgreSQL, Redis, Milvus et son stockage
d'objets. Le premier téléchargement des images et le premier build peuvent prendre
plusieurs minutes. Les ressources cartographiques ne sont volontairement pas
distribuées dans ce dépôt. Le profil Compose facultatif `maps` attend des fichiers
externes dans `.local/map-tiles` ou via les variables de chemin `PLATFORM_*`.

Arrêter la pile sans supprimer les données :

```powershell
docker compose --env-file compose.env down
```

N'ajoutez `--volumes` que si vous souhaitez réellement supprimer les bases locales
et les autres données stockées dans les volumes nommés.

## Mode de développement recommandé

Au quotidien, exécutez l'API et le serveur Vite sur l'hôte, tandis que Docker gère
PostgreSQL, Redis et Milvus. Vous bénéficiez ainsi du rechargement rapide du frontend
et du débogage direct de l'API, tout en conservant une base de données de référence
unique dans Docker.

```powershell
npm ci
npm run docker:init
npm run runtime:dev:start
npm run runtime:dev:status
```

Adresses de développement :

- Web/Vite : <http://127.0.0.1:5174/foundry?section=overview>
- API : <http://127.0.0.1:8790>
- Disponibilité : <http://127.0.0.1:8790/api/ready>

Le gestionnaire d'exécution arrête l'application conteneurisée avant de démarrer
l'API sur l'hôte. Le port `8790` n'a donc qu'un propriétaire. Les journaux et l'état
sont enregistrés dans `.platform/development-runtime/`.

```powershell
npm run runtime:dev:restart
npm run runtime:dev:stop
```

Sur les systèmes autres que Windows, créez `compose.env`, `.env` et `.env.docker`
à partir des exemples suivis par Git, remplacez chaque valeur `change-this-*`, puis
démarrez séparément l'infrastructure et les deux processus hôtes :

```bash
docker compose --env-file compose.env up -d postgres redis milvus-etcd milvus-minio milvus-standalone
npm --prefix apps/api run build
npm start
```

```bash
npm run foundry:dev
```

## Construire et exécuter depuis le code source

Pour les rôles de base de données, PostgreSQL externe, Redis/Milvus et la pile
cartographique facultative Martin/PostGIS/Nominatim, consultez le
[guide complet de déploiement source](../deployment/fr-FR/source-deployment.md).

Une fois l'infrastructure démarrée et l'environnement local configuré :

```powershell
npm ci
npm run build
npm run db:schema:status
npm start
```

`npm run build` construit les paquets partagés, l'application web, le runtime Node
et l'API, puis exécute les contrôles TypeScript. `npm start` sert l'API compilée et
les ressources web sur <http://127.0.0.1:8790>.

N'utilisez `npm run db:schema:apply` que sur une base que vous avez l'intention de
migrer. Ne reconstruisez jamais le schéma de données persistantes sans sauvegarde
vérifiée et autorisation explicite.

## Créer le premier administrateur

La commande d'initialisation lit les variables d'environnement et ne charge pas
automatiquement `.env`. Chargez l'environnement local dans PowerShell et fournissez
un nouveau mot de passe uniquement pour cette session de commande :

```powershell
Get-Content .env | ForEach-Object {
  $line = $_.Trim()
  if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
    $index = $line.IndexOf("=")
    Set-Item -Path ("Env:" + $line.Substring(0, $index)) -Value $line.Substring($index + 1)
  }
}
$env:PLATFORM_AUTH_ADMIN_PASSWORD = Read-Host "New administrator password"
npm run db:seed-admin
Remove-Item Env:PLATFORM_AUTH_ADMIN_PASSWORD
```

Les environnements partagés et de production doivent utiliser un gestionnaire de
secrets et une identité de migration limitée plutôt qu'un shell interactif.

## Validation

Exécutez les principaux contrôles avant de proposer des modifications :

```powershell
npm run check
npm run build
npm run foundry:unit
npm run healthcheck
```

`healthcheck` nécessite une API en cours d'exécution. Les suites de connecteurs,
navigateur, PostgreSQL, cartes et fournisseurs externes peuvent nécessiter leurs
services respectifs. Un build statique réussi ne valide pas ces intégrations.

## Configuration et sécurité

- Conservez les clés de modèles et de connecteurs côté serveur, jamais dans le code du navigateur.
- Laissez les écritures réelles désactivées tant que le connecteur et la politique de validation ne sont pas testés.
- Limitez les ports locaux à l'interface loopback, sauf si l'accès distant est protégé par TLS et un pare-feu.
- Définissez à la fois l'organisation et l'espace pour toute persistance appartenant à un locataire.
- Activez l'authentification forte avant de stocker des identifiants de modèle sensibles lorsque la politique l'exige.

Les modèles de configuration sont `.env.example`, `.env.docker.example` et
`compose.env.example`. Les opérations génériques sur les conteneurs sont décrites
dans [`docs/docker.md`](../docker.md).

## Licence

Cedge Foundry Platform est disponible sous la
[Cedge Foundry Platform Modified Apache License 2.0](../../LICENSE).
Il ne s'agit ni de la licence Apache 2.0 non modifiée, ni d'une licence open source
approuvée par l'OSI.

- Les particuliers et organisations dont le chiffre d'affaires annuel consolidé
  ne dépasse pas 10 millions USD peuvent utiliser et modifier la plateforme selon les conditions communautaires.
- Les grandes organisations, opérateurs de plateformes multilocataires, utilisateurs
  en marque blanche, revendeurs et fournisseurs de plateforme managée doivent obtenir
  une [licence commerciale](../legal/COMMERCIAL-LICENSE.md).
- Les logos Cedge et les mentions du frontend ne peuvent pas être retirés ou modifiés
  selon les conditions communautaires ; consultez [TRADEMARKS.md](../legal/TRADEMARKS.md).

> [!NOTE]
> Pour une licence commerciale, un déploiement d'entreprise, une utilisation en
> marque blanche, un partenariat ou toute autre demande commerciale, contactez
> **[info@cedge.co](mailto:info@cedge.co)** ou via
> **[CedgeCo sur LinkedIn](https://www.linkedin.com/company/cedgeco)**.

Les composants tiers restent soumis à leurs propres licences et mentions.
