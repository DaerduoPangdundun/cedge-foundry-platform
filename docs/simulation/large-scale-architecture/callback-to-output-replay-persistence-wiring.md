# Callback To Output Replay Persistence Wiring

Date: 2026-06-25

## Purpose

PostgreSQL output replay source persistence now exists as a detached source.
This gate wires worker callback handling to an optional replay writer so callback
envelopes can be recovered later by the pending recovery scheduler.

This gate does not register a public route and does not add distributed worker
ownership. Route registration is handled by a later HTTP adapter gate.

## Write Position

The callback service order becomes:

```text
validate callback/run/job
decide worker result
apply decision to job
create result record
optionally persist output replay envelope
commit ledger when decision is ready_to_commit
mark result committed through service commit helper
```

The replay write must happen after result creation because it uses the final
`resultId`. It must happen before ledger commit so a replay persistence failure
does not create a committed ledger tick with no durable replay evidence.

## Allowed Work

This gate may:

```text
add an optional output replay writer interface to callback service stores
write the normalized callback result with resultId and receivedAt
reuse the PostgreSQL output replay source put helper as the writer
add callback service tests for writer ordering and failure behavior
update docs and sequencing
```

## Prohibited Work

This gate must not:

```text
register the HTTP callback route
change callback authentication or project access
claim or lease worker jobs
change retry policy
change pending recovery execution
add leader election
add blob storage or recompute sources
add metrics sinks or operations UI
```

## Failure Semantics

If the optional replay writer fails:

```text
job decision may already be applied
result record may already exist
ledger commit must not run
caller receives the writer error
callback retry can attempt replay persistence again
```

If no writer is provided:

```text
existing memory and unit-test paths behave exactly as before
```

## Contract Tests

This gate should prove:

```text
ready callback writes replay output before ledger commit
failed callback records replay output without ledger commit
result creation failure does not call the replay writer
replay writer failure prevents ledger commit and leaves result recorded
```

## Future Gates

After this boundary, the next safe gates are:

```text
callback idempotency response shape
worker callback auth token or signed header
output replay retention and cleanup policy
blob or object-store replay source
multi-instance ownership and lease design
leader election design
structured logger adapter
metrics adapter
operations UI control
```
