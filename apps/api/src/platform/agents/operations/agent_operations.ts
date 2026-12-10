import {copyPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import type {PlatformAgentJobRecord, PlatformAgentRunJobEnqueueRequest} from "#shared/agents";
import type {PlatformOperationJobRef} from "#shared/platform-operations";
import {PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution, type PlatformOperationOwnerContribution} from "../../operations/platform_operation_registry.js";
import {createPlatformOperationCursor} from "../../operations/platform_operation_cursor.js";
import {agentPublicationDigest} from "../registry/platform_agent_publication.js";
import {agentOperationAuthority, agentOperationDraft, agentOperationPublication, agentPublicJob, assertAgentJobCaller, type AgentOperationAuthority, type AgentOperationServices} from "./agent_operation_authority.js";
import {AGENT_OPERATIONS, AGENT_OPERATION_PROVIDER, agentOperationInput, agentOperationOutput, type AgentOperationAction} from "./agent_operation_contract.js";
export {AGENT_OPERATIONS, AGENT_OPERATION_PROVIDER} from "./agent_operation_contract.js";
export type {AgentOperationServices} from "./agent_operation_authority.js";

/** Delegates admission/execution to the existing durable Agent service and queue. */
export function agentOperationContributions(services: AgentOperationServices): PlatformOperationOwnerContribution {
  const owner = {kind: "platform" as const, id: "agent", version: "1.0.0"}, cursor = createPlatformOperationCursor();
  const ready = () => Boolean(services.agents() && services.auth()?.resolveObjectSecurityPrincipal && services.projects()?.getResource);
  function readContext(authority:AgentOperationAuthority,context:PlatformOperationContext){
    const objectAccess={...authority.scope,mode:"read" as const,principal:authority.principal,
      datasourceAccess:{source:"project_acl" as const,projectIds:[authority.scope.projectId],verifiedAt:new Date().toISOString()}};
    copyPlatformModelAccessContext(context.access,objectAccess);return {principal:authority.principal,projectAccess:authority.projectAccess,objectAccess};
  }
  async function readJob(authority: AgentOperationAuthority, agentId: string, jobId: string,context:PlatformOperationContext) {
    const job = await services.agents()!.getJob(agentId, jobId, {...authority.scope, actor: authority.actor, actorGroups: authority.principal.groups},readContext(authority,context));
    assertAgentJobCaller(job, authority, agentId); return structuredClone(job);
  }
  async function page(input: Readonly<Record<string, unknown>>, authority: AgentOperationAuthority,context:PlatformOperationContext) {
    const agentId = input.agentId as string, limit = input.limit as number | undefined ?? 25;
    const binding = agentPublicationDigest({agentId, fingerprint: authority.fingerprint});
    let position = input.cursor ? JSON.parse(cursor.decode(binding, input.cursor as string)) : undefined;
    const items: ReturnType<typeof envelope>[] = [], seen = new Set<string>();
    const finish = (more: boolean) => ({items, page: {limit, nextCursor: more ? cursor.encode(binding, JSON.stringify(position)) : null}});
    for (let scan = 0; scan < 20; scan++) {
      const source = await services.agents()!.listJobs(agentId, 100, {...authority.scope, actor: authority.actor, ...(position ? {jobCursor: position} : {})},readContext(authority,context));
      for (const [index, row] of source.jobs.entries()) {
        position = {updatedAt: row.updatedAt, jobId: row.jobId};
        try {assertAgentJobCaller(row, authority, agentId); items.push(envelope(row, authority));}
        catch (error) {if (!(error instanceof PlatformOperationError && error.code === "agent_job_unavailable")) throw error;}
        if (items.length === limit) return finish(index + 1 < source.jobs.length || Boolean(source.page?.nextCursor));
      }
      if (!source.page?.nextCursor) return finish(false);
      position = source.page.nextCursor;
      const key = JSON.stringify(position); if (seen.has(key)) throw new PlatformOperationError("agent_page_unavailable", "Agent job directory repeated a page position.", 409);
      seen.add(key);
    }
    return finish(true);
  }
  return {owner, operations: (Object.keys(AGENT_OPERATIONS) as AgentOperationAction[]).map((action): PlatformOperationContribution => {
    const mutation = ["submit", "cancel", "retry"].includes(action), admission = action === "submit" || action === "retry";
    const execute = (input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) => policy(async () => {
      const authority = await agentOperationAuthority(services, context, mutation), agentId = input.agentId as string;
      await agentOperationDraft(services, authority, agentId);
      const witness = {authorityFingerprint: authority.fingerprint,
        requestFingerprint: agentPublicationDigest({action, input, actor: authority.actor, scope: authority.scope})};
      if (action === "publication") return {...witness, publication: (await agentOperationPublication(services, authority, agentId)).publication};
      if (action === "list") return {...witness, ...await page(input, authority,context)};
      context.signal?.throwIfAborted();
      const agents = services.agents()!;
      let job: PlatformAgentJobRecord;
      if (action === "submit") {
        const {publication} = await agentOperationPublication(services, authority, agentId);
        const expected = input.publication as {version: number; digest: string};
        if (expected.version !== publication.version || expected.digest !== publication.digest)
          throw new PlatformOperationError("agent_publication_changed", "Agent publication changed; inspect it again.", 409);
        const admittedAccess = {...authority.scope, mode: "read" as const, principal: authority.principal};
        copyPlatformModelAccessContext(context.access, admittedAccess);
        job = (await agents.enqueueRunJob(agentId, {...authority.scope, projectBinding: authority.scope, actor: authority.actor, expectedPublication: expected,
          input: input.input as string, idempotencyKey: input.idempotencyKey as string,
          ...(input.parameterInputs ? {parameterInputs: input.parameterInputs as PlatformAgentRunJobEnqueueRequest["parameterInputs"]} : {}),
          ...(typeof input.dryRun === "boolean" ? {dryRun: input.dryRun} : {})},
          {principal: authority.principal, objectAccess: admittedAccess})).job;
      } else {
        job = await readJob(authority, agentId, input.jobId as string,context);
        if (action === "cancel") job = (await agents.cancelJob(agentId, job.jobId, {...authority.scope, projectBinding: authority.scope, actor: authority.actor},readContext(authority,context))).job;
        if (action === "retry") {
          if (!agents.recoverFailedRunJob || !agentPublicJob(job, authority).canRetry || input.expectedUpdatedAt !== job.updatedAt)
            throw new PlatformOperationError("agent_retry_forbidden", "This Agent job cannot be safely retried.", 409);
          job = (await agents.recoverFailedRunJob(agentId, job.jobId, {...authority.scope, projectBinding: authority.scope, actor: authority.actor,
            expectedUpdatedAt: input.expectedUpdatedAt as string, totalAttemptLimit: job.attempts + 1},readContext(authority,context))).job;
        }
      }
      assertAgentJobCaller(job, authority, agentId);
      const result = action === "result" ? await readResult(authority, agentId, job.jobId,context) : undefined;
      return {...witness, publication: jobPublication(job), ...envelope(job, authority), ...(result ? {result} : {})};
    });
    async function readResult(authority: AgentOperationAuthority, agentId: string, jobId: string,context:PlatformOperationContext) {
      const agents = services.agents();
      if (!agents?.readJobResult || !authority.principal.permissions.includes("agent.run"))
        throw new PlatformOperationError("agent_result_unavailable", "Agent result authorization is unavailable.", 403);
      return agents.readJobResult(agentId,jobId,{...authority.scope,actor:authority.actor},readContext(authority,context));
    }
    return {definition: {operationId: AGENT_OPERATIONS[action].replace(/\.v1$/u, ""), apiName: AGENT_OPERATIONS[action], version: "1.0.0", owner,
      title: titles[action], description: descriptions[action], scope: "project", resourceTypes: ["runtime-agent"],
      projectAccess: mutation ? "write" : "read", resultAccess: "custom", effect: admission ? "execute" : action === "cancel" ? "cancel" : "read",
      execution: admission ? "job" : "sync", ...(mutation ? {job: {provider: AGENT_OPERATION_PROVIDER, action: action === "submit" ? "submit" as const : action as "cancel" | "retry"}} : {}),
      allowedPrincipalSources: mutation ? ["verified_session"] : ["verified_session", "api_key"], requiredPermissions: mutation || action === "result" ? ["agent.run"] : [],
      surfaces: ["mcp", "http"], inputSchema: agentOperationInput(action), outputSchema: agentOperationOutput(action)}, isReady: ready,
      authorize: (input, context) => policy(async () => {
        const authority = await agentOperationAuthority(services, context, mutation);
        if (typeof input.agentId === "string") await agentOperationDraft(services, authority, input.agentId);
        else {
          const page = await services.agents()!.list(2, {...authority.scope, actor: authority.actor, actorGroups: authority.principal.groups});
          const published = page.items.filter(draft => draft.status === "published" || draft.publishedAt);
          if (published.length !== 1) throw new PlatformOperationError("agent_publication_unavailable", "A published Agent is required in this resource.", 404);
          if (action === "publication" || action === "submit") await agentOperationPublication(services, authority, published[0]!.agentId);
        }
      }),
      ...(admission ? {admit: execute as unknown as NonNullable<PlatformOperationContribution["admit"]>} : {execute}),
      authorizeResult: (input, output, context) => policy(async () => {
        const authority = await agentOperationAuthority(services, context, mutation), saved = output as Record<string, any>;
        if (saved.authorityFingerprint !== authority.fingerprint || saved.requestFingerprint !== agentPublicationDigest({action, input, actor: authority.actor, scope: authority.scope}))
          throw new PlatformOperationError("agent_authority_changed", "Agent result authority changed.", 409);
        await agentOperationDraft(services, authority, input.agentId as string);
        if (action === "publication") {
          const {publication} = await agentOperationPublication(services, authority, input.agentId as string);
          if (agentPublicationDigest(publication) !== agentPublicationDigest(saved.publication))
            throw new PlatformOperationError("agent_publication_changed", "Agent publication changed; refresh the result.", 409);
        }
        for (const old of action === "list" ? saved.items : saved.summary ? [saved] : []) {
          if (action !== "list" && action !== "submit" && old.summary.jobId !== input.jobId)
            throw new PlatformOperationError("agent_job_changed", "Agent result request binding changed.", 409);
          const current = await readJob(authority, input.agentId as string, old.summary.jobId,context);
          if (action === "submit") {
            const keyed = await services.agents()!.getJobByEnqueueKey?.(input.agentId as string, input.idempotencyKey as string, {...authority.scope, actor: authority.actor}, input.publication as {version: number; digest: string});
            if (keyed?.jobId !== current.jobId || agentPublicationDigest(current.publication) !== agentPublicationDigest(input.publication))
              throw new PlatformOperationError("agent_job_changed", "Agent admission request binding changed.", 409);
          }
          if (action !== "list" && agentPublicationDigest(jobPublication(current)) !== agentPublicationDigest(saved.publication))
            throw new PlatformOperationError("agent_publication_changed", "Agent job publication binding changed.", 409);
          if (agentPublicationDigest(current.publication) !== agentPublicationDigest(old.summary.publication)
            || !mutation && agentPublicationDigest(envelope(current, authority)) !== agentPublicationDigest({summary: old.summary, job: old.job}))
            throw new PlatformOperationError("agent_job_changed", "Agent job changed; refresh its status.", 409);
        }
        if (action === "result" && agentPublicationDigest(await readResult(authority, input.agentId as string, input.jobId as string,context)) !== agentPublicationDigest(saved.result))
          throw new PlatformOperationError("agent_result_changed", "Agent result changed during authorization.", 409);
      })};
  })};
}
const jobPublication = (job: PlatformAgentJobRecord) => ({agentId: job.agentId, ...job.publication!});
function envelope(job: PlatformAgentJobRecord, authority: AgentOperationAuthority) {
  const summary = agentPublicJob(job, authority);
  const ref: PlatformOperationJobRef = {provider: AGENT_OPERATION_PROVIDER, jobId: job.jobId, status: summary.status, attempt: job.attempts,
    createdAt: job.createdAt, updatedAt: job.updatedAt, ...(summary.cancellationRequestedAt ? {cancellationRequestedAt: summary.cancellationRequestedAt} : {}),
    ...(summary.cancellationCompletedAt ? {cancellationCompletedAt: summary.cancellationCompletedAt} : {})};
  return {summary, job: ref};
}
async function policy<T>(work: () => Promise<T>): Promise<T> {
  try {return await work();} catch (error) {if (error instanceof PlatformOperationError) throw error;
    const status = (error as {status?: number})?.status;
    throw new PlatformOperationError("agent_request_unavailable", "Agent request or its current authorization is unavailable.",
      typeof status === "number" && status >= 400 && status <= 599 ? status : 409);}
}
const titles: Record<AgentOperationAction, string> = {publication: "Inspect a published Agent", submit: "Run a published Agent", list: "List my Agent jobs",
  status: "Read my Agent job status", cancel: "Stop my Agent job", retry: "Retry a safely failed Agent job", result: "Read my Agent result"};
const descriptions: Record<AgentOperationAction, string> = {publication: "Inspect safe metadata and an exact publication seal without prompts, bindings or private defaults.",
  submit: "Durably admit a fixed published Agent snapshot. The existing worker may perform business actions; only verified sessions can submit.",
  list: "List this caller's Agent run jobs in the exact resource with a signed bounded cursor.", status: "Read a current job summary without private input, tool configuration or execution trace.",
  cancel: "Request cooperative cancellation. In-flight actions must settle before the worker acknowledges completion.",
  retry: "Grant one more attempt only with affirmative evidence that business execution has not started or committed. Unknown effects remain blocked.",
  result: "Read business answer and structured output only after fresh publication, caller and supported sealed source authorization."};
