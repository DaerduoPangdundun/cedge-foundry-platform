# Connector Services

This app tree owns out-of-process connector service scaffolds for heavy Data
Connection runtimes.

Services in this directory may host connector packages, native clients, Docker
images, or vendor SDK calls. They must not import `apps/api` internals or
frontend code. The API talks to connector services through shared
Data Connection protocol messages.

Use:

```text
npm --prefix apps/connectors run typecheck
npm --prefix apps/connectors run test
npm --prefix apps/connectors run dev:codebeamer
npm run smoke:codebeamer:connector-service
```

Vendor services should start with deterministic contract tests before any live
system or SDK is required.

## Codebeamer

The Codebeamer service runtime owns live REST credentials at the
connector-service boundary. It implements `testConnection`, `discoverSources`,
`inspectSchema`, `previewRecords`, `planSync`, `runSync`, and governed
`writeBackRecords`.

Configure the service with:

```text
CODEBEAMER_BASE_URL=http://127.0.0.1:8080/cb
# Or a cloud/root deployment URL, for example:
# CODEBEAMER_BASE_URL=https://tenant.codebeamer.example.com
CODEBEAMER_API_ROOT=/api/v3
CODEBEAMER_AUTH_MODE=basic
# CODEBEAMER_AUTH_MODE=form uses /login + /login.spr session-cookie auth for
# local deployments where REST Basic auth is disabled.
CODEBEAMER_TOKEN=<preferred>
CODEBEAMER_USERNAME=<fallback-basic-user>
CODEBEAMER_PASSWORD=<fallback-basic-password>
CODEBEAMER_TRACKER_ID=<optional-preview-tracker-id>
CODEBEAMER_TRACKER_IDS=<optional-comma-separated-tracker-ids>
CODEBEAMER_SYNC_MODIFIED_SINCE=<optional-iso8601-start-time>
CODEBEAMER_SYNC_MAX_PAGES=5
CODEBEAMER_ENABLE_WRITEBACK=false
```

`CODEBEAMER_BASE_URL` may include a context path such as `/cb` or be a cloud
root URL. `CODEBEAMER_API_ROOT` is normalized, so `/api/v3`, `api/v3`, and
`/api/v3/` are equivalent. `CODEBEAMER_AUTH_MODE` is optional; without it the
service keeps the existing token-then-basic behavior. Set it to `form` when a
local Codebeamer deployment accepts browser login sessions but rejects REST
Basic authentication.

When `CODEBEAMER_TRACKER_ID` or `CODEBEAMER_TRACKER_IDS` is configured, schema
and preview calls against the root source use the configured tracker allowlist
for live field discovery and item reads. `CODEBEAMER_TRACKER_IDS` accepts a
comma-separated list and is useful when requirements, tasks, defects, and tests
live in separate trackers. Tracker fields from every selected tracker are
merged with the base ALM fields, and preview rows resolve common custom field
payload shapes from `fields`, `customFields`, `customFieldValues`, or `values`.
The traceability sync samples tracker items and counts
upstream/downstream/reference links. It also treats custom field values as trace
links when the custom field name indicates a relationship, such as trace, link,
reference, relation, parent, child, depends, or blocks.

When only `CODEBEAMER_PROJECT_ID` is configured, root-source preview and sync
execution discover project trackers first, then aggregate tracker item counts
or preview rows across those trackers. A direct `project:<id>` object ref uses
the same project-scoped path.

`runSync` honors request `objectRefs` before environment defaults. A targeted
`tracker:<id>` or `project:<id>` request can run without
`CODEBEAMER_TRACKER_ID`, `CODEBEAMER_TRACKER_IDS`, or `CODEBEAMER_PROJECT_ID`;
the environment defaults only supply the root-source fallback.

Sync execution uses controlled pagination. If Codebeamer does not report a
`total`/`totalElements` value, tracker item sync counts pages until the result
is short or `CODEBEAMER_SYNC_MAX_PAGES` is reached. Traceability sync scans up
to the same page limit and emits a warning diagnostic when more pages may
remain.

`runSync` also returns bounded sample artifacts. Tracker item sync includes one
sample table per tracker, using hydrated `itemRefs` when Codebeamer returns
shallow references. Traceability sync includes a relationship sample table with
source item, direction, relation type, and target item columns. The platform API
copies these artifacts into generated sync snapshots.

`CODEBEAMER_SYNC_MODIFIED_SINCE` narrows `runSync` item scans to a configured
modified-since window by adding a `modifiedSince` query parameter to tracker
item requests. Preview calls are intentionally unaffected.

`writeBackRecords` supports governed Codebeamer item `create` and `update`.
Dry-run requests never call Codebeamer mutation endpoints. Live writes are
blocked unless `CODEBEAMER_ENABLE_WRITEBACK=true` is set in the connector
service environment. Create uses `POST /trackers/{trackerId}/items` and
requires a `tracker:<id>` object ref. Update uses `PUT /items/{itemId}` and
requires `recordId` or an item id field. When a writeback record includes
`expectedRevision`, the service first reads `GET /items/{itemId}` and blocks the
live mutation if the current Codebeamer revision/version differs. The payload
maps `Name`/`Description` to top-level Codebeamer fields and sends remaining
values as generic custom fields for the service-side adapter to own.

The platform API uses the service when
`CODEBEAMER_CONNECTOR_SERVICE_URL` or
`PLATFORM_CODEBEAMER_CONNECTOR_SERVICE_URL` points at the service base URL.

After starting the Codebeamer service, run
`npm run smoke:codebeamer:connector-service` to verify `/health`, `/manifest`,
`testConnection`, and dry-run `writeBackRecords` through the service boundary.
Set `CODEBEAMER_SMOKE_REQUIRE_READY=true` when the smoke should fail unless
live Codebeamer credentials are accepted.
