import type { WriteProposalRecord } from "#shared/actions";
import type { PlatformOperationTarget } from "#shared/platform-operations";
import { PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution } from "../../platform/operations/platform_operation_registry.js";
import { resolveWorkshopPublicationAuthority, type WorkshopPublicationAuthority } from "../workshop_publication_authority.js";
import { workshopPublicationSha256 } from "../workshop_publication_sealing.js";
import { authorizePublishedWorkshopWidget, authorizePublishedWorkshopCurrentObject, queryPublishedWorkshopWidget, runPublishedWorkshopWidget, validatePublishedWorkshopWidget, publishedWorkshopProposalKey } from "../workshop_published_runtime.js";
import { proposalRequestLookupIdentity } from "../../actions/proposals/write_proposal_idempotency.js";
import type { WorkshopRunDependencies } from "../workshop_run_service.js";
import { WORKSHOP_OPERATION_OWNER, WORKSHOP_OPERATIONS, workshopOperationInputSchema, workshopOperationOutputSchema,
  type WorkshopOperationAction, type WorkshopOperationServices } from "./workshop_operation_contract.js";
export { WORKSHOP_OPERATIONS, WORKSHOP_OPERATION_OWNER } from "./workshop_operation_contract.js";
export type { WorkshopOperationServices } from "./workshop_operation_contract.js";

const proposalProvider = "platform.workshop.action-proposal.v1", previewProvider = "platform.workshop.action-preview.v1";
const unavailable = () => new PlatformOperationError("workshop_unavailable", "Published Workshop operation is unavailable.", 404);
type Input = Readonly<Record<string, unknown>>;
const pin = (input: Input) => ({ draftId: input.draftId as string, version: input.version as number, payloadSha256: input.payloadSha256 as string });
function publicPublication(value: WorkshopPublicationAuthority) {
  return { draftId: value.draftId, appId: value.appId, projectId: value.projectId, resourceId: value.resourceId,
    resourceType: value.resourceType, version: value.version, payloadSha256: value.payloadSha256 };
}
function publicProposal(value: WriteProposalRecord) {
  if (!value.proposalId || !value.actionTypeId || !value.status || !value.createdAt) throw unavailable();
  return { proposalId: value.proposalId, actionTypeId: value.actionTypeId, ...(value.actionTypeVersion ? { actionTypeVersion: String(value.actionTypeVersion) } : {}),
    status: value.status, createdAt: value.createdAt };
}
async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) {
    if (error instanceof PlatformOperationError) throw error;
    const status = (error as { status?: unknown } | null)?.status;
    throw new PlatformOperationError("workshop_unavailable", "Published Workshop request or its current authority is unavailable.",
      typeof status === "number" && status >= 400 && status <= 599 ? status : 503);
  }
}

export function workshopOperationContributions(services: WorkshopOperationServices) {
  const publication = async (input: Input, context: PlatformOperationContext) => {
    const workshop = services.workshop(), projects = services.projects(), auth = services.auth();
    if (!workshop || !projects || !auth) throw unavailable();
    return resolveWorkshopPublicationAuthority({ workshop, projects, auth }, context, pin(input));
  };
  const dependencies = (value: WorkshopPublicationAuthority): WorkshopRunDependencies => ({ workshop: services.workshop()!,
    actions: services.actions?.(), logic: services.logic?.(), objects: services.objects?.(), proposals: services.proposals?.(),
    persistence: services.persistence?.(), ontology: services.ontology?.(), principal: value.access.principal,
    organizationId: value.organizationId, spaceId: value.spaceId,
    objectAccess: { ...value.access, scope: "project", resourceId: undefined, resourceType: undefined } });
  async function prepare(action: WorkshopOperationAction, input: Input, context: PlatformOperationContext) {
    const value = await publication(input, context), deps = dependencies(value), witnesses: unknown[] = [];
    if (input.currentObject !== undefined) await authorizePublishedWorkshopCurrentObject(value, { widgetId: input.widgetId, currentObject: input.currentObject }, deps);
    const widgets = action === "widgets" ? value.payload.widgets : input.widgetId ? value.payload.widgets.filter((widget) => widget.id === input.widgetId) : [];
    if (input.widgetId && widgets.length !== 1) throw unavailable();
    for (const widget of widgets) {
      if (["actionForm", "buttonGroup"].includes(widget.kind) && action !== "query") {
        const inspected = await authorizePublishedWorkshopWidget(value, { widgetId: widget.id,
          mode: action === "preview" ? "preview" : action === "propose" || action === "proposal" ? "submit" : "validate" }, deps);
        witnesses.push(inspected.sourceSeal);
      }
      for (const binding of Object.values(widget.inputs)) {
        const variable = value.payload.variables.find((variable) => variable.id === binding.variableId);
        if (variable?.definition.kind !== "ontology_object_set") continue;
        const source = await authorizePublishedWorkshopWidget(value, { widgetId: widget.id, variableId: variable.id, mode: "query" }, deps);
        witnesses.push({ widgetId: widget.id, variableId: variable.id, sourceSeal: source.sourceSeal });
      }
    }
    const sourceSeal = workshopPublicationSha256(witnesses);
    const authorityFingerprint = workshopPublicationSha256({ publication: publicPublication(value), actor: value.actor,
      organizationId: value.organizationId, spaceId: value.spaceId, principal: value.access.principal });
    return { value, deps, sourceSeal, authorityFingerprint,
      requestFingerprint: workshopPublicationSha256({ action, input, actor: value.actor, publication: publicPublication(value) }) };
  }
  async function readProposal(input: Input, value: WorkshopPublicationAuthority, deps: WorkshopRunDependencies, proposalId: string) {
    if (!deps.proposals) throw unavailable();
    const bound = await authorizePublishedWorkshopWidget(value, { widgetId: input.widgetId as string, mode: "submit" }, deps);
    if (!bound.action) throw unavailable();
    const expected = proposalRequestLookupIdentity({ organizationId: value.organizationId, spaceId: value.spaceId, projectId: value.projectId,
      actor: value.actor, actionTypeId: bound.action.id,
      idempotencyKey: publishedWorkshopProposalKey(value, input.widgetId as string, input.idempotencyKey as string) });
    if (proposalId !== expected.proposalId) throw unavailable();
    const result = await deps.proposals.get(proposalId, { organizationId: value.organizationId, spaceId: value.spaceId,
      projectId: value.projectId, actor: value.actor, actorGroups: value.access.principal?.groups,
      actorPermissions: value.access.principal?.permissions, actorMarkingIds: value.access.principal?.markingIds });
    if (!bound.action || result.projectId !== value.projectId || result.organizationId !== value.organizationId || result.spaceId !== value.spaceId
      || result.requestedBy !== value.actor || result.actionTypeId !== bound.action.id || String(result.actionTypeVersion) !== String(bound.action.version)
      || result.idempotency?.keyDigest !== expected.keyDigest || !/^[a-f0-9]{64}$/.test(result.idempotency.requestDigest)) throw unavailable();
    return result;
  }
  async function authorizeTarget(target: Readonly<PlatformOperationTarget>, context: PlatformOperationContext) {
    if (target.kind !== "project_resource" || target.resourceType !== "runtime-workshop" || target.resourceId !== context.access.resourceId
      || context.access.resourceType !== target.resourceType || !context.access.projectId) throw unavailable();
    const projects = services.projects(), workshop = services.workshop(); if (!projects?.getResource || !workshop) throw unavailable();
    const scope = { organizationId: context.organizationId, spaceId: context.spaceId, projectId: context.access.projectId,
      resourceId: target.resourceId, resourceType: target.resourceType, actor: context.actor, actorGroups: context.access.principal?.groups };
    const resource = (await projects.getResource(scope.projectId, target.resourceId, scope)).resource;
    const draftId = resource?.metadata?.draftId;
    if (typeof draftId !== "string") throw unavailable();
    const current = await workshop.getPublishedApp(draftId, scope); if (!current) throw unavailable();
    await publication({ draftId, version: current.version, payloadSha256: workshopPublicationSha256(current.payload) }, context);
  }
  const operations: PlatformOperationContribution[] = (Object.keys(WORKSHOP_OPERATIONS) as WorkshopOperationAction[]).map((action) => {
    const mutation = action === "preview" || action === "propose", sdk = ["publication", "widgets", "query"].includes(action);
    return { definition: { operationId: WORKSHOP_OPERATIONS[action].replace(/\.v1$/, ""), apiName: WORKSHOP_OPERATIONS[action], version: "1.0.0", owner: WORKSHOP_OPERATION_OWNER,
      title: titles[action], description: descriptions[action], effect: action === "propose" ? "proposal" : action === "preview" ? "execute" : "read", execution: "sync",
      scope: "project", resourceTypes: ["runtime-workshop"], projectAccess: mutation ? "write" : "read", resultAccess: "custom", requiredPermissions: [],
      allowedPrincipalSources: mutation ? ["verified_session"] : ["verified_session", "api_key"], surfaces: ["http", "mcp"],
      ...(sdk ? { sdk: { target: "project_resource" as const } } : {}),
      ...(mutation ? { governance: { provider: action === "propose" ? proposalProvider : previewProvider, action: action === "propose" ? "propose" as const : "preview" as const } } : {}),
      inputSchema: workshopOperationInputSchema(action), outputSchema: workshopOperationOutputSchema(action) },
      isReady: () => Boolean(services.workshop() && services.projects() && services.auth()),
      ...(sdk ? { authorizeTarget: (target, context) => guarded(() => authorizeTarget(target, context)) } : {}),
      authorize: (input, context) => guarded(async () => { await prepare(action, input, context); }),
      execute: (input, context) => guarded(async () => {
        const prepared = await prepare(action, input, context), { value, deps } = prepared;
        const base = { publication: publicPublication(value), authorityFingerprint: prepared.authorityFingerprint,
          requestFingerprint: prepared.requestFingerprint, sourceSeal: prepared.sourceSeal };
        if (action === "publication") return base;
        if (action === "widgets") return { ...base, widgets: value.payload.widgets.map(({ id, kind, name }) => ({ id, kind, name })) };
        if (action === "query") {
          const queried = await queryPublishedWorkshopWidget(value, { widgetId: input.widgetId as string, variableId: input.variableId as string | undefined, limit: input.limit as number | undefined }, deps);
          return { ...base, objects: queried.result.items.map(({ objectTypeId, objectId, properties }) => ({ objectTypeId, objectId, properties })) };
        }
        if (action === "validate") {
          const checked = await validatePublishedWorkshopWidget(value, { widgetId: input.widgetId, input: input.input, currentObject: input.currentObject }, deps);
          return { ...base, validation: { valid: checked.valid } };
        }
        if (action === "proposal") return { ...base, proposal: publicProposal(await readProposal(input, value, deps, input.proposalId as string)) };
        const result = await runPublishedWorkshopWidget(value, { widgetId: input.widgetId, input: input.input, currentObject: input.currentObject,
          mode: action === "propose" ? "submit" : "preview", ...(action === "propose" ? { idempotencyKey: input.idempotencyKey as string } : {}) },
          { projectId: value.projectId, resourceId: value.resourceId, resourceType: value.resourceType }, deps);
        if (action === "propose") {
          if (!result.proposal) throw unavailable();
          const proposal = await readProposal(input, value, deps, result.proposal.proposalId);
          return { ...base, proposal: publicProposal(proposal), governance: { provider: proposalProvider, action: "propose", receiptId: proposal.proposalId, status: "proposed", occurredAt: proposal.createdAt } };
        }
        const run = result.logicRun; if (!run?.runId || !run.functionId || run.status !== "completed") throw unavailable();
        return { ...base, preview: { runId: run.runId, functionId: run.functionId, ...(run.functionVersion ? { functionVersion: run.functionVersion } : {}), status: run.status },
          governance: { provider: previewProvider, action: "preview", receiptId: run.runId, status: "previewed", occurredAt: run.completedAt ?? run.startedAt } };
      }),
      authorizeResult: (input, data, context) => guarded(async () => {
        const current = await prepare(action, input, context), saved = data as Record<string, any>;
        if (saved.authorityFingerprint !== current.authorityFingerprint || saved.requestFingerprint !== current.requestFingerprint || saved.sourceSeal !== current.sourceSeal
          || workshopPublicationSha256(saved.publication) !== workshopPublicationSha256(publicPublication(current.value))) throw unavailable();
        if (action === "query") {
          for (const record of saved.objects ?? []) {
            const object = await current.deps.objects?.get(record.objectTypeId, record.objectId, { ...current.value.access, scope: "project", resourceId: undefined, resourceType: undefined });
            if (!object || object.objectTypeId !== record.objectTypeId || object.objectId !== record.objectId) throw unavailable();
            const redacted = new Set(object.security?.redactedPropertyIds ?? []);
            for (const property of Object.keys(record.properties ?? {})) {
              if (redacted.has(property) || !Object.hasOwn(object.properties, property)) throw unavailable();
            }
          }
        }
        if (action === "propose" || action === "proposal") {
          const native = await readProposal(input, current.value, current.deps, saved.proposal?.proposalId);
          if (workshopPublicationSha256(saved.proposal) !== workshopPublicationSha256(publicProposal(native))) throw unavailable();
        }
      }) };
  });
  return { owner: WORKSHOP_OPERATION_OWNER, operations };
}
const titles: Record<WorkshopOperationAction, string> = { publication: "Inspect a published Workshop application", widgets: "List published Workshop widgets", query: "Query published widget objects",
  validate: "Validate a published Action input", preview: "Preview a fixed published Action", propose: "Create a governed Action proposal", proposal: "Read my governed proposal status" };
const descriptions: Record<WorkshopOperationAction, string> = { publication: "Read exact publication identity without editable definitions or private defaults.",
  widgets: "List safe widget names from a fixed publication under current source permissions.", query: "Query only the governed ObjectSet bound to a published widget, with current object authorization.",
  validate: "Validate fixed Action parameters without invoking Logic or creating a proposal.", preview: "Invoke the exact published read-only Logic binding with dryRun and return only its native receipt metadata.",
  propose: "Create an idempotent native governed proposal. This does not approve or execute a business write.", proposal: "Read safe proposal status under the current publication, source, Action and proposer authority." };
