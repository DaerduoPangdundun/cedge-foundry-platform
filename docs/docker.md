# Docker And Local Development Runtime

Last reviewed: 2026-07-23.

This repository has two supported runtime modes. They share the same Docker
infrastructure and persistent volumes, but only one application runtime may own
host port `8790` at a time.

| Mode | Frontend | API | Infrastructure | Browser URL |
| --- | --- | --- | --- | --- |
| Full Docker/deployment | Built frontend in `foundry-platform-app` | Compiled Node API in `foundry-platform-app` | Docker | `http://127.0.0.1:8790` |
| Local development | Vite on the Windows host | Node API on the Windows host | Docker | `http://127.0.0.1:5174` |

Customer-specific cloud deployment runbooks are excluded from the public
distribution. The generic Compose definitions use full Docker mode; Vite and
host Node processes are never part of a cloud runtime.

## Initialize Runtime Configuration

From the repository root:

```powershell
npm run docker:init
```

This creates/reuses the ignored `compose.env` and `.env.docker` files and aligns
the host `.env` database URL with the Compose PostgreSQL host port. Always use
the repository npm scripts or pass `--env-file compose.env` explicitly. Plain
`docker compose up` can silently use placeholder credentials that do not match
an existing PostgreSQL volume.

Container processes use Docker DNS names:

```text
FOUNDRY_DATABASE_URL=postgresql://...@postgres:5432/foundry_platform
PLATFORM_REDIS_URL=redis://redis:6379/0
MILVUS_ADDRESS=milvus-standalone:19530
MILVUS_HEALTH_URL=http://milvus-standalone:9091/healthz
MODEL_RUNTIME_URL=http://model-runtime:8801
```

Host processes use published loopback ports instead:

```text
FOUNDRY_DATABASE_URL=postgresql://foundry_platform:<compose.env password>@127.0.0.1:5432/foundry_platform
PLATFORM_REDIS_URL=redis://127.0.0.1:6379/0
MILVUS_ADDRESS=127.0.0.1:19530
MILVUS_HEALTH_URL=http://127.0.0.1:9091/healthz
MODEL_RUNTIME_URL=http://127.0.0.1:8801
```

The database name, user, and password in host `.env` must match `compose.env`.
Do not use Docker-only names such as `postgres` from a Windows host process.

The initializer restricts `.env`, `.env.docker`, and `compose.env` to the
current Windows user. Reapply and verify that ACL without changing file
contents:

```powershell
npm run docker:secrets:protect
```

Before Compose startup, `npm run docker:secrets:stage` atomically derives nine
service-scoped files under ignored `.platform/docker-secrets/`, sets mode
`0600`, and applies the same current-user-only Windows ACL. The application
loads the ACL-protected `.env.docker` plus a generated database/Redis overlay
only when Node starts; those values are not persisted in Docker `Config.Env`.
The migration container receives separate migration-role and runtime-role
password files; the development runtime manager stages them automatically.
PostgreSQL and MinIO consume native
`*_FILE` settings; Redis reads a secret configuration file; Martin and Milvus
load only their granted secret files before replacing the shell with the
service process. Those infrastructure services and the one-shot migration
container therefore do not carry their listed credentials in Docker's
persisted container environment. Application-container credentials are
governed separately.

`npm run docker:bundle` exports redacted example env files by default. The
`-IncludeSecrets` switch is reserved for an explicitly selected deployment
directory; when used, the exporter removes inherited ACLs from the copied env
files, stages the nine required `.platform/docker-secrets/` files, and grants
only the current Windows user access. A redacted bundle intentionally omits
those files and is not startable until an operator provisions them. Never
select a drive root or a shared staging directory as that boundary.

## Full Docker Mode

Use this for production-style local validation and image verification:

```powershell
Set-Location C:\path\to\foundry_platform
npm run docker:up
npm run docker:status
```

The application image contains both the compiled API and the built
`foundry-web` frontend. One Node process serves API routes, the Agent Proxy
WebSocket endpoint, and frontend static files. There is no Vite hot module
replacement in this mode.

The Dockerfile pins both Node stages to the same multi-platform sha256 digest.
Dependency lock entries retain npm integrity hashes but intentionally omit
registry tarball URLs, so `.npmrc` and the Docker build's governed
`NPM_CONFIG_REGISTRY` remain authoritative. Refreshing the Node digest or npm
lock therefore requires a complete image build and architecture check.
`.dockerignore` excludes real env files, `compose.env`, `.secrets`, `.platform`,
and other local runtime state before the build context is sent to BuildKit.

Expected containers:

```text
foundry-platform-app
foundry-platform-postgres
foundry-platform-redis
foundry-platform-milvus
foundry-platform-milvus-minio
foundry-platform-milvus-etcd
foundry-platform-model-runtime
```

A healthy end-to-end runtime must include `foundry-platform-app` and
`foundry-platform-postgres`; seeing only Redis or Milvus does not prove that the
backend is running.

Container health uses `GET /api/ready`, not only `/api/health`. Readiness is
`200` only after runtime initialization completes; it becomes `503` as soon as
SIGTERM/SIGINT drain starts. The process then stops schedulers and ingress,
waits for in-flight work, closes Redis and PostgreSQL, and exits within
`PLATFORM_SHUTDOWN_TIMEOUT_MS` (default `30000`). A timeout or close failure
produces a non-zero exit so an orchestrator cannot mistake a forced stop for a
clean rolling deployment.

After code changes, rebuild and recreate the application container:

```powershell
npm run docker:rebuild:app
```

For environment-only changes:

```powershell
npm run docker:restart:app
```

Successful tests or typechecks do not load new code into an already-running
container. Verify the actual recreation and health response.

## Image security evidence

`npm run docker:build` requests BuildKit SPDX SBOM and maximum provenance
attestations for the application image. After a successful build, generate the
local evidence bundle and enforce the vulnerability gate:

```powershell
npm run docker:image:security
```

The command writes an SPDX SBOM, a complete SARIF vulnerability report, an
image metadata record, and a separate fixable Critical/High SARIF gate under
ignored `.platform/image-security/`. The gate fails closed when Docker Scout is
unavailable, the image is absent, evidence generation fails, or any
Critical/High vulnerability with an available fix remains. Unfixed findings
remain visible in the complete report and must not be silently suppressed.

Production images do not retain npm, npx, Corepack, or SUID/SGID bits. The
application runs as the configured non-root identity on a read-only root
filesystem with all Linux capabilities dropped and privilege escalation
disabled. `/tmp` is an isolated `noexec,nosuid,nodev` tmpfs. Configure the
deployment-specific identity and tmpfs bound through
`PLATFORM_APP_RUNTIME_USER` and `PLATFORM_APP_TMPFS_SIZE`; the defaults are
documented in `compose.env.example`.

## Local Development Mode

Use this for frontend HMR and faster host-side API iteration. The managed
development runtime stops only the app container, keeps all infrastructure in
Docker, builds the canonical API, starts both host processes, records their
actual listener PIDs, and verifies storage ownership:

```powershell
Set-Location C:\path\to\foundry_platform
npm run runtime:dev:start
```

The command is idempotent: it adopts an already healthy canonical API or Vite
listener, but refuses to overwrite an unrelated process on ports `8790` or
`5174`. Runtime state and stdout/stderr logs are kept under the ignored
`.platform/development-runtime/` directory.

Use the lifecycle commands instead of manually finding or killing Node
processes:

```powershell
npm run runtime:dev:status
npm run runtime:dev:restart
npm run runtime:dev:stop
```

`stop` leaves PostgreSQL, Redis, and Milvus running. `restart` performs a fresh
API build before starting the processes, so the running API cannot silently
lag behind checked source. For recovery when the existing API build is already
known to be current, the manager also accepts `-SkipBuild` when invoked
directly.

The equivalent manual infrastructure sequence is retained for diagnosis:

```powershell
Set-Location C:\path\to\foundry_platform
docker compose --env-file compose.env stop foundry-platform-app
docker compose --env-file compose.env up -d `
  postgres redis milvus-etcd milvus-minio milvus-standalone model-runtime
```

Start the host API in one terminal only when diagnosing the managed launcher:

```powershell
Set-Location C:\path\to\foundry_platform
npm --prefix apps/api run dev
```

Start Vite in a second terminal:

```powershell
Set-Location C:\path\to\foundry_platform
npm --prefix apps/foundry-web run dev
```

Open `http://127.0.0.1:5174`. Vite proxies `/api` to
`http://127.0.0.1:8790`.

Frontend edits use Vite HMR. The current API `dev` script builds once and starts
the compiled Node server; it is not a backend watch process. After API, shared
contract, or server-side connector edits, stop the API with `Ctrl+C` and rerun
the API dev command. Do not run the host API and `foundry-platform-app`
simultaneously because they compete for port `8790` and may run different code
versions against the same database.

Verify development mode:

```powershell
npm run docker:status:dev
```

This mode-aware check requires PostgreSQL, Redis, and Milvus to be healthy in
Docker, confirms that `foundry-platform-app` is stopped so it cannot compete
with the host API, verifies the API is using PostgreSQL at `127.0.0.1`, and
checks the Vite frontend on port `5174`.

To return to full Docker mode, stop the managed host runtime and rebuild the
app container:

```powershell
npm run runtime:dev:stop
npm run docker:rebuild:app
```

## Storage Ownership And Safety

Images and persistent state have separate lifecycles:

- `foundry_platform_postgres_data` at `/var/lib/postgresql` owns relational and
  control-plane state.
- `foundry_platform_redis_data` owns durable Redis append-only state.
- `foundry_platform_state` at `/app/.platform` owns runtime artifacts.
- `foundry_platform_foundry_state` at `/app/.foundry` owns app-root state such
  as the generated Notepad collaboration signing secret.
- `foundry_platform_model_artifacts` owns trained model artifacts.
- the Milvus, MinIO, and etcd volumes own vector data and metadata.

Rebuilding or replacing `foundry-platform-app` does not recreate these volumes.
Never use `docker compose down -v`, `docker volume prune`, or manual volume
deletion for a normal update or development-mode switch.

The map database image and active data volume are independently configurable
through `PLATFORM_MAP_POSTGIS_IMAGE` and `PLATFORM_MAP_POSTGIS_VOLUME_NAME`.
The Alpine image must not be pointed directly at a data directory initialized
by a glibc-based image: PostgreSQL records libc collation metadata that Alpine
cannot safely refresh in place. Migrate through a logical dump/restore into a
new named volume, verify PostgreSQL/PostGIS and the Martin catalog, and retain
the source volume until rollback is no longer required. The current local
default uses `foundry_platform_map_postgis_data_v2`; the former Debian volume
is deliberately not deleted by normal lifecycle commands.

Third-party service image defaults are immutable digests. Override
`PLATFORM_MARTIN_IMAGE`, `MILVUS_ETCD_IMAGE_TAG`, or
`PLATFORM_MAP_POSTGIS_IMAGE` only with a tested version and digest; a mutable
tag is rejected by the configuration contract.

Create a verified custom-format PostgreSQL backup before schema or storage
maintenance:

```powershell
npm run docker:backup
npm run docker:backup:map
```

Backups are written under ignored `backups/postgres/` as authenticated
`*.dump.enc` files and reported with a SHA-256 hash. The backup payload uses
AES-256-GCM with a scrypt-derived key; the plaintext dump exists only as a
bounded temporary file and is removed whether the operation succeeds or
fails. Configure a unique `PLATFORM_BACKUP_ENCRYPTION_KEY` of at least 32
bytes in the backup worker environment. `npm run docker:init` creates and
reuses a random local key. Store a protected recovery copy of this key outside
the database and backup directory; losing it makes encrypted backups
unrecoverable.

`config/platform-postgres-backup-policy.json` defines a 24-hour RPO, a
15-minute RTO, encrypted-backup enforcement, and the minimum number of
restore-verified copies. The administrator backup inventory reports the age of
the newest backup, the latest measured restore duration, encryption coverage,
and an aggregate protection-ready result. A missing measured restore duration
is `unknown`, not a successful RTO claim.

Verify that the newest backup can actually be restored into an isolated,
temporary database inside the same Docker PostgreSQL service:

```powershell
npm run docker:backup:verify-restore
npm run docker:backup:map:verify-restore
```

The verification authenticates and decrypts the newest encrypted backup,
performs a real `pg_restore` in a no-network disposable Docker volume, confirms
that application tables are present, prints the encrypted backup hash and table
count, and drops the temporary database, disposable volume, and temporary
plaintext file before exiting. It never restores over the live
`foundry_platform` database. Legacy `.dump` files remain readable for migration
but produce a warning. To verify a specific dump, pass its path after `--`.

Preview or apply authenticated migration of historical plaintext backups:

```powershell
npm run docker:backup:migrate-legacy
npm run docker:backup:migrate-legacy:apply
```

Apply mode encrypts each legacy dump, decrypts it to a temporary file, compares
the round-trip SHA-256 with the original, writes a new encrypted manifest, and
only then removes the plaintext source. Failed migrations retain the source.

The map PostGIS database is backed up separately under
`backups/map-postgres/`; it is not contained in the primary platform dump.
Map restore verification compares exact row counts for every non-system base
table after restoring into the same no-network disposable-volume boundary.

## Runtime Checks

```powershell
docker ps --format "table {{.Names}}\t{{.Image}}\t{{.Ports}}"
npm run docker:status
curl.exe -fsS http://127.0.0.1:8790/api/health
Test-NetConnection 127.0.0.1 -Port 5432
Test-NetConnection 127.0.0.1 -Port 6379
Test-NetConnection 127.0.0.1 -Port 19530
```

For platform control-plane behavior, PostgreSQL is authoritative. Redis owns
explicit cache, admission-control, collaboration, and pub/sub capabilities.
Milvus is the vector store for platform indexes and long-turn-memory retrieval.
The Agent proxy is a separate network-only runtime; it connects outbound to the
API WebSocket and never replaces the Foundry Worker connector execution path.
