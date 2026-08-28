# Runtime Preset Wiring Boundary

Date: 2026-06-25

## Purpose

The pending recovery scheduler now has a timer facade, Node timer adapter,
runtime timer wiring, config parsing, env mapping, shutdown hook, process signal
adapter, status snapshot, and runtime capability descriptor. The next safe step
is to let the platform runtime scheduler lifecycle recognize a simulation-owned
pending recovery scheduler service.

This is a lifecycle entry gate, not a full production scheduler launch.

The first code gate may:

- Add an optional simulation pending recovery scheduler lifecycle slot.
- Keep it disabled by default.
- Start it only when an injected config explicitly enables it.
- Stop it through the shared runtime scheduler shutdown path.
- Warn when config enables it but no service is attached.

The first code gate must not:

- Build a concrete state-backed scheduler runner.
- Read PostgreSQL or scheduler state stores.
- Read `process.env` from the simulation module.
- Register HTTP routes.
- Register process signal listeners.
- Add leader election, claim, lease, or ownership tables.
- Add metrics, structured logs, or UI controls.

## Layer Position

```text
simulation runtime timer wiring
  -> optional runtime services slot
    -> platform runtime scheduler lifecycle
      -> simulation runtime service factory
        -> future platform core runtime service attachment
```

The lifecycle layer may call `start`, `status`, and `stop` on an already-composed
service. It must not know how the service builds its runner, state store, timer
driver, replay sources, or diagnostics sinks.

## Current Code Gate

This gate may touch:

```text
apps/api/src/core/runtime/platform_runtime_scheduler_lifecycle.ts
apps/api/src/core/runtime/platform_runtime_scheduler_lifecycle.test.ts
```

It may use a small service shape:

```text
start()
stop(stoppedAt?)
status()
```

The lifecycle status only needs:

```text
enabled
intervalMs
state
```

Additional timer fields must remain opaque to the lifecycle layer.

## Default Behavior

Default config must be disabled:

```text
simulationPendingRecoveryConfig.enabled = false
```

This keeps server startup unchanged. The lifecycle function can be called by the
existing server path without starting simulation background work.

## Config Boundary

Runtime lifecycle receives a normalized config object. It does not parse raw env
strings. The existing simulation config parser and env-like mapper remain
separate gates:

```text
simulation_worker_pending_commit_recovery_scheduler_runtime_config.ts
simulation_worker_pending_commit_recovery_scheduler_runtime_env.ts
```

A later composition gate can decide whether the platform preset reads env
through a runtime-owned adapter and passes normalized config into the lifecycle.

## Warnings

When explicitly enabled but no service is attached, the lifecycle must warn and
return `simulationPendingRecoveryStarted: false`.

This is important for rollout safety: an operator should know the config was
accepted but there was no scheduler service to start.

## Stop Semantics

The shared runtime scheduler shutdown path may call `stop` on the optional
simulation pending recovery scheduler service.

Shutdown must stay idempotent at the scheduler service layer. The lifecycle
function should not attempt to inspect in-flight work, replay sources, or state
store ownership.

## Future Gates

After this lifecycle entry gate, the next gates remain separate:

```text
core runtime PostgreSQL scheduler state injection
multi-instance ownership and lease design
structured logger adapter
metrics adapter
operations UI control
```

The platform core runtime service attachment design gate has made non-attachment
explicit. The state-backed runner dependency factory and runtime env invocation
helper now provide the simulation-owned bridge, and core services attach the
memory-scope scheduler disabled by default. PostgreSQL state, route, UI,
metrics, and multi-instance ownership remain separate gates; PostgreSQL state
persistence is now injected into core runtime services in PostgreSQL simulation
mode, while ownership, lease, leader election, routes, metrics, and UI remain
separate.

## Contract Tests

The current gate must prove:

```text
disabled config does not start simulation scheduler
enabled config starts the attached simulation scheduler
enabled config warns when no simulation scheduler service exists
shutdown stops the attached simulation scheduler
projection and agent scheduler behavior stays unchanged
no route, preset, PostgreSQL, process, claim, lease, or leader code is imported
```

## Rollback

Rollback removes the simulation lifecycle slot and tests from:

```text
apps/api/src/core/runtime/platform_runtime_scheduler_lifecycle.ts
apps/api/src/core/runtime/platform_runtime_scheduler_lifecycle.test.ts
```

No simulation scheduler runner, timer, store, route, or UI code should require
rollback because this gate does not compose those pieces.
