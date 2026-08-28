# Worker Route Test Split Boundary

Date: 2026-06-25

## Purpose

This gate keeps the simulation route test surface below the 1000-line file limit while worker control-plane routes continue to grow.

The existing `simulation.test.ts` should stay focused on scenario, run, tick, ledger query, project access, and snapshot access behavior. Worker callback, claim, and manual enqueue route behavior should live in a separate worker-route test file.

## Split

Move worker-route tests into:

```text
apps/api/src/routes/simulation_worker_routes.test.ts
```

Keep these in the main route test:

```text
capabilities
scenario create/list/get
run create/get/list
tick advance
events/metrics/state
project access
snapshot materializer route access
```

Move these to the worker route test:

```text
callback route delegation
claim route delegation
manual enqueue route delegation
missing project scope for worker routes
missing injected worker handlers
```

## Non Goals

This gate does not change route behavior. It only changes test ownership.

It should not add:

- new production routes
- new runtime services
- new scheduler behavior
- new worker execution behavior
- new UI
- new database schema

## Acceptance Criteria

- `simulation.test.ts` stays well below 1000 lines.
- `simulation_worker_routes.test.ts` stays well below 1000 lines.
- existing worker route assertions keep covering access failure, delegation, and missing handler behavior.
- focused route tests pass.
- API typecheck passes.
- simulation test suite passes.
