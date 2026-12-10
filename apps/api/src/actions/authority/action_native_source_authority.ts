import type {ActionTypeDefinition, WriteProposalRecord} from "#shared/actions";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type {PlatformObjectService, PlatformOntologyService} from "../../core/runtime/platform_runtime_services.js";
import {bindPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";
import {createNativeOperationCredentialAuthority, type NativeOperationCredentialAdmission} from "../../platform/operations/platform_operation_native_credential.js";
import {platformOperationAuthorityDigest as hash} from "../../platform/operations/platform_operation_project_authority.js";
import {hasOntologyNativeObjectSourceProvider, ontologyNativeObjectSourceProvider} from "../../ontology/sources/ontology_native_object_source_provider.js";

export interface ActionNativeSourceOrigin {
  objectTypeId: string;
  contractSha256: string;
  revision: string;
}
/** Private persisted admission. Routes must never return this as business JSON. */
export interface ActionNativeSourceAdmission {
  version: "action-native-source-v1";
  credential: NativeOperationCredentialAdmission;
  sources: ActionNativeSourceOrigin[];
}
export interface ActionNativeSourceAuthorityOptions {
  appRoot: string;
  namespace: string;
  auth(): Pick<PlatformAuthService, "resolveModelAuthorityCredential"> | undefined;
  objects: PlatformObjectService;
  ontology: Pick<PlatformOntologyService, "registry" | "readRegistry">;
}
const fail = (message: string, status = 403): never => {throw Object.assign(new Error(message), {status});};
const text = (value: unknown, max = 512): value is string => typeof value === "string" && value.length > 0 && value.length <= max && value === value.trim();

/** All immutable intent, including internal plugin ownership, is bound. Approval
 * decisions and outcomes can advance without re-signing the original intent. */
export function actionNativeSourceIntent(proposal: WriteProposalRecord) {
  return structuredClone({
    proposalId: proposal.proposalId, organizationId: proposal.organizationId, spaceId: proposal.spaceId,
    projectId: proposal.projectId, resourceId: proposal.resourceId, resourceType: proposal.resourceType,
    requestedBy: proposal.requestedBy, createdAt: proposal.createdAt, mode: proposal.mode,
    actionTypeId: proposal.actionTypeId, actionTypeVersion: proposal.actionTypeVersion, operation: proposal.operation,
    parameters: proposal.parameters, actions: proposal.actions, target: proposal.target,
    executionTarget: proposal.executionTarget, targetValidation: proposal.targetValidation,
    interfaceResolutions: proposal.interfaceResolutions, branchContext: proposal.branchContext,
    inlineEditBatch: proposal.inlineEditBatch, functionBatch: proposal.functionBatch,
    logicEvidence: proposal.logicEvidence, simulationEvidence: proposal.simulationEvidence,
    idempotency: proposal.idempotency, executorBinding: proposal.executorBinding,
    realWriteEnvironmentFlag: proposal.realWriteEnvironmentFlag, approvalRequired: proposal.approvalRequired,
    approvalGroups: proposal.approvalGroups, approvalRoles: proposal.approvalRoles,
    separationOfDuties: proposal.separationOfDuties, riskLevel: proposal.riskLevel,
    title: proposal.title, question: proposal.question, rationale: proposal.rationale,
    evidencePreview: proposal.evidencePreview,
    pluginRuntimeAuthority: (proposal as WriteProposalRecord & {pluginRuntimeAuthority?: unknown}).pluginRuntimeAuthority,
    evidenceOriginAdmission: (proposal as WriteProposalRecord & {evidenceOriginAdmission?: unknown}).evidenceOriginAdmission
  });
}

function sourceTypeIds(proposal: WriteProposalRecord, action?: ActionTypeDefinition): string[] {
  const ids = new Set<string>();
  const add = (value: unknown) => {if (text(value)) ids.add(value);};
  for (const id of action?.objectTypes ?? []) add(id);
  for (const id of action?.ontology?.affectedObjectTypes ?? []) add(id);
  for (const id of action?.ontology?.effectObjectTypes ?? []) add(id);
  add(action?.ontology?.primaryObjectType);
  for (const effect of action?.effects ?? []) {
    add(effect.targetObjectTypeId); add(effect.target);
    add(effect.link?.sourceObjectTypeId); add(effect.link?.targetObjectTypeId);
    for (const id of effect.interface?.implementingObjectTypeIds ?? []) add(id);
  }
  for (const effect of proposal.actions) add(effect.target);
  add(proposal.inlineEditBatch?.objectTypeId);
  for (const resolution of proposal.interfaceResolutions ?? []) {
    add(resolution.concreteObjectTypeId); add(resolution.concreteTargetObjectTypeId);
    for (const backing of resolution.concreteLinkBackings ?? []) add(backing.backingObjectTypeId);
  }
  const target = proposal.executionTarget as {objectTypeId?: string; objectTypes?: string[]; objectPreview?: Array<{objectTypeId: string}>} | undefined;
  add(target?.objectTypeId); for (const id of target?.objectTypes ?? []) add(id);
  for (const item of target?.objectPreview ?? []) add(item.objectTypeId);
  return [...ids].sort();
}

function validateAction(proposal: WriteProposalRecord, action?: ActionTypeDefinition): void {
  if (action && (action.id !== proposal.actionTypeId || action.version !== proposal.actionTypeVersion || action.operation !== proposal.operation))
    return fail("Native Action source definition differs from the proposal intent.", 409);
}

function validateScope(proposal: WriteProposalRecord, access: PlatformObjectSetAccessRequest): void {
  if (!text(proposal.proposalId) || !text(proposal.projectId) || !text(proposal.organizationId) || !text(proposal.spaceId) || !text(proposal.requestedBy)
    || access.projectId !== proposal.projectId || access.organizationId !== proposal.organizationId || access.spaceId !== proposal.spaceId
    || access.principal?.id !== proposal.requestedBy || access.resourceId !== proposal.resourceId || access.resourceType !== proposal.resourceType)
    return fail("Native Action source scope does not match its original requester.");
}

function checkedSources(value: unknown): ActionNativeSourceOrigin[] {
  if (!Array.isArray(value) || !value.length || value.length > 100) return fail("Native Action source admission is incomplete.");
  const seen = new Set<string>();
  return value.map(item => {
    if (!item || typeof item !== "object" || Array.isArray(item) || Object.keys(item).length !== 3
      || !text(item.objectTypeId) || seen.has(item.objectTypeId) || !/^[a-f0-9]{64}$/u.test(item.contractSha256) || !text(item.revision, 4096))
      return fail("Native Action source admission has an invalid source contract.");
    seen.add(item.objectTypeId);
    return {objectTypeId: item.objectTypeId, contractSha256: item.contractSha256, revision: item.revision};
  });
}

/** Uses the existing native canonical credential signer. Actor/account lookup
 * alone cannot reconstruct a source admission or replace the original login. */
export function createActionNativeSourceAuthority(options: ActionNativeSourceAuthorityOptions) {
  const credentials = createNativeOperationCredentialAuthority(options);
  const ready = () => {if (!options.auth()?.resolveModelAuthorityCredential) fail("Native Action original credential authority is not ready.", 503);};
  const requires = (proposal: WriteProposalRecord, action?: ActionTypeDefinition) => {
    const admitted = (proposal as WriteProposalRecord & {nativeSourceAdmission?:unknown}).nativeSourceAdmission;
    const native = Boolean(admitted) || sourceTypeIds(proposal, action).some(id => hasOntologyNativeObjectSourceProvider(options.objects, id));
    if (!native) return false;
    validateAction(proposal, action);
    return true;
  };
  const binding = (proposal: WriteProposalRecord, sources: ActionNativeSourceOrigin[]) => ({domain: "governed-action-source",
    operation: "platform.action.proposal.create.v1", projectId: proposal.projectId!, request: {intent: actionNativeSourceIntent(proposal), sources}});

  async function authorize(proposal: WriteProposalRecord, access: PlatformObjectSetAccessRequest, ids: readonly string[]) {
    const registry = options.ontology.readRegistry ? await options.ontology.readRegistry(access) : options.ontology.registry(access);
    const sources: ActionNativeSourceOrigin[] = [];
    for (const id of ids) {
      if (!hasOntologyNativeObjectSourceProvider(options.objects, id)) continue;
      const type = registry.objectTypes.find(type => type.id === id);
      if (!type) return fail("The native Action source type is no longer published.", 404);
      const provider = ontologyNativeObjectSourceProvider(options.objects, type);
      if (!provider) return fail("The native Action source provider is unavailable.", 503);
      const revision = await provider.authorize(type, access);
      if (!text(revision, 4096)) return fail("The native Action source revision is unavailable.", 503);
      sources.push({objectTypeId: id, contractSha256: hash(type), revision});
    }
    return sources.sort((a, b) => a.objectTypeId.localeCompare(b.objectTypeId));
  }

  async function resolve(proposal: WriteProposalRecord, proof: ActionNativeSourceAdmission, action?: ActionTypeDefinition): Promise<PlatformObjectSetAccessRequest> {
    validateAction(proposal, action);
    ready();
    if (!proof || proof.version !== "action-native-source-v1" || Object.keys(proof).length !== 3) return fail("Original native Action source admission is required.");
    const sources = checkedSources(proof.sources), intent = hash(actionNativeSourceIntent(proposal));
    const admitted = structuredClone(proof.credential), signedBinding = binding(proposal, sources);
    const consumer = await credentials.resolve(admitted, signedBinding);
    const access = bindPlatformModelAccessContext({organizationId: proposal.organizationId, spaceId: proposal.spaceId,
      projectId: proposal.projectId, resourceId: proposal.resourceId, resourceType: proposal.resourceType,
      mode: "use" as const, scope: "project" as const, principal: consumer.principal}, consumer);
    validateScope(proposal, access);
    const expected = sourceTypeIds(proposal, action).filter(id => hasOntologyNativeObjectSourceProvider(options.objects, id));
    if (expected.some(id => !sources.some(source => source.objectTypeId === id)) || action && expected.length !== sources.length)
      return fail("Native Action source closure differs from the admitted intent.", 409);
    const current = await authorize(proposal, access, sources.map(source => source.objectTypeId));
    if (hash(current) !== hash(sources) || hash(actionNativeSourceIntent(proposal)) !== intent)
      return fail("The original native Action source contract, policy or installation epoch changed.", 409);
    // The last source IO cannot quietly exchange the original login/floor.
    const latestPrincipal = await consumer.resolvePrincipal(consumer.actorId, consumer);
    if (!latestPrincipal || hash(latestPrincipal) !== hash(consumer.principal))
      return fail("Native Action requester authority changed during source authorization.", 409);
    if (hash(actionNativeSourceIntent(proposal)) !== intent) return fail("Native Action intent changed during source authorization.", 409);
    return access;
  }

  return {
    requires,
    async capture(proposal: WriteProposalRecord, access: PlatformObjectSetAccessRequest, action?: ActionTypeDefinition): Promise<ActionNativeSourceAdmission | undefined> {
      if (!requires(proposal, action)) return undefined;
      ready();
      validateScope(proposal, access);
      const intent = hash(actionNativeSourceIntent(proposal));
      const sources = await authorize(proposal, access, sourceTypeIds(proposal, action));
      if (!sources.length) return fail("Native Action source admission cannot omit its native dependencies.");
      const credential = await credentials.capture(access, binding(proposal, sources));
      const proof: ActionNativeSourceAdmission = {version: "action-native-source-v1", credential, sources};
      if (hash(actionNativeSourceIntent(proposal)) !== intent) return fail("Native Action intent changed during capture.", 409);
      await resolve(proposal, proof, action);
      return proof;
    },
    resolve
  };
}
export type ActionNativeSourceAuthority = ReturnType<typeof createActionNativeSourceAuthority>;
