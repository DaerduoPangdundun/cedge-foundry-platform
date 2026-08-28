# Windchill Connector Plan

This folder is reserved for the frontend descriptor of Windchill-oriented Data
Connection sources. It should stay lightweight and describe catalog, setup,
preview, and sync-planning behavior only.

## Scope

Potential source families:

- WTPart structures
- CAD documents and EPMDocument relationships
- change notices, change tasks, and problem reports
- BOM snapshots and effectivity views
- document attachments and derived file outputs

## Frontend Descriptor Candidates

Future descriptor files may include:

- `manifest.ts`: catalog identity, icon, tags, and supported source kinds.
- `setupFormSchema.ts`: base URL, context, auth mode, object family, filters,
  and sync mode fields.
- `previewModel.ts`: source tree labels, schema summaries, and sample table
  previews.
- `i18n.ts`: connector-specific labels and validation copy.

Do not add Windchill API client or sync runtime code here.

Current descriptor:

- `manifest.ts`: lightweight UI descriptor for connector identity, setup fields,
  preview object refs, supported operations, normalized object-family summaries,
  and guardrails.

## Expected Backend Capabilities

The descriptor should eventually point at backend capabilities such as:

- `windchill.testConnection`
- `windchill.discoverContexts`
- `windchill.listObjectTypes`
- `windchill.previewObjectSet`
- `windchill.planSync`
- `windchill.runSync`

## Preview Shape

The connector service now returns normalized preview fields for:

- part rows: number, name, revision, state, container, source, default unit
- BOM rows: parent, child, quantity, find number, effectivity
- document/content rows: document number, file name, role, MIME type, file size
- CAD rows: document number, version, CAD type, authoring application, related part
- change rows: change number, state, category, affected count, resulting count

The frontend should treat those fields as service-owned output. Do not duplicate
Windchill WRS JSON parsing in this folder.

## Runtime Placement

Heavy implementation belongs outside this frontend descriptor folder. Preferred
locations:

```text
packages/connectors/windchill/
apps/connectors/windchill-service/
apps/api/src/data_connection/connectors/windchill/    # thin adapter only
```

Current runtime work has started under:

```text
apps/connectors/src/vendors/windchill/
```

Operational notes for the local VMware Windchill lab live in:

```text
docs/connectors/windchill/README.md
```
