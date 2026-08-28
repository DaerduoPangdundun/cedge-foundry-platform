# State-Backed Runner Dependency Factory Boundary

Date: 2026-06-25

## Purpose

The pending recovery scheduler has three separate pieces:

```text
runtime timer service
  -> state-backed scheduler runner
    -> bounded pending recovery cycle
```

The missing bridge is a dependency factory that turns explicit cycle
dependencies into a timer-facing state-backed runner. This gate adds that bridge
without attaching it to the core runtime preset.

## Boundary

The factory may:

```text
accept retry state provider
accept reload stores
accept recovery commit helper
accept replay sources
accept diagnostics sink
accept cycle event sink
accept scheduler state store
accept failure event sink
accept enabled and interval configuration already parsed elsewhere
return stateBackedRunner({ now })
```

The factory must not:

```text
read process env
create Node timers
register process signals
open PostgreSQL connections
query object services
register routes
write metrics or structured logs directly
claim ownership, leases, or leader election
attach itself to platform core runtime services
```

## Code Shape

The first code gate is intentionally small:

```text
createSimulationWorkerPendingRecoveryStateBackedRunner(input)
  -> returns ({ now }) => runSimulationWorkerPendingRecoveryStateBackedSchedulerOnce(...)
```

`now` comes from the timer layer at fire time. All other dependencies are
provided by the caller. This keeps the factory deterministic and testable.

## Why This Sits Before Core Attachment

Core runtime service attachment should not know how to assemble retry state,
reload stores, recovery helpers, replay sources, diagnostics, or scheduler
state. If those are composed directly inside the core preset, the preset becomes
the place where lifecycle, persistence, replay, and observability are coupled.

This factory creates a narrow insertion point:

```text
future preset dependency composition
  -> state-backed runner dependency factory
    -> runtime timer service factory
      -> optional PlatformRuntimeServices slot
```

The core preset can later receive the already-built runner without learning the
details of pending recovery.

## Performance Position

The factory must not perform work at construction time. It should only capture
references. The actual I/O path begins when the returned runner is invoked by a
timer tick.

This keeps process startup cheap and avoids doing recovery scans before runtime
lifecycle has explicitly started the scheduler.

## Current Code Gate

This gate may add:

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_runner_factory.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_runner_factory.test.ts
```

The test should prove:

```text
factory output passes timer now into the state-backed cycle input
disabled factory output does not call the injected cycle runner
state writes remain owned by the injected scheduler state store
factory source has no env, route, PostgreSQL, Node timer, process, claim, lease, or leader imports
```

## Future Gates

After this boundary, the next safe gates are:

```text
core runtime PostgreSQL scheduler state injection
multi-instance ownership and lease design
structured logger adapter
metrics adapter
operations UI control
```

Runtime env invocation now provides the simulation-owned helper that maps
env-like input, parses config, composes this runner factory, and creates the
runtime service. PostgreSQL scheduler state persistence now exists as a
detached adapter and is injected in PostgreSQL simulation mode. Durable retry
state remains separate.

## Rollback

Rollback removes the factory file, its focused test, and this document. No core
runtime behavior should change because the factory is not attached to the
platform core runtime services.
