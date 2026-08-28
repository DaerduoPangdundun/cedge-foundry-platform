# Platform Core Runtime Service Attachment Implementation

Date: 2026-06-25

## Purpose

The simulation pending recovery scheduler now has a simulation-owned runtime
env invocation helper. This gate attaches the helper output to
`PlatformRuntimeServices.simulationPendingRecoveryScheduler` from the platform
core preset while keeping the scheduler disabled by default.

This is an attachment gate, not a production recovery launch.

## Layer Position

```text
platform core runtime services
  -> memory simulation store
  -> memory worker stores
  -> memory retry and scheduler state providers
  -> runtime env invocation helper
  -> optional PlatformRuntimeServices slot
```

The core preset may pass `process.env` as a host-owned env-like object. The
simulation module still must not read `process.env` by itself.

## Current Scope

The first implementation may:

```text
share the core memory SimulationStore with the simulation service
create memory worker result stores for local smoke recovery
create memory retry and scheduler state providers
create a Node timer driver through the simulation timer adapter
attach the disabled-by-default runtime service to PlatformRuntimeServices
remove the attachment when PostgreSQL simulation persistence replaces the service
```

The first implementation must not:

```text
add PostgreSQL scheduler state persistence
add worker result persistence to platform persistence
register routes
register process signal listeners
start the scheduler outside runtime lifecycle
add metrics, structured logs, UI controls, claim tables, leases, or leader election
```

## Default Behavior

With no pending recovery env keys, the attached service is present but disabled:

```text
services.simulationPendingRecoveryScheduler.status().state === "disabled"
```

Runtime scheduler lifecycle remains responsible for deciding whether to call
`start()`. Constructing core services must not start a timer.

## PostgreSQL Mode

When `PLATFORM_SIMULATION_PERSISTENCE_MODE=postgres` replaces the simulation
service through the async core service path, this memory-scope scheduler
attachment is removed. A later gate must add PostgreSQL scheduler state and
worker result persistence before production recovery can run against PostgreSQL.

## Contract Tests

This gate must prove:

```text
memory core services attach a disabled scheduler service by default
constructing core services does not register or start recovery work
PostgreSQL simulation persistence replacement removes the memory-scope scheduler attachment
core attachment keeps simulation routes, UI, metrics, claim, lease, and leader election untouched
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

Rollback removes the core preset helper and the service assignment from:

```text
apps/api/src/presets/core/platform_core_runtime_services.ts
```

The simulation env mapper, config parser, runner factory, runtime invocation
helper, and runtime lifecycle slot should remain independent.
