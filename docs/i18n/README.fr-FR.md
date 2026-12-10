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

## Installer l’édition publique

Le [guide d’installation](../deployment/fr-FR/source-deployment.md) indique les étapes à jour pour Docker, le code source et la base de données.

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
