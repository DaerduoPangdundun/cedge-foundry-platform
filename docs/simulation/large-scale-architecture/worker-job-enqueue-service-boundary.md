# Worker Job Enqueue Service Boundary

Date: 2026-06-25

## Purpose

This gate introduces a simulation-owned service for turning a run/tick target into a queued worker job. It sits between run orchestration and the worker job store.

The boundary is intentionally narrow:

- It accepts already-loaded run evidence.
- It creates at most one active worker job for the next tick.
- It does not read real-world objects.
- It does not write real-world objects.
- It does not start a scheduler loop or worker pool.
- It does not expose a new HTTP route.

## Inputs

The service receives:

- `run`: an existing simulation run record.
- `tickIndex`: optional; defaults to `run.currentTick + 1`.
- `inputHash`: optional worker input evidence.
- `rulePackId`: optional rule pack evidence.
- `maxAttempts`: optional retry budget for the worker job.

The first code gate only allows `tickIndex === run.currentTick + 1`. Large prefetch windows are a separate future boundary because they change backpressure, fairness, and result ordering semantics.

## Store Contract

The service only depends on the worker job store methods:

```text
listJobs({ runId, scenarioId, tickIndex, status: activeStatuses }, 1)
createJob(job)
```

Active statuses are:

```text
queued
leased
retry_wait
```

If an active job already exists for the same run and tick, enqueue returns that job as an idempotent result instead of creating a duplicate.

## Output

The service returns a stable envelope:

```text
kind: simulation_worker_job_enqueue
created: boolean
job: SimulationWorkerJobRecord
```

`created=false` means the request was valid but an active job already existed.

## Non Goals

This gate does not add:

- batch enqueue
- priority queues
- worker pool management
- HTTP route registration
- PostgreSQL schema changes
- metrics writes
- UI
- proposal bridge integration
- real-world object reads or writes

## Performance Position

This is a control-plane service, not the final throughput engine. The point is to stabilize idempotency and tick ordering before adding batch queues or external brokers.

Later high-throughput gates can replace the store implementation or wrap this service with bounded batch planning, but they should preserve:

- one active job per run/tick
- explicit next-tick ordering unless a prefetch boundary is approved
- no direct coupling to real-world object storage

## Code Gate

The first implementation should add:

```text
apps/api/src/platform/simulation/simulation_worker_job_enqueue_service.ts
apps/api/src/platform/simulation/simulation_worker_job_enqueue_service.test.ts
```

Acceptance criteria:

- created/running runs can enqueue exactly their next tick.
- terminal runs are rejected.
- non-next ticks are rejected.
- existing active jobs are reused.
- created jobs are queued with attempt `0`.
- all touched files stay below 1000 lines.
