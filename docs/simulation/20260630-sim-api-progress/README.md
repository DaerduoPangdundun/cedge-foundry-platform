# 20260630 Sim API Progress

Date: 2026-06-30

This note records the current simulation API progress after the 6-29 frontend migration and the follow-up correction that the API layer must be inspected and strengthened first.

The important conclusion today is simple: the town sandbox is no longer only a frontend visualization draft. It is becoming a backend-owned simulation loop with a frontend game surface on top of it. The frontend can render, schedule user actions, and show a playable town, but the durable truth should come from the simulation ledger, backend read models, and typed shared contracts.

## Current Direction

The current system should keep three responsibilities separate:

1. Ontology layer: defines what residents, districts, facilities, households, resources, and relationships mean.
2. Simulation layer: runs ticks, records event/state/metric ledgers, derives town snapshots, and produces sandbox world projections.
3. Real layer: later connects to real object sets, operational data, and external systems through adapters or proposals.

The immediate engineering target is not to merge these layers. The target is to make the simulation layer strong enough that it can read an ontology-backed draft, run a town tick, expose stable read models, and let a separate frontend consume those read models without becoming the world truth source.

## API Layer Status

The API layer now has a stronger town simulation surface:

- `POST /api/simulations/town-bootstrap`
- `GET /api/simulation-runs/:runId/town-status`
- `GET /api/simulation-runs/:runId/town-residents`
- `GET /api/simulation-runs/:runId/town-residents/:residentId`
- `GET /api/simulation-runs/:runId/town-snapshot`
- `GET /api/simulation-runs/:runId/town-world`
- `POST /api/simulation-runs/:runId/town-advance`
- `POST /api/simulation-runs/:runId/town-background-advance`

The important API shape is that bootstrap, advance, background advance, and snapshot reads now converge around the same backend read-model family:

- `townSnapshot`
- `townStatus`
- `townResidents`
- `townWorld`

This is the right direction because a frontend town view can render from `townWorld` while still keeping `townSnapshot` and the ledger summary nearby for readiness, resident tracking, metrics, and policy effects.

## Backend Read Model Services

The API-side town read model has been split into service files under:

```text
apps/api/src/platform/simulation/town/
```

Current service responsibilities:

- `town_status_service.ts`: turns committed simulation ledger data into status summaries, metrics, events, recommendations, worker queue status, and readiness-adjacent facts.
- `town_residents_service.ts`: derives resident tracking records from simulation state and ontology-linked resident fields.
- `town_resident_detail_service.ts`: exposes one resident with linked cohort, district, household, policy effects, and recent events.
- `town_snapshot_service.ts`: aggregates status and residents into a higher-level town snapshot.
- `town_world_service.ts`: projects the snapshot into a world-shaped model for rendering districts, facilities, resources, policy effects, recommendations, and residents.

This separation matters. It means the API can evolve toward city-scale read models without forcing every route to know how to assemble the world by itself.

## Bootstrap Path

`bootstrapTownSimulationRun(...)` now does more than create a scenario and run:

1. Materializes a town ontology simulation draft.
2. Creates a simulation scenario with ontology draft lineage.
3. Creates a run with snapshot metadata and town resource/resident parameters.
4. Commits the first bootstrap tick through the simulation ledger.
5. Loads the backend `townSnapshot`.
6. Derives `townWorld` from that snapshot.
7. Returns a complete `SimulationTownBootstrapResponse`.

This is important for the game direction. A newly created town can now receive its initial backend-owned world projection immediately, instead of requiring the frontend to synthesize a separate local world after bootstrap.

## Shared Contract Status

`packages/shared/src/simulation.ts` now treats town bootstrap/advance/background advance as richer response contracts.

Important contract shape:

```ts
interface SimulationTownBootstrapResponse {
  ok: true;
  kind: "simulation_town_bootstrap";
  generatedAt: string;
  scenario: SimulationScenarioResponse;
  run: SimulationRunResponse;
  tick: SimulationTickResponse;
  townSnapshot: SimulationTownSnapshotResponse;
  townResidents: SimulationTownResidentsResponse;
  townStatus: SimulationTownStatusResponse;
  townWorld: SimulationTownWorldResponse;
}
```

`SimulationTownAdvanceResponse` and `SimulationTownBackgroundAdvanceResponse` follow the same idea. `SimulationTownSnapshotResponse` can also carry optional `townWorld`, so a single snapshot read can hydrate both the analytical status surface and the renderable world projection.

One concrete problem found today: API typechecking reads `#shared/simulation` through built shared artifacts. The source contract had been updated, but `packages/shared/dist/simulation.d.ts` was stale. Rebuilding `packages/shared` fixed the API compile error. This is an important operational note: after changing shared simulation contracts, rebuild shared before trusting API typecheck.

## Frontend Integration Position

The frontend sandbox is still useful, but its role is being narrowed:

- It consumes `SimulationTownBootstrapResponse`, `SimulationTownAdvanceResponse`, and `SimulationTownBackgroundAdvanceResponse`.
- It builds a local `SimulationLedgerSnapshot` from backend-owned `townSnapshot` and `townWorld`.
- It uses `townWorld` for map/district/facility/resource rendering.
- It can still keep local/draft fallback paths, but those should be fallback paths, not the main truth source.

`useTownSimulation.ts` now prefers backend-returned `townWorld` on bootstrap, queue, and manual advance. Connection detail can include world shape such as district and facility counts. This is good because the UI can tell whether it is rendering from a backend projection rather than a purely client projection.

## Current Architecture Reading

The current sim architecture is now closer to this:

```text
ontology draft / saved ObjectSet
  -> town ontology snapshot adapter
    -> bootstrapTownSimulationRun
      -> PlatformSimulationService
        -> SimulationStore ledger
        -> town resource/resident tick runners
          -> town status/resident/snapshot/world services
            -> simulation routes
              -> sim-sandbox-web runtime
                -> React rendering and interaction
```

The critical rule remains:

```text
Do not let PostgreSQL be the realtime ECS.
Do not let the frontend become the world truth.
Do not couple the real layer directly into the simulation core.
```

The current implementation respects this direction better than the earlier UI-first draft. The backend is starting to own the town's state, projection, and response contracts.

## Verification Already Run

The following checks were run around this API pass:

```powershell
npm.cmd --prefix packages/shared run build
npx.cmd tsc --noEmit --pretty false -p apps/api/tsconfig.json
npx.cmd tsx --test packages/shared/src/simulation.test.ts
npx.cmd tsx --test apps/api/src/routes/simulation.test.ts
npx.cmd tsx --test apps/api/src/platform/simulation/rule-runners/town_resource_network_tick_runner.test.ts
npx.cmd vitest run apps/sim-sandbox-web/src/runtime/simulationApiClient.test.ts apps/sim-sandbox-web/src/runtime/simulationApiTownAdapter.test.ts apps/sim-sandbox-web/src/runtime/useTownSimulation.test.ts --config apps/sim-sandbox-web/vite.config.ts
npm.cmd --prefix apps/sim-sandbox-web run typecheck
```

The key result for today's API correction:

- shared simulation contract tests passed;
- API simulation route tests passed;
- API typecheck passed after rebuilding shared dist.

## What This Means

The project is not merely a bookkeeping system anymore. The ledger is still the base, but the API read models are becoming the simulation runtime's public shape.

The ledger records what happened. The town services interpret that ledger into resident state, status summaries, readiness, and world projections. The frontend can then act like a web-game client without owning the authoritative world.

This is a comfortable position for a system that wants to be both:

- a B-side platform feature;
- a possible web-game or city-simulation surface using the same database and API infrastructure.

## Main Risks

1. Contract drift

Shared source and built shared dist can diverge. API typecheck may fail or runtime guards may reject valid new responses unless `packages/shared` is rebuilt after contract edits.

2. World projection bloat

`townWorld` is useful, but it should stay a read model derived from `townSnapshot` and ledger state. It should not become a second state store.

3. Frontend truth leakage

The sandbox still has local/draft fallback paths. They are useful for development, but the main path should increasingly prefer backend bootstrap, backend advance, backend background advance, and backend snapshot/world reads.

4. Real layer coupling

Ontology-backed bootstrap is acceptable because it goes through a materializer boundary. Direct writes from simulation into real objects should remain out of scope until proposal/dry-run/approval boundaries are explicit.

5. Performance boundary

PostgreSQL can store scenarios, runs, ticks, events, metrics, and state projections. It should not be asked to perform every-frame game simulation or full ECS updates. Realtime rendering and per-frame interpolation should stay in the client or a dedicated runtime layer; authoritative tick commits stay in the API simulation layer.

## Best Next Step

The best next engineering step is to keep moving the town runtime from "frontend playable demo" toward "API-owned playable loop":

1. Make `/town-bootstrap` the primary source for initial frontend hydration.
2. Keep `/town-advance` and `/town-background-advance` returning complete `townSnapshot` and `townWorld`.
3. Add a small API-level closed-loop test that proves:
   - bootstrap returns world projection;
   - advance changes backend ledger state;
   - snapshot after advance returns the same world shape;
   - frontend client can hydrate without extra local synthesis.
4. Add resident-detail follow-through for one resident across ticks.
5. Only after that, consider larger town/city scale and AI behavior.

AI is not required for the core loop yet. The system first needs deterministic residents, deterministic policy effects, and deterministic backend projections. AI can later sit as a policy suggester, resident intent generator, narrative layer, or scenario planner, but it should not be the first source of truth for resident identity.

## Current Judgment

The architecture is in a good, unusual position. It is between game engine, simulation ledger, and B-side operational modeling:

- game-like because there is a renderable town world and residents;
- simulation-like because ticks, state, metrics, and events are committed and replayable;
- platform-like because ontology and real-object materialization are kept behind explicit boundaries;
- analytical because the same run can produce status, readiness, policy, and resident read models.

The next work should continue strengthening the API-owned loop. The frontend can keep becoming richer, but only after the backend path is trustworthy enough to be the town's source of truth.
