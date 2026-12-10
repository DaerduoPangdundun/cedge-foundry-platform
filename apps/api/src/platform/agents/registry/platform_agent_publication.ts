import {createHash} from "node:crypto";
import type {PlatformAgentDraftRecord, PlatformAgentJobRecord, PlatformAgentPublicationPin} from "#shared/agents";
import {PlatformAgentError} from "../models/platform_agent_error.js";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([,item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b, "en")).map(([key,item]) => [key,canonical(item)]));
  return value;
}
export const agentPublicationDigest = (value: unknown) => createHash("sha256").update(JSON.stringify(canonical(value)) ?? "undefined").digest("hex");
export function agentPublicationPin(draft: PlatformAgentDraftRecord): PlatformAgentPublicationPin {
  if (draft.status !== "published" || !Number.isSafeInteger(draft.version) || draft.version < 1)
    throw new PlatformAgentError("a published Agent snapshot is required", 409);
  return {version: draft.version, digest: agentPublicationDigest(draft)};
}
export function assertAgentPublicationPin(draft: PlatformAgentDraftRecord, pin: PlatformAgentPublicationPin): void {
  const actual = agentPublicationPin(draft);
  if (actual.version !== pin.version || actual.digest !== pin.digest)
    throw new PlatformAgentError("Agent publication does not match the fixed version and digest", 409);
}
/** Private queue data is sealed at admission. Legacy jobs must be explicitly resubmitted. */
export function agentJobPublishedSnapshot(job: PlatformAgentJobRecord, current: PlatformAgentDraftRecord | null): PlatformAgentDraftRecord {
  const snapshot = job.publishedSnapshot;
  if (!snapshot || !job.publication) throw new PlatformAgentError("Agent job requires a sealed publication; resubmit the job", 409);
  assertAgentPublicationPin(snapshot, job.publication);
  if (!current || current.status !== "published" && !(current.status === "draft" && current.publishedAt) || snapshot.agentId !== job.agentId || current.agentId !== job.agentId
    || [snapshot, current].some(draft => draft.projectId !== job.projectId || draft.resourceId !== job.resourceId || draft.resourceType !== job.resourceType
      || agentPublicationDigest(draft.projectBinding) !== agentPublicationDigest(job.projectBinding)))
    throw new PlatformAgentError("Agent publication or project binding is no longer available", 409);
  return structuredClone(snapshot);
}

export function publicAgentJobRecord(job: PlatformAgentJobRecord): PlatformAgentJobRecord {
  const {publishedSnapshot: _private, modelAdmission: _modelPrivate, supervisionOwner: _owner,modelExecutionState:_modelExecution, ...visible} = job;
  return visible;
}
