# Dassault Connector Plan

This folder is reserved for the frontend descriptor of Dassault-oriented Data
Connection sources. It should stay lightweight and describe the user-facing
setup and preview experience only.

## Scope

Potential source families:

- 3DEXPERIENCE platform spaces
- ENOVIA product structures
- CATIA V5/V6 document and assembly metadata
- DELMIA process/manufacturing structures
- SIMULIA simulation artifacts

## Frontend Descriptor Candidates

Future descriptor files may include:

- `manifest.ts`: catalog identity, icon, tags, and capability badges.
- `setupFormSchema.ts`: tenant/server, project space, auth mode, object family,
  and sync mode fields.
- `previewModel.ts`: source browser labels, schema summaries, and demo preview
  rows.
- `i18n.ts`: connector-specific UI copy, warnings, and field help.

Do not add vendor SDK or native automation code here.

## Expected Backend Capabilities

The descriptor should eventually point at backend capabilities such as:

- `dassault.testConnection`
- `dassault.discoverSpaces`
- `dassault.listObjects`
- `dassault.previewObjectSet`
- `dassault.planSync`
- `dassault.runSync`

The backend adapter can decide whether these route to a package, worker,
service, Docker image, or remote connector runtime.

## Demo Data Plan

If real Dassault data is unavailable, use simulated data shaped like:

- product structure rows: part number, revision, lifecycle state, owner, effectivity
- CAD document rows: file name, CAD type, version, checked-in state, related part
- change rows: change id, maturity, affected objects, approver, target date
- manufacturing/process rows: operation, station, consumed part, output part

Demo data should be clearly marked as sample data and should only support UI
flows until a backend connector is available.

## Runtime Placement

Heavy implementation belongs outside this frontend descriptor folder. Preferred
locations:

```text
packages/connectors/dassault/
apps/connectors/dassault-service/
apps/api/src/data_connection/connectors/dassault/    # thin adapter only
```

For CATIA desktop automation, keep COM/native automation outside the browser
bundle and behind an explicit runtime boundary.
