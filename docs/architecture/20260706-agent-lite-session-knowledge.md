# 20260706 Agent Lite Session Knowledge Architecture

Date: 2026-07-06
Workspace: `D:\foundry_platform`
Status: implementation in progress

## Summary

Published Agent usage should not require Workshop. Agent Studio can publish an Agent application and expose a lightweight run link that opens a focused chat surface. That surface may attach a per-conversation, ephemeral knowledge base. Uploaded files are indexed for that conversation only and are deleted when the session is closed or expires.

This should be implemented as an Agent runtime/session capability, not as a mutation of the published Agent draft, and not as a normal project upload resource that remains visible after the chat is closed.

## Requirements

- A published Agent can be opened from a direct link.
- The first screen is a chat experience, not the Agent editor and not Workshop builder chrome.
- Users can upload ad hoc reference material for the current conversation.
- The uploaded material forms an independent knowledge base for that conversation.
- The conversation knowledge base is destroyed on explicit close and by TTL cleanup.
- Multiple users can use the same published Agent at the same time without seeing each other's uploaded files or vector results.
- Multiple API nodes can serve, ingest, run, and clean sessions without relying on process-local state.

## Existing Architecture Anchors

- `packages/shared/src/agents_core.ts`
  - `PlatformAgentPublishSettings` already supports `knowledgeSources` and `retrievalContexts`.
  - `PlatformAgentRetrievalContextBinding` already models a `long_turn_memory` context with `datasetId`, `projectId`, `resourceId`, `resourceType`, `indexId`, `limit`, and context sizing.
  - `PlatformAgentRunRequest` currently carries run input, actor, credential actor, tenant scope, variables, dryRun, and budget, but no session id or request-scoped retrieval context.
- `apps/api/src/platform/agents/platform_agent_runtime.ts`
  - Published and test runs already call `runAgentWithToolRuntime`.
  - `loadAutomaticRetrievalContext` already searches long-turn memory before the model turn.
  - Automatic retrieval now merges `draft.publishSettings?.retrievalContexts` with request-scoped `runtimeRetrievalContexts`.
- `apps/api/src/platform/agents/platform_agent_run_execution.ts`
  - `executePublishedAgentRunRecord` passes the `PlatformAgentRunRequest` into runtime.
  - This is the natural place to preserve request/session context without editing the published draft.
- `apps/api/src/routes/agents.ts`
  - `/api/agents/:agentId/runs` already runs published Agents.
  - `/api/agents/apps` and `/api/agents/apps/:appId` already expose published Agent app summaries.
- `apps/api/src/memory/memory_long_turn.ts`
  - Long-turn memory chunks already carry `datasetId`, organization, space, project, resource, resource type, and index id.
  - Search and delete already filter by `datasetId` and scoped access.
  - Vector upsert/search/delete use the shared vector store and now accept first-class `collectionName` / `vectorNamespace` overrides.
- `packages/shared/src/vector_store.ts`
  - Vector store DTOs already support `collectionName`, scope filters, `datasetId`, `documentId`, and `chunkId`.
- `apps/api/src/routes/memory.ts`
  - `/api/memory/long-turn/ingest-jobs/from-project-files` can build a long-turn dataset from project files.
  - Current project-file ingestion already reuses structured extraction for DOCX/PPTX/ODT/RTF/XLSX/PDF plus text-preview fallbacks, but it is anchored to durable project resource files rather than ephemeral session uploads.
- `apps/api/src/platform/projects/platform_projects.ts`
  - Project resources already support file append/list/read/stream, but those resources are durable project assets. They are not a good direct user-facing storage model for disposable chat uploads.
- `apps/foundry-web/src/features/workshop/model/share.ts`
  - Workshop already has a share URL model. Agent Lite should reuse the pattern, not the Workshop surface.

## Decision

Build an `Agent Lite` run surface and a `PlatformAgentSession` backend.

The session is the ownership and lifecycle boundary for temporary uploads, extracted text, long-turn memory datasets, vector records, and cleanup state. The published Agent remains immutable while the session is running.

### Anonymous capability links

Agent Lite share links are anonymous capability links. A recipient does not need a Foundry account or platform session. The signed `accessToken` is bound to the Agent id, project/resource scope, and current `publishedAt` value, and is carried in the URL fragment so it is not sent in the initial document request or HTTP `Referer` header.

- authenticated builders mint links through `GET /api/agents/:agentId/lite-access`;
- anonymous clients use only `/api/public/agent-lite/:agentId/...`;
- `/api/agents` remains an authenticated control-plane prefix;
- republishing changes `publishedAt` and invalidates earlier links;
- public app reads return only Agent id, title, description, and publication time;
- public session, file, ingest-job, progress, and run responses are separate Lite DTOs that omit project/resource ids, owner ids, storage hashes, dataset/index ids, tool names, traces, model audits, and runtime metadata;
- the public stream exposes generic progress phases and the final answer, while authenticated Studio runs retain the full diagnostic trace;
- public model execution keeps the visitor as the session/audit actor but resolves model credentials and provider usage against the verified `publishedBy` account, falling back to a platform credential when that publisher has no user credential; request bodies cannot choose this credential actor;
- run admission is limited per publication and per visitor. Defaults are 60 and 10 runs per minute respectively, backed by the shared Redis limiter with a process-local fallback;
- each browser tab creates a high-entropy visitor capability, and the backend derives a non-reversible public actor id from it so two recipients of the same link cannot operate each other's sessions;
- public session requests receive an internal, non-JSON marker after signature verification; only that marker may bypass project-member lookup inside the session service.

`PLATFORM_AGENT_LITE_ACCESS_SECRET` should be stable and shared across API nodes. When it is absent, development falls back to the platform identity session secret. Production and multi-node deployments must explicitly configure a stable secret so links survive restarts and verify on every node.

`PLATFORM_AGENT_LITE_RUNS_PER_MINUTE` and `PLATFORM_AGENT_LITE_VISITOR_RUNS_PER_MINUTE` tune the two public run limits. Keep Redis configured in multi-node deployments so every replica enforces the same publication budget.

Recommended route shape:

```text
/foundry/?section=agentStudio&agentView=run&agentId=<agentId>&projectId=<projectId>&resourceId=<resourceId>&resourceType=runtime-agent#accessToken=<signed-token>
```

This keeps the link inside the current Foundry shell and Agent Studio module while rendering a new run-only page. If the product later wants a top-level section, this can become `section=agentLite` without changing the backend contract.

## Session Record

Add a persisted session record, not an in-memory map:

```ts
interface PlatformAgentSessionRecord {
  sessionId: string;
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: "runtime-agent";
  projectBinding: PlatformAgentProjectBinding;
  status: "active" | "closing" | "expired" | "deleted" | "cleanup_failed";
  createdAt: string;
  updatedAt: string;
  lastHeartbeatAt?: string;
  expiresAt: string;
  createdBy: string;
  organizationId: string;
  spaceId: string;
  datasetId: string;
  knowledgeResourceId: string;
  knowledgeResourceType: "runtime-agent-session";
  indexId: "platform_long_turn_memory";
  vectorIsolation: "dataset" | "collection";
  vectorCollectionName?: string;
  cleanupLeaseToken?: string;
  cleanupLeaseUntil?: string;
  cleanupAttempts?: number;
  deletedAt?: string;
  metadata?: Record<string, unknown>;
}
```

Dataset id should be generated with high entropy:

```text
agent-session:<projectId>:<agentId>:<sessionId>
```

The session-specific access scope should use:

```text
projectId = agent project
resourceId = session.knowledgeResourceId
resourceType = runtime-agent-session
indexId = platform_long_turn_memory
datasetId = session.datasetId
```

That prevents a session upload from colliding with the Agent draft resource or with another user's session.

## Backend API

Add session routes under Agents:

```text
POST   /api/agents/:agentId/sessions
GET    /api/agents/:agentId/sessions/:sessionId
POST   /api/agents/:agentId/sessions/:sessionId/heartbeat
POST   /api/agents/:agentId/sessions/:sessionId/files
GET    /api/agents/:agentId/sessions/:sessionId/ingest-jobs/:jobId
POST   /api/agents/:agentId/sessions/:sessionId/runs
DELETE /api/agents/:agentId/sessions/:sessionId
POST   /api/agents/sessions/cleanup
```

The authenticated routes above remain available for in-platform use. Anonymous links call the corresponding capability-scoped routes under:

```text
GET    /api/public/agent-lite/:agentId/app
POST   /api/public/agent-lite/:agentId/sessions
GET    /api/public/agent-lite/:agentId/sessions/:sessionId
POST   /api/public/agent-lite/:agentId/sessions/:sessionId/heartbeat
POST   /api/public/agent-lite/:agentId/sessions/:sessionId/files
GET    /api/public/agent-lite/:agentId/sessions/:sessionId/ingest-jobs/:jobId
POST   /api/public/agent-lite/:agentId/sessions/:sessionId/runs/stream
DELETE /api/public/agent-lite/:agentId/sessions/:sessionId
```

The signed link token and per-tab visitor token travel to the API in dedicated headers. They are not accepted from request bodies. The public routes rebuild nested file uploads and run requests from allowlisted fields instead of forwarding actor, tenant, metadata, chunking, credential, retrieval, or tool-override fields. Public TTL values are clamped to two hours, uploads accept at most eight files and the platform-wide body limit, and run input is capped at 20,000 characters.

The session run route should call the existing published Agent run path after validating:

- the Agent exists and is published;
- the session belongs to the same Agent and project binding;
- the current actor owns the session or has project manage permission;
- the session is active and not expired;
- pending upload jobs are either complete or explicitly allowed to run with partial context.

## Runtime Injection

Extend `PlatformAgentRunRequest` with request-scoped retrieval context:

```ts
interface PlatformAgentRunRequest {
  sessionId?: string;
  runtimeRetrievalContexts?: PlatformAgentRetrievalContextBinding[];
  runtimeRetrievalMode?: "append" | "replace";
  runtimeInstructionMode?: "default" | "session_ephemeral";
  disabledRuntimeToolNames?: string[];
  ignorePublishedKnowledgeSources?: boolean;
}
```

Then update runtime retrieval binding resolution. Standard published runs append request-scoped contexts, but Agent Lite session runs use replace mode so the external conversation does not inherit published/project retrieval contexts:

```ts
const retrievalContexts = normalizeAgentRetrievalContexts([
  ...(request.runtimeRetrievalMode === "replace"
    ? []
    : draft.publishSettings?.retrievalContexts ?? []),
  ...(request.runtimeRetrievalContexts ?? [])
]);
```

The session run service injects:

```ts
{
  sessionId,
  runtimeRetrievalMode: "replace",
  runtimeInstructionMode: "session_ephemeral",
  ignorePublishedKnowledgeSources: true,
  disabledRuntimeToolNames: [
    "agent.list_project_resources",
    "agent.read_resource_file",
    "agent.search_platform_context",
    "agent.search_long_turn_memory"
  ],
  runtimeRetrievalContexts: [{
    contextId: `agent-session:${sessionId}`,
    sourceType: "long_turn_memory",
    title: "Current conversation knowledge base",
    projectId: session.projectId,
    resourceId: session.knowledgeResourceId,
    resourceType: "runtime-agent-session",
    datasetId: session.datasetId,
    indexId: "platform_long_turn_memory",
    limit: 8,
    maxContextChars: 10000
  }]
}
```

The public run routes must strip these runtime fields from client request bodies; only the session service may set them. This has five important properties:

- no mutation to `draft.publishSettings`;
- no leakage between sessions;
- no default inheritance of project-bound published retrieval contexts;
- no default exposure of current project file listing or file reading tools;
- existing automatic long-turn memory retrieval remains the model-facing mechanism.

## File Upload and Extraction

Do not expose uploaded session files as normal project resources by default.

Recommended storage:

- `platform_agent_sessions` for session rows;
- `platform_agent_session_files` for file metadata, extraction state, content hash, and blob refs;
- local/blob storage using the same blob-ref pattern as project resource files;
- extracted documents are submitted to long-turn memory as `PlatformLongTurnMemoryDocumentInput[]`.

Session upload flow:

```text
browser upload
  -> agent session file store
  -> document extraction
  -> long-turn memory ingest job
  -> vector records scoped by session dataset
  -> run uses injected retrieval context
```

Extraction must support the document types this customs workflow actually needs:

- text, markdown, CSV, JSON, HTML;
- PDF text/OCR where available;
- XLSX/CSV sheets;
- DOCX or policy documents if the country/region guidance arrives that way.

Current `/api/memory/long-turn/ingest-jobs/from-project-files` is useful as a reference, but it is not enough for Agent Lite because its ownership boundary is durable project resources. Agent Lite needs the same extraction style behind a session-owned upload path with TTL cleanup.

## Vector Isolation

Phase 1 should use logical isolation:

- shared vector collection;
- random session `datasetId`;
- organization/space/project/resource/index filters on every search and delete.

This is already aligned with the existing vector DTOs and long-turn memory search/delete behavior.

Physical isolation can now be enabled without changing the Agent runtime contract:

- `collectionName` / `vectorNamespace` are present on shared long-turn memory ingest requests, project-file ingest requests, Agent retrieval contexts, and vector store DTOs;
- memory routes pass URL/body collection overrides through to ingest/search/delete;
- `memory_long_turn.ts` passes the resolved collection into `vectorStore.upsert/search/delete`;
- session file ingest, session run retrieval, and session cleanup pass `session.vectorCollectionName` when `vectorIsolation === "collection"`.

Do not default to a per-session physical collection in the first cut. Collection churn is expensive and cleanup-sensitive. The API can keep `vectorIsolation: "dataset" | "collection"` so strict tenants can opt in later.

Current implementation note, 2026-07-07:

- default Agent Lite sessions still use `vectorIsolation: "dataset"`;
- `agent_ephemeral_kb` style shared collection isolation is supported by the session store and covered by backend tests;
- remaining release decisions are operational policy, collection naming, and tenant opt-in rules, not DTO/runtime plumbing.

## Multi-User and Multi-Node Cleanup

Browser close is best effort only. The authoritative lifecycle must live in persistence.

Cleanup rules:

- explicit `DELETE session` marks `closing`, then deletes resources;
- heartbeat updates `lastHeartbeatAt` and extends `expiresAt` within a max lifetime;
- background cleanup drains expired sessions;
- cleanup uses a lease token and lease deadline so multiple API nodes do not delete the same session concurrently;
- every cleanup step is idempotent.

Current implementation note, 2026-07-07:

- the maintenance drain is exposed as `POST /api/agents/sessions/cleanup`;
- runtime-owned scheduler controls are exposed under `/api/runtime/agents/sessions/cleanup-scheduler`;
- automatic scheduler startup is opt-in through `PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_ENABLED=true`;
- interval and batch size are controlled by `PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_INTERVAL_MS` and `PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_LIMIT`;
- the scheduler delegates to the existing lease-protected `cleanupSessions` path, so multi-node idempotence remains owned by the Agent session cleanup service.

Cleanup order:

```text
claim cleanup lease
  -> mark session closing/expired
  -> reject new uploads/runs
  -> delete long-turn memory dataset
  -> delete vector records for dataset/scope
  -> delete session file blobs
  -> archive/delete extracted text rows
  -> mark session deleted
```

If vector cleanup or blob cleanup fails, keep `cleanup_failed` with retry metadata. Do not silently mark deleted until all sensitive payloads are gone or have a durable retry record.

## Frontend Surface

Publish success dialog should add:

- `Open run link`;
- `Copy run link`;
- optional `Open editor` remains for builders.

Agent Lite run page:

- public header: Agent title, session status, and expiry only;
- authenticated internal links may additionally show published version, model, project, and resource scope;
- main chat panel;
- side or top drawer: `This conversation knowledge`;
- upload dropzone/list with indexing status;
- `End session and delete uploads`;
- small TTL status, e.g. `Temporary files are deleted when this session ends`.

Current implementation note, 2026-07-10:

- the publish success dialog exposes open/copy actions for the Agent Lite URL;
- anonymous links keep their token in the URL fragment and hide internal scope/model metadata;
- the temporary knowledge panel is a disclosure: expanded by default on desktop and collapsed by default on narrow screens so chat remains the primary mobile workflow;
- upload is available through both the file picker and a drag/drop zone, with ingest-job status chips and wrapped narrow-panel layout;
- the browser-close delete remains best effort; persisted TTL cleanup remains authoritative.

The run page should not show model configuration, tool binding editors, prompt fields, publish controls, or Workshop builder controls.

## First Implementation Cut

1. Shared contracts
   - add Agent session DTOs;
   - add `runtimeRetrievalContexts` to `PlatformAgentRunRequest`;
   - add published Agent run-link helper in the frontend model.
2. Backend service
   - add persisted Agent session store;
   - add route handlers for create, heartbeat, run, delete;
   - inject a session retrieval context into the existing published Agent runtime.
3. Knowledge upload
   - add session file metadata/blob storage;
   - add extraction for text and PDF/XLSX minimum viable formats;
   - start long-turn memory ingest jobs under the session dataset and scope.
4. Cleanup worker
   - add lease-based cleanup drain;
   - add opt-in runtime scheduler with admin status/start/stop/run controls;
   - test expired sessions across two simulated workers.
5. Frontend
   - add Agent Lite route mode under Agent Studio;
   - add publish success open/copy buttons;
   - add upload/status/chat UX.

## Test Plan

Backend:

- two users create sessions for the same Agent; search from one session never returns the other session's chunks;
- deleting one session deletes only its dataset/vector records/files;
- expired session cannot run or upload;
- cleanup drain is lease-safe and idempotent;
- cleanup scheduler is disabled by default, starts from env, exposes admin controls, and delegates to the lease-safe drain;
- runtime-injected retrieval context reaches `loadAutomaticRetrievalContext`;
- published draft `publishSettings.retrievalContexts` is unchanged after session runs;
- Agent Lite session runs search only the session retrieval context, ignore published knowledge sources, and hide project file/context tools;
- public run routes strip client-forged runtime retrieval/tool override fields;
- project scope mismatch between Agent and session is rejected;
- credential actor remains propagated through session runs.

Frontend:

- publish success renders a copyable Agent Lite URL;
- route parser opens run mode from query params;
- Agent Lite page hides editor configuration;
- upload progress and ingest-job status render correctly;
- `End session` calls delete and disables chat/upload.

End-to-end:

- upload a country/region customs guide;
- ask a comparison question;
- verify the answer cites only current session knowledge and does not list project-authorized demo files;
- close/delete the session;
- verify the same query no longer retrieves the uploaded guidance.

## Open Implementation Questions

- Whether Agent Lite should be `section=agentStudio&agentView=run` or a new `section=agentLite`. The first is lower-churn; the second is cleaner long-term navigation.
- Whether session files should support promotion to durable project resources. This should be explicit and separate from the default ephemeral flow.
- Whether strict tenants need physical vector collection isolation in the first release. The propagation path exists now; the remaining decision is tenant policy, collection lifecycle, and naming.
