# API-Owned Loop And Profile Boundary Test Spec

Date: 2026-07-04

## Purpose

This spec turns the Phase 7B and Phase 7C design gates into testable proof
groups.

The goal is not to add broader city behavior yet. The goal is to make the
current town loop and the future profile boundary hard to regress:

- the playable town loop must be API-owned,
- worker evidence must remain evidence, not a hidden state source,
- town read models must remain profile-owned,
- generic core simulation contracts must stay profile-neutral.

## Test Group A: API-Owned Town Loop

Primary file:

```text
apps/api/src/routes/simulation.test.ts
```

Profile-owned route proof files:

```text
apps/api/src/routes/simulation_town_loop.test.ts
apps/api/src/routes/simulation_town_bootstrap.test.ts
apps/api/src/routes/simulation_worker_closed_loop_test_helpers.ts
```

### A1. Bootstrap Returns A Coherent Backend World

Arrange:

```text
POST /api/simulations/town-bootstrap
```

Assert:

- response `kind` is `simulation_town_bootstrap`;
- response `tick.authority` is `backend_ledger`;
- response `tick.committed` is `true`;
- returned run has at least one committed tick;
- `townSnapshot.townStatus.run.runId` matches `run.run.runId`;
- `townSnapshot.townResidents.runId` matches `run.run.runId`;
- `townWorld.runId` matches `run.run.runId`;
- `townWorld` contains bounded districts, facilities, resources, and residents
  derived from backend read models.

Not enough:

- checking only HTTP 200;
- checking only that `townWorld` exists;
- accepting a client projection as equivalent evidence.

### A2. Advance Moves The Same Backend Ledger

Arrange:

```text
POST /api/simulations/town-bootstrap
POST /api/simulation-runs/:runId/town-advance
GET  /api/simulation-runs/:runId/town-snapshot
GET  /api/simulation-runs/:runId/town-world
```

Assert:

- advance response `kind` is `simulation_town_advance`;
- advance `tick.authority` is `backend_ledger`;
- advance `tick.committed` is `true`;
- advanced tick index is greater than bootstrap tick index;
- direct snapshot read observes the same advanced run id;
- direct world read observes the same advanced run id;
- direct snapshot-derived world shape is compatible with direct world shape;
- no test-only local world synthesis is used to satisfy the assertion.

### A3. Background Advance Does Not Replace Snapshot Authority

Arrange:

```text
POST /api/simulation-runs/:runId/town-background-advance
```

Assert:

- response `kind` is `simulation_town_background_advance`;
- the response returns the current backend snapshot/world for the run;
- any queued worker job is separate evidence and does not pretend to be a
  committed tick;
- subsequent worker callback commit is the path that moves committed ledger
  state.

This test can stay pending until background advance is wired in the current test
harness, but the acceptance criteria must stay explicit.

## Test Group B: Worker Evidence Attachment

Primary files:

```text
apps/api/src/routes/simulation_worker_minimal_closed_loop.test.ts
apps/sim-sandbox-web/src/runtime/simulationApiClient.test.ts
apps/sim-sandbox-web/src/runtime/useTownSimulation.test.ts
apps/sim-sandbox-web/src/runtime/townRunStatus.test.ts
```

### B1. Worker Closed Loop Attaches To The Same Run

Arrange:

```text
town bootstrap
worker enqueue
worker claim
worker callback
worker job readback
worker result readback
worker output replay readback
```

Assert:

- worker job `runId` matches the bootstrapped run;
- callback result `runId` and `tickIndex` match the claimed work;
- callback commit updates ledger only through the simulation service commit path;
- replay readback returns source-chain attempt evidence;
- result/replay reads do not mutate recovery state.

### B2. Sandbox Reads Worker Evidence As Optional Evidence

Arrange:

```text
successful API ledger refresh
worker evidence query succeeds
worker evidence query fails
```

Assert:

- successful evidence read creates a `Workers` readiness check;
- empty evidence is distinguishable from failed ledger refresh;
- failed evidence read degrades to an empty evidence snapshot;
- failed evidence read does not discard a valid backend ledger snapshot;
- worker evidence does not override snapshot/world authority.

### B3. Sandbox Authority Gates Stay Closed

Arrange:

```text
client_projection source
backend_ledger source with zero committed ticks
backend_ledger source with one or more committed ticks
```

Assert:

- client projection keeps automation closed;
- zero committed backend ledger promotes explicit first-commit action;
- committed backend ledger may proceed to normal scoring only after readiness
  checks pass;
- worker evidence cannot open automation by itself.

## Test Group C: B-Side Proof Summaries

Primary files:

```text
apps/foundry-web/src/features/simulation/clients/simulationMinimalClosedLoop*.test.ts
apps/foundry-web/src/features/simulation/clients/simulationSystemDraftPlanning*.test.ts
```

### C1. Ledger Evidence Survives Report Layers

Assert that these fields survive result summary, receipt, audit, gate report,
proof summary, and proof bundle diff layers:

```text
ledgerAuthority
tickAuthority
committedTickCount
lastCommittedTick
summaryChangeCount
```

### C2. Worker Write Evidence Survives Report Layers

Assert that these fields survive the same layers:

```text
workerWriteStepCount
workerCallbackCommitCount
```

The tests must distinguish worker write drift from generic mutating-step drift.

## Test Group D: Profile Boundary Guards

Primary files:

```text
packages/shared/src/simulation.test.ts
apps/api/src/routes/simulation.test.ts
apps/sim-sandbox-web/src/runtime/simulationApiClient.test.ts
apps/sim-sandbox-web/src/runtime/simulationApiTownAdapter.test.ts
```

### D1. Response Guards Reject Wrong Profile Kinds

Assert:

- `isSimulationTownBootstrapResponse` rejects non-town bootstrap shapes;
- town snapshot/world/status/residents guards reject wrong `kind` values;
- generic ledger guards do not accept town-specific response kinds;
- client loaders reject mismatched profile response kinds before projection.

### D2. Town Runtime Consumes Town Responses Explicitly

Assert:

- sim-sandbox town adapter requires town response shape;
- town adapter does not silently consume arbitrary profile JSON;
- response kind mismatches fail before becoming town world state.

## Test Group E: Architecture Boundary Checks

Potential files:

```text
tools/architecture_checks/shared_contract_checks.mjs
tools/architecture_checks/frontend_contract_checks.mjs
tools/architecture_checks/platform_runtime_checks.mjs
```

The first pass should add checks only if existing architecture check structure
can express the boundary simply.

Suggested checks:

- generic API simulation core files do not import `apps/api/src/platform/simulation/town/*`;
- `packages/shared/src/simulation.ts` can export explicit town response types,
  but generic response guard names must not contain town field names such as
  `residentRisk`, `facilityBottleneck`, or `policyAffordability`;
- sim-sandbox town runtime may import town helpers, but generic shared clients
  should not depend on town runtime modules;
- new profile modules must be siblings of `town/*`, not additions to generic
  core files.

Do not add brittle text scans that reject legitimate route registration or
explicit profile response exports. Prefer targeted allowlists.

### Current Code Evidence

The first Group D/E code pass has landed:

- `checkSimulationProfileBoundary` rejects town profile imports from generic
  API simulation core files.
- `checkSimulationSharedContractProfileNeutrality` rejects generic shared
  simulation exports whose names contain town-specific field names such as
  `residentRisk`, `facilityBottleneck`, or `policyAffordability`, while still
  allowing explicit `SimulationTown*` profile contracts.
- `checkSimulationGenericClientTownRuntimeBoundary` rejects generic
  shared/foundry-web simulation client imports from sim-sandbox town runtime
  modules such as `town*` helpers or `simulationApiTownAdapter`, while allowing
  sandbox town runtime files to own those imports.
- `checkSimulationFutureProfileModuleLayout` rejects future city, factory, and
  supply-chain profile modules added directly under generic simulation core,
  while allowing profile-owned sibling folders and explicit runner, factory,
  or adapter prefixes.
- `tools/quality/check_architecture_boundaries.mjs` runs that check for every TypeScript
  import, shared simulation contract file, and simulation profile module path.
- `apps/api/src/platform/simulation/snapshot-adapters/index.ts` no longer
  re-exports the town ontology snapshot adapter from the generic snapshot
  adapter barrel.
- `apps/api/src/routes/simulation.test.ts` now keeps generic route access,
  ledger, ObjectSet materialization, metric, state, spatial, and proposal
  evidence proof under the route boundary.
- `apps/api/src/routes/simulation_town_loop.test.ts` proves town bootstrap and
  town advance responses carry same-run snapshot/status/residents/world views,
  and that the API can read the advanced run, snapshot, and world back from the
  simulation ledger at the committed tick.
- `apps/api/src/routes/simulation_town_bootstrap.test.ts` proves town bootstrap
  ObjectSet source metadata, strict readiness rejection, preview-only behavior,
  and saved ObjectSet resident derivation stay in a profile-owned route proof
  file.
- `apps/api/src/routes/simulation_worker_minimal_closed_loop.test.ts` proves
  worker callback output can commit town-shaped state, metric, event, result,
  and replay evidence, then serve the same committed tick through
  `/town-snapshot` and `/town-world`.
- `apps/sim-sandbox-web/src/runtime/townRunStatus.test.ts` proves sandbox
  automation stays closed for client projections and zero-commit backend
  ledgers, and that worker evidence cannot open automation without a committed
  backend ledger and recommendation branch.
- `apps/foundry-web/src/features/simulation/clients/simulationSystemDraftPlanningClosedLoopProofSummary.test.ts`
  and `simulationSystemDraftPlanningClosedLoopProofBundleDiff.test.ts` prove
  ledger authority, committed tick counts, worker write counts, and worker
  callback commit counts survive proof summary and bundle diff layers.
- `packages/shared/src/simulation_profile_boundary.test.ts` proves generic
  guards reject town profile responses and town guards reject non-town profile
  kinds.

## Fixture Rules

Use deterministic fixtures:

```text
generatedAt: 2026-07-04T00:00:00.000Z
scenarioId: town-proof-scenario
runId: town-proof-run
workerId: worker-proof-one
jobId: worker-job-proof-one
resultId: worker-result-proof-one
```

Fixtures should include:

- at least one district or region;
- at least one facility;
- at least one resource;
- at least one resident or resident cohort;
- at least one metric and event proving tick movement;
- optional worker result evidence tied to the same run.

Do not hard-code huge city-scale fixtures in this proof gate. Scale fixtures
belong to the capacity plan.

## File Size Rules

Targets:

```text
new test helper files: under 400 lines
new focused test files: under 600 lines
hard limit for all touched files: under 1000 lines
```

If `simulation.test.ts` grows toward 800 lines, split town loop proof into a
focused route test file before adding more cases.

Current split status:

```text
apps/api/src/routes/simulation.test.ts: generic route proof, under 600 lines
apps/api/src/routes/simulation_town_loop.test.ts: town loop proof, under 600 lines
apps/api/src/routes/simulation_town_bootstrap.test.ts: town bootstrap/source proof, under 600 lines
```

## Verification Commands

Minimum for a code pass touching only API/shared proof:

```powershell
npm.cmd --prefix packages\shared run build
npx.cmd tsx --test packages/shared/src/simulation.test.ts
npx.cmd tsx --test apps/api/src/routes/simulation.test.ts
npx.cmd tsx --test apps/api/src/routes/simulation_town_loop.test.ts
npx.cmd tsx --test apps/api/src/routes/simulation_town_bootstrap.test.ts
npx.cmd tsx --test apps/api/src/routes/simulation_worker_minimal_closed_loop.test.ts
npm.cmd --prefix apps\api run typecheck
git diff --check
```

Add sandbox verification when sandbox runtime changes:

```powershell
npm.cmd --prefix apps\sim-sandbox-web exec vitest run src\runtime\simulationApiClient.test.ts src\runtime\simulationApiTownAdapter.test.ts src\runtime\useTownSimulation.test.ts src\runtime\townRunStatus.test.ts
npm.cmd --prefix apps\sim-sandbox-web run typecheck
```

Add B-side verification when proof summary/report code changes:

```powershell
npm.cmd --prefix apps\foundry-web exec vitest run src\features\simulation\clients
npm.cmd --prefix apps\foundry-web run typecheck
```

Add architecture verification when architecture checks change:

```powershell
npm.cmd test -- tools/architecture_checks
```

Use the repository's actual architecture-check command if it is more specific
than the broad command above.

## Completion Criteria

The Phase 7B/7C proof is complete only when:

- API-owned loop tests prove bootstrap, advance, snapshot, and world readback
  from the same backend ledger path;
- worker evidence tests prove async evidence can attach without replacing
  snapshot authority;
- sandbox tests prove authority gates stay closed for projections and
  zero-commit ledgers;
- B-side tests prove ledger and worker write evidence survive proof layers;
- profile guard tests prove wrong profile kinds are rejected;
- architecture checks or targeted tests prove profile semantics do not leak into
  generic core contracts;
- verification commands are recorded with passing results.

Anything less is progress, but not completion of the proof gate.
