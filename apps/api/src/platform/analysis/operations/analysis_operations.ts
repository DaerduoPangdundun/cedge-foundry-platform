import type {PlatformAnalysisService, AnalysisReadRequest} from "../analysis_read_contract.js";
import type {PlatformObjectService, PlatformOntologyService} from "../../../core/runtime/platform_runtime_services.js";
import type {PlatformOperationSdkAuthoritySnapshot, PlatformOperationTarget} from "#shared/platform-operations";
import {resolvePlatformOperationProjectAuthority, platformOperationAuthorityDigest as hash, type PlatformOperationAuthorityServices} from "../../operations/platform_operation_project_authority.js";
import {PlatformOperationError, type PlatformOperationContext, type PlatformOperationOwnerContribution, type PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import {analysisReadSource, AnalysisReadError} from "../analysis_read_source.js";
import {ANALYSIS_OPERATIONS, analysisOperationInput, analysisOperationOutput, type AnalysisOperationAction} from "./analysis_operation_contract.js";
export {ANALYSIS_OPERATIONS} from "./analysis_operation_contract.js";
export type AnalysisOperationServices = PlatformOperationAuthorityServices & {analysis(): PlatformAnalysisService | undefined;
  ontology(): PlatformOntologyService | undefined; objects(): PlatformObjectService | undefined};
const provider = "platform.analysis.source-read.v1";
export function analysisOperationContributions(services: AnalysisOperationServices): PlatformOperationOwnerContribution {
  const owner = {kind: "platform" as const, id: "analysis", version: "1.0.0"};
  function authority(context: PlatformOperationContext) {
    return resolvePlatformOperationProjectAuthority(services, context, {requireActiveResource: true});
  }
  async function base(context: PlatformOperationContext) {
    const current = await authority(context), ontology = services.ontology(), objects = services.objects(), projects = services.projects();
    if (!ontology || !objects || !projects) throw new PlatformOperationError("analysis_unavailable", "Analysis services are unavailable.", 503);
    const scope = {access: current.access, projectAccess: current.projectAccess, signal: context.signal};
    return {current, scope, source: await analysisReadSource({ontology, objects, projects}, scope)};
  }
  async function grant(target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) {
    if (target.kind !== "project") throw new PlatformOperationError("analysis_target_forbidden", "Analysis requires its real project target.", 403);
    const result = await base(context), values = {actorId: context.actor, projectId: context.access.projectId!, sourceRevision: result.source.revision};
    const snapshot = {provider, revision: hash(values), values};
    if (requested && hash(requested) !== hash(snapshot)) throw new PlatformOperationError("analysis_source_changed", "Analysis sources changed; issue a current grant.", 409);
    return snapshot;
  }
  async function read(action: AnalysisOperationAction, input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
    const resolved = await base(context), analysis = services.analysis();
    if (!analysis?.read) throw new PlatformOperationError("analysis_unavailable", "Native Analysis reads are unavailable.", 503);
    if (input.expectedSourceRevision && input.expectedSourceRevision !== resolved.source.revision)
      throw new PlatformOperationError("analysis_source_changed", "Analysis source snapshot changed.", 409);
    const {expectedSourceRevision: _pin, ...selection} = input;
    const result = await analysis.read({action, ...selection} as AnalysisReadRequest, resolved.scope);
    if ((await authority(context)).fingerprint !== resolved.current.fingerprint)
      throw new PlatformOperationError("analysis_authority_changed", "Analysis permissions changed during the read.", 409);
    return {authorityFingerprint: resolved.current.fingerprint, requestFingerprint: hash({action, input, actor: context.actor,
      organizationId: context.organizationId, spaceId: context.spaceId, projectId: context.access.projectId}), ...result};
  }
  return {owner, operations: (Object.keys(ANALYSIS_OPERATIONS) as AnalysisOperationAction[]).map((action): PlatformOperationContribution => ({
    definition: {operationId: ANALYSIS_OPERATIONS[action].replace(/\.v1$/u, ""), apiName: ANALYSIS_OPERATIONS[action], version: "1.0.0", owner,
      title: titles[action], description: descriptions[action], scope: "project", projectAccess: "read", resultAccess: "custom", effect: "read", execution: "sync",
      allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"], requiredPermissions: [], surfaces: ["http", "mcp", "agent", "workflow", "application"],
      sdk: {target: "project", authority: {provider}, requestPins: {expectedSourceRevision: "sourceRevision"}},
      inputSchema: analysisOperationInput(action), outputSchema: analysisOperationOutput},
    isReady: () => Boolean(services.analysis()?.read && services.ontology() && services.objects()?.providers && services.projects() && services.auth()?.resolveObjectSecurityPrincipal),
    authorize: (_input, context) => safe(async () => {await authority(context);}),
    authorizeTarget: (target, context) => safe(async () => {await grant(target, undefined, context);}),
    resolveSdkGrant: (target, requested, context) => safe(() => grant(target, requested, context)),
    execute: (input, context) => safe(() => read(action, input, context)),
    authorizeResult: (input, saved, context) => safe(async () => {
      if (hash(await read(action, input, context)) !== hash(saved)) throw new PlatformOperationError("analysis_result_changed", "Analysis data or permissions changed; refresh this result.", 409);
    })}))};
}
async function safe<T>(work: () => Promise<T>): Promise<T> {
  try {return await work();} catch (error) {
    if (error instanceof PlatformOperationError) throw error;
    if (error instanceof AnalysisReadError) throw new PlatformOperationError(error.code, error.publicMessage, error.status);
    const status = (error as {status?: number})?.status;
    throw new PlatformOperationError("analysis_read_unavailable", "Analysis data or its current source authority is unavailable.",
      typeof status === "number" && status >= 400 && status <= 599 ? status : 409);
  }
}
const titles: Record<AnalysisOperationAction, string> = {catalog: "List available analysis data", inspect: "Inspect analysis properties",
  objectAggregate: "Compute Object metrics", relationshipAggregate: "Measure Object relationships", evidence: "Read analysis evidence"};
const descriptions: Record<AnalysisOperationAction, string> = {catalog: "Read current published Object types and relationships backed by authorized native sources.",
  inspect: "Inspect visible analysis fields and current saved ObjectSet membership without writing state.",
  objectAggregate: "Run native count, sum, average, median, minimum, maximum or cardinality over authorized Object rows and fields.",
  relationshipAggregate: "Count authorized related Objects through the native published relationship engine.",
  evidence: "Read at most 100 actual authorized evidence records with explicit truncation; no sample catalog or model output is substituted."};
