# Platform Core Runtime Service Attachment Boundary

Date: 2026-06-25

## Purpose

The simulation pending recovery scheduler now has a runtime service factory, and
`PlatformRuntimeServices` has an optional service slot. The tempting next move
would be to place that service directly into `platform_core_runtime_services.ts`.
That is still too early.

The service factory needs a state-backed runner. A real state-backed runner needs
cycle dependencies: retry state provider, reload stores, recovery commit helper,
replay sources, diagnostics sink, and scheduler state store. Composing those
inside the core preset in one step would couple lifecycle, persistence, replay,
and observability too tightly.

This boundary defines the first attachment gate:

- The core runtime may expose the optional service slot.
- The core runtime must not auto-attach the scheduler service yet.
- A contract test must lock that behavior until a runner dependency factory
  exists.

## Current Position

```text
simulation runtime service factory
  -> optional PlatformRuntimeServices slot
    -> platform core runtime services
      -> no auto-attachment yet
```

This is intentionally conservative. The factory exists, but the real preset does
not construct it until the missing runner dependencies have their own boundary.

## Why No Auto-Attachment Yet

Auto-attaching now would require one of two bad shortcuts:

```text
fake no-op runner
half-built in-memory runner composition
```

Both would make the runtime look more complete than it is. The platform should
instead keep the service absent, so lifecycle startup clearly reports that no
simulation scheduler service is available if an operator enables the scheduler
too early.

## Current Code Gate

This gate may update:

```text
apps/api/src/presets/core/platform_core_runtime_services.test.ts
```

The test must assert:

```text
services.simulationPendingRecoveryScheduler === undefined
```

for the current core runtime services composition.

This makes the absence explicit and prevents accidental background scheduler
attachment through unrelated service refactors.

## Prohibited Work

This gate must not:

```text
import Node timer adapter into core preset
read scheduler env flags in core preset
build state-backed runner cycle dependencies
attach retry/reload/recovery stores
register HTTP routes
register process signal listeners
add metrics, structured logger, UI, claim, lease, or leader election
```

## Future Gates

The next safe gates are:

```text
platform core service attachment implementation
core runtime PostgreSQL scheduler state injection
multi-instance ownership and lease design
structured logger adapter
metrics adapter
operations UI control
```

The state-backed runner dependency factory, runtime env invocation helper, and
default-disabled memory-scope core attachment now exist. PostgreSQL scheduler
state persistence now exists as a detached adapter, but core runtime PostgreSQL
injection now attaches it in PostgreSQL simulation mode. Durable retry state,
replay retention, callback route registration, and production ownership remain
separate future gates.

## Rollback

Rollback removes this document and the explicit absence test from:

```text
apps/api/src/presets/core/platform_core_runtime_services.test.ts
```

No runtime services behavior should change because this gate documents and tests
the current non-attachment state.
