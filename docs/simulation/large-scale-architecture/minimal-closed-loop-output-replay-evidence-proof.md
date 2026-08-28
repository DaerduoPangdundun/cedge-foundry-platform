# Minimal Closed Loop Output Replay Evidence Proof

Date: 6-26

## Purpose

This gate proves that the minimal worker closed loop does more than create a result record.

After a worker callback is accepted, the same flow must also persist replay evidence and resolve it through the output replay query runtime handler.

The proof stays internal to the API test harness:

```text
worker callback -> output replay writer -> output replay query handler -> source-chain outcome
```

It does not expose a new HTTP route, UI surface, scheduler path, recovery mutation, or real-world object bridge.

## Why This Exists

The worker result query route proves durable result metadata can be read.

The output replay query runtime handler proves replay evidence can be found and normalized for one result.

The minimal closed-loop proof shows those two paths are connected by the actual callback flow instead of by test-only record insertion.

## Runtime Boundary

The test harness may use an in-memory replay source, but it must implement the same two interfaces used by production paths:

```text
putWorkerOutputReplay
loadWorkerOutput
```

The callback runtime receives the source as a writer.

The replay query runtime receives the same source as a source-chain member.

## Expected Outcome

For a callback that commits immediately, the result record may already be `committed` by the time replay is queried.

That is acceptable. The replay query should still prove:

```text
the source was invoked
the replay envelope was found
the envelope was normalized
the source-chain attempt evidence was returned
```

The semantic replay outcome can be `skipped` for already committed result records because this gate is a read proof, not a second commit path.

## Non Goals

This gate does not add:

- HTTP replay route
- UI replay viewer
- replay payload expansion on result list responses
- pending recovery mutation
- scheduler loop
- worker execution
- metrics writes
- PostgreSQL schema changes
- real-world object reads or writes

## Code Gate

The implementation should update:

```text
apps/api/src/routes/simulation_worker_closed_loop_test_helpers.ts
apps/api/src/routes/simulation_worker_minimal_closed_loop.test.ts
```

Acceptance criteria:

- the closed-loop callback runtime receives an output replay writer
- the same replay evidence can be resolved through the output replay query runtime handler
- the test asserts source-chain attempt evidence, not only result metadata
- no HTTP route, UI, scheduler, recovery mutation, or real-world bridge is added
- all touched files stay below 1000 lines
