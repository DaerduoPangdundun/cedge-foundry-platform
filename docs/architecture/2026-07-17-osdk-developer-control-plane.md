# OSDK Developer Control Plane Architecture

Status: Accepted; backend v2 operations and multi-language distribution implemented and live-verified  
Date: 2026-07-17  
Scope: Backend control plane, SDK generation, artifact delivery, and runtime application restrictions. Developer Console UI is explicitly out of scope for this design pass.

## Decision

Foundry Platform will add a dedicated `core.developer-applications` capability. It owns developer application configuration, resource selection, authorization profiles, OSDK generation, immutable SDK versions, and artifact delivery.

This capability is separate from all existing application surfaces:

| Existing surface | Existing ownership | OSDK decision |
| --- | --- | --- |
| `core.applications` and `/api/apps` | Source-neutral directory of published runnable applications | Remains read-only aggregation. Creating an SDK does not publish an application. |
| Application Workbench | Custom application draft and publish lifecycle | Remains a custom application builder. It may consume an OSDK later, but it does not own SDK generation. |
| `@foundry-platform/sdk` | Source-neutral transport and platform API client | Remains the stable runtime dependency used by generated packages. |
| `core.developer-applications` | New control-plane capability | Owns application restrictions, schema snapshots, SDK versions, artifacts, and application credentials. |

The governing rule is:

> One immutable resource manifest drives both the generated SDK surface and the maximum runtime authority of that application version.

The generator must not expose resources absent from the manifest. Runtime authorization must not permit an application token to call resources absent from the same manifest.

This follows the Palantir model in which Developer Console combines an authorization client, selected Ontology resources, generated SDK versions, application-specific documentation, restrictions, and operational metadata. Relevant external references are [Developer Console overview](https://www.palantir.com/docs/foundry/developer-console/overview), [Create an application](https://www.palantir.com/docs/foundry/developer-console/create-application), and [Application restrictions](https://www.palantir.com/docs/foundry/developer-console/application-restrictions).

## Current platform evidence

The design builds on existing backend contracts instead of creating a second domain runtime:

- `packages/sdk/src/index.ts` already exposes an extensible `PlatformClient`; its protected `request` method is the transport seam for generated clients.
- `core.ontology` exposes project-scoped `OntologyRegistryResponse` with versioned object types, properties, links, and configuration metadata.
- `core.actions` exposes versioned Action types, parameters, ontology bindings, validation rules, authorization metadata, and governed proposal execution.
- `core.logic` exposes versioned Function definitions, typed inputs and outputs, ontology bindings, publication status, and run endpoints.
- `core.objects` exposes object queries, object record reads, saved ObjectSets, links, and project scope.
- The Platform Resource Kernel owns low-volume, project-scoped governed resources and immutable version history.
- Project resource files already support binary content, SHA-256 metadata, and blob references, so SDK artifacts do not need a new byte-storage table.

At design time, the gaps were the Developer Application aggregate, resource manifests, deterministic generation, immutable SDK versions, artifact delivery, application-scoped authorization, client lifecycle, governed distribution, live compatibility evidence, usage telemetry, and application-resource associations. Backend v2 closes these gaps for TypeScript and Python. The remaining product work is the visual Developer Console and standards-complete browser OAuth/consent flows.

## Implementation checkpoint

Implemented on 2026-07-17:

- Resource Kernel persistence for Developer Applications and immutable OSDK Versions;
- versioned lifecycle overlays for deprecation and revocation without mutating immutable packages;
- Resource Kernel authorization clients with one-time confidential secrets, rotation, revocation, and principal binding;
- Execution Kernel persistence for idempotent generation records;
- deterministic TypeScript `.tgz` generation from one immutable manifest;
- deterministic, standards-compliant Python `.whl` generation from the same manifest, including a functional stdlib HTTP client;
- one immutable SDK version with explicit npm and PyPI-style distribution artifacts and per-artifact integrity metadata;
- generated application documentation and a machine-readable resource catalog inside every package;
- authenticated internal package registry discovery and immutable artifact distribution;
- authenticated management, validation, generation, version, artifact, token, deprecation, and revocation routes;
- identity-bound, short-lived application context tokens;
- manifest enforcement in Objects query/read/traverse, Action validation/proposal, and Logic run routes;
- generic SDK transport for project-scoped Objects, Actions, proposals, Logic, primary credentials, and application tokens;
- startup convergence of built-in projects into the governed project catalog before project-scoped resources are accepted;
- parent-first Object Index snapshot publication under strict tenant foreign keys;
- a repeatable live smoke gate in `tools/quality/check_developer_application_sdk.mjs`.
- live compatibility audits persisted as Execution Kernel runs;
- authorized and denied application invocation telemetry, aggregated by operation and rejection reason;
- governed bindings from Developer Applications to Code repositories and hosted Workshop applications, persisted as versioned binding resources plus Resource Kernel relations.

The Developer Console UI remains deliberately unchanged. Backend v1 provides a Foundry-style confidential-client exchange rather than a standards-complete OAuth authorization server; browser authorization-code and consent flows remain a distinct future decision.

## Product model

### Developer application

A Developer Application is a project-scoped control-plane resource. It is not itself a published runnable application.

```ts
interface DeveloperApplication {
  applicationId: string;
  projectId: string;
  slug: string;
  displayName: string;
  description: string;
  applicationType: "client" | "backend_service";
  status: "draft" | "active" | "archived";
  revision: number;
  resourceSelection: DeveloperApplicationResourceSelection;
  authorizationProfile: DeveloperApplicationAuthorizationProfile;
  latestReadySdkVersion?: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}
```

The first implementation supports exactly one project-scoped Ontology registry per application. The current registry has no independent first-class `ontologyId`; therefore `{ projectId, scope: "project" }` is the Ontology boundary. Cross-project SDKs are rejected. If a first-class Ontology asset is introduced later, `ontologyId` can be added without changing the application or SDK version identity.

### Draft resource selection

```ts
interface DeveloperApplicationResourceSelection {
  scope: "project";
  objectTypeIds: string[];
  linkTypeIds: string[];
  actionTypeIds: string[];
  logicFunctionIds: string[];
  platformOperations: PlatformSdkOperationId[];
}
```

Selection is explicit and least-privilege:

- Identifiers are normalized, sorted, and unique.
- Every selected resource must exist and be visible in the application's project scope.
- Selecting an Action does not silently add its bound object types.
- Selecting a Logic Function does not silently add its object or Action bindings.
- Selecting a link requires both endpoint object types.
- Missing dependencies produce a `422` validation response listing the exact resources the caller must add.
- Platform operations use a closed server-owned identifier catalog, not arbitrary paths or HTTP verbs.

No implicit dependency expansion is allowed because it would silently expand application authority.

### Immutable SDK version

```ts
interface OsdkVersion {
  versionId: string;
  applicationId: string;
  projectId: string;
  packageName: string;
  semver: string;
  status: "ready" | "deprecated" | "revoked";
  generatorVersion: string;
  resourceManifest: OsdkResourceManifest;
  sourceVersions: {
    ontologyRegistryVersion: string;
    actionRegistryVersion: string;
    logicRegistryVersion: string;
  };
  snapshotSha256: string;
  artifact: OsdkArtifactReference;
  artifacts: OsdkPackageArtifact[];
  compatibility: OsdkCompatibilityReport;
  createdAt: string;
  createdBy: string;
}
```

A ready version is immutable. The same application and semantic version cannot be regenerated with different content. A duplicate request with the same build fingerprint is idempotent; a conflicting fingerprint returns `409`.

### Resource manifest and snapshot

`OsdkResourceManifest` contains:

- the explicit resource identifiers;
- canonical snapshots of the selected object, link, Action, and Function definitions;
- source registry versions;
- allowed platform operation identifiers;
- a canonical SHA-256 digest;
- generator version and generated package name.

The canonical snapshot is JSON with stable key ordering and sorted resource arrays. The digest is calculated over the canonical bytes, not over runtime object insertion order.

The snapshot has two purposes:

1. Reproduce and explain exactly what was generated.
2. Freeze the maximum application restriction used by runtime authorization.

Runtime queries still resolve live data. Snapshotting a schema does not snapshot object records.

## Component boundaries

```mermaid
flowchart LR
  DC["Developer Console or API client"] --> R["Developer Application routes"]
  R --> S["Developer Application service"]
  S --> V["Resource selection validator"]
  V --> O["Ontology registry"]
  V --> A["Action registry"]
  V --> L["Logic registry"]
  S --> K["Platform Resource Kernel"]
  S --> C["Authorization client lifecycle"]
  C --> SEC["Encrypted Secret Store"]
  S --> G["OSDK generation coordinator"]
  G --> PG["Pure OSDK generator package"]
  PG --> B["Project resource file or blob storage"]
  G --> REG["Internal OSDK registry"]
  C --> T["Application token service"]
  T --> E["Runtime application restriction enforcement"]
  E --> OBJ["Objects"]
  E --> ACT["Governed Actions"]
  E --> LOG["Logic Functions"]
```

### Shared contracts

New file: `packages/shared/src/developer_applications.ts`.

It owns request and response contracts, records, validation issues, resource manifests, generation records, SDK versions, artifact metadata, authorization client metadata, and application token metadata. API and generated package code import these contracts; the browser must not reconstruct them.

### Pure generator

New package: `packages/osdk-generator`.

The generator:

- accepts a validated immutable manifest and generator options;
- performs no HTTP, persistence, environment, or authorization calls;
- emits deterministic files plus deterministic `.tgz` and `.whl` artifacts;
- emits ESM JavaScript, TypeScript declarations, source TypeScript, `package.json`, `manifest.json`, and `README.md`;
- returns artifact bytes, file inventory, SHA-256, and diagnostics for both language ecosystems;
- depends on `#shared` types but not on `apps/api`.

The TypeScript output is named `@foundry-platform/osdk-<application-slug>` and depends on a compatible `@foundry-platform/sdk` version. The Python output is a PEP 427 wheel named `foundry-platform-osdk-<application-slug>` and contains a small standard-library transport so the governed client is installable without an unpublished external dependency. Both expose only the manifest-selected object, Action, and Function accessors and carry the platform identity plus application attenuation token on requests.

### Backend control-plane service

New directory: `apps/api/src/platform/developer-applications/`.

Recommended modules:

- `developer_application_service.ts`: aggregate lifecycle and optimistic concurrency;
- `developer_application_validation.ts`: scoped registry validation and dependency checks;
- `developer_application_persistence.ts`: Resource Kernel adapter;
- `osdk_generation_service.ts`: snapshot, fingerprint, generation, and artifact transaction;
- `osdk_compatibility.ts`: manifest diff and semantic-version rules;
- `application_token_service.ts`: application authorization clients and token binding;
- `application_restrictions.ts`: resource authorization decisions shared by runtime routes.

New runtime capability:

```text
id: core.developer-applications
service: developerApplications
routes: /api/developer-applications
```

### Existing generic SDK

`packages/sdk` remains source-neutral. It will receive only generic runtime capabilities required by every generated OSDK:

- typed object query and object record transport;
- Action validation and governed proposal transport;
- Logic Function run transport;
- token-provider support;
- application restriction error contracts.

No generated object name, business schema, application slug, or project-specific helper may enter the root client.

## Generated TypeScript surface

For a Coffee application, the generated package should expose a surface equivalent to:

```ts
const client = new CoffeeOperatingPictureClient({
  baseUrl,
  tokenProvider
});

const page = await client.objects.deliveryLog.query({
  filters: { status: "LATE" },
  limit: 50
});

const delivery = await client.objects.deliveryLog.get("delivery-123");

const validation = await client.actions.confirmDelivery.validate({
  deliveryId: delivery.objectId,
  receivedAt: new Date().toISOString()
});

const proposal = await client.actions.confirmDelivery.propose({
  deliveryId: delivery.objectId,
  receivedAt: new Date().toISOString()
});

const result = await client.functions.recalculateSupplierHealth.run({
  supplierId: "supplier-9"
});
```

Generated Actions do not expose an ungoverned direct-write method. `propose` enters the existing proposal, validation, approval, dry-run, and execution lifecycle. A future `apply` convenience method may orchestrate that lifecycle but may never bypass it.

The existing `WriteProposalRequest` contract must gain an explicit `actionTypeId` or widen `operation` to `ActionTypeOperation`. Generated code must not encode arbitrary Action ids into the legacy closed `WriteOperation` field.

### Type mapping

| Platform definition | Generated TypeScript |
| --- | --- |
| Ontology `string` | `string` |
| Ontology `number` | `number` |
| Ontology `boolean` | `boolean` |
| Ontology `datetime` | branded ISO string type |
| Ontology `enum` | literal string union |
| Ontology `vector` | `number[]` |
| Ontology `array` | element type when known, otherwise `unknown[]` |
| Ontology `object` | referenced generated object when resolvable, otherwise `Record<string, unknown>` |
| Action parameter | required or optional property using its declared type and enum values |
| Logic object/object_set | generated object reference or typed object-set input |
| Logic structured object | generated interface from `structFields` |

The generator emits diagnostics for every fallback to `unknown`; it never silently claims a stronger type than the registry supports.

## API contract

All management endpoints require a verified identity and project write access. Read endpoints require project read access. Tenant and project scope come from the verified session and project service, never from trusted caller headers.

### Application lifecycle

| Method | Route | Result |
| --- | --- | --- |
| `GET` | `/api/developer-applications?projectId=...` | Bounded project-scoped application list |
| `POST` | `/api/developer-applications` | Create draft application, `201` |
| `GET` | `/api/developer-applications/:applicationId?projectId=...` | Application detail |
| `PATCH` | `/api/developer-applications/:applicationId` | Metadata update with `expectedRevision` |
| `PUT` | `/api/developer-applications/:applicationId/resources` | Replace normalized draft resource selection with `expectedRevision` |
| `POST` | `/api/developer-applications/:applicationId/validate` | Validate current selection against live scoped registries |
| `POST` | `/api/developer-applications/:applicationId/archive` | Archive application; does not delete audit history |

`PUT .../resources` replaces the entire selection. Partial mutation would make validation, digesting, and concurrent edits ambiguous.

### Generation and versions

| Method | Route | Result |
| --- | --- | --- |
| `POST` | `/api/developer-applications/:applicationId/sdk-generations` | Validate, snapshot, and enqueue an idempotent generation, `202` |
| `GET` | `/api/developer-applications/:applicationId/sdk-generations/:generationId` | Generation status and diagnostics |
| `GET` | `/api/developer-applications/:applicationId/sdk-versions` | Bounded immutable version list |
| `GET` | `/api/developer-applications/:applicationId/sdk-versions/:semver` | Version, manifest, compatibility, and artifact metadata |
| `GET` | `/api/developer-applications/:applicationId/sdk-versions/:semver/artifact` | Authenticated `.tgz` download with digest and no-sniff headers |
| `GET` | `/api/developer-applications/:applicationId/sdk-versions/:semver/artifacts/:language` | Authenticated `typescript` or `python` artifact download |
| `POST` | `/api/developer-applications/:applicationId/sdk-versions/:semver/compatibility-audits` | Compare the immutable manifest with live registries and persist the result |
| `GET` | `/api/developer-applications/:applicationId/sdk-versions/:semver/compatibility-audits` | Bounded audit history |
| `POST` | `/api/developer-applications/:applicationId/sdk-versions/:semver/deprecate` | Mark version deprecated |
| `POST` | `/api/developer-applications/:applicationId/sdk-versions/:semver/revoke` | Revoke application-token use; artifact remains auditable |

Generation request:

```ts
interface OsdkGenerationRequest {
  semver: string;
  expectedApplicationRevision: number;
  idempotencyKey: string;
}
```

The API contract is asynchronous even if the first local adapter executes the pure generator inline. This preserves the API when generation later moves to a worker. Generation lifecycle belongs to the Execution Kernel as `platform.osdk.generation`; successful immutable version metadata belongs to the Resource Kernel.

### Authorization clients and tokens

| Method | Route | Result |
| --- | --- | --- |
| `POST` | `/api/developer-applications/:applicationId/authorization-clients` | Create delegated or service authorization client |
| `GET` | `/api/developer-applications/:applicationId/authorization-clients` | Client metadata only; never secret material |
| `POST` | `/api/developer-applications/:applicationId/tokens` | Issue a delegated app token; service-principal applications reject this shortcut |
| `POST` | `/api/developer-applications/:applicationId/authorization-clients/:clientId/tokens` | Exchange a bound service-account API key plus confidential client secret for a short-lived app token |
| `POST` | `/api/developer-applications/:applicationId/authorization-clients/:clientId/rotate` | Rotate one-time secret material; immediately invalidate the prior credential version and its tokens |
| `DELETE` | `/api/developer-applications/:applicationId/authorization-clients/:clientId` | Revoke the client and all application tokens bound to it |

### Operations and resource associations

| Method | Route | Result |
| --- | --- | --- |
| `GET` | `/api/developer-applications/:applicationId/usage` | Authorized/denied invocation totals, operation and reason dimensions, and bounded facts |
| `GET` | `/api/developer-applications/:applicationId/bindings` | Versioned Code repository and hosted-application associations |
| `POST` | `/api/developer-applications/:applicationId/bindings` | Validate and bind a project `code-repository` or `runtime-workshop` resource |
| `DELETE` | `/api/developer-applications/:applicationId/bindings/:bindingId` | Remove the relation while retaining binding history |

Human clients use delegated identity. Backend services use a service principal. Redirect URIs and CORS origins are stored as exact normalized allowlists. Client secrets are stored through the existing secret service and referenced by secret id; plaintext never enters the Developer Application resource body or list responses.

## Runtime authorization

Application authority is the intersection of:

```text
verified user or service-principal permissions
AND project and Ontology resource visibility
AND immutable application resource manifest
AND runtime operation requested by the client
```

An app token is a server-verifiable credential bound to:

- `applicationId`;
- `versionId` and manifest digest;
- actor or service principal;
- organization and space;
- expiry and token id;
- authorization mode.

The first production cut uses the app token as a **contextual attenuation token**, sent in `X-Foundry-Application-Token` alongside an independently verified platform session or service-account API key. It is not accepted as a replacement identity credential. This makes the intersection rule mechanically true: an application token can only remove authority from the verified principal. A future OAuth bearer integration may combine the two credentials at the transport layer, but it must preserve the same current-principal lookup and manifest checks.

Caller-provided `X-Application-Id` headers are not authorization evidence. They may be accepted only as diagnostics after a verified token has established the same application id.

Request enforcement order:

1. Resolve and verify the user or service identity.
2. Resolve tenant and project access.
3. If the credential carries application context, load the immutable SDK version and reject revoked, mismatched, or expired context.
4. Check the requested object type, link, Action, Function, or platform operation against the manifest.
5. Apply existing domain authorization, markings, Action validation, proposal, and approval rules.

Regular interactive platform sessions without application context retain the existing platform authorization path. Application-context requests receive an additional restriction; they never gain permission.

Shared enforcement functions must be called by Objects, Action validation, governed proposal creation/execution, and Logic run routes. Client-side hiding and generated typings are not security boundaries.

## Persistence and artifact storage

### Resource Kernel

Register governed kinds:

- `platform.developer-application`, schema version 1;
- `platform.osdk-version`, schema version 1;
- `platform.osdk-version-status`, schema version 1;
- `platform.application-authorization-client`, schema version 1.
- `platform.developer-application-binding`, schema version 1.

Use Resource Kernel relations:

- Developer Application `contains` SDK Version;
- SDK Version `includes` selected Ontology, Action, and Logic resource ids;
- Authorization Client `authorizes` Developer Application;
- hosted custom application `consumes` SDK Version when hosting is implemented.
- Developer Application `platform.binds-resource` binding entity for a Code repository or hosted Workshop application.

Application updates use Resource Kernel immutable version history and optimistic concurrency. OSDK package records use the kernel's `append_only` lifecycle and are create-only. Deprecation and revocation are stored in a separate `versioned` lifecycle record and overlaid on reads; lifecycle operations never rewrite package metadata, manifest digests, or artifact references.

### Artifact bytes

Store generated `.tgz` and `.whl` bytes in the existing governed Blob Store under the `osdk-artifacts` collection, with application, project, language, and manifest metadata. The Developer Application and immutable SDK Version remain Resource Kernel records; authenticated download routes recheck their project binding before reading a selected blob. Persist only opaque references in `OsdkVersion`:

```ts
interface OsdkArtifactReference {
  backend: "local-fs" | "s3" | "oss";
  blobRef: string;
  fileName: string;
  mimeType: "application/gzip" | "application/zip";
  sha256: string;
  bytes: number;
}
```

The download path rechecks application and project access before streaming bytes. It sets `Content-Disposition`, exact `Content-Length`, `X-Content-Type-Options: nosniff`, artifact SHA-256, and private no-store caching.

## Generation transaction and failure model

Generation performs these steps:

1. Load application at `expectedApplicationRevision`.
2. Validate project write access.
3. Read scoped Ontology, Action, and Logic registries once.
4. Validate all explicit ids and dependency closure without mutating selection.
5. Canonicalize the selected definitions and compute manifest digest.
6. Compute build fingerprint from application id, semver, manifest digest, generator version, and base SDK compatibility version.
7. Claim the idempotency key and generation execution.
8. Generate deterministic TypeScript and Python files and artifacts.
9. Store both artifact blobs and verify each stored SHA-256 and byte count.
10. Create immutable OSDK version resource and relations.
11. Mark generation succeeded and update `latestReadySdkVersion` using optimistic concurrency.

If artifact storage succeeds but version creation fails, compensation deletes or tombstones the unreferenced artifact. If version creation succeeds, later failures may not mutate it; recovery completes the generation record from the immutable version. Replaying a successful idempotency key returns the existing version.

Expected failures use structured problem codes, including:

- `application_revision_conflict` (`409`);
- `sdk_version_conflict` (`409`);
- `resource_not_found` (`422`);
- `resource_outside_project_scope` (`422`);
- `resource_dependency_missing` (`422`);
- `resource_not_authorized` (`403`);
- `registry_invalid` (`409`);
- `generation_failed` (`500` with persisted diagnostics);
- `artifact_integrity_failed` (`500`);
- `sdk_version_revoked` (`403`).

## Compatibility and version policy

Each generation compares its manifest with the latest ready version:

- removing a resource, property, enum value, Action parameter, or Function field is breaking;
- changing a type or requiredness incompatibly is breaking;
- adding an optional property or new resource is additive;
- documentation-only label or description changes are non-breaking;
- server policy becoming more restrictive is reported separately as an authorization change.

The first implementation reports the required semantic-version bump and rejects a requested version below it. It does not infer business compatibility from labels.

Ontology drift does not mutate an existing SDK. A compatibility audit is an immutable `platform.osdk.compatibility-audit` Execution Kernel run. It compares the packaged manifest with live registries, persists current and packaged source versions, validation issues, and the semantic diff, then classifies the result as `compatible`, `degraded`, or `incompatible`. Only explicit revocation prevents token use; deprecation is advisory.

## Observability and audit

Every management mutation, validation, generation, download, token issuance, credential rotation, deprecation, and revocation records:

- application and project ids;
- actor or service principal;
- SDK version and manifest digest where applicable;
- result and stable problem code;
- timestamp and correlation id;
- artifact digest for build and download events.

Metrics are keyed by application id and SDK version, never by package display name. Secrets, bearer tokens, and raw API keys are never logged.

Each verified application-token authorization attempt also persists a `platform.developer-application.invocation` run with an `authorized` or `denied` terminal status. Invalid opaque tokens cannot be attributed to an application and remain in perimeter security logs; once token claims are verified, all subsequent project, client, version, operation, and resource denials are attributed and queryable by stable reason code.

## Implementation sequence

### Slice 1: real generation control plane — complete

- Add shared contracts and runtime capability.
- Persist Developer Applications through the Resource Kernel.
- Implement project-scoped resource selection and validation.
- Implement deterministic TypeScript generator.
- Persist immutable versions and artifacts.
- Expose management, generation status, version, and download APIs.
- Add generic Objects, governed Action, and Logic transport to `@foundry-platform/sdk`.

Exit proof: an API-created Coffee application selects real registry resources, generates a reproducible package, downloads it, installs it in a fixture, typechecks a query/Action/Function example, and rejects an unselected resource during generation.

### Slice 2: application restriction enforcement — complete

- Add authorization client metadata and secret references.
- Add delegated session token exchange and service-principal binding.
- Attach verified application context to requests.
- Enforce manifests in Object, Action, proposal, execution, and Logic routes.
- Add revocation and authorization audit.

Exit proof: the same principal can call a resource interactively but receives `403` when using an app token whose manifest excludes it; selected resources remain subject to existing project and domain restrictions.

Exit proof passed live on 2026-07-17: the same workflow generated and downloaded an immutable package, exchanged a service-account API key plus confidential client secret, queried a selected object type, rejected an unselected type, invalidated tokens on client rotation/revocation, and rejected the token after SDK-version revocation.

### Slice 3: distribution and operations — complete

- Internal package registry publication in addition to direct download is implemented.
- Generated documentation and machine-readable resource catalogs are embedded in the immutable package.
- Compatibility audit APIs and persistent execution history are implemented; the visual dashboard remains UI work.
- Usage facts and application-level aggregation are implemented.
- Hosted-app and repository binding resources, relation lifecycle, and archive cleanup are implemented.
- Python wheel generation and governed internal-registry distribution use the same immutable manifest as TypeScript.

Live exit proof passed on 2026-07-17: the smoke gate generated both artifacts, downloaded each through direct and registry paths, imported the wheel with Python 3, executed a governed object query from the generated Python client, persisted a compatible audit, observed two authorized and four denied calls, and created/removed both binding kinds.

## Required verification gates

Implementation is not complete until all applicable evidence passes:

- shared, API, root, and SDK typechecks;
- generator golden tests proving byte-for-byte deterministic output;
- manifest validation and dependency tests;
- service tests for optimistic concurrency and immutable versions;
- route tests for authentication, project scope, status codes, artifact headers, and integrity;
- application-token intersection tests across Objects, Actions, proposals, executions, and Logic;
- generated package installation and TypeScript compile fixture;
- PostgreSQL Resource Kernel and artifact persistence integration tests;
- `npm run architecture:check` and `npm run architecture:check:test`;
- `npm run business-capabilities:check` after capability registration;
- live API smoke proof against the managed development runtime.

## Explicit non-decisions and deferred scope

- Developer Console visual work remains paused.
- SDK generation does not publish an entry into `/api/apps`.
- Creating a binding does not itself deploy a hosted application or create a repository; it governs the association to an existing project resource.
- Generated clients do not receive direct database, connector, or secret access.
- No client-provided header, package name, or generated TypeScript type is treated as an authorization boundary.
- No dedicated PostgreSQL table is introduced unless Resource Kernel or Execution Kernel measurements prove it necessary.
