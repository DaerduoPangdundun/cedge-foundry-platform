import type {PlatformOperationDefinition, PlatformOperationSdkAuthoritySnapshot, PlatformOperationTarget} from "#shared/platform-operations";
import {MODEL_RESOURCE_TYPE, MODEL_TRAINING_JOB_RESOURCE_TYPE} from "#shared";
import {type PlatformOperationContext, type PlatformOperationContribution, type PlatformOperationOwnerContribution, PlatformOperationError} from "../../operations/platform_operation_registry.js";
import {platformOperationAuthorityDigest as hash} from "../../operations/platform_operation_project_authority.js";
import {createPlatformOperationCursor} from "../../operations/platform_operation_cursor.js";
import {MODEL_STUDIO_OPERATIONS, modelStudioOperationInput, modelStudioOperationOutput, type ModelStudioOperationAction} from "./model_studio_operation_contract.js";
import {modelStudioOperationAuthority as authority, modelStudioOperationSources as sources, modelStudioOperationUnavailable as unavailable,
  publicModelStudioModel, publicModelStudioVersion, publicModelStudioJob, type ModelStudioOperationServices} from "./model_studio_operation_sources.js";
export {MODEL_STUDIO_OPERATIONS} from "./model_studio_operation_contract.js";
export type {ModelStudioOperationServices} from "./model_studio_operation_sources.js";
const projectProvider = "platform.model-studio.project.v1", modelProvider = "platform.model-studio.model.v1", jobProvider = "platform.model-studio.training-job.v1";

/** Native stored-model reads. Worker polling, promotion and execution remain separate domain effects. */
export function modelStudioOperationContributions(services: ModelStudioOperationServices): PlatformOperationOwnerContribution {
  const owner = {kind: "platform" as const, id: "model-studio", version: "1.0.0"}, cursors = createPlatformOperationCursor();
  const cursorBinding = (action: ModelStudioOperationAction, input: Readonly<Record<string, unknown>>, fingerprint: string, selectionSha256: string) => {
    const {cursor: _cursor, ...query} = input;
    return hash({action, query, fingerprint, selectionSha256});
  };
  async function read(action: ModelStudioOperationAction, input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
    const current = await authority(services, context, action), snapshot = await sources(services, current, context, action, input);
    const models = snapshot.models.map(model => publicModelStudioModel(model, snapshot));
    const jobs = snapshot.jobs.map(job => publicModelStudioJob(job, snapshot));
    const selectedModel = models.find(model => model.modelId === input.modelId), selectedJob = jobs.find(job => job.jobId === input.jobId);
    if (["model", "versions", "version"].includes(action) && (!selectedModel || input.modelSha256 !== undefined && input.modelSha256 !== selectedModel.sha256))
      return unavailable("The selected model snapshot is unavailable; refresh its pin.", selectedModel ? 409 : 404);
    if (action === "trainingJob" && (!selectedJob || input.sha256 !== undefined && input.sha256 !== selectedJob.sha256))
      return unavailable("The selected training snapshot is unavailable; refresh its pin.", selectedJob ? 409 : 404);
    const selectionSha256 = hash(action === "trainingJob" ? selectedJob : action === "trainingJobs" ? jobs : selectedModel ?? models);
    const key = cursorBinding(action, input, current.fingerprint, selectionSha256);
    function page<T>(items: T[], identity: (item: T) => string) {
      const limit = input.limit as number | undefined ?? 25, position = input.cursor ? cursors.decode(key, String(input.cursor)) : undefined;
      const ordered = [...items].sort((a, b) => identity(a) < identity(b) ? -1 : identity(a) > identity(b) ? 1 : 0);
      const remaining = ordered.filter(item => !position || identity(item) > position), selected = remaining.slice(0, limit);
      return {items: selected, page: {limit, nextCursor: remaining.length > selected.length ? cursors.encode(key, identity(selected.at(-1)!)) : null}};
    }
    let value: unknown;
    if (action === "models") value = page(models, model => model.modelId);
    else if (action === "model") value = {model: selectedModel};
    else if (action === "versions" || action === "version") {
      const native = snapshot.models.find(model => model.modelId === input.modelId)!;
      if (native.versions.some(version => version.modelId !== native.modelId)
        || new Set(native.versions.map(version => version.versionId)).size !== native.versions.length)
        return unavailable("The model version binding is inconsistent.");
      const versions = native.versions.map(publicModelStudioVersion);
      if (action === "versions") value = {model: selectedModel, ...page(versions, version => version.versionId)};
      else {
        const version = versions.find(version => version.versionId === input.versionId);
        if (!version) return unavailable("The selected model version is unavailable.", 404);
        value = {model: selectedModel, version};
      }
    } else if (action === "trainingJobs") value = {...page(jobs, job => job.jobId), coverage: {mode: "native_retained_window", complete: false}};
    else value = {job: selectedJob};
    context.signal?.throwIfAborted();
    if ((await authority(services, context, action)).fingerprint !== current.fingerprint) return unavailable("Model Studio permissions changed during the read.");
    return {authorityFingerprint: current.fingerprint, selectionSha256, value};
  }
  function comparable(result: Awaited<ReturnType<typeof read>>) {
    const copy = structuredClone(result), page = (copy.value as {page?: {nextCursor: string | null}})?.page;
    // Response cursors are short-lived navigation tokens, not permanent source
    // evidence. Fresh rows, full selection SHA and the exact page boundary are
    // compared below; an input cursor still undergoes normal expiry validation.
    if (page?.nextCursor) page.nextCursor = "more";
    return copy;
  }
  async function grant(action: ModelStudioOperationAction, target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) {
    const current = await authority(services, context, action);
    let snapshot: PlatformOperationSdkAuthoritySnapshot;
    if (action === "models" || action === "trainingJobs") {
      if (target.kind !== "project" || current.resource) return unavailable("This directory requires its actual project target.", 403);
      snapshot = {provider: projectProvider, revision: current.fingerprint, values: {projectId: current.project!.projectId}};
    } else {
      const type = action === "trainingJob" ? MODEL_TRAINING_JOB_RESOURCE_TYPE : MODEL_RESOURCE_TYPE;
      if (target.kind !== "project_resource" || !current.resource || target.resourceId !== current.resource.resourceId || target.resourceType !== type)
        return unavailable("The SDK target is not the selected native model resource.", 403);
      const resolved = await sources(services, current, context, action, {});
      if (action === "trainingJob") {
        if (resolved.jobs.length !== 1) return unavailable("The training resource has no unique native record.", 403);
        const job = publicModelStudioJob(resolved.jobs[0]!, resolved);
        snapshot = {provider: jobProvider, revision: job.sha256, values: {jobId: job.jobId, sha256: job.sha256}};
      } else {
        if (resolved.models.length !== 1) return unavailable("The model resource has no unique native record.", 403);
        const model = publicModelStudioModel(resolved.models[0]!, resolved);
        snapshot = {provider: modelProvider, revision: model.sha256, values: {modelId: model.modelId, modelSha256: model.sha256}};
      }
    }
    if ((await authority(services, context, action)).fingerprint !== current.fingerprint) return unavailable("Model Studio permissions changed during SDK selection.");
    if (requested && hash(requested) !== hash(snapshot)) return unavailable("The SDK model authority changed; issue a new binding.", 409);
    return snapshot;
  }
  return {owner, operations: (Object.keys(MODEL_STUDIO_OPERATIONS) as ModelStudioOperationAction[]).map((action): PlatformOperationContribution => {
    const apiName = MODEL_STUDIO_OPERATIONS[action];
    const sdk: PlatformOperationDefinition["sdk"] = action === "models" || action === "trainingJobs"
      ? {target: "project", authority: {provider: projectProvider}, requestPins: {}}
      : {target: "project_resource", authority: {provider: action === "trainingJob" ? jobProvider : modelProvider},
        requestPins: action === "trainingJob" ? {jobId: "jobId", sha256: "sha256"} : {modelId: "modelId", modelSha256: "modelSha256"}};
    return {definition: {operationId: apiName.replace(/\.v1$/u, ""), apiName, version: "1.0.0", owner,
      title: titles[action], description: `${titles[action]} from stored native records using current project and resource permissions. This read does not poll workers, publish models or expose runtime configuration.`,
      effect: "read", execution: "sync", scope: "project", projectAccess: "read", resultAccess: "custom", requiredPermissions: [],
      allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"], surfaces: ["http", "mcp", "agent", "workflow", "application"], sdk,
      inputSchema: modelStudioOperationInput(action), outputSchema: modelStudioOperationOutput(action)},
      isReady: () => Boolean(services.modelStudio()?.snapshot && services.projects()?.getResource && services.auth()?.resolveObjectSecurityPrincipal),
      authorize: async (_input, context) => {await authority(services, context, action);},
      authorizeTarget: async (target, context) => {await grant(action, target, undefined, context);},
      resolveSdkGrant: (target, requested, context) => grant(action, target, requested, context),
      execute: (input, context) => safe(() => read(action, input, context)),
      authorizeResult: (input, data, context) => safe(async () => {
        if (hash(comparable(await read(action, input, context))) !== hash(comparable(data as Awaited<ReturnType<typeof read>>)))
          return unavailable("Stored models, training state or resource authority changed; refresh this result.");
      })};
  })};
}
async function safe<T>(work: () => Promise<T>) {
  try {return await work();} catch (error) {
    if (error instanceof PlatformOperationError) throw error;
    const status = (error as {status?: number})?.status;
    return unavailable("Model Studio read or its current source authority is unavailable.", status && status >= 400 && status <= 599 ? status : 503);
  }
}
const titles: Record<ModelStudioOperationAction, string> = {models: "List visible stored models", model: "Inspect a stored model", versions: "List stored model versions",
  version: "Inspect a model version schema and metrics", trainingJobs: "List visible retained training jobs", trainingJob: "Inspect stored training status and metrics"};
