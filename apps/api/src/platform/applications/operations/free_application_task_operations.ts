import {freeApplicationExecuteOperations} from "./free_application_execute_operations.js";
import { z } from "zod";
import { createHash } from "node:crypto";
import { PLATFORM_FREE_APPLICATION_RESOURCE_TYPE } from "#shared/applications";
import type { PlatformOperationDefinition, PlatformOperationJobRef, PlatformOperationOwner } from "#shared/platform-operations";
import type { FreeApplicationContext } from "../runtime/free_application_context.js";
import { freeApplicationJobRequestSchema, type FreeApplicationJob, type FreeApplicationJobScope } from "../jobs/free_application_job_contract.js";
import { getFreeApplicationTaskService } from "../tasks/free_application_task_service.js";
import { FreeApplicationTaskError } from "../tasks/free_application_task_error.js";
import { PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution } from "../../operations/platform_operation_registry.js";
import { canonicalApplicationJson } from "../runtime/free_application_json.js";
import { resolvePublishedFreeApplicationAuthority } from "../access/free_application_authority.js";

import { FREE_APPLICATION_TASK_PROVIDER, FREE_APPLICATION_TASK_OPERATIONS } from "../tasks/free_application_task_contract.js";
export { FREE_APPLICATION_TASK_PROVIDER, FREE_APPLICATION_TASK_OPERATIONS } from "../tasks/free_application_task_contract.js";
type Action = keyof typeof FREE_APPLICATION_TASK_OPERATIONS;
const id = { type: "string", minLength: 1, maxLength: 256 }, sha = { type: "string", pattern: "^[a-f0-9]{64}$" };
const timestamp = { type: "string", format: "date-time" };
const pinProperties = { expectedApplicationVersion: { type: "integer", minimum: 1 }, expectedArtifactSha256: sha };
const pinKeys = ["expectedApplicationVersion", "expectedArtifactSha256"];
const jobSchema = { type: "object", additionalProperties: false,
  required: ["provider", "jobId", "status", "attempt", "createdAt", "updatedAt"], properties: {
    provider: { const: FREE_APPLICATION_TASK_PROVIDER }, jobId: id, status: { enum: ["queued", "running", "completed", "failed", "canceled"] },
    attempt: { type: "integer", minimum: 0 }, createdAt: timestamp, updatedAt: timestamp, cancellationRequestedAt: timestamp, cancellationCompletedAt: timestamp } };
const originSchema = { type: "object", additionalProperties: false,
  required: ["applicationResourceId", "applicationVersion", "artifactSha256", "agentId", "agentResourceId", "agentVersion"], properties: {
    applicationResourceId: id, applicationVersion: { type: "integer", minimum: 1 }, artifactSha256: sha, agentId: id, agentResourceId: id,
    agentVersion: { type: "integer", minimum: 1 } } };
const summaryProperties = { job: jobSchema, title: { type: "string", maxLength: 120 }, origin: originSchema,
  currentStepId: id, failure: { type: "object", additionalProperties: false, required: ["code"], properties: { code: { const: "application_task_failed" } } } };
const summarySchema = { type: "object", additionalProperties: false, required: ["job", "title", "origin"], properties: summaryProperties };
const authorityProperties = { publicationFingerprint: sha, applicationVersion: { type: "integer", minimum: 1 }, artifactSha256: sha };
const authorityKeys = ["publicationFingerprint", "applicationVersion", "artifactSha256"];
const refSchema = { type: "object", additionalProperties: false, required: ["stepId", "resultId", "sha256"], properties: { stepId: id, resultId: id, sha256: sha } };

export function freeApplicationTaskOperationContributions(context: FreeApplicationContext, owner: PlatformOperationOwner): PlatformOperationContribution[] {
  const ready = () => Boolean(context.projects && context.agents && context.tools && context.auth?.resolveObjectSecurityPrincipal
    && context.persistence?.freeApplicationAnalysis && context.persistence.withAdvisoryLock);
  const load = async (input: Readonly<Record<string, unknown>>, invocation: PlatformOperationContext, write = false) => {
    const access = invocation.access;
    if (!access.projectId || !access.resourceId || access.resourceType !== PLATFORM_FREE_APPLICATION_RESOURCE_TYPE) {
      throw new PlatformOperationError("invalid_scope", "Application tasks require an exact published application scope.", 403);
    }
    const scope: FreeApplicationJobScope = { actor: invocation.actor, organizationId: invocation.organizationId, spaceId: invocation.spaceId,
      projectId: access.projectId, applicationResourceId: access.resourceId };
    const pin = { expectedApplicationVersion: input.expectedApplicationVersion as number, expectedArtifactSha256: input.expectedArtifactSha256 as string };
    if (!invocation.operation || !invocation.surface) throw new PlatformOperationError("operation_unavailable", "Task invocation identity is unavailable.", 503);
    const {generation: _generation, ...operation} = invocation.operation;
    const nativeOptions = {access, operation, surface: invocation.surface};
    const service = getFreeApplicationTaskService(context), authority = await service.authorize(scope, pin, write ? "write" : "read", nativeOptions);
    return { scope, pin, service, authority, nativeOptions };
  };
  const existing = (Object.keys(FREE_APPLICATION_TASK_OPERATIONS) as Action[]).map((action): PlatformOperationContribution => {
    const write = action === "submit" || action === "retry" || action === "cancel";
    const admission = action === "submit" || action === "retry";
    const schema = inputSchema(action);
    const definition: PlatformOperationDefinition = { operationId: FREE_APPLICATION_TASK_OPERATIONS[action].replace(/\.v1$/u, ""),
      apiName: FREE_APPLICATION_TASK_OPERATIONS[action], version: "1.0.0", owner, title: titles[action], description: descriptions[action],
      scope: "project", resourceTypes: [PLATFORM_FREE_APPLICATION_RESOURCE_TYPE], projectAccess: write ? "write" : "read", resultAccess: "custom",
      effect: action === "cancel" ? "cancel" : admission ? "compute" : "read", execution: admission ? "job" : "sync",
      ...(write ? { job: { provider: FREE_APPLICATION_TASK_PROVIDER, action: action as "submit" | "retry" | "cancel" } } : {}),
      ...(!write ? { sdk: { target: "project_resource" as const } } : {}),
      requiredPermissions: [], allowedPrincipalSources: ["verified_session", "api_key"], surfaces: ["mcp", "http"], inputSchema: schema, outputSchema: outputSchema(action) };
    const run = async (input: Readonly<Record<string, unknown>>, invocation: PlatformOperationContext) => taskPolicy(async () => {
      invocation.signal?.throwIfAborted();
      const { scope, pin, service, authority, nativeOptions } = await load(input, invocation, write);
      invocation.signal?.throwIfAborted();
      const witness = { publicationFingerprint: authority.fingerprint, applicationVersion: authority.publication.version, artifactSha256: authority.publication.artifact.sha256 };
      if (action === "list") return { ...witness, jobs: (await service.list(scope, pin, nativeOptions)).map((job) => summary(job, scope)) };
      let job: FreeApplicationJob;
      if (action === "submit") {
        const { expectedApplicationVersion: _version, expectedArtifactSha256: _sha, ...request } = input;
        job = await service.submit(scope, pin, request, nativeOptions);
      } else if (action === "retry") job = await service.retry(scope, pin, input.jobId as string, nativeOptions);
      else if (action === "cancel") job = await service.cancel(scope, pin, input.jobId as string, nativeOptions);
      else job = await service.get(scope, pin, input.jobId as string, nativeOptions);
      const base = { ...witness, ...summary(job, scope) };
      if (action === "results" || action === "readResult") {
        const opened = action === "results" ? await service.open(scope, pin, job.jobId, nativeOptions)
          : await service.readResult(scope, pin, job.jobId, input.stepId as string, nativeOptions);
        if (action === "results") return { ...base, results: opened.results.map(({ stepId, resultId, sha256 }) => ({ stepId, resultId, sha256 })) };
        return { ...base, result: publicResult(opened.results[0]!, scope, pin.expectedApplicationVersion, job.jobId) };
      }
      return base;
    });
    return { definition, isReady: () => ready() && (!write || Boolean(context.getOriginalCredentialAuthority?.() && context.auth?.resolveModelAuthorityCredential)),
      ...(!write ? { authorizeTarget: async (_target: unknown, invocation: PlatformOperationContext) => { await resolvePublishedFreeApplicationAuthority(context, invocation); } } : {}),
      authorize: (input, invocation) => taskPolicy(async () => { await load(input, invocation, write); }),
      ...(admission ? { admit: run as NonNullable<PlatformOperationContribution["admit"]> } : { execute: run }),
      authorizeResult: (input, data, invocation) => taskPolicy(async () => {
        const { scope, pin, service, authority, nativeOptions } = await load(input, invocation, write);
        const saved = data as { publicationFingerprint?: string; job?: PlatformOperationJobRef; origin?: unknown;
          jobs?: Array<{ job: PlatformOperationJobRef; origin: unknown }>; results?: unknown;
          result?: { stepId: string; resultId: string; sha256: string; inline: boolean; value?: unknown } };
        if (saved.publicationFingerprint !== authority.fingerprint) throw new PlatformOperationError("application_changed", "Application task authority changed.", 409);
        for (const item of saved.jobs ?? (saved.job ? [{ job: saved.job, origin: saved.origin }] : [])) {
          const current = await service.get(scope, pin, item.job.jobId, nativeOptions);
          if (action === "submit" && current.idempotencyKey !== input.idempotencyKey || action !== "submit" && action !== "list" && current.jobId !== input.jobId
            || canonicalApplicationJson(item.origin) !== canonicalApplicationJson(summary(current, scope).origin)) {
            throw new PlatformOperationError("task_result_changed", "Application task receipt does not match its request.", 409);
          }
        }
        if (action === "results") {
          const current = (await service.open(scope, pin, saved.job!.jobId, nativeOptions)).results.map(({ stepId, resultId, sha256 }) => ({ stepId, resultId, sha256 }));
          if (canonicalApplicationJson(current) !== canonicalApplicationJson(saved.results)) throw new PlatformOperationError("task_result_changed", "Application task result receipts changed.", 409);
        }
        if (action === "readResult") {
          const current = (await service.readResult(scope, pin, saved.job!.jobId, saved.result!.stepId, nativeOptions)).results[0]!;
          if (saved.result!.stepId !== input.stepId || canonicalApplicationJson(publicResult(current, scope, pin.expectedApplicationVersion, saved.job!.jobId)) !== canonicalApplicationJson(saved.result)) {
            throw new PlatformOperationError("task_result_changed", "Application task result changed.", 409);
          }
        }
      }) };
  });
  return [...existing,...freeApplicationExecuteOperations(context,owner)];
}

function summary(job: FreeApplicationJob, scope: FreeApplicationJobScope) {
  const reference: PlatformOperationJobRef = { provider: FREE_APPLICATION_TASK_PROVIDER, jobId: job.jobId, status: job.status,
    attempt: job.attempts, createdAt: job.createdAt, updatedAt: job.updatedAt,
    ...(job.cancellationRequestedAt ? { cancellationRequestedAt: job.cancellationRequestedAt } : {}),
    ...(job.cancellationCompletedAt ? { cancellationCompletedAt: job.cancellationCompletedAt } : {}) };
  return { job: reference, title: job.title, origin: { applicationResourceId: scope.applicationResourceId,
    applicationVersion: job.applicationVersion, artifactSha256: job.applicationArtifactSha256, agentId: job.agentId,
    agentResourceId: job.agentResourceId, agentVersion: job.agentVersion }, ...(job.currentStepId ? { currentStepId: job.currentStepId } : {}),
    ...(job.status === "failed" ? { failure: { code: "application_task_failed" } } : {}) };
}

function publicResult(result: { stepId: string; resultId: string; sha256: string; result: unknown }, scope: FreeApplicationJobScope, version: number, jobId: string) {
  const text = canonicalApplicationJson(result.result), inline = Buffer.byteLength(text, "utf8") <= 256 * 1024;
  const path = `/api/free-apps/${encodeURIComponent(scope.applicationResourceId)}/task-jobs/${encodeURIComponent(jobId)}/open?${new URLSearchParams({ projectId: scope.projectId, version: String(version) })}`;
  return { stepId: result.stepId, resultId: result.resultId, sha256: result.sha256, publicSha256: createHash("sha256").update(text).digest("hex"), inline,
    ...(inline ? { value: result.result } : { reference: { path, method: "POST", body: {} } }) };
}

function inputSchema(action: Action): Record<string, unknown> {
  if (action === "submit") {
    const job = z.toJSONSchema(freeApplicationJobRequestSchema, { target: "draft-2020-12" });
    return { ...job, type: "object", additionalProperties: false, required: [...(job.required ?? []), ...pinKeys], properties: { ...job.properties, ...pinProperties } };
  }
  return { type: "object", additionalProperties: false, required: [...pinKeys, ...(action === "list" ? [] : ["jobId"]), ...(action === "readResult" ? ["stepId"] : [])],
    properties: { ...pinProperties, ...(action === "list" ? {} : { jobId: id }), ...(action === "readResult" ? { stepId: id } : {}) } };
}

function outputSchema(action: Action): Record<string, unknown> {
  if (action === "list") return { type: "object", additionalProperties: false, required: [...authorityKeys, "jobs"],
    properties: { ...authorityProperties, jobs: { type: "array", maxItems: 48, items: summarySchema } } };
  const result = { type: "object", additionalProperties: false, required: ["stepId", "resultId", "sha256", "publicSha256", "inline"], properties: {
    ...refSchema.properties, publicSha256: sha, inline: { type: "boolean" }, value: {}, reference: { type: "object", additionalProperties: false, required: ["path", "method", "body"],
      properties: { path: { type: "string", maxLength: 4096 }, method: { const: "POST" }, body: { type: "object", additionalProperties: false } } } } };
  return { type: "object", additionalProperties: false, required: [...authorityKeys, ...summarySchema.required,
    ...(action === "results" ? ["results"] : action === "readResult" ? ["result"] : [])], properties: { ...authorityProperties, ...summaryProperties,
      ...(action === "results" ? { results: { type: "array", maxItems: 8, items: refSchema } } : action === "readResult" ? { result } : {}) } };
}

async function taskPolicy<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); }
  catch (error) {
    if (error instanceof PlatformOperationError) throw error;
    if (error instanceof FreeApplicationTaskError) throw new PlatformOperationError("application_task_unavailable", error.publicMessage, error.status);
    throw new PlatformOperationError("application_task_unavailable", "Application task or its current authority is unavailable.", 409);
  }
}
const titles: Record<Action, string> = { submit: "Submit application task", list: "List my application tasks", status: "Read application task status",
  cancel: "Cancel application task", retry: "Retry failed application task", results: "List sealed task results", readResult: "Read a sealed task result" };
const descriptions: Record<Action, string> = {
  submit: "Durably admit an idempotent background computation under the pinned published App and Agent. The existing worker continues after this connection closes.",
  list: "List this caller's bounded task receipts without inputs, private configuration or raw errors. Older terminal receipts may expire as the domain queue is compacted.",
  status: "Read this caller's task status and original publication provenance; this does not wait for completion.",
  cancel: "Request durable cooperative cancellation of this caller's task. Running remains running until the underlying tool actually stops.",
  retry: "Admit the next bounded attempt of a failed task after rechecking current publication, Agent and sources. Existing sealed step receipts are reused.",
  results: "List result seals only after checking the completed task, current App, Agent and every source.",
  readResult: "Read one receipt-bound business result after fresh source authorization. Large output returns the existing authorized App result endpoint instead of inline bytes."
};
