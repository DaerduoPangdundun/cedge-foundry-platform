# Concrete Preset Composition Factory Boundary

Date: 2026-06-25

## Purpose

The runtime scheduler lifecycle can now recognize an optional simulation pending
recovery scheduler service, but no concrete service is composed into the platform
preset yet. The next safe gate is a simulation-owned factory that converts
already-normalized config and injected runtime dependencies into a lifecycle
service.

This gate creates a composition point, not a production attachment.

It may:

- Build a lifecycle service from normalized config.
- Use the existing runtime timer wiring.
- Require injected `now`, timer driver, and state-backed runner.
- Stay disabled by default through the supplied config.
- Return a service compatible with the runtime scheduler lifecycle slot.

It must not:

- Attach the service to `platform_core_runtime_services.ts`.
- Read `process.env`.
- Import the Node timer adapter as a default.
- Build the bounded recovery cycle.
- Build PostgreSQL stores or scheduler state stores.
- Read or write simulation worker job/result stores.
- Register routes, metrics, structured logs, process signal listeners, claim,
  lease, or leader election.

## Layer Position

```text
normalized runtime timer config
timer driver
state-backed runner
  -> simulation scheduler runtime service factory
    -> optional runtime services slot
      -> platform runtime scheduler lifecycle
```

The factory is owned by `platform/simulation` because it knows the simulation
scheduler wiring contract. The platform preset should only decide whether to
call it in a later gate.

## Current Code Gate

This gate may add:

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_service.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_service.test.ts
```

It may add a type-only optional slot to:

```text
apps/api/src/core/runtime/platform_runtime_services.ts
```

The slot is only a service contract. It does not mean the core preset composes
the service yet.

## Input Contract

The factory input must be explicit:

```text
config
now
stateBackedRunner
timerDriver
```

`config` is already normalized by the earlier config parser gate. The factory
must not parse raw strings or read environment variables.

## Output Contract

The returned service must support:

```text
start()
status()
stop(stoppedAt?)
```

This keeps it compatible with the shared runtime scheduler lifecycle entry.

## Default Behavior

The factory follows `config.enabled`. If config is disabled, calling `start`
must not register a timer. This keeps the future preset attachment safe even if
the service exists in `PlatformRuntimeServices`.

## Future Gates

After this gate, the remaining steps should stay separate:

```text
core runtime PostgreSQL scheduler state injection
multi-instance ownership and lease design
structured logger adapter
metrics adapter
operations UI control
```

The platform core runtime attachment design gate has made non-attachment
explicit. The state-backed runner dependency factory and runtime env invocation
helper now exist, and core service attachment is present as a default-disabled
memory-scope service. PostgreSQL scheduler state persistence now exists as a
detached adapter and is injected in PostgreSQL simulation mode; durable retry
state and ownership remain separate.

## Contract Tests

This gate must prove:

```text
disabled config returns a service that does not register a timer on start
enabled config returns a service that registers through injected timer driver
timer fire invokes the injected state-backed runner
status remains defensive through existing runtime timer wiring
factory source has no env, route, PostgreSQL, Node timer, process, claim, lease, or leader imports
```

## Rollback

Rollback removes:

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_service.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_service.test.ts
```

Then remove the optional service slot from:

```text
apps/api/src/core/runtime/platform_runtime_services.ts
```

No runtime preset, route, database, scheduler state store, or UI behavior should
need rollback because this gate does not attach the service to a running preset.
