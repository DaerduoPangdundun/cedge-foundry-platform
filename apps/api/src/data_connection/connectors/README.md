# Data Connection Connector Runtime Layer

This directory is the API-side connector control layer. It defines how Data
Connection routes generic connector operations to runtime adapters without
placing heavy vendor implementations in `apps/foundry-web/src/features`.

## Layers

- Shared protocol: `packages/shared/src/data_connection.ts`
- API adapter boundary: `apps/api/src/data_connection/connectors/adapter.ts`
- API registry: `apps/api/src/data_connection/connectors/registry.ts`
- Heavy runtime implementation: `packages/connectors/<vendor>/`,
  `apps/connectors/<vendor>-service/`, or an external service/image

## Adapter And Execution Ports

The adapter owns connector identity, catalog materialization, source snapshots,
and read/discovery translation:

- `testConnection`
- `discoverSources`
- `inspectSchema`
- `previewRecords`

Processing and mutation are separate runtime ports:

- `adapter.sync.plan` and `adapter.sync.run` expose bounded synchronization to
  the Data Connection sync orchestrator.
- `adapter.writeback.execute` exposes connector mutation only to the governed
  proposal/approval writeback service.

Flat `adapter.planSync`, `adapter.runSync`, and `adapter.writeBackRecords`
members are not part of the contract. This keeps catalog/read translation,
processing orchestration, and governed mutation independently replaceable and
allows connector-service or Agent deployment without moving platform policy
into a vendor adapter.

The adapter may call a local package, a process, a containerized service, or a
remote connector runtime. It should not own UI-specific state.

## Worker And Egress Are Separate

`manifest.runtime.worker` declares where connector capabilities execute.
`manifest.runtime.network` declares how that worker reaches the source. A
`foundry_worker` may use `direct_egress` or a network-only `agent_proxy`; Agent
proxy never owns `testConnection`, discovery, sync, or writeback execution.

`agent_worker` is an explicit legacy exception for native workstation runtimes.
Only those manifests are eligible for direct, allowlisted connector Agent service
dispatch. Connector job relay is not supported. PostgreSQL and Windchill remain
Foundry-worker-owned while their HTTP/TCP source traffic can run through the
network-only Agent proxy.

## Source Credential Boundary

Source credentials are managed by the platform secret store, not by connector
registry JSON, source-instance records, operation records, sync snapshots, or
browser state. `GET /api/data-connection/source-credentials` exposes only public
metadata: source id, required/configured status, secret reference, and rotation
state. `POST /api/data-connection/source-credentials/rotate` accepts a new value
through the authenticated project-write route and stores it with purpose
`data_connection_credential`; the response never includes the secret value.

Connector adapters may receive a resolved secret reference or connector-runtime
credential context, but they must not persist raw credential material back into
Data Connection read models. Heavy vendor services remain responsible for their
own runtime-specific authentication exchange after the API boundary resolves the
platform credential reference.

## Governed Webhook Boundary

Generic outbound webhooks run through `POST /api/data-connection/operations`
with `operationType: "test_webhook"`. The API-side executor owns payload schema
validation, payload byte limits, process-local rate-limit audit state, dry-run
records, and explicit live-dispatch gating. A connector catalog must declare a
`DataConnectionWebhook.execution` policy before the registry treats the webhook
as executable. Default catalog policies should prefer `dispatchMode: "dry_run"`;
live HTTP is allowed only when the policy is `dispatchMode: "live"` and the
request sets `dryRun: false`.

Webhook execution records may expose method, dry-run/live mode, payload bytes,
idempotency key, response status code, and rate-limit window metadata. They must
not expose endpoint credentials or secret values. Connector services remain the
right place for production vendor authentication, signing, retries, and any
heavy request construction beyond the generic JSON shell.

## Heavy Connector Rule

Large connector implementations stay outside the frontend and outside the core
Data Connection service. The API adapter should remain a thin boundary that
validates requests, resolves credentials, calls the runtime, and normalizes
responses into the shared protocol.

## Codebeamer Runtime Selection

The built-in `platform.codebeamer` adapter is connector-service-only. It
publishes the Codebeamer Source Type and runtime requirements, but does not
publish Sources, Syncs, fixture snapshots, or executable operations unless an
authoritative connector service/agent is registered. Connector-service
operations use `/manifest` and `/dispatch`; missing, expired, reverse-tunnel,
or incompatible agents fail explicitly and never dispatch to an in-process
fixture or vendor client.

Codebeamer writeback remains behind the connector-service boundary. The API
adapter can declare and dispatch the generic `writeBackRecords` operation when
the service is configured, but the connector service itself enforces dry-run by
default and blocks live writes unless its operator sets
`CODEBEAMER_ENABLE_WRITEBACK=true`.

Two focused smoke commands cover this boundary:

- `npm run probe:codebeamer:credentials` checks the Codebeamer server directly
  with the configured `CODEBEAMER_BASE_URL`, `CODEBEAMER_API_ROOT`,
  `CODEBEAMER_USERNAME`, and `CODEBEAMER_PASSWORD`. It probes anonymous
  protection, Basic auth, form login, and project-list access without printing
  the password.
- `npm run smoke:codebeamer:connector-service` checks a running connector
  service through `/health`, `/manifest`, `testConnection`, and dry-run
  `writeBackRecords`.
- `npm run smoke:codebeamer:platform-writeback-dry-run` checks the platform API
  path through auth, governed writeback dry-run, proposal metadata, operation
  linkage, and proposal listing.
- `npm run smoke:codebeamer:local-stack` starts a temporary connector service
  and platform API on free local ports, then runs the credential probe,
  connector-service smoke with `testConnection` required, and platform dry-run
  writeback smoke in one pass.
- `CODEBEAMER_LIVE_WRITE_CONFIRM=true npm run smoke:codebeamer:local-stack-live-write`
  starts the same temporary stack with `CODEBEAMER_ENABLE_WRITEBACK=true`, then
  runs governed platform dry-run -> approve -> execute for create and update,
  reading the Codebeamer item back from REST after each mutation. It also
  prepares an approved create proposal and executes it through
  `/api/data-connection/writeback/proposals/drain`, with REST readback of the
  drain-created item. The temporary platform API runs the `foundry-platform`
  preset with memory persistence and also drains a separate approved proposal
  through `/api/runtime/projections/drain`, proving the registered writeback
  projection worker path. Finally, it probes
  `CODEBEAMER_EXPECT_BLOCKED_TRACKER_REF` (default `tracker:3253`) and expects a
  governed create proposal to fail with blocked/403 field-policy evidence. This
  command mutates the target tracker and is intentionally opt-in.

Source Live and the Data Connection workbench proposal queue expose both drain
paths: direct proposal drain and runtime projection-worker drain. The projection
worker action calls `/api/runtime/projections/drain`, records the worker
transaction/error summary in the operation log, and refreshes the project-scoped
proposal list.

The platform API exposes this governed dispatch through
`POST /api/data-connection/writeback`. The route is project-write scoped,
overrides request-body actor/scope with the authenticated route scope, dispatches
to the matching connector adapter, and records a `writeback_records` operation
against the connector object.

`POST /api/data-connection/syncs/run` accepts optional `objectRefs` in the
request body. Connector-backed execution forwards those refs to `runSync` so a
caller can target connector objects such as `tracker:<id>` or `project:<id>`;
when omitted, the API falls back to the sync/source identifiers for backward
compatibility.

Recurring sync execution is explicit and auditable. `GET
/api/data-connection/sync-schedules` lists persisted schedule records, `POST
/api/data-connection/sync-schedules` creates or updates a project-scoped
schedule, and `POST /api/data-connection/sync-schedules/drain` runs due
schedules through the same connector-backed `runSync` path. The API records the
last run id/status and computes the next run time; connector services do not own
platform scheduling policy.

Connector object refs can also be inspected directly without registering a
source instance first. `GET /api/data-connection/connector-objects/:objectRef/schema`
and `GET|POST /api/data-connection/connector-objects/:objectRef/preview`
require `sourceTypeId` and route through the matching adapter's
`inspectSchema`/`previewRecords` operations. This keeps Codebeamer refs such as
`tracker:<id>` generic at the API boundary while still supporting object-level
schema and record preview.
