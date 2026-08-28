# Vertex platform application implementation log — 2026-08-13

## Objective

Establish Vertex as a first-class, project-scoped Foundry application for exploring and quantifying cause and effect across Ontology-backed operational systems. The implementation follows the official Palantir Vertex design where it is documented and uses Blueprint components for product surfaces not specified by the official documentation.

Official design references:

- [Vertex overview](https://www.palantir.com/docs/foundry/vertex/overview/)
- [Example use cases](https://www.palantir.com/docs/foundry/vertex/example-use-cases/)
- [Explore existing graphs](https://www.palantir.com/docs/foundry/vertex/graphs-explore/)
- [Explore object relationships](https://www.palantir.com/docs/foundry/vertex/explore-object-relationships/)
- [Object and edge display options](https://www.palantir.com/docs/foundry/vertex/graphs-display-options/)
- [Save, share, and collaborate](https://www.palantir.com/docs/foundry/vertex/save-share/)
- [Events and time series](https://www.palantir.com/docs/foundry/vertex/events-overview/)
- [Use time selection](https://www.palantir.com/docs/foundry/vertex/use-time-selection/)
- [Event timeline and playback](https://www.palantir.com/docs/foundry/vertex/timeline/)
- [Scenarios](https://www.palantir.com/docs/foundry/vertex/scenarios-overview/)
- [Scenario case studies](https://www.palantir.com/docs/foundry/vertex/scenarios-getting-started/)

## Implemented platform boundaries

- Added the versioned `runtime-vertex-graph` project resource type and Files creation entry.
- Added a reference-only Vertex document contract. Persisted graphs contain Ontology resource IDs, Saved ObjectSet IDs, styling, layout, filters, time selection, scenario bindings, and revision snapshots. They do not persist object properties or copied object identifiers.
- Added server-side validation for Vertex resource creation, metadata replacement, metadata patching, and resource-type transitions. Missing, malformed, oversized, or unsupported graph documents fail closed.
- Graph visibility inherits project access. Object membership and values are rehydrated from governed Saved ObjectSets and object APIs under the current request principal.
- Search Around uses the existing project-scoped, application-restricted object-link traversal API. Persisted target layers use Saved ObjectSet link-target derivations instead of copied edge or membership lists.
- Template duplication clones each Saved ObjectSet into the destination graph resource and rebinds derived ObjectSet dependencies.
- Sharing copies a graph route only. It does not grant project, Ontology resource, Saved ObjectSet, row, property, or cell access.
- Saving appends a new immutable graph revision. Restoring a prior revision stages its graph in the editor; a subsequent save creates a new revision instead of overwriting history.

## Implemented application surfaces

- Vertex application registration, navigation, lazy loading, runtime dependency plan, Carbon icon mapping, Files creation, and localized section/resource labels.
- Project home with saved graphs, templates, creation, open, and project write-access gating.
- System graph workspace with Blueprint navigation and controls.
- Object layer creation from project-scoped Ontology Object Types.
- Selection sidebar with properties, object-security evidence, time series, event metadata, histogram-style filter-to/filter-out actions, and Search Around.
- Layouts: automatic, circular, left-to-right hierarchy, top-to-bottom hierarchy, grid, radial, cluster, and Cartesian.
- Node/object-card display contract, object-type/property color modes, subtitles, badges, edge labels, edge colors, and straight/curved/orthogonal edge contracts.
- Scenario binding to the existing Simulation runtime, project-scoped run listing, governed run creation, and active-run status display.
- Deep links, governed share links, template creation, version history, and non-destructive restoration.
- Responsive workspace layout for desktop and narrower viewports.

## Phase 2 platform expansion

- Added named, reusable, ordered Search Around definitions with up to eight published outgoing Ontology-link steps. Each step persists as a dependent Saved ObjectSet derivation rather than copied target IDs.
- Multi-step execution validates the full path before writing and rolls back newly created ObjectSets in reverse dependency order if a later step fails.
- Added a real historical time-selection bar over retained Object Index frames, including window bounds, scrub cursor, 1x/2x/5x/10x/100x playback, and up to four comparison windows.
- Time-series node styling, inspector readouts, and comparison values now resolve at the selected cursor rather than always using the latest sample.
- Added an Ontology-configured event timeline with point/range events, severity labels, zoom-to-fit, and cursor navigation.
- Expanded Scenario from run creation to an operational case-study surface: primitive input overrides, active-run selection, read-only tick preview, governed tick commit, ledger metric readouts, baseline selection, and backend Shadow metric comparison.
- Scenario runs continue to use the existing project-scoped Simulation ledger and immutable profile binding. Vertex does not calculate model outputs or authorization decisions in the browser.
- Split relationship execution, temporal-frame hydration, and Scenario orchestration into independent controller modules instead of extending the main Vertex controller indefinitely.

## Authorization and data-safety invariants

1. A Vertex graph is a project resource; project read/write checks remain authoritative.
2. Saved ObjectSets are tied to the authenticated principal and the Vertex resource context.
3. Ontology Object Type and Link Type visibility continues through the existing project/resource ACL read model.
4. Object row/property/cell security remains server-enforced; the browser never reconstructs a principal or evaluates authorization.
5. A user who can see a graph structure but cannot read a layer receives a restricted structural placeholder, not cached object values.
6. Vertex scenario runs use the existing project-scoped Simulation route and object-set authorization boundary.
7. Vertex resolves Action Types through the project/resource-scoped Action registry and runs the server's read-only Action validation before a case-study run or tick.
8. Scenario Actions are submitted only as detached Simulation intents. Vertex never calls Action proposal, approval, or executor routes and never converts a simulated recommendation into an external write.

## Phase 3 Action-backed case studies and decision evidence

- Replaced parameter-only case studies with official Action-backed composition. Users can add only published Action Types visible in the current project/resource scope and allowed by the selected Simulation scenario.
- Each Action step binds to a governed Vertex layer/Saved ObjectSet, exposes the Action Type's visible parameters, retains ordered dependencies, and is converted to a bounded `SimulationActionIntentInput` chain.
- Action-chain configuration fails closed on missing definitions, disallowed Action Types, missing target layers, missing required inputs, unresolved dependencies, cycles, or server preflight blockers.
- Tick preview and commit now carry the configured Action intents into the backend Simulation runner. The UI reports accepted intents and distinguishes backend preview from the detached Simulation ledger.
- Added Proposal Evidence readout for events, metrics, and proposed actions after a run. External writes remain proposal-only and are not triggered from Vertex.
- Added weighted maximize, minimize, and target objectives plus persisted candidate run references. Candidate rankings are calculated from backend Shadow comparisons using normalized improvement evidence.
- Solver readiness is read from the immutable Simulation profile capability registry. Without a registered solver, the UI explicitly labels results as candidate ranking; even with a solver it does not issue a global-optimum certificate.
- Added official Timeline interactions: optional rows per Ontology Object Type, Shift-drag time filters, double-click cursor movement, clear-filter control, and opacity reduction for event objects outside the selected interval.
- The version-1 document remains backward compatible. Older graph documents parse with empty Action, objective, and candidate collections; all new collections are bounded and persist references/parameters rather than simulated object state.

## Verification completed

- Shared and Foundry Web type checks passed.
- Root Node/API type check passed.
- Vertex contract/domain/architecture and navigation regression set: 26 tests passed.
- Project resource and hierarchy regression set: 61 tests passed.
- Architecture guard suite: 790 tests passed.
- Architecture source scan: 5,877 TypeScript files passed.
- The managed development runtime is healthy after restart, including the API, web application, PostgreSQL, Redis, Milvus, MinIO, etcd, PostGIS, Martin, and Nominatim.
- Signed-in browser acceptance passed in the Singapore Maritime Operations project: the Vertex home, templates, empty-state guidance, and create-graph dialog rendered correctly; cancel closed the dialog and the browser console reported no errors.
- Browser acceptance intentionally stopped before submitting graph creation, so this verification did not mutate existing project data.
- Phase 2 focused Vertex contract, graph, timeline, Scenario panel, and architecture tests: 12 tests passed.
- Frontend architecture contract suite: 162 tests passed.
- Phase 2 architecture source scan: 5,895 TypeScript files passed.
- Phase 2 root and Foundry Web type checks passed, and the managed runtime restarted healthy.
- Phase 2 signed-in browser acceptance again passed for the Vertex home and create dialog with no console errors and no project-data mutation.
- Phase 3 focused Vertex contract, graph, timeline, Action-chain, decision-ranking, Scenario panel, and architecture tests: 15 tests passed.
- Phase 3 root and Foundry Web type checks passed.
- Phase 3 architecture guard suite: 790 tests passed.
- Phase 3 architecture source scan: 5,899 TypeScript files passed.
- Phase 3 Ontology Manager frontend standards check passed across 253 files.

## Deliberately incomplete follow-up

- Marketplace packaging was completed in Phase 5 with an explicit portable package and atomic installer; generic project-resource reuse remains forbidden.
- Large graphs need viewport virtualization, worker-assisted layout, server aggregation, and object-tile-style bounded retrieval before production-scale network claims.
- A signed-in create/save/reload exercise remains for a maintenance-safe acceptance window because it would add a real project resource; current browser acceptance deliberately remained read-only.
- Automated candidate search is intentionally not synthesized in the browser. A profile needs a governed solver/optimization adapter before Vertex can generate new candidates instead of ranking completed runs.

## Phase 4 native application integration

- Added Vertex Graph as a first-class Workshop widget kind rather than an iframe or a disguised relationship-graph widget. Its versioned contract covers static and variable graph resources, template/override/refresh bindings, Scenario binding, selected and visible ObjectSet outputs, read-only mode, transition to Vertex, PNG export, saving/interface capabilities, time selection, timeline, and panel visibility.
- Added strict publish-time validation. Static inputs require an explicit project and graph resource; variable inputs require a binding; output variables must exist and selected/visible outputs cannot alias; saving without a resource dialog requires a default name; Scenario regeneration requires a Scenario. Invalid configuration fails closed.
- Added the native Workshop renderer and setup inspector. It reads the Vertex project resource and every Saved ObjectSet through the current authenticated project/resource scope, never copies graph data into Workshop, emits type-filtered ObjectSet outputs, supports read-only selection, optional PNG export, event timeline and time selection, and links back to the full Vertex application.
- Added a dedicated Vertex output reducer and runtime-controller path. Vertex no longer depends on Map widget identity or Map-only callbacks; only the small, type-safe ObjectSet projection primitive is shared.
- Expanded Scenario Action parameters from primitive-only values to bounded recursive JSON values for Action steps while keeping Simulation run overrides primitive. Object/interface and server-backed dropdowns use the project-scoped Action options endpoint; Object Type, struct, array, attachment, and Media Set inputs have dedicated editors; attachments and media are staged through the existing governed Action upload routes.
- Legacy `file` Action parameters fail visibly and instruct authors to migrate to governed `attachment` parameters. Vertex does not synthesize an unsafe upload path that the backend cannot bind to proposal evidence.
- Replaced silent per-layer truncation with an explicit bounded render contract. A layer renders at most 80 nodes; larger visible pages reserve one node for a grouped remainder and display rendered/grouped counts. The grouped node cannot be selected or mistaken for a restricted object.
- Phase 4 focused contract, embed, Workshop output, graph-scale, Scenario Action, and panel regressions: 41 tests passed. Architecture guards passed 792/792 and the architecture source scan passed across 5,915 TypeScript files. Targeted TypeScript diagnostics for all changed Vertex, Workshop, and shared Vertex/Workshop paths are clean. A full Foundry Web type check is presently blocked by unrelated in-progress Marketing Home localization changes in the shared worktree.

## Remaining Phase 4 boundaries

- Graph portability is no longer handled by generic project-resource reuse. Phase 5 introduced the dedicated package and atomic installer described below.
- The explicit 80-node grouping contract removes silent truncation but is not production-scale graph virtualization. Viewport-aware windows, worker-assisted layout, server aggregation and object-tile-style retrieval remain required before claiming very-large-network readiness.
- Workshop now has the official native resource/input/output and interface model. Graph-template parameter instantiation, subgraph generation, scenario regeneration, and in-widget persisted editing still require their own governed server adapters; unsupported switches are not presented as completed runtime behavior.

## Phase 5 governed Marketplace portability

- Added `vertex_graph` as a first-class Marketplace resource with the `vertex_graph_registry` installation strategy. A Vertex output without the versioned portable package source is now an error, never a metadata-only fallback.
- Added a portable Vertex graph package containing the reference-only graph document and declarative Saved ObjectSet queries. Source project/resource bindings, tenant scope, authorization digests, cursors, limits, and materialized object identifiers are rejected or stripped.
- Authoring discovers only Vertex resources and Saved ObjectSets readable under the current server-verified project principal. Graph Object Types become typed Ontology installation inputs unless they are packaged outputs, and referenced Scenario Actions become governed Action outputs.
- Installation deterministically rewrites graph, ObjectSet, Object Type, and traversal references for the target project. The project resource and every Saved ObjectSet membership operation are planned without mutation and committed in the same Marketplace persistence batch.
- Target ObjectSet membership is evaluated against the governed Object Index with object-security pushdown. Unsafe security policy evaluation, missing atomic planning, unavailable project registries, resource ownership conflicts, and archived targets all fail closed.
- The Marketplace builder now exposes a Blueprint-native Vertex graph selector and review count. It never accepts a raw graph JSON upload or an arbitrary source-project resource ID.
- Signed-in Marketplace browser acceptance verified the localized `Vertex 系统图输出` selector and its fail-closed empty state in the live product builder. The dialog was cancelled without saving or mutating project data.
- Derived Saved ObjectSets remain explicitly unsupported for packaging until link-target materialization can participate in the same atomic target transaction. They are rejected rather than silently flattened or copied.
- Signed-in browser acceptance verified the native Workshop Vertex widget catalog, dedicated renderer, fail-closed missing-input state, and resource/input/output inspector configuration. The existing Workshop application was not saved and project data was not mutated.
- Phase 5 Marketplace and route regression suite passed 226 tests with one PostgreSQL smoke test intentionally skipped. New focused package, product-validation, and installer coverage passed all four tests. Architecture guard tests passed 793/793, and targeted root/API and Foundry Web TypeScript diagnostics for all Vertex/Marketplace paths are clean.

## Remaining production-scale boundary

- The explicit 80-node grouped rendering contract is safe and observable, but it is not very-large-network virtualization. Viewport windows, worker-assisted layout, server-side aggregation, and object-tile-style retrieval remain required before production-scale graph claims.
- Portable derived ObjectSets require a governed atomic link-target operator before Marketplace can support them without weakening the installation transaction.
- The shared worktree currently contains unrelated Workshop contract migrations that fail the full architecture source scan. Vertex/Marketplace no longer violates the Marketplace core size guard; the unrelated Workshop diagnostics are recorded separately and are not being hidden as Vertex success.
