# Worker Pull Route Contract

Date: 2026-06-25

## Purpose

This gate exposes a narrow HTTP boundary for claiming one simulation worker job. It composes the existing
store-level `claimNextJob` operation, but it does not start a scheduler loop, worker pool, background daemon,
metrics surface, or UI.

## Route

```text
POST /api/simulation-workers/jobs/claim
```

Project access follows the same write-scoped simulation gate as worker callbacks. Authenticated deployments
must include `projectId` in the query string.

## Request

The route accepts a small JSON body:

```text
workerId?: string
runId?: string
scenarioId?: string
tickIndex?: number
leaseMs?: number
```

The worker owner is resolved as:

```text
body.workerId
x-simulation-worker-owner
authenticated actor
```

The route/runtime creates the lease token. Workers do not provide their own callback token in this gate.

## Response

When a job is claimed:

```text
kind: simulation_worker_claim
claimed: true
job
leaseOwner
leaseToken
leaseExpiresAt
```

When no job is available:

```text
kind: simulation_worker_claim
claimed: false
job: null
```

The returned `leaseToken` is the token the worker must send back to the callback route as
`x-simulation-worker-token`.

## Runtime Boundary

The runtime handler may:

```text
normalize leaseMs with a bounded default
generate a lease token
calculate leaseExpiresAt
call workerStores.jobs.claimNextJob
return the leased job or null
```

The runtime handler must not:

```text
poll repeatedly
choose a worker pool
prioritize across tenants
run the simulation
commit ledger data
write real-world objects
emit metrics or UI state
```

## Verification

Focused tests must prove:

```text
route requires POST
route maps project write access before calling the worker claim service
route forwards owner, filters, and scope to the service
unconfigured service returns a public 501
runtime handler returns null when no claimable job exists
runtime handler signs a leased job with generated token and bounded lease expiry
```
