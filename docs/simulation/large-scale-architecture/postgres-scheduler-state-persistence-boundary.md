# PostgreSQL Scheduler State Persistence Boundary

Date: 2026-06-25

## Purpose

The pending recovery scheduler can now run as a default-disabled memory-scope
core runtime service. Production recovery needs durable scheduler state, but
that should arrive before and separately from claim, lease, leader election,
worker result persistence changes, metrics, routes, or UI controls.

This gate adds only PostgreSQL persistence for the scheduler state interface:

```text
SimulationWorkerPendingRecoverySchedulerStateStore
```

## Storage Shape

The first table is:

```text
platform_simulation_scheduler_state
```

It is tenant scoped by:

```text
organization_id
space_id
scheduler_key
```

The payload stores the same state shape used by the memory adapter:

```text
inProgress
lastStartedAt
lastCompletedAt
lastError
updatedAt
```

Top-level columns mirror the same fields for future observability and index
work, but this gate does not add metrics, UI, ownership, or leases.

## Allowed Work

This gate may:

```text
add the scheduler state table to the simulation baseline schema
add RLS, force RLS, reset, and storage parameter entries
add a PostgreSQL adapter for get/put scheduler state
add a skipped-by-default PostgreSQL integration gate
include the table in PostgreSQL simulation readiness evidence
```

## Prohibited Work

This gate must not:

```text
attach PostgreSQL scheduler state to core runtime services
change worker result persistence behavior
add claim or lease columns
add leader election
register routes
start the scheduler
add metrics, structured logs, or operations UI
```

## Contract Tests

The PostgreSQL integration gate should prove:

```text
missing scheduler state returns undefined
put stores and returns the state
get returns defensive copies
subsequent put replaces the state for the same tenant and scheduler key
```

The gate remains skipped unless:

```text
FOUNDRY_SIMULATION_POSTGRES_TEST=1
FOUNDRY_DATABASE_URL or DATABASE_URL
```

## Future Gates

After this boundary, the next safe gates are:

```text
worker result persistence alignment
retry state provider persistence
output replay retention and cleanup policy
multi-instance ownership and lease design
structured logger adapter
metrics adapter
operations UI control
```

## Rollback

Rollback removes:

```text
platform_simulation_scheduler_state
postgres_simulation_scheduler_state_store.ts
postgres_simulation_scheduler_state_store.integration.test.ts
```

The memory scheduler state store, core runtime attachment, and runtime service
factory should continue to work independently.
