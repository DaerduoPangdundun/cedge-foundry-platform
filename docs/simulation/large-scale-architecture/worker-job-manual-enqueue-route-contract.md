# Worker Job Manual Enqueue Route Contract

Date: 2026-06-25

## Purpose

This gate exposes a thin control-plane route for manually enqueueing one worker job for a simulation run.

The route is intentionally narrow:

```text
POST /api/simulation-runs/:runId/worker-jobs/enqueue
```

It delegates to the runtime enqueue handler that already loads scoped run evidence and calls the enqueue service. It does not start a scheduler, worker pool, batch planner, or ledger commit.

## Request

The body may include:

```text
tickIndex
jobId
maxAttempts
inputHash
rulePackId
```

The route only performs basic body shape validation. The enqueue service still owns the important domain rules:

- only next tick is supported
- terminal runs cannot enqueue
- one active job per run/tick is reused idempotently

## Access

The route requires simulation write access and a project-scoped request when auth is attached.

Project, resource, organization, and space filters are read from the URL query using the same project-context helpers as the existing simulation routes.

## Output

The response is the enqueue result envelope:

```text
kind: simulation_worker_job_enqueue
created: boolean
job: SimulationWorkerJobRecord
```

`created=false` means an active job already existed and was reused.

## Non Goals

This gate does not add:

- UI controls
- automatic scheduler enqueue
- batch enqueue
- worker execution
- worker pool management
- proposal bridge writes
- metrics writes
- PostgreSQL schema changes
- real-world object reads or writes

## Runtime Wiring

Runtime presets may attach the enqueue handler as an optional simulation-owned service. The route must return a stable not-implemented response when that handler is absent rather than pretending a job was queued.

The handler should be wired with the same ledger store and worker job store mode as callback and claim handlers:

- memory simulation mode uses memory ledger and memory worker stores
- PostgreSQL simulation mode uses PostgreSQL ledger and PostgreSQL worker stores

## Code Gate

The first implementation should add:

```text
apps/api/src/routes/simulation_worker_job_enqueue_route_contract.ts
apps/api/src/routes/simulation_worker_job_enqueue_route_contract.test.ts
```

And update:

```text
apps/api/src/routes/simulation.ts
apps/api/src/routes/simulation.test.ts
apps/api/src/http/platform_core_route_contributions.ts
apps/api/src/presets/core/platform_core_runtime_services.ts
```

Acceptance criteria:

- route contract matches only the enqueue path
- non-POST requests return 405
- missing project scope fails before calling the handler
- configured handler receives actor, runId, scope, and normalized body fields
- missing handler returns a stable 501
- no scheduler, worker pool, UI, metrics, or real-world object dependency is introduced
- all touched files stay below 1000 lines
