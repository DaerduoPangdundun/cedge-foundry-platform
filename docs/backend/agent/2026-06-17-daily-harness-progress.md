# Harness Agent Progress

Last updated: 2026-06-17

Current status note, 2026-06-19:

The harness foundation remains one of the strongest parts of the platform.
During the 2026-06-19 review, `npm run check` passed, including architecture and
strict business-capability validation. Treat this document as the harness
progress record, not as a release-freeze claim for the entire dirty worktree.
See `../../architecture/2026-06-19-daily-health-report.md` for the current repository verdict.

This note records the current progress of the Harness Agent architecture work. It is a progress record, not a completion claim. The core principle is:

> Context compression may lose wording detail, but it must not lose decisions, evidence, boundaries, or todo state.

For this platform, the harness is not only a test runner. It is the recovery and regression layer that lets long-running ontology-bound agents prove where they are, what evidence they used, what they may safely resume, and what boundaries they must not cross after compaction, retry, worker handoff, or scheduler recovery.

## Target Contract

The Harness Agent baseline should provide five durable capabilities:

- deterministic checkpoint packet: every long task cycle can emit a versioned, recoverable resume packet.
- event-sourced job progress: progress is a structured event stream, not just a final status string.
- artifact/resource anchoring: important context is bound to project resources, files, objects, jobs, runs, and persisted evidence instead of being hidden in prompt text.
- compaction policy: compression is triggered by budget, phase, and event/evidence volume before the model context window is exhausted.
- resume harness: after compression or retry, the system can verify who the agent is, what it has done, what it should do next, and which state it must not touch.

## Current Progress

### 1. Resource and Ontology Anchoring

Agent Studio is already project-resource scoped. Drafts, runs, harness suites, jobs, runtime queues, and diagnostics carry `projectId`, `resourceId`, `resourceType`, and `projectBinding`.

Important current anchors:

- Agent drafts and runs are scoped as `runtime-agent` resources.
- Logic function calls are filtered by project/resource binding.
- object-query tools run through the object service and scoped provider registry instead of raw persistence tables.
- action proposals use ActionType definitions as governed write contracts.
- long-turn source media and memory retrieval are accessed through service contracts rather than direct route-level file reads.

This is the correct direction: ontology and project scope should be durable runtime state, not incidental prompt text.

### 2. Deterministic Context Compaction

The current compaction design is deterministic first. The stored packet is the source of truth; model-visible summary text is only a rendering of that packet.

Implemented capabilities:

- versioned compaction packet with supported-version and required-summary guards;
- completed plan-node status, resume node, retryability, draft version, validation result, schema context, configured long-turn memory results, read-tool checkpoints, model-tool-call checkpoints, consumed work-item evidence, and bounded evidence refs;
- read checkpoint reuse guarded by tool name, input hash, and project/resource scope;
- failed read results and governed write/proposal results are retained as evidence but not reused as successful checkpoints;
- persistence-backed compaction store through `PlatformAgentPersistence.saveAgentContextCompaction` / `loadAgentContextCompaction`;
- large-packet externalization with inline metadata and `storeRef` so job progress rows can stay bounded;
- configurable `contextCompactionPolicy` and `contextCompactionInlineMaxBytes`;
- retry attempts can restore reference-only packets from persistence after a fresh service instance claims the job.

The next important distinction remains: optional LLM-assisted summaries can improve readability, but must stay downstream of the deterministic packet. They should not decide resume safety.

Current evidence:

- `apps/api/src/platform/agents/platform_agent_context_compaction.test.ts` proves high-volume compaction keeps large ontology schema context, configured long-turn memory evidence, model-tool-call checkpoints, and read-tool checkpoints in the deterministic summary while bounding retained progress events and evidence refs by policy.
- `apps/api/src/platform/agents/platform_agent_context_compaction.test.ts` now also proves compaction readiness classification across ready, reference-only store, missing summary, unsupported version, consumed/not-compacted, missing, and null packets with the full boolean readiness shape.
- Context-compaction resume readiness (`isUsablePlatformAgentContextCompaction`, `platformAgentContextCompactionReadiness`, and the supported packet version constant) now lives in the shared agent contract. The API compaction module re-exports the shared functions for compatibility, so routes, harness assertions, runtime continuation, and future clients can converge on the same resume-safety classification.
- Runtime-continuation execution semantics now also live in the shared agent contract: executable dispatch classification, dispatch-to-work-item projection, scheduler-candidate derivation, consumed continuation execution summaries, and work-item parsing are exported from `packages/shared/src/agents.ts`. The API runtime-continuation module now keeps only the DAG/compaction-store snapshot assembly and claim-affinity boundary, so scheduler diagnostics, runtime execution, harness assertions, and future clients do not need separate copies of the same resume-work semantics.
- Context compaction now has an explicit optional `humanSummary` envelope on the shared packet. `attachPlatformAgentContextCompactionHumanSummary` can attach deterministic-rendered or future LLM-assisted readable text, but the source is always `deterministic_compaction_summary` and resume readiness still depends only on the deterministic `summary`. Tests prove a packet with only `humanSummary` and no deterministic summary is still `missing_summary`, not usable, not model-renderable, and not consumed.
- `buildPlatformAgentContextCompactionHumanSummaryPrompt` now creates a provider-ready prompt/facts packet only from usable deterministic compaction packets. The prompt records a fixed `agent-compaction-human-summary.v1` version, explicit anti-drift instructions, resume node, retryability, node status lists, and evidence refs. Reference-only or human-only packets do not produce a prompt, so future provider-backed summarization starts from validated resume facts instead of raw progress text.
- `createPlatformAgentContextCompactionHumanSummaryFromProviderText` now defines the acceptance boundary for provider output. It only accepts non-empty text from the matching prompt version and model, attaches it as `llm_assisted` human text, and rejects wrong prompt versions, empty output, or packets that are not deterministic-summary usable. Provider text therefore cannot rescue missing deterministic facts or change resume safety.
- `generatePlatformAgentContextCompactionHumanSummary` now provides the injectable provider-backed execution seam. It builds the validated prompt, refuses unusable packets or empty provider model ids before calling the provider, accepts only provider text that passes the same prompt-version boundary, and leaves deterministic resume facts unchanged. Tests use a fake provider, so this is runnable without network or model credentials.
- `evaluatePlatformAgentContextCompactionHumanSummaryQuality` now adds a deterministic quality guard for generated human summaries. It classifies `ok`, `warning`, or `invalid` without changing resume safety: invalid covers missing deterministic packets, unsupported prompt/source/model boundaries, or prompt/fact mismatch; warning covers readable text that omits the resume node, failed/running node ids, retryability, or concrete evidence refs. This gives provider-backed summaries a regression surface before real model credentials are wired in.
- Resume recovery policy now has a shared classification layer. `platformAgentResumeRecoveryPolicy` consumes structured recovery signals, classifies `ok`, `warning`, or `critical` safety, and recommends `continue_from_cursor`, `refresh_snapshot`, `refresh_progress`, or `inspect_payload`. Agent Studio still owns route, HTTP, and SSE target paths, but the decision about whether a compacted, replayed, or blocked job is safe to continue no longer lives only in a UI helper.
- Scoped job detail, job progress, and progress-stream responses now expose `resumeRecovery` computed from the same shared policy. Progress responses with cursor evidence can recommend cursor continuation, while cursorless job-detail snapshots conservatively recommend a progress refresh. Agent Studio's focused diagnostic model now treats backend `resumeRecovery` as primary evidence when present and falls back to local signal extraction only for older payloads.
- Harness expectations now include `resumeRecovery` assertions for safety status, recommended action, and recovery reasons. This lets regression suites prove the shared resume policy stays stable across context-compaction readiness, cursorless job snapshots, blocked plan nodes, and future route/runner recovery evidence instead of relying only on UI model tests.
- Runner handoff integrity now also checks the highest-risk policy drift: if current `resumeRecovery` says the job is critical or should be manually inspected, a recorded runner follow-up may not instruct an automatic refresh, stream continuation, route open, or retry. Such evidence is classified with `follow_up_resume_recovery_mismatch`, and scoped progress responses surface the mismatch through `runnerHandoffIntegrity`.
- `apps/api/src/platform/agents/platform_agent_job_scheduler.test.ts` proves scheduler diagnostics aggregate runtime-continuation and runtime-dynamic-subplan evidence across concurrent worker slots in a single drain tick, so high-concurrency drains do not collapse operator-visible evidence to the last completed job.
- `apps/api/src/routes/agent_job_scheduler.test.ts` proves platform-admin scheduler status exposes the last drain summary, including runtime-continuation and runtime-dynamic-subplan diagnostics, without triggering a new drain.
- `apps/api/src/platform/agents/platform_agent_job_scheduler.test.ts` and `apps/api/src/routes/agent_job_scheduler.test.ts` now prove scheduler status also exposes derived operator diagnostics. Expired dynamic-node leases classify as `critical`, payload-missing dynamic work classifies as `warning`, and active continuation/dynamic-subplan work is summarized without requiring callers to infer health from raw counters.
- `apps/api/src/platform/agents/platform_agent_job_scheduler.test.ts` now also proves the scheduler diagnostics pure helper handles idle drains, processed jobs, payload-missing dynamic work, and expired dynamic-node lease priority deterministically.
- Scheduler runs now expose lightweight performance evidence through `performance` on `runOnce()` results and `lastPerformance` on scheduler status. The metrics include drain duration, attempted jobs per second, dynamic-node work items per second, max tick/concurrency settings, and whether the tick saturated the configured job cap. This gives the Redis/fanout/fairness decision a measurement surface instead of turning it into an infrastructure guess.
- `apps/api/src/routes/agents.test.ts` now proves scoped agent job lists expose page-level diagnostics for active jobs, context-compaction readiness, runtime continuations, dynamic-subplan queue items, and reference-only compaction packets. This gives operator surfaces a compact health summary instead of forcing every client to infer it from per-job maps.
- `apps/api/src/routes/agents.test.ts` now also proves scoped job-list diagnostics classify invalid compacted packets with missing summaries as `critical`, while reference-only store packets remain `warning`.
- `apps/api/src/routes/agents.test.ts` and `apps/api/src/platform/agents/platform_agent_resource_binding.test.ts` now prove provider usage snapshots expose derived pressure diagnostics. Usage windows still carry exact counters, but callers also get `ok`, `warning`, or `critical` status, limiting reason, max ratio, and reset metadata.
- `apps/api/src/routes/agents.test.ts` and `apps/api/src/platform/agents/platform_agent_resource_binding.test.ts` now prove provider usage alert lists expose a derived alert summary. Persisted alerts still carry exact alert rows, but callers also get warning/critical counts, limiting alert id, limiting reason, max ratio, and reset metadata.
- `apps/api/src/platform/agents/platform_agent_provider_usage_diagnostics.test.ts` now proves provider usage diagnostics handle empty inputs, threshold-edge ratios, over-limit windows, limiting reset metadata, and duplicate alert reasons deterministically.
- `apps/api/src/platform/agents/platform_agent_runtime_dynamic_subplan.test.ts`, `apps/api/src/routes/agents.test.ts`, and `apps/api/src/routes/agent_job_scheduler.test.ts` now prove runtime dynamic-node queue responses expose terminal evidence summaries. Completed terminal evidence is informational, canceled evidence is warning-level, and failed evidence is critical, while exact terminal rows remain available.
- `apps/api/src/platform/agents/platform_agent_resource_binding.test.ts` now proves harness cases can assert terminal dynamic-node evidence summaries directly, including summary status, reasons, evidence count, owner-job count, and completed/failed/canceled counts.
- `packages/shared/src/index.ts` and `tools/architecture_checks/shared_contract_checks.mjs` now keep the new job diagnostics, provider pressure, provider alert summary, and terminal evidence summary contracts exported while preserving the rule that application code should import Agent Studio contracts from `#shared/agents`, not the root compatibility barrel.
- `apps/foundry-web/src/features/agent-studio/services/agentStudioPersistence.ts` now has typed frontend client entry points for scoped job diagnostics, provider usage pressure, provider usage alert summaries, and runtime dynamic-node queue diagnostics. This closes the first client-contract gap without forcing UI components to hand-build API paths.
- `apps/foundry-web/src/features/agent-studio/model/agentRuntimeDiagnostics.ts` turns those backend diagnostics into compact operator cards for jobs, provider pressure, and dynamic-node terminal evidence, so future UI work can render health state without inspecting raw progress maps or queue rows.
- `apps/foundry-web/src/features/agent-studio/editor/AgentDetailsPanel.tsx` now renders those operator cards in the Agent Studio right-side details panel with a manual refresh action. The editor loads scoped diagnostics when an agent is opened or a run completes, and a failed diagnostics refresh is isolated from the main editing/test-run flow.
- Agent Studio operator cards now keep bounded drill-down rows for exact jobs, provider alerts, active dynamic-node queue items, and terminal dynamic-node evidence. The UI shows the compact id, status, and recovery metadata for each row, so operators can trace a warning or critical summary back to concrete persisted evidence without opening raw JSON. Each row also carries a selection type and raw bounded payload, and clicking the row publishes that evidence into the platform selection context.
- `apps/foundry-web/src/components/layout/InspectorPane.tsx` now has a first dedicated diagnostic evidence surface for selected Agent jobs, provider usage alerts, active dynamic-node queue items, terminal dynamic-node evidence, and terminal artifact anchors. This keeps the global selection model resource-anchored: a compact Agent Studio card can hand off to Inspector without losing the underlying persisted id, status, usage pressure, queue state, or terminal evidence pointer. The same surface now exposes bounded evidence actions for selecting the owning job, selecting the terminal artifact anchor, expanding the terminal evidence row body behind that anchor, copying exact evidence ids or artifact URIs, opening/copying Agent Studio job and progress route anchors, refreshing provider alerts through the scoped alert-list route, refreshing job/owning-job evidence through the scoped backend job-detail route, refreshing the latest progress snapshot through the scoped job-progress route, polling one progress-stream delta through the scoped SSE route, and starting/stopping a scoped `EventSource` progress subscription with cursor resume, visible stream status, bounded retry/backoff, and unmount cleanup.
- `apps/foundry-web/src/features/agent-studio/AgentStudio.tsx` now consumes those scoped route anchors. When Agent Studio is opened with `section=agentStudio`, `projectId`, `resourceId`, `resourceType=runtime-agent`, `agentId`, `jobId`, and optional `diagnosticView=progress`, it validates the project/resource scope, opens the draft through the normal draft-loading path, fetches either the job detail or progress snapshot, publishes the resource-anchored `agentJob` selection for Inspector, and sets an Agent Studio right-panel diagnostic focus so the owning job/progress target is visible inside the editor itself. The same right-panel focus now listens to updated `agentJob` selections, so Inspector refreshes and one-shot stream polls can advance the visible cursor, timeline fields, resume-safety status, and recommended action without leaving Agent Studio stale. Route recovery, operator-card selection, and global `agentJob` selection updates all use the same `buildAgentStudioDiagnosticFocus` model helper, so focus construction stays consistent across entry points. The focus carries a compact timeline summary extracted from the restored evidence, including stage, updated time, latest event cursor, cursor event count, replay-gap/history-capped/snapshot-required flags, DAG readiness counts for runnable/running/blocked nodes, plan resume-hint node/retryability, runtime-continuation resume node, dynamic queue count, and the last bounded progress events when those fields are present. It also derives a conservative resume-safety status, recommended recovery action, and scoped action target path: replay gaps, missing requested cursors, snapshot-required responses, capped event history, or missing cursors are surfaced as warning reasons; non-retryable resume hints or failed plan nodes are critical; blocked plan nodes are warning-level refresh candidates. Recommended follow-up actions include `refresh_snapshot`, `refresh_progress`, `continue_from_cursor`, or `inspect_payload`, with target paths such as the scoped progress or progress-stream route when the payload contains one. Continue-from-cursor target paths append the latest event cursor as `afterEventId` when available and preserve an existing cursor when already present. The right panel exposes a copy action for the recommended target path, so operators can carry the exact scoped endpoint into a focused investigation without reconstructing query parameters. The route parser is isolated in `apps/foundry-web/src/features/agent-studio/model/agentStudioRouteDiagnostics.ts`, and the focus extraction is isolated in `apps/foundry-web/src/features/agent-studio/model/agentStudioDiagnosticFocus.ts`, so scope, cursor, replay-gap, resume-safety, recommended-action, action-path, DAG readiness, and bounded-event rules stay testable outside React.
- `apps/api/src/platform/agents/platform_agent_resource_binding.test.ts` proves that a fresh Agent Studio service instance can claim a retried job, load a reference-only compaction packet from shared persistence, inject resume context, skip reused validation/schema/memory checkpoints, and continue from the model-turn dispatch.
- `apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_domains.test.ts` now proves the PostgreSQL agent persistence domain stores and loads compaction packets through the dedicated `PlatformAgentPersistence` contract and the `platform_agent_context_compactions` table while preserving `context-compaction:<jobId>` store pointers.
- `apps/api/src/core/persistence/postgres/tests/platform_agent_postgres_recovery_smoke.test.ts` is an environment-gated real PostgreSQL smoke for the same recovery path. It is skipped by default and runs only with `FOUNDRY_AGENT_HARNESS_POSTGRES_SMOKE=1` plus `FOUNDRY_DATABASE_URL` or `DATABASE_URL`, so the normal no-database persistence suite still stays deterministic. The smoke now has stable script entry points: `npm --prefix apps/api run test:postgres-agent-smoke` for the API package and `npm run db:agent-harness:postgres-smoke` from the repository root. The skip path lazy-loads the heavy Agent/PostgreSQL runtime imports only inside the enabled test body, so the default command can verify the gate is present without requiring built package artifacts or a database.
- `apps/api/src/core/persistence/postgres/tests/platform_agent_postgres_dynamic_claim_smoke.test.ts` adds the matching environment-gated real PostgreSQL smoke for projected dynamic-node claim/writeback. When enabled, it writes stored agent jobs through `PostgresPlatformPersistenceService.writeBatch`, claims one job in multiple chunks through `claimAgentJobRuntimeDynamicNodes`, verifies no duplicate active work, and verifies another worker can claim its own job through `claimNextAgentJobRuntimeDynamicNodes`. It now also includes a real PostgreSQL contention case: four workers concurrently claim a 40-node dynamic plan through the projected row/job lock path, a fifth worker proves unexpired leases are not duplicated, and a reclaimer proves expired dynamic-node leases can be recovered without leaving duplicate active work. The default `npm run db:agent-harness:postgres-smoke` command runs both agent PostgreSQL smokes and skips both without a database.
- `apps/api/src/platform/agents/platform_agent_resource_binding.test.ts` also proves progress fanout is deduped: unchanged progress does not publish again, while timestamp, stage, or latest-event changes still trigger subscribers.
- `apps/api/src/platform/agents/platform_agent_progress_hub.test.ts` now proves the in-process progress hub exposes fanout metrics: publish calls, handler delivery attempts, handler failures, job subscriber counts, scope subscriber counts, total subscribers, and last publication/failure timestamps. `PlatformAgentStudioService.getProgressFanoutMetrics()` exposes the service-local hub snapshot, giving the Redis decision a hot-fanout measurement surface without changing PostgreSQL as the source of truth.

### 3. Event-Sourced Job Progress

Agent jobs now keep bounded structured progress, including status, stage, updated time, plan information, context-compaction state, runtime continuation evidence, dynamic subplan evidence, and progress events.

Implemented capabilities:

- queued `agent_run` and `harness_suite_run` jobs;
- progress events with retained bounded history;
- polling and Server-Sent Events progress surfaces;
- cursor/replay-gap semantics for lightweight progress readers;
- job cancellation and lease-aware worker updates;
- progress publisher seam so Redis or another bus can be added later for fanout without becoming the source of truth;
- progress-change gating before fanout, so high-frequency persistence saves only notify subscribers when the visible progress clock, stage, or newest event advances.
- scoped job-list diagnostics for active jobs, compaction packet renderability, runtime continuation jobs, dynamic queue pressure, and payload-missing dynamic nodes.
- provider usage pressure diagnostics that classify usage windows as `ok`, `warning`, or `critical` while preserving exact raw window counters.
- provider usage alert summaries that classify persisted budget alerts and identify the limiting alert without losing exact alert rows.
- terminal dynamic-node evidence summaries that classify completed, canceled, and failed terminal work while preserving exact terminal evidence rows.
- Agent Studio frontend diagnostics models that preserve the backend health classifications and expose stable cards for operator UI composition.

Current decision: PostgreSQL remains the durable control-plane source of truth. Redis is still optional future infrastructure for hot counters, progress fanout, or low-latency shared state, not a requirement for correctness.

### 4. Orchestration and Runtime DAG

Agent runtime is no longer a single opaque model loop. The current implementation has an explicit orchestration spine.

Implemented capabilities:

- durable plan DAG v1 on queued published-run jobs;
- validation, runtime guard, schema context, long-turn memory, model turns, tool execution, post-query commands, final answer, fallback, compaction, and persistence represented as plan nodes;
- DAG readiness helper for ready, waiting, blocked, running, completed, failed, and canceled nodes;
- runnable-batch selector with bounded parallelism;
- schema context and configured long-turn memory represented as sibling branches before the model turn;
- local DAG harnesses for pre-model branch execution, model/tool-loop turns, and model/post-query/final-answer execution;
- runtime dynamic subplans and dynamic model/tool nodes;
- runtime-continuation snapshots for claim affinity and operator diagnostics;
- shared runtime-continuation work-item and scheduler-candidate helpers, so the scheduler and runtime model loop agree on which resumed model/tool dispatches are executable and which ones are blocked by missing model tool-call payload;
- derived scheduler health diagnostics for `idle`, `active`, `warning`, and `critical` states across continuation pressure, dynamic-subplan backlog, payload gaps, and expired dynamic-node leases;
- wave-level DAG execution evidence in `executePlatformAgentPlanDag`: every runnable wave records runnable/deferred/running node ids, available slots, max parallelism, saturation, completed/failed/canceled outcomes, and start/end timestamps. This gives resume diagnostics a durable explanation of why a parallel wave ran only a subset of ready nodes and what happened inside that wave.

Still not complete:

- full parallel execution over all durable outer job DAG nodes is not complete, but wave selection and outcomes are now auditable for the existing execution harness;
- dynamic-node lifecycle is still ultimately owned by the parent `agent_run` job;
- write-capable proposal branches must stay outside automatic result reuse until approval and idempotency are explicit.

### 5. Harness Execution

Harness has moved beyond answer text checks. It now exercises the same scoped test-run path as Agent Studio preview and can assert runtime evidence.

Implemented capabilities:

- direct harness runs against scoped agent drafts;
- named harness suites with reusable cases;
- manual suite execution;
- queued harness-suite jobs;
- scheduled harness-suite enqueue;
- per-case and aggregate runtime budgets;
- structured assertions over answer text, tool calls, trace event types, trace metadata, job progress metadata, context compaction, runtime continuation, runtime dynamic subplans, runtime dynamic-node queue state, provider calls, token usage, estimated cost, tool errors, and proposal ActionType IDs;
- runtime dynamic-node queue assertions include both exact terminal evidence rows and derived terminal evidence summaries;
- queued harness-suite jobs pass their live job progress and current job record into assertions;
- aggregate provider-call/token/cost ceilings can fail a suite even when individual semantic answers pass.

Recent improvement:

- Harness runtime dynamic-node assertions can now inspect terminal evidence returned by the queue diagnostic response, including terminal evidence node ids, owner job ids, kinds, and statuses. This matters for resume/recovery tests because completed, failed, and canceled dynamic nodes are not active backlog, but they are still evidence that a previous worker closed the work.
- The terminal evidence assertion path now has a focused regression case in `apps/api/src/platform/agents/platform_agent_resource_binding.test.ts`. It proves that terminal evidence can be asserted by node id, owner job id, kind, and status while `itemCount` remains zero, so completed/failed rows are visible recovery evidence without being misclassified as active backlog.
- Agent Studio's focused diagnostic model now treats `contextCompactionReadiness` as first-class resume evidence. The details panel timeline can show whether a compaction packet is present, usable, model-renderable, store-backed, reference-only, and why it is or is not ready. Resume-safety classification now distinguishes refreshable reference-only store packets from invalid packets such as unsupported versions or missing summaries.
- The focused diagnostic model now delegates resume-safety and recommended-action decisions to the shared resume recovery policy. Its local responsibility is narrowed to extracting payload signals and building UI-specific recovery paths, progress action packets, stream handoff packets, and route anchors.
- Backend route responses can now carry the shared policy result directly, and the focused diagnostic model prefers that backend `resumeRecovery` packet over recomputing from local payload shape. This keeps route recovery, SSE progress, detail refresh, and UI diagnostics aligned on one recovery decision.
- Harness cases can now assert the same policy result through `expect.resumeRecovery`, closing the loop from backend response evidence to regression coverage. The first focused coverage proves reference-only compaction remains a warning with `refresh_snapshot` as the recommended action.
- The current focused stop point fixes the main recovery-chain correctness gap: runner follow-up evidence cannot silently contradict a critical resume-recovery decision. This is deliberately narrower than a full runner scheduler. SSE execution, route execution, and broader worker-side runner scheduling remain future work; the invariant now protected is that critical/manual-inspection recovery state cannot be paired with an automatic follow-up action without being marked invalid.
- Focused diagnostics now derive a typed recovery command in addition to the human-readable recommended action. The command records the action, transport (`http_get`, `sse_subscribe`, or `manual_inspection`), scoped target path, scoped route anchor, latest cursor when continuing from a stream, safety status, and triggering reasons. This keeps recovery intent resource-anchored and testable before any future UI button or backend command runner performs side effects.
- The same focus model now emits a deterministic `agent-studio.diagnostic-recovery.v1` packet containing the focus identity and typed recovery command. The right panel can copy this JSON packet separately from the raw target endpoint, giving operators and future harness agents a compact handoff artifact for resume/debug workflows.
- Inspector progress-stream subscription behavior now has a small pure policy helper for start/stop intent, cursor-aware connection paths, and bounded retry backoff. This keeps SSE resume behavior testable outside React and preserves existing cursors and URL fragments when building stream connections.
- Inspector now also treats the active progress stream as owned by the selected diagnostic evidence. If the Inspector selection changes to another diagnostic without the same subscription path, the old `EventSource` and pending retry timer are closed instead of leaving an invisible route-owned stream running behind the next selection.
- Terminal dynamic-node artifact selections now carry a scoped `diagnosticArtifactBodyPath` backed by `/api/agents/runtime-dynamic-node-queue/artifacts/:queueItemId`. The endpoint enforces the same `projectId` / `resourceId` / `resourceType=runtime-agent` read boundary, resolves terminal evidence or active queue item bodies by `queueItemId`, and returns a compact `agent_runtime_dynamic_node_artifact_body` response. It can return `bodyKind: artifact_ref` with an `artifactRef` when the row body is absent but the scoped request carries an artifact URI, preserving non-row artifact evidence instead of turning the recovery trail into a 404. The same route now has an injected artifact-body resolver seam: when a backend store resolver resolves the scoped artifact ref, the response becomes `source: artifact_store` and `bodyKind: resolved_artifact` while keeping the original ref for auditability. The default production adapter now resolves scoped `project-resource-file:` refs through `PlatformProjectService.readResourceFile`, returns base64 content plus file metadata, and rejects project/resource mismatches before reading. Inspector uses this path to refresh terminal artifact bodies or reference-backed artifact bodies without relying only on the originally selected row payload.
- Runtime dynamic subplan leasing now has a focused multi-worker stress regression over a 40-node dynamic DAG. The test proves worker claim order is deterministic, active leases are not duplicated across workers, unexpired leases are not overwritten, and expired worker leases can be reclaimed without disturbing newer leases. The same claim semantics now also have a memory-persistence direct-claim regression: worker-a, worker-b, and worker-c claim one stored job through `claimAgentJobRuntimeDynamicNodes`, the persisted job records 40 unique active leases, and a fourth worker receives no duplicate work. This protects the core lease/writeback semantics before broader PostgreSQL or scheduler stress runs.
- PostgreSQL-backed dynamic-node `claimNext` now locks the candidate projection row and its owning job together during candidate selection with `for update of nodes, jobs skip locked`. The no-database domain suite asserts that token and still proves locked explicit projection rows do not fall through to owner-payload fallback, so the next real-database contention run starts from a stronger row/job lock contract.
- Agent Studio focused diagnostics now also derive an owning job progress view model. It groups stage/status, cursor event-window state, replay-gap/snapshot-required flags, refresh/stream/route controls, model-level progress actions, and bounded recent events into a single testable structure that the details panel can render as progress history. Progress actions now classify `refresh_snapshot`, `continue_stream`, and `open_route` with transport and target path, so the recovery surface has a typed action contract instead of only JSX-level path checks. The same action contract now emits a deterministic `agent-studio.progress-actions.v1` packet with parser/validator coverage and a conservative default action planner: replay gaps or snapshot-required windows prefer refresh, otherwise stream resume is preferred before route fallback. The planner now also derives a runner-safe execution intent with focus id, job id, transport, target path, cursor, and planning reasons without performing side effects. That intent now has a pure preflight guard that rejects non-Agent progress HTTP targets, malformed stream targets, and non-Agent-Studio route anchors before any runner can execute it. The same model now emits a copyable and parse-validated `agent-studio.progress-action-execution.v1` packet containing focus identity, event-window evidence, execution intent, preflight result, and optional Agent Studio route anchor, so a runner can consume one versioned handoff artifact instead of scraping UI text. The right panel can now copy a route-consumable execution handoff URL, and Agent Studio route diagnostics parse and validate `diagnosticProgressExecution` without executing side effects. Validated route execution packets are preserved on the focused diagnostic itself and copy actions prefer the original route handoff artifact over a packet freshly derived from the latest progress snapshot. Inspector now also parses the same selection payload, shows runner intent/preflight evidence, offers copy actions for the execution packet and execution route, and preserves the packet across scoped job/progress refreshes and progress-stream updates. The model now derives a pure runner plan from the execution packet (`blocked`, `http_request`, `sse_subscribe`, or `route_navigation`) so side-effecting runners are wired behind an explicit decision object rather than branching over UI strings. The same decision can now be serialized as a parse-validated `agent-studio.progress-action-runner-audit.v1` packet, giving operators and runners a copyable pre-execution audit artifact that records the execution packet, the derived plan, and whether the plan is runnable. Runner outcomes now also have a parse-validated `agent-studio.progress-action-runner-result.v1` packet shape, so execution can report pending, blocked, completed, or failed outcomes back against the exact audit packet. Focused diagnostics and Inspector now parse and display that result evidence when present, copy actions prefer the real result packet over a generated template, scoped progress refreshes preserve result packets alongside execution packets, and the visible runner-result summary now includes outcome evidence such as blocked reasons, completion event id, route anchor, status code, or failure error instead of reducing the packet to only status and plan kind. The result packet now also derives a pure follow-up intent without executing side effects: pending and blocked outcomes stay inspection-oriented, failed outcomes point back to a retryable execution target, completed route outcomes point to the route anchor, completed stream outcomes advance the stream cursor, and completed HTTP outcomes point back to the scoped snapshot path. Agent Details and Inspector display and copy that follow-up target, making the recovery chain visible after the runner has reported an outcome. Runner result packets can now also be carried through `diagnosticProgressRunnerResult` route anchors; route diagnostics validate the result and restore both the result packet and the underlying execution packet into selection state without executing side effects. The audit/result parsers now reject plan or runnable mismatches against the execution packet instead of silently normalizing nested handoff payloads, so a tampered route/result handoff fails as integrity evidence instead of becoming trusted runner state. The UI still does not claim a completed action when it only generated a template; completion requires an operator-controlled runner action to write a result packet. This gives harness runners a compact action handoff that can be checked, planned, audited, executed, reported, and re-opened across HTTP, SSE, and route actions. This is the first slice toward a fuller owning job/progress page without baking history semantics directly into React.
- The focused progress view now emits a deterministic `agent-studio.progress-stream-handoff.v1` packet. It carries the owning focus identity, job id, base stream path, continue-from-cursor stream path, route anchor, latest cursor, and event-window state. The right panel can copy this packet, giving route changes or future agents a compact stream-resume artifact instead of reconstructing cursor state from visible UI text.
- The stream handoff packet now has a pure parser/validator in the Agent Studio diagnostic model. Recovery callers can verify the packet schema, focus identity shape, stream path, continue-from-cursor path, event-window presence, and cursor-to-`afterEventId` consistency before a route-level subscription or future harness agent trusts the handoff JSON. Agent Studio route diagnostics can now consume a validated `diagnosticStreamHandoff` URL parameter, force the route target into the progress view, reject packets that do not match the route job id, and include the handoff cursor/path in route-consumption identity so a newer stream resume target is not ignored as an already-open job. When such a route is consumed, Agent Studio marks the selected job evidence as `diagnosticProgressAutoSubscribe` and injects the validated continue-from-cursor stream path; Inspector then starts the scoped EventSource subscription automatically while preserving the existing manual stop/start, cursor resume, retry, and unmount cleanup behavior. The focused diagnostic model can also derive a scoped stream handoff route anchor from the packet's existing route anchor, and the details panel can copy that route directly, so an operator or future harness agent can hand off a clickable resume target instead of only a JSON blob.

## Current Pause Point: Runner Handoff Group

This is the current stopping point for the focused runner-handoff research slice. Most of the group remains side-effect constrained: it prepares auditable handoff artifacts and restores them through routes and selections. The explicit exception is the audited HTTP progress runner path, which can run a scoped progress snapshot GET only after an audit packet has been validated and recorded.

Completed in this group:

- `agent-studio.progress-actions.v1`: a progress view can emit a deterministic action packet containing focus identity, event-window evidence, and candidate actions for refresh, stream continuation, and route opening.
- `agent-studio.progress-action-execution.v1`: the model can derive a runner execution intent and pure preflight result from the action packet. It rejects missing focus, missing target, non-Agent progress HTTP targets, malformed progress-stream targets, and non-Agent-Studio route targets before any future side-effecting runner can execute.
- `agent-studio.progress-action-runner-audit.v1`: the model can derive a pure runner plan from the execution packet. The parser recomputes the expected plan and rejects invalid plans, plan mismatches, invalid runnable flags, or runnable mismatches instead of accepting a normalized-but-tampered packet.
- `agent-studio.progress-action-runner-result.v1`: runner outcomes can be represented as pending, blocked, completed, or failed against the exact audit packet. The parser validates the nested audit packet and rejects outcome plan-kind mismatches. Visible summaries now include blocked reasons, completion event id, route anchor, status code, and failure error instead of collapsing the result to only status and plan kind.
- Runner result follow-up intent: a result can derive a pure next-step intent without side effects. Pending and blocked outcomes remain inspection-oriented, failed outcomes point back to a retryable execution target, completed route outcomes point to the route anchor, completed stream outcomes advance the stream cursor, and completed HTTP outcomes point back to the scoped snapshot path.
- `agent-studio.progress-action-runner-follow-up.v1`: the follow-up intent is now a versioned packet containing the result packet plus the derived follow-up. The parser recomputes the follow-up from the result packet and rejects mismatches, so a route or copied artifact cannot silently rewrite the next action.
- Route recovery now accepts `diagnosticProgressExecution`, `diagnosticProgressRunnerResult`, `diagnosticProgressRunnerFollowUp`, and `diagnosticStreamHandoff`. When a follow-up packet is present, Agent Studio restores the follow-up packet, the nested result packet, and the nested execution packet into the progress diagnostic selection.
- Inspector preserves execution, result, and follow-up packets across scoped job refresh, progress snapshot refresh, and progress-stream updates. This keeps route-restored or copied handoff evidence from disappearing after the first operator refresh.
- Agent Details and Inspector show runner intent, preflight, plan, result summary, and follow-up target. They still copy targets/templates only; executing a follow-up remains a future runner responsibility, not a UI side effect.
- Backend progress now has a first-class `runnerHandoff` evidence slot on `PlatformAgentJobProgress`. It is intentionally packet-shaped and source-tagged, so the future side-effecting runner can persist execution, audit, result, and follow-up artifacts against the owning job/progress record without inventing a new ad hoc payload shape.
- Harness expectations now include `runnerHandoff`, with assertions for packet schemas, execution transport/target, audit plan/runnable state, result status/plan kind, and follow-up action/transport/target. This gives regression suites a structured way to prove runner handoff evidence survived persistence and resume instead of relying only on generic progress metadata paths.
- Agent Studio focused diagnostics and Inspector now also recover execution, result, and follow-up packets directly from `progress.runnerHandoff`. A backend runner can persist those packets on the owning job progress record, and the existing progress API/selection path will surface them without needing route-only `diagnosticProgress*` payload fields.
- Harness `runnerHandoff` expectations now also bind the packet evidence back to the same progress recovery snapshot: stage, plan resume node/retryability, context-compaction status, readiness reason, usability, and compaction resume node can all be asserted beside the execution/audit/result/follow-up packets. This matters because a runner handoff is not safe evidence unless it is attached to the durable resume boundary that produced it.
- Agent Studio service now has a scoped `recordJobRunnerHandoff` backend entry point. It verifies the agent draft/resource scope, loads the owning job, writes execution/audit/result/follow-up packet evidence into `progress.runnerHandoff`, appends a structured progress event with packet schemas, persists through the same `saveJob` path, and therefore uses the existing job-progress fanout boundary. This is the first backend-facing runner recorder; it records real runner evidence but still does not execute HTTP, SSE, or route side effects by itself.
- The recorder is now exposed at `POST /api/agents/:agentId/jobs/:jobId/runner-handoff` with the same project/resource write boundary as job cancellation, and Agent Studio's persistence client has a typed `recordAgentJobRunnerHandoff` helper plus a scoped path builder. This gives future side-effecting runners and operator tools one controlled write path instead of hand-mutating job payloads.
- Agent Studio now has a focused `executeAgentProgressHttpRunnerHandoff` helper for audited HTTP progress snapshots. It validates the runner audit packet, writes audit evidence before execution, performs only the allowed `http_request` GET, derives result and follow-up packets, and writes them back through the scoped recorder. Unsupported runnable plans such as SSE subscriptions are recorded as failed runner results rather than executed implicitly, and invalid audit packets do not write or execute anything.
- The API harness layer now has a backend-side `executePlatformAgentProgressHttpRunnerHandoff` helper with the same conservative side-effect boundary. It consumes a runner audit packet, validates the derived plan against the execution packet and current agent/job progress target, records audit evidence through `recordJobRunnerHandoff` before the injected HTTP GET runs, records result/follow-up packets afterward, and refuses another job's progress target before writing evidence. This gives backend harness tests and future workers a reusable execution boundary instead of relying on the Agent Studio browser helper.
- The backend runner helper now also has an audited SSE progress executor. `executePlatformAgentProgressSseRunnerHandoff` validates scoped progress-stream targets, records audit evidence before subscribing, executes only through an injected `sseSubscribe` function, records completed/failed result packets, and derives `continue_stream` follow-up packets with the advanced cursor. This moves SSE runner support out of the unsupported-plan bucket while preserving the same audit-before-side-effect boundary as HTTP.
- Runner audit/result/follow-up packet types plus audit parsing, plan derivation, result packet creation, and follow-up derivation now live in shared agent contracts. The backend runner helper consumes that shared parser instead of maintaining a private packet dialect, and its regression coverage proves tampered plan packets are rejected before evidence is written or HTTP is executed. Agent Studio's focused diagnostic model now also uses the shared result/follow-up packet builders while keeping its UI-specific strict route/focus parser shell, so visible operator packets and backend runner evidence no longer drift in outcome/follow-up derivation.
- Agent Details now exposes explicit operator-controlled `Run HTTP runner`, `Run SSE runner`, and `Run route runner` actions when the focused progress diagnostic has an audited `http_request`, `sse_subscribe`, or `route_navigation` runner plan. HTTP uses a scoped GET, SSE uses a bounded one-shot `EventSource` subscription, and route navigation uses an injected/default page route navigator. Each path records audit evidence before the side effect, records completed/failed result evidence afterward, refreshes the scoped progress selection, and rehydrates the right-panel focus with the recorded result packet.
- The backend recorder now validates the packet chain before writing progress evidence. It still allows incremental audit-only writes, but execution, audit, result, and follow-up packets must use the expected schemas and nested packet references must match exactly. Tampered result/audit or follow-up/result chains are rejected before a progress event is appended.
- Harness `runnerHandoff` expectations can now assert packet-chain integrity directly with `packetChainValid` and `packetChainErrors`. This lets regression suites prove persisted runner evidence is not only present, but internally consistent after route recovery, recorder writes, or future worker handoff.
- Harness runner handoff integrity now uses the same derived resume-recovery policy as the `resumeRecovery` assertions. A packet chain can be structurally valid but still fail with `follow_up_resume_recovery_mismatch` when the current progress state is critical or requires payload inspection, so regression suites can catch unsafe automatic refresh, stream continuation, route open, or retry follow-ups at the recovery boundary.
- Harness `runnerHandoff` expectations now also cover audited SSE and route progress handoff evidence. The regression suite proves `sse_subscribe` execution packets, audit plans, completed result packets, and `continue_stream` follow-up targets advance from the previous cursor to the returned event id; it also proves `route_navigation` plans produce completed route results and `open_route` follow-up targets. Stream continuation and route navigation are no longer untested side branches beside HTTP snapshot refresh.
- Scoped job detail, job progress, and job-list responses now expose `runnerHandoffIntegrity`. Operators and future clients can see whether runner evidence is missing, valid, or invalid, with packet schemas, source, and validation errors, without reimplementing packet-chain inspection from raw progress JSON. Job-list integrity now also derives the per-job resume-recovery policy before validating follow-up packets, so the Agent Studio Jobs card can surface `follow_up_resume_recovery_mismatch` instead of only detail/progress views catching unsafe runner follow-ups.
- Runner handoff integrity is now computed by the shared agent contract instead of duplicated route/service helpers. The recorder, harness assertions, and scoped route responses all use the same validation path, including shared audit/result/follow-up packet parsing, packet schema extraction, nested packet-chain mismatch detection, and invalid result/follow-up packet errors.
- Agent Studio operator diagnostics now consume `runnerHandoffIntegrity` from job lists. Invalid runner evidence raises the Jobs card to critical, adds an `invalid_runner_handoff` reason, shows valid/total runner evidence counts, and carries the per-job integrity object into the selected diagnostic payload.

Current validation for this group:

```powershell
npx tsx --test apps/api/src/platform/agents/platform_agent_resource_binding.test.ts
npx tsx --test apps/api/src/platform/agents/platform_agent_runner_handoff.test.ts
npx tsx --test apps/api/src/routes/agents.test.ts
npm --prefix packages/shared run build
npm --prefix apps/api run typecheck
npx vitest run apps/foundry-web/src/features/agent-studio/model/agentRuntimeDiagnostics.test.ts apps/foundry-web/src/features/agent-studio/model/agentStudioDiagnosticFocus.test.ts apps/foundry-web/src/features/agent-studio/model/agentStudioRouteDiagnostics.test.ts apps/foundry-web/src/features/agent-studio/services/agentStudioPersistence.test.ts apps/foundry-web/src/features/agent-studio/editor/AgentDetailsPanel.test.tsx apps/foundry-web/src/components/layout/InspectorPane.test.tsx
npx vitest run apps/foundry-web/src/features/agent-studio/services/agentStudioProgressRunner.test.ts
npm --prefix apps/foundry-web run typecheck
git diff --check
```

Important boundary:

- This group does not claim a completed runner execution unless a real runner writes a result packet.
- UI execution remains operator-controlled. Frontend execution now covers audited HTTP snapshot reads, bounded one-shot SSE progress subscriptions, and route navigation. Backend execution is currently limited to explicit audited progress runner helpers for HTTP snapshot reads and injected SSE progress subscriptions; it does not navigate routes or schedule runner work by itself.
- Runner follow-up and resume-recovery consistency is now checked only for the critical/manual-inspection safety boundary. Normal refresh-versus-stream follow-up differences can be legitimate because a runner follow-up describes what to do after a recorded runner outcome, while `resumeRecovery` describes the current job/progress recovery state.
- The backend `runnerHandoff` field is a durable evidence contract, not a runner scheduler. It records packets when a runner or harness writes them, and harness can assert them, but it does not execute the packets by itself.
- It does not make dynamic-node rows an independent lifecycle authority.
- It does not replace PostgreSQL/job persistence as the source of truth.
- It does not decide that Redis is needed; Redis remains a measured-load option for fanout, counters, or fairness, not a correctness dependency.

The next logical backend-facing step is a side-effecting runner harness that consumes the execution packet, writes an audit packet before execution, writes a result packet after execution, and persists those artifacts against the owning job/progress record. The next UI-facing step is a fuller owning job/progress page that can display these packets as a timeline with explicit operator-controlled execute/retry buttons.

### 6. Dynamic-Node Queue Diagnostics

Runtime dynamic nodes now have a PostgreSQL projection table and diagnostic API shape, while authoritative completion still stays on the owner job.

Implemented capabilities:

- active rows for `queued` and `running` dynamic nodes;
- terminal evidence rows for `completed`, `failed`, and `canceled` dynamic nodes;
- terminal evidence counters in queue summaries: `terminalItems`, `completedItems`, `failedItems`, and `canceledItems`;
- bounded terminal evidence listing with owner job, node id, kind, status, priority, timestamps, storage, and terminal authority;
- explicit lifecycle authority split between active queue rows and terminal evidence rows;
- partial PostgreSQL index for terminal evidence diagnostics;
- health remains based on active work so terminal evidence does not distort scheduler backlog.

Important boundary:

`lifecycleAuthority.terminalRows = "terminal_evidence_row_storage"` means terminal diagnostic rows exist. It does not mean the dynamic-node table is now the independent lifecycle authority. `terminalAuthority` remains `owning_agent_run_job`, and `independentLifecycle` remains `false`.

## Why This Matters for Context Compression

The harness has to guard the compression boundary. A compressed context is safe only when the runtime can prove:

- the draft/resource version still matches;
- the packet version is supported;
- required deterministic summary fields are present;
- completed plan nodes and reusable checkpoints are scoped correctly;
- failed or write/proposal evidence is not accidentally reused as successful read evidence;
- the next dispatch is executable or explicitly diagnosed as not executable;
- terminal dynamic-node evidence is visible without being treated as active work;
- budget and provider usage state can be enforced after resume.

This is why compression must not be treated as a model prompt trick. It is an orchestration, persistence, and harness problem.

## Source Map

Primary implementation files:

- `apps/api/src/platform/agents/platform_agents.ts`
- `apps/api/src/platform/agents/platform_agent_context_compaction.ts`
- `apps/api/src/platform/agents/platform_agent_runtime_continuation.ts`
- `apps/api/src/platform/agents/platform_agent_runtime_dynamic_subplan.ts`
- `apps/api/src/platform/agents/platform_agent_plan_dag.ts`
- `apps/api/src/platform/agents/platform_agent_job_scheduler.ts`
- `apps/api/src/platform/agents/platform_agent_persistence.ts`
- `apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_agents.ts`
- `apps/api/schema/baseline/`
- `apps/foundry-web/src/features/agent-studio/model/agentStudioDiagnosticFocus.ts`
- `apps/foundry-web/src/features/agent-studio/model/agentStudioRouteDiagnostics.ts`
- `apps/foundry-web/src/features/agent-studio/AgentStudio.tsx`
- `apps/foundry-web/src/features/agent-studio/editor/AgentDetailsPanel.tsx`
- `apps/foundry-web/src/components/layout/InspectorPane.tsx`
- `packages/shared/src/agents.ts`

Relevant docs:

- `docs/backend/agent/2026-06-15-daily-architecture-audit.md`
- `docs/platform-storage/2026-06-21-daily-postgresql-store-progress.md`

## Current Gaps

The current state is materially stronger, but not finished:

- dynamic-node projection rows are diagnostic/claim aids, not independent lifecycle authority;
- full durable DAG parallel execution is still partial, though the existing execution harness now records wave-level scheduling/outcome evidence for resume diagnostics;
- resume harness coverage exists, the PostgreSQL domain store contract is covered, and the opt-in real-database recovery/dynamic-claim smokes now share a stable npm entry point; the remaining gap is running that smoke command with `FOUNDRY_AGENT_HARNESS_POSTGRES_SMOKE=1` against a clean rebuilt database in CI or a controlled local database;
- high-load fairness and long-running connector retries still need stress gates; the core dynamic-node lease helper now has a pure multi-worker non-duplication/expiry stress regression, a memory-persistence direct-claim non-duplication regression, a PostgreSQL row/job lock contract guard for `claimNext`, and an opt-in real PostgreSQL multi-worker contention/expiry smoke under `FOUNDRY_AGENT_HARNESS_POSTGRES_SMOKE=1`;
- Redis is not needed for correctness today, but may become useful for hot progress fanout, shared rate counters, or scheduler fairness under measured load; scheduler status now exposes drain performance metrics and the in-process progress hub exposes fanout counters so that decision can be based on saturation/throughput/subscriber evidence;
- Local infrastructure can be mixed without changing the harness contract. The current supported developer shape is host API plus host PostgreSQL, with Redis and Milvus provided by Docker and exposed on localhost. Full Docker remains available through `compose.yaml`, where the app uses compose-internal `postgres`, `redis`, and `milvus-standalone` service names. Agent PostgreSQL smokes and persistence checks follow `FOUNDRY_DATABASE_URL` / `DATABASE_URL`, so the verification target is the configured database, not whether PostgreSQL is containerized.
- context compaction has deterministic packet correctness, a safe optional human-summary envelope, a provider-ready prompt/facts packet, a validated provider-output acceptance boundary, an injectable provider-backed generator seam, and a deterministic generated-text quality guard; the remaining summarization gap is wiring real provider configuration/run policy plus calibrating quality thresholds against real provider outputs, not resume-safety semantics;
- operator UI now has typed client/model entry points, first Agent Studio details-panel rendering, bounded detail rows, selection-context handoff, right-panel diagnostic focus with compact timeline fields, owning job progress-history view model/control paths/action contract/default planner/execution intent, copyable and parse-validated progress action packets, copyable and parse-validated stream handoff packets, copyable stream handoff route anchors, route-level parsing for validated stream handoff URLs, route-triggered Inspector auto-subscription from validated handoff paths, cursor/replay-gap visibility, context-compaction readiness visibility, resume-safety status/reasons, typed recovery commands with transport/cursor/route-anchor semantics, deterministic copyable recovery packets, recommended recovery actions with copyable scoped target paths, and bounded progress-event rows, and a dedicated Inspector surface with resource actions, scoped provider-alert refresh, scoped job refresh, scoped progress-snapshot refresh, one-shot SSE progress-delta polling, long-lived Inspector progress subscription controls with testable cursor-resume intent, bounded retry/backoff, and selection-ownership cleanup, terminal evidence row-body expansion, dedicated terminal dynamic-node artifact body endpoint/refresh by queue item id, reference-only artifact ref preservation plus an injected artifact-body resolver seam for non-row artifacts, a default project-resource-file production adapter, open/copy route anchors, and Agent Studio route-anchor consumption for job diagnostics, provider pressure, active dynamic-node queue items, terminal dynamic-node evidence, and terminal artifact anchors; the remaining gap is adding any future non-project external object-store URI schemes and promoting the progress-history model into a fuller owning job/progress page with richer controls.

## Next Slices

1. Run `npm run db:agent-harness:postgres-smoke` with `FOUNDRY_AGENT_HARNESS_POSTGRES_SMOKE=1` against a clean rebuilt database and decide whether the recovery and dynamic-claim smokes belong in a nightly or database-backed CI job.
2. Expand the opt-in PostgreSQL contention smoke into a measured load run with runtime latency under large ontology schema contexts, then decide the nightly/CI threshold.
3. Add deeper Inspector actions for selected Agent Studio diagnostic evidence: add any future non-project external object-store URI schemes behind the artifact resolver, and expand the right-panel diagnostic focus into a fuller owning job/progress view with history/timeline controls.
4. Use scheduler `lastPerformance`, provider usage pressure, and progress-fanout counters to decide whether Redis should back progress fanout, provider usage counters, or scheduler fairness. Keep PostgreSQL authoritative unless a specific measured bottleneck says otherwise.
