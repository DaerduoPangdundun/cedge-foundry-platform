# Ontology Manager redesign baseline

Date: 2026-07-17

## Decision

The Ontology Manager is a semantic control plane. It must not be a flat browser
over every schema, sync artifact, sample, snapshot, and runtime projection that
can be expressed using an object-shaped contract.

The manager now adopts three explicit layers:

1. **Ontology catalog** — canonical semantic definitions consumed by
   applications, actions, functions, object queries, and generated APIs.
2. **Modeling workspace** — unsaved and persisted drafts, review state,
   validation results, branch/proposal state, conflicts, and publication intent.
3. **Source mappings** — backing schemas, dataset versions, sync artifacts,
   field mappings, data quality evidence, and promotion candidates.

Source mappings can back a canonical object type. They are not object types by
default.

## Palantir reference points

This design follows the public Palantir Foundry model without copying its UI:

- An object type is the semantic representation of an entity; the object set is
  the collection of instances. These are separate concepts.
  <https://www.palantir.com/docs/foundry/ontologies/query-compute-usage>
- Creating an object type binds a unique semantic/API identity to an explicit
  backing datasource, property mappings, primary key, and title key.
  <https://www.palantir.com/docs/foundry/object-link-types/create-object-type/index.html>
- Data sources, datasets, object types, and general artifacts are distinct node
  kinds in lineage.
  <https://www.palantir.com/docs/foundry/data-lineage/elements-reference>
- Ontology resources have lifecycle metadata such as promoted, active,
  experimental, deprecated, and example, with consistency propagated to related
  resources.
  <https://www.palantir.com/docs/foundry/object-link-types/metadata-statuses>
- Ontology changes use a working state, history, branches, proposals, rebase,
  conflict resolution, review, and merge rather than mutating production
  definitions implicitly.
  <https://www.palantir.com/docs/foundry/ontology-manager/restore-changes>
  <https://www.palantir.com/docs/foundry/ontologies/branching-ontology>
- Ontology resources use project-based permissions. Protected resources must be
  changed on a branch and merged through a proposal; approval policies are
  evaluated per changed resource.
  <https://www.palantir.com/docs/foundry/object-permissioning/ontology-permissions>
  <https://www.palantir.com/docs/foundry/global-branching/core-concepts>
- True conflicts are not silently auto-merged. A reviewer must choose the main
  value, the working value, or a custom result before rebase can finish.
  <https://www.palantir.com/docs/foundry/ontologies/branching-ontology>
- Breaking schema changes require an explicit migration decision and block save
  until that decision is defined.
  <https://www.palantir.com/docs/foundry/object-edits/schema-migrations>
- Interfaces are abstract capability contracts and are not backed or instantiated
  like concrete object types.
  <https://www.palantir.com/docs/foundry/interfaces/interface-overview>

## Product information architecture

### Discover

The landing page answers four questions:

- What are the promoted and active semantic types in this project?
- What modeling changes are in progress?
- What source mappings require attention or promotion?
- What prevents this Ontology from being safely published or consumed?

Counts on this page must be counts of resources, not counts of fields inside a
change payload.

### Object types

The object type catalog contains one canonical visible definition per semantic
identity. A card represents a business concept, never a sync run or a dataset
sample. Its details expose:

- stable ID and unique API name;
- display name, plural name, description, icon, and group;
- lifecycle status and protection policy;
- primary key and title property;
- local/shared properties and implemented interfaces;
- backing datasource mappings;
- link types and actions;
- usage, history, security, and health.

### Source mappings

The source mapping catalog contains the physical and operational evidence that
was previously mixed into object types:

- connector and source instance;
- sync definition, run, snapshot, and artifact IDs;
- dataset/table/entity identity and schema digest;
- field-to-property mapping;
- row/sample counts and freshness;
- schema drift and data quality checks;
- target semantic object type, if mapped;
- promotion readiness and review status.

A source mapping can be remapped, refreshed, compared, or proposed for
promotion. It cannot silently create a production semantic type.

### Changes

The current Foundry Config draft workflow becomes the initial implementation of
an Ontology working state. The target lifecycle is:

```text
working change
  -> validate
  -> compare with base version
  -> resolve conflicts
  -> request review
  -> approve proposal
  -> publish/merge
  -> activate canonical read model
  -> index/reindex backing data
  -> record immutable history
```

Published definitions are immutable versions. Editing produces a new working
revision; it does not overwrite the active version in place.

### Health

Ontology health is separate from general platform governance. The minimum rules
are:

- duplicate semantic ID or API name;
- missing or invalid primary key and title property;
- missing properties or invalid property mappings;
- broken link endpoint, invalid cardinality, or incompatible interface contract;
- backing datasource missing, stale, inaccessible, or schema-incompatible;
- duplicate/non-deterministic primary-key evidence;
- schema drift awaiting mapping review;
- draft based on an outdated published version;
- protected resource changed outside a proposal;
- action/function/application usage that makes a breaking change unsafe;
- indexing failure or runtime registry divergence after publication.

Each issue requires severity, affected resource, evidence, first/last observed
time, ownership, remediation, and whether it blocks publication.

## Identity model

Semantic and physical identities must not share a namespace.

Canonical semantic identity:

```text
ontologyId / objectTypeId
ontologyId / linkTypeId
ontologyId / interfaceId
ontologyId / actionTypeId
```

Working identity:

```text
branchOrWorkspaceId / baseVersion / semanticResourceId / revision
```

Source mapping identity:

```text
projectId / sourceInstanceId / syncId / artifactId / schemaVersion
```

An object type can have many backing mappings over time. A source artifact can be
proposed as a mapping to an object type. Neither relation changes the identity of
the semantic resource.

## Canonical read-model invariant

Every catalog request must satisfy all of the following:

- one visible canonical definition per semantic ID;
- no source artifact is returned as a canonical object type;
- drafts are returned in a separate collection;
- source mappings are returned in a separate collection;
- links are evaluated against the canonical semantic set plus the current working
  state when explicitly requested;
- detail lookup and list lookup use the same precedence rules;
- collisions are returned as health issues instead of being silently rendered as
  duplicate rows.

## Current implementation cut

The backend now owns the canonical catalog contract:

```text
GET /api/ontology/catalog
  canonicalObjectTypes[]
  drafts[]
  sourceMappings[]
  healthIssues[]
  baseVersion
  workingVersion
```

`OntologyRegistryResponse.sourceMappings` is required, not an optional
compatibility field. Data Connection mirror projection emits only physical
datasource and `source_mapping` definitions; it does not emit object types or
query patterns. The generic mirrored-row provider remains a physical Dataset
Kernel read adapter and is not part of the semantic Ontology registry.

The frontend consumes `/api/ontology/catalog` directly. It has no classifier,
legacy fallback, or source-artifact-to-object-type conversion. Catalog and detail
views therefore share the backend's canonical precedence and health results.

Existing installations must reapply the database baseline before running this
version. The migration is intentionally destructive in local development: old
mirror-projected object types and query patterns are not read, translated, or
served by the runtime.

Ontology modeling changes now have an authoritative working-state contract:

```text
GET  /api/ontology/working-states?projectId=...
GET  /api/ontology/working-states/:workingStateId?projectId=...
GET  /api/ontology/working-states/:workingStateId/history?projectId=...
POST /api/ontology/working-states/:workingStateId/rebase?projectId=...
POST /api/ontology/working-states/:workingStateId/resolve-conflicts?projectId=...
POST /api/ontology/working-states/:workingStateId/resource-reviews?projectId=...
POST /api/ontology/working-states/:workingStateId/schema-migration-plan?projectId=...
```

The control plane now also exposes explicit source promotion, immutable semantic
versions, an active-version pointer, and persisted health observations:

```text
POST /api/ontology/source-mappings/:sourceMappingId/promotions?projectId=...
GET  /api/ontology/versions?projectId=...
GET  /api/ontology/versions/active?projectId=...
GET  /api/ontology/health?projectId=...
POST /api/ontology/health/evaluate?projectId=...
```

A promotion request must name a target object type and provide one-to-one field
mappings that cover the target primary key and display property. It verifies the
source schema digest, rejects unreviewed schema drift, and creates a project-
scoped Ontology working state. It never mutates the active registry directly.
The source mapping becomes active only when that working state passes normal
validation, distinct-reviewer approval, and publication.

Every successful Ontology or Action working-state publication now commits two
facts in the same Dataset Kernel transaction: the published projection and an
immutable `platform_ontology_versions` row. The new row points to its exact
parent version and includes a SHA-256 content hash, working-state revision,
affected resources, source-mapping IDs, and exact change set. An optimistic
parent mismatch fails closed. `platform_ontology_active_versions` is the sole
mutable singleton pointer and can only advance to an existing immutable version.

`platform_ontology_health_observations` stores durable issue identity, first and
last observation time, occurrence count, status, owner, remediation, evidence,
and active Ontology version. Re-evaluation resolves disappeared issues instead
of deleting history and preserves acknowledged or waived decisions. The engine
combines catalog validation with API identity collisions, source availability,
freshness, drift, field mapping, primary-key evidence, indexing failures,
working-state safety, and runtime-registry divergence.

Every ontology draft captures `baseVersion`, affected semantic resources, and
resource snapshots at creation. Validation, review, and publication compare that
base with the active registry. An unrelated version advance creates an explicit
`base_version_stale` conflict that can be safely rebased. A created, modified,
or deleted affected resource produces a blocking resource conflict with
field-level paths and cannot be automatically rebased.

Ontology publication now requires `in_review`; direct draft publication has been
removed. Every affected resource receives a project-permission policy snapshot.
Object types, action types, link types, interfaces, and shared properties are
protected by default. Action type drafts no longer bypass the Ontology working
state through a generic configuration publish path; their Action registry
version and resource snapshot participate in the same conflict and approval
checks. All governed resources require a distinct reviewer, authors cannot
self-approve, and one current rejection blocks the entire proposal. A later
decision from the same reviewer supersedes that review state without deleting
the earlier audit event.

Publication no longer treats the publishing actor as an approver. It recomputes
project permissioning, base-version conflicts, validation, and per-resource
approval checks immediately before the Dataset Kernel commit. The merge audit
records the policy snapshot and all resource review evidence.

The review UI reads the dedicated working-state API, shows transitions,
conflicts, protection policies, and approval progress, offers safe rebase only
for stale bases, supports per-resource approve/reject actions, and submits
changes for review instead of directly publishing them. Working-state history is
read from the append-only `platform_foundry_config_audit_events` table rather
than reconstructed from the mutable draft row.

Affected-resource conflicts are resolved atomically. Every conflicted resource
must have one explicit decision: use `main`, keep the working value, supply a
custom resource value, or decide every conflicted field independently. A
successful resolution rewrites the working payload, rebases its snapshots to
the current composite Ontology/Action registry version, invalidates validation
and prior reviews, and appends the full resolution evidence to immutable
history. Base-unavailable and stale-only conflicts cannot be disguised as merge
decisions; they must be recreated or use the dedicated safe-rebase operation.

Breaking object-schema changes are detected against the resource snapshot held
by the working state. The blocking set covers object-type deletion, input
datasource replacement, primary-key changes, property ID deletion/rename,
property type changes, and struct-field deletion/type changes. The platform does
not yet have a property-level user-edit impact ledger, so edit impact is
explicitly reported as `unknown` and evaluated fail-closed rather than assumed
safe.

Project working states resolve their base deterministically: an exact
project-scoped definition wins, otherwise the unscoped canonical definition is
inherited as the branch base. A definition from another project is never a
candidate. The snapshot keeps the working state's project identity even when
its value is inherited from main, so conflict and breaking-change detection
cannot silently disappear at the project boundary.

Each breaking change must have exactly one compatible migration instruction.
Drop instructions require a non-empty destructive-change justification; move
instructions require an existing target property or struct field; cast
instructions are limited to supported type pairs. The plan carries a
fingerprint of the detected changes and becomes stale if the schema changes.
Saving or replacing a plan invalidates validation and all proposal reviews,
returns the draft to `draft`, and appends the complete plan to immutable audit
history. Review and publication recompute the plan before proceeding.

Primary-key changes remain blocked because an online primary-key edit migration
is not supported. The modeler must revert the change or introduce a replacement
object type and perform an offline transition. The Review Changes dialog now has
a dedicated **Migrations** tab and exposes the recommended supported instruction
only as an explicit user action; it never silently accepts destructive loss.

## Persistence invariant

The local development database is intentionally force-migrated. There is no
legacy read path, translation table, or fallback activation behavior. Baseline
module `71_ontology_control_plane.sql` owns the three version/health tables,
tenant isolation policies, and row-level-security enforcement. A clean baseline
must report every manifest module matched before the runtime is considered
ready.

## Delivery sequence

1. Backend `OntologySourceMapping` and canonical catalog contracts. **Complete.**
2. Move mirror projections out of the object-type registry. **Complete.**
3. Remove frontend and runtime compatibility classification. **Complete.**
4. Force-reapply the database baseline and verify the live catalog. **Complete.**
5. Versioned working state and base-version conflict detection. **Complete.**
6. Proposal/review/approval UI. **Complete for submit, live conflicts, safe rebase, project permissioning, protected-resource policies, per-resource review, approval-gated publication, and immutable review/merge history.**
7. Explicit main/working/custom and field-level conflict resolution. **Complete.**
8. Breaking-change detection and mandatory schema migration plans. **Complete for supported object schema changes, fail-closed edit impact, exact instruction coverage, stale-plan detection, review invalidation, audit history, and Migrations UI.**
9. Source mapping editor and explicit promotion workflow. **Complete for target selection, explicit field/property mapping, primary-key and display-property coverage, drift/digest guards, project-scoped working-state creation, normal proposal approval, immutable version activation, and superseded mapping history.**
10. Full health engine with persisted observations and remediation ownership. **Complete for durable evaluations, issue lifecycle and occurrence tracking, active-version linkage, source/indexing/runtime/working-state checks, API routes, and Ontology Manager health UI.**

The remaining work is end-state audit and hardening, not compatibility design:
live browser verification, real publication-path version activation, performance
and bundle gates, and closure of any integration defect found by those checks.
