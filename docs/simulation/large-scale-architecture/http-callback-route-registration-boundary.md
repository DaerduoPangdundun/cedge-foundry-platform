# HTTP Callback Route Registration Boundary

Date: 2026-06-25

## Purpose

Worker callback request contracts, callback service flow, replay persistence
wiring, and output replay sources now exist as separate internal seams. This
gate registers the HTTP callback route as a narrow adapter.

The route adapter must not own worker recovery semantics. It only performs HTTP
matching, project write access, body parsing, callback normalization, and
delegation to an injected callback handler.

## Route

```text
POST /api/simulation-runs/:runId/worker-jobs/:jobId/ticks/:tickIndex/result
```

The route uses the same project write access gate as other simulation mutations:

```text
projectId is required when auth is enabled
actor must have project write access
```

## Allowed Work

This gate may:

```text
register the callback path in simulation routes
reuse matchSimulationWorkerCallbackRoute
reuse normalizeSimulationWorkerCallbackRequest
delegate to an injected simulation worker callback handler
return 501 when the runtime has no callback handler
add route tests for success, access failure, method failure, and unconfigured handler
```

## Prohibited Work

This gate must not:

```text
assemble worker stores inside the route
load run or committed tick evidence in the route
claim or lease worker jobs
change retry policy
add idempotent callback response reconstruction
start pending recovery scheduler
add metrics sinks or operations UI
```

## Handler Contract

The injected handler receives:

```text
callback
access actor and project scope
route params already normalized by callback contract
```

The handler owns service-level dependencies such as run lookup, job/result
stores, replay persistence writer, and ledger commit helper.

## Failure Semantics

If the route matches but no handler is attached:

```text
501 simulation worker callback handler is not configured
```

If project access fails:

```text
the handler is not called
```

If normalization fails:

```text
the handler is not called
```

## Future Gates

After this boundary, the next safe gates are:

```text
callback idempotency response shape
worker callback auth token or signed header
output replay retention and cleanup policy
multi-instance ownership and lease design
leader election design
```
