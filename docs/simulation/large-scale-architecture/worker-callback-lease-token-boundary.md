# Worker Callback Lease Token Boundary

Date: 2026-06-25

## Purpose

This gate prevents arbitrary callback submitters from completing a leased worker job. It uses the lease
evidence that already exists on `SimulationWorkerJobRecord`:

```text
leaseOwner
leaseToken
leaseExpiresAt
```

The boundary is intentionally narrow. It is not a platform-wide worker auth system and it does not add
worker registration, token minting, token hashing, leases claims, leader election, metrics, UI, or real-world
object writes.

## Callback Claim

The HTTP route may pass a callback claim from headers into the normalized callback request:

```text
x-simulation-worker-owner
x-simulation-worker-token
```

The normalized request stores the claim as:

```text
leaseOwner
leaseToken
```

The route remains a thin adapter. It does not validate the token against storage and it does not decide
whether a job can be completed.

## Service Rule

The callback service validates the claim after loading the job and before idempotent result lookup or any
job/result/replay/ledger side effect.

Rules:

```text
leased job with leaseToken requires callback leaseToken
provided leaseToken must match job.leaseToken
provided leaseOwner must match job.leaseOwner when the job has one
jobs without leaseToken keep the current compatibility path
```

The compatibility path is deliberate for existing tests and memory-only drafts. A later worker-auth gate can
make tokens mandatory for all production callback routes after token issuance exists.

Worker-decision terminal jobs keep their lease evidence in the job payload. That evidence is not an active
lease claim after completion; it is retry/audit evidence so idempotent callback replay cannot bypass the
same token check after a result was created but before replay or ledger commit completed.

## Ordering

The service ordering is:

```text
assert callback matches run
load callback job
assert callback matches job
assert callback matches active lease claim
lookup existing result by runId/tickIndex/outputHash
continue idempotent replay or normal result flow
```

This order keeps unauthorized callbacks from learning whether matching result evidence already exists.

## Not In This Gate

```text
token issuance
token hashing at rest
token rotation
lease expiry enforcement at callback time
worker registry
new database tables
new route paths
UI exposure
metrics or audit sink
```

Lease expiry remains a job lifecycle concern. This gate only proves the callback was submitted by the current
lease holder according to the job evidence.

## Verification

Focused tests must prove:

```text
normalized callback claim trims owner and token
route forwards worker owner and token headers into callback claim
leased jobs reject missing tokens before result creation
leased jobs reject wrong tokens before result creation
leased jobs accept matching owner and token
duplicate callback replay still respects lease token validation
```
