import type {PlatformOperationDefinition, PlatformOperationTarget, PlatformOperationSdkAuthoritySnapshot} from "#shared/platform-operations";
import type {PlatformSimulationService} from "../simulation_service_contract.js";
import {readPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import {resolvePlatformOperationProjectAuthority as projectAuthority, type PlatformOperationAuthorityServices} from "../../operations/platform_operation_project_authority.js";
import {PlatformOperationError, type PlatformOperationContext, type PlatformOperationOwnerContribution, type PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import {createPlatformOperationCursor} from "../../operations/platform_operation_cursor.js";
import {SimulationReadAuthorityError, simulationReadDigest as hash} from "../access/simulation_read_authority.js";
import {OntologySourceAuthorityError} from "../../../ontology/sources/ontology_source_errors.js";
import type {SimulationReadAction} from "../queries/simulation_read_contract.js";
import {SIMULATION_OPERATIONS, simulationInput, simulationOutput} from "./simulation_operation_contract.js";
export {SIMULATION_OPERATIONS} from "./simulation_operation_contract.js";
export type SimulationOperationServices = PlatformOperationAuthorityServices & {simulation(): PlatformSimulationService | undefined};
const deny = (status = 403): never => {throw new PlatformOperationError("simulation_read_unavailable", "Current simulation, original credential or frozen source authority is unavailable.", status);};
async function safe<T>(work: () => Promise<T>): Promise<T> {try {return await work();} catch (error) {
  if (error instanceof PlatformOperationError) throw error;
  if (error instanceof SimulationReadAuthorityError || error instanceof OntologySourceAuthorityError) return deny(error.status);
  return deny(503);
}}
export function simulationOperationContributions(services: SimulationOperationServices): PlatformOperationOwnerContribution {
  const owner = {kind: "platform" as const, id: "simulation", version: "1.0.0"}, cursors = createPlatformOperationCursor();
  const authorize = (context: PlatformOperationContext) => {if (context.access.resourceId || context.access.resourceType) return deny(); return projectAuthority(services, context, {allowedPrincipalSources: ["verified_session","api_key","mcp_oauth"]});};
  async function read(action: SimulationReadAction, input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
    const authority = await authorize(context), domain = services.simulation(), consumer = readPlatformModelAccessContext(context.access);
    if (!domain?.readProjection || !consumer) return deny(503);
    const scope = {organizationId: context.organizationId, spaceId: context.spaceId, projectId: authority.project!.projectId,
      consumer: {...consumer, principal: intersectPlatformPrincipal(consumer.principal, authority.principal)}};
    const catalog = await domain.readProjection({...scope, action: "scenarios"});
    if (input.sourceRevision && input.sourceRevision !== catalog.revision) return deny(409);
    const projection = action === "scenarios" ? catalog : await domain.readProjection({...scope, action,
      ...(input.scenarioId ? {scenarioId: String(input.scenarioId)} : {}), ...(input.runId ? {runId: String(input.runId)} : {})});
    return {authority, projection, sourceRevision: catalog.revision};
  }
  async function grant(target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) {
    if (target.kind !== "project") return deny();
    const current = await read("scenarios", {}, context), snapshot = {provider: "platform.simulation.project-source.v1", revision: current.sourceRevision, values: {sourceRevision: current.sourceRevision}};
    if (requested && hash(requested) !== hash(snapshot)) return deny(409); return snapshot;
  }
  const operations: PlatformOperationContribution[] = (Object.keys(SIMULATION_OPERATIONS) as SimulationReadAction[]).map(action => {
    const sdk: NonNullable<PlatformOperationDefinition["sdk"]> = {target: "project", authority: {provider: "platform.simulation.project-source.v1"}, requestPins: {sourceRevision: "sourceRevision"}};
    return {definition: {operationId: SIMULATION_OPERATIONS[action].replace(/\.v1$/u,""), apiName: SIMULATION_OPERATIONS[action], version: "1.0.0", owner,
      title: `Read source-authorized simulation ${action}`, description: "Read personally owned native scenarios and committed, source-sealed simulation ledgers. Rechecks original credentials, saved ObjectSet membership and physical Dataset sources. Does not dispatch or claim workers.",
      scope: "project", effect: "read", execution: "sync", surfaces: ["http","mcp","agent","workflow","application"], allowedPrincipalSources: ["verified_session","api_key","mcp_oauth"], requiredPermissions: [], resultAccess: "custom", sdk,
      inputSchema: simulationInput(action), outputSchema: simulationOutput(action)},
      isReady: () => Boolean(services.simulation()?.readProjection && services.auth() && services.projects()),
      authorize: (_input, context) => safe(async () => {await authorize(context);}), authorizeTarget: (target,context) => safe(async () => {await grant(target,undefined,context);}), resolveSdkGrant: (target,requested,context) => safe(() => grant(target,requested,context)),
      execute: (input, context) => safe(async () => {const {authority,projection,sourceRevision} = await read(action,input,context), {cursor: _cursor,...filters} = input;
        const limit = Number(input.limit ?? 25), binding = hash({action,filters,revision: projection.revision,authority: authority.fingerprint}), offset = input.cursor ? Number(cursors.decode(binding,String(input.cursor))) : 0;
        if (!Number.isSafeInteger(offset) || offset < 0) return deny(400);
        const value = {items: projection.items.slice(offset,offset+limit), page: {limit,nextCursor: offset+limit < projection.items.length ? cursors.encode(binding,String(offset+limit)) : null}};
        const fresh = await read(action,input,context);
        if (fresh.authority.fingerprint !== authority.fingerprint || fresh.projection.revision !== projection.revision || fresh.sourceRevision !== sourceRevision) return deny(409);
        return {authorityFingerprint: authority.fingerprint, projectionRevision: projection.revision, sourceRevision, coverage: projection.coverage, value};
      }),
      authorizeResult: (input,output,context) => safe(async () => {const current = await read(action,input,context), previous = output as {authorityFingerprint?: string;projectionRevision?: string;sourceRevision?: string};
        if (previous.authorityFingerprint !== current.authority.fingerprint || previous.projectionRevision !== current.projection.revision || previous.sourceRevision !== current.sourceRevision) return deny(409);
      })};
  });
  return {owner,operations};
}
