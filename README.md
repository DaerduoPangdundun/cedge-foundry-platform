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

Cedge Foundry Platform is a governed data and operations platform built with Node.js,
TypeScript, React, PostgreSQL, Redis, Milvus, and MapLibre-compatible services.
The browser application and API share the same identity, tenant, ontology, and
storage contracts.

This public distribution does not include the private `client` tree, customer
deployment runbooks, or private engineering-cost test data.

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
apps/api             API and production web host
apps/foundry-web     React/Vite browser application
apps/connectors      governed connector runtimes
packages             shared contracts, SDKs, and runtime packages
tools                build, quality, database, and operations tooling
```

## Prerequisites

- Git
- Node.js `22.12+` or `24+` (Node.js 24 is recommended)
- npm `11.x`
- Docker Desktop or Docker Engine with Compose v2
- PowerShell 7 on Windows for the managed development commands

Do not commit `.env`, `.env.docker`, `compose.env`, `.secrets/`, database dumps,
or provider credentials. Initialization generates local secrets, and these files
are ignored by Git.

## Fastest start: complete Docker stack

Want to explore Cedge first? Open **[www.cedge.co](https://www.cedge.co)**.
To run the complete platform locally, use the Docker workflow below.

Run from PowerShell:

```powershell
git clone <your-repository-url> foundry-platform
Set-Location foundry-platform
npm ci
npm run docker:init
docker compose --env-file compose.env up -d --build
npm run docker:status
```

Open <http://127.0.0.1:8790/foundry>. API health is available at
<http://127.0.0.1:8790/api/health>.

The default stack starts the application, PostgreSQL, Redis, Milvus, and its
object store. Initial image downloads and the first build can take several
minutes. Map deployment assets are intentionally not distributed in this
repository; the optional `maps` Compose profile expects externally supplied
files under `.local/map-tiles` or the corresponding `PLATFORM_*` path variables.

Stop the stack without deleting data:

```powershell
docker compose --env-file compose.env down
```

Do not add `--volumes` unless you deliberately intend to erase local databases
and other named-volume state.

## Recommended development mode

For day-to-day work, run the API and Vite web server on the host while Docker
owns PostgreSQL, Redis, and Milvus. This gives fast frontend
reloads and direct API debugging while preserving one authoritative database in
Docker.

```powershell
npm ci
npm run docker:init
npm run runtime:dev:start
npm run runtime:dev:status
```

Development URLs:

- Web/Vite: <http://127.0.0.1:5174/foundry?section=overview>
- API: <http://127.0.0.1:8790>
- Readiness: <http://127.0.0.1:8790/api/ready>

The runtime manager stops the containerized application before starting the host
API, so port `8790` has one owner. Logs and state are written under
`.platform/development-runtime/`.

```powershell
npm run runtime:dev:restart
npm run runtime:dev:stop
```

On non-Windows systems, create `compose.env`, `.env`, and `.env.docker` from the
checked-in examples, replace every `change-this-*` value, then run infrastructure
and the two host processes separately:

```bash
docker compose --env-file compose.env up -d postgres redis milvus-etcd milvus-minio milvus-standalone
npm --prefix apps/api run build
npm start
```

```bash
npm run foundry:dev
```

## Build and run from source

For database roles, external PostgreSQL, Redis/Milvus, and the optional
Martin/PostGIS/Nominatim map stack, follow the complete
[source deployment guide](docs/deployment/en-US/source-deployment.md).

With infrastructure running and the local environment configured:

```powershell
npm ci
npm run build
npm run db:schema:status
npm start
```

`npm run build` builds shared packages, the browser application, Node runtime,
and API, then runs TypeScript checks. `npm start` serves compiled API and web
assets at <http://127.0.0.1:8790>.

Use `npm run db:schema:apply` only against a database you intend to migrate.
Never run a schema rebuild against persistent data without a verified backup and
explicit approval.

## Create the first administrator

The seed command reads environment variables; it does not load `.env`
automatically. Load the generated local environment in PowerShell and provide a
new password only for this command session:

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

Shared and production systems should use a secret manager and a scoped migration
identity instead of an interactive shell.

## Validation

Run the main gates before submitting changes:

```powershell
npm run check
npm run build
npm run foundry:unit
npm run healthcheck
```

`healthcheck` requires a running API. Connector, browser, PostgreSQL, map, and
external-provider suites may require their corresponding services; a successful
static build does not imply those integrations passed.

## Configuration and security

- Keep model and connector keys server-side; never put them in browser code.
- Keep real writes disabled until the connector and approval policy are tested.
- Bind local ports to loopback unless remote access is protected by TLS and a
  firewall.
- Set both organization and space scope for tenant-owned persistence.
- Enrol strong authentication before storing sensitive model credentials where
  policy requires it.

Templates are `.env.example`, `.env.docker.example`, and `compose.env.example`.
Generic container operations are documented in [`docs/docker.md`](docs/docker.md).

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
