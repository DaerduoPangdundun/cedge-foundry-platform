import type { PlatformOperationSdkAuthoritySnapshot, PlatformOperationTarget } from "#shared/platform-operations";
import type { LogicFunctionId, LogicFunctionRunRecord } from "#shared/logic";
import type { PlatformOperationContribution, PlatformOperationContext } from "../../operations/platform_operation_registry.js";
import { PlatformOperationError } from "../../operations/platform_operation_registry.js";
import { platformOperationAuthorityDigest } from "../../operations/platform_operation_project_authority.js";
import { logicDefinitionProblems, logicRunInputProblems } from "../models/platform_logic_validation_model.js";
import { LOGIC_OPERATIONS, LOGIC_OPERATION_OWNER, logicOperationInputSchema, logicOperationOutputSchema, type LogicOperationAction, type LogicOperationServices } from "./logic_operation_contract.js";
import { authorizeLogicNativeRun, logicProjectAuthority, logicPreviewUnavailableReason, logicUnavailable, LOGIC_RESOURCE_TYPES, publicLogicPublication, publicLogicRun, readLogicNativeRunMetadata, resolveLogicPublication } from "./logic_publication_authority.js";

export { LOGIC_OPERATIONS, LOGIC_OPERATION_OWNER } from "./logic_operation_contract.js";
async function guard<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) {
    if (error instanceof PlatformOperationError) throw error;
    const status = (error as { status?: number } | null)?.status;
    throw new PlatformOperationError("logic_unavailable", "Published Function request or its current authority is unavailable.", typeof status === "number" && status >= 400 && status <= 599 ? status : 503);
  }
}
export function logicOperationContributions(services: LogicOperationServices): PlatformOperationContribution[] {
  async function prepare(action: LogicOperationAction, input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
    const value = await resolveLogicPublication(services, context, input, action === "preview");
    if (action === "preview" && !value.authority.principal.permissions?.includes("logic.run")) throw new PlatformOperationError("logic_run_forbidden", "Function execution permission is required.", 403);
    if (action !== "versions" && !value.definition) throw logicUnavailable();
    if (["preview", "run"].includes(action) && value.definition?.source?.kind === "code_repository") {
      if(!value.logic.authorizeFunctionSource)throw logicUnavailable();
      await value.logic.authorizeFunctionSource(value.definition,value.authority.access);
    }
    if (["preview", "run"].includes(action) && logicPreviewUnavailableReason(value.definition!)) throw new PlatformOperationError("logic_preview_unsupported", logicPreviewUnavailableReason(value.definition!)!, 409);
    if (["preview", "run"].includes(action) && value.definition && services.objects?.()) for (const block of value.definition.blocks) {
      if (!block.objectQuery) continue;
      await services.objects()!.query({ objectTypeId: block.objectQuery.objectTypeId, projectId: value.filters.projectId, scope: "project", limit: 1 }, { ...value.authority.access, resourceId: undefined, resourceType: undefined, scope: "project" });
    }
    return value;
  }
  async function readRun(value: Awaited<ReturnType<typeof resolveLogicPublication>>, runId: string) {
    return authorizeLogicNativeRun(services, value, runId);
  }
  return (Object.keys(LOGIC_OPERATIONS) as LogicOperationAction[]).map(action => {
    const preview = action === "preview";
    const requestPins: Record<string, string> = action === "versions" ? { functionId: "functionId" } : { functionId: "functionId", version: "version", definitionSha256: "definitionSha256" };
    return {
      definition: { operationId: LOGIC_OPERATIONS[action].replace(/\.v1$/, ""), apiName: LOGIC_OPERATIONS[action], version: "1.0.0", owner: LOGIC_OPERATION_OWNER,
        title: `Published Function ${action}`, description: descriptions[action], effect: preview ? "execute" : "read", execution: "sync", scope: "project",
        resourceTypes: LOGIC_RESOURCE_TYPES, projectAccess: preview ? "write" : "read", resultAccess: "custom", requiredPermissions: preview ? ["logic.run"] : [],
        allowedPrincipalSources: preview ? ["verified_session"] : ["verified_session", "api_key", "mcp_oauth"], surfaces: preview ? ["http", "mcp"] : ["http", "mcp", "agent", "workflow", "application"],
        ...(!preview ? { sdk: { target: "project_resource" as const, authority: { provider: "platform.logic.publication.v1" }, requestPins } } : {}),
        ...(preview ? { governance: { provider: "platform.logic.v1", action: "preview" as const } } : {}),
        inputSchema: logicOperationInputSchema(action), outputSchema: logicOperationOutputSchema(action) },
      isReady: () => Boolean(services.logic()?.listFunctionVersions && services.projects() && services.auth()),
      ...(!preview ? { authorizeTarget: async (target: PlatformOperationTarget, context: PlatformOperationContext) => guard(async () => {
        if (target.kind !== "project_resource" || target.resourceId !== context.access.resourceId || target.resourceType !== context.access.resourceType) throw logicUnavailable();
        await logicProjectAuthority(services, context);
      }), resolveSdkGrant: async (_target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) => guard(async () => {
        const authority = await logicProjectAuthority(services, context), logic = services.logic();
        if (!logic?.listFunctionVersions) throw logicUnavailable();
        let values: Record<string, unknown>;
        if (requested) {
          if (requested.provider !== "platform.logic.publication.v1") throw logicUnavailable();
          values = requested.values;
        } else {
          const functions = (await logic.listFunctions?.({ ...authority.projectAccess, projectId: authority.project!.projectId, resourceId: authority.resource!.resourceId, resourceType: authority.resource!.resourceType }) ?? [])
            .filter(definition => definition.projectBinding?.resourceId === authority.resource!.resourceId && definition.projectBinding.projectId === authority.project!.projectId);
          if (functions.length !== 1) throw new PlatformOperationError("logic_publication_selection_required", "Select an exact published Function version for this SDK grant.", 409);
          const versions = await logic.listFunctionVersions(functions[0].id, { ...authority.projectAccess, projectId: authority.project!.projectId, resourceId: authority.resource!.resourceId, resourceType: authority.resource!.resourceType });
          if (!versions.length) throw logicUnavailable();
          values = publicLogicPublication(versions[0].definition);
        }
        if (typeof values.functionId !== "string" || typeof values.version !== "string" || typeof values.definitionSha256 !== "string") throw logicUnavailable();
        const resolved = await resolveLogicPublication(services, context, values), definition = resolved.definition!;
        const actual = { provider: "platform.logic.publication.v1", revision: platformOperationAuthorityDigest(definition), values: { functionId: definition.id, version: definition.version, definitionSha256: platformOperationAuthorityDigest(definition) } };
        if (requested && platformOperationAuthorityDigest(actual) !== platformOperationAuthorityDigest(requested)) throw logicUnavailable();
        return actual;
      }) } : {}),
      authorize: (input, context) => guard(async () => { await prepare(action, input, context); }),
      execute: (input, context) => guard(async () => {
        const value = await prepare(action, input, context), base = { authorityFingerprint: value.fingerprint };
        if (action === "versions") return { ...base, versions: value.versions.slice(0, 200).map(record => publicLogicPublication(record.definition)) };
        const definition = value.definition!, publication = publicLogicPublication(definition);
        if (action === "publication") return { ...base, publication,
          inputs: definition.inputs.map(({ id, type, required }) => ({ id, type, required })), outputs: definition.outputs.map(({ id, type, required }) => ({ id, type, required })) };
        if (action === "validate") {
          const issues = [...logicDefinitionProblems(definition), ...logicRunInputProblems(definition, input.input as Record<string, unknown> ?? {})];
          return { ...base, publication, validation: { valid: !issues.some(issue => issue.severity === "error"), issueCount: issues.length } };
        }
        if (action === "runs") {
          const runs = await value.logic.listRuns(input.limit as number ?? 20, { ...value.filters, actorId: value.authority.actor, functionId: definition.id });
          const visible: LogicFunctionRunRecord[] = [];
          for (const run of runs) {
            if (run.functionVersion !== definition.version) continue;
            visible.push(await readLogicNativeRunMetadata(value, run.runId));
          }
          return { ...base, publication, runs: visible.map(publicLogicRun) };
        }
        if (action === "status") return { ...base, publication, run: publicLogicRun(await readLogicNativeRunMetadata(value, String(input.runId))) };
        let runId = input.runId as string;
        if (preview) {
          const checked = logicRunInputProblems(definition, input.input as Record<string, unknown> ?? {});
          if (checked.some(problem => problem.severity === "error")) throw new PlatformOperationError("logic_input_invalid", "Function input does not match its published contract.", 422);
          const fresh = await prepare(action, input, context);
          if (fresh.fingerprint !== value.fingerprint) throw logicUnavailable();
          const response = await value.logic.runFunction({ functionId: definition.id as LogicFunctionId, version: definition.version, input: structuredClone(input.input as Record<string, unknown> ?? {}),
            mode: "read_only", dryRun: true, actor: fresh.authority.actor, organizationId: context.organizationId, spaceId: context.spaceId }, {
            capabilityMode:"pure",principal: fresh.authority.principal, objectAccess: { ...fresh.authority.access, resourceId: undefined, resourceType: undefined, scope: "project" },
            expectedProjectBinding: definition.projectBinding, expectedDefinitionSha256: String(input.definitionSha256), signal: context.signal,
            caller: { projectId: value.filters.projectId, resourceId: value.filters.resourceId, resourceType: value.filters.resourceType }
          });
          runId = response.run.runId;
        }
        const fresh = await prepare(action, input, context);
        if (fresh.fingerprint !== value.fingerprint) throw logicUnavailable();
        const run = await readRun(fresh, runId);
        if (preview && run.status !== "completed") throw new PlatformOperationError("logic_preview_failed", "Function preview did not complete.", 422);
        return { ...base, publication, run: publicLogicRun(run), outputs: run.outputs, outputsSha256: platformOperationAuthorityDigest(run.outputs),
          ...(preview ? { governance: { provider: "platform.logic.v1", action: "preview", receiptId: run.runId, status: "previewed", occurredAt: run.completedAt ?? run.startedAt } } : {}) };
      }),
      authorizeResult: (input, data, context) => guard(async () => {
        const value = await prepare(action, input, context), saved = data as { authorityFingerprint?: string; run?: { runId?: string }; outputsSha256?: string; outputs?: unknown; governance?: {receiptId?:string}; runs?: Array<{ runId: string }> };
        if (saved.authorityFingerprint !== value.fingerprint) throw logicUnavailable();
        if (action === "preview" || action === "run") {
          const run = await readRun(value, saved.run?.runId ?? "");
          if (platformOperationAuthorityDigest(run.outputs) !== saved.outputsSha256 || platformOperationAuthorityDigest(saved.outputs) !== saved.outputsSha256
            || platformOperationAuthorityDigest(saved.run) !== platformOperationAuthorityDigest(publicLogicRun(run)) || action === "run" && saved.run?.runId !== input.runId
            || action === "preview" && saved.governance?.receiptId !== run.runId) throw logicUnavailable();
        }
        if (action === "runs") for (const run of saved.runs ?? []) await readLogicNativeRunMetadata(value, run.runId);
        if (action === "status") await readLogicNativeRunMetadata(value, String(input.runId));
      })
    } satisfies PlatformOperationContribution;
  });
}
const descriptions: Record<LogicOperationAction, string> = {
  versions: "Discover immutable published Function versions in the exact authorized repository.", publication: "Inspect the safe input/output contract of an exact published Function version.",
  validate: "Validate supplied inputs against the fixed published contract without executing business logic.", preview: "Execute an exact published read-only Function and return native persisted outputs and a governed preview receipt.",
  status: "Read safe status for this caller's native run without executing it or reading its outputs.",
  runs: "List this caller's native runs for the fixed Function version.", run: "Read native Function outputs after current repository, version, actor and source authorization."
};
