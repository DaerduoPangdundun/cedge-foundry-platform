# API-Owned Playable Loop Proof Boundary

Date: 2026-07-04

## Purpose

This gate moves the town simulation from "backend pieces exist" to "the
playable loop is provably API-owned."

The worker, replay, ledger, town snapshot, and frontend client surfaces now
exist as separate slices. The next design step is to prove that a sandbox run can
be bootstrapped, advanced, read back, and inspected through one coherent backend
source of truth before adding larger city behavior, richer UI, or AI-driven
resident logic.

## Loop Under Test

The proof covers this path:

```text
town ontology draft or fallback draft
  -> POST /api/simulations/town-bootstrap
    -> backend ledger first committed tick
    -> townSnapshot
    -> townWorld
  -> POST /api/simulation-runs/:runId/town-advance
    -> backend ledger next committed tick
    -> refreshed townSnapshot
    -> refreshed townWorld
  -> GET /api/simulation-runs/:runId/town-snapshot
  -> GET /api/simulation-runs/:runId/town-world
  -> optional worker enqueue / claim / callback
  -> worker job/result/replay readback
  -> sim-sandbox readiness and B-side proof summaries
```

The proof is not a full game loop. It is the smallest backend-owned loop that
shows a playable town client can hydrate, advance, and inspect evidence without
inventing authoritative state in the browser.

## Required Invariants

### API Authority

- Town bootstrap responses must return `simulation_town_bootstrap`.
- Town advance responses must return `simulation_town_advance`.
- Committed tick responses inside town bootstrap and advance must carry
  `authority: "backend_ledger"` and `committed: true`.
- Preview tick responses must remain `authority: "backend_preview"` and
  `committed: false`.
- Client projections must never be accepted as committed backend evidence.

### Snapshot And World Coherence

- `townSnapshot.townStatus.run.runId` must match the run returned by bootstrap
  and advance.
- `townSnapshot.townResidents.runId` must match the same run.
- `townWorld.runId` must match the same run.
- Snapshot-derived world shape must stay coherent across direct snapshot and
  direct world reads after advance.
- `townWorld` remains a derived read model. It must not become a second state
  store or a client-authored authority.

### Ledger Movement

- Bootstrap must create at least one committed ledger tick.
- Advance must move the committed ledger forward for the same run.
- A snapshot read after advance must observe the advanced run state rather than
  a stale bootstrap projection.
- If a run has backend authority but zero committed ticks, the sandbox must keep
  automation gated and promote an explicit first-commit action.

### Worker Evidence

- Worker evidence is optional for the playable loop, but when present it must be
  read through the shared worker query guards.
- Worker evidence fetch failures must degrade to an empty evidence snapshot and
  must not invalidate a successful ledger refresh.
- Worker result and replay readback must remain evidence reads. They must not
  mutate recovery state or run additional commits.
- Worker write proof summaries must preserve the counts that distinguish worker
  writes from generic mutating steps.

### Frontend Runtime

- The sim sandbox may keep draft/client projection fallback paths for local
  development, but backend ledger state wins whenever a valid API response is
  present.
- Run-control readiness must expose a `Workers` check when worker evidence has
  been loaded or intentionally observed as empty.
- Autopilot must stay closed for explicit client projections and for backend
  ledgers without committed ticks.
- App composition should pass backend-derived summaries into runtime helpers;
  scheduler decisions should stay outside React rendering code.

### B-Side Proof Surface

- Minimal closed-loop reports must retain ledger authority, tick authority,
  committed tick count, and last committed tick evidence.
- Worker write proof must retain `workerWriteStepCount` and
  `workerCallbackCommitCount`.
- Receipt, audit, gate-report, and proof-bundle diffs must keep summary evidence
  drift separate from generic counter drift.

## Non Goals

This gate does not add:

- city-scale population generation
- AI resident identity generation
- realtime ECS updates in PostgreSQL
- a new UI surface
- proposal bridge writes
- direct real-world object writes
- direct tick-runner reads from real-world objects
- TimescaleDB or PostGIS
- worker pool orchestration
- leader election

## Code Gate

The first implementation pass should update only the narrow proof and runtime
readiness surfaces needed to make the loop verifiable:

The detailed proof groups are defined in
`api-owned-loop-and-profile-boundary-test-spec.md`.

```text
apps/api/src/routes/simulation.test.ts
apps/api/src/routes/simulation_worker_minimal_closed_loop.test.ts
apps/sim-sandbox-web/src/runtime/simulationApiClient.test.ts
apps/sim-sandbox-web/src/runtime/useTownSimulation.test.ts
apps/sim-sandbox-web/src/runtime/townRunStatus.test.ts
apps/foundry-web/src/features/simulation/clients/*minimal*closed*loop*.test.ts
```

Production code changes should be limited to the helpers required by those
tests:

```text
apps/api/src/platform/simulation/town/*
apps/api/src/routes/simulation.ts
apps/sim-sandbox-web/src/runtime/*
apps/foundry-web/src/features/simulation/clients/*
packages/shared/src/simulation.ts
```

If shared runtime guards, route builders, or response types change,
`packages/shared` must be rebuilt before API typecheck because API runtime
imports consume the built shared package export.

## Acceptance Criteria

- API test proves bootstrap returns `townSnapshot` and `townWorld` from the same
  run as the committed bootstrap tick.
- API test proves advance moves the ledger and direct snapshot/world reads after
  advance observe the same run and compatible world shape.
- API test proves worker enqueue, claim, callback, result readback, and replay
  readback can be attached to the same run without replacing the normal ledger
  snapshot path.
- sim-sandbox tests prove worker evidence readiness is visible, evidence fetch
  failures degrade without breaking ledger refresh, and client projections do
  not open automation.
- foundry-web tests prove worker write counts and ledger authority evidence
  survive report, receipt, audit, gate, and proof-bundle layers.
- No new route directly reads or writes real-world objects.
- No new UI or proposal bridge behavior is added by this gate.

## Verification Commands

```powershell
npm.cmd --prefix packages\shared run build
npx.cmd tsx --test apps/api/src/routes/simulation.test.ts
npx.cmd tsx --test apps/api/src/routes/simulation_worker_minimal_closed_loop.test.ts
npm.cmd --prefix apps\sim-sandbox-web exec vitest run src\runtime\simulationApiClient.test.ts src\runtime\useTownSimulation.test.ts src\runtime\townRunStatus.test.ts
npm.cmd --prefix apps\foundry-web exec vitest run src\features\simulation\clients
npm.cmd --prefix apps\api run typecheck
npm.cmd --prefix apps\sim-sandbox-web run typecheck
npm.cmd --prefix apps\foundry-web run typecheck
git diff --check
```

The command set can be narrowed for a documentation-only pass, but the code gate
is not complete until the relevant API, sandbox, and B-side proof tests pass.

## Rollback Path

If this gate reveals a mismatch between town snapshot, town world, and worker
evidence, do not patch the frontend to hide the mismatch. Roll back to the last
known backend ledger contract and fix the API read-model or shared guard first.

The browser can render draft fallbacks for development, but it must not be used
to paper over a broken backend-owned loop.
