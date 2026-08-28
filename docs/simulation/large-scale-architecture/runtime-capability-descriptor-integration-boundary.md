# Runtime Capability Descriptor Integration Boundary

Date: 2026-06-25

## Purpose

The pending recovery scheduler now has a read-only status snapshot builder. Before
runtime preset wiring starts or any HTTP surface is added, the runtime needs a
small metadata-only descriptor that can advertise the capability boundary.

This gate is intentionally about discovery metadata only:

- It does not start the scheduler.
- It does not read the scheduler status snapshot.
- It does not register an HTTP route.
- It does not read PostgreSQL or any scheduler state store.
- It does not import the runtime preset.
- It does not introduce metrics, logs, leader election, claim, or lease logic.

## Layer Position

```text
scheduler status snapshot builder
  -> simulation-owned runtime capability descriptor
    -> platform runtime capability registry
      -> future preset or operations surface
```

The descriptor describes what exists and what remains gated. It is not an
operations API and is not a lifecycle controller.

## Current Code Gate

This gate may add:

```text
apps/api/src/platform/simulation/simulation_runtime_capability_descriptor.ts
apps/api/src/platform/simulation/simulation_runtime_capability_descriptor.test.ts
```

The core runtime registry may import the exported descriptor constant:

```text
apps/api/src/core/runtime/runtime_capabilities.ts
apps/api/src/core/runtime/runtime_capabilities.test.ts
```

The simulation module owns the descriptor content so future scheduler, metric,
spatial, and proposal capability descriptors do not keep growing the core
runtime capability file.

## Descriptor Contract

The first descriptor must be stable and static:

```text
id: core.simulation.pending-recovery-scheduler-status
service: simulation
category: core
routes: undefined or empty
readiness.status: partial
```

Required readiness domains:

```text
status_snapshot_contract
runtime_preset_wiring
operations_surface
```

`status_snapshot_contract` may be `ready` because the defensive status snapshot
builder exists. `runtime_preset_wiring` and `operations_surface` must remain
`partial` until separate design and code gates attach them.

## Ownership Rules

The descriptor may mention:

```text
scheduler status snapshot
runtime timer wiring
shutdown hook
process lifecycle adapter
future runtime preset wiring
future operations surface
```

The descriptor must not import or call:

```text
runtime preset
HTTP route
PostgreSQL store
scheduler state store
timer facade
Node timer adapter
process.env
process.on
claim table
lease table
leader election
ObjectSet adapter
proposal bridge
commitTick
```

Only a type import from the runtime capability descriptor contract is allowed.

## Runtime Registry Integration

The core runtime registry may list the descriptor only when the `simulation`
service is installed. This keeps the descriptor aligned with the existing
`core.simulation` capability and avoids advertising scheduler metadata in
runtimes without the simulation service.

The integration must not add a route to the descriptor. Future route or UI
surfacing needs its own boundary document and tests.

## Contract Tests

This gate must prove:

```text
descriptor has the stable id
descriptor maps to the simulation service
descriptor declares no HTTP routes
descriptor keeps status snapshot readiness separate from runtime preset wiring
descriptor is installed by the runtime capability registry when simulation exists
descriptor is absent when simulation is not installed
descriptor source does not import route, preset, PostgreSQL, timer, process, claim, or lease modules
```

## Future Gates

After this gate, the next safe steps are:

```text
runtime preset lifecycle entry design
structured logger adapter design
metrics adapter design
operations UI control design
```

Runtime preset lifecycle entry remains separate because it can start
lifecycle-managed background work. Platform core runtime service attachment has
made non-attachment explicit. The runner dependency factory and runtime env
invocation helper now exist, and core services attach the scheduler disabled by
default. Capabilities should remain metadata-only until logger, metrics, and UI
controls are designed.

## Rollback

If the descriptor shape is wrong, remove:

```text
apps/api/src/platform/simulation/simulation_runtime_capability_descriptor.ts
apps/api/src/platform/simulation/simulation_runtime_capability_descriptor.test.ts
```

Then remove the single import and array entry from:

```text
apps/api/src/core/runtime/runtime_capabilities.ts
apps/api/src/core/runtime/runtime_capabilities.test.ts
```

No scheduler runtime, timer, store, route, or UI behavior should be affected.
