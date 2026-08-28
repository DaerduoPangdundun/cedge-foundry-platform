# Data Connection Connector Descriptors

This directory is the frontend-side home for connector-specific descriptors and
planning. It keeps connector UX close to Data Connection while keeping heavy
runtime logic out of `apps/foundry-web/src/features`.

Current status: heavy connector product implementation is mostly paused after
the large-scale infrastructure pass. Codebeamer has reopened as a backend
service-hosted REST slice and now has a frontend descriptor in this directory;
the frontend remains descriptor/planning-only. Runtime code still belongs
outside `apps/foundry-web/src/features`.

## Purpose

Use this folder for:

- connector manifests and catalog metadata
- setup form schema notes
- display, preview, and source-detail planning
- lightweight demo data plans
- connector-specific copy and validation notes
- links to backend adapter contracts

Do not use this folder for:

- vendor SDK integrations
- native/COM/Java adapters
- file sync engines
- object extraction runtimes
- protocol implementations
- license, VPN, or environment-specific runtime code
- connector code measured in thousands of lines

## Intended Shape

```text
connectors/
  README.md
  connector-runtime-boundary.md
  codebeamer/
    README.md
    manifest.ts
  dassault/
    README.md
  windchill/
    README.md
    manifest.ts
```

When implementation starts, add small descriptor files next to each connector's
README only after the shape is clear:

```text
connectors/dassault/
  manifest.ts
  setupFormSchema.ts
  previewModel.ts
  README.md
```

Each TypeScript file should stay lightweight and frontend-only. If a connector
needs a large runtime, put that implementation behind an API adapter, package,
worker, service, or separate repository.

## Contract Boundary

The frontend descriptor should describe what the Data Connection UI needs:

- connector id, name, icon, category, and tags
- supported source kinds
- setup fields and validation copy
- auth mode labels and required credential hints
- source discovery affordances
- schema preview display rules
- sync-plan capabilities
- links to backend capability ids

The backend or connector runtime should implement:

- test connection
- discover sources
- inspect object/file schemas
- preview records
- generate sync plans
- run sync jobs
- plan governed writeback requests
- emit logs and status

The frontend may consume backend discovery results as generic object refs. For
example, Codebeamer tracker discovery can surface `tracker:<id>` resources in
Source Live and pass the selected refs to `POST /api/data-connection/syncs/run`
as `objectRefs`. The frontend must not infer vendor REST URLs or implement
vendor extraction; it only preserves connector object refs selected by the user.
When the UI needs schema or preview for one of those refs, it calls the generic
`/api/data-connection/connector-objects/:objectRef/schema|preview` endpoints
with `sourceTypeId` instead of constructing Codebeamer REST URLs.
When the UI needs a Codebeamer writeback preflight, it calls
`POST /api/data-connection/writeback` with `dryRun: true`; the browser still
does not call Codebeamer REST or hold mutation credentials.

## Dependency Direction

Connector descriptors may depend on shared Data Connection models and i18n
helpers. Shared Data Connection code should not import a vendor descriptor unless
it is explicitly building the connector catalog. Page components should consume a
generic connector registry interface rather than importing vendor implementation
details directly.

## Size Rule

As a practical limit, one frontend connector descriptor folder should stay small
enough to review as UI metadata. If a connector starts growing into runtime
behavior, move that behavior out before it becomes part of the feature surface.
