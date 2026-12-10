import type { WorkflowRunPageResponse, WorkflowRunSummary } from "#shared/workflow-orchestration";
import { apiGet, apiPost } from "../../../shared/api";
const path = (project: string, suffix = "") => `/api/workflow-runs${suffix}?projectId=${encodeURIComponent(project)}`;
export const loadWorkflowRuns = (project: string, view: "mine" | "reviews", cursor?: string, signal?: AbortSignal) => apiGet<WorkflowRunPageResponse>(`${path(project)}&view=${view}&limit=30${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { signal });
export const loadWorkflowRun = (project: string, id: string, signal?: AbortSignal) => apiGet<{ ok: true; run: WorkflowRunSummary }>(path(project, `/${encodeURIComponent(id)}`), { signal });
export const startWorkflowRun = (project: string, workflowId: string, version: number, input: unknown, idempotencyKey: string) => apiPost<{ ok: true; run: WorkflowRunSummary }>(path(project), { workflowId, version, input, idempotencyKey });
export const decideWorkflowRun = (project: string, run: WorkflowRunSummary, outcome: "approved" | "rejected") => apiPost<{ ok: true; run: WorkflowRunSummary }>(path(project, `/${encodeURIComponent(run.runId)}/approval`), { expectedRevision: run.revision, approvalId: run.approval!.id, outcome });
export const controlWorkflowRun = (project: string, run: WorkflowRunSummary, action: "cancel" | "retry") => apiPost<{ ok: true; run: WorkflowRunSummary }>(path(project, `/${encodeURIComponent(run.runId)}/${action}`), { expectedRevision: run.revision });
