# Install Cedge Foundry Platform Public Edition

[简体中文](../zh-CN/source-deployment.md)

For existing data, follow the [public database migration guide](../../../apps/api/schema/baseline/README.md).

## Docker Compose

Install Git, Node.js 24 and Docker with Compose v2. Start Docker and run these commands.

```sh
git clone https://github.com/DaerduoPangdundun/cedge-foundry-platform.git
cd cedge-foundry-platform
node tools/deployment/init_public_docker.mjs
docker compose --env-file compose.env up -d --build
docker compose --env-file compose.env ps
```

The installer generates local credentials. The stack starts PostgreSQL 18 with PostGIS, Redis, and Milvus with its backing services. Check <http://127.0.0.1:8790/api/ready> and open <http://127.0.0.1:8790/foundry/> to set up the first administrator.

Use `docker compose --env-file compose.env logs --tail=100` for startup logs. Use `docker compose --env-file compose.env down` to stop the stack and retain the named volumes.

## Build from source

Prepare Node.js 24, npm 11 and an empty PostgreSQL 18 database with PostGIS and pg_trgm available. The migration account initializes the schema and grants access to a dedicated runtime role. Run these commands from the repository root.

```sh
npm ci
npm --prefix apps/api ci
npm --prefix apps/foundry-web ci
npm --prefix packages/drawing-document-engine ci
npm run build
```

Set these variables in your shell or the Git-ignored `.env` file in the repository root. Replace the placeholders and URL-encode special characters in passwords inside the connection URLs.

```dotenv
FOUNDRY_MIGRATION_DATABASE_URL=postgresql://migration_owner:<owner-password>@127.0.0.1:5432/foundry_public
PLATFORM_POSTGRES_APP_USER=foundry_public_app
PLATFORM_POSTGRES_APP_PASSWORD=<runtime-password>
FOUNDRY_DATABASE_URL=postgresql://foundry_public_app:<runtime-password>@127.0.0.1:5432/foundry_public
PLATFORM_API_HOST=127.0.0.1
PLATFORM_API_PORT=8790
PLATFORM_PUBLIC_ORIGIN=http://127.0.0.1:8790
PLATFORM_IDENTITY_SESSION_SECRET=<random-session-secret>
PLATFORM_SECRET_MASTER_KEY=<32-random-bytes-in-base64url>
```

To generate the master key, use `node -p "require('node:crypto').randomBytes(32).toString('base64url')"`. Keep the same key across restarts so stored secrets remain readable. Apply the schema, check its status and start the public application.

```sh
npm run db:schema:apply
npm run db:schema:status
npm start
```

Open <http://127.0.0.1:8790/foundry/> to set up the first administrator. Features that use Redis, Milvus, map data or external model services require the corresponding services.

## Data sources and drawings

Test a PostgreSQL data source in **Connection settings**. Its hostname and port must be reachable from the connector runtime. The [drawing engine guide](../../../packages/drawing-document-engine/README.md) lists Python dependencies for native PDF processing. DWG features that use a separately licensed converter require a compatible installation.

Keep generated credentials and backups out of Git. Use HTTPS and managed secrets for a shared deployment.
