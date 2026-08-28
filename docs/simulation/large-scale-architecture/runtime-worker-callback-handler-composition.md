# Runtime Worker Callback Handler Composition

Date: 2026-06-25

## Purpose

The HTTP callback route now delegates normalized callbacks to an injected
handler. This gate composes that handler from existing simulation-owned
dependencies:

```text
SimulationStore
SimulationWorkerStores
optional output replay writer
handleSimulationWorkerCallback
```

The handler bridges the route adapter and service flow. It does not become a
public simulation service method and does not change worker ownership.

## Handler Order

The runtime handler performs only this orchestration:

```text
load run by callback runId and route/project scope
generate resultId and tickId
choose timestamps
call handleSimulationWorkerCallback
return callback service outcome
```

The lower callback service still owns:

```text
job lookup and job match validation
worker result decision
job lifecycle update
result record creation
optional output replay write
ledger commit for ready results
mark result committed
```

## Allowed Work

This gate may:

```text
add a simulation-owned callback handler factory
wire the factory into memory and PostgreSQL core runtime composition
reuse existing simulation store and worker stores
reuse PostgreSQL output replay writer in PostgreSQL mode
add handler tests for committed, missing run, and replay writer paths
```

## Prohibited Work

This gate must not:

```text
add idempotent callback response reconstruction
add worker auth token or signed header validation
claim or lease worker jobs
start scheduler work
add leader election
add metrics sinks or operations UI
make PlatformSimulationService public surface larger
```

## Result Identity

This first runtime handler generates `resultId` per callback attempt. Durable
idempotency will need a later response-shape gate. Until then, duplicate
callback semantics remain bounded by worker result output uniqueness in the
worker result store.

## Future Gates

After this boundary, the next safe gates are:

```text
callback idempotency response shape
worker callback auth token or signed header
output replay retention and cleanup policy
multi-instance ownership and lease design
leader election design
structured logger adapter
metrics adapter
operations UI control
```
