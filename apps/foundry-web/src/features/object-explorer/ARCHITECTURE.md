# Object Explorer architecture

Object Explorer is a project-scoped object discovery and governed-editing surface. The feature root is a stable public boundary; implementation code belongs to the responsibility directories below.

## Responsibilities

- `app/`: page composition only.
- `client/`: the only module allowed to own Object Explorer HTTP paths and project/resource query construction.
- `controllers/`: React lifecycle and asynchronous state orchestration.
- `domain/`: pure query, filter, chart, search, and inline-edit models. No React, browser storage, or transport.
- `catalog/`, `search/`, `filters/`, `explore/`, `records/`: Blueprint presentation surfaces grouped by user task.
- `persistence/`: browser session serialization and validation.
- `routing/`: URL target parsing and construction.
- `presentation/`: localized feature copy.
- `public/`: the supported adapter surface for Map, Ontology, and other features.
- `styles/`: ordered feature stylesheets.
- `architecture/`: executable boundary tests.

## Dependency direction

`ObjectExplorerApp.tsx -> app -> presentation/controllers -> client/domain/persistence/routing`

Presentation modules may depend on domain types and controller state, but they must not call the shared HTTP helpers directly. Domain modules must remain deterministic and browser-free. Runtime composition imports the root `ObjectExplorerApp.tsx`; cross-feature adapters import `public/objectExplorerPublic.ts` and never internal directories.

Object edits continue to create governed proposals; this feature does not add a direct object-write bypass.
