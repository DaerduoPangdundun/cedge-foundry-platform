export {WORKFLOW_V2_OPERATIONS} from "./workflow_operation_v2_contract.js";
import {workflowV2Input,workflowV2Output} from "./workflow_operation_v2_contract.js";
import {workflowTaskOperation} from "./workflow_task_operation.js";
import {platformModelAccessHasAdditionalAuthority,readPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";
import {assertWorkflowReadPublication, workflowReadPublicationSet, workflowReadSdkGrant, WORKFLOW_READ_GRANT_PROVIDER, type WorkflowReadPublicationSet} from "./workflow_read_authority.js";
import type {WorkflowRunSummary} from "#shared/workflow-orchestration";
import type {PlatformOperationJobRef} from "#shared/platform-operations";
import {PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution, type PlatformOperationOwnerContribution} from "../../platform/operations/platform_operation_registry.js";
import {createPlatformOperationCursor} from "../../platform/operations/platform_operation_cursor.js";
import {WorkflowRunError} from "../workflow_run_model.js";
import type {WorkflowCatalogCursor} from "../workflow_catalog_persistence.js";
import type {PlatformExecutionCursor} from "../../platform/executions/platform_execution_kernel.js";
import {workflowOperationAuthority, workflowOperationHash, workflowOperationPublication, workflowPublicPublication, workflowPublicRun,
  requireWorkflowCredentialRunAccess, type WorkflowOperationServices, type WorkflowOperationAuthority} from "./workflow_operation_authority.js";
import {WORKFLOW_OPERATIONS, WORKFLOW_OPERATION_PROVIDER, workflowOperationInput, workflowOperationOutput, type WorkflowOperationAction} from "./workflow_operation_contract.js";
export {WORKFLOW_OPERATIONS, WORKFLOW_OPERATION_PROVIDER} from "./workflow_operation_contract.js";
export type {WorkflowOperationServices} from "./workflow_operation_authority.js";

/** Domain getters intentionally resolve the currently composed runtime for every invocation. */
export function workflowOperationContributions(services: WorkflowOperationServices,protocolVersion:1|2=1): PlatformOperationOwnerContribution {
  const owner = {kind: "platform" as const, id: "workflow", version: "1.0.0"}, cursor = createPlatformOperationCursor();
  const ready = (execution: boolean) => Boolean(services.catalog() && (!execution || services.execution()) && services.auth()?.resolveObjectSecurityPrincipal && services.projects());
  async function compatiblePublication(authority:WorkflowOperationAuthority,id:string,version:number){const publication=await workflowOperationPublication(services,authority,id,version);
    if(protocolVersion===1&&publication.definition.nodes.some(node=>node.kind==="operation"))throw new PlatformOperationError("upgrade_required","This workflow requires the v2 operation contract.",409);return publication;}
  async function readRun(authority: WorkflowOperationAuthority, runId: string, set?: WorkflowReadPublicationSet) {
    const execution = services.execution(); if (!execution) throw unavailable();
    const run = await execution.get(authority.scope, authority.actor, runId, authority.nativeOptions);
    if (run.runId !== runId) throw new PlatformOperationError("workflow_run_changed", "Workflow run binding changed.", 409);
    const publication = await compatiblePublication(authority, run.workflowId, run.workflowVersion);
    requireWorkflowCredentialRunAccess(authority, run, publication);
    if (set && run.requesterId !== authority.actor) throw new PlatformOperationError("workflow_run_forbidden", "This read grant only permits its caller’s own runs.", 403);
    assertWorkflowReadPublication(set, run.workflowId, run.workflowVersion, publication.digest);
    return envelope(run, authority, workflowPublicPublication(publication));
  }
  async function page(action: "catalog" | "runs", input: Readonly<Record<string, unknown>>, authority: WorkflowOperationAuthority, set?: WorkflowReadPublicationSet) {
    const limit = input.limit as number | undefined ?? 25, view = input.view as "mine" | "reviews" | undefined ?? "mine";
    if (set && action === "runs" && view !== "mine") throw new PlatformOperationError("workflow_run_forbidden", "This read grant only permits the caller’s own runs.", 403);
    const binding = workflowOperationHash({action, fingerprint: authority.fingerprint, ...(action === "runs" ? {view} : {})});
    let position = input.cursor ? JSON.parse(cursor.decode(binding, input.cursor as string)) : undefined;
    const seen = new Set<string>(), items: unknown[] = [];
    const next = (more: boolean) => ({items, page: {limit, nextCursor: more ? cursor.encode(binding, JSON.stringify(position)) : null}});
    for (let scan = 0; scan < 20; scan++) {
      if (action === "catalog") {
        const catalog = services.catalog(); if (!catalog) throw unavailable();
        const source = await catalog.list(authority.scope, 100, position as WorkflowCatalogCursor | undefined);
        for (const [index, item] of source.items.entries()) {
          position = {updatedAt: item.updatedAt, workflowId: item.workflowId};
          if (item.publishedVersion !== null && item.publishedVersion > 0) {
            const publication = await catalog.getVersion(authority.scope, item.workflowId, item.publishedVersion);
            if (publication && !(protocolVersion===1&&publication.definition.nodes.some(node=>node.kind==="operation"))) items.push(workflowPublicPublication(await compatiblePublication(authority, item.workflowId, item.publishedVersion)));
          }
          if (items.length === limit) return next(index + 1 < source.items.length || Boolean(source.nextCursor));
        }
        if (!source.nextCursor) return next(false); position = source.nextCursor;
      } else {
        const execution = services.execution(); if (!execution) throw unavailable();
        const source = await execution.list(authority.scope, authority.actor, view, 100, position as PlatformExecutionCursor | undefined, authority.nativeOptions);
        for (const [index, item] of source.items.entries()) {
          position = {updatedAt: item.updatedAt, executionId: `workflow/run/${item.runId}`};
          try {items.push(await readRun(authority, item.runId, set));}
          catch (error) {if (!(error instanceof PlatformOperationError && ["workflow_run_forbidden", "workflow_publication_not_granted", "upgrade_required"].includes(error.code))) throw error;}
          if (items.length === limit) return next(index + 1 < source.items.length || Boolean(source.nextCursor));
        }
        if (!source.nextCursor) return next(false); position = source.nextCursor;
      }
      const marker = JSON.stringify(position);
      if (seen.has(marker)) throw new PlatformOperationError("workflow_page_unavailable", "Workflow directory repeated a page position.", 409);
      seen.add(marker);
    }
    return next(true);
  }
  const operations = (Object.keys(WORKFLOW_OPERATIONS) as WorkflowOperationAction[]).map((action): PlatformOperationContribution => {
    const mutation = ["start", "cancel", "retry"].includes(action), admission = action === "start" || action === "retry";
    const execute = (input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) => policy(async () => {
      if(protocolVersion===2&&(platformModelAccessHasAdditionalAuthority(context.access)||readPlatformModelAccessContext(context.access)?.authorizeModel))throw new PlatformOperationError("workflow_auxiliary_forbidden","Workflow v2 does not support auxiliary delegation.",403);
      const authority = await workflowOperationAuthority(services, context, mutation, admission);
      const set = !mutation && input.expectedPublicationSetSha256 ? await workflowReadPublicationSet(services, context) : undefined;
      if (set && input.expectedPublicationSetSha256 !== set.publicationSetSha256) throw new PlatformOperationError("workflow_publication_changed", "Workflow publication set changed.", 409);
      if (action === "publication") assertWorkflowReadPublication(set, input.workflowId as string, input.version as number);
      const witness = {authorityFingerprint: authority.fingerprint, requestFingerprint: workflowOperationHash({action, input, actor: authority.actor, scope: authority.scope})};
      if (action === "catalog" || action === "runs") return {...witness, ...await page(action, input, authority, set)};
      if (action === "publication") return {...witness, publication: workflowPublicPublication(await compatiblePublication(authority, input.workflowId as string, input.version as number))};
      const execution = services.execution(); if (!execution) throw unavailable(); context.signal?.throwIfAborted();
      if (action === "status") return {...witness, ...await readRun(authority, input.runId as string, set)};
      if (action === "result") {
        const envelope = await readRun(authority, input.runId as string, set);
        const result = await execution.readResult(authority.scope, authority.actor, input.runId as string, authority.nativeOptions, {nodeId: input.nodeId as string | undefined});
        if (result.runId !== envelope.run.runId || result.workflowId !== envelope.run.workflowId || result.workflowVersion !== envelope.run.workflowVersion
          || result.definitionDigest !== envelope.publication.digest) throw new PlatformOperationError("workflow_result_changed", "Workflow result publication changed.", 409);
        return {...witness, ...envelope, result};
      }
      const publication = action === "start" ? await compatiblePublication(authority, input.workflowId as string, input.version as number)
        : await (async () => {const run = await execution.get(authority.scope, authority.actor, input.runId as string, authority.nativeOptions);
          return compatiblePublication(authority, run.workflowId, run.workflowVersion);})();
      if (action !== "cancel" && publication.definition.nodes.some(node => (node.kind === "agent" || node.kind === "logic")
        && !authority.principal.permissions.includes(`${node.kind}.run`))) throw new PlatformOperationError("workflow_execution_forbidden", "Workflow execution permission is unavailable.", 403);
      const run = action === "start" ? await execution.start(authority.scope, authority.actor, {workflowId: input.workflowId as string,
        version: input.version as number, idempotencyKey: input.idempotencyKey as string, input: input.input}, authority.nativeOptions)
        : action === "cancel" ? await execution.cancel(authority.scope, authority.actor, input.runId as string, input.expectedRevision as number, authority.nativeOptions)
        : await execution.retry(authority.scope, authority.actor, input.runId as string, input.expectedRevision as number, authority.nativeOptions);
      if (run.workflowId !== publication.definition.id || run.workflowVersion !== publication.version) throw new PlatformOperationError("workflow_run_changed", "Workflow run publication changed.", 409);
      return {...witness, ...envelope(run, authority, workflowPublicPublication(publication))};
    });
    return {definition: {operationId: WORKFLOW_OPERATIONS[action].replace(/\.v1$/u, ""), apiName: protocolVersion===1?WORKFLOW_OPERATIONS[action]:WORKFLOW_OPERATIONS[action].replace(/\.v1$/u,".v2"), version: protocolVersion===1?"1.0.0":"2.0.0", owner,
      title: titles[action], description: descriptions[action], scope: "project", projectAccess: mutation ? "write" : "read", resultAccess: "custom",
      effect: admission ? "execute" : action === "cancel" ? "cancel" : "read", execution: admission ? "job" : "sync",
      ...(mutation ? {job: {provider: WORKFLOW_OPERATION_PROVIDER, action: action === "start" ? "submit" as const : action as "cancel" | "retry"}} : {}),
      requiredPermissions: [], allowedPrincipalSources: protocolVersion===2 || mutation || action === "result" ? ["verified_session"] : ["verified_session", "api_key", "mcp_oauth"],
      surfaces: ["mcp", "http"],
      ...(!mutation&&protocolVersion===1 ? {sdk: {target: "project" as const, authority: {provider: WORKFLOW_READ_GRANT_PROVIDER}, requestPins: {expectedPublicationSetSha256: "publicationSetSha256"}}} : {}),
      inputSchema: protocolVersion===1?workflowOperationInput(action):workflowV2Input(action), outputSchema: protocolVersion===1?workflowOperationOutput(action):workflowV2Output(action)}, isReady: () => ready(action !== "catalog" && action !== "publication") && (action !== "result" || typeof services.execution()?.readResult === "function"),
      // Shared authorization also runs for saved receipts: dispatch is checked only at admission.
      authorize: (input, context) => policy(async () => {
        if(protocolVersion===2&&(platformModelAccessHasAdditionalAuthority(context.access)||readPlatformModelAccessContext(context.access)?.authorizeModel))throw new PlatformOperationError("workflow_auxiliary_forbidden","Workflow v2 does not support auxiliary delegation.",403);
        await workflowOperationAuthority(services, context, mutation, false);
        if (!mutation && input.expectedPublicationSetSha256) {
          const current = await workflowReadPublicationSet(services, context);
          if (input.expectedPublicationSetSha256 !== current.publicationSetSha256) throw new PlatformOperationError("workflow_publication_changed", "Workflow publication set changed.", 409);
        }
      }),
      ...(!mutation&&protocolVersion===1 ? {authorizeTarget: (target, context) => policy(async () => {await workflowReadSdkGrant(services, target, undefined, context);}),
        resolveSdkGrant: (target, requested, context) => policy(() => workflowReadSdkGrant(services, target, requested, context))} : {}),
      ...(admission ? {admit: execute as NonNullable<PlatformOperationContribution["admit"]>} : {execute}),
      authorizeResult: (input, data, context) => policy(async () => {
        if(protocolVersion===2&&(platformModelAccessHasAdditionalAuthority(context.access)||readPlatformModelAccessContext(context.access)?.authorizeModel))throw new PlatformOperationError("workflow_auxiliary_forbidden","Workflow v2 does not support auxiliary delegation.",403);
        const authority = await workflowOperationAuthority(services, context, mutation, false), saved = data as Record<string, any>;
        const set = !mutation && input.expectedPublicationSetSha256 ? await workflowReadPublicationSet(services, context) : undefined;
        if (set && input.expectedPublicationSetSha256 !== set.publicationSetSha256) throw new PlatformOperationError("workflow_publication_changed", "Workflow publication set changed.", 409);
        if (saved.authorityFingerprint !== authority.fingerprint || saved.requestFingerprint !== workflowOperationHash({action, input, actor: authority.actor, scope: authority.scope})) {
          throw new PlatformOperationError("workflow_authority_changed", "Workflow result authority changed.", 409);
        }
        const publications = action === "catalog" ? saved.items : action === "runs" ? saved.items.map((item: any) => item.publication) : [saved.publication];
        for (const old of publications) {
          assertWorkflowReadPublication(set, old.workflowId, old.version, old.digest);
          const current = workflowPublicPublication(await compatiblePublication(authority, old.workflowId, old.version));
          if (workflowOperationHash(current) !== workflowOperationHash(old)) throw new PlatformOperationError("workflow_publication_changed", "Workflow publication changed.", 409);
        }
        const runs = action === "runs" ? saved.items : saved.run ? [saved] : [];
        for (const old of runs) {
          if (action === "status" || action === "result" || action === "cancel" || action === "retry") {
            if (old.run.runId !== input.runId) throw new PlatformOperationError("workflow_run_changed", "Workflow run request changed.", 409);
          }
          const current = await readRun(authority, old.run.runId, set);
          if (action === "result") {
            const result = await services.execution()!.readResult(authority.scope, authority.actor, old.run.runId, authority.nativeOptions, {nodeId: input.nodeId as string | undefined});
            if (workflowOperationHash(result) !== workflowOperationHash(saved.result)) throw new PlatformOperationError("workflow_result_changed", "Workflow outputs or source authorization changed.", 409);
          }
          if (!mutation && workflowOperationHash(current) !== workflowOperationHash({publication: old.publication, run: old.run, job: old.job})) throw new PlatformOperationError("workflow_run_changed", "Workflow run state changed; refresh status.", 409);
          if (workflowOperationHash(current.publication) !== workflowOperationHash(old.publication)) throw new PlatformOperationError("workflow_publication_changed", "Workflow run publication changed.", 409);
        }
      })};
  });
  return {owner,operations:protocolVersion===1?[...operations,...workflowOperationContributions(services,2).operations,workflowTaskOperation(services,owner)]:operations};
}
function envelope(run: WorkflowRunSummary, authority: WorkflowOperationAuthority, publication: ReturnType<typeof workflowPublicPublication>) {
  const job: PlatformOperationJobRef = {provider: WORKFLOW_OPERATION_PROVIDER, jobId: run.runId,
    status: run.status === "ready" ? "queued" : run.status === "invoking" ? "running" : run.status === "waiting_approval" || run.status === "waiting_native" ? "waiting" : run.status,
    attempt: run.attempt, createdAt: run.createdAt, updatedAt: run.updatedAt,
    ...(run.cancellationRequestedAt ? {cancellationRequestedAt: run.cancellationRequestedAt} : {}),
    ...(run.cancellationCompletedAt ? {cancellationCompletedAt: run.cancellationCompletedAt} : {})};
  return {publication, run: workflowPublicRun(run, authority), job};
}
const unavailable = () => new PlatformOperationError("workflow_unavailable", "Workflow services are unavailable.", 503);
async function policy<T>(work: () => Promise<T>): Promise<T> {
  try {return await work();} catch (error) {
    if (error instanceof PlatformOperationError) throw error;
    if (error instanceof WorkflowRunError) {
      const status = error.code === "result_payload_limit" ? 413 : error.code === "result_node_unavailable" || /not_found|version_unavailable/.test(error.code) ? 404 : /authority_unavailable/.test(error.code) ? 503
        : /forbidden|requester_unavailable/.test(error.code) ? 403 : /archived/.test(error.code) ? 410 : /invalid|payload_limit/.test(error.code) ? 400 : 409;
      throw new PlatformOperationError(error.code, "Workflow request or its current authority is unavailable.", status);
    }
    const status = (error as {status?: unknown} | null)?.status;
    throw new PlatformOperationError("workflow_unavailable", "Workflow request or its current authority is unavailable.", typeof status === "number" && status >= 400 && status <= 599 ? status : 409);
  }
}
const titles: Record<WorkflowOperationAction, string> = {catalog: "List published workflows", publication: "Inspect a workflow publication", runs: "List visible workflow runs",
  status: "Read workflow run status", result: "Read verified workflow outputs", start: "Start a published workflow", cancel: "Cancel my workflow run", retry: "Retry my failed workflow run"};
const descriptions: Record<WorkflowOperationAction, string> = {catalog: "List fixed published workflow metadata; unpublished drafts and business inputs are excluded.",
  publication: "Read safe metadata for an exact published workflow version, without private node inputs or raw definitions.", runs: "List this caller's runs or currently authorized reviewer runs using a bound page cursor.",
  status: "Read a currently authorized run summary and publication seal without business payloads.", result: "Read bounded completed native outputs, or a directory followed by a selected node, only through the original session and current downstream source receipts. Auxiliary SDK authorization remains exact; OAuth cannot take over the original session.", start: "Durably admit a fixed-version workflow that may perform business actions. Only verified user sessions are supported.",
  cancel: "Request cooperative cancellation; an in-flight business action must settle before cancellation completes.", retry: "Retry a failed run under current session authority while retaining completed steps. Uncertain external effects cannot be retried."};
