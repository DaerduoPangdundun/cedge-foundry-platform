# Worker Result Query Service Boundary

Date: 6-25

## Purpose

This gate introduces a simulation-owned read service for inspecting worker result records without exposing routes, UI, scheduler controls, metrics writes, replay payload reads, or real-world object access.

Worker jobs show queue state. Worker results show execution evidence after a callback has been accepted:

```text
get one result by id
list results for one worker job
list results for one run tick
```

The service sits above `SimulationWorkerResultStore` and below any runtime route handler.

## Inputs

Get requests require:

```text
resultId
```

They may also include `runId` or `jobId` to hide records from a different scope.

List-by-job requests require:

```text
jobId
```

They may include `runId` to hide records from another run.

List-by-tick requests require:

```text
runId
tickIndex
```

All list requests accept `limit`.

## Performance Boundary

The first implementation must avoid unbounded result scans. It may only use bounded store operations that are already keyed by result id, job id, or run tick.

The service must clamp excessive limits to a small maximum and reject invalid limits before touching the store.

## Scope Boundary

This service does not decide project visibility by itself. Runtime handlers must load scoped run evidence before delegating run-scoped reads.

The low-level service can still accept `runId` on get or list-by-job requests so callers can hide mismatched records even when the store returns a valid result id or job id.

## Output

Get response:

```text
kind: simulation_worker_result
result: SimulationWorkerResultRecord | null
```

List response:

```text
kind: simulation_worker_results
limit: number
results: SimulationWorkerResultRecord[]
```

List-by-tick responses also include:

```text
runId
tickIndex
```

List-by-job responses also include:

```text
jobId
```

## Non Goals

This gate does not add:

- HTTP route
- UI
- scheduler loop
- worker execution
- metrics writes
- replay payload loading
- pending recovery mutation
- PostgreSQL schema changes
- real-world object reads or writes

## Code Gate

The first implementation should add:

```text
apps/api/src/platform/simulation/simulation_worker_result_query_service.ts
apps/api/src/platform/simulation/simulation_worker_result_query_service.test.ts
```

Acceptance criteria:

- get requests require a non-empty result id
- optional run id and job id hide mismatched records
- list-by-job requires a non-empty job id and uses a bounded limit
- list-by-tick requires a non-empty run id and non-negative tick index
- excessive limits are clamped
- invalid query input fails before touching the store
- all touched files stay below 1000 lines
