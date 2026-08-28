# Worker Job Claim Acquisition Boundary

Date: 2026-06-25

## Purpose

This gate introduces a narrow way for a worker-facing caller to claim one available simulation job without
building a scheduler loop or worker pool. It is a store boundary, not a runtime daemon.

The allowed operation is:

```text
claimNextJob(query, leaseRequest)
```

It returns one leased job or `null`.

## Selection Rule

Only jobs that are safe to lease can be claimed:

```text
status in queued, retry_wait
attempt < maxAttempts
```

The stable ordering is:

```text
createdAt asc
jobId asc
```

Optional filters may narrow the claim:

```text
runId
scenarioId
tickIndex
```

The claim operation uses the same `leaseSimulationWorkerJob` lifecycle helper as explicit `leaseJob(jobId)`,
so attempt increment, owner, token, expiry, and validation stay in one place.

## PostgreSQL Boundary

The PostgreSQL adapter may use a single transaction with row locking:

```text
select ... for update skip locked
update selected job with lease fields
```

This is not leader election. It only prevents two concurrent claimers in the same database from leasing the
same row.

## Not In This Gate

```text
background polling loop
worker pool selection
priority queue
fairness across tenants
lease extension
claim metrics
HTTP worker pull route
UI pending job panel
real-world object reads or writes
```

Schedulers and routes can be added later by composing this store method, but they do not belong in this
gate.

## Verification

Focused tests must prove:

```text
claimNextJob returns null when no queued or retry_wait job is available
claimNextJob picks the oldest claimable job
claimNextJob respects run/scenario/tick filters
claimNextJob skips jobs at maxAttempts
claimNextJob uses the normal lease transition
```
