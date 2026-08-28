# Foundry Web Platform App Architecture Audit

Date: 2026-06-01

Scope: `apps/foundry-web/src/features`, `apps/foundry-web/src/App.tsx`, and `apps/foundry-web/src/section-renderers.tsx`.

## Target Model

Platform apps should preserve a clear boundary:

- `projectId` is the project and permission boundary.
- `resourceId` is the Files / Project Resources anchor for a concrete app artifact.
- Runtime identifiers such as `draftId`, `agentId`, `functionId`, `applicationId`, and widget ids are internal implementation ids.
- Global registries such as ontology object types and action types may be visible, but app-local state must not silently save or route globally.

## Current Risk Ranking

| Area | Status | Evidence | Required Iteration |
| --- | --- | --- | --- |
| Data Connection | Yellow | `DataConnectionApp.tsx` now receives `projectContext`, appends `projectId` to source schema/preview, operation, and sync-run calls, scopes graph layout storage by project, the app shell no longer preloads Data Connection registries without a project, source creation uses active project locations or an explicit project-required placeholder instead of demo project defaults, source wizard project drafts and sync configurations read/write deterministic project resource ids instead of scanning project resource lists, Postgres explorer rows no longer synthesize demo table names when live metadata is missing, and backend data-connection routes filter registries plus persist/list operations and sync runs by project/resource scope. | Decide whether Data Connection should stay query-scoped or become explicit resource-backed artifacts. |
| Pipeline Builder | Yellow | `PipelineBuilder.tsx` now extracts the `data-pipeline` project resource, scopes layout storage by project/resource, sends project/resource query parameters, and backend `/api/pipeline/*` builds graph/preview responses from the scoped Data Connection registry. | Continue into persisted pipeline definitions if Pipeline Builder grows beyond transient graph/layout state. |
| Workflow Lineage | Yellow | `WorkflowLineage.tsx` now receives `projectContext`, appends `projectId` to lineage reads, workflow settings, relationship writes/deletes, relationship history, scopes local layout storage by project, backend settings/relationship/history persistence now uses a project-scoped runtime storage key, and projection rebuilds page overlay reads through a bounded cursor. | Promote Workflow Lineage to a first-class Files resource type if it needs per-resource artifacts beyond project scope. |
| App Shell Loader | Orange | `App.tsx` no longer initializes directly to `manufacturingDemoProjectRecord()`. It waits for project records, restores the last selected project, prefers user-visible projects, and only falls back to the manufacturing demo when no stronger project context exists. Ontology/action catalogs remain intentionally global; logic, asset-graph, Foundry Config, Data Connection, design JSON, and application-registry reads now require explicit project scope, and `platformApplication` detail upgrades prefer the selected app payload's project/resource binding before the current shell project. | Split remaining global runtime catalogs from project-scoped app data and keep demo fallback explicit. |
| Files | Orange | Files owns the project/resource catalog but remains a large orchestrator. Backend `resourceTypes` and `filesProjectModel.ts` now agree on the Action Type create route (`ontology`), frontend registry normalization guards legacy `actions` descriptors, and Notepad document/knowledge-source reads use bounded `runtime-notepad` resource pages instead of scanning whole project resource lists. | Keep backend `resourceTypes` and `filesProjectModel.ts` aligned; split project list, create menu, resource table, and inspector. |
| Agent Studio | Yellow | Uses `runtime-agent` binding and no longer falls back to `manufacturingDemoProjectRecord()` when the shell has no project. Runtime-agent create/save/publish/run flows require project/resource scope, saved ObjectSet writes now call `/api/object-sets/save` with the same runtime-agent route scope, and documentation knowledge sources load typed upload/notepad resource pages instead of a wide project resource list. | Continue hardening app-variable UX and validation against project/resource scoped saved ObjectSets. |
| Analysis | Yellow | Uses `runtime-analysis` resources, project file APIs, and backend Analysis ObjectSet reads/materialization now carry project/resource scope. `/api/analysis` also validates scoped project/resource access, resource type, and archived resources before workspace reads. Contour home loads typed small pages for upload datasets and saved analyses, while saved Contour paths use exact project resource reads for their source analysis and dataset instead of scanning the full project resource list. | Split the still-large `AnalysisView.tsx` editor surface into resource binding, dataset preview, board state, and calculation modules. |
| Workshop | Yellow | Uses `runtime-workshop`, `withProjectResourceQuery`, action output variables, and active object variables. It now requires an explicit project or opened runtime-workshop resource instead of falling back to the manufacturing demo when no project context is present. | Continue visual/function parity work while preserving official ontology object type versus Workshop object set variable semantics. |
| AIP Control | Green | Model probes now send draft settings to `/api/aip-control/llm/probe` without persisting first, shared model-selection helpers live outside `features/control-panel`, Control Panel governance/data panels load Data Connection registries through a project-required helper, Resource Management inventory reads through `/api/resource-management/summary` instead of rebuilding per-project resource lists in the page or panel, and Long Turn Memory runtime reads now initialize from the active Control Panel project instead of a demo default. | Keep Control Panel-specific UI state inside the feature while shared model settings remain in neutral shared modules. |
| Code | Yellow | Receives `projectContext`, repository operations keep project resource records as the external anchor, and repository list/active-view rebuilds now page through the persistence layer with a `name`/`repoId` cursor instead of fixed-width catalog reads. | Keep project resource records as the external anchor and repo ids as internal code runtime ids. |
| Marketplace | Yellow | Uses `withProjectIdQuery("/api/marketplace", currentProjectId)` and no longer falls back to the manufacturing demo for installs when no project is selected. Backend install routes now receive the route project scope and reject missing or mismatched `projectId` values. | Decide whether Marketplace installations should become explicit Files resources instead of project-scoped records. |
| Ontology | Yellow | Receives `projectContext`; Foundry Config draft APIs are project-scoped, local fallback drafts no longer appear or save without an explicit project binding, and action-path helpers preserve project/resource query scope. | Continue using project-scoped Foundry Config draft APIs; add `resourceId` binding if Ontology becomes a first-class Files-backed resource. |

## Workshop Semantics

The official Workshop model is not "local-only objects". It has three distinct layers:

- Ontology object types: provided by Ontology Manager, for example `Support Request` or `sales2`.
- Workshop object set variables: app-local bindings that point at object sets for an ontology object type.
- Generated runtime variables: produced by widgets, for example `Inline Action Form or Table 1 Output object set` or `Object list 1 Active object`.

Therefore:

- It is valid for Workshop to show ontology object types from the current ontology.
- It is valid for Property List to offer existing object set variables, including generated action output and active object variables.
- It is not valid to silently default an action output or property list binding to an unrelated object type.
- If `sales2` appears in a support-request app, the next check is whether it is a legitimate app variable or whether the selected action's primary object type is incorrectly resolved.
- The previous Workshop-specific fallback risk was not ontology visibility; it was the no-project fallback to the manufacturing demo project, which could make a demo object type such as `sales2` appear even when the user expected a different current project. The frontend now shows a project-required state unless a project or runtime-workshop resource binding is present.

Implemented in this pass:

- `Workshop` no longer imports or falls back to `MANUFACTURING_DEMO_PROJECT`.
- When no project and no runtime-workshop binding is available, Workshop does not load global localStorage drafts and does not call global Workshop APIs.
- When opened from a bound runtime-workshop resource, Workshop still uses that resource's `projectId` even if the shell has no separate project context.
- Property List input binding keeps the official mixed-source model: generated variables and saved object set variables can both be selected, with the picker grouping and labeling the variable source instead of hiding ontology-backed variables.
- New object set variable creation now asks for the ontology object type first, instead of silently choosing the first available object type.

## Files / Pipeline Finding

The current worktree routes the `data-pipeline` create action to Pipeline Builder with `resourceKind: "workspace"` and `section: "pipeline"`.

That makes it a resource-backed navigated app entry, so Files must create a project resource before navigation. Otherwise Pipeline opens without a `resourceId`, repeating the global-app pattern this audit is trying to remove.

Implemented in this pass:

- `DATA_PIPELINE_RESOURCE_TYPE` constant in `filesProjectModel.ts`.
- `newResourceRequiresProjectResource()` now returns true for `data-pipeline`.
- `filesProjectModel.test.ts` now covers the project/resource selection for data pipeline creation.
- `PipelineBuilder` now receives `projectContext` and the active `Selection`, extracts the `data-pipeline` project resource, scopes persisted layout by project/resource, and appends the project/resource query to pipeline API calls.
- `pipelineResourceBinding.test.ts` covers binding extraction and scoped layout storage keys.

Additional Files create-menu hardening:

- Backend `DEFAULT_PROJECT_RESOURCE_TYPES` now routes the Action Type create descriptor to the existing `ontology` section instead of the invalid `actions` section.
- `newResourceItemsFromRegistry()` normalizes Action Type descriptors to `ontology`, so stale or external resource registries cannot produce a menu item with no valid workspace route.
- Frontend architecture checks now reject Files registry section drift for known navigated descriptors.

## Data Connection Finding

Implemented in this pass:

- `DataConnectionApp` now receives the shell `projectContext` and appends `projectId` to source schema, source preview, operation history, sync run history, operation submit, and sync-run submit calls.
- The App shell now loads `/api/data-connection` with the active `projectId`.
- The App shell treats Data Connection as project-scoped runtime data, so no-project startup does not preload the source registry through a global request.
- The source creation wizard now derives location choices from active project resources and falls back to a project-required placeholder instead of the official demo project when no project context exists.
- Source wizard project draft resources and source sync configurations now use deterministic project resource ids for read/write/delete or upsert instead of listing the whole project resource catalog.
- Postgres source explorer fallback rows now use preview origin, sync target, or source id instead of synthesizing the demo connector table name.
- Manual Data Connection graph node positions now use a project-scoped localStorage key while preserving the existing global key for no-project fallback.
- Backend Data Connection routes now apply project/resource scope to registry responses, source schema/preview access, source instances, health records, syncs, agents, webhooks, operations, runs, and snapshots.
- Sync run and operation records now carry `projectId`, `resourceId`, and `resourceType` when invoked through a scoped app.
- `dataConnectionGraphModel.test.ts` covers project-scoped graph position storage.

Remaining risk: Data Connection is still query-scoped instead of its own Files-backed resource type. That may be acceptable for a global source catalog, but source authoring and connection configuration should become explicit project resources before production use.

## Workflow Lineage Finding

Implemented in this pass:

- `WorkflowLineage` now receives the shell `projectContext`.
- Workflow lineage reads, workflow-name saves, relationship saves/deletes, and relationship history reads append the active `projectId`.
- Manual Workflow Lineage layout state now uses a project-scoped localStorage key while preserving the existing global key for no-project fallback.
- Backend workflow settings, relationship overlays, deleted-edge overlays, and relationship-history events now use a project-scoped runtime storage key whenever `projectId` is present, while API responses keep the real runtime id.
- Workflow Lineage projection rebuilds now page relationship and deleted-edge overlay reads with a 1000-row cursor instead of rebuilding from a wider fixed read.

Remaining risk: Workflow Lineage is still project-scoped rather than a first-class Files resource type with its own `resourceId`.

## App Shell Finding

Implemented in this pass:

- The shell now starts with no project context instead of immediately selecting the manufacturing demo project.
- After `/api/projects` loads, the shell restores the stored project id, otherwise picks the first user-visible project, and uses the manufacturing demo only as the final fallback.
- Project context changes from Manager Navigation or Files are persisted in `platform-foundry-project-context`.
- Clearing the project context from Files is respected for the current session instead of being immediately overwritten by the demo fallback.
- The platform application registry is now treated as project-scoped runtime data: `/api/apps?limit=50` is not loaded without an active project, and readiness treats it like Foundry Config, Logic, and Asset Graph until a project is selected.
- The workspace banner design JSON action now resolves through an explicit project-scoped path and is disabled when no project is selected, matching the project-scoped `/api/ai/design` runtime load.
- Overview recents no longer inject the hard-coded long-turn Agent Studio tutorial payload without a project/resource binding; published applications continue to enter the home surface through `applicationRegistry` rows with `selectionType: "platformApplication"`.
- `platformApplication` detail upgrades now derive `projectId`, `resourceId`, and `resourceType` from the selected application payload before falling back to the shell project context, so global search or cross-surface selections do not fetch details from the wrong project.

Remaining risk: the shell still mixes global runtime catalogs and project-scoped app data in one `FoundryData` load. Ontology object types and action types can legitimately be global catalogs, but project-owned app state should keep using `projectId` and eventually `resourceId`.

## Agent Studio Finding

Implemented in this pass:

- `AgentStudio` no longer substitutes `manufacturingDemoProjectRecord()` when `projectContext` is missing.
- Runtime-agent create/save/publish/run flows now keep using the existing project-required guard instead of silently writing to the demo project.
- ObjectSet application-variable saves now call `/api/object-sets/save` with the runtime-agent route scope, so the ObjectSet access layer can enforce the project/resource boundary instead of trusting body fields alone.

Remaining risk: keep extending validation and UX around project/resource-scoped saved ObjectSets as application-variable workflows grow.

## AIP Control Finding

Implemented in this pass:

- Long Turn Memory runtime state now initializes from the active Control Panel `projectId` instead of `OFFICIAL_DEMO_PROJECT_ID`.
- When no project is selected, Long Turn Memory stays scope-disabled and does not load memory index, ingest jobs, metrics, or tutorial search results.
- Official demo source-media URLs keep a separately named demo media scope, so display fixtures do not become the default runtime API boundary.
- Frontend architecture checks now reject Long Turn Memory runtime demo defaults and Control Panel routes that do not pass the active project into the panel.
- Resource Management and its Control Panel panel now load inventory from `/api/resource-management/summary` instead of issuing per-project resource list reads from the frontend.

Remaining risk: Long Turn Memory is still a Control Panel runtime surface rather than a first-class Files resource; if it grows beyond operational tooling, promote its index/resource binding into project resources.

## Marketplace Finding

Implemented in this pass:

- Marketplace browsing can still load without a project context.
- Product installation now requires an explicit selected project instead of defaulting to the manufacturing demo project.
- Backend installation routes now pass the request project scope to `installMarketplaceProduct`.
- `installMarketplaceProduct` rejects missing or mismatched project ids and stamps generated Foundry Config drafts with the target `projectId`.

Remaining risk: installations are project-scoped records, not first-class Files resources with their own `resourceId`.

## Ontology Finding

Implemented in this pass:

- `draftMatchesProject()` now requires an explicit selected `projectId` instead of treating a missing project as "show all local drafts".
- `replaceDraftObjectsForProject()` preserves the current local draft cache when no project is selected instead of replacing it with unscoped fallback drafts.
- Ontology object-type create and config-save fallback paths now stop before creating local fallback drafts when `currentProjectBinding()` cannot produce a project binding.
- Frontend architecture checks now reject unscoped local Ontology draft fallbacks in both the app model and `useOntologyWorkspaceActions`.
- Ontology feature model files no longer re-export shared model helpers; app-level callers import shared contracts directly, while feature dialogs keep local derivation behind their own model modules.

Remaining risk: Ontology remains project-scoped rather than a Files-backed ontology workspace resource. If it becomes resource-backed, draft payloads and action paths should carry `resourceId` and `resourceType` consistently.

## Recommended Order

1. Decide whether Data Connection should stay project-scoped by query or become explicit resource-backed artifacts.
2. Split remaining App shell global runtime catalogs from project-scoped app state and keep demo fallback explicit.
3. Promote Workflow Lineage and Marketplace to first-class Files resources only if they need per-resource artifacts beyond project scope.
4. Finish Workshop parity without changing the official ontology object type versus object set variable distinction.
5. Split the largest feature surfaces after the project/resource boundary is stable.

## Verification Gates

Use these gates after code changes in this area:

- `npm run foundry:typecheck`
- `npm run i18n:check`
- `npm run architecture:check`
- Feature tests for edited modules, for example `filesProjectModel.test.ts`
- Browser verification for visible UI changes
