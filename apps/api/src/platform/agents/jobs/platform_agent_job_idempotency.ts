import { createHash } from "node:crypto";
import type { PlatformAgentJobRecord } from "#shared/agents";
import { PlatformAgentError } from "../models/platform_agent_model.js";
import {normalizeRequiredToolResults} from "../tools/platform_agent_required_tool_results.js";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value)
    .filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b, "en"))
    .map(([key, item]) => [key, canonical(item)]));
  return value;
}
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");

export function agentJobEnqueueDigest(namespace: string, job: Pick<PlatformAgentJobRecord,
  "organizationId" | "spaceId" | "projectId" | "resourceId" | "agentId" | "createdBy" | "publication">, key: string): string {
  return digest([namespace, job.organizationId, job.spaceId, job.projectId,
    job.resourceId, job.agentId, job.createdBy, job.publication, key]);
}

export async function saveIdempotentAgentJob(options: {
  key: string; namespace: string; job: PlatformAgentJobRecord;
  load: (id: string) => Promise<PlatformAgentJobRecord | null>;
  save: (job: PlatformAgentJobRecord) => Promise<PlatformAgentJobRecord>;
  lock: <T>(key: string, task: () => Promise<T>) => Promise<T>;
}): Promise<PlatformAgentJobRecord> {
  if (typeof options.key !== "string" || !options.key.trim() || options.key.length > 200 || options.key !== options.key.trim())
    throw new PlatformAgentError("agent job idempotency key must contain 1 to 200 characters without surrounding whitespace", 400);
  const job = options.job;
  const requiredToolResults = normalizeRequiredToolResults(job.request.requiredToolResults);
  const keyDigest = agentJobEnqueueDigest(options.namespace, job, options.key);
  const requestDigest = digest({ publication: job.publication, input: job.request.input, variables: job.request.variables,
    maxAnswerWords: job.request.maxAnswerWords, conversationId: job.request.conversationId, sessionId: job.request.sessionId,
    disabledRuntimeToolNames: job.request.disabledRuntimeToolNames, supervisionRole: job.request.supervisionRole, supervisionOwner: job.supervisionOwner,
    requiredToolResults: requiredToolResults.length ? requiredToolResults : undefined,
    dryRun: job.request.dryRun, runtimeBudget: job.request.runtimeBudget, priority: job.priority, maxAttempts: job.maxAttempts });
  const jobId = `agent-job-${keyDigest}`;
  return options.lock(`agent-enqueue:${keyDigest}`, async () => {
    const existing = await options.load(jobId);
    if (existing) {
      if (existing.enqueueIdentity?.keyDigest !== keyDigest || existing.enqueueIdentity.requestDigest !== requestDigest)
        throw new PlatformAgentError("agent job idempotency key was already used for a different request", 409);
      return existing;
    }
    return options.save({ ...job, jobId, enqueueIdentity: { keyDigest, requestDigest } });
  });
}
