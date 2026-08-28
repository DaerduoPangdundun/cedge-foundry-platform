# Worker Callback Idempotent Replay Boundary

Date: 2026-06-25

## Purpose

This gate makes worker callback retries stable without turning the callback route into a second ledger.
The boundary is the existing worker result evidence:

```text
runId
tickIndex
outputHash
```

The callback service may reuse an existing result for the same evidence, but it must not add worker
tokens, leases, leader election, public UI, metrics wiring, or real-world writes in this gate.

## Current Problem

The runtime handler currently creates a fresh `resultId` for every normalized callback. The worker result
store already deduplicates by `(runId, tickIndex, outputHash)`, but the service can still do unnecessary
side effects before it discovers the duplicate.

The important failure mode is:

```text
result created
output replay write fails
ledger commit is skipped
worker retries the same callback
```

The retry must reuse the original `resultId`, write replay evidence with that `resultId`, and continue the
commit path when the run is still ready for the tick.

## Allowed Code Shape

Allowed:

```text
SimulationWorkerResultStore.getResultByOutputHash
callback service duplicate lookup after job/run validation
replay writer reuse of the existing resultId
focused service and runtime handler tests
```

Not allowed:

```text
new HTTP paths
worker auth token validation
lease ownership enforcement
leader election
new PostgreSQL schema
UI status surface
metrics store writes
real object reads or writes
```

## Service Semantics

The service flow is:

```text
validate callback matches run
load and validate callback job
lookup existing result by runId, tickIndex, outputHash
if missing: create result, write replay, commit when ready
if existing: reuse existing resultId
if existing pending_commit and tick is still ready: write replay with existing resultId, then commit
if existing committed/duplicate/conflict/failed/not_ready: return existing evidence without new writes
```

The existing-result path must not call `applyDecisionToJob` again. Job transitions are evidence of a
worker attempt, while result idempotency is keyed by stable output evidence.

## PostgreSQL Alignment

The current PostgreSQL worker result table already has:

```text
unique (organization_id, space_id, run_id, tick_index, output_hash)
```

The output replay table is keyed by `result_id` and uses upsert semantics. That is enough for this gate,
so no schema change is required.

## Verification

Focused tests must prove:

```text
duplicate committed callbacks reuse the existing resultId
duplicate committed callbacks do not write output replay again
duplicate pending callbacks reuse the existing resultId for replay repair
duplicate pending callbacks can complete the commit path
```

The broader verification remains:

```text
npx tsx --test apps/api/src/platform/simulation/simulation_worker_callback_service.test.ts apps/api/src/platform/simulation/simulation_worker_callback_runtime_handler.test.ts
npm --prefix apps/api run typecheck
git diff --check
line count under 1000
```
