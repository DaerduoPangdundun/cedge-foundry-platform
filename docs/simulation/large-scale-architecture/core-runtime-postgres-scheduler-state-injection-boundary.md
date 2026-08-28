# Core Runtime PostgreSQL Scheduler State Injection Boundary

Date: 2026-06-25

## Purpose

PostgreSQL scheduler state persistence now exists as a detached adapter. This
gate injects that adapter into the platform core runtime when simulation
persistence is explicitly switched to PostgreSQL.

This is not a full production recovery launch. The scheduler service remains
disabled by default and still starts only through the existing runtime scheduler
lifecycle.

## Layer Position

```text
PLATFORM_SIMULATION_PERSISTENCE_MODE=postgres
  -> PostgreSQL simulation service
  -> PostgreSQL simulation ledger store
  -> PostgreSQL worker result store
  -> PostgreSQL scheduler state store
  -> simulation runtime env invocation helper
  -> PlatformRuntimeServices.simulationPendingRecoveryScheduler
```

The core runtime owns the `process.env` read and passes it into the
simulation-owned invocation helper as an env-like object. Simulation modules
still do not read host globals directly.

## Current Scope

This gate may:

```text
reuse the configured platform PostgreSQL pool
create a PostgreSQL SimulationStore for recovery ledger access
create PostgreSQL worker stores for worker result reload and mark-committed paths
create PostgreSQL scheduler state store for started/completed/failed state
attach the scheduler service in PostgreSQL simulation mode
keep the service disabled by default
```

## Still Out Of Scope

This gate must not:

```text
add retry state persistence
add output replay persistence
add claim or lease ownership
add leader election
register routes
start the scheduler outside runtime lifecycle
add metrics, structured logs, or operations UI
```

The retry state provider remains memory-backed in this gate. A later retry
state persistence gate may replace only that provider while keeping the
attachment narrow.

## Contract Tests

The PostgreSQL integration gate should prove:

```text
PostgreSQL simulation persistence still reports ready capabilities
simulationPendingRecoveryScheduler is attached in PostgreSQL mode
the attached scheduler is disabled by default
```

The gate remains skipped unless:

```text
FOUNDRY_SIMULATION_POSTGRES_TEST=1
FOUNDRY_DATABASE_URL or DATABASE_URL
```

## Future Gates

After this boundary, the next safe gates are:

```text
retry state provider persistence
worker result persistence alignment
output replay retention and cleanup policy
multi-instance ownership and lease design
structured logger adapter
metrics adapter
operations UI control
```

## Rollback

Rollback changes the PostgreSQL branch of
`createPlatformCoreRuntimeServicesAsync` back to leaving
`simulationPendingRecoveryScheduler` absent. The detached PostgreSQL scheduler
state adapter and memory-scope scheduler attachment can remain.
