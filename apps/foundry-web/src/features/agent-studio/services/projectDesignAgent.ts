import type { PlatformAgentListCursor, PlatformAgentListResponse, PlatformAgentResourceScope } from "#shared/agents";
import { apiGet } from "../../../shared/api";
import { collectCursorPages } from "../../../shared/cursorPagination";
import { agentLibraryQuery } from "../model/agentStudioModel";
import { RUNTIME_AGENT_RESOURCE_TYPE } from "../model/resourceBinding";
import { runAgentDraft } from "./agentStudioPersistence";

export type ProjectDesignAgent = { agentId: string; projectId: string; resourceId: string; name: string };
const pageSize = 25;

function validId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value && value !== "." && value !== "..";
}

function matchesBinding(record: PlatformAgentResourceScope, projectId: string, resourceId: string): boolean {
  return record.projectId === projectId && record.resourceId === resourceId && record.resourceType === RUNTIME_AGENT_RESOURCE_TYPE
    && record.projectBinding?.projectId === projectId && record.projectBinding.resourceId === resourceId
    && record.projectBinding.resourceType === RUNTIME_AGENT_RESOURCE_TYPE;
}

/** The Agent library supports cursors. Only published identities leave this service. */
export async function listProjectDesignAgents(projectId: string, signal: AbortSignal): Promise<ProjectDesignAgent[]> {
  signal.throwIfAborted();
  if (!validId(projectId)) throw new Error("A project is required to list Agents.");
  const result = await collectCursorPages<PlatformAgentListResponse, PlatformAgentListCursor, ProjectDesignAgent>({
    context: "Project Agent library",
    signal,
    loadPage: cursor => apiGet<PlatformAgentListResponse>(`/api/agents?${agentLibraryQuery(projectId, pageSize, cursor)}`, {
      signal, dedupe: false, retry: false
    }),
    items(page) {
      if (page?.ok !== true || page.kind !== "agent_registry" || !Array.isArray(page.items)
        || page.total !== page.items.length || page.page?.limit !== pageSize || page.items.length > pageSize
        || (page.projectId !== undefined && page.projectId !== projectId)
        || (page.resourceType !== undefined && page.resourceType !== RUNTIME_AGENT_RESOURCE_TYPE)
        || page.resourceId !== undefined) throw new Error("Unexpected project Agent library response.");
      const rows: ProjectDesignAgent[] = [];
      for (const item of page.items) {
        if (!validId(item?.agentId) || !validId(item.resourceId) || !matchesBinding(item, projectId, item.resourceId)) {
          throw new Error("Agent library project or resource binding changed.");
        }
        if (item.status === "draft") continue;
        if (item.status !== "published" || typeof item.name !== "string" || !item.name.trim()) {
          throw new Error("Invalid published Agent record.");
        }
        rows.push({ projectId, agentId: item.agentId, resourceId: item.resourceId, name: item.name });
      }
      return rows;
    },
    itemKey: item => item.agentId,
    duplicateItemPolicy: "reject",
    nextCursor({ page }) {
      const next = page.nextCursor;
      if (next !== null && (!validId(next?.agentId) || !validId(next.updatedAt) || !Number.isFinite(Date.parse(next.updatedAt)))) {
        throw new Error("Invalid project Agent cursor.");
      }
      return next;
    },
    cursorKey: cursor => JSON.stringify([cursor.updatedAt, cursor.agentId])
  });
  signal.throwIfAborted();
  return result.items;
}

export async function runProjectDesignAgent(
  agent: ProjectDesignAgent, input: string, signal: AbortSignal
): Promise<{ answer: string; structuredOutput?: Record<string, unknown>; runId: string }> {
  signal.throwIfAborted();
  if (!validId(agent?.agentId) || !validId(agent.projectId) || !validId(agent.resourceId) || typeof input !== "string" || !input.trim()) {
    throw new Error("A project Agent and a non-empty request are required.");
  }
  const { agentId, projectId, resourceId } = agent;
  const run = await runAgentDraft({
    agentId, binding: { projectId, resourceId, resourceType: RUNTIME_AGENT_RESOURCE_TYPE }, input, published: true, signal
  });
  signal.throwIfAborted();
  if (run?.ok !== true || run.kind !== "agent_run" || (run.runMode !== undefined && run.runMode !== "published")
    || run.agentId !== agentId || !matchesBinding(run, projectId, resourceId) || !validId(run.runId)) {
    throw new Error("Unexpected published Agent run or project binding.");
  }
  if (run.status !== "completed" || run.validation?.ok !== true || run.outputValidation?.status === "invalid"
    || run.llm?.used !== true || run.llm.dryRun !== false || run.llm.error) {
    throw new Error("The published Agent did not complete a valid run.");
  }
  const { answer, structuredOutput, runId } = run;
  if (typeof answer !== "string" || (!answer.trim() && !structuredOutput)
    || (structuredOutput !== undefined && (!structuredOutput || typeof structuredOutput !== "object" || Array.isArray(structuredOutput)))) {
    throw new Error("The published Agent returned an invalid answer.");
  }
  return { answer, runId, ...(structuredOutput ? { structuredOutput } : {}) };
}
