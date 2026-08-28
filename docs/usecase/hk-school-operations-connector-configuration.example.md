# Hong Kong school operations connector configuration

This is a configuration contract, not a credential file. Never commit real
OpenApply or Microsoft Entra secrets.

## Platform plugin registry

```powershell
$env:PLATFORM_PLUGIN_REGISTRY_PATH = "docs/usecase/hk-school-operations-platform-plugin-registry.json"
$env:OPENAPPLY_CONNECTOR_SERVICE_URL = "http://127.0.0.1:8861"
$env:MICROSOFT_GRAPH_CONNECTOR_SERVICE_URL = "http://127.0.0.1:8862"
$env:SCHOOL_KNOWLEDGE_CONNECTOR_SERVICE_URL = "http://127.0.0.1:8863"
```

## OpenApply connector service

Every resource path below must be copied from the tenant's OpenApply Public API
documentation. The connector intentionally has no guessed `/students`,
`/families`, or `/applications` defaults.

```powershell
$env:OPENAPPLY_CONNECTOR_SERVICE_PORT = "8861"
$env:OPENAPPLY_BASE_URL = "https://TENANT_HOST"
$env:OPENAPPLY_API_ROOT = "/TENANT_DOCUMENTED_API_ROOT"
$env:OPENAPPLY_TOKEN = "SECRET_FROM_PLATFORM_VAULT"
$env:OPENAPPLY_RESOURCE_CONFIG_JSON = '[{"id":"approved-family-resource","name":"Approved family resource","path":"/DOCUMENTED_RELATIVE_PATH","recordsPath":"data","idField":"DOCUMENTED_ID_FIELD","updatedAtField":"DOCUMENTED_REVISION_FIELD","writebackPathTemplate":"/DOCUMENTED_RELATIVE_PATH/{id}","writebackFields":["TENANT_APPROVED_FIELD"]}]'
$env:OPENAPPLY_ENABLE_WRITEBACK = "false"
npm --prefix apps/connectors run dev:openapply
```

Keep `OPENAPPLY_ENABLE_WRITEBACK=false` until sandbox mapping, reconciliation,
idempotency, approval and rollback tests pass. Every dry-run and live update
must include the source record's `expectedRevision`; live execution re-reads
`updatedAtField` and blocks stale proposals before PATCH.

After the real project Source exists and the approved ontology has been
published, bind the Action through configuration. The writable property ids
must match both the approved ontology properties and `writebackFields` in the
resource contract. No Action is registered when this setting is absent.

```powershell
$env:OPENAPPLY_PROFILE_ACTION_BINDINGS_JSON = '[{"actionTypeId":"update_openapply_family_profile","title":"Update OpenApply family profile","projectId":"REAL_PROJECT_ID","sourceId":"REAL_DATA_CONNECTION_SOURCE_ID","objectRef":"resource:approved-family-resource","objectTypeId":"SchoolFamilyProfile","allowedGroups":["admissions_officers","school_administrators","admissions_managers"],"approvalGroups":["admissions_managers","school_administrators"],"writableProperties":[{"id":"TENANT_APPROVED_FIELD","label":"Approved profile field","type":"string","required":false}]}]'
```

The Action uses the platform `data_connection_writeback` executor: proposal,
approval, immutable dry-run payload, outbox idempotency, source/revision
revalidation, and then the connector's independent live-write gate.

## Microsoft Graph connector service

The pilot tenant administrator must approve the least-privilege application
permissions. Mail ingestion uses explicitly listed mailbox IDs; transcript
ingestion uses explicitly listed organizer and meeting IDs. The connector does
not enumerate the tenant.

```powershell
$env:MICROSOFT_GRAPH_CONNECTOR_SERVICE_PORT = "8862"
$env:MICROSOFT_GRAPH_TENANT_ID = "TENANT_ID"
$env:MICROSOFT_GRAPH_CLIENT_ID = "APPLICATION_CLIENT_ID"
$env:MICROSOFT_GRAPH_CLIENT_SECRET = "SECRET_FROM_PLATFORM_VAULT"
$env:MICROSOFT_GRAPH_MAILBOX_USER_IDS = "admissions@school.example"
$env:MICROSOFT_GRAPH_MAIL_FOLDER_ID = "inbox"
$env:MICROSOFT_GRAPH_MEETINGS_JSON = '[{"organizerUserId":"admissions@school.example","meetingId":"GRAPH_MEETING_ID","label":"Admissions family interview"}]'
$env:MICROSOFT_GRAPH_EVIDENCE_POLICY_ID = "SCHOOL_APPROVED_COMMUNICATION_POLICY_ID"
$env:MICROSOFT_GRAPH_EVIDENCE_RETENTION_POLICY_ID = "SCHOOL_APPROVED_RETENTION_POLICY_ID"
$env:MICROSOFT_GRAPH_EVIDENCE_COLLECTION_AUTHORITY = "SCHOOL_APPROVED_COLLECTION_PURPOSE"
$env:MICROSOFT_GRAPH_EVIDENCE_RESIDENCY = "SCHOOL_APPROVED_DATA_REGION"
npm --prefix apps/connectors run dev:microsoft-graph-education
```

The connector is read-only. It exposes no send, reply, delete, or mailbox
mutation operation. Evidence ingestion fails closed until all four governance
settings are configured. Every message and transcript version receives a
canonical SHA-256 content digest, a stable version-specific evidence id, an
exact HTTPS source URI, capture time, retention policy, collection authority
and residency marker. Changing either content or source version creates a new
immutable evidence identity; no connector claims that these settings alone
establish legal compliance.

## School governed knowledge connector

The manifest is configuration, not application code. Add only reviewed school
or authority documents. HTML and UTF-8 text are parsed incrementally with
bounded memory. Whole-document JSON extraction is retired; publish a governed
UTF-8 text representation instead. A PDF entry must declare
`extractionKind=pdf_with_text` and a governed `textUrl`; binary PDF data is
never presented as searchable text. HTML `contentPath` accepts only the
stream-safe selectors `body`, `main`, `article`, or `edb-main`.

```powershell
$env:SCHOOL_KNOWLEDGE_CONNECTOR_SERVICE_PORT = "8863"
$env:SCHOOL_KNOWLEDGE_DOCUMENTS_JSON = '[{"id":"approved-policy-id","title":"Approved policy title","url":"https://APPROVED_HOST/EXACT_DOCUMENT_PATH","authority":"DOCUMENT_OWNER","version":"APPROVED_VERSION","effectiveDate":"2026-08-01","reviewDate":"2027-08-01","audience":"staff","sensitivity":"internal","status":"approved","citationLabel":"Approved policy vVERSION","extractionKind":"html","contentPath":"main","expectedSha256":"OPTIONAL_64_CHARACTER_SHA256","sendCredential":false}]'
npm --prefix apps/connectors run dev:school-knowledge
```

For a private school-document origin, use the project secret boundary and bind
the credential to one origin only:

```powershell
$env:SCHOOL_KNOWLEDGE_CREDENTIAL_ORIGIN = "https://PRIVATE_SCHOOL_HOST"
$env:SCHOOL_KNOWLEDGE_AUTH_TOKEN = "SECRET_FROM_PLATFORM_VAULT"
```

Every synchronized row includes document id, chunk id, version, effective and
review dates, authority, citation label, exact source URI, SHA-256, retrieval
time, sensitivity and evidence class. The connector is read-only and does not
crawl links discovered in document content.
