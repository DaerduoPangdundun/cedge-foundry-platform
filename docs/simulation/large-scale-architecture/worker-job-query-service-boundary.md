# Worker Job Query Service Boundary

Date: 2026-06-25

## Purpose

This gate introduces a simulation-owned read service for inspecting worker jobs without exposing a route, UI, scheduler, metrics store, or worker pool.

The service provides the control-plane query semantics that later route and UI gates can reuse:

```text
list jobs for one run
get one job by id
```

It sits above the worker job store and below any runtime route handler.

## Inputs

List requests require:

```text
runId
```

Optional filters:

```text
scenarioId
status
tickIndex
limit
```

Get requests require:

```text
jobId
```

They may also include `runId` to prevent returning a job from a different run.

## Performance Boundary

The first implementation must not offer an unbounded queue scan. List queries require a run id and clamp limit to a small maximum.

This is important because the worker job table can become large long before the simulation ledger becomes large. Run-scoped access keeps later PostgreSQL and UI paths predictable.

## Output

List response:

```text
kind: simulation_worker_jobs
jobs: SimulationWorkerJobRecord[]
limit: number
runId: string
```

Get response:

```text
kind: simulation_worker_job
job: SimulationWorkerJobRecord | null
```

## Non Goals

This gate does not add:

- HTTP route
- runtime handler
- UI
- scheduler loop
- worker execution
- metrics writes
- PostgreSQL schema changes
- real-world object reads or writes

## Code Gate

The first implementation should add:

```text
apps/api/src/platform/simulation/simulation_worker_job_query_service.ts
apps/api/src/platform/simulation/simulation_worker_job_query_service.test.ts
```

Acceptance criteria:

- list requests require a non-empty run id
- list requests are bounded by default and maximum limit
- status, scenario, and tick filters are delegated to the store
- get requests require a non-empty job id
- optional run id on get hides jobs from another run
- all touched files stay below 1000 lines
