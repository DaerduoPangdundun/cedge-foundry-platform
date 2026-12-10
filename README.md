![Cedge Foundry Platform](docs/brand/cedge-foundry-platform-card.svg)

<p align="center">
  <a href="https://www.cedge.co">Open Cedge</a> ·
  <a href="docs/getting-started/en-US/README.md">Guided tutorials</a> ·
  <a href="#fastest-start-complete-docker-stack">Docker quick start</a> ·
  <a href="docs/deployment/en-US/source-deployment.md">Source deployment</a> ·
  <a href="#repository-layout">Architecture</a> ·
  <a href="#licence">Licence</a> ·
  <a href="https://www.linkedin.com/company/cedgeco">LinkedIn</a> ·
  <a href="mailto:info@cedge.co">Contact</a>
</p>

<p align="center"><strong>Source-available</strong> · Docker-first · Governed ontology · AI operations</p>

<p align="center">
  <strong>English</strong> ·
  <a href="docs/i18n/README.zh-HK.md">繁體中文（香港）</a> ·
  <a href="docs/i18n/README.zh-CN.md">简体中文（中国大陆）</a> ·
  <a href="docs/i18n/README.de-DE.md">Deutsch</a> ·
  <a href="docs/i18n/README.fr-FR.md">Français</a>
</p>

Cedge Foundry Platform Public Edition is a self-hosted, source-available platform
for governed data, ontology, automation, and AI operations. Its web app and API
share identity, tenant, ontology, and storage contracts. The public edition uses
its own application entry points and PostgreSQL migration history.

Start with the [English installation guide](docs/deployment/en-US/source-deployment.md)
or [简体中文安装指南](docs/deployment/zh-CN/source-deployment.md). For an earlier
installation, review the [public database migration guide](apps/api/schema/baseline/README.md)
before changing the database connection.

See the [public release notes](docs/public-release-notes.md) for changes available
in this repository.

## Platform at a glance

- **Ontology-first operations** — model objects, relationships, actions, and
  governed workflows as one operational layer.
- **Connected data foundation** — ingest and synchronize enterprise sources
  through controlled connectors and explicit writeback policies.
- **Production AI** — compose agents, models, retrieval, evaluation, approvals,
  and observability without separating AI from operational governance.
- **One platform contract** — browser, API, automation, and future mobile clients
  share identity, tenancy, authorization, and durable storage.

## Repository layout

```text
apps/api                         API, production web host, and public schema
apps/foundry-web                 React/Vite browser application
apps/connectors                  governed connector runtimes
packages/shared                  API and browser contracts
packages/drawing-document-engine native PDF and drawing processing
tools                            build, quality, and database utilities
```

The production API starts from `apps/api/src/server_public.ts`. The web
application builds from `apps/foundry-web`, and the public database schema is
versioned under `apps/api/schema/baseline`. See the [contribution guide](.github/CONTRIBUTING.md)
for repository checks.

## Fastest start: complete Docker stack

Install Git, Node.js 24 and Docker with Compose v2. Start Docker and run these commands.

```sh
git clone https://github.com/DaerduoPangdundun/cedge-foundry-platform.git
cd cedge-foundry-platform
node tools/deployment/init_public_docker.mjs
docker compose --env-file compose.env up -d --build
docker compose --env-file compose.env ps
```

Check <http://127.0.0.1:8790/api/ready>, then open <http://127.0.0.1:8790/foundry/> to create the first administrator. Use `docker compose --env-file compose.env down` to stop the stack and retain the named volumes.

For a native build or an existing database, see the [English installation guide](docs/deployment/en-US/source-deployment.md) or [简体中文安装指南](docs/deployment/zh-CN/source-deployment.md).


## Licence

Cedge Foundry Platform is source-available under the
[Cedge Foundry Platform Modified Apache License 2.0](LICENSE). It is not the
unmodified Apache License 2.0 and is not an OSI-approved open-source licence.

- Individuals and organizations with no more than USD 10 million in annual
  consolidated revenue may use and modify it under the community terms.
- Larger organizations, multi-tenant platform operators, white-label users,
  resellers, and managed-platform providers require a
  [commercial licence](docs/legal/COMMERCIAL-LICENSE.md).
- Cedge logos and frontend notices may not be removed or modified under the
  community terms; see [TRADEMARKS.md](docs/legal/TRADEMARKS.md).

> [!NOTE]
> For commercial licensing, enterprise deployment, white-label use,
> partnerships, or other business enquiries, contact
> **[info@cedge.co](mailto:info@cedge.co)** or
> **[CedgeCo on LinkedIn](https://www.linkedin.com/company/cedgeco)**.

Third-party components remain subject to their own licences and notices.
