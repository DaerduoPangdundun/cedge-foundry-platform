# Worker Output Replay Query Runtime Handler Boundary

Date: 6-26

## Purpose

This gate adds a simulation-owned runtime handler for checking whether worker result replay evidence can still be resolved.

It answers a narrow diagnostic question:

```text
given a scoped run and worker result, what does the output replay source chain say?
```

The handler does not expose HTTP routes, load UI payloads, commit ticks, repair pending recovery state, start schedulers, or touch real-world objects.

## Position

The replay query path is intentionally separate from the result list path:

```text
scoped run evidence
worker result evidence
output replay source chain
```

The worker result query service lists durable result records.

The output replay query handler checks replay evidence for one result when a caller already knows the run and result id.

## Inputs

Resolve replay evidence for one worker result:

```text
runId
resultId
optional project scope
```

The actor may be carried by the route layer in the future, but this handler does not interpret actor policy directly.

## Runtime Flow

The handler must process each request in this order:

```text
1. validate runId and resultId
2. load the run from the ledger with the supplied project scope
3. return 404 if the run is missing or hidden by scope
4. load the worker result by resultId
5. return 404 if the result is missing or belongs to another run
6. invoke the output replay source chain with the visible run and result
```

The source chain owns missing source, unavailable source, invalid replay, mismatch, not-ready, skipped, and ready outcomes.

## Performance Boundary

The handler performs one scoped run lookup, one keyed result lookup, and one bounded source-chain pass.

It does not:

- list worker results
- scan replay payloads
- read pending recovery retry queues
- write scheduler state
- write metrics
- commit ledger ticks
- hydrate real-world objects

## Output

The response shape is internal and route-neutral:

```text
kind: simulation_worker_output_replay
runId
resultId
outcome
```

`outcome` is the existing `SimulationWorkerOutputReplaySourceChainOutcome`, preserving source attempt evidence without adding a new semantic layer.

## Non Goals

This gate does not add:

- HTTP route matching
- UI
- result list payload expansion
- pending recovery mutation
- worker execution
- queue mutation
- metrics writes
- PostgreSQL schema changes
- real-world object reads or writes

## Code Gate

The implementation should add:

```text
apps/api/src/platform/simulation/simulation_worker_output_replay_query_runtime_handler.ts
apps/api/src/platform/simulation/simulation_worker_output_replay_query_runtime_handler.test.ts
```

Acceptance criteria:

- missing run id and result id fail before store access
- missing or hidden runs return a stable 404 error
- missing or mismatched results return a stable 404 error
- source chain is not invoked until run and result evidence are visible
- successful calls return the source-chain outcome and attempt evidence
- the handler does not commit ticks, mutate retry state, start schedulers, or access real-world objects
- all touched files stay below 1000 lines
