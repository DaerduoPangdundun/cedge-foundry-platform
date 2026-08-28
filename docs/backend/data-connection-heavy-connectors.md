# Data Connection Heavy Connector Architecture

Data Connection is the control plane. Foundry workers execute connector
capabilities. Network egress is a separate concern.

This boundary is mandatory for connectors that may grow to thousands of lines,
require vendor SDKs, run native clients, need VPN access, or carry license and
environment-specific dependencies.

Current status as of 2026-07-14: worker execution and source-network egress are
separate contracts. PostgreSQL and Windchill declare `foundry_worker` execution;
they can use either `direct_egress` or a network-only `agent_proxy`. The Agent
proxy is now a real multiplexed WebSocket-to-TCP transport with exact source,
policy, destination, port, protocol, and Agent binding. Connector job polling and
result relay are removed; the Agent never receives connector operations or source
credentials.

New network-capable connectors must follow the Foundry-worker boundary. Adding
connector capability code to an Agent is not allowed. Native-client connectors
that cannot yet move off the workstation must declare `agent_worker` explicitly
so the legacy exception remains visible and removable.

The main ongoing reconciliation points are:

- keep `apps/api/src/data_connection/connectors/<source>` as thin API-side
  adapter code, not heavy vendor runtime logic;
- keep heavy SDK/native/runtime behavior in `apps/connectors`,
  `packages/connectors`, or plugin-owned service boundaries;
- align Data Connection source ids with ontology data source ids;
- align Data Connection webhook action ids with ActionType registry ids.

## Layers

1. `packages/shared/src/data_connection.ts`
   - Shared API protocol and serializable request/response types.
   - No runtime dependencies.

2. `packages/connectors`
   - Connector runtime contracts, manifest validation, and reusable test
     harnesses.
   - May depend on shared protocol.
   - Must not depend on `apps/api`, `apps/foundry-web`, React, route handlers,
     or UI modules.

3. `apps/connectors`
   - Out-of-process connector services.
   - Owns process lifecycle, runtime dispatch, service adapters, and deployment
     packaging for heavy connectors.
   - Owns local agent topology decisions through
     `apps/connectors/src/agent_topology.ts`.
   - Uses `startConnectorServiceServer` for process lifecycle and vendor
     entrypoints such as `apps/connectors/src/vendors/dassault/server.ts`.
   - Exposes runtime dispatch through `POST /dispatch` with the shared
     `DataConnectionConnectorRequest` and `DataConnectionConnectorResponse`
     protocol.
   - Must not import `apps/api` internals or frontend code.

4. `apps/api/src/data_connection/connectors`
   - Thin API control-plane adapters.
   - Resolves project scope and source credential references, routes calls to
     connector runtimes, and normalizes results into the shared protocol.
   - Should not contain heavy vendor SDKs or connector business logic.
   - Service-hosted runtimes are reached through a connector service client
     adapter that dispatches shared connector requests; API code must not import
     vendor service implementation modules directly.

5. `apps/api/src/plugins/<vendor>_connector.ts`
   - Registers source plugins that contribute service-hosted connector adapters.
   - Owns manifest wiring and service dispatch configuration only.
   - Reads endpoint configuration such as
     `DASSAULT_CONNECTOR_SERVICE_URL` / `PLATFORM_DASSAULT_CONNECTOR_SERVICE_URL`
    and delegates HTTP calls through the generic connector service transport.
   - Must not contain vendor SDK/runtime implementation.
   - Must not assume the platform can directly reach a customer workstation or
     license network; remote access mode is selected at the connector service or
     local agent boundary.

6. `apps/foundry-web/src/features/data-connection`
   - UI and descriptor-facing experience only.
   - Must not contain runtime connector implementation.

## Operation Path

The UI keeps using Data Connection control-plane actions such as
`test_source`. The API translates those actions into connector protocol calls:

```text
POST /api/data-connection/operations
  -> DataConnectionOperationRequest
  -> source kind lookup in the scoped registry
  -> connector adapter by sourceTypeId
  -> DataConnectionConnectorRequest, for example testConnection
  -> connector response normalized into DataConnectionOperationRecord
```

If no connector adapter can execute the request, the API falls back to the
registry-level operation planner. A manifest must only declare operations that
the adapter or service runtime implements; over-declared operations are treated
as architecture gaps.

Schema and preview routes also pass through this connector protocol boundary.
The legacy `sourceSchema` and `sourcePreview` adapter callbacks are compatibility
fallbacks only; standard connector adapters should implement `inspectSchema`
and `previewRecords` so heavy runtimes have one operation model.

Sync execution follows the same rule. `/api/data-connection/syncs/run` first
tries connector `runSync` and then connector `planSync`; the registry sync
planner is only the fallback when no connector runtime can execute the sync.
Heavy connectors should expose `runSync` from their service runtime once they
own real vendor-side extraction or import work.

Source discovery is also a connector operation. `/api/data-connection/discover`
aggregates connector `discoverSources` responses with optional source type,
query, and limit filters. Heavy connectors should use this path for remote
object, table, file, dataset, or CAD/PLM object discovery instead of adding
source-specific route handlers.

Source credentials are now a Data Connection control-plane primitive. The API
exposes project-scoped source credential metadata through
`GET /api/data-connection/source-credentials` and rotates values through
`POST /api/data-connection/source-credentials/rotate`. Rotated values are
written through the platform secret store with purpose
`data_connection_credential`; registry, SourceInstance, operation, and sync
responses may expose only the secret ref and rotation status, never secret
material. Heavy connector runtimes should consume the shared connector
`secretRef` contract or their own service-side secret resolver instead of
expecting browsers or registry JSON to carry credentials.
Source Live consumes the same credential read model for operator visibility and
submits rotations through the project-scoped API; it must not persist or echo
submitted secret values.

Generic outbound webhook execution is now a control-plane shell, not a heavy
runtime implementation. `test_webhook` operations can validate JSON payloads,
record dry-run audit metadata, enforce process-local rate limits, and dispatch
live HTTP only when both the catalog execution policy and request opt in. Vendor
authentication, request signing, retries, transformation, and long-running
writeback behavior still belong behind connector services or plugin-owned
runtimes.

For service-hosted connectors, the API adapter sends the shared connector
request to the connector service dispatch endpoint. When a plugin configures an
expected manifest, the API first reads `/manifest` and blocks dispatch if the
service reports a different connector id or source type id:

```text
GET  <CONNECTOR_SERVICE_URL>/health
  -> connector id, source type id, implemented operations, validation gaps
GET  <CONNECTOR_SERVICE_URL>/manifest
  -> DataConnectionConnectorManifest
POST <CONNECTOR_SERVICE_URL>/dispatch
  -> DataConnectionConnectorRequest
  -> service runtime dispatch
  -> DataConnectionConnectorResponse
```

`/health` is for deployment smoke and readiness checks. `/manifest` is the API
control-plane safety check that prevents a Dassault, CATIA, Windchill, or other
heavy connector endpoint from being accidentally wired to the wrong runtime.

If the service endpoint is not configured, a plugin may register a planned
scaffold response so the catalog is visible, but live operations must be
blocked or planned rather than faked as successful.

The Dassault scaffold can be started locally with:

```powershell
npm --prefix apps/connectors run dev:dassault
```

It listens on `DASSAULT_CONNECTOR_SERVICE_HOST` /
`DASSAULT_CONNECTOR_SERVICE_PORT`, falling back to `CONNECTOR_SERVICE_HOST` /
`CONNECTOR_SERVICE_PORT` and then `127.0.0.1:0` for tests and local smoke runs.

## Legacy Agent Worker Topology

Heavy connectors must support the reality that the platform service, the vendor
runtime, and the operator workstation may be on different networks. CATIA V5 is
the strict case: the platform API might run in cloud or on a customer server,
while CATIA Automation and license access exist only on a Windows workstation or
inside a customer LAN.

The legacy Agent worker architecture has three explicit topologies. These modes
execute connector capabilities on the Agent and therefore must not be used by
PostgreSQL or Windchill:

```text
local_agent
  Platform API -> http://127.0.0.1:<port> or operator-registered endpoint
  Agent and native client run on the same workstation.
  Use for developer smoke, single-user demos, and local CATIA V5 automation.

lan_service
  Platform API -> http://<customer-lan-host>:<port>
  Agent runs on a controlled host inside the customer network.
  Use when the platform server can reach the customer LAN and firewall rules are
  explicitly approved.

agent_proxy
  Agent -> Platform API WebSocket -> approved source TCP socket
  Foundry workers retain connector execution and credentials. The Agent sees
  only approved destination metadata and opaque ordered byte frames.
```

## PostgreSQL Logical-Decoding CDC Contract

PostgreSQL incremental sync is enabled only after the runtime proves a real
logical-decoding boundary. An `updated_at` column, repeated full-table query, or
row-count comparison must not be presented as CDC.

The current contract requires:

- `wal_level=logical`;
- a pre-provisioned, inactive `test_decoding` slot owned by the configured
  database;
- one explicit schema/table bound to that dedicated slot;
- a primary key and usable replica identity for stable update/delete identity;
- a bounded batch size and an LSN checkpoint persisted by the mirror pipeline.

The runtime peeks rather than consumes the current logical batch. On the next
run it advances the slot only to the previously persisted `checkpointBefore`,
then peeks the next batch. Therefore a projection failure replays the same
changes, while a successful persisted checkpoint becomes the acknowledgement.
Insert, update, and delete operations are carried in `change_events` artifacts
with stable source row keys; the mirror projection translates deletes into
native delete events instead of inferring them from snapshot absence.

A slot is not shared across independently selected tables. The first runtime
slice deliberately binds one source, one slot, and one table because an LSN is
global to the slot: advancing a shared slot after filtering one table would
silently skip another table's changes. Multi-table CDC must introduce an
explicit slot/publication-to-sync mapping before it can be advertised.

## Windchill WRS Incremental-Upsert Contract

Windchill extraction and platform mirroring are separate layers. WRS/OData is
the governed read transport (normally reached through a customer-side Agent),
while the mirror is the persisted platform copy used by datasets, joins,
ontology projections, lineage, and policy enforcement. A highly customized
Windchill deployment therefore does not force a choice between "API" and
"mirror": the connector discovers and reads the custom API surface, then writes
governed mirror events. Direct API reads can remain a separate low-latency
interaction path; governed write actions call Windchill APIs and are not modeled
as mirror synchronization.

Windchill `APPEND` is deliberately not advertised as CDC. It is enabled per
entity set only when all of the following evidence succeeds:

- live `$metadata` maps the selected entity set to a resolvable entity type,
  including inherited custom base types;
- the configured modified property is a non-null `Edm.DateTimeOffset`;
- the entity type exposes exactly one non-null `Edm.String` key, used as a
  deterministic tie-breaker;
- both planning and execution successfully run a bounded WRS query using
  `$filter` plus `$orderby=<modified> asc,<key> asc`;
- returned rows strictly advance the composite `(modified timestamp, key)`
  cursor; ignored filters, unstable order, missing fields, invalid values, or a
  reused cursor from another entity set block the operation;
- one incremental run is scoped to exactly one explicit entity set.

Customized installations can select their proven metadata properties with
`PLATFORM_WINDCHILL_SOURCE_INCREMENTAL_MODIFIED_FIELD` and
`PLATFORM_WINDCHILL_SOURCE_INCREMENTAL_KEY_FIELD` (or the corresponding
`WINDCHILL_*` variables). Configuration never overrides metadata truth: the
named key must still be the single declared entity key and both property types
and nullability must satisfy the contract.

Paging uses keyset filters rather than `$skip`, so concurrent inserts do not
shift later pages. The v1 checkpoint encodes entity-set scope, cursor field, key
field, timestamp, and key. A failed downstream projection leaves the persisted
checkpoint unchanged, so the same source rows are replayed. Legacy timestamp
checkpoints are upgraded with an empty tie-breaker, preserving rows that share
the boundary timestamp.

Artifacts are labeled `incremental_upsert_poll`. Rows become stable mirror
upserts, but insert versus update attribution is intentionally left unknown and
their counters remain zero. Modified-field polling cannot observe hard deletes;
delete reconciliation requires a later SNAPSHOT transaction or a separate
customer event/change API. If any proof is missing, the connector remains a
Snapshot Connector instead of presenting a synthetic incremental capability.

The cursor and metadata rules live in
`packages/connectors/src/windchill_incremental.ts`. The API-side governed direct
adapter applies this contract and streams artifacts into object storage; it may
not silently turn an `APPEND` request into a whole-profile snapshot. The former
external Windchill connector service and its inline-array artifact protocol are
retired rather than retained as a fallback.

`apps/connectors/src/agent_topology.ts` models legacy Agent worker deployment for
native clients. Direct cloud-to-native-client access is not an allowed mode;
native clients belong behind an explicitly declared legacy Agent worker until a
Foundry-worker-compatible runtime exists.

The HTTP service covers `local_agent` and `lan_service` for explicitly declared
native `agent_worker` manifests. It has no reverse job-execution relay. Private
network access from a Foundry worker uses the separate Agent proxy transport.

## Agent Registration Contract

The shared data connection contract defines the control-plane DTOs for explicit
native Agent worker registration:

```text
DataConnectionConnectorAgentRegistrationRequest
  -> agent id, display name, topology mode, reachability
  -> optional direct endpoint or tunnel id
  -> optional one-time registration claim token
  -> connector manifests and capabilities

DataConnectionConnectorAgentLease
  -> lease id, expiration, heartbeat interval
  -> dispatchMode for the registered native service

DataConnectionConnectorAgentHeartbeatRequest
  -> lease id, status, connector ids, diagnostics
```

`apps/connectors/src/agent_registration.ts` builds these requests and leases as
a pure model. It does not open sockets, call platform APIs, or own tunnel
transport. That separation is intentional: registration remains a control-plane
contract for a tray app or headless LAN connector service.

The API control plane exposes the registry path through the Data Connection
route controller:

```text
GET  /api/data-connection/agents
POST /api/v1/data-connection/agents/register
POST /api/v1/data-connection/agents/heartbeat
WS   /api/data-connection/agent-proxy/tunnel
```

`apps/api/src/data_connection/agents/connector_agent_registry.ts` is the current
control-plane implementation. It owns registration validation, lease creation,
heartbeat acceptance, lease renewal, and agent status listing. A heartbeat is
accepted only while the current lease is still valid; accepted heartbeats extend
the lease expiration, while expired leases are rejected and require the agent to
register again. Tests can use the explicit in-memory store. When platform
persistence is configured,
`apps/api/src/data_connection/storage/connector_agent_registry_store.ts` stores agent
records as Data Connection control-plane records through
`createPersistentConnectorAgentRegistryStore`. There is no connector job relay
table or execution queue. The
`ConnectorAgentRegistryStore` boundary keeps route handlers and connector service
runtimes independent from the persistence implementation.
Production multi-process or remote-agent deployments must not rely on process-local memory
for registered agents. The registry must not import the connector service
runtime or vendor implementation modules.

Agent registration can require a claim token. Set
`DATA_CONNECTION_CONNECTOR_AGENT_CLAIM_TOKEN_SHA256` or
`PLATFORM_CONNECTOR_AGENT_CLAIM_TOKEN_SHA256` on the platform API to require
agents to include `claimToken` during registration. The platform compares the
SHA-256 digest and stores only a short `claimFingerprint` for audit/debugging;
the raw token must not be written into the agent registry. This is separate from
runtime dispatch leases and keeps operator-installed agents from being accepted
solely because they know an endpoint URL.

Local and customer-network agents use
`apps/connectors/src/agent_platform_client.ts` to call the remote platform
control plane. The client owns URL normalization, registration POST, heartbeat
POST, agent listing, and typed failure responses. It must not import API route
handlers or platform runtime internals; it communicates only through the shared
Data Connection connector agent DTOs.

`apps/connectors/src/agent_supervisor.ts` composes the local connector service
and the platform client. It starts the connector service process boundary,
builds the registration request from the runtime manifest, registers with the
platform, keeps the issued lease, sends automatic heartbeats at the leased
interval, and re-registers after a rejected or expired lease. It also exposes an
explicit heartbeat call for health transitions. It intentionally does not own
tray UI or vendor-specific automation logic.

`apps/connectors/src/agent_deployment.ts` is the executable deployment entry
boundary. With no `CONNECTOR_AGENT_PLATFORM_URL`, it starts a standalone
connector service. With a platform URL it requires a successful registration
and lease, otherwise it closes the local service and fails startup. Agent mode
reads `CONNECTOR_AGENT_PLATFORM_PROJECT_ID`, `CONNECTOR_AGENT_ID`,
`CONNECTOR_AGENT_TOPOLOGY`, `CONNECTOR_AGENT_CLAIM_TOKEN`, and an Authorization
or bearer-token header from environment configuration. The Windchill server
entrypoint uses this deployment boundary, so the same package can run as a
standalone service or a registered, heartbeating Agent without a second vendor
runtime implementation.

## Agent Dispatch Egress Policy

`apps/api/src/data_connection/agents/connector_agent_dispatch_egress.ts` owns
the executable policy for platform-to-Agent HTTP dispatch. This is distinct
from the Agent runtime's outbound access to Windchill, Codebeamer, or another
source system. Source-system egress is enforced separately at the connector's
actual network client boundary.

Direct dispatch fails closed:

- `local_agent` must register a loopback endpoint;
- `lan_service` must use a host declared by
  `PLATFORM_CONNECTOR_AGENT_ALLOWED_HOSTS` or
  `DATA_CONNECTION_CONNECTOR_AGENT_ALLOWED_HOSTS`;
- LAN HTTP is blocked unless
  `PLATFORM_CONNECTOR_AGENT_ALLOW_INSECURE_HTTP=true` (or the corresponding
  `DATA_CONNECTION_...` setting) is explicitly configured;
- topology and reachability must agree;
- URLs containing credentials, query strings, fragments, unsupported schemes,
  or malformed endpoints are rejected;
- only an Agent with `status: ready`, a current direct lease, registered
  connector scope, and an `allowed` egress decision may receive `/manifest`
  and `/dispatch` calls.

The policy decision is returned by registration and persisted on the Agent
record as `DataConnectionConnectorAgentDispatchEgress`. The dispatch bridge
re-evaluates the endpoint on every operation so an old persisted record cannot
bypass a tightened allowlist. Reverse tunnel registrations are marked
`not_applicable` for direct platform egress because the Agent calls the platform.

`apps/api/src/data_connection/connectors/connector_agent_dispatch.ts` is the API
dispatch bridge for explicit legacy Agent workers. Placement alone is not
sufficient: the manifest must resolve to `worker.type: agent_worker`. Foundry
worker manifests are never wrapped by this bridge, and both client-side Agent
registration and the API registry reject them. Agents with a `direct_http` lease
and a platform-reachable endpoint are called through the same `/manifest` and
`/dispatch` protocol as statically configured legacy services.

Direct native-worker dispatch is intentionally conservative. The API only calls
agents whose record is `platform_calls_agent`, not blocked, has a non-expired
`direct_http` lease, and exposes an allowlisted `http` or `https` endpoint.
Private-network Foundry-worker traffic never enters this dispatch bridge.

## Agent Proxy Transport

`packages/shared/src/data_connection_agent_proxy.ts` defines the transport
frames. `apps/api/src/data_connection/egress/agent_proxy_hub.ts` owns authenticated
Agent sessions, multiplexed channel state, ordered byte sequences, heartbeats,
capacity limits, and tunnel lifecycle. The API upgrade handler accepts only the
dedicated `/api/data-connection/agent-proxy/tunnel` path and a configured bearer
token hash.

Agent identities are cryptographically bound to their bearer tokens. Configure
`DATA_CONNECTION_AGENT_PROXY_CLAIM_TOKEN_SHA256_BY_AGENT_ID_JSON` as a JSON map
from Agent id to token SHA-256. The authenticated Agent id must equal the hello
frame id; a shared token that can claim arbitrary Agent ids is not supported.

Before opening a channel, the platform checks the active network egress policy
and exact source binding. The Agent repeats the same policy check with its own
Agent id, then optionally applies a host-local allowlist before dialing TCP. HTTP,
HTTPS/TLS, and PostgreSQL clients consume the same duplex stream; redirects are
manual and every HTTP request is rechecked against the bound destination.

## Source-System Egress Approval

`packages/shared/src/data_connection_source_egress.ts` defines the common
fail-closed approval and decision contract. A configured Source endpoint is an
approval for one exact protocol, hostname, and effective port; credentials,
paths, and query strings are not part of the destination identity and are not
reported by the decision. Project-created PostgreSQL Sources use
`project_source_configuration` approval, while operator-provided runtime URLs
use `runtime_environment` approval.

Enforcement happens before network I/O:

- Windchill validates every constructed WRS request against the approved HTTP
  destination and uses `redirect: manual`, so a 30x response cannot move the
  Agent to an unapproved host;
- PostgreSQL validates the configured `postgres` or `postgresql` destination
  before constructing `pg.Pool`;
- a malformed URL, unsupported protocol, missing approval, or protocol/host/port
  mismatch fails with `destination_not_approved` or `invalid_destination` and
  performs no source call.

This makes the endpoint saved by a Source manager or installed by an operator
an executable approval rather than descriptive `networkPolicy` text. Platform-
to-Agent dispatch egress and Agent-to-source egress remain two independent
checks; passing one never bypasses the other.

## Source Access Policy And Data Markings

Project Source resources own an optional `DataConnectionSourceAccessPolicy`.
Its `read`, `operate`, and `manage` principal sets are evaluated independently:
catalog and data-plane reads require `read`, sync and Pipeline execution require
`operate`, and identity, policy, and deletion changes require `manage`.
Unconfigured principal sets retain normal project access, so connector
classifications can be introduced without silently locking an existing project.

Connector manifest classifications seed Source markings. Project policy
markings are merged with those classifications and then propagate through
SourceInstance, SyncRun, SyncSnapshot, sync artifacts, mirror runs,
checkpoints, schema snapshots/reviews, mirrored row events/current rows, and
Pipeline preview/deployment provenance. Authenticated mirror health and
governance aggregates bypass persisted global summaries and recompute only
from policy-visible records, preventing restricted-source counts from leaking.

The Source Overview exposes this contract through Blueprint controls and the
governed `PATCH /api/data-connection/sources/:resourceId/security` endpoint.
The endpoint checks the current manage policy before accepting a replacement,
so a caller cannot grant itself access by overwriting a policy it cannot manage.

## Test Boundary

Every heavy connector must be testable at three levels:

- Package contract tests in `packages/connectors`.
- Service dispatch tests in `apps/connectors`.
- API adapter tests in `apps/api/src/data_connection/connectors`.

Runtime packages should use deterministic fixtures and fake clients before any
live vendor system is required. Live tests must be opt-in and guarded by
environment variables.

## Placement Rules

Use these locations:

```text
packages/connectors/src/<vendor>/        # shared runtime package code
apps/connectors/src/<vendor>/            # service/process adapter
apps/api/src/data_connection/connectors/ # thin API adapter only
apps/api/src/plugins/<vendor>_connector.ts # plugin descriptor and adapter registration
```

Do not place heavy runtime code under:

```text
apps/foundry-web/src/features/data-connection/
apps/api/src/routes/
apps/api/src/data_connection/            # except thin connector control-plane adapters
```

## Transition Rule

New connectors start with a manifest and runtime contract test. Existing
connector helpers should move toward `*_connector_*` naming and native connector
adapters. Provider-style abstractions are no longer the Data Connection runtime
architecture.
