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

## Public Edition installieren

Die [aktuelle Anleitung](../deployment/de-DE/source-deployment.md) verweist auf die verifizierten Schritte für Docker, Quellcode und Datenbank.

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
