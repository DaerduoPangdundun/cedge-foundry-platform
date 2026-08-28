![Cedge Foundry Platform](../brand/cedge-foundry-platform-card.svg)

<p align="center">
  <a href="https://www.cedge.co">Cedge öffnen</a> ·
  <a href="../getting-started/de-DE/README.md">Erste Schritte</a> ·
  <a href="#schnellstart-vollständiger-docker-stack">Docker-Schnellstart</a> ·
  <a href="../deployment/de-DE/source-deployment.md">Quellcode-Bereitstellung</a> ·
  <a href="#repository-struktur">Architektur</a> ·
  <a href="#lizenz">Lizenz</a> ·
  <a href="https://www.linkedin.com/company/cedgeco">LinkedIn</a> ·
  <a href="mailto:info@cedge.co">Kontakt</a>
</p>

<p align="center"><strong>Source-available</strong> · Docker-first · Verwaltete Ontologie · KI-Betrieb</p>

<p align="center">
  <a href="../../README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文（中国大陆）</a> ·
  <a href="README.zh-HK.md">繁體中文（香港）</a> ·
  <strong>Deutsch</strong> ·
  <a href="README.fr-FR.md">Français</a>
</p>

Cedge Foundry Platform ist eine verwaltete Daten- und Betriebsplattform auf Basis
von Node.js, TypeScript, React, PostgreSQL, Redis, Milvus und
MapLibre-kompatiblen Diensten. Browseranwendung und API verwenden dieselben
Identitäts-, Mandanten-, Ontologie- und Speicherverträge.

Diese öffentliche Distribution enthält weder den privaten `client`-Verzeichnisbaum
noch kundenspezifische Bereitstellungshandbücher oder private Testdaten zur
Baukostenberechnung.

## Plattform im Überblick

- **Ontologieorientierter Betrieb** — Objekte, Beziehungen, Aktionen und
  kontrollierte Workflows bilden eine gemeinsame Betriebsebene.
- **Vernetzte Datengrundlage** — Unternehmensquellen werden über kontrollierte
  Konnektoren und explizite Rückschreibrichtlinien aufgenommen und synchronisiert.
- **Produktive KI** — Agenten, Modelle, Retrieval, Evaluation, Freigaben und
  Beobachtbarkeit bleiben in die betriebliche Governance eingebunden.
- **Ein Plattformvertrag** — Browser, API, Automatisierung und künftige mobile
  Clients teilen Identität, Mandantenkontext, Autorisierung und dauerhafte Speicherung.

## Repository-Struktur

```text
apps/api             API und produktiver Webhost
apps/foundry-web     React/Vite-Browseranwendung
apps/connectors      verwaltete Konnektor-Runtimes
packages             gemeinsame Verträge, SDKs und Runtime-Pakete
tools                Werkzeuge für Build, Qualität, Datenbank und Betrieb
```

## Voraussetzungen

- Git
- Node.js `22.12+` oder `24+` (Node.js 24 wird empfohlen)
- npm `11.x`
- Docker Desktop oder Docker Engine mit Compose v2
- PowerShell 7 unter Windows für die verwalteten Entwicklungsbefehle

Übertragen Sie niemals `.env`, `.env.docker`, `compose.env`, `.secrets/`,
Datenbanksicherungen oder Anbieterzugangsdaten in Git. Die Initialisierung erzeugt
lokale Geheimnisse; die entsprechenden Dateien werden von Git ignoriert.

## Schnellstart: vollständiger Docker-Stack

Sie möchten Cedge zunächst ausprobieren? Öffnen Sie
**[www.cedge.co](https://www.cedge.co)**. Für eine vollständige lokale Umgebung
verwenden Sie den folgenden Docker-Ablauf.

In PowerShell ausführen:

```powershell
git clone <your-repository-url> foundry-platform
Set-Location foundry-platform
npm ci
npm run docker:init
docker compose --env-file compose.env up -d --build
npm run docker:status
```

Öffnen Sie <http://127.0.0.1:8790/foundry>. Der API-Gesundheitsstatus ist unter
<http://127.0.0.1:8790/api/health> verfügbar.

Der Standard-Stack startet die Anwendung, PostgreSQL, Redis, Milvus und den
zugehörigen Objektspeicher. Der erste Image-Download und Build kann mehrere
Minuten dauern. Kartenressourcen werden nicht mit diesem Repository verteilt.
Das optionale Compose-Profil `maps` erwartet extern bereitgestellte Dateien unter
`.local/map-tiles` oder den entsprechenden `PLATFORM_*`-Pfadvariablen.

Stack beenden, ohne Daten zu löschen:

```powershell
docker compose --env-file compose.env down
```

Fügen Sie `--volumes` nur hinzu, wenn Sie lokale Datenbanken und andere Daten in
benannten Volumes bewusst löschen möchten.

## Empfohlener Entwicklungsmodus

Für die tägliche Entwicklung laufen API und Vite-Webserver auf dem Host, während
Docker PostgreSQL, Redis und Milvus betreibt. So bleiben Frontend-Neuladen und
API-Debugging schnell, während die Docker-Datenbank die maßgebliche Datenquelle ist.

```powershell
npm ci
npm run docker:init
npm run runtime:dev:start
npm run runtime:dev:status
```

Entwicklungsadressen:

- Web/Vite: <http://127.0.0.1:5174/foundry?section=overview>
- API: <http://127.0.0.1:8790>
- Bereitschaft: <http://127.0.0.1:8790/api/ready>

Der Runtime-Manager beendet die containerisierte Anwendung, bevor die Host-API
gestartet wird. Dadurch hat Port `8790` genau einen Besitzer. Protokolle und Status
liegen unter `.platform/development-runtime/`.

```powershell
npm run runtime:dev:restart
npm run runtime:dev:stop
```

Erstellen Sie auf Systemen ohne Windows `compose.env`, `.env` und `.env.docker`
aus den eingecheckten Beispielen, ersetzen Sie alle `change-this-*`-Werte und
starten Sie Infrastruktur und Hostprozesse getrennt:

```bash
docker compose --env-file compose.env up -d postgres redis milvus-etcd milvus-minio milvus-standalone
npm --prefix apps/api run build
npm start
```

```bash
npm run foundry:dev
```

## Aus dem Quellcode erstellen und starten

Die vollständige Konfiguration von Datenbankrollen, externem PostgreSQL,
Redis/Milvus und der optionalen Martin/PostGIS/Nominatim-Kartenplattform ist in der
[Quellcode-Bereitstellungsanleitung](../deployment/de-DE/source-deployment.md) beschrieben.

Bei laufender Infrastruktur und konfigurierter lokaler Umgebung:

```powershell
npm ci
npm run build
npm run db:schema:status
npm start
```

`npm run build` erstellt gemeinsame Pakete, Browseranwendung, Node-Runtime und API
und führt anschließend die TypeScript-Prüfungen aus. `npm start` stellt die
kompilierten API- und Webressourcen unter <http://127.0.0.1:8790> bereit.

Verwenden Sie `npm run db:schema:apply` nur für eine Datenbank, die tatsächlich
migriert werden soll. Führen Sie niemals einen Schema-Neuaufbau gegen dauerhafte
Daten ohne geprüfte Sicherung und ausdrückliche Freigabe aus.

## Ersten Administrator anlegen

Der Seed-Befehl liest Umgebungsvariablen und lädt `.env` nicht automatisch.
Laden Sie die lokale Umgebung in PowerShell und geben Sie das neue Passwort nur
für diese Befehlssitzung an:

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

Gemeinsam genutzte und produktive Systeme sollten einen Secret Manager und eine
eingeschränkte Migrationsidentität anstelle einer interaktiven Shell verwenden.

## Validierung

Führen Sie vor dem Einreichen von Änderungen die wichtigsten Prüfungen aus:

```powershell
npm run check
npm run build
npm run foundry:unit
npm run healthcheck
```

`healthcheck` benötigt eine laufende API. Tests für Konnektoren, Browser,
PostgreSQL, Karten und externe Anbieter benötigen gegebenenfalls die jeweiligen
Dienste. Ein erfolgreicher statischer Build bestätigt diese Integrationen nicht.

## Konfiguration und Sicherheit

- Modell- und Konnektorschlüssel bleiben serverseitig und gehören nie in Browsercode.
- Reale Schreibvorgänge bleiben deaktiviert, bis Konnektor und Freigaberichtlinie getestet sind.
- Lokale Ports werden an Loopback gebunden, sofern der Fernzugriff nicht durch TLS und Firewall geschützt ist.
- Mandanteneigene Persistenz benötigt sowohl Organisations- als auch Space-Kontext.
- Vor dem Speichern sensibler Modellzugangsdaten ist bei entsprechender Richtlinie eine starke Authentifizierung einzurichten.

Vorlagen sind `.env.example`, `.env.docker.example` und `compose.env.example`.
Allgemeine Containerabläufe sind in [`docs/docker.md`](../docker.md) beschrieben.

## Lizenz

Cedge Foundry Platform ist unter der
[Cedge Foundry Platform Modified Apache License 2.0](../../LICENSE) source-available.
Sie ist weder die unveränderte Apache License 2.0 noch eine von der OSI anerkannte
Open-Source-Lizenz.

- Einzelpersonen und Organisationen mit höchstens 10 Millionen US-Dollar
  konsolidiertem Jahresumsatz dürfen die Plattform gemäß den Community-Bedingungen nutzen und verändern.
- Größere Organisationen, Betreiber mandantenfähiger Plattformen, White-Label-Nutzer,
  Wiederverkäufer und Managed-Platform-Anbieter benötigen eine
  [kommerzielle Lizenz](../legal/COMMERCIAL-LICENSE.md).
- Cedge-Logos und Hinweise im Frontend dürfen unter den Community-Bedingungen
  nicht entfernt oder verändert werden; siehe [TRADEMARKS.md](../legal/TRADEMARKS.md).

> [!NOTE]
> Für kommerzielle Lizenzen, Unternehmensbereitstellungen, White-Label-Nutzung,
> Partnerschaften oder andere geschäftliche Anfragen wenden Sie sich an
> **[info@cedge.co](mailto:info@cedge.co)** oder über
> **[CedgeCo auf LinkedIn](https://www.linkedin.com/company/cedgeco)**.

Komponenten von Drittanbietern unterliegen ihren jeweiligen Lizenzen und Hinweisen.
