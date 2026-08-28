# Worker Result Query Runtime Handler Boundary

Date: 6-25

## Purpose

This gate defines the runtime handler between simulation HTTP routes and the worker result query service.

The handler owns one boundary only:

```text
runId + project scope -> visible run evidence -> worker result query service
```

It keeps project-scoped visibility out of the low-level result query service while avoiding coupling to UI, scheduler loops, replay payload loading, worker execution, metrics writes, or real-world objects.

## Position

The worker result query flow is split into three layers:

```text
route contract
runtime handler
query service
```

The route contract parses HTTP paths, query strings, and access checks.

The runtime handler loads the scoped run record through the simulation ledger.

The query service reads result records through keyed worker result store operations.

## Inputs

Get one result:

```text
runId
resultId
optional jobId
optional project scope
```

List results for one worker job:

```text
runId
jobId
optional limit
optional project scope
```

List results for one run tick:

```text
runId
tickIndex
optional limit
optional project scope
```

The current actor may be passed through the route layer, but this handler does not interpret actor policy directly.

## Runtime Flow

Every read follows the same order:

```text
1. load the run from the ledger with the supplied project scope
2. return 404 if the run is missing or not visible in that scope
3. delegate to the worker result query service with the visible run id
```

The handler must never return results for a run before the scoped run evidence has been loaded.

## Performance Boundary

The handler performs one scoped run lookup before each result query.

It does not:

- scan worker results
- read replay payload bodies
- load scheduler state
- query pending recovery state
- walk job queues
- hydrate real-world objects

Bounded result reads and limit clamping remain owned by the worker result query service.

## Failure Boundary

If the run is not visible, the handler returns a stable `404` service error.

Malformed result ids, job ids, tick indexes, and limits remain service-level validation concerns. The route layer may parse primitive HTTP values, but final query validation stays below the handler.

## Non Goals

This gate does not add:

- HTTP route matching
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
apps/api/src/platform/simulation/simulation_worker_result_query_runtime_handler.ts
apps/api/src/platform/simulation/simulation_worker_result_query_runtime_handler.test.ts
```

Acceptance criteria:

- each handler method loads the scoped run before delegating
- missing or invisible runs return a stable 404 error
- get-result delegates `runId`, `resultId`, and optional `jobId`
- list-by-job delegates `runId`, `jobId`, and optional `limit`
- list-by-tick delegates `runId`, `tickIndex`, and optional `limit`
- the handler does not read replay payloads, scheduler state, queue state, metrics, or real-world objects
- all touched files stay below 1000 lines
