# Action types official advanced implementation log — 2026-07-28

## Decision

The basic Action workflow remains complete at the boundary recorded on
2026-07-25. Advanced Action work is now reopened and will proceed in the order
required by the official Palantir capability model. A configuration model,
authoring screen, or passing validator is not sufficient evidence of
completion: each capability must have a tenant-scoped execution path,
immutable audit evidence, fail-closed error handling, focused tests, and
authenticated runtime verification.

Official module:
<https://www.palantir.com/docs/foundry/action-types/overview>

Current advanced checklist: **34/40 complete (85%)**. M5 now has authenticated
source-review/publish and cross-project installation evidence. The installation
correctly remains governed rather than active: all nine generated resources are
pending review, and the imported `PortCall` draft is not publish-ready because
five source columns are absent in the target project.

## Paused implementation checkpoint

Advanced implementation was intentionally paused on 2026-07-28. The checklist
remains **34/40**; publishing a prerequisite contract is not counted as closing
an authenticated execution item.

Completed immediately before the pause:

- Published the reviewed, project-scoped system source contracts for
  `ActionProposal` and `AuditEvent`.
- Publication draft:
  `f49cf8ce-14c3-4660-85be-f558cae41c65`.
- Published version:
  `foundry-config-2026-07-28T14-25-12-434Z`.
- Each Object Type has one five-field mapping to its authoritative platform
  persistence projection:
  `platform.governed-write.proposals` and
  `platform.governed-write.audit-events`.
- The provider implementation requires organization, space, and project scope,
  rejects ambiguous mappings, caps audit pagination, and introduces no empty
  dataset, synthetic row, mirror fallback, or external write.

Not completed at the pause:

- The newly published contracts have **not** been proven active in a rebuilt
  runtime. Before restart, authenticated object queries returned HTTP 200 with
  zero rows, while the provider registry still exposed only the old
  `data-connection.mirror.ActionProposal` and
  `data-connection.mirror.AuditEvent` providers. That process was running the
  previous build, so this is not activation evidence.
- The managed restart stopped both host processes and then failed during the
  canonical API compile. `apps/api/src/routes/objects.test.ts` has an Object
  Tile provider fixture that does not yet supply the required
  `objectSetGeneratedAt` and `refreshAfterSeconds` fields.
- The development runtime is therefore currently incomplete: neither the API
  nor web process is running. No fallback process was started.

Official checklist items still open:

- **C4b — authoritative created-object identities:** complete authenticated
  end-to-end execution and verify canonical connector-returned identities.
- **I3c — Interface backing links:** authenticate create-link/delete-link
  against a live connector with mutable link-row identity; `datasetJoin`
  remains fail-closed.
- **S4b — nested Struct writes:** prove the implemented nested write against an
  authenticated live connector.
- **T4b — Schedule trigger:** configure the real project Schedule endpoint and
  mounted token, start one authenticated build, and retain its authoritative
  run RID before Ontology edits.
- **T5d — Object Explorer inline/bulk edit:** bind an eligible Action to a
  property Interaction and verify a real multi-object submission plus the
  duplicate-object rejection path.
- **B5 — branch-aware execution:** use one active indexed production branch,
  execute object-backed and Interface-backed Actions, and prove the branch
  changed while `main` did not.

The separately documented Marketplace live gate also remains open: publish
valid target source mappings, re-author the typed-input product, and validate
all nine cross-project installation drafts.

Required resume sequence:

1. Update only the stale Object Tile test fixture to the current provider
   contract.
2. Run the focused Object route/Object Tile tests and the full API compile.
3. Start the managed development runtime and verify API health, readiness, and
   the Vite entrypoint.
4. Authenticated in the Singapore project, verify the active Ontology mappings
   and confirm the provider registry contains the two
   `platform-governed-write` providers.
5. Query both Object Types. Zero rows are acceptable only when the provider is
   active and no scoped records exist; obtain non-empty proof from a legitimate
   governed proposal/audit lifecycle, not fabricated seed data.
6. Only then re-author the Singapore Marketplace product and continue the
   target-project installation acceptance gate.

## Baseline on 2026-07-28

- Focused Action frontend tests: 74 passed.
- Focused Action API tests: 169 passed.
- API health and web entrypoint returned HTTP 200.
- An unauthenticated Action registry request returned HTTP 401.
- The Ontology frontend standards gate still failed because
  `ActionTypeFormSectionsEditor.tsx` used one native button. This log starts by
  replacing that control with Blueprint; the whole Ontology gate may still
  report unrelated modules until their owners close them.
- Authenticated Action Overview, Logic/Form, and Observability verification
  has not been repeated on July 28 because the in-app browser was unavailable.

## Official delivery order

1. Function-backed Action production execution.
2. Authoritative created-object result identities.
3. Interface and Struct Action execution.
4. Trigger schedule build rules.
5. Inline edits and bulk submission.
6. Branch-aware Action execution.
7. Marketplace dependency packaging.

## Stage 1 — Function-backed Actions

Official references:

- <https://www.palantir.com/docs/foundry/action-types/function-actions-getting-started>
- <https://www.palantir.com/docs/foundry/action-types/function-actions-batched-execution>

### Existing foundation

- One Function rule can be modeled with a published Function ID, version,
  auto-upgrade flag, input mappings, provenance object types, and optional
  batched list-of-struct mappings.
- Registry validation rejects mixed Function and Ontology rules, unstable
  `0.y.z` auto-upgrades, duplicate batch field mappings, and unknown
  parameters.
- The Logic runtime can resolve and run a requested published Function version
  in tenant scope.

### Required production contract

- Resolve the immutable Function version or the governed compatible version
  range before execution.
- Build Function inputs only from the published Action parameter mappings.
- Execute with the proposal's verified actor, organization, and space.
- Require a structured Ontology edit plan result; a successful arbitrary
  Function output must never count as an Action write.
- Validate every edit against declared Function provenance and the Action's
  affected object types.
- Submit the validated plan through the existing proposal/outbox boundary with
  the outbox ID as the idempotency identity.
- Persist Function run ID, resolved version, edit-plan digest, mutation audit,
  blockers, and user-facing errors.
- Keep execution unavailable when the Function runtime or governed edit-plan
  applier is not attached.

### Stage 1 increments

- [x] F1: Define and test the Function Action input and Ontology edit-plan
  execution contract.
- [x] F2: Add a fail-closed governed Function Action executor adapter.
- [x] F3: Attach the adapter to the production runtime using the live Action
  registry and Logic service.
- [x] F4: Prove single-call execution, idempotency, provenance enforcement,
  version resolution, and user-facing failures.
- [x] F5: Enable batched execution only after F1–F4 are green. A governed
  `functionBatch` validates and default-expands every Action call before
  proposal creation, maps the complete batch into the configured
  list-of-struct Function input, invokes the Function exactly once, and applies
  its single immutable edit plan atomically through one outbox idempotency
  identity. A batched Function still receives a one-item list for a normal
  single Action call, and the official 10,000-call limit is enforced.

## Later stages

### Stage 2 — Authoritative created-object identities

Extend executor results with canonical created object references and retain
them in immutable outbox audit evidence before enabling create-object
attachments.

### Stage 2 increments

- [x] C1: Add typed authoritative created-object references to executor results
  and persist them with the immutable outbox execution result.
- [x] C2: Resolve create identities only from the governed Data Connection
  response. A completed create without every canonical `recordId` remains
  failed and retryable with the same outbox idempotency key.
- [x] C3: Link Function-created attachments from the immutable edit plan to
  canonical created-object identities; never retain the client-generated
  placeholder as the attachment target.
- [x] C4a: Add authoring and registry capability validation. A Data Connection
  create binding must declare the exact created object type, and create-object
  attachments remain invalid for every executor without authoritative-ID
  evidence.
- [ ] C4b: Complete authenticated end-to-end runtime verification before
  declaring Stage 2 closed.

### Stage 3 — Interface and Struct Actions

Resolve concrete interface implementations at submission time, enforce shared
properties and primary-key protection, and add first-class Struct parameter
and field mappings.

### Stage 3 increments

- [x] I1: Resolve every Interface effect against the current project Ontology
  at proposal submission and persist the concrete object, property, target,
  and link identities as immutable proposal evidence.
- [x] I2: Fail closed when an object type is not a current consistent
  implementation, an Action maps a non-shared property, a create omits the
  concrete primary key, an update changes that key, or a create-link does not
  resolve exactly one concrete link implementation. Delete-link resolution
  retains every matching concrete implementation.
- [x] I3a: Add a production executor for resolved Interface create, update, and
  delete operations. It re-resolves the current implementation and source
  mapping at execution time, requires `governed_writeback`, additionally
  requires `governed_delete` for deletes, preserves nested values, and accepts
  create identities only from the connector response.
- [x] I3b: Execute create-link and delete-link for Ontology Link Types with an
  authoritative `backingObject` mapping. Submission resolves and persists the
  backing schema; delete additionally resolves exactly one authorized backing
  object identity per concrete implementation. Execution requires
  `governed_link_writeback`, revalidates every mapping, uses stable per-link
  outbox identities, and records connector-returned canonical backing IDs.
- [ ] I3c: Authenticate the backing-link path against a live connector.
  Link Types represented only by a `datasetJoin` remain fail-closed because
  that mapping has no authoritative mutable link-row identity.
- [x] S1: Add `struct` as a first-class Action parameter with a governed
  Struct type, nested field schema, constraints, and explicit field mappings.
- [x] S2: Validate Struct definitions against project Ontology Value Types and
  require complete one-to-one, type-compatible mappings from one Struct
  parameter to one Struct property.
- [x] S3: Validate submitted Struct values field-by-field, reject unknown or
  missing fields, and enforce numeric, string, temporal, and geopoint
  constraints before proposal creation.
- [x] S4a: Add Struct authoring, form controls, complete field mapping, and
  executor tests proving that a complete nested value reaches the connector
  unchanged.
- [ ] S4b: Prove the same nested write against an authenticated live connector.

### Stage 4 — Trigger schedule build

Use a project-scoped schedule catalog, resolve schedule parameters, start the
build before Ontology edits, retain the schedule run RID, and expose it to
later rule mappings.

### Stage 4 increments

- [x] T1: Add a first-class schedule rule contract with a project schedule RID
  and explicit parameter mappings. Registry validation rejects unknown Action
  parameters, duplicate schedule parameters, run-RID self-references, mappings
  to non-string properties, and references to schedule rules that do not occur
  earlier in rule order.
- [x] T2: Execute schedule rules before Ontology writes with tenant, project,
  actor, and stable outbox idempotency scope. Revalidate the current project
  schedule and every required parameter immediately before triggering.
- [x] T3: Persist the authoritative schedule run RID on the immutable outbox
  and resolve only typed run-RID references in the executor payload before
  object mutation. The Action does not wait for build completion.
- [x] T4a: Add project Schedule Catalog routing and Action authoring controls.
  The UI selects only authenticated catalog entries and cannot save a free-form
  or unavailable schedule RID.
- [ ] T4b: Attach a real project build Schedule service and complete
  authenticated runtime/browser verification.
  - [x] Production provider and Foundry runtime attachment: HTTPS-only remote
    endpoint, mounted token-file rotation, exact tenant/project/actor catalog
    validation, project-only schedules, required parameter metadata, stable
    idempotency key, and authoritative schedule run RID evidence.
  - [ ] Configure a real endpoint/token and verify one authenticated build
    start followed immediately by the governed Ontology edits.

### Stage 5 — Inline edits

Official reference:

- <https://www.palantir.com/docs/foundry/action-types/inline-edits>

Add an eligibility validator and governed bulk proposal contract. Enforce
single-object/single-type writes, governed defaults, per-row submission
criteria, no side effects, duplicate-object conflict rejection, and one
multi-record connector submission.

### Stage 5 increments

- [x] T5a: Add a server-authoritative eligibility contract and authenticated
  project-scoped eligibility route. Exactly one object update rule is allowed;
  the object parameter must default to the current object; every other
  parameter must default from that object; changed properties must map from
  the corresponding parameter; additional effects and linked-object
  submission criteria fail closed.
- [x] T5b: Add a governed inline-edit batch proposal. Every row is resolved
  from the authorized Object Index, receives current-object/object-property
  defaults, and passes parameter validation, dropdown validation, and
  submission criteria before the single proposal is created. Duplicate row
  IDs, duplicate object IDs, unknown parameters, empty edits, and any failing
  row reject the whole batch.
- [x] T5c: Extend the current-storage Data Connection executor to send every
  prepared row in one `writeBackRecords` call with one outbox idempotency key.
  Per-object payload limits and optional expected revisions are retained.
- [ ] T5d: Bind eligible Action types to Object Explorer property Interaction
  configuration and complete authenticated browser/live-connector validation.
  The configuration and runtime code portion is complete: the property
  Interaction tab persists one eligible Action binding, Foundry Config rejects
  unknown, ineligible, cross-object, cross-property, and cross-project
  bindings, promotion retains the binding, and Object Explorer stages
  multi-property/multi-object edits for one Action into one governed
  `inlineEditBatch`. Authenticated browser and live-connector evidence remains
  required before this item can be checked.

### Stage 6 — Branching Action types

Official reference:

- <https://www.palantir.com/docs/foundry/action-types/branching-action-types>

Propagate an authoritative branch identity through reads, proposals, outboxes,
indexes, Function calls, and audits. Branch edits must not modify `main`;
webhooks, notifications, and external calls remain disabled unless explicitly
governed.

### Stage 6 increments

- [x] B1a: Resolve a requested non-main branch through an authenticated,
  tenant/project/actor-scoped Global Branching service contract and require
  every edited object type to be indexed before proposal creation.
- [x] B1b: Attach the contract to an authoritative production Global Branching
  provider. Do not substitute project file branches, Code branches, or a local
  fabricated catalog. The platform runtime now conditionally installs an
  HTTPS Global Branching resolver. It reads a rotatable bearer token only from
  a mounted file, sends explicit organization/space/project/actor scope, and
  accepts a branch only when the response proves the exact authorized scope,
  branch owner, active status, catalog revision, and indexed object types.
- [x] B2: Persist the authoritative branch context on proposals and outboxes
  and propagate its branch name through Function calls, direct object writes,
  Interface object writes, and every concrete Interface backing-link write.
- [x] B3: Enforce official branch side-effect defaults: suppress webhooks and
  notifications, fail external-call Functions, allow only explicit Action
  policy overrides, and support branch-owner notification rerouting.
- [x] B4: Make branch isolation a Data Connection boundary invariant.
  `branchName` now reaches the connector request and immutable writeback
  proposal audit; the service refuses dispatch unless the live source type
  advertises `governed_branch_writeback`.
- [ ] B5: Authenticate one active production branch, prove its edited object
  types are indexed, execute one object and one Interface-backed Action, and
  verify the branch changed while `main` remained unchanged.

### Stage 7 — Marketplace

Official reference:

- <https://www.palantir.com/docs/foundry/action-types/marketplace-action-types>

Package Action types only after the dependency graph can include referenced
Ontology types, Functions, schedules, and Workshop modules, and reject
unsupported or user-specific security dependencies.

### Stage 7 increments

- [x] M1: Replace name-only synthetic Action installation with a package that
  carries the full immutable `ActionTypeDefinition`. Installation preserves
  that definition and adds only the target project plus Marketplace lineage.
- [x] M2: Require an explicit dependency manifest for Ontology object types,
  Interfaces, Structs, Functions, schedules, and Workshop modules. Installation
  fails before writing state when a dependency used by the Action is absent.
- [x] M3: Reject Action packages with environment-specific project/resource
  bindings, static notification users, or submission criteria that compare the
  current user ID to a fixed user. Group-based authorization remains portable.
- [x] M4: Replace name-only Ontology object content with complete packaged type
  definitions. Reject Cipher, Geo time, Vector, streaming-datasource, and
  no-datasource object types before installation state is written.
- [x] M5: Add the Foundry DevOps product authoring/dependency-panel workflow,
  package Workshop applications as parents of their Actions, and verify one
  export/install/review cycle in an authenticated target project.
  - [x] The Marketplace authoring API and UI now list published Workshop
    applications in the current project, discover their referenced Actions,
    and allow the author to select the Action dependencies.
  - [x] Preview resolves complete Action and Ontology definitions from the
    active registries, records each Workshop application as the parent module,
    and fails closed for missing applications, unrelated Actions, missing
    registry resources, or unsupported Marketplace content.
  - [x] A validated product is stored as a persistent Foundry Config
    `workspace` review draft. Only published product drafts are merged into
    the Marketplace catalog and become installable.
  - [x] Run the remaining authenticated target-project proof: create the
    product draft from a real published Workshop application, validate/request
    review/publish it, install it into the target project, and inspect the
    generated Action/Object Type review drafts.
    - Source project `新加坡航运` published product
      `sg-maritime-readiness-official` version `1.0.0` from Foundry Config draft
      `85949e1d-ad72-4dfc-a7d2-a1314cc654c7`.
    - Target project `official-demo-project` installed it as installation
      `1385256b-4cfd-43de-98cf-94816aaa8159`.
    - The target received five `ontology_object_type` drafts, three
      `action_type` drafts, and one `workspace` manifest. All nine remain
      `pending_review`; no runtime plugin activation was required.
    - Four Object Type drafts, all three Action Type drafts, and the manifest
      validate. The `PortCall` draft fails closed because `rta`, `pta`, `etd`,
      `destinationLocationId`, and `originLocationId` are not present in the
      target source. This is retained as a real review finding, not rewritten
      into synthetic target data.

### Action write proposal service decomposition

- [x] Split the former 2,000-line `write_proposal_service.ts` by stable
  responsibility boundaries without changing its public import path:
  - `write_proposal_service.ts` — public contracts, proposal/approval
    lifecycle, and service composition (490 lines).
  - `write_proposal_execution.ts` — dry-run readiness, immutable outbox
    creation, drain/retry/revert orchestration, and execution responses
    (676 lines).
  - `write_proposal_repository.ts` — tenant-scoped visibility, cache rollback,
    persistence/projection writes, and claim-lease renewal (591 lines).
  - `write_proposal_executor_registry.ts` — fail-closed executor binding
    selection and duplicate-owner validation (61 lines).
- [x] Focused Action verification passes 43 tests across proposal lifecycle,
  payload commit, branch side effects, tenant isolation, persistence,
  concurrency, claim renewal, retry, and revert behavior.
- [x] Full API typecheck passes after rebuilding and synchronizing the shared
  package; the decomposed Action files introduce no type errors.

## Completion evidence

This section must be updated after every implementation increment. Do not mark
an item complete from source inspection alone.

- Code:
  - Added the shared `ActionFunctionOntologyEditPlan` version `1` contract for
    object and link edits with explicit object identities.
  - Added `logic_function_action_executor.ts`. It maps only published Action
    parameters, runs the configured Function version in explicit tenant scope,
    requires `outputs.ontologyEditPlan`, verifies Function provenance and
    Action affected object types, hashes the canonical plan, and submits it to
    a governed applier with the Action outbox ID as the idempotency identity.
  - Added a production Data Connection edit-plan applier and immutable executor
    router. The core runtime resolves the live Action registry, Logic service,
    Ontology source mapping, and tenant-scoped Data Connection service.
  - Added canonical created-object references to Action execution results.
    Function create writes accept only connector-returned `recordId` values;
    missing or mismatched identities fail closed after mutation submission and
    retain retry guidance through the outbox.
  - The Action payload committer now consumes the executed outbox. Attachments
    in immutable Function create edits bind only to the connector-authoritative
    object ID, replacing any client-generated placeholder target.
  - Extended the direct Data Connection create executor and authoring binding
    with the same canonical-ID contract. Registry validation now permits a
    create-object attachment only when its declared created object type matches
    the sole create effect.
  - Added submission-time Interface resolution against the authoritative,
    project-scoped Ontology registry. Interface references are replaced with
    authorized Object Index records and shared property mappings are translated
    to concrete properties before the proposal is persisted.
  - Added `interface_data_connection_writeback` and registered it in the core
    routed executor. It supports exactly one resolved Interface create, update,
    or delete effect; revalidates the implementation, mapping, field names,
    source readiness, tenant scope, and connector capabilities immediately
    before mutation; blocks primary-key changes; uses the outbox identity for
    idempotency; and records connector-authoritative create identities.
  - Extended the connector capability vocabulary with `governed_delete`.
    Interface deletes stay unavailable unless the selected current source
    advertises that capability.
  - Added governed backing-object link execution. Create-link submits the
    concrete endpoint IDs to the mapped backing-object fields and accepts only
    the connector-returned backing ID. Delete-link queries the authorized
    Object Index at submission, persists the exact backing identity, and
    deletes only that record. Multiple concrete delete-link implementations
    execute with stable per-link idempotency keys and immutable result audit.
  - Added a first-class Struct parameter contract. Registry validation derives
    Struct fields from Ontology `struct_fields` Value Type constraints and
    rejects partial, duplicate, non-Struct, or type-incompatible mappings.
    Proposal validation rejects unknown nested fields and invalid constrained
    values.
  - Added Struct parameter authoring, Value Type selection, derived field
    schemas, complete field-mapping controls, nested form preview inputs, and
    preservation of existing Struct parameters while rules are edited.
  - Added first-class schedule effects, project schedule catalog contracts,
    parameter mappings, schedule-run RID references, and immutable outbox
    schedule-run evidence. The execution pipeline starts every schedule effect
    in rule order before invoking the object executor, then substitutes only
    the matching typed RID reference into the approved dry-run payload.
  - Added `/api/action-schedules` as an authenticated project/tenant/principal
    scoped authoring catalog. The Rules UI loads this catalog, derives schedule
    parameter rows, and refuses free-form or unavailable schedule identities.
  - Added the official Inline edit eligibility model and
    `/api/action-types/:actionTypeId/inline-edit-eligibility`. It rejects
    multi-object/multi-effect actions, non-current-object defaults, property
    mappings that do not preserve the edited property's existing value,
    side effects, and linked-object criteria.
  - Added an immutable `inlineEditBatch` proposal contract. The governed route
    validates and default-expands every row against authorized current objects,
    applies submission criteria per row, rejects duplicate objects, and creates
    only one proposal after the entire batch succeeds.
  - Extended `data_connection_writeback` so a prepared inline batch becomes
    one multi-record governed writeback with one stable outbox idempotency key.
  - Added the property Interaction binding in Ontology Manager and preserved
    `inlineEditActionTypeId` through Foundry Config validation and Ontology
    promotion. Object Explorer now revalidates the configured Action against
    the live project Action registry, exposes only eligible bound cells,
    prevents one submission from combining different Action types, groups
    multiple property edits by object, and creates one governed inline-edit
    proposal for the staged batch.
  - Enabled the previously authoring-only Function batch contract. The server
    validates every item independently through defaults, parameter constraints,
    dropdowns, attachments/media, and submission criteria; rejects ambiguous
    top-level parameters, duplicate/blank item identities, invalid items, and
    batches above 10,000; then submits one list-of-struct input to one Function
    run and one atomic governed edit-plan application.
  - Added authoritative branch resolution before proposal creation and
    immutable proposal/outbox branch context. Direct Data Connection,
    Function-backed, Interface object, and Interface backing-link executors
    carry the exact branch name into their write boundary.
  - Added the production Global Branching HTTP provider and wired it into the
    Foundry platform runtime. Remote endpoints require HTTPS, redirects are
    rejected, credentials cannot appear in URLs or environment values, the
    bearer token is reread from its mounted file for rotation, responses are
    size bounded, and any tenant/project/actor/catalog mismatch fails closed.
    Both Compose manifests expose only endpoint, token-file path, and timeout
    configuration; they do not embed a token.
  - Added `governed_branch_writeback` as a first-class connector capability.
    The Data Connection writeback service rejects branch requests before
    connector dispatch when that capability is absent, forwards `branchName`
    when present, and persists it on the writeback proposal record.
  - Replaced Marketplace Action-name synthesis with full-definition packages.
    The installer derives required Action dependencies, rejects incomplete or
    user-bound packages before persisting installation state, and retains the
    original rules, risk, effects, and group authorization in the review draft.
  - Replaced Marketplace Ontology object-name synthesis with complete object
    type definitions and explicit datasource mode. The installer enforces the
    official unsupported property and datasource list before creating drafts.
  - Split the 2,677-line governed proposal implementation into explicit
    responsibility boundaries: the 1,757-line orchestration service, a
    286-line proposal builder, a 462-line outbox/side-effect pipeline, and a
    299-line lifecycle evidence module. The public service contract remains in
    `write_proposal_service.ts`; construction, side effects, and immutable
    shadow/outcome/review records no longer share one implementation unit.
  - Arbitrary successful Function output, provenance expansion, missing tenant
    scope, missing actor, mixed rules, unprepared or invalid Function batches,
    and missing production appliers remain fail-closed.
  - Replaced the Action Form section native button with Blueprint.
- Focused tests:
  - 186 Action API tests passed across 27 suites, including the production
    Function router/applier, canonical create identity, fail-closed missing-ID,
    and authoritative attachment-link tests.
  - The Interface resolver, Struct registry, governed request, and proposal
    persistence suites plus the production Interface executor passed 94 focused
    tests across five suites, including implementation/mapping drift,
    canonical create/link identity, capability-gated object/link delete,
    multi-implementation link deletion, nested Struct validation, and concrete
    proposal projection.
  - The three changed Action authoring model suites passed 20 focused frontend
    tests, including dynamic Interface binding and Struct schema/mapping
    persistence.
  - The schedule dispatcher, registry validator, write pipeline, and Action
    route suites passed 90 focused API tests. They cover project scope,
    parameter completeness, build-before-edit ordering, stable idempotency,
    run-RID substitution, immutable outbox evidence, and catalog authorization.
  - The two changed schedule/link authoring model suites passed 17 focused
    frontend tests.
  - Inline eligibility, batch preparation, Data Connection execution, Action
    routes, and governed proposal routes passed 52 focused tests across four
    suites. Coverage includes official defaults, per-row criteria, whole-batch
    rejection, duplicate objects, project eligibility routing, and a single
    multi-record connector request.
  - The T5d configuration/promotion/API verification passed 53 tests across
    three suites. The Object Explorer inline-edit model and Ontology property
    Interaction UI verification passed 18 tests across five resolved frontend
    test files. Coverage includes project-scoped eligibility, binding
    persistence, property-to-parameter resolution, multi-object row grouping,
    primitive input coercion, and different-Action rejection.
  - After the proposal-service split, 54 focused tests passed across the
    proposal service, branch contract, branch side effects, and Data Connection
    Action executor suites.
  - Function batch preparation, Function execution, Action registry,
    proposal/outbox, and governed-route verification passed 97 focused API
    tests across five suites. Coverage proves per-call validation, whole-batch
    rejection, the 10,000-call ceiling, one list-of-struct Function run, one
    atomic applier call, single-call compatibility, provenance checks, and
    outbox idempotency. The targeted Action authoring model command also passed
    22 tests across its two configured test targets.
  - Branch increment verification passed 21 governed-route tests, 24 Action
    branch/Interface/direct-executor tests, and the focused Data Connection
    connector-boundary test. Coverage includes missing capability rejection,
    object and backing-link branch propagation, and writeback audit retention.
  - The B1b production provider, branch contract, side-effect policy, and
    governed-route suites passed 30 focused tests. Provider coverage proves
    exact scope headers, token-file rotation, HTTPS enforcement, authoritative
    not-found handling, catalog response validation, and cross-actor rejection.
  - The T4b production Schedule provider, dispatcher, Action catalog route, and
    Global Branching regression suites passed 36 focused tests. Coverage proves
    exact scope headers, project-only catalog/get validation, mounted-token
    rotation, required parameter metadata, duplicate-parameter rejection,
    stable trigger idempotency, authoritative run-RID evidence, HTTPS
    enforcement, and fail-closed tenant/project/actor drift.
  - Marketplace Action/Ontology packaging, installation, and route verification
    passed 21 tests across three suites. The tests prove dependency
    completeness, specific-user and unsupported-object rejection, no partial
    installation write, definition preservation, project scoping, review
    state, and route authorization.
  - Marketplace frontend model tests passed 2/2 after the catalog UI was
    updated to render packaged object labels and Action titles instead of
    string-only content.
  - The M5 authoring resolver, package validator, and Marketplace route suites
    passed 11 focused tests. A service-level test proves that authoring creates
    a Foundry Config review draft and that only a published workspace product
    is returned by the catalog.
  - M5 was extended so authoring preview resolves the project-scoped Action
    registry with Foundry Config overlays instead of a static registry.
    Portable package copies remove registry scope metadata without mutating the
    source definitions, while package validators remain strict. Published
    product discovery is tenant-scoped so a target project can see a product
    published from another project; installation records remain target-project
    scoped. The focused authoring and Action service suites pass, and the full
    API typecheck passes.
  - Marketplace frontend verification passed 4 tests across 2 files, and the
    complete Foundry Web typecheck passed with the dependency-panel UI.
  - Shared package build/typecheck passed.
- Standards/type checks:
  - The Action-specific native-control standards violation is closed.
  - The full Ontology standards gate still reports unrelated auxiliary
    resource, object type, link type, Object View, and Object Type CSS issues.
  - Shared build passed and the Action change set passes `git diff --check`.
    Foundry Web typecheck passes. Shared build and full API typecheck pass after
    the Stage 6 branch propagation and Stage 7 packaging increments.
  - After M5, the shared build and Foundry Web typecheck passed. The full API
    typecheck at that checkpoint reported only concurrent `postgres_code.ts`
    branch-provider errors.
  - After F5, the shared build passes. Current full API typecheck is blocked by
    concurrent Code source-import contract changes, and current Foundry Web
    typecheck is blocked by the unrelated Interface implementation dialog
    reading `parameterConfiguration`. Filtered API output contains no Function
    batch, executor, proposal, governed-route, registry, or shared Action
    contract errors.
  - After the T5d code increment, the shared package build, full API typecheck,
    full Foundry Web typecheck, and production Foundry Web Vite build all pass.
  - After B1b, both Compose manifests pass `docker compose config --quiet`.
    The focused B1b suites pass. The current full API typecheck reports only
    concurrent Pipeline Python Function UDF type errors and no Action branch,
    provider, runtime-wiring, or shared contract errors.
  - After the T4b provider increment, the full workspace typecheck passes and
    both Compose manifests pass `docker compose config --quiet`.
- Runtime/API:
  - The core runtime now routes immutable `logic_function` bindings to the
    production Function executor and Data Connection edit-plan applier.
  - The core runtime also routes `interface_data_connection_writeback`
    bindings to the production Interface executor. Its dry-run preview is
    immutable and execution repeats all Ontology/source/capability checks to
    prevent approval-to-execution drift.
  - The core runtime accepts an explicit project Schedule service. Missing
    service, missing catalog access, non-project schedules, unknown parameters,
    and empty run RIDs all fail before object mutation.
  - The Foundry platform runtime now conditionally installs the production
    Schedule HTTP provider. It rereads a bearer token from a mounted file,
    rejects insecure remote endpoints and redirects, sends exact tenant,
    project, and actor scope, and accepts only matching project schedule
    catalogs and trigger receipts. Compose exposes endpoint, token-file path,
    and timeout configuration without embedding credentials.
  - One integration test proves approved proposal, Function dry-run, immutable
    outbox, and one live tenant-scoped governed write with stable outbox
    idempotency.
  - Interface production scope supports one create, update, delete,
    create-link, or delete-link effect. Delete-link may span every resolved
    concrete backing implementation with stable per-link idempotency.
    Dataset-join links, mixed-operation object rules, missing mappings, and
    non-governed sources remain unavailable.
- Authenticated browser:
  - Verified the authenticated Platform Admin workspace on July 28.
  - Opened Ontology Manager, the Action Type registry, and the Overview,
    Rules, and Observability tabs for `Create Windchill part proposal`.
  - The UI reports persisted proposal metrics only and explicitly avoids
    synthetic execution records.
  - The current Action reports that its execution source is unbound and that a
    project must be selected. Therefore canonical create-ID and attachment
    execution have not been represented as live-verified.
  - Reverified the authenticated Platform Admin session after the T5d code
    increment. Ontology Manager loaded 56 object types, 11 Action types, and
    two Functions. Object Explorer itself loaded the new production-compilable
    surface, but the selected project returned zero accessible object types.
    The available Windchill update Action still reports an unbound execution
    source. Therefore no eligible bound property or live connector exists in
    this authenticated scope, and T5d remains open rather than recording
    fabricated edit evidence.
  - Authenticated the complete M5 cycle on July 28. The source product preview
    reported three Actions and five Object Types ready, the Foundry Config
    product draft passed validation and review, and it was published as version
    `1.0.0`.
  - In target project `official demo project`, the Marketplace catalog exposed
    the newly published product and the install dialog previewed nine governed
    drafts. Installation created eight Ontology Manager edits plus one
    workspace manifest. The Marketplace installation list reports nine drafts
    and the product as installed, while the installation itself remains
    `installing` because all generated drafts are pending review.
  - PostgreSQL evidence confirms the exact installation ID and all generated
    draft IDs, kinds, target project, validation states, and pending-review
    activation state. The invalid `PortCall` source mapping remains visible and
    blocks publication instead of being silently accepted.
- Remaining blockers:
  - Complete authenticated runtime/browser verification of the live
    Function-backed Action path and canonical create attachment binding.
  - Authenticate Interface create-link/delete-link against a live source that
    explicitly advertises `governed_link_writeback`; keep `datasetJoin`
    implementations unavailable until they expose a mutable row identity.
  - Authenticate a real Interface create/update/delete and nested Struct write
    against a live governed connector.
  - Configure the production project Schedule endpoint and mounted token file,
    then authenticate one real schedule build start and its returned run RID.
    The provider, runtime attachment, execution order, catalog route, and
    authoring UI are implemented; live endpoint evidence remains outstanding.
  - Verify Function-backed batch execution through its distinct single-call
    production path in the authenticated runtime.
  - Verify the implemented Object Explorer property Interaction binding with
    one eligible multi-row edit plus one rejected duplicate-object batch
    against a live governed connector.
  - Configure the production Global Branching endpoint and mounted token file,
    then verify branch-only object plus Interface edits against an active
    indexed branch while proving `main` is unchanged.
  - Re-author the Singapore Marketplace product with the implemented typed
    datasource dependency/remapping contract. First publish governed target
    datasources and source mappings in `official-demo-project`; do not reuse
    source-project identities. Repeat authenticated preflight and installation,
    then confirm all nine generated drafts validate with zero partial writes.
