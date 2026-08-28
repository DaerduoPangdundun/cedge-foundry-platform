# Codebeamer Connector Plan

This folder contains frontend-only descriptor material for the PTC Codebeamer
Data Connection source. It describes catalog, setup, preview, sync planning, and
governed writeback planning behavior while keeping REST calls, credential
handling, tracker extraction, and mutation execution behind the connector
service boundary.

## Scope

Supported source families:

- Codebeamer projects
- trackers
- tracker items
- requirements and tasks represented as tracker items
- read-only traceability previews
- governed dry-run writeback planning for tracker item updates

## Current Descriptor

- `manifest.ts`: lightweight UI descriptor for connector identity, setup
  fields, preview object refs, sync profiles, normalized object-family
  summaries, and guardrails.

## Expected Backend Capabilities

The frontend descriptor points at backend or connector-service capabilities:

- `codebeamer.testConnection`
- `codebeamer.discoverSources`
- `codebeamer.inspectSchema`
- `codebeamer.previewRecords`
- `codebeamer.planSync`
- `codebeamer.runSync`
- `codebeamer.writeBackRecords`

## Preview Shape

The connector service owns Codebeamer REST parsing and returns normalized fields
for tracker item previews, including:

- item id, project, tracker, type, name, description
- status, priority, assignee, created and modified timestamps
- parent/children and traceability-oriented link fields
- source URL

The frontend treats those fields as service-owned output and uses generic
`connector-objects/:objectRef/schema|preview` APIs with `sourceTypeId`.

## Writeback Planning

Source Live can prepare a governed writeback dry-run from a previewed tracker
item row. The frontend sends the selected `tracker:<id>`, item id, field name,
and proposed value to `POST /api/data-connection/writeback` with `dryRun: true`.
Live mutation remains service-side and requires the connector runtime to enable
`CODEBEAMER_ENABLE_WRITEBACK=true`.

## Runtime Placement

Heavy implementation belongs outside this frontend descriptor folder.

Current runtime work lives under:

```text
apps/connectors/src/vendors/codebeamer/
apps/api/src/data_connection/codebeamer_connector_*.ts
```

Operational notes for the local Codebeamer lab live in:

```text
docs/connectors/codebeamer/README.md
docs/connectors/codebeamer/2026-06-14-daily-current-progress.md
```
