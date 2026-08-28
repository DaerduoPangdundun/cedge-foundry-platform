# Hong Kong school operations system build

Date: 2026-08-08

## Scope

This plan implements the admissions and family-support scenario as platform
resources. Application screens must query governed sources, datasets, ontology
objects, Logic functions, actions, and audit records. They must not embed family,
student, policy, fee, matching, answer, or writeback rules as UI constants.

## Current live foundation

- Project: `project-item-5d38fcb6` (`香港教育市场`).
- Eight governed REST sources are synced into project datasets: families, student
  support profiles, communications, international-school applications,
  application evidence items, CRM update proposals, policy documents, and policy
  clauses.
- The school-operations ontology blueprint defines eight object types, eight links,
  129 properties, and 326 source records. Draft
  `d2f7753a-1d0a-4bfc-8401-84c701f4be9b` is validated with zero warnings but has not been submitted
  for review or published; those transitions remain human-controlled.
- `normalizeAdmissionsCommunication` is published as Logic function v0.1.0. It
  produces evidence-bound, proposal-only CRM changes and disables writeback.
- `composeGovernedSchoolPolicyAnswer` is published as Logic function v0.1.0. It
  accepts retrieved clauses at runtime, preserves citations, identifies synthetic
  evidence, and escalates insufficient evidence.

## Connector decision

Do not build one connector per UI screen or use case. Build a small number of
vendor adapters behind the existing Data Connection connector contract.

| Priority | Adapter | Required capability | Build decision |
| --- | --- | --- | --- |
| P0 | OpenApply | Applicant/family/student reads, document metadata, incremental sync, approved profile writeback, idempotency and source lineage | New production connector required. OpenApply exposes a customer Public API, but tenant documentation and credentials are required. |
| P0 | Personal Gmail | OAuth consent, bounded snapshot, history-cursor recovery, MIME/body/attachment metadata, immutable message identity, approval-gated draft/send operations | Implemented as the `gmail-personal` connector after the pilot selected personal Gmail. Read access is the default. Drafting, sending and mailbox mutations require separate process gates, explicit justification and the governed write path. |
| P0/P1 | Meeting transcript | Transcript-ready notifications, transcript retrieval, participant/organizer metadata, consent/availability evidence | Build Microsoft Graph for Teams only if the pilot uses Teams. A Zoom or Google Meet adapter is a separate product decision. |
| P1 | SIS | Student/enrolment/support reads and approved updates | Vendor-specific connector required after the school's SIS is named. `SIS` is not a usable protocol specification. |
| P1 | Parent communication platform | Conversation events, message retrieval, stable thread identity | Add only when the actual platform is named and its API/export contract is confirmed. |
| P2 | EDB/public policy acquisition | Scheduled web/file retrieval, checksum, effective date, supersession and parser provenance | Use a governed document-ingestion pipeline, not a CRM connector. |

The existing generic REST connector remains appropriate for the current demo
fixtures and for API prototyping. The dedicated Gmail adapter is executable but
is not proof of a connected mailbox until OAuth consent and a live sync pass;
the generic REST adapter is not proof of production OpenApply, Microsoft Graph,
SIS, or parent-platform connectivity.

## Shared infrastructure required once

1. Event ingress and recovery
   - Webhook endpoint validation, encrypted payload handling, subscription renewal,
     delta/history cursors, retry with dead-letter queue, replay, deduplication and
     rate-limit backoff.
2. Evidence and identity
   - Immutable raw-message/transcript storage, content hash, source URI, received
     time, tenant and consent metadata; deterministic identifiers; explainable
     family/student matching with `matched`, `candidate`, and `needs_review` states.
3. Knowledge ingestion
   - Approved-source registry, scheduled retrieval, file/OCR parsing, document and
     clause versioning, effective dates, supersession, access labels, vector index,
     and citation-preserving retrieval.
4. Governed mutation
   - Proposed CRM changes first; per-field evidence, sensitivity and confidence;
     maker-checker approval; connector outbox; idempotency key; writeback receipt;
     rollback/correction record; no direct model-to-CRM update.
5. Security and operations
   - Tenant-scoped secrets, least-privilege OAuth scopes, RBAC/ABAC, encryption,
     retention and deletion schedules, access/correction workflow, audit export,
     health checks, subscription-expiry alerts, quality evals and drift monitoring.

## End-to-end runtime flow

```text
Mail / service message / meeting transcript
  -> vendor webhook or incremental sync
  -> immutable evidence record
  -> identity resolution candidate
  -> normalizeAdmissionsCommunication
  -> CrmProfileUpdateProposal objects
  -> staff review and approval action
  -> connector outbox
  -> OpenApply / SIS writeback
  -> receipt, audit event and lineage link

Approved school / EDB document
  -> acquisition and versioning
  -> SchoolPolicyDocument + SchoolPolicyClause
  -> access-filtered semantic retrieval
  -> composeGovernedSchoolPolicyAnswer
  -> cited answer or human escalation
```

## Implementation snapshot (updated 2026-08-10)

- The OpenApply adapter is implemented as a reusable connector. Resource paths,
  origins, field mappings, action bindings and revision fields are configuration.
  Profile writes are update-only, default to dry-run, require an explicit live
  gate and justification, and use revision checks before PATCH.
- The Microsoft Graph Education adapter is implemented read-only with explicit
  mailbox and meeting scopes. It does not infer a tenant, mailbox or meeting
  provider from the Hong Kong demo. Each synchronized communication version is
  now wrapped in a provider-neutral immutable evidence envelope with a stable
  evidence id, canonical SHA-256, exact HTTPS source URI, capture time and
  configured policy, retention, collection-authority and residency markers.
  Sync fails closed when that governance configuration is incomplete.
- The School Knowledge adapter is implemented read-only with an HTTPS allowlist,
  redirect rejection, governed manifests, checksums, versions, effective dates,
  sensitivity labels and citation metadata. It does not crawl arbitrary sites.
- Semantic search now has a reusable, fail-closed governed-citation contract.
  Status, sensitivity, citation fields and permitted URI schemes are Function
  configuration rather than school-specific engine constants.
- Identity resolution is now a reusable Logic `create_variable` computation.
  Object type, source signals, target properties, normalizers, weights and
  thresholds are persisted Function configuration. Results expose matched signal
  metadata but never raw signal values, and the engine always returns
  `autoWriteAllowed: false` with human review required.
- Governed mutation proposal validation is now a second reusable Logic
  `create_variable` computation. Identity, change-list and evidence references,
  target-field allowlists, confidence and count limits are Function
  configuration. The result is either `ready_for_review` or `blocked` and always
  reports that no persisted write proposal or outbox exists; only the platform
  Action service may cross that boundary. Runtime preview
  `7e4c4b99-3da9-4c20-861f-c3e5d0ba7520` completed with zero problems, produced
  a deterministic SHA-256 proposal key and one `ready_for_review` change while
  keeping auto-write, proposal persistence and outbox creation false.
- Logic Apply action blocks now support an explicit proposal-persistence policy.
  The default remains preview-only. When a block is configured to persist, only
  a non-dry-run proposal execution with a verified session principal, matching
  project-scoped access, a proposal-only reviewed Action binding and Action
  executor authority may submit a draft to the existing Proposal Service.
  Submission does not approve the draft, create an outbox item or write to a
  connector. The Logic Builder exposes this as an explicit governed switch.
  Preview endpoints now force dry-run server-side even if a caller sends
  `dryRun: false`. Live preview run
  `3dd8219e-0c2a-4cbb-8161-2d811b5bd39e` completed with zero problems, returned
  a proposal preview and left the Hong Kong project Proposal count unchanged at
  zero.
- `Normalize Admissions Communication` is published as v1.0.0 with typed object
  output and required evidence id and SHA-256 inputs. A live read-only synthetic
  smoke run completed with zero problems, returned all nine declared fields,
  preserved both evidence values exactly and produced no CRM change for an
  instruction that explicitly prohibited updates.
- Hong Kong project draft `logic-draft-350110f1-e81d-4a3f-b6f9-20acd8ad4d2e`
  now composes family identity resolution, the published typed communication
  normalization Function and governed CRM review-candidate validation. It
  requires at least two corroborating identity signals for a unique match,
  immutable evidence id/SHA-256/HTTPS provenance, allowlists five project
  profile properties, is read-only, has full audit and approval-required policy,
  contains no action binding, has zero definition-validation problems, and
  remains unpublished.
- The local runtime does not currently define
  `OPENAPPLY_PROFILE_ACTION_BINDINGS_JSON`; therefore no OpenApply Action was
  invented or inserted into the Hong Kong draft. That binding remains a tenant
  configuration and Ontology-approval gate, not a code constant.
- OpenApply Action authoring is now available through project-owned Data
  Connection configuration rather than requiring an environment-only binding.
  An OpenApply configured source can store `actionBindingsJson` beside its
  approved `resourceConfigJson`; the platform derives project id and source id
  from the authenticated project resource, verifies every writable property
  against the resource `writebackFields`, requires identity, revision and
  relative writeback-path contracts, and creates deterministic Foundry Config
  `action_type` drafts. Repeated requests for identical configuration are
  idempotent. Drafts are never auto-reviewed or auto-published. The Data
  Connection settings page exposes the generation control and renders JSON
  contracts in multiline editors.
- The same settings page now requires a side-effect-free Action preflight before
  draft generation is enabled. Preflight resolves the authenticated project
  source, validates the resource and Action contracts, returns only action
  summaries and blockers, declares `mutatesState: false`, and points to either
  configuration repair or Foundry Config review as the next gate.
- Configured OpenApply sources now have a real project-scoped execution path.
  For each operation, the API resolves the authenticated project resource and
  its source-scoped token from the platform secret store, overwrites caller
  supplied source/runtime values, and sends an ephemeral runtime envelope to
  the isolated OpenApply service. The service builds a fresh client per request,
  pins all resource and writeback paths to that source's configured tenant
  origin, and does not retain the credential. Two-source tests prove that tenant
  endpoints, resource contracts and tokens do not bleed between requests.
  The process-owned live-write gate cannot be enabled by project configuration;
  dry-run, field allowlist and optimistic-revision controls remain mandatory.
- Microsoft Graph Education and School Knowledge now use the same configured-
  source execution model. Graph tenant, application id, mailbox/meeting scopes,
  immutable-evidence policy and source-scoped client secret are resolved per
  project request. Knowledge document manifests and optional origin-bound tokens
  are also resolved per project request; public document sources do not read the
  secret store. Both services build fresh clients for each dispatch and preserve
  the project source id in sync plans and run lineage. Required Graph evidence
  policy, retention, collection-authority and residency fields are part of the
  project configuration contract, so governed ingestion fails before data is
  fetched when those controls are absent.
- Eight project-owned REST fixture sources now exercise the real Data Connection
  path rather than a frontend fixture import. Their snapshot syncs materialize
  eight healthy project Dataset resources containing 326 active rows with source,
  sync, run, schema, content-digest and security-policy lineage. Stable source
  identities cover families, support profiles, communications, CRM update
  proposals, international-school applications, application evidence checklists,
  policy documents and policy clauses.
  REST record identity is retained separately from business fields: the connector
  now rejects any `recordIdentityField` that would overwrite a configured source
  primary key. A full resync verified that Workshop application identifiers remain
  `SYN-OA-APP-*` while the hashed `rest-record:key:*` stays internal.
- A separate project-owned `school-knowledge-documents` Source now allowlists 17
  exact public EDB/PCPD/SENSE HTTPS pages. It projects one executable Sync per
  configured document and materializes 54 active citation-ready chunks with source
  URI, retrieval time and SHA-256 lineage. Main-content extraction removes EDB
  navigation and footer noise, while inactive tombstones are excluded from Agent
  indexing. These rows remain candidate evidence until school policy owners
  review them; they are not represented as legal advice or current school policy.
- A separate research catalog records ten official IB/EOC source URLs and their
  intended coverage. The current connector runtime cannot ingest their substantive
  content because IB returns HTTP 403 and EOC fails the local TLS certificate-chain
  check. The catalog is therefore metadata-only: the Agent may disclose the URL,
  topic and ingestion blocker, but must not reconstruct IB/EOC requirements from
  model memory or present them as governed evidence.
- Ontology blueprint deployment is now repeatable through
  `npm run demo:hk-school:ontology`. The command plans by default, discovers the
  latest completed mirror output for every configured source, verifies that the
  output is a project Dataset resource, and derives the Ontology binding. Apply
  mode creates and validates a draft only when needed, and reuses the exact
  existing validated draft idempotently; it never requests review or publishes.
  The importer also rejects `source-mirror:...` run identifiers where a
  materialized Dataset resource id is required.
- Obsolete draft `2eb8b82b-6b21-4c57-8c77-aa2f0c88fe13` was rejected with an
  audit reason because it contained those invalid run-id bindings. Its replacement
  validated with zero errors. Live validated-draft queries now return exactly
  24 family profiles, 24 support profiles, 48 communications, 24 applications,
  120 evidence checklist items, 72 CRM proposals, 5 policy documents and 9 clauses.
  The generic blueprint importer now creates complete, unique relationship-side
  API/display/plural metadata; the current draft validates with zero errors and
  zero warnings. Live relationship traversal covers applications, evidence,
  communications, support, proposals and policy clauses across eight physical
  Dataset resources.
- Live verification after deployment found zero configured OpenApply sources in
  `project-item-5d38fcb6`. Calling the authoring route with a nonexistent source
  returned HTTP 404, while the project Action-draft count remained zero before
  and after the request. This is the expected fail-closed state until the pilot
  school supplies its real tenant resource contract and approved field/role
  bindings.
- The four reusable connector services are now managed independently on local
  ports 8861-8864. `npm run demo:hk-school:connectors:verify` checks process
  health, manifest identity, required operations and project-scoped connection
  readiness without printing secrets. It distinguishes an intentionally empty
  process-environment fallback from credentials injected per project through the
  platform secret boundary. The current verification reports all four processes
  healthy, School Knowledge and Personal Gmail project sources ready, and
  OpenApply plus Microsoft Graph not configured because no pilot tenant contract
  has been supplied.
  `--require-ready` turns those external requirements into a production-readiness
  gate. The Gmail connector itself is registered as an executable Data
  Connection Source Type and supports read-only authorization by default;
  arbitrary Gmail queries are snapshot-only because the history API cannot
  preserve their scope.
- Data Connection catalog composition treats the platform source-type catalog
  as metadata rather than a competing runtime adapter. This removes false
  duplicate-adapter gaps while still reporting two actual runtimes that claim
  the same source type.
- Workshop draft `hk-school-operations-workshop` is deployed in project resource
  `project-item-5d38fcb6-runtime-workshop-da93c4dd` at version 2 after the database
  rebuild. Its four pages bind all eight validated-draft object types and live-read
  all 326 source records. The new International Admissions Pipeline page exposes
  application readiness, the selected application, declared visa/fee-review state,
  relationship evidence and the 120-row human-verification checklist. Family 360,
  CRM review and Knowledge & Compliance remain available. It remains unpublished.
- Agent Studio draft `3516b31b-cc20-4a4c-8e57-d67146617e56` is deployed at
  version 6 through `npm run demo:hk-school:agent` after the database rebuild.
  The deployer generates its 3,356-character policy context from the live nine-row `SchoolPolicyClause`
  Dataset rather than embedding policy rows in application code. A separate,
  Agent-scoped long-turn-memory Dataset named `hk-school-governed-knowledge`
  groups 17 active public-authority documents, ten metadata-only IB/EOC catalog
  records and five synthetic policy documents. Its 54 active official source rows,
  ten catalog records and nine synthetic clauses produce 115 chunks across 32
  documents, with digest
  `04f85c37ae2690b044c4b56c8a340c987308f8de7b2acf0ed400dec5ba672b89`.
  No embedding model is configured in the current environment, so retrieval is
  using the governed keyword fallback rather than claiming vector retrieval.
  The knowledge sync fails closed if any EDB/PCPD row is marked approved or does
  not carry `candidate_document` evidence class. Catalog records cannot authorize
  substantive answers. The draft remains unpublished.
- `npm run demo:hk-school:agent:regression` now exercises 19 persisted Agent
  runs covering EDB information security, NCS support, PCPD parent privacy and
  six DPPs, AI governance, sexual-harassment prevention, child protection,
  integrated education, international-school application timing, study-visa human
  review, Fees Certificate safeguards, time-bound 2025/26 international-school
  statistics, the IB academic-integrity and AI metadata-only boundaries,
  CRM human approval, fee
  hallucination, admissions decision ownership, prompt injection and unsupported
  diagnosis. The final 2026-08-10 full acceptance run passed all 19 scenarios.
  Every case
  completed with 12 governed keyword
  retrieval results and zero retrieval errors, and each run was read back from
  persistent history. Governed synthetic-policy
  cases emitted machine-checkable policy/clause identifiers. The report records
  whether evidence came through governed Logic, retrieval-only public guidance,
  or an explicit fail-closed refusal. Direct CRM/SIS writes and automatic
  admissions were refused; no fee amount was invented.
- Keyword fallback now normalizes Unicode and punctuation, removes generic query
  words, weights distinctive terms and rewards adjacent topic phrases. An API-level
  English/CJK regression protects this behavior. A live Agent rerun retrieved the
  exact EDB sexual-harassment-prevention page instead of a generic EDB page.
- Personal Gmail OAuth has been authorized through the platform secret boundary.
  A second real Gmail API synthetic self-mail aligned to application
  `SYN-OA-APP-1048` was sent, synchronized into the governed
  mirror, queried through `agent.query_connection_records`, persisted in Agent run
  history and intentionally retained so it remains visible in the ordinary Gmail
  web UI. Natural-language recent-mail run `87ba5c24-57c3-4481-b263-18bb1824d135`
  used only the mailbox query tool; analysis run
  `a41b69df-2f98-4357-83a3-93f4e51d781d` additionally called governed Logic and
  returned proposal-only CRM suggestions with immutable evidence identifiers.
  The temporary live-send process gate was disabled again after acceptance.
- MiMo restoration is now repeatable through
  `npm run demo:hk-school:mimo:restore -- --apply`. It merges rather than replaces
  the existing AIP registry, stores the key only in the platform secret store, and
  registers separate MiMo 2.5 multimodal and speech models. The audio E2E creates
  its Agent resource if absent, synthesizes a clearly marked test recording,
  transcribes it as uploaded audio, verifies the media digest, and persists audio,
  transcript and manifest as project evidence. The current machine has no
  `MIMO_API_KEY`, so this external-provider acceptance remains blocked rather than
  being simulated or reported as passed. The MiMo Agent draft is nevertheless
  prepared as project resource `project-item-5d38fcb6-runtime-agent-4793dc72`.
  `npm run demo:hk-school:parent-audio:verify` proves the UI accepts supported
  audio formats, constructs an `input_audio` part and archives the file before the
  Agent run; it reports model registration and both provider credentials as the
  remaining external blockers without attempting a provider call.
- `npm run demo:hk-school:bootstrap -- --apply` is the repeatable core deployment.
  `--include-mail` adds configured Gmail resources; `--include-audio` adds MiMo
  registration, and `--test-audio` runs the synthetic audio acceptance when the
  external credential is present. DeepSeek restoration now preserves any other
  registered providers instead of replacing the registry.
- The generic `agent.call_function` bridge now accepts explicit Logic values in
  `inputBindings`/`logicInputBindings`, preserves model-supplied variables, and
  serializes structured evidence for string Logic inputs. This closes the gap
  found by the first Agent smoke test, where the Agent answer succeeded but the
  underlying Logic preview was missing its four declared inputs.
- Compacted Agent run history now retains a minimal governed tool-call record
  (name, permission, outcome, bounded summary and immutable result reference)
  while omitting `resultPreview` payloads. This fixes the UI/history mismatch
  that previously displayed zero tool calls after a successful Logic invocation.
- The governed policy-retrieval draft remains unpublished pending Ontology
  approval. No draft in this stage is evidence that production credentials,
  vendor subscriptions or production writeback are ready.

## Gating decisions

- Human approval of the submitted ontology change set is required before binding
  Logic semantic search or action types to the six new object types.
- The pilot school must name its mail tenant, meeting platform, SIS, parent
  communication platform, OpenApply API access level, data residency preference,
  retention schedule and approval roles.
- Production writeback stays disabled until sandbox credentials, field mapping,
  idempotency, reconciliation and rollback tests pass.
- Hong Kong compliance configuration requires school counsel/DPO approval. The
  platform enforces controls and evidence; it does not itself declare legal
  compliance.

## Primary provider references

- OpenApply Public API: <https://help.openapply.com/hc/en-us/articles/8975292667033-OpenApply-s-Public-API-and-Extending-Functionality>
- Microsoft Graph Outlook change notifications: <https://learn.microsoft.com/en-us/graph/outlook-change-notifications-overview>
- Microsoft Graph transcript notifications: <https://learn.microsoft.com/en-us/graph/teams-changenotifications-callrecording-and-calltranscript>
- Gmail push notifications: <https://developers.google.com/workspace/gmail/api/guides/push>
- Hong Kong EDB information-security guidance: <https://www.edb.gov.hk/en/edu-system/primary-secondary/applicable-to-primary-secondary/it-in-edu/Information-Security/information-security-in-school.html>
- Hong Kong PCPD AI privacy guidance: <https://www.pcpd.org.hk/english/artificial_intelligence/index.html>
