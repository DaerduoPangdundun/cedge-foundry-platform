# Marketplace Action Types implementation log — 2026-07-28

## Official scope

Official references:

- <https://www.palantir.com/docs/foundry/action-types/marketplace-action-types>
- <https://www.palantir.com/docs/foundry/object-link-types/marketplace-ontology-types>
- <https://www.palantir.com/docs/foundry/foundry-devops/create-products>
- <https://www.palantir.com/docs/foundry/marketplace/install-product>
- <https://www.palantir.com/docs/foundry/foundry-devops/input-presets>

The corresponding official modules are **Foundry DevOps products** and
**Foundry Marketplace installations**. Action Types are normally discovered
from a parent Workshop application through its dependency panel. Referenced
Ontology resources and other dependencies must be represented as product
outputs or installation inputs.

Official installation behavior:

1. DevOps derives product inputs from output dependencies.
2. The installer maps required inputs to resources in the target project and
   Ontology.
3. Dataset inputs support explicit column mapping.
4. Review must surface unresolved inputs or missing columns before the
   installation job starts.
5. Marketplace does not support Cipher, Geo time, Vector, streaming-backed, or
   datasource-free Object Types.
6. Action security and submission criteria must not contain fixed user
   identities; portable group references are supported.

## Completed implementation

- [x] Package complete immutable Action Type definitions rather than names.
- [x] Carry explicit dependencies for Object Types, Interfaces, Structs,
  Functions, Schedules, and Workshop modules.
- [x] Reject environment-specific Action bindings and fixed-user security
  references.
- [x] Package complete Object Type definitions and reject the documented
  unsupported Object Type features.
- [x] Use published Workshop applications as parents and discover their Action
  dependencies.
- [x] Store an authored product as a governed Foundry Config `workspace` draft.
- [x] Expose only published product drafts in the Marketplace catalog.
- [x] Resolve authoring Actions from the exact organization, space, and project
  scope, including published Foundry Config overlays.
- [x] Remove only registry scope metadata from portable package copies without
  mutating source definitions or weakening package validation.
- [x] Allow a target project to discover a product published from another
  project while keeping installation records target-project scoped.

## Authenticated end-to-end evidence

Source project:

- Project: `新加坡航运`
- Product ID: `sg-maritime-readiness-official`
- Product: `Singapore Maritime Readiness Official Package`
- Version: `1.0.0`
- Foundry Config product draft:
  `85949e1d-ad72-4dfc-a7d2-a1314cc654c7`
- Preview: 3 Action Types and 5 Object Types ready
- Lifecycle: validated, requested for review, and published

Target project:

- Project ID: `official-demo-project`
- Project name: `official demo project`
- Installation ID: `1385256b-4cfd-43de-98cf-94816aaa8159`
- Generated resources: 9 governed drafts
  - 5 `ontology_object_type`
  - 3 `action_type`
  - 1 `workspace` installation manifest
- The five Object Type resources were validated and published on 2026-07-28.
  The three Action Type resources and the installation manifest remain drafts;
  they were not included in the Object Type publication request.
- The original generated `PortCall` draft was rejected because it referenced
  five columns absent from the authoritative Pipeline source mapping. A
  corrected replacement draft was created by `user_admin`, validated, reviewed,
  and published without inventing target columns or weakening validation.
- Every Object Type publication waited for the preceding Object Index rebuild
  and compaction to become idle before the next publication started.
- Runtime plugin activation is `not_required`.
- Ontology Manager now exposes all five published Object Types in
  `official-demo-project`, reports zero pending Object Type drafts, and
  Marketplace separately tracks the remaining workspace manifest.

Generated Action Type drafts:

- `sg.maritime.propose_readiness_resolution`
- `sg.maritime.propose_reporting_point_watch`
- `sg.maritime.request_port_call_readiness_assessment`

Generated Object Type drafts:

- `ActionProposal` - published
- `AuditEvent` - published
- `DecisionOption` - published
- `MaritimeReportingPoint` - published
- `PortCall` - repaired replacement published; invalid generated draft rejected

## Legacy product migration still required

The current product preview reported **0 required inputs**, so installation
created drafts before validating target datasource compatibility. The imported
`PortCall` draft then failed closed because the target source mapping does not
contain:

- `rta`
- `pta`
- `etd`
- `destinationLocationId`
- `originLocationId`

This is useful governance behavior at draft publication time, but it occurs too
late compared with the official Marketplace flow. Official DevOps should expose
the source dataset as a required input, let the installer choose a target
resource and configure its column mappings, and block the installation job on
the Review page until all required columns resolve.

Do not fix this by copying source-project RIDs, inventing target columns,
removing mapped properties, or weakening Foundry Config validation.

The one-time publication repair does not update the already-published product
artifact. That product must be authored and published again so its immutable
content includes the typed datasource dependency introduced below.

## Datasource preflight implementation

1. [x] Add a typed datasource dependency configuration to
   `MarketplaceProductInput`.
2. [x] Derive datasource inputs and required property/column mappings during
   product authoring.
3. [x] Resolve installation options from the target-project Ontology registry.
4. [x] Add an installation preflight/review API that validates resource and column
   mappings before any installation or draft write.
5. [x] Rewrite packaged Object Type datasource identities and `sourceField`
   mappings only from installer-approved target bindings.
6. [x] Add API and UI tests for missing input, unknown target source, missing
   column, incompatible type, valid remapping, and zero partial writes.
7. [ ] Repeat the authenticated cross-project installation with a valid target
   datasource and confirm that all nine generated drafts validate.

Implementation details:

- Product authoring now infers one required `data_source` input for each
  packaged Object Type datasource and records the source mapping plus required
  property, physical column, type, and nullability evidence.
- `POST /api/marketplace/installations/preflight` resolves only against the
  authenticated target project's Ontology registry.
- Preflight blocks unavailable or non-ready datasources, absent or ambiguous
  source mappings, missing columns, missing physical type evidence, and
  incompatible physical types.
- Installation reruns preflight immediately before any installation-state or
  Foundry Config draft write. A blocked preflight therefore leaves both stores
  unchanged.
- Object Type drafts use the resolved target datasource IDs and approved column
  names. Source-project `sourceBlueprint` project/resource bindings are removed.
- The Marketplace UI now has a two-stage review/install flow and invalidates a
  previous review whenever an input changes.
- The 1,482-line Marketplace component was split into focused model, install
  review, product authoring, help, and Workshop selector modules. The main
  component is now 1,193 lines; every touched code file remains at or below
  1,200 lines.

## Verification state

- Focused Marketplace backend tests pass: 30 tests across product authoring,
  datasource preflight, installation persistence, and authenticated routes.
- Focused Marketplace frontend tests pass: 12 tests, including explicit typed
  datasource binding request construction and installation selection behavior.
- The shared package build passes.
- Full API typecheck passes. Web typecheck is currently blocked only by
  unrelated concurrent Code Repositories/Data Connection/Logic/i18n errors;
  it reports no Marketplace error after the shared package build.
- API health, readiness, and web entrypoint returned HTTP 200 after rebuild.
- The authenticated publication closeout returned HTTP 200 for object queries,
  showed five published Object Type drafts created and published by
  `user_admin`, zero active Object Index jobs, and zero `OTH`/`SEA` sentinel
  values in the governed `PortCall` location-link keys.
- The Action advanced checklist remains **34/40 complete (85%)**.
- Marketplace datasource input/remapping is implemented and covered by focused
  tests. Re-authoring the Singapore product and repeating the authenticated
  target-project install is the remaining live acceptance gate.

Live preflight evidence after the managed runtime restart:

- API health and readiness, the API web entrypoint, and the Vite web entrypoint
  returned HTTP 200.
- Authenticated as `admin` / `user_admin` (`Platform Admin`).
- The legacy product still reports 5 packaged Object Type datasources and zero
  typed inputs. Live preflight returns `blocked` with five
  `missing_data_source_dependency` issues.
- Chrome verification with the existing authenticated session shows the legacy
  Singapore product entering the datasource review step, rendering all five
  missing typed dependencies, and exposing no installation action while
  blocked. Only the review action remains available.
- Calling the installation endpoint returns HTTP 422. Target-project
  installation count stayed `1 -> 1` and Foundry Config draft count stayed
  `10 -> 10`, proving zero partial writes in the running system.
- `official-demo-project` currently exposes 5 ready datasources but zero source
  mappings. Only the source Singapore project exposes the required Singapore
  datasources/mappings. Therefore a valid cross-project install cannot be
  claimed until a governed target datasource and source mapping exist.
- The governed reporting-point recovery contract is already current: the
  Singapore Pipeline has a 10-row `MaritimeReportingPoint` artifact with 17
  typed physical columns and an official-source evidence file. This is
  sufficient evidence for a reviewed source mapping.
- The reviewed `maritime_reporting_points:MaritimeReportingPoint` mapping is
  now published. All 17 Object Type properties carry physical `sourceField`
  bindings, the mapping is `mapped`, and the Object Type now references only
  the deployed Pipeline datasource. The public webpage remains provenance
  evidence and is no longer misrepresented as a physical Object Type source.
- Publication included the required `move_all_edits` schema migration plan.
  Post-publication object query returns all 10 deployed Pipeline rows instead
  of the previous 3 fallback/sample records. A repeat dry-run reports
  `already_current`.
- The previous `ActionProposal` and `AuditEvent` source-contract gap has been
  addressed by publishing reviewed mappings to
  `platform.governed-write.proposals` and
  `platform.governed-write.audit-events`. Publication used draft
  `f49cf8ce-14c3-4660-85be-f558cae41c65` and version
  `foundry-config-2026-07-28T14-25-12-434Z`.
- Runtime activation remains unverified. The pre-restart process still exposed
  only the old mirror providers, and the managed restart subsequently stopped
  API/Web before the API compile failed on a stale Object Tile test fixture
  missing `objectSetGeneratedAt` and `refreshAfterSeconds`. No fallback runtime
  was started.
- The legacy published target Object Types still contain source-project
  datasource identities. The new preflight correctly prevents repeating that
  leakage; it does not silently reuse those identities as a fallback.

## Paused handoff and remaining Marketplace work

Marketplace implementation is intentionally paused. The typed dependency and
preflight code is complete, but the live acceptance gate is not.

Resume only after the governed-write runtime activation steps in the official
advanced log have passed:

1. Re-author and publish a new Singapore product version so its five packaged
   Object Type datasources are represented as typed installation inputs. The
   legacy `1.0.0` product must remain blocked rather than being silently
   upgraded or reinterpreted.
2. In `official-demo-project`, create reviewed target datasource and source
   mappings with compatible physical columns. Current evidence shows five ready
   datasources but zero source mappings; source-project bindings are not
   portable substitutes.
3. Run authenticated preflight and review every proposed datasource/column
   mapping before installation.
4. Install into the target project and prove all nine generated drafts validate:
   five Object Types, three Action Types, and one workspace manifest.
5. Recheck the zero-partial-write invariant for every blocked preflight or
   installation attempt.
