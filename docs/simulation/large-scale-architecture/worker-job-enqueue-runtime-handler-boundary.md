# Worker Job Enqueue Runtime Handler Boundary

Date: 2026-06-25

## Purpose

This gate adds the runtime-facing bridge between a run id and the worker job enqueue service.

The previous enqueue service accepts already-loaded run evidence. This handler owns the narrow orchestration step:

```text
runId + scope -> ledger.getRun -> enqueueNextTickJob
```

It keeps worker job creation reusable without binding it to HTTP routes, schedulers, UI, or real-world object reads.

## Inputs

The handler receives:

- `runId`
- optional project scope
- optional `tickIndex`
- optional worker input evidence such as `inputHash` and `rulePackId`
- optional job controls such as `jobId` and `maxAttempts`

The handler does not create runs and does not advance ledger ticks.

## Dependencies

The handler depends on injected services:

```text
ledger.getRun(runId, scope)
enqueueNextTickJob(request)
```

This keeps the run loader, queue store, and future batch planner replaceable. The handler should not import route types, scheduler timers, process lifecycle adapters, or object services.

## Output

The handler returns the enqueue service envelope unchanged:

```text
kind: simulation_worker_job_enqueue
created: boolean
job: SimulationWorkerJobRecord
```

If the run is missing or not visible in the provided scope, the handler raises a stable not-found service error.

## Non Goals

This gate does not add:

- route registration
- scheduler registration
- batch enqueue
- worker pool management
- proposal bridge writes
- real-world object reads
- PostgreSQL schema changes
- metrics writes
- UI

## Performance Position

This is still a control-plane bridge. It performs one scoped run lookup and one idempotent enqueue operation.

Large-scale throughput should be introduced later through a separate bounded batch enqueue planner, not by making this handler perform unbounded scans.

## Code Gate

The first implementation should add:

```text
apps/api/src/platform/simulation/simulation_worker_job_enqueue_runtime_handler.ts
apps/api/src/platform/simulation/simulation_worker_job_enqueue_runtime_handler.test.ts
```

Acceptance criteria:

- loads run evidence with the provided scope
- delegates to the enqueue service
- preserves the enqueue service result envelope
- returns a stable not-found error for missing or invisible runs
- does not import route, timer, object service, or proposal bridge code
- all touched files stay below 1000 lines
