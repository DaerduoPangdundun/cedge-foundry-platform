# Worker Result Query Route Contract

Date: 6-25

## Purpose

This gate exposes worker result records through read-scoped HTTP routes after the internal service and runtime handler are already in place.

The route layer is intentionally thin:

```text
HTTP path + project access -> scoped result query handler -> result record response
```

It does not read replay payloads, mutate worker jobs, run pending recovery, start workers, write metrics, or bridge to real-world objects.

## Routes

List result records for one worker job:

```text
GET /api/simulation-runs/:runId/worker-jobs/:jobId/results
```

List result records for one run tick:

```text
GET /api/simulation-runs/:runId/ticks/:tickIndex/worker-results
```

Get one result record by id:

```text
GET /api/simulation-runs/:runId/worker-results/:resultId
```

All routes use simulation read access and the same `projectId` gate as other run-scoped simulation reads.

## Query Parameters

List routes accept:

```text
limit
```

The route parses the positive integer limit. The result query service still owns defaulting, clamping, and final validation.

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

## Ordering And Conflicts

The matcher only owns `GET` requests. Non-GET requests return `null` from the route contract so sibling worker routes can own mutations.

The result query branch must run before generic run tick routes so `/ticks/:tickIndex/worker-results` is not mistaken for unrelated tick handling.

## Non Goals

This gate does not add:

- UI
- result replay payload reads
- scheduler or recovery mutation
- worker execution
- queue mutation
- metrics writes
- PostgreSQL schema changes
- real-world object reads or writes

## Code Gate

The implementation should add:

```text
apps/api/src/routes/simulation_worker_result_query_route_contract.ts
apps/api/src/routes/simulation_worker_result_query_route_contract.test.ts
```

And wire the route through:

```text
apps/api/src/routes/simulation.ts
apps/api/src/http/platform_core_route_contributions.ts
apps/api/src/presets/core/platform_core_runtime_services.ts
```

Acceptance criteria:

- route contract matches job-list, tick-list, and get paths
- non-GET requests are ignored by the result query matcher
- missing project access rejects before touching the handler
- unconfigured handler returns a stable 501 response
- closed-loop tests can read committed and failed worker result records through HTTP
- all touched files stay below 1000 lines
