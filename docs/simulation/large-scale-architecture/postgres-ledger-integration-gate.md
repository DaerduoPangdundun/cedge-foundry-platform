# Postgres Ledger Integration Gate

Date: 2026-06-25

## Purpose

The simulation layer now has a PostgreSQL ledger schema and a dedicated
`PostgresSimulationStore`, but it is not the default runtime store yet. This
gate defines what must be proven before the platform can advertise PostgreSQL
simulation persistence as ready.

The goal is replacement confidence, not feature expansion. PostgreSQL must
first prove the same `SimulationStore` semantics as the memory store:

- scenario and run scope isolation
- atomic `commitTick`
- stale and backward tick conflict handling
- event, metric, and state query filters
- defensive copies
- stable not-found errors

## Current State

Implemented:

```text
apps/api/schema/baseline/45_simulation_runtime.sql
apps/api/src/platform/simulation/postgres_simulation_readiness.ts
apps/api/src/platform/simulation/postgres_simulation_runtime.ts
apps/api/src/platform/simulation/postgres_simulation_store.ts
apps/api/src/platform/simulation/postgres_simulation_store.integration.test.ts
apps/api/src/presets/core/platform_core_runtime_simulation_postgres.integration.test.ts
apps/api/src/routes/simulation_postgres.integration.test.ts
PLATFORM_SIMULATION_PERSISTENCE_MODE=postgres explicit composition switch
GET /api/simulations/capabilities readiness runtime/store/schema/migrations descriptor
npm run db:simulation:persistence:test
```

Still not wired:

```text
PlatformSimulationService default store
GET /api/simulations/capabilities persistence=postgres
default-on platform core runtime composition for PostgreSQL simulation
metric rollups
TimescaleDB
PostGIS
runner worker
proposal bridge
```

## Manual Gate Command

Default local tests skip the PostgreSQL integration gate. To run it explicitly,
configure a disposable or already-reviewed database, then run:

```powershell
$env:FOUNDRY_SIMULATION_POSTGRES_TEST = "1"
npm run db:simulation:persistence:test
```

The command uses `FOUNDRY_DATABASE_URL` or `DATABASE_URL`, initializes the
standard PostgreSQL baseline through `PostgresPlatformPersistenceService`, then
runs both the reusable `SimulationStore` contract suite and a route-backed
scenario/run/tick ledger flow against `PostgresSimulationStore`, then verifies
the explicit platform core runtime composition switch reports PostgreSQL-backed
simulation readiness. The route gate also proves failed project access does not
call the Postgres-backed simulation service.

## Database Safety

Use a disposable database until the gate is promoted into scheduled checks. The
test deletes rows only inside this isolated tenant scope:

```text
organizationId: simulation-postgres-contract-org
spaceId: simulation-postgres-contract-space
```

The cleanup path deletes simulation runs and scenarios for that tenant. Ledger
rows cascade from runs. The test must not delete or rewrite object index,
ontology, project-resource, action, proposal, or real-world source tables.

## Pass Criteria

The first PostgreSQL ledger gate is ready only when all of the following are
true:

```text
db:schema:status reports baseline current
45_simulation_runtime.sql is present in platform_schema_baseline
simulation tables have RLS enabled and forced
configured capabilities readiness reports store/schema/migrations ready
PLATFORM_SIMULATION_PERSISTENCE_MODE=postgres core runtime composition reports store/schema/migrations ready
failed project access does not call the Postgres-backed simulation service
FOUNDRY_SIMULATION_POSTGRES_TEST=1 npm run db:simulation:persistence:test passes
focused memory simulation tests still pass
npm --prefix apps/api run typecheck passes
npm run typecheck passes
git diff --check passes
all touched simulation files remain under 1000 lines
```

This gate includes a minimal route-level PostgreSQL test. It still does not
change runtime defaults or advertise `persistence=postgres` unless the explicit
simulation persistence switch is set.

## Failure Semantics

If the integration gate fails:

- schema errors mean the baseline module or RLS/storage modules are incomplete
- foreign-key errors usually mean a contract test created a run without a
  scenario
- conflict errors usually mean stale rows were not cleaned from the isolated
  tenant
- not-found errors usually mean tenant scope was not passed through a store
  read path
- query-order errors usually mean PostgreSQL pagination does not match the
  memory store contract

Fix the contract or store semantics first. Do not paper over failures by
special-casing PostgreSQL behavior in the service.

## Next Gate

After this integration gate passes on a real database, the next step is a
readiness-backed runtime wiring gate:

```text
run PLATFORM_SIMULATION_PERSISTENCE_MODE=postgres against a reviewed database
prove route reads stay scoped by project/resource/tenant under readiness mode
keep runtime default as memory until readiness is explicit
```

Only after that should capabilities advertise `persistence=postgres` in a
configured runtime.
