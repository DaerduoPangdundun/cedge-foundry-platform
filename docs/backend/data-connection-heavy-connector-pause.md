# Heavy Connector Pause Note

## Decision

The Data Connection heavy-connector foundation is complete for the current
infrastructure pass. Stop expanding product-specific heavy connector work here.

The current scope is the platform foundation:

- shared connector request and response protocol
- connector manifests and operation dispatch contract
- out-of-process connector service boundary
- connector service `/health`, `/manifest`, and `/dispatch` HTTP surface
- API-side thin connector adapters and service transport
- agent topology model for `local_agent`, `lan_service`, and `reverse_tunnel`
- agent registration, listing, heartbeat, claim-token validation, and lease
  renewal
- direct registered-agent dispatch for non-expired `direct_http` leases
- persistent registry store boundary for future production backing stores
- frontend descriptor boundary that keeps heavy runtime code out of
  `apps/foundry-web/src/features/data-connection`

This is enough for the large-scale architecture pass. Heavy connector product
implementation should resume as separate vendor/runtime projects.

Codebeamer has been reopened as the first narrow runtime slice. The resumed
scope is limited to a service-hosted, read-only REST connector with live
`testConnection`, source discovery, schema inspection, and tracker item preview.
It does not reopen CATIA, Dassault, Windchill, reverse tunnel, tray, installer,
or production HA work.

## Paused Scope

Do not continue these items in the current pass:

- CATIA V5 native automation beyond scaffold/smoke boundaries.
- Dassault 3DEXPERIENCE production connector behavior.
- Windchill production WRS synchronization.
- Codebeamer production synchronization beyond the first read-only REST service
  slice.
- Reverse-tunnel relay transport.
- Tray application UX, background heartbeat scheduling, auto-upgrade, or
  installer packaging.
- Production HA registry design beyond the current store interface.
- Vendor SDK, COM, Java, VPN, license-server, or customer-network integration.

These are real product/runtime efforts and should not be mixed with frontend or
control-plane decomposition.

## Resume Criteria

Resume heavy connector implementation only when a specific connector has:

- target deployment topology selected: `local_agent`, `lan_service`, or
  `reverse_tunnel`
- expected runtime package or service location selected
- credential and secret boundary documented
- live-system access strategy decided
- opt-in live test environment available
- manifest operations matched to implemented runtime operations
- failure and retry policy for long-running syncs documented
- operator deployment path defined

Until those criteria are met, connector-specific frontend folders should remain
descriptor/planning-only.

## Codebeamer Resumed Slice

Runtime location:

```text
apps/connectors/src/vendors/codebeamer/
```

API adapter behavior:

- If `CODEBEAMER_CONNECTOR_SERVICE_URL` or
  `PLATFORM_CODEBEAMER_CONNECTOR_SERVICE_URL` is configured, the built-in
  `platform.codebeamer` adapter dispatches through connector service
  `/manifest` and `/dispatch`.
- If no service URL is configured, the existing built-in Codebeamer fixture and
  direct health fallback remains active.

Connector service environment:

```text
CODEBEAMER_BASE_URL=http://127.0.0.1:8080/cb
# Or a cloud/root deployment URL, for example:
# CODEBEAMER_BASE_URL=https://tenant.codebeamer.example.com
CODEBEAMER_API_ROOT=/api/v3
CODEBEAMER_TOKEN=<preferred>
CODEBEAMER_USERNAME=<fallback-basic-user>
CODEBEAMER_PASSWORD=<fallback-basic-password>
CODEBEAMER_TRACKER_ID=<optional-preview-tracker-id>
CODEBEAMER_TRACKER_IDS=<optional-comma-separated-tracker-ids>
CODEBEAMER_PROJECT_ID=<optional-project-id>
CODEBEAMER_SYNC_MODIFIED_SINCE=<optional-iso8601-start-time>
CODEBEAMER_SYNC_MAX_PAGES=5
CODEBEAMER_CONNECTOR_SERVICE_HOST=127.0.0.1
CODEBEAMER_CONNECTOR_SERVICE_PORT=0
```

`CODEBEAMER_BASE_URL` may include a context path such as `/cb` or be a
cloud/root URL. `CODEBEAMER_API_ROOT` is normalized, so `/api/v3`, `api/v3`,
and `/api/v3/` are equivalent.

When `CODEBEAMER_TRACKER_ID` or `CODEBEAMER_TRACKER_IDS` is configured,
root-source schema, preview, and sync requests use the configured tracker
allowlist before falling back to project-wide discovery. `CODEBEAMER_TRACKER_IDS`
accepts a comma-separated list for requirement/task/defect/test tracker sets.
The connector merges fields from every selected Codebeamer tracker with the
base ALM fields, resolves common custom field payload shapes, hydrates shallow
`itemRefs`, and samples item references for the traceability sync summary.
Traceability extraction includes explicit reference arrays and custom fields
whose names indicate relationships, such as trace, link, reference, relation,
parent, child, depends, or blocks.

`runSync` honors request `objectRefs` before environment defaults. A targeted
`tracker:<id>` or `project:<id>` request can run without
`CODEBEAMER_TRACKER_ID`, `CODEBEAMER_TRACKER_IDS`, or `CODEBEAMER_PROJECT_ID`;
the environment defaults only supply the root-source fallback.

Sync execution is paginated with a runtime cap. When Codebeamer omits
`total`/`totalElements`, tracker item sync counts pages until a short page or
`CODEBEAMER_SYNC_MAX_PAGES`; traceability sync scans up to that same cap and
reports a warning diagnostic if the page limit is reached.

`runSync` returns bounded sample artifacts as part of each completed run.
Tracker item sync emits one item sample table per tracker, while traceability
sync emits a relationship sample table with source item, direction, relation
type, and target item columns. Connector-backed API sync snapshots preserve
those artifacts.

`CODEBEAMER_SYNC_MODIFIED_SINCE` narrows connector-service `runSync` calls by
adding `modifiedSince=<iso timestamp>` to tracker item requests. It does not
change preview calls.

Start locally:

```powershell
npm --prefix apps/connectors run dev:codebeamer
```

Then point the platform API at the printed service URL with
`CODEBEAMER_CONNECTOR_SERVICE_URL`.

## Current Validation Baseline

The foundation should remain covered by:

```powershell
npx tsx --test apps/api/src/data_connection/connector_agent_registry.test.ts
npx tsx --test apps/api/src/data_connection/connectors/service.test.ts
npm --prefix apps/connectors test
npm --prefix apps/connectors run typecheck
npm --prefix apps/connectors run build
npm run architecture:check
```

The connector build emits `apps/connectors/dist`; remove it after local
verification unless a packaging task explicitly needs the build output.
