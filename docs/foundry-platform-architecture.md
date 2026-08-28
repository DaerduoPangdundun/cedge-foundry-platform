# Foundry Platform Architecture Standard

This project is a Foundry-like platform. Windchill is a scenario plugin, not the platform center.

The platform core must be source-neutral. Source systems such as Windchill, SAP, MES, QMS, files, databases, and public datasets contribute capabilities through plugins.

## Current Checkpoint

Last reviewed: 2026-07-23.

The active architecture is source-neutral and has one connector execution path:

- Foundry Worker/connector runtimes execute connector capabilities.
- Data Connection Agent is a network-only proxy. It establishes an authenticated
  outbound WebSocket and forwards policy-approved HTTP/TCP byte streams.
- PostgreSQL and Windchill use the same source-bound Agent proxy transport.
- The former connector-task polling relay is removed; it is not a compatibility
  or fallback execution path.
- Each Agent claim token resolves to one Agent id, and the authenticated id must
  match the tunnel hello frame.

The 2026-07-23 repository checkpoint passes backend/shared and frontend
TypeScript checks, the architecture boundary scan across 3,685 TypeScript
files, and i18n validation for 15,274 base keys across `zh-CN`, `ja-JP`, and
`de-DE`. The complete frontend unit suite is not green: 38 of 2,733 tests fail
across 9 test files. See the
[current project status](project/2026-07-23-current-project-status.md) for the
measured baseline and failure groups.

This is an active worktree rather than a release freeze. Static gates passing
must not be described as repository-wide test success.

## Product Model

The platform follows an Ontology-first operating model:

```text
data sources / pipelines
  -> ontology
  -> objects / links / object sets / security
  -> actions / functions
  -> workshop / apps / analytics
  -> governed writeback / audit
```

The source system is not the center. The Ontology is the semantic and operational center.

Actions must be ontology-bound. An `ActionTypeDefinition` must declare the object types it affects and expose an `ontology` binding with a primary object type, affected object types, and effect object types. Source plugins can implement source-specific execution, but the platform should discover and govern actions through ontology object/action relationships rather than through source-specific screens or scenario names.
Action validation targets must be ontology-bound as well. `ActionTypeValidationRequest` may carry `savedObjectSetId`; `/api/action-types/:actionTypeId/validate` validates that saved ObjectSet through `core.objects`, checks object-type compatibility with the action ontology binding, and persists `targetValidation` plus `executionTarget` into the validation response and audit record. Free-text targets remain a non-real-write compatibility path only; they are rejected by `savedObjectSetTargetPolicy()` when `PLATFORM_REQUIRE_SAVED_OBJECT_SET_TARGETS=true` is set or real writes are enabled.
Governed write records must preserve the same target. `WriteProposalRequest` may carry `savedObjectSetId`, `executionTarget`, and `targetValidation`; if `/api/proposals` receives `savedObjectSetId`, it must also receive `operation` so the route can validate the target against the corresponding ActionType. `WriteProposalRecord`, `WriteDryRunResponse`, and `WriteExecutionResponse` carry the normalized target contract forward so proposal, simulation, and execution audit describe the same object set.

Scenarios must also be ontology-bound. An `AiScenario` is not just a menu item or prompt recipe; it must declare the ontology object types, graph links, and action types that make the workflow discoverable. Frontend scenario views should be able to show the primary object type and related ontology context without knowing that Windchill is the backing source plugin.

Scenario runs must preserve the same trace. An `AiScenarioRunRecord` should store an ontology trace for the whole run and each tool step so audit, lineage, Workshop, and later scheduling/reporting surfaces can explain which objects, links, actions, tools, and result references were actually involved. Scenario run requests may carry `savedObjectSetId`; `/api/ai/scenario-runs` validates that saved ObjectSet through `core.objects`, checks object-type compatibility with the scenario ontology binding, and persists the normalized `executionTarget`. Free-text targets remain a non-real-write compatibility path only; they are rejected by `savedObjectSetTargetPolicy()` when `PLATFORM_REQUIRE_SAVED_OBJECT_SET_TARGETS=true` is set or real writes are enabled.

## Core Boundaries

### Platform Core

Platform core owns generic contracts and runtime composition:

- runtime selection
- capability registry
- route registry
- plugin registry
- platform service contracts
- ontology metadata
- object and object-set query contracts
- actions and governed write contracts
- functions / logic contracts
- workshop app contracts
- marketplace installation contracts
- job, audit, and outbox contracts

Platform core must not import source plugin implementations.

### Source Plugins

Source plugins contribute source-specific implementation:

- source connectors
- sync and indexing implementations
- ontology mappings
- toolboxes and tools
- action type implementations
- function definitions
- workshop app assets
- marketplace products
- business capability records
- source-specific routes only when the generic platform API is not enough

Windchill belongs in this layer.

## Repository Module Ownership

The physical repository follows the logical boundary above:

### `apps/api`

Owns the platform backend, HTTP and WebSocket entrypoints, runtime composition,
route registry, platform services, persistence, Data Connection control plane,
source policy resolution, Agent proxy hub, Foundry Worker connector invocation,
Agent Studio service, and governed execution/audit services. It must not absorb
customer-network TCP dialing or vendor workstation runtime behavior.

### `apps/foundry-web`

Owns the React/Vite product shell and feature presentation. It may own layout,
interaction, and transient view state, but it consumes backend contracts for
runtime state, validation, execution, lineage, security, and persistence.

### `apps/connectors`

Owns out-of-process connector services and the network-only Agent proxy process.
Vendor SDKs, native clients, VPN/customer-network access, and workstation-local
behavior live here or in connector packages. Agent proxy code may open an
approved destination and forward bytes; it must not receive connector jobs,
source credentials, scheduling policy, or persistence ownership.

### `apps/model-runtime-for-model-studio`

Owns the independent Python model worker for training submission, job status,
and model-artifact production.

### `packages/shared`

Owns serializable, runtime-free, source-neutral cross-layer DTOs and schemas.
It describes Agent proxy frames and connector contracts but contains no socket,
HTTP, database, filesystem, UI, or vendor implementation.

### `packages/agent`

Owns reusable LLM, tool registry, evidence, runtime-budget, and orchestration
primitives. Platform-specific Agent Studio lifecycle and job execution stay in
`apps/api`.

### `packages/connectors`

Owns connector runtime protocols, manifests, and validation. It must not import
API routes, platform service implementations, or frontend modules.

### `packages/sdk`

Owns the source-neutral external `PlatformClient` and integration contracts.
Source-specific helpers belong behind source/plugin-specific entrypoints.

### `tools`

Owns architecture checks, business-capability checks, schema and persistence
operations, smoke tests, health checks, and deployment helpers.

Data Connection backend code is split by responsibility: `catalog` owns public
source metadata; `config` owns runtime configuration; `connectors` owns API-side
adapters and Worker invocation; `egress` owns source-bound network policy and
Agent proxy transport; `operations` owns operation planning; `resources` owns
project projections; `routes` owns HTTP-independent response shaping; `scope`
owns project normalization; `storage` owns persistence contracts; `sync` owns
planning, lineage, health, and snapshots; `credentials` owns source-scoped
secret references; and `writeback` owns governed mutation proposals and
execution. Scheduling, credentials, audit, and persistence never move into the
Agent network process.

## Runtime Composition

`PlatformRuntime` remains the main execution boundary. A runtime is assembled from:

- platform baseline services
- installed plugin services
- capability descriptors
- route contributions
- metadata assets

Only `system` is required. All other services must be optional and gated by capability descriptors.

The runtime composition boundary is `platform_runtime_composition.ts`. Runtime implementations should call `composePlatformRuntime` so service composition, plugin service contributions, capability registry creation, and `PlatformRuntimePluginState` are produced by one platform-owned path.
The runtime API must expose registered plugins through `/api/runtime/plugins`. Active plugin ids must be derived from runtime plugin composition state, not directly from preset metadata. Presets may remain a compatibility selection surface, but they are not the source of truth for active plugin routes.
Plugin discovery is manifest-backed. `apps/api/src/core/plugins/platform_plugin_registry.ts` loads `.platform/plugins/registry.json`, dynamically imports enabled plugin modules, validates descriptor ids, discovers plugin-contributed runtime presets, reports registry diagnostics, and falls back only to an empty source-neutral built-in manifest when no reviewed manifest exists. `apps/api/src/plugins/index.ts` must only call the registry loader; it must not statically import source plugin descriptors or presets. `/api/runtime/plugins` exposes registry source, version, loaded plugin ids, plugin runtime preset ids, and diagnostics alongside runtime plugin composition state.
Business capability validation treats `/api/runtime/plugins` as a platform runtime route so baseline capabilities can reference plugin discovery.
Runtime capability registries must include both platform service capabilities and active plugin capability descriptors. Duplicate capability ids are invalid because route/service ownership must remain unambiguous.

## Runtime Storage Standard

Runtime-owned platform services must use runtime-scoped storage:

```text
.platform/runtimes/<runtime-id>/<service-area>
```

The default platform shell uses `foundry-platform`. The Windchill plugin uses `windchill-ai`. Core service factories for Foundry Config, Marketplace, Code, Memory, and Workshop must receive a `PlatformStorageOptions.namespace` from the runtime assembly layer. Shared unscoped storage and `.platform` fallback are compatibility paths only; they must not be used by a new runtime-scoped platform service.

Control-plane services should use `PlatformPersistenceService` when `FOUNDRY_DATABASE_URL` is configured. The local development database is `foundry_platform`; release migration uses `FOUNDRY_MIGRATION_DATABASE_URL`, while the API connects as the non-owner `foundry_platform_app` role with `NOSUPERUSER` and `NOBYPASSRLS`. Runtime code must never receive the migration/bootstrap credential or own platform schema objects. PostgreSQL owns Foundry Config drafts/published pointers, Marketplace installations, Workshop drafts/published apps, Object provider/index/link/ObjectSet/saved-ObjectSet metadata, platform asset graph snapshots/nodes/edges, shared governed execution records for Data Connection, Logic, Agent, and Simulation runs, source-neutral and Windchill scenario definitions and evidence, Code repository/build/proposal metadata, agent/session audit records, tool-result metadata, memory pinned entries/proposals/settings, CAPA package metadata, QMS simulation metadata, Windchill action validation and writeback proposal/dry-run/execution metadata, and their control-plane audit events. Large artifacts, code workspaces, git objects, source files, diffs, complete build payloads/logs, exported source snapshots, full tool-result payloads, evidence files, and memory skill markdown can remain filesystem/object-storage backed. Filesystem fallback is allowed when no PostgreSQL service is configured; once PostgreSQL is configured, control-plane modules must fail loudly on persistence errors instead of silently writing local fallback records. Logical control-plane state transitions that combine metadata rows, key-values, and audit events must use `writeBatch`, which the PostgreSQL adapter commits in one transaction; Foundry Config lifecycle writes, Marketplace installation writes, and shared execution writes follow this standard. Source plugins and connectors remain authoritative for external source rows; the platform object service persists provider manifests plus the source-materialized object/link index for ontology traversal, object sets, audit, and future security. `/api/runtime/persistence/summary` exposes non-payload usage counts by runtime namespace, area, record type, event type, asset graph snapshot usage, process-local advisory-lock contention, admission overload, lock-connection slot pressure, and connection-pool pressure so operators can see which platform kernels are using PostgreSQL and whether serialized work is waiting, timing out, or exhausting capacity. Advisory-lock acquisition uses bounded FIFO same-key admission plus a process-level connection-slot gate rather than an unbounded connection-pool wait; the default eight-client pool limits lock holders to six and reserves two connections for ordinary control-plane work. Pool maximum, reserved lock-excluded connections, and connection acquisition timeout are strictly validated bootstrap environment settings because they must be known before the persistence control plane can read database-backed settings; the effective values and configuration source remain visible through the platform-admin persistence summary and Control Panel. The SQL schema is tracked in `apps/api/schema/baseline`. A release-only migration job owns advisory locking, transactions, checksums, additive convergence, and runtime-role grants through `platform_schema_baseline`; the API startup path performs only a read-only manifest/filename/checksum/status verification and fails closed on drift. The bundled PostgreSQL profile enables `pg_stat_statements` and IO timing, and `npm run db:security:status:strict` verifies role attributes, ownership, tenant RLS coverage, and observability posture. The explicit persistence design is documented in `docs/platform-storage/2026-06-21-daily-postgresql-store-progress.md` and `docs/architecture/2026-07-17-platform-storage-kernel.md`.

API process lifecycle is a platform boundary. `/api/health` reports service health while `/api/ready` is the load-balancer readiness contract and returns `503` during startup or drain. On `SIGINT` or `SIGTERM`, the runtime marks itself draining, stops schedulers, closes HTTP/Notepad/Agent Proxy ingress together, then closes Redis and PostgreSQL in that order. The whole sequence is bounded by the strictly validated `PLATFORM_SHUTDOWN_TIMEOUT_MS` bootstrap setting (default 30000 ms); timeout or close failure produces a structured shutdown result and a non-zero exit instead of reporting a false clean stop. Docker health checks use `/api/ready`, and the Runtime capabilities Control Panel shows readiness plus the configured drain budget.

Plugin-owned runtime records must follow the same rule. The Windchill plugin exports `WINDCHILL_RUNTIME_STORAGE` and must pass it to storage helpers for action registry overlays, data-connection overlays, scenario runs, CAPA packages, QMS simulation records, validation audits, write proposals, and executions. Scenario runs, CAPA packages, QMS simulation records, action validations, proposals, dry-runs, and executions must try `PlatformPersistenceService` first and keep runtime-scoped filesystem storage only as fallback. New plugin persistence must not call unscoped `platformStorageRoot`, `activeStorageRoot`, `platformStoragePath`, or `firstExistingStoragePath`.

## Route Registry Standard

Routes must be registered through a route registry, not hand-wired inside the API router.

Each service route contribution must declare:

- `capabilityId`
- `service`
- `createHandler`

The router only performs dispatch:

```text
request -> route entries -> handler -> not found
```

The router must not directly access `runtime.services`.
Source-specific routes must be contributed by active plugins. `PlatformRuntime` must not expose preset route hooks; presets select a runtime, while plugins contribute source routes.
Plugin route contributions should receive plugin-owned route context from the plugin descriptor and declare route-level `requiredCapabilityIds` when the route should only mount behind specific plugin capabilities. A route contribution should not inspect runtime ids or private runtime fields directly; the descriptor is responsible for extracting any source-specific context from the active runtime until that context becomes a plugin service.
Runtime implementations may expose explicit plugin contexts through `PlatformRuntime.pluginContexts` or `getPluginContext(pluginId)`. Source plugin route accessors should read those explicit contexts rather than structurally probing runtime-private fields. The Windchill plugin uses this pattern for dataset, tool registry, search index, and live-client factories.
Live source access must be injectable from the runtime/plugin context. Windchill tools, routes, data-connection status, document-content extraction, and governed write validation may keep environment-based fallback factories for compatibility, but feature code should receive a `createLiveClient` factory so future tenant/source-instance selection can happen outside individual tool bodies.

## Plugin Manifest Target

The reviewed activation point is `.platform/plugins/registry.json`. The loader
must dynamically import only enabled entries and fall back to an empty,
source-neutral registry when the file is missing or invalid; it must not
statically import vendor plugins.

A registry entry contains `id`, `module`, optional `exportName`, `enabled`, and
`builtIn`. The imported descriptor id must match the registry id. `builtIn` is
metadata and never bypasses review. Prefer `appRoot:<path>` for checked-in
manifests; absolute paths, Node package specifiers, and loader-relative paths
are also supported when operationally appropriate.

```json
{
  "kind": "platform_plugin_registry",
  "version": "2026-05-18.platform-plugin-registry.v1",
  "plugins": [
    {
      "id": "vendor-connector",
      "module": "appRoot:apps/api/dist/plugins/vendor_connector.js",
      "exportName": "vendorConnectorPlugin",
      "enabled": true,
      "builtIn": true
    }
  ]
}
```

For a local verification run that must not modify the reviewed registry:

```powershell
$env:PLATFORM_PLUGIN_REGISTRY_PATH = "docs/connectors/windchill/platform-plugin-registry.example.json"
$env:PLATFORM_STORAGE_ROOT = "$env:TEMP\foundry-platform-smoke"
```

`GET /api/runtime/plugins` reports registry source and version, configured and
loaded plugin ids, runtime presets, and import/id diagnostics. Windchill and
Codebeamer registry examples remain under their connector documentation. The
source-neutral catalog may advertise common source types, but vendor adapters
become executable only through reviewed plugin/connector runtime activation.

The target plugin descriptor is:

```ts
interface PlatformPluginDescriptor {
  id: string;
  sourceSystem?: PlatformSourceSystem;
  capabilities: PlatformRuntimeCapabilityDescriptor[];
  services?: Partial<PlatformRuntimeServices>;
  routes?: PlatformRouteContribution[];
  routeContext?: (runtime: PlatformRuntime) => unknown;
  assets?: PlatformPluginAssetContributions;
  ontology?: unknown;
  dataConnections?: unknown[];
  actions?: unknown[];
  functions?: unknown[];
  workshopApps?: unknown[];
  marketplaceProducts?: unknown[];
  businessCapabilities?: unknown[];
}
```

This descriptor is intentionally broader than the current implementation. It is the target architecture.

## Required Platform Services

The long-term platform baseline should include:

- `core.system`
- `core.ontology`
- `core.objects`
- `core.analysis`
- `core.data-connections`
- `core.actions`
- `core.logic`
- `core.foundry-config`
- `core.workshop`
- `core.code`
- `core.memory`
- `core.marketplace`
- `core.assistant`
- `write.proposals`
- `write.dry-runs`
- `write.executions`

`core.objects` is now part of the platform kernel as an optional capability-backed service with generic `/api/objects`, `/api/objects/providers`, `/api/object-sets`, and `/api/object-links` routes. The current implementation provides Object/ObjectSet query, saved ObjectSet, object provider manifest, and one-hop link traversal contracts with source-neutral/Windchill record adapters, plus a PostgreSQL-backed provider/object/link/ObjectSet index when persistence is configured. Object contracts are owned by `#shared/objects` rather than the runtime facade. Source materializers remain authoritative; the persisted index is the platform control-plane bridge toward security, object history, graph traversal depth controls, and ontology-bound application state.
ObjectSets now have two levels: transient query materialization through `/api/object-sets/query` and named saved ObjectSets through `/api/object-sets/save` plus `/api/object-sets/saved`. Saved ObjectSets store owner, source query, materialized object ids, membership version, provider/source-instance/sync lineage, `lineageVersion`, and optional security policy id as control-plane metadata. Saved ObjectSet responses can carry an access decision, list/get/save enforce principal-aware `read` and `write`, action/scenario/write target validation enforces `use`, `GET /api/object-sets/policies` exposes built-in/observed/custom policy descriptors, and `POST /api/object-sets/policies` persists custom descriptors as `object-set-policy` control-plane records. Policy descriptors now carry `draft` / `active` / `retired` status; only active policies can grant access, so a draft or retired custom policy cannot silently protect or expose a saved ObjectSet. Request principal parsing is centralized in `PlatformIdentityService` and uses the shared `PlatformPrincipal` contract from `#shared/identity`; `/api/runtime/identity` and `/api/runtime/principal` expose identity-provider mode, production readiness, signed session-token configuration, accepted request-context headers, and normalized principal diagnostics. `PLATFORM_IDENTITY_SESSION_SECRET` enables `platform_hmac_v1` verification from bearer/header/cookie credentials, and `PLATFORM_REQUIRE_VERIFIED_IDENTITY=true` disables unverified header/query fallback for protected paths. Future security work should connect that boundary to external login/OIDC/user-directory infrastructure and add external policy review workflows.
`core.analysis` is the backend contract for analysis workspaces. It owns `/api/analysis`, reads the active ontology, materializes saved backend ObjectSets through `core.objects`, and returns object, relationship, and scenario metrics through `#shared/analysis`. Frontend Analysis may filter and present those metrics, but object-set membership, relationship density inputs, and scenario/object binding must come from the backend workspace contract rather than browser-only calculations.
Workshop object variables must bind to saved backend ObjectSets, not just local object type ids. `apps/foundry-web/src/features/workshop/Workshop.tsx` creates saved ObjectSets through `/api/object-sets/save`, caches drafts under the platform `platform-workshop-draft-v1` storage key with legacy fallback, and the backend publish route validates `savedObjectSetId`, ontology object types, action widget bindings, required toolboxes, and ontology tool references through `workshop_publish_validation.ts` before publishing. The shared `#shared/workshop` validation result is returned on success or 422 failure so the frontend can show concrete publish blockers. Published Workshop apps are exposed through `/api/workshop/apps` as producer-specific read models, then normalized into the global `core.applications` registry at `/api/apps` with object types, actions, saved ObjectSets, widget counts, validation status, explicit asset references, and detail links. Scenario runs and Action validation now follow the same target model when a request carries `savedObjectSetId`, using backend target validators to verify existence and ontology object-type compatibility before execution or governance validation.
Object record materialization must go through platform object provider definitions and link resolvers. Source plugins may still provide dataset-backed providers, but service adapters should not hand-build object ids, display names, sources, and link maps inline. Provider manifests expose provider id, object type, data source, mode, primary key, display field, declared link resolvers, Data Connection source id, source-instance id, sync ids, provider version, and plugin id through `PlatformObjectService.providers()`. This keeps ObjectSet/query behavior aligned with ontology primary keys, display fields, data sources, source lineage, and future live/tool-backed resolvers.
Object providers, records, and links must validate against the active ontology registry. `PlatformObjectService.validateOntology(...)` is wired into runtime business capability validation so object providers cannot silently drift from declared object types, primary/display fields, link types, or ontology data sources. The detailed review is captured in `docs/ontology-object-kernel-review.md`.
The ontology registry must be exposed through a platform provider boundary. Source plugins may still build registry definitions from source-specific data and tools, but runtime metadata, ontology routes, AI design, and scenario execution should consume a `PlatformOntologyRegistryProvider` instead of rebuilding source registries independently.
Foundry Config ontology drafts must pass platform promotion validation before review or publish. `apps/api/src/platform_ontology_promotion_validation.ts` projects `ontology_object_type` and `ontology` drafts onto the active ontology registry, validates object types, links, data sources, query patterns, primary/display fields, and generated data-source references, and records the promotion result in draft validation. `apps/api/src/platform_ontology_overlays.ts` then loads published ontology overlays from Foundry Config persistence into the active runtime registry, appending overlay file status, validation diagnostics, review metadata, and version suffixes to the registry response. Publishing an ontology draft refreshes the provider cache, so approved overlays become runtime ontology input instead of only versioned control-plane snapshots.
Reviewed ontology overlays are now portable control-plane artifacts. `GET /api/foundry-config/ontology-overlays/export` returns a versioned `foundry_config_ontology_overlay_bundle` of published ontology drafts, plus stable SHA-256 promotion metadata and an HMAC signature when `PLATFORM_PROMOTION_SIGNING_SECRET` or the platform approval secret is configured. `POST /api/foundry-config/ontology-overlays/preview` validates an incoming bundle against the target runtime ontology, verifies the artifact digest/signature metadata, and reports added, updated, and unchanged object types, links, data sources, and query patterns without writing storage. `POST /api/foundry-config/ontology-overlays/approve` persists a signed promotion approval record with the verified artifact, reviewer, notes, promoted ids, diff summary, optional expiration, optional change-ticket policy, optional source/target/environment binding, and optional approver/importer separation policy. `GET /api/foundry-config/ontology-overlays/approvals` exposes persisted approval history for operator review. `POST /api/foundry-config/ontology-overlays/import` can then require that approval record before upserting draft/published records and refreshing the active overlay provider, and it enforces the persisted policy when the import request supplies matching policy context. `PLATFORM_REQUIRE_FOUNDRY_CONFIG_APPROVAL_POLICY=true` turns those optional fields into production defaults: approval required, change ticket required, expiration required, source/target/environment binding required, and approver/importer separation required. Foundry web's Governance console consumes those backend APIs for export, bundle loading, signed preview, approval history, and guarded import; it does not compute promotion diffs in the browser. This keeps local, test, and production ontology promotion on the same reviewed Foundry Config records instead of hand-edited backend config files.
Foundry Config internals are split by owner while keeping the public service API stable. `foundry_config_types.ts` owns the public contracts, `foundry_config_draft_store.ts` owns draft and published-record persistence, `foundry_config_workspace.ts` owns the latest published workspace pointer, `foundry_config_overlay_approvals.ts` owns approval persistence and import approval resolution, `foundry_config_audit.ts` owns audit persistence, and `foundry_config_overlay_artifacts.ts` owns canonical JSON, bundle digesting, HMAC signature metadata, and artifact evaluation. The main `foundry_config.ts` file should stay focused on lifecycle and overlay orchestration.
Action registry validation is also platform-owned. `apps/api/src/platform_action_registry_validation.ts` validates action ids, ontology bindings, affected/effect object types, required toolboxes, executor state, authorization policy, and governance configuration against the active ontology and tool registry. Source plugins can still contribute source-specific action definitions and allowlists, but runtime business capability validation and `GET /api/action-types/registry-validation` must use the platform action validator so write behavior cannot drift from the ontology graph.
The default `foundry-platform` runtime now uses `apps/api/src/presets/platform_core_runtime_services.ts` as its source-neutral service bundle. That core bundle enables the Foundry control-plane services needed by the frontend shell: Foundry Config, Marketplace, Code, Memory, Workshop, Applications, Assistant, Agent Studio, and Analysis. `platform-demo` is a thin wrapper over the same core bundle with those control-plane services disabled, so it still proves the shell does not require them unless the active runtime declares them. `foundry-platform` must not import the demo service wrapper.
Those control-plane services are storage-isolated by runtime namespace, so installing a Windchill marketplace product or saving a Windchill Workshop draft does not appear inside the source-neutral `foundry-platform` workspace.
Agent Studio is a platform control-plane service, not a Windchill feature. `core.agents` owns `/api/agents`, `/api/agents/apps`, `/api/agents/:agentId/draft`, `/api/agents/:agentId/publish`, and `/api/agents/:agentId/test-run`. The service persists agent drafts and lifecycle events through `PlatformPersistenceService` under the active runtime namespace when PostgreSQL is configured, with only an in-memory source-neutral seed as local fallback. Frontend Agent Studio may own interaction state and layout, but registry rows, draft state, publish status, published app asset references, and test-run audit must come from this backend contract. Object-set application variables must bind saved backend ObjectSets; storing only an object type id is a draft warning and a publish/test-run error. Agent routes receive `core.objects` so saved ObjectSet existence and object-type compatibility are validated through the same ontology target model used by Workshop, Scenario runs, and governed Actions. Published agents are normalized into `/api/apps` with ontology object type, saved ObjectSet, and tool references.

`core.applications` is the platform application registry. It owns `/api/apps` and normalizes producer-specific published app read models from Workshop and Agent Studio into the shared `#shared/applications` contract. Builders still own their draft and publish lifecycles; the shell, Inspector, and business-capability mapping consume the global registry so app assets can be reasoned about without knowing which builder produced them.
Application producers must enter the registry through a `PlatformApplicationProducerAdapter` with `producer`, `capabilityId`, `route`, `list`, and `get`. `/api/apps` may aggregate producer summaries, but `/api/apps/:applicationId` must call the owning producer detail API and return `PlatformApplicationDetail`, including explicit `dependencies`, `versionHistory`, and `producerDetailRoute`. The registry detail model is the source-neutral application asset contract; frontend modules must not reconstruct asset references, dependencies, or producer compatibility rules in the browser.
Foundry web loads `/api/apps` at the Shell data layer when `core.applications` is available. Home and Inspector selection use only `platformApplication`; `workshopPublishedApp` and `agentPublishedApp` are producer-local implementation details and must not be frontend selection types. Selections are upgraded through `/api/apps/:applicationId`, and Inspector consumes `PlatformApplicationDetail.dependencies`, `versionHistory`, and `producerDetailRoute` directly, so published apps become global platform assets rather than Workshop-only or Agent-Studio-only local history rows.

`core.asset-graph` owns the platform asset ontology kernel. `/api/assets/graph` is the platform-wide asset graph read model, `/api/assets/schema` exposes the node-kind, edge-kind, and visibility-mode ontology registry, `/api/assets/graph/validate` validates graph instances against that registry, `/api/assets/graph/query` filters live or latest-persisted graph snapshots, `/api/assets/graph/lineage` expands upstream dependencies and downstream dependents from a node, `/api/assets/graph/impact` summarizes change impact for an asset, and `/api/assets/graph/snapshots/latest` exposes the persisted latest snapshot envelope. The builder aggregates runtime capabilities, business capabilities, frontend sections, scenarios, ontology object/link/data-source/query-pattern registries, action types, toolboxes/tools, Data Connection sources/source instances/source health records/syncs/sync snapshots/agents/webhooks, object providers, saved ObjectSets, and platform applications into `PlatformAssetGraphResponse` from `#shared/asset-graph`. `object_provider` is a first-class asset kind sourced from `objects.providers`, and saved ObjectSets connect upstream to object providers, ontology data sources, Data Connection sources, source instances, and syncs. `apps/api/src/platform_asset_ontology.ts` defines `PlatformAssetKindDescriptor`, `PlatformAssetEdgeKindDescriptor`, allowed edge constraints, graph validation, query semantics, lineage traversal, impact scoring, and the backend visibility projection for `full`, `internal`, and `public` graph views. `upstream` follows directed edges to dependencies; `downstream` follows reverse edges to dependent consumers and is the default for impact analysis. When PostgreSQL persistence is configured, the route materializes each complete graph into `platform_asset_graph_snapshots`, `platform_asset_nodes`, `platform_asset_edges`, and `platform_asset_graph_latest` under the active runtime namespace, then applies visibility projection at API response time and reports both persistence and visibility state in response provenance. Frontend modules may render or filter the returned projection, but asset kind semantics, edge constraints, validation, persisted snapshot selection, visibility filtering, lineage traversal, impact scoring, and cross-registry dependency inference belong to the backend asset ontology kernel.
Governed writes are split into separate proposal, dry-run, and execution services. `/api/proposals` remains the compatibility API surface, but runtime capabilities must be `write.proposals`, `write.dry-runs`, and `write.executions` so approval flow, simulation, and real writes can evolve independently.
`core.system` must remain a platform health/discovery surface only: health, summary, search, diagnostics, and platform-level sessions. Source/domain-specific APIs such as BOM, largest-document views, CAPA/QMS workflows, or connector-owned document operations must live behind generic object/action/content services or active plugin routes, not on `PlatformSystemService`.
CAPA/QMS is not a platform runtime service. If a future product needs generic Quality as a first-class domain, it should be introduced as a domain plugin with its own capability descriptor and service boundary. Until then, Windchill quality intake and QMS simulation stay in the Windchill plugin while `/api/quality/*` remains only a plugin-contributed compatibility path.
The root SDK must follow the same boundary. `packages/sdk/src/index.ts` owns the source-neutral `PlatformClient`; Windchill routes, CAPA/QMS helpers, enterprise quality profiles, and plugin compatibility methods belong in `packages/sdk/src/presets/windchill.ts` and are exported through `@foundry-platform/sdk/windchill`. Architecture checks reject reintroducing source/domain SDK helpers into the root client.

## Windchill Target State

Windchill code should move from:

```text
apps/api/src/presets/windchill_*.ts
```

to:

```text
apps/api/src/plugins/windchill/
  index.ts
  manifest.ts
  runtime.ts
  services.ts
  routes.ts
  assets.ts
  business_capabilities.ts
  env.ts
  marketplace.ts
  memory_seed.ts
  tool_result_preview.ts
  ontology.ts
  data_connections.ts
  actions.ts
  functions.ts
  scenarios.ts
  marketplace.ts
  writeback/
  quality/
```

After that, the implementation can move into a package such as:

```text
packages/plugins/windchill
```

The Windchill runtime implementation now lives under `plugins/windchill/`: runtime preset, source routes, service assembly, asset catalog, business capabilities, environment aliases, marketplace seed, memory seeds, tool-result previews, action types, data connections, AI design, and scenario runs. Quality modules live under `plugins/windchill/quality/`; writeback governance modules live under `plugins/windchill/writeback/`. Legacy `presets/windchill_*.ts` compatibility re-exports must not be recreated; Windchill code and imports belong in the plugin capsule.

Windchill business capability metadata must derive shared object, link, data-source, toolbox, tool, action, scenario, marketplace, and frontend-section references from `capability_blueprints.ts`. Marketplace product content must derive from the same capability blueprints, with product-only overrides limited to packaging extras such as code templates or preview-only source extensions. Business capability files may own business wording and readiness notes, but they should not duplicate the platform asset graph that also feeds marketplace and scenario surfaces.

Data Connection is a platform kernel with connector contributions. The current platform split is: `apps/api/src/data_connection/connectors/registry.ts` for connector adapter indexing, `connectors/registry_builder.ts` for registry composition, `connectors/registry_materialization_service.ts` for cached scoped registry loading, `config.ts` for reviewed overlay loading/validation, `lineage.ts` for SourceInstance and SyncSnapshot projection, `health.ts` for source-scoped health record projection, `credentials/source_credentials.ts` for source-scoped platform secret refs and credential rotation, `operations.ts` plus `connectors/operation_executor.ts` for source/agent/webhook/config operation audit records, `runs.ts` plus `connectors/sync_executor.ts` for sync-run/sync-snapshot audit records, `sync/schedules.ts` plus `storage/sync_schedule_store.ts` for persisted sync schedule list/upsert/drain, `paths.ts` for storage paths, `source_type_catalog.ts` for generic connector source types, `connectors/service.ts` for connector-backed `DataConnectionService` composition, `connectors/snapshots.ts` plus `source_snapshot_resolution.ts` for connector snapshot normalization and fallback, and `connectors/service_client_adapter.ts` for service-hosted heavy connector runtimes. Foundry web consumes recurring sync state through `shared/dataConnectionClient.ts` and `panels/SyncPlanner.tsx`: it may display backend-owned schedules, request upserts, and trigger explicit due drains, but it must not run sync timers or compute authoritative due queues in the browser. Foundry web consumes source credential state through the same client boundary and Source Live controller: it may display required/configured/rotation status and submit a new credential value to the rotate endpoint, but it must not persist or echo secret material in browser read models. Generic outbound webhook operations are backend-owned: connector catalogs may contribute an execution policy, the API validates JSON payloads and local rate limits, records `webhookDispatch` audit metadata, performs dry-run validation by default, and only sends live HTTP when both the policy and request explicitly opt in. Heavy vendor code belongs behind `apps/connectors` service boundaries and plugin descriptors such as `apps/api/src/plugins/<vendor>_connector.ts` should only register manifests and thin service dispatch adapters.

Saved Data Connection project sources are scoped registry projections. `resources/project_source_resources.ts` maps built-in source type ids back to canonical connector source ids, virtualizes the selected connector source plus its syncs, agents, and webhooks under the project resource id, and preserves connector-contributed webhook execution policies for scoped operations. The authenticated regression path is `npm run foundry:data-connection:smoke:isolated`, which saves REST/S3 sources in a project context before exercising schedule drain, credential rotation, and webhook dry-run audit persistence.

SourceInstance, SourceHealthRecord, SourceCredentialRecord, DataConnectionOperationRecord, SyncSnapshot, and SyncSchedule are now platform primitives. `DataConnectionSource` remains the registry definition; `DataConnectionSourceInstance` is the runtime/configured instance with credential boundary, health, ontology data-source bindings, and capability references. `DataConnectionSourceCredentialRecord` is the public credential control-plane view with required/configured/missing/rotation state and platform secret refs only; rotated secret values go through `PlatformSecretStore` with purpose `data_connection_credential` and must never be returned in registry, source-instance, operation, sync, or browser state. `DataConnectionSourceHealthRecord` is the source-scoped health observation with stable id, configured state, diagnostics, evidence provenance, source-instance binding, and ontology data-source bindings. `DataConnectionOperationRecord` is the backend-owned operation observation for source tests, agent checks, webhook tests, and registry validation, persisted as `area: data-connection`, `recordType: operation`; webhook records may include `webhookDispatch` with dry-run/live mode, method, payload byte count, schema validation state, idempotency key, status code, and local rate-limit window metadata, but never secret material. `DataConnectionSyncRunRecord` remains the run/audit event; `DataConnectionSyncSnapshot` is the durable materialized snapshot with source-instance id, schema digest, content digest, provider version, cursor, tools, blockers, and ontology data-source bindings. `DataConnectionSyncScheduleRecord` is the persisted recurring-run plan with project/resource scope, interval, next-run time, last-run evidence, object refs, and diagnostics. Sync-run creation must persist both run and snapshot records in one `writeBatch` transaction when PostgreSQL is configured; sync schedule writes persist under `area: data-connection`, `recordType: sync-schedule`, and drain due records through the same `runSyncs` path as manual runs. `/api/data-connection/source-instances`, `/api/data-connection/source-credentials`, `/api/data-connection/health-records`, `/api/data-connection/operations`, `/api/data-connection/snapshots`, and `/api/data-connection/sync-schedules` are the platform read models for these records.

Data Connection resources participate in the business capability graph. Capabilities may bind to source-kernel resources through `dataConnectionSources`, `dataConnectionSyncs`, `dataConnectionAgents`, and `dataConnectionWebhooks`; runtime validation checks those ids against the active Data Connection registry and checks source ontology data-source ids plus webhook action-type ids against the active ontology/action registries.

`PlatformPrincipal` is backend-owned through `#shared/identity`; frontend modules can pass principal context and read `/api/runtime/principal`, but they must not define principal semantics or authorization rules. Verified user context must flow through `core.identity` session credentials, not route-local header parsing.

Source schema, source preview, Data Connection operation records, SourceInstance, SourceHealthRecord, SyncSnapshot, ObjectProvider lineage, saved ObjectSet lineage, ObjectSet policy descriptors, Pipeline Builder graph/preview, Ontology object creation preview, Workflow Lineage, application read models, and platform asset ontology read models are backend-owned contracts. `DataConnectionSourceSchemaResponse` and `DataConnectionSourcePreviewResponse` expose source fields, masked rows, row counts, ontology mappings, and provenance through `/api/data-connection/sources/:sourceId/...`; connector-backed previews carry `connector_snapshot`, `snapshotId`, sync ids, ontology data-source ids, and `actionable: true` / `actionability: "actionable_snapshot"`, while unsupported sources fall back explicitly to `registry_fallback` with `actionable: false` / `actionability: "non_actionable_registry_fallback"`. `DataConnectionOperationResponse` exposes source-test, agent-check, webhook-test, and config-validation results through `/api/data-connection/operations`; the browser may render these records but must not fabricate success or validation status locally. Current connector snapshots cover seed export rows, live WRS coverage rows, platform runtime store inventory, public regulatory manifest rows, and derived relationship rows. `DataConnectionSourceInstancesResponse`, `DataConnectionSourceHealthRecordsResponse`, `DataConnectionOperationsResponse`, and `DataConnectionSyncSnapshotsResponse` expose the Data Connection runtime lineage through `/api/data-connection/source-instances`, `/api/data-connection/health-records`, `/api/data-connection/operations`, and `/api/data-connection/snapshots`. `PlatformObjectProviderRegistryResponse`, `PlatformObjectRecord`, `PlatformSavedObjectSetRecord`, and `PlatformObjectSetPolicyRegistryResponse` expose the object/materialization/security lineage through `#shared/objects`, `/api/objects/providers`, `/api/object-sets/saved`, and `/api/object-sets/policies`. `PipelineGraphResponse` exposes source, sync, output, and draft join graph nodes plus edges through `/api/pipeline/graph`, derived from the active Data Connection service. `PipelinePreviewResponse` exposes source, sync, output, and join previews through `/api/pipeline/preview`, derived from graph preview references and Data Connection previews and preserving preview actionability in provenance. `OntologyObjectTypeCreationPreviewResponse` exposes object type creation defaults, normalized ids/properties/dataset paths, submitter policies, and generated action ids through `/api/ontology/object-types/creation-preview`. `WorkshopBindingsResponse` exposes object-to-action and object-to-toolbox bindings through `/api/workshop/bindings`, derived from ontology object tools, action ontology bindings, and required toolbox declarations; Workshop publish validation uses the same platform services to block invalid saved ObjectSet, object type, action, required toolbox, and ontology tool references before publishing. `WorkshopPublishedAppsResponse` exposes producer-specific Workshop app summaries through `/api/workshop/apps`, while Agent Studio exposes published agent apps through `/api/agents/apps`. `PlatformApplicationsResponse` then aggregates those producers through `/api/apps`, including explicit `assetReferences` to ontology object types, saved ObjectSets, action types, and tools. `PlatformAssetGraphResponse`, `PlatformAssetGraphSchemaResponse`, `PlatformAssetGraphValidationResult`, `PlatformAssetGraphQueryResponse`, `PlatformAssetGraphLineageResponse`, and `PlatformAssetImpactResponse` aggregate, describe, validate, query, traverse, visibility-filter, and score impact over those same backend registries through `/api/assets/...`, giving the shell one source-neutral ontology of platform assets and dependencies. `WorkflowLineageResponse` exposes branch-scoped nodes, edges, resources, history, and provenance through `/api/workflow-lineage`, derived from runtime metadata, Data Connection, Foundry Config, and the same Workshop binding resolver for object/action/toolbox edge generation and visible action/toolbox node selection. Frontend modules may choose layout and interaction state, but they must not invent dataset columns, join columns, sample rows, source row counts, source instances, source health records, Data Connection operation results, sync snapshots, object provider lineage, ObjectSet lineage versions, ObjectSet policy rules, pipeline graph nodes, output aggregation, ontology object creation ids/defaults, lineage dependencies, branch resource status, object/action/toolbox bindings, publish validation, published app asset metadata, app-to-capability mappings, asset kind semantics, edge constraints, validation results, visibility policy results, persisted graph snapshot selection, asset lineage traversal, impact scoring, or cross-registry asset graph edges in the browser.

Connector catalog/read translation, synchronization, and mutation are separate
runtime responsibilities. `DataConnectionConnectorAdapter` owns connector
identity, catalog materialization, source snapshots, discovery, schema, and
preview translation. Synchronization is exposed only through
`adapter.sync.plan` / `adapter.sync.run` and remains orchestrated by the sync
executor; mutation is exposed only through `adapter.writeback.execute` and may
be invoked by the governed proposal/approval writeback service. Flat
`adapter.planSync`, `adapter.runSync`, or `adapter.writeBackRecords` members are
forbidden so a connector-service or Agent can implement an execution port
without absorbing platform scheduling, persistence, approval, or audit policy.

Pipeline output identity must be stable and materialization-backed. When a saved
project source projects an alias of a connector sync that also exists on the
canonical source, `/api/pipeline/graph` prefers the alias member with an active
mirror and suppresses the unmaterialized duplicate output. Graph preview
requests carry the selected sync id as the authoritative identity; display
targets remain labels and must not be the only lookup key. A graph output that
claims active mirror rows must therefore resolve through `/api/pipeline/preview`
as an actionable snapshot with the same row set.

Pipeline relational joins must execute their declared key and join-type
semantics over backend-owned input previews. `inner`, `left`, `right`, and
`full` joins resolve keys against column identity, preserve many-to-many
matches, and retain unmatched rows only for the sides selected by the join
type. An unresolved key is a failed preview, not a successful positional zip.
Join provenance must retain both input source ids and sync ids so downstream
processing remains traceable to the materialized connector snapshots. KNN is a
separate preview mode and must not be presented as relational key equality.

Pipeline deployment is a backend-owned execution boundary, not a workspace
status toggle. `/api/pipeline/deploy` must rebuild the scoped graph, resolve
every selected output and join, execute its backend preview request, reject
missing or non-actionable targets, and persist bounded materialized artifacts
with an execution id, rows, columns, and source/sync provenance before the
deployment can become `succeeded`. The browser may display `running` while the
request is in flight, but it must not use timers to synthesize build stages or
success. A deployment record without materialized artifacts is invalid.

`LogicFunctionRunRecord` is also a backend-owned execution contract. Logic runs must carry block-level execution records, input/output previews, durations, model token usage, run problems, and trace events. Foundry web may expand Debugger rows, switch between Problems and Trace, and render timeline bars, but it must consume `blocks`, `problems`, and `trace` from the Logic run record rather than inventing execution state after the run. Unsaved draft previews are non-persistent and come from `/api/logic/previews`; installed function runs persist through `apps/api/src/platform_logic_runs.ts` into PostgreSQL when configured, with runtime-scoped filesystem fallback, and are listed through `/api/logic/runs` or fetched directly through `/api/logic/runs/:runId`.

Windchill scenarios are also split by kernel responsibility. `ai_design.ts` is a thin design facade; `ai_design_memory.ts` owns runtime-scoped memory/count reads, `ai_design_policy.ts` owns design priorities and guardrails, `ai_design_layers.ts` owns design-layer readiness metrics, `scenario_catalog.ts` owns the AI scenario definitions and readiness gaps, `scenario_plan_profiles.ts` owns the reviewable executable step catalog, `scenario_ontology.ts` owns scenario-to-ontology bindings and validation, `scenario_plan.ts` owns input-template materialization, `scenario_runs.ts` owns execution and persistence, `scenario_run_report.ts` owns report summarization, and `scenario_run_ontology.ts` owns run-time ontology trace binding. The runner and design builder must not embed all scenario definitions, plan profiles, ontology bindings, design-layer metrics, storage scans, policy text, or reporting rules directly.
The AI design surface must validate that scenario definitions and executable plan profiles stay aligned. A scenario that appears in `/api/ai/design` without a plan profile is only a catalog entry, not an executable workflow; a plan profile without a scenario definition is an orphan and should be promoted or removed.
Scenario execution targets are validated in the platform route layer before plugin orchestration. `routes/ai.ts` loads the scenario, calls `scenario_run_target_validation.ts`, passes the normalized target into `PlatformAiService.runScenario`, and returns the validation result with the run response. Plugin runners should persist the supplied `executionTarget`; they should not independently invent a conflicting target model.
Action validation targets follow the same route-layer rule. `routes/actions.ts` loads the `ActionTypeDefinition`, calls `action_target_validation.ts`, passes the normalized target into `PlatformActionService.validate`, and returns/persists `targetValidation` with the response. Write proposal, dry-run, and execution services should consume this same target contract instead of accepting unrelated target strings.
Governed write proposal creation also validates saved targets in the route layer. `routes/governed_write.ts` receives `core.actions` and `core.objects`, validates `savedObjectSetId` through `action_target_validation.ts`, and passes the normalized target into `PlatformWriteProposalService.create`. With `PLATFORM_REQUIRE_SAVED_OBJECT_SET_TARGETS=true` or real writes enabled, ontology-bound write proposals must declare an operation and bind a saved ObjectSet before proposal creation; route-level errors include the active `targetPolicy` so diagnostics can explain whether enforcement came from explicit env or real-write mode. Windchill proposal, dry-run, and execution records preserve that contract; `saved_object_target_preview.ts` builds a bounded execution preview from saved ObjectSet records, and `write_target_resolution.ts` resolves WTDocument, WTPart, and BOM parent targets from that preview as the authoritative executable target. Operation-specific parameters remain a compatibility fallback for non-real-write proposal/dry-run paths, but real-write dry-run/execution blocks target-bearing operations when the resolved object target is not `execution_target`.

## Split Order

1. Move API routing to a capability route registry.
2. Add plugin descriptor contracts.
3. Create a source-neutral `foundry-platform` baseline runtime.
4. Move Windchill from preset code into `plugins/windchill`.
5. Stabilize `core.objects`, ObjectSet contracts, security, and traversal semantics.
6. Add governed write audit and outbox services behind the split proposal, dry-run, and execution contracts.
7. Enforce import boundaries with architecture checks.

## Enforcement Rules

The architecture checks should eventually enforce:

- platform core must not import source plugin implementations
- route handlers must receive services, not `appRoot`
- API router must use route registry entries
- source routes must be contributed by plugins
- plugin discovery must go through the platform plugin registry loader, not static source-plugin imports
- foundry-web must not import or reference source-specific concepts
- default runtime must be source-neutral
- default runtime should be `foundry-platform`
- metadata capability lists must be derived from the runtime capability registry
- `core.system` must not expose source/domain-specific methods or routes such as `/api/bom`, `/api/largest-documents`, BOM helpers, or connector document views
- platform runtime services and platform service capabilities must not expose CAPA/QMS as `PlatformQualityService`, `quality?:`, or `quality.capa`
- Workshop publish must validate saved backend ObjectSet bindings, ontology object types, action widget bindings, required toolboxes, and ontology tool references; frontend Workshop variables must create or reference `/api/object-sets/save` results, and published app history must consume `/api/apps?producer=workshop`
- Scenario run POST requests with `savedObjectSetId` must validate that saved ObjectSet through `core.objects` and persist the normalized `executionTarget`
- Action validation POST requests with `savedObjectSetId` must validate that saved ObjectSet through `core.objects` and persist `targetValidation` plus `executionTarget`
- Governed write proposal, dry-run, and execution contracts must preserve `targetValidation` plus `executionTarget`; proposal creation with `savedObjectSetId` must be validated against the declared ActionType, and Windchill write executors must resolve document/part targets from the validated target contract before consulting legacy operation parameters
- Analysis must consume `/api/analysis` and shared `#shared/analysis` workspace metrics; object metrics must reference backend saved ObjectSets, not only browser-derived ontology counts
- runtime-scoped core services must not read shared `.platform` or unscoped `.platform` state unless explicitly running a compatibility transition
- `apps/api/src/presets/windchill_*.ts` compatibility re-exports must not be recreated; Windchill imports should target plugin/runtime contracts directly
- Windchill plugin persistence must pass `WINDCHILL_RUNTIME_STORAGE`; unscoped platform storage helpers are blocked in plugin implementation files
