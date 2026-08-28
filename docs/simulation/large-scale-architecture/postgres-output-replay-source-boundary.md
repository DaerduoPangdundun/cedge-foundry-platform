# PostgreSQL Output Replay Source Boundary

Date: 2026-06-25

## Purpose

Pending recovery can now keep scheduler state and retry state in PostgreSQL.
The next missing durability layer is the replay source for worker output.

This gate adds a PostgreSQL-backed replay source for already produced worker
output envelopes. It lets the existing source chain load replay output by
result evidence and then pass the envelope through the existing replay adapter.

This is not a distributed worker launch. Callback persistence wiring is layered
on top of this source by a separate callback service gate.

## Layer Position

```text
pending recovery executor
  -> output replay source chain
  -> PostgreSQL output replay source
  -> platform_simulation_worker_output_replays
  -> output replay adapter
  -> recovery helper
```

The source does not call the recovery helper. It only loads replay output.

## Storage Shape

The table is:

```text
platform_simulation_worker_output_replays
```

Tenant and lookup scope:

```text
organization_id
space_id
result_id
job_id
run_id
tick_index
output_hash
```

The table stores a normalized worker result envelope in `payload`. Top-level
columns exist for exact lookup and future retention work.

## Allowed Work

This gate may:

```text
add the output replay table to the simulation baseline schema
add lookup indexes, RLS, force RLS, reset, and storage parameter entries
add a PostgreSQL replay source implementing SimulationWorkerOutputReplaySource
add a narrow put helper for callback persistence wiring
inject the source into PostgreSQL simulation runtime composition
include the table in readiness evidence
add skipped-by-default PostgreSQL integration coverage
```

## Prohibited Work

This gate must not:

```text
change callback handling to persist replay output automatically
add blob storage or external object storage
recompute worker output
claim or lease worker jobs
add leader election
change retry policy
register routes
start or enable the scheduler by default
add operations UI or metrics sinks
```

## Contract Tests

The PostgreSQL integration gate should prove:

```text
put stores a normalized replay envelope
load returns found for matching result evidence
load returns defensive copies
load returns not_found for output hash mismatch
```

The gate remains skipped unless:

```text
FOUNDRY_SIMULATION_POSTGRES_TEST=1
FOUNDRY_DATABASE_URL or DATABASE_URL
```

## Future Gates

After this boundary, the next safe gates are:

```text
output replay retention and cleanup policy
blob or object-store replay source
multi-instance ownership and lease design
leader election design
structured logger adapter
metrics adapter
operations UI control
```

## Rollback

Rollback removes:

```text
platform_simulation_worker_output_replays
postgres_simulation_output_replay_source.ts
postgres_simulation_output_replay_source.integration.test.ts
```

The output replay adapter, source chain, retry state provider, scheduler state
store, and default-disabled runtime service should continue to work
independently.
