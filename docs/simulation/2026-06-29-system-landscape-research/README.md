# 2026-06-29 System Landscape Research

Date: 6-29

This note records a short research pass for the current ontology + simulation direction. It is intentionally lightweight: the goal is to clarify why this system feels uncommon and where to continue backend/frontend construction next.

## Short Conclusion

The current direction is uncommon because it is not only one of these categories:

- an ontology-backed business platform;
- a digital twin;
- an urban simulation platform;
- a game/sandbox runtime;
- a workflow/agent platform;
- a ledger/audit system.

It combines several of them:

```text
ontology business objects
  -> saved ObjectSets / actions / permissions
  -> simulation scenarios / runs / ticks
  -> backend ledger / preview / worker evidence
  -> B-side closed-loop reports and game/sandbox visualization
```

The unusual part is the shared substrate: business workflows and a game-like simulation surface consume the same object semantics, ledger authority, worker evidence, and shared contracts without sharing UI code.

## Comparable Systems

### Palantir Foundry Ontology

Closest match for ontology-centered business operations. Foundry-style ontology thinking treats objects, links, actions, applications, analysis, and governed operations as the business operating layer.

Similarity:

- ontology as the semantic center;
- actions and applications bound to business objects;
- operational workflows built above object semantics.

Difference:

- our direction also wants a replayable simulation/game loop;
- committed sim state, previews, worker evidence, and branch history are becoming first-class runtime artifacts.

### Azure Digital Twins

Closest match for modeled real-world entities and relationships. Digital twins describe entities, models, relationships, and live state.

Similarity:

- objects and relationships form a model of the real world;
- external systems can feed modeled entities.

Difference:

- digital twin systems usually emphasize live operational state;
- our design additionally wants scenario/run/tick, policy effects, branch comparison, and backend ledger replay.

### UrbanSim

Closest match for urban planning and policy simulation.

Similarity:

- city-scale policy and land-use/economic simulation;
- scenario-based planning mindset.

Difference:

- UrbanSim is primarily a specialized modeling/simulation tool;
- our design wants the same substrate to also power B-side workflows, object governance, agents, and game/sandbox UX.

### MATSim

Closest match for large-scale multi-agent transport simulation.

Similarity:

- agent-based simulation at scale;
- repeated iterations and scenario comparison.

Difference:

- MATSim is domain-specific to mobility/transport simulation;
- our model is broader: ontology objects can become residents, households, facilities, services, policies, resources, workflows, and external source records.

### Game Engines / ECS

Closest match for high-frequency interactive simulation and rendering.

Similarity:

- object state changes over time;
- rendering and interaction need responsive loops;
- future resident/city behavior could use ECS-like runtime ideas.

Difference:

- game engines usually treat runtime state as primary;
- our design keeps committed truth in backend ledger and uses frontend projection/rendering as presentation or preview, not authority.

## Current Repo Evidence

The current codebase already points in this hybrid direction:

- `docs/foundry-platform-architecture.md` states that the source system is not the center; the ontology is the semantic and operational center.
- `core.objects`, saved ObjectSets, action target validation, Workshop, Analysis, Agent Studio, and governed writes are increasingly ontology-bound.
- `docs/simulation/2026-06-29-sim-migration-progress/README.md` records the sim movement from UI-side temporary wiring toward a backend-summary-driven runtime loop.
- `packages/shared/src/simulation.ts` now carries simulation route builders, worker contracts, tick authority, runtime guards, and response types.
- `apps/api/src/platform/simulation/snapshot-adapters/ontology_resource_network_snapshot_adapter.ts` is a real bridge from saved ObjectSet / ontology services into simulation scenario input.
- `apps/sim-sandbox-web/src/runtime` consumes backend ledger snapshots, worker evidence, and run status summaries for sandbox behavior.
- `apps/foundry-web/src/features/simulation/clients` consumes the same shared simulation contract for B-side closed-loop proof/report flows.

## Why The Combination Is Rare

Most systems pick one center:

- data warehouse center;
- source-system center;
- digital twin center;
- simulation model center;
- game runtime center;
- workflow center.

This design is trying to keep ontology as the semantic center and simulation ledger as the replayable time-evolution record. That creates a different shape:

```text
semantic truth: ontology
execution target: saved ObjectSet / action binding
time evolution: simulation tick / policy effect / worker result
authority record: backend ledger
experience surfaces: B-side workflow + game/sandbox UI
```

This is why the project does not feel like a normal SaaS app. It is closer to an operating model for a running business/world model.

## Next Backend / Frontend Construction Slice

The next useful slice should be ontology-to-simulation bootstrap, not a bigger visual UI pass.

Recommended backend work:

1. Define a minimal town ontology scenario input contract around `savedObjectSetId`, `ontologyVersion`, and a mapping profile.
2. Make the ontology resource-network snapshot adapter produce a compact resident/facility/service/policy bootstrap summary that can be read back from the run.
3. Persist enough bootstrap provenance into the simulation run ledger so B-side reports and sandbox UI can show which saved ObjectSet and ontology version seeded the run.

Recommended frontend work:

1. In sim-sandbox, display run bootstrap provenance separately from live tick metrics.
2. In foundry-web, surface bootstrap provenance in the minimal closed-loop summary/report path.
3. Keep UI code separate across B-side and game/sandbox apps; share only contracts, backend routes, guards, and read models.

Design boundary:

- do not let the frontend become the source of truth;
- do not make PostgreSQL handle per-frame simulation state;
- do not couple real-world connectors directly into each tick runner;
- do not make ontology a bag of fields without actions, ObjectSets, permissions, and lineage.

