# Runtime Env Adapter Invocation Boundary

Date: 2026-06-25

## Purpose

The pending recovery runtime has separate pieces for env mapping, config
parsing, runner dependency composition, and runtime service creation. This gate
defines the invocation layer that wires those pieces together without reading
host globals or attaching to platform core runtime services.

## Layer Position

```text
env-like object
  -> runtime env mapper
    -> runtime config parser
      -> state-backed runner dependency factory
        -> runtime service factory
          -> optional core runtime attachment later
```

This is still a simulation-owned boundary. The caller provides the env-like
object, timer driver, clock, scheduler state store, and cycle dependencies.

## Allowed Work

The invocation layer may:

```text
map supplied env-like object to raw config
parse normalized timer config
pass enabled and intervalMs to the state-backed runner dependency factory
create a runtime scheduler service from the normalized config
return rawConfig, config, and service for inspection
```

## Prohibited Work

This gate must not:

```text
read process.env
create Node timers directly
open PostgreSQL connections
construct retry stores, reload stores, or scheduler state stores
register routes
register process signal listeners
attach to platform core runtime services
claim ownership, leases, or leader election
write metrics or structured logs directly
```

## Current Code Gate

This gate may add:

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_invocation.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_invocation.test.ts
```

The focused tests must prove:

```text
missing env creates a disabled service and registers no timer
enabled env maps through raw config, parser, runner factory, and service factory
timer fire passes the timer clock value into the injected cycle runner
invalid enabled env returns parser warnings and keeps the service disabled
source has no process.env, Node timer adapter, route, PostgreSQL, claim, lease, or leader imports
```

## Performance Position

Invocation should do only cheap construction work. It maps and parses config,
captures injected references, and returns a service. Recovery scans and store
I/O begin only when the service is started and the timer fires.

## Future Gates

After this boundary, the next safe gates are:

```text
core runtime PostgreSQL scheduler state injection
multi-instance ownership and lease design
structured logger adapter
metrics adapter
operations UI control
```

Core attachment now calls the simulation-owned invocation helper and remains
disabled by default. PostgreSQL scheduler state persistence now exists as a
detached adapter and is injected in PostgreSQL simulation mode; durable retry
state, routes, UI, metrics, and ownership remain separate future gates.

## Rollback

Rollback removes the invocation helper, focused test, and this document. The
env mapper, parser, runner factory, runtime service factory, and core runtime
non-attachment gate should continue to work independently.
