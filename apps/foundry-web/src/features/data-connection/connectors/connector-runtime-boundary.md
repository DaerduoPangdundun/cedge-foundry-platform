# Connector Runtime Boundary

Data Connection is the control plane. Heavy connectors are execution surfaces.
Keep that separation even when connector planning lives near the frontend UI.

## Frontend Descriptor Owns

- How the connector appears in the Data Connection catalog.
- Which setup fields the user sees.
- Which help text, warnings, and capability badges are shown.
- Which preview panels are available for the source.
- Which backend capability ids or API routes should be invoked.
- Demo-only sample shapes when backend data is unavailable.
- Display state for backend-owned sync schedules returned by the Data
  Connection API. UI controls may request schedule upserts and explicit due
  drains, but must not run timers or decide the authoritative due queue.

## Backend Adapter Owns

- Request validation and project/resource scoping.
- Translation from generic connector actions to runtime calls.
- Credential lookup and secret handling.
- Routing to workers, connector packages, or external services.
- Error normalization for the frontend.
- Persisted sync schedule list/upsert/drain policy, including due selection,
  project scope, last-run metadata, and next-run computation.

## Connector Runtime Owns

- Vendor SDK calls.
- Native or COM automation.
- PLM/object/file traversal.
- Incremental sync state.
- File transfer and parsing.
- License-specific or environment-specific execution.
- Long-running connector jobs and connector-local retry behavior.

## Recommended Heavy Connector Placement

Use one of these placements for connector runtime code:

```text
packages/connectors/<vendor>/
apps/connectors/<vendor>-service/
apps/api/src/data_connection/connectors/<vendor>/    # thin adapter only
external repository or Docker image
```

Avoid placing runtime implementation under:

```text
apps/foundry-web/src/features/data-connection/connectors/<vendor>/
```

## Review Checklist

Before adding code under `connectors/<vendor>/`, confirm:

- Is this code needed to render UI, or is it runtime logic?
- Does it import browser-safe dependencies only?
- Could it run without vendor SDKs, licenses, VPNs, or local native tools?
- Is it small enough to review as UI metadata?
- Does it call generic Data Connection APIs instead of vendor APIs directly?

If the answer is no, keep only a planning note here and move implementation to a
runtime location.
