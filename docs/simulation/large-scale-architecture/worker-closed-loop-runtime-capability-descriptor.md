# Worker Closed Loop Runtime Capability Descriptor

Date: 6-26

## Purpose

This gate advertises the simulation worker closed-loop surface through runtime capability metadata.

The descriptor is static discovery data. It does not call worker routes, query replay evidence, start schedulers, read PostgreSQL, or attach UI.

## Capability

Stable id:

```text
core.simulation.worker-closed-loop-surface
```

Service:

```text
simulation
```

The descriptor lists worker route surfaces that now exist:

```text
enqueue worker job
claim worker job
submit worker callback
read worker jobs
read worker results
read worker output replay evidence
```

## Readiness Domains

`route_contracts` is ready when the route matchers and route delegation tests exist.

`minimal_closed_loop` is ready when the API test proves:

```text
scenario -> run -> enqueue -> claim -> callback -> result read -> output replay evidence read
```

`production_operations` stays partial because UI, metrics, worker pool ownership, and leader election are separate future gates.

## Non Goals

This gate does not add:

- UI
- scheduler loop
- worker pool process
- metrics adapter
- leader election
- result payload expansion
- real-world object reads or writes

## Code Gate

The implementation should update:

```text
apps/api/src/platform/simulation/simulation_runtime_capability_descriptor.ts
apps/api/src/platform/simulation/simulation_runtime_capability_descriptor.test.ts
apps/api/src/core/runtime/runtime_capabilities.ts
apps/api/src/core/runtime/runtime_capabilities.test.ts
```

Acceptance criteria:

- the descriptor has a stable id
- the descriptor maps to the simulation service
- route metadata includes output replay evidence readback
- readiness marks route contracts and minimal closed loop as ready
- readiness keeps production operations partial
- the descriptor is installed only when the simulation service exists
- all touched files stay below 1000 lines
