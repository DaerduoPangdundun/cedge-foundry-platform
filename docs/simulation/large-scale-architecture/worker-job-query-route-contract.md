# Worker Job Query Route Contract

Date: 2026-06-25

## Purpose

This gate exposes read-only worker job observation through thin HTTP routes:

```text
GET /api/simulation-runs/:runId/worker-jobs
GET /api/simulation-runs/:runId/worker-jobs/:jobId
```

The routes delegate to the scoped runtime query handler. They do not read the worker store directly.

## Access

Both routes require simulation read access. When authentication is attached, the request must include the project scope just like other simulation read routes.

The runtime handler performs a second run visibility check through:

```text
ledger.getRun(runId, scope)
```

This keeps worker job observation from bypassing run scope.

## Query Parameters

The list route accepts:

```text
limit
status
tickIndex
```

`status` may be provided more than once. The route validates status names before delegating.

The get route accepts no query filters beyond normal scope filters.

## Output

List output:

```text
kind: simulation_worker_jobs
runId: string
limit: number
jobs: SimulationWorkerJobRecord[]
```

Get output:

```text
kind: simulation_worker_job
job: SimulationWorkerJobRecord | null
```

## Non Goals

This gate does not add:

- UI
- metrics store writes
- scheduler behavior
- worker execution
- queue mutation
- PostgreSQL schema changes
- real-world object reads or writes

## Code Gate

The first implementation should add:

```text
apps/api/src/routes/simulation_worker_job_query_route_contract.ts
apps/api/src/routes/simulation_worker_job_query_route_contract.test.ts
```

And update:

```text
apps/api/src/routes/simulation.ts
apps/api/src/routes/simulation_worker_routes.test.ts
apps/api/src/http/platform_core_route_contributions.ts
apps/api/src/presets/core/platform_core_runtime_services.ts
```

Acceptance criteria:

- route contract distinguishes list and get routes
- non-GET requests return 405
- missing project scope fails before calling the query handler
- configured handler receives actor, runId, scope, and normalized filters
- missing handler returns a stable 501
- all touched files stay below 1000 lines
