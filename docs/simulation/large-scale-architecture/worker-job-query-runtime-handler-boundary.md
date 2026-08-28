# Worker Job Query Runtime Handler Boundary

Date: 2026-06-25

## Purpose

This gate adds the runtime-facing bridge for scoped worker job reads.

The query service can list and get worker jobs from the worker job store. The runtime handler owns the run visibility check:

```text
runId + scope -> ledger.getRun -> worker job query service
```

It keeps worker job observability project-scoped before any HTTP route or UI is introduced.

## Inputs

List input:

```text
runId
scope
limit
status
tickIndex
```

Get input:

```text
runId
jobId
scope
```

The handler does not accept arbitrary unscoped queue queries.

## Runtime Semantics

For every request, the handler must first load the run through:

```text
ledger.getRun(runId, scope)
```

If the run is missing or invisible in that scope, it raises a stable not-found service error.

When listing, the handler passes both `runId` and the loaded run's `scenarioId` to the query service. When getting, it passes `runId` alongside `jobId` so jobs from another run are hidden.

## Non Goals

This gate does not add:

- HTTP route
- route contract
- UI
- scheduler loop
- worker execution
- metrics writes
- PostgreSQL schema changes
- real-world object reads or writes

## Code Gate

The first implementation should add:

```text
apps/api/src/platform/simulation/simulation_worker_job_query_runtime_handler.ts
apps/api/src/platform/simulation/simulation_worker_job_query_runtime_handler.test.ts
```

Acceptance criteria:

- list loads run evidence with provided scope before querying jobs
- list delegates bounded filters to the query service
- get loads run evidence with provided scope before reading a job
- missing or invisible runs return a stable not-found service error
- jobs from another run remain hidden
- all touched files stay below 1000 lines
