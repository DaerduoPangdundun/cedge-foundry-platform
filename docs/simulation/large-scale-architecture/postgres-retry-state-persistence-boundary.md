# PostgreSQL Retry State Persistence Boundary

Date: 2026-06-25

## Purpose

The pending recovery scheduler can now attach PostgreSQL ledger, worker result,
and scheduler state adapters in PostgreSQL simulation mode. This gate adds the
next narrow durability layer: retry state persistence.

Retry state persistence is not worker ownership. It records when a failed or
blocked recovery result should be retried, dead-lettered, or treated as
completed. It does not claim work, lease work, start background loops, or change
worker job/result lifecycle semantics.

## Layer Position

```text
bounded recovery cycle
  -> retry state provider interface
  -> PostgreSQL retry state provider
  -> platform_simulation_retry_state
```

Core runtime composition may inject this provider only when:

```text
PLATFORM_SIMULATION_PERSISTENCE_MODE=postgres
```

The memory runtime path remains memory-backed.

## Storage Shape

The table is:

```text
platform_simulation_retry_state
```

Tenant scope:

```text
organization_id
space_id
result_id
```

Query columns mirror the provider contract:

```text
status
attempt_count
next_retry_at
last_decision
last_diagnostic_code
dead_letter_reason
updated_at
payload
```

`payload` stores the canonical provider state. Top-level columns exist only for
due-work queries, readiness evidence, and future observability.

## Allowed Work

This gate may:

```text
add platform_simulation_retry_state to the simulation baseline schema
add due retry state index
add RLS, force RLS, reset, and storage parameter entries
add a PostgreSQL provider for getRetryState, listDueRetryStates, and putRetryState
include the table in PostgreSQL simulation readiness evidence
inject the provider in PostgreSQL simulation mode
add skipped-by-default PostgreSQL integration coverage
```

## Prohibited Work

This gate must not:

```text
add worker claim or lease semantics
add leader election
modify worker job or worker result state from the provider
change retry policy behavior
register routes
start or enable the scheduler by default
add operations UI
add metrics sinks or structured log persistence
```

## Contract Tests

The PostgreSQL integration gate should prove:

```text
missing retry state returns undefined
put stores and returns the canonical state
get returns defensive copies
due retry query filters retry_wait by nextRetryAt and limit
due retry query orders by nextRetryAt then resultId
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
retry state cleanup and retention policy
multi-instance ownership and lease design
leader election design
structured logger adapter
metrics adapter
operations UI control
```

## Rollback

Rollback removes:

```text
platform_simulation_retry_state
postgres_simulation_retry_state_provider.ts
postgres_simulation_retry_state_provider.integration.test.ts
```

The memory provider, retry policy, bounded recovery cycle, scheduler state store,
and default-disabled runtime service should continue to work independently.
