# Worker Callback Lease Expiry Boundary

Date: 2026-06-25

## Purpose

This gate defines when a worker callback is too stale to create new result evidence. It builds on the
existing job lease fields:

```text
leaseOwner
leaseToken
leaseExpiresAt
```

It does not add lease claiming, worker selection, token issuance, leader election, metrics, UI, or any
real-world object read/write path.

## Rule

The callback service checks lease freshness after job and token validation.

For new result evidence:

```text
callback.receivedAt <= job.leaseExpiresAt
```

If the callback is received after `leaseExpiresAt`, the service rejects it before job/result/replay/ledger
side effects.

For existing result evidence:

```text
existingResult.createdAt <= job.leaseExpiresAt
```

If the result was accepted while the lease was valid, later retries with the same owner/token may repair
output replay and finish pending commit even after the lease has expired. This keeps retry repair from
deadlocking a valid pending result.

## Why Existing Results Are Different

A common failure path is:

```text
valid callback creates result
output replay write fails
worker retries after lease expiry
```

Rejecting that retry would leave a valid `pending_commit` result for recovery only. This gate allows the
same lease holder to replay the already accepted result evidence, but it still prevents expired workers from
creating new output evidence.

## Ordering

The callback service order is:

```text
assert callback matches run
load callback job
assert callback matches job
assert callback matches lease token
lookup existing result by runId/tickIndex/outputHash
if existing: assert existing result was accepted before lease expiry
if missing: assert callback was received before lease expiry
continue idempotent replay or normal result flow
```

The existing-result path still requires the same lease token validation, so idempotency cannot bypass lease
ownership.

## Compatibility

Jobs without `leaseExpiresAt` keep the current draft behavior. A later production hardening gate can make
lease expiry mandatory after worker token issuance and scheduler lease claiming are fully wired.

## Not In This Gate

```text
claim-next-job
lease extension
lease stealing
worker registry
token minting or hashing
new database schema
metrics or audit sink
UI
```

## Verification

Focused tests must prove:

```text
stale callbacks without existing result are rejected before side effects
stale callbacks cannot create a result
valid pending result retries can repair replay after lease expiry
stale duplicate replay still requires the lease token
```
