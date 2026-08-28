# Worker Output Replay Query Route Contract

Date: 6-26

## Purpose

This gate exposes output replay evidence as a read-only simulation route after the runtime handler exists.

The route answers one diagnostic question:

```text
can this worker result's replay evidence be resolved through the configured source chain?
```

It does not expose bulk replay payload browsing, mutate pending recovery, recommit ticks, start schedulers, or bridge to real-world objects.

## Route

Get replay evidence for one worker result:

```text
GET /api/simulation-runs/:runId/worker-results/:resultId/output-replay
```

The route uses simulation read access and the same `projectId` gate as other run-scoped simulation reads.

## Output

Response:

```text
kind: simulation_worker_output_replay
runId
resultId
outcome
```

`outcome` is the source-chain result from the runtime handler. It includes attempt evidence but does not add a second semantic interpretation layer.

## Ordering

The matcher only owns `GET`.

The route branch must run before generic worker result get routes so `/output-replay` is not confused with the `resultId` path.

## Non Goals

This gate does not add:

- UI
- result list payload expansion
- bulk replay browsing
- pending recovery mutation
- scheduler loop
- worker execution
- metrics writes
- PostgreSQL schema changes
- real-world object reads or writes

## Code Gate

The implementation should add:

```text
apps/api/src/routes/simulation_worker_output_replay_query_route_contract.ts
apps/api/src/routes/simulation_worker_output_replay_query_route_contract.test.ts
```

And wire the route through:

```text
apps/api/src/routes/simulation.ts
apps/api/src/http/platform_core_route_contributions.ts
apps/api/src/presets/core/platform_core_runtime_services.ts
```

Acceptance criteria:

- route contract matches the read-scoped replay evidence path
- non-GET requests are ignored by the matcher
- missing project access rejects before touching the handler
- unconfigured handler returns a stable 501 response
- closed-loop tests can read callback-written replay evidence through HTTP
- all touched files stay below 1000 lines
