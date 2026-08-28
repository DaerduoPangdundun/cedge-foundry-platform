# Scenario Profile Read Model Boundary

Date: 2026-07-04

## Purpose

The town simulation now has backend-owned read models for status, residents,
snapshot, and world projection. That is useful, but it creates a new scaling
risk: town-shaped concepts can accidentally become generic `core.simulation`
contracts.

This boundary defines how simulation profiles should evolve from the current
town surface toward city, factory, supply-chain, and throughput profiles without
turning the core ledger into a pile of scenario-specific fields.

## Design Position

`core.simulation` owns stable mechanics:

```text
scenario
run
tick
event
metric
state
snapshot lineage
worker job/result/replay evidence
authority and commitment semantics
capabilities and readiness metadata
```

Scenario profiles own domain interpretation:

```text
town resident
city district
factory station
supply-chain node
pipeline backlog
policy effect
facility bottleneck
service queue
traffic or mobility surface
```

The core layer should make profile read models possible. It should not embed
profile-specific nouns as universal simulation facts.

## Profile Layers

### Layer 1: Generic Ledger

This is the durable audit surface:

```text
SimulationRunResponse
SimulationTickResponse
SimulationEventsResponse
SimulationMetricsResponse
SimulationStateResponse
SimulationWorkerJob*
SimulationWorkerResult*
SimulationWorkerOutputReplay*
```

Rules:

- Stable across all profiles.
- Uses generic authority and commitment semantics.
- Does not know what a resident, district, machine, or shipment means.
- Can be consumed by analytics, replay, recovery, and proof bundles.

### Layer 2: Profile Snapshot

This is a profile-owned read model derived from the ledger and snapshot lineage:

```text
townSnapshot
citySnapshot
factorySnapshot
supplyChainSnapshot
throughputSnapshot
```

Rules:

- Lives behind profile-specific service files.
- Can return profile-specific summaries.
- Must include run identity and generation time.
- Must be reproducible from committed ledger/state inputs.
- Must not write new authoritative state.

### Layer 3: Profile World Projection

This is the renderable or workflow-friendly projection:

```text
townWorld
cityWorld
factoryLayout
supplyNetwork
throughputFlow
```

Rules:

- Derived from the profile snapshot.
- Used by UI and workflow clients.
- Not a second state store.
- May include layout, grouping, labels, and presentation-adjacent shape.
- Must keep object identity traceable back to simulation state or snapshot
  lineage.

### Layer 4: Profile Readiness

This is the run-control surface:

```text
town readiness
city readiness
factory readiness
supply-chain readiness
throughput readiness
```

Rules:

- May consume profile summaries and worker evidence.
- May recommend profile-specific manual actions.
- Must preserve explicit action identifiers where possible.
- Must not infer durable state from UI text.
- Must keep automation gated by authority and committed tick evidence.

## Generic Versus Profile-Specific Contract

Allowed in `packages/shared/src/simulation.ts` as generic contracts:

```text
authority guards
route builders
ledger response guards
worker query/write response guards
capability/readiness shapes
generic metric/state/event envelopes
profile response discriminators
```

Allowed in shared only as profile contracts:

```text
SimulationTownBootstrapResponse
SimulationTownSnapshotResponse
SimulationTownWorldResponse
SimulationTownStatusResponse
SimulationTownResidentsResponse
```

Not allowed as generic core fields:

```text
residentRisk
facilityBottleneck
policyAffordability
districtPopulation
serviceQueue
trafficCongestion
machineUtilization
shipmentDelay
```

If a field name cannot make sense across multiple simulation profiles, it stays
inside a profile response or profile runtime helper.

## Metric Key Rules

Metric keys may remain profile-specific:

```text
town.resident.service_outcome.waiting
city.mobility.congestion
factory.station.utilization
supply_chain.node.backlog
throughput.queue.latency
```

But metric query contracts stay generic:

```text
runId
tickIndex
metricKey
scopeType
scopeId
dimensions
```

Profile-specific summary mergers must not redefine generic metric query
semantics. For example, a town policy summary merger can live in shared only if
both API and sandbox clients need the same town-specific interpretation. It does
not become a universal policy summary for every simulation.

## File Ownership

Current town ownership should stay shaped like this:

```text
apps/api/src/platform/simulation/town/town_status_service.ts
apps/api/src/platform/simulation/town/town_residents_service.ts
apps/api/src/platform/simulation/town/town_resident_detail_service.ts
apps/api/src/platform/simulation/town/town_snapshot_service.ts
apps/api/src/platform/simulation/town/town_world_service.ts
apps/api/src/platform/simulation/town_simulation_bootstrap.ts
apps/api/src/platform/simulation/rule-runners/town_*.ts
apps/api/src/platform/simulation/scenario-factories/town_*.ts
apps/sim-sandbox-web/src/runtime/town*.ts
```

Future city/factory/supply-chain work should create sibling profile modules
rather than growing generic core files:

```text
apps/api/src/platform/simulation/city/*
apps/api/src/platform/simulation/factory/*
apps/api/src/platform/simulation/supply-chain/*
apps/api/src/platform/simulation/scenario-factories/city_*.ts
apps/api/src/platform/simulation/rule-runners/city_*.ts
```

Core simulation files should only change when the new profile proves a missing
generic contract, not when it merely needs new domain interpretation.

## Promotion Criteria

A town concept can be promoted toward a generic profile mechanism only when at
least two profiles need the same shape with the same semantics.

Examples that can become generic:

```text
profile snapshot envelope
profile world envelope
profile readiness check shape
profile action recommendation shape
profile evidence summary shape
profile object identity trace shape
```

Examples that should stay profile-specific:

```text
resident dossier queue
household income support
facility bottleneck label
school or care service outcome
town policy effect lifecycle wording
district stress score
```

Promotion requires:

- a profile-neutral name,
- at least two concrete profile consumers,
- contract tests proving both profiles keep their semantics,
- no migration that weakens existing town proof coverage.

## API Shape Guidance

Profile-specific endpoints may exist when they represent a deliberate product
surface:

```text
GET /api/simulation-runs/:runId/town-snapshot
GET /api/simulation-runs/:runId/town-world
GET /api/simulation-runs/:runId/town-residents
```

Before adding a generic profile endpoint, prove it can return a stable envelope
without erasing useful profile semantics:

```text
GET /api/simulation-runs/:runId/profile-snapshot
GET /api/simulation-runs/:runId/profile-world
GET /api/simulation-runs/:runId/profile-readiness
```

Do not add generic endpoints that return arbitrary profile JSON without guards.
If a client can mistake one profile response for another, the contract is too
loose.

## Test Requirements

The first code pass for this boundary should add tests rather than broad new
runtime behavior:

The detailed profile guard and architecture proof groups are defined in
`api-owned-loop-and-profile-boundary-test-spec.md`.

- town read-model tests assert town fields remain profile-owned.
- shared contract tests assert generic guards do not accept wrong profile
  responses.
- API route tests assert profile-specific endpoints return profile-specific
  `kind` values.
- sim-sandbox tests assert town runtime consumes town responses explicitly.
- architecture checks prevent `town*` imports from entering generic core files
  unless explicitly allowlisted.

## Non Goals

This boundary does not add:

- new city endpoints
- new factory endpoints
- new supply-chain endpoints
- profile registry runtime loading
- AI-generated residents
- UI navigation for profile selection
- proposal bridge behavior
- direct real-world object writes
- TimescaleDB or PostGIS

## Verification Commands

```powershell
npx.cmd tsx --test packages/shared/src/simulation.test.ts
npx.cmd tsx --test apps/api/src/routes/simulation.test.ts
npm.cmd --prefix apps\sim-sandbox-web exec vitest run src\runtime\simulationApiClient.test.ts src\runtime\simulationApiTownAdapter.test.ts
npm.cmd --prefix apps\api run typecheck
npm.cmd --prefix apps\sim-sandbox-web run typecheck
git diff --check
```

If a code pass adds architecture checks, include the relevant
`tools/architecture_checks/*simulation*` or shared contract check command in the
same gate.

## Rollback Path

If a new profile needs fields that do not fit the town contracts, add a sibling
profile response first. Do not weaken the town response guards or add
profile-specific optional fields to a generic envelope to make the compiler
quiet.

The core ledger should remain boring. The scenario profiles are where domain
meaning belongs.
