# Simulation Capabilities Worker Surface Readiness

Date: 6-26

## Purpose

This gate extends `GET /api/simulations/capabilities` with metadata-only readiness for simulation surfaces.

The runtime capability registry can already advertise the worker closed-loop surface. The simulation capabilities endpoint should also summarize which simulation surfaces are usable from the simulation service itself.

This remains static metadata. It does not probe PostgreSQL, read worker queues, load replay payloads, start schedulers, or call real-world object services.

## Surface Fields

The capabilities response adds:

```text
surfaces.workers
surfaces.replayEvidence
surfaces.rollups
surfaces.spatial
surfaces.proposals
```

Each field uses the existing `SimulationReadinessSignal` shape.

## Current Status

Workers are `ready` because the minimal closed-loop route test covers:

```text
enqueue -> claim -> callback -> result readback -> output replay evidence readback
```

Replay evidence is `ready` because the read-only route resolves through the injected source-chain handler.

Rollups, spatial, and proposals remain `not_configured`.

## Non Goals

This gate does not add:

- UI
- live health probes
- worker queue inspection
- replay payload browsing
- metric rollup storage
- spatial computation
- proposal bridge execution
- real-world object reads or writes

## Code Gate

The implementation should update:

```text
packages/shared/src/simulation.ts
apps/api/src/platform/simulation/platform_simulation.ts
apps/api/src/platform/simulation/platform_simulation.test.ts
```

Acceptance criteria:

- capabilities include worker and replay evidence readiness
- worker and replay evidence surfaces are metadata-only
- rollups, spatial, and proposals stay not configured
- existing store/schema/migration readiness remains unchanged
- all touched files stay below 1000 lines
