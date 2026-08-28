# Quellcode-, Datenbank- und Martin-Kartenbereitstellung

[English](../en-US/source-deployment.md) · [简体中文](../zh-CN/source-deployment.md) · [繁體中文（香港）](../zh-HK/source-deployment.md) · **Deutsch** · [Français](../fr-FR/source-deployment.md)

Diese Anleitung beschreibt den Betrieb von Cedge Foundry Platform aus dem Quellcode, die Konfiguration von PostgreSQL, Redis und Milvus sowie die optionale Kartenplattform aus Martin, PostGIS und Nominatim.

## 1. Betriebsmodell wählen

| Modus | Anwendung/API | PostgreSQL, Redis, Milvus | Karten | Einsatz |
| --- | --- | --- | --- | --- |
| Empfohlene Entwicklung | Node.js + Vite auf dem Host | Docker | Lokal oder extern, optional | Entwicklung und Debugging |
| Vollständiges Docker | Docker | Docker | `maps`-Profil oder extern | Evaluierung und Einzelhost |
| Externe Infrastruktur | Host oder Container | Verwaltete Dienste | Privates Martin/Nominatim | Produktion |

Karten sind eine eigenständige Fähigkeit. Ohne Kartendaten funktionieren Projekte, Ontologie, AIP und Datenfunktionen; `/api/map/health` kann jedoch `degraded` oder `unavailable` melden.

## 2. Konfiguration initialisieren

Erforderlich sind Git, Node.js `22.12+` oder `24+`, npm `11.x` und Docker Compose v2. Unter Windows wird PowerShell 7 empfohlen.

```powershell
git clone <your-repository-url> foundry-platform
Set-Location foundry-platform
npm ci
npm run docker:init
```

`docker:init` erzeugt und schützt `.env` für Hostprozesse, `.env.docker` für die Containeranwendung und `compose.env` für Compose. Separate PostgreSQL-Eigentümer- und Laufzeitkennwörter, Redis- und Milvus/MinIO-Zugangsdaten sowie ein Schlüssel zur Sicherungsverschlüsselung werden automatisch erzeugt. Containergeheimnisse liegen im ignorierten Verzeichnis `.platform/docker-secrets/` und dürfen nicht veröffentlicht werden.

## 3. Empfohlene Entwicklung

```powershell
npm run runtime:dev:start
npm run runtime:dev:status
```

Docker betreibt PostgreSQL, Redis und Milvus; API und Vite laufen auf dem Host:

- Web: <http://127.0.0.1:5174/foundry?section=overview>
- API: <http://127.0.0.1:8790>
- Bereitschaft: <http://127.0.0.1:8790/api/ready>
- Gesundheit: <http://127.0.0.1:8790/api/health>

Protokolle und Prozessstatus liegen unter `.platform/development-runtime/`. Neustart: `npm run runtime:dev:restart`.

## 4. Primäre Datenbank

Der Standarddienst `postgres` ist unter `127.0.0.1:5432` erreichbar. Daten liegen im benannten Volume `foundry_platform_postgres_data` und bleiben bei einem Image-Neubau erhalten.

```dotenv
# compose.env
PLATFORM_POSTGRES_DB=foundry_platform
PLATFORM_POSTGRES_USER=foundry_platform
PLATFORM_POSTGRES_APP_USER=foundry_platform_app
PLATFORM_POSTGRES_HOST_PORT=5432
```

Kennwörter erzeugt `docker:init`; `change-this-*` darf nicht verwendet werden. `.env` trennt Migration und Laufzeit:

```dotenv
FOUNDRY_MIGRATION_DATABASE_URL=postgresql://<migrator>:<secret>@127.0.0.1:5432/foundry_platform
FOUNDRY_DATABASE_URL=postgresql://foundry_platform_app:<secret>@127.0.0.1:5432/foundry_platform
```

Die Laufzeitrolle bleibt minimal berechtigt; die Migrationsrolle wird getrennt kontrolliert.

```powershell
docker compose --env-file compose.env ps postgres
npm run db:schema:status -- --json
```

`npm run db:schema:apply` darf nur gegen das ausdrücklich vorgesehene Ziel ausgeführt werden. Vor produktiven Migrationen ist eine wiederherstellbare Sicherung zu erstellen und zu prüfen. Verwenden Sie für Updates niemals `docker compose down -v`, `docker volume prune` oder manuelles Löschen von Volumes.

Für externes PostgreSQL werden im Hostmodus beide URLs in `.env` gesetzt. Vollständiges Docker benötigt einen geprüften Compose-Override, der Laufzeit und Migration gemeinsam ersetzt; nur die Laufzeit-URL zu ändern ist nicht ausreichend.

Bewahren Sie die externen Datenbank-URLs bei einer späteren Initialisierung:

```powershell
npm run docker:init -- -KeepHostDatabaseUrl
```

## 5. Redis und Milvus

Hostentwicklung verwendet Redis unter `127.0.0.1:6379`, Milvus unter `127.0.0.1:19530` und dessen Gesundheit unter `127.0.0.1:9091`. Container verwenden dagegen `redis:6379` und `milvus-standalone:19530`. Containerdienstnamen funktionieren nicht in Hostprozessen.

## 6. Martin-Kartensystem

- **map-postgis** speichert OSM-Geometrie, Generalisierungen und MVT-Funktionen; Hostport `5433`.
- **Martin** veröffentlicht ausschließlich verwaltete Vektorkachelfunktionen und Schriftarten; Port `3001`.
- **Nominatim** liefert Geocoding und Ortssuche; Port `8081`.

### Grenze der öffentlichen Distribution

Die öffentliche Distribution enthält keine PBF-Dateien, Schriftbinärdateien, kundenspezifischen Initialisierungs-SQL-Dateien oder produktive Martin-Konfiguration. Vor dem `maps`-Profil müssen Sie bereitstellen:

```text
.local/map-tiles/
  fonts/NotoSansSC-Regular.ttf
  martin-config.yaml
  postgis-init/
  data/
    malaysia-singapore-brunei-latest.osm.pbf
```

Eine vollständige regionale Karte benötigt üblicherweise zusätzlich PBFs für Hongkong und Sumatra sowie einen kontrollierten `osm2pgsql`-Import. Lizenz, Aktualisierung und Speicherkapazität liegen in der Verantwortung des Betreibers.

Der Martin-Katalog muss mindestens folgende Quellen enthalten:

```text
gotham_osm_land
gotham_osm_polygon
gotham_osm_lines
gotham_osm_roads
gotham_osm_places
platform_object_set_points
```

Die ersten fünf sind verwaltete Basiskartenfunktionen. `platform_object_set_points` liefert mandantenbezogene Objektkacheln aus der primären Plattformdatenbank. Rohe OSM-Tabellen dürfen nicht automatisch veröffentlicht werden.

### Hostentwicklung mit lokalen Karten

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

### Karten im vollständigen Docker-Stack

```dotenv
# compose.env
PLATFORM_MARTIN_BASE_URL=http://martin:3000
PLATFORM_NOMINATIM_BASE_URL=http://nominatim:8080
```

```powershell
npm run docker:init
docker compose --env-file compose.env --profile maps up -d --build
```

Für Produktion sollte die speicherintensive Kartenplattform normalerweise auf einem privaten Kartenhost laufen. Konfigurieren Sie private URLs, die der API-Container erreichen kann. Die Cedge-API vermittelt öffentliche Kartenrouten und erzwingt Quellenfreigaben, Mandantenkontext und Cache-Regeln.

## 7. Karten prüfen

```powershell
curl.exe http://127.0.0.1:3001/health
curl.exe http://127.0.0.1:3001/catalog
curl.exe http://127.0.0.1:8081/status
curl.exe http://127.0.0.1:8790/api/map/health
curl.exe http://127.0.0.1:8790/api/map/gotham_osm_land/10/807/508 --output tile.pbf
```

Ein Listener oder HTTP 200 genügt nicht. Der Katalog muss alle sechs Quellen enthalten, die Kachel muss echte Daten liefern, und die Kartenanwendung muss Basiskarte, CJK-Schrift und Objektlayer anzeigen. Ein leerer Katalog oder ein nicht gebundener Objektlayer ist keine erfolgreiche Bereitstellung.

## 8. Sicherung und Aktualisierung

```powershell
npm run docker:backup
# Nur bei aktivem maps-Profil und gesundem Map PostGIS ausführen:
npm run docker:backup:map
```

Normale Updates bauen die Anwendung neu, ohne PostgreSQL-, Map-PostGIS-, Redis-, Milvus- oder Status-Volumes zu löschen. Beim Wechsel der PostgreSQL/libc-Imagefamilie muss die Kartendatenbank über logische Sicherung und ein neues Volume migriert werden.

[Zurück zum Sprachindex der Bereitstellung](../README.md)
