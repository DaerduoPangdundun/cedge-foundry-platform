# Import resources into Code Repositories

Implemented repository contract:

- A root `resources.json` file uses the official version `1` format.
- Object types, link types, and sources require a RID.
- Functions, value types, and function interfaces require both RID and version.
- Invalid JSON, unsupported versions, invalid collection shapes, missing
  versions, and duplicate imports fail the build closed.
- Normalized imports are embedded in the digest-verified immutable build
  artifact, so branch, review, rollback, and execution use the exact committed
  import set.
- A tenant- and project-scoped Resource imports catalog resolves live Ontology
  objects, interfaces, links, value types, published query Functions, Data
  Connection Sources, and Model Registry assets without hard-coded identities.
- Catalog entries expose API-name, publication, importability, and feature-flag
  warnings. Missing or unavailable resources fail closed.
- Link object-type dependencies and referenced value types are added
  transitively. Removing an object cascades to imported dependent links, and
  conflicting versions are rejected.
- Code Repositories now exposes the official Resource imports activity and Add
  selector with search, category filters, cart confirmation, warnings,
  dependency previews, removal, and direct access to `resources.json`.
- Updates use optimistic concurrency against `resources.json`; stale editors
  receive a conflict instead of overwriting a newer import set.
- Exact published, read-only Function RID/version imports now generate typed
  `Queries.<apiName>(input)` clients in `@foundry/ontology-api`. Runtime calls
  are brokered back through the tenant-scoped Logic service and are rejected
  unless the immutable artifact contains that exact import.
- Import load/update responses now carry generated TypeScript declarations.
  The editor replaces its Monaco extra library and restarts Code Assist after
  a successful import refresh.
- The selector follows the official three-column resource list, preview, and
  Selection overview layout, with top-level Ontology, Query Functions, Models,
  and Sources filters.
- The Ontology footer now opens a real Ontology chooser before editing imports.
  It lists only Ontologies returned by the current project-scoped catalog; the
  current runtime exposes one Ontology and does not fabricate alternatives.
- Blocked resources without an API name expose the official `Add API name`
  action and route to the owning Ontology, Data Connection, or AIP Control
  management surface for repair.
- Tenant-scoped LMS language models are selectable from the live Model
  Resource Registry. Selection persists the immutable RID-to-generated-symbol
  binding, produces `@foundry/languagemodelservice/models` declarations, and
  executes through the governed model broker.
- A published Logic Function whose immutable generated source is bound to a
  Model Registry asset or endpoint appears under Models/Live deployments while
  retaining the official versioned `resources.json.functions` semantics.
- The Logic registry now publishes the platform `ChatCompletion` Function
  interface as an exact RID/version schema. Resource imports generate the
  official contracts/API authoring modules and build publication validates the
  selected schema and ordered input names.

Minimal verification:

- The focused parser/catalog/Ontology/query/model/interface suites passed.
- A real TypeScript artifact imported and executed `Queries.score(...)`;
  the broker received the exact RID, version, and input recorded in the build.
- API TypeScript checking and the full web production build passed.

Still required for full official parity:

- Complete the model-page/Modeling Objective publication action that creates
  the versioned live-deployment Function; discovery and import of an existing
  published Function are implemented.
- Complete a multi-Ontology backend catalog and overwrite behavior. The chooser
  is implemented, but the current backend exposes only the single scoped
  Ontology.
- Complete visible browser acceptance of selection, API-name repair navigation,
  and the Code Assist refresh.

Official reference:

- [Import resources into Code Repositories](https://www.palantir.com/docs/foundry/functions/resource-imports-sidebar/)
