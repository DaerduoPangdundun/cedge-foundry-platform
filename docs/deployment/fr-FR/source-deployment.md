# Déploiement du code source, de la base de données et de la cartographie Martin

[English](../en-US/source-deployment.md) · [简体中文](../zh-CN/source-deployment.md) · [繁體中文（香港）](../zh-HK/source-deployment.md) · [Deutsch](../de-DE/source-deployment.md) · **Français**

Ce guide explique comment exécuter Cedge Foundry Platform depuis le code source, configurer PostgreSQL, Redis et Milvus, puis connecter la pile cartographique facultative Martin/PostGIS/Nominatim.

## 1. Choisir un mode d'exécution

| Mode | Application/API | PostgreSQL, Redis, Milvus | Cartes | Usage |
| --- | --- | --- | --- | --- |
| Développement recommandé | Node.js + Vite sur l'hôte | Docker | Locale ou externe, facultative | Développement quotidien |
| Docker complet | Docker | Docker | Profil `maps` ou externe | Évaluation et serveur unique |
| Infrastructure externe | Hôte ou conteneur | Services managés | Martin/Nominatim privé | Production |

La cartographie est une capacité indépendante. Sans ressources cartographiques, les projets, l'ontologie, l'AIP et les données fonctionnent, mais `/api/map/health` peut indiquer `degraded` ou `unavailable`.

## 2. Initialiser la configuration

Installez Git, Node.js `22.12+` ou `24+`, npm `11.x` et Docker Compose v2. PowerShell 7 est recommandé sous Windows.

```powershell
git clone <your-repository-url> foundry-platform
Set-Location foundry-platform
npm ci
npm run docker:init
```

`docker:init` génère et protège `.env` pour les processus hôtes, `.env.docker` pour l'application en conteneur et `compose.env` pour Compose. Il crée des mots de passe PostgreSQL distincts pour le propriétaire et le runtime à privilèges minimaux, des identifiants Redis et Milvus/MinIO, ainsi qu'une clé de chiffrement des sauvegardes. Les secrets de conteneur sont placés dans `.platform/docker-secrets/`, ignoré par Git. Ne publiez jamais ces fichiers.

## 3. Développement recommandé

```powershell
npm run runtime:dev:start
npm run runtime:dev:status
```

Docker exécute PostgreSQL, Redis et Milvus ; l'API et Vite s'exécutent sur l'hôte :

- Web : <http://127.0.0.1:5174/foundry?section=overview>
- API : <http://127.0.0.1:8790>
- Disponibilité : <http://127.0.0.1:8790/api/ready>
- Santé : <http://127.0.0.1:8790/api/health>

Les journaux et l'état des processus sont enregistrés dans `.platform/development-runtime/`. Redémarrage : `npm run runtime:dev:restart`.

## 4. Base de données principale

Le service `postgres` par défaut écoute sur `127.0.0.1:5432`. Les données relationnelles et l'état du plan de contrôle résident dans le volume nommé `foundry_platform_postgres_data` et survivent à la reconstruction de l'image applicative.

```dotenv
# compose.env
PLATFORM_POSTGRES_DB=foundry_platform
PLATFORM_POSTGRES_USER=foundry_platform
PLATFORM_POSTGRES_APP_USER=foundry_platform_app
PLATFORM_POSTGRES_HOST_PORT=5432
```

Les mots de passe sont produits par `docker:init` ; n'utilisez aucune valeur `change-this-*`. `.env` sépare migration et runtime :

```dotenv
FOUNDRY_MIGRATION_DATABASE_URL=postgresql://<migrator>:<secret>@127.0.0.1:5432/foundry_platform
FOUNDRY_DATABASE_URL=postgresql://foundry_platform_app:<secret>@127.0.0.1:5432/foundry_platform
```

Le compte runtime conserve des droits minimaux ; le compte de migration est contrôlé séparément.

```powershell
docker compose --env-file compose.env ps postgres
npm run db:schema:status -- --json
```

N'exécutez `npm run db:schema:apply` que sur la cible expressément prévue. Avant toute migration de production, créez une sauvegarde et vérifiez sa restauration. N'utilisez jamais `docker compose down -v`, `docker volume prune` ou la suppression manuelle de volumes pour une mise à jour.

Avec PostgreSQL externe en mode hôte, définissez les deux URL dans `.env`. Le Docker complet nécessite un override Compose contrôlé qui remplace ensemble le runtime et la migration ; changer uniquement l'URL du runtime peut laisser le conteneur de migration connecté à la base intégrée.

Préservez les URL de la base externe lors d'une initialisation ultérieure :

```powershell
npm run docker:init -- -KeepHostDatabaseUrl
```

## 5. Redis et Milvus

Le développement sur l'hôte utilise Redis sur `127.0.0.1:6379`, Milvus sur `127.0.0.1:19530` et son contrôle de santé sur `127.0.0.1:9091`. Les conteneurs utilisent `redis:6379` et `milvus-standalone:19530`. Les noms de services Docker ne sont pas valables pour un processus hôte.

## 6. Système cartographique Martin

- **map-postgis** stocke géométrie OSM, généralisations et fonctions MVT ; port hôte `5433`.
- **Martin** publie uniquement les fonctions de tuiles vectorielles gouvernées et les polices ; port `3001`.
- **Nominatim** fournit le géocodage et la recherche de lieux ; port `8081`.

### Limite de la distribution publique

Le dépôt public ne distribue pas les PBF, les polices binaires, les SQL d'initialisation propres aux clients ni la configuration Martin de production. Avant le profil `maps`, fournissez :

```text
.local/map-tiles/
  fonts/NotoSansSC-Regular.ttf
  martin-config.yaml
  postgis-init/
  data/
    malaysia-singapore-brunei-latest.osm.pbf
```

Un fond régional complet nécessite généralement aussi les PBF de Hong Kong et Sumatra, importés par un processus `osm2pgsql` contrôlé. L'opérateur gère licence des données, fréquence de mise à jour et capacité disque.

Le catalogue Martin doit au minimum publier :

```text
gotham_osm_land
gotham_osm_polygon
gotham_osm_lines
gotham_osm_roads
gotham_osm_places
platform_object_set_points
```

Les cinq premières sources sont des fonctions MVT gouvernées du fond de carte. `platform_object_set_points` produit des tuiles d'objets limitées au locataire depuis la base principale. Ne publiez pas automatiquement les tables OSM brutes.

### Cartes locales avec développement hôte

```dotenv
# .env
PLATFORM_MARTIN_BASE_URL=http://127.0.0.1:3001
PLATFORM_NOMINATIM_BASE_URL=http://127.0.0.1:8081
PLATFORM_NOMINATIM_USER_AGENT=CedgeFoundryMap/1.0
```

```powershell
npm run docker:init
docker compose --env-file compose.env --profile maps up -d map-postgis martin nominatim
npm run runtime:dev:restart
```

### Cartes dans Docker complet

```dotenv
# compose.env
PLATFORM_MARTIN_BASE_URL=http://martin:3000
PLATFORM_NOMINATIM_BASE_URL=http://nominatim:8080
```

```powershell
npm run docker:init
docker compose --env-file compose.env --profile maps up -d --build
```

En production, placez de préférence la pile cartographique, gourmande en disque et mémoire, sur un hôte privé. Configurez des URL privées joignables par le conteneur API. L'API Cedge relaie les routes publiques et applique liste blanche des sources, portée du locataire et cache.

## 7. Vérifier la cartographie

```powershell
curl.exe http://127.0.0.1:3001/health
curl.exe http://127.0.0.1:3001/catalog
curl.exe http://127.0.0.1:8081/status
curl.exe http://127.0.0.1:8790/api/map/health
curl.exe http://127.0.0.1:8790/api/map/gotham_osm_land/10/807/508 --output tile.pbf
```

Un port ouvert ou HTTP 200 ne suffit pas. Le catalogue doit contenir les six sources, la tuile doit être réelle, et l'application doit afficher fond de carte, police CJK et couche d'objets. Un catalogue vide ou une couche non liée n'est pas une installation terminée.

## 8. Sauvegarde et mise à jour

```powershell
npm run docker:backup
# À exécuter uniquement si le profil maps est actif et Map PostGIS est sain :
npm run docker:backup:map
```

Une mise à jour normale reconstruit l'application sans supprimer les volumes PostgreSQL, Map PostGIS, Redis, Milvus ou d'état. Lors d'un changement de famille d'image PostgreSQL/libc pour la base cartographique, utilisez une sauvegarde logique et un nouveau volume ; ne montez jamais directement l'ancien répertoire de données.

[Retour à l'index des langues de déploiement](../README.md)
