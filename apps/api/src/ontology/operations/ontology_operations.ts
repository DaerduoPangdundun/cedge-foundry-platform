import type {PlatformObjectService, PlatformOntologyService} from "../../core/runtime/platform_runtime_services.js";
import {PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution, type PlatformOperationOwnerContribution} from "../../platform/operations/platform_operation_registry.js";
import {resolvePlatformOperationProjectAuthority, platformOperationAuthorityDigest as hash, type PlatformOperationAuthorityServices} from "../../platform/operations/platform_operation_project_authority.js";
import {createPlatformOperationCursor} from "../../platform/operations/platform_operation_cursor.js";
import {ONTOLOGY_OPERATIONS, ontologyOperationInput, ontologyOperationOutput, type OntologyOperationAction} from "./ontology_operation_contract.js";
import {readOntologyOperation} from "./ontology_operation_read.js";
import {ontologyOperationSdkPolicy, resolveOntologyOperationSdkGrant} from "./ontology_operation_sdk_authority.js";
import {OntologySourceAuthorityError} from "../sources/ontology_source_errors.js";
import {operationalApplicationProjectObjectAccess} from "../../platform/applications/operational/platform_operational_application_access.js";
import {copyPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";
export {ONTOLOGY_OPERATIONS} from "./ontology_operation_contract.js";
export type OntologyOperationServices = PlatformOperationAuthorityServices & {objects(): PlatformObjectService | undefined; ontology(): PlatformOntologyService | undefined};

/** Shared native business reads, never route forwarding or administrator catalog impersonation. */
export function ontologyOperationContributions(services: OntologyOperationServices): PlatformOperationOwnerContribution {
  const owner = {kind: "platform" as const, id: "ontology", version: "1.0.0"}, cursor = createPlatformOperationCursor();
  async function authority(context: PlatformOperationContext) {
    const resolved = await resolvePlatformOperationProjectAuthority(services, context, {requireActiveResource: true});
    // The Agent resource identifies this execution; it is not a Dataset query selector.
    const projectAccess=(context.surface==="agent"||context.resultOriginSurface==="agent")&&resolved.access.resourceType==="runtime-agent"
      ?operationalApplicationProjectObjectAccess(resolved.access,resolved.access.projectId!)!:resolved.access;
    const access={...projectAccess,scope:"project" as const};copyPlatformModelAccessContext(resolved.access,access);
    return {...resolved,access};
  }
  function binding(action: OntologyOperationAction, input: Readonly<Record<string, unknown>>, fingerprint: string) {
    const {cursor: _cursor, ...query} = input;
    return hash({action, input: query, authority: fingerprint});
  }
  async function read(action: OntologyOperationAction, input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
    const current = await authority(context), objects = services.objects(), ontology = services.ontology();
    if (!objects || !ontology) throw new PlatformOperationError("ontology_unavailable", "Object services are unavailable.", 503);
    const sourceAuthorities: string[] = [];
    const fingerprint = () => sourceAuthorities.length ? hash({project: current.fingerprint, nativeSources: sourceAuthorities}) : current.fingerprint;
    const value = await readOntologyOperation({objects, ontology, projects: services.projects()!, projectAccess: current.projectAccess,
      onSourceAuthority: revision => sourceAuthorities.push(revision)}, action, input, current.access, {
      get position() {return input.cursor ? cursor.decode(binding(action, input, fingerprint()), input.cursor as string) : undefined;},
      next: position => cursor.encode(binding(action, input, fingerprint()), position)});
    if ((await authority(context)).fingerprint !== current.fingerprint) throw new PlatformOperationError("ontology_authority_changed", "Object access changed during the read.", 409);
    return {authorityFingerprint: fingerprint(), requestFingerprint: hash({action, input, actor: current.actor, access: {
      organizationId: context.organizationId, spaceId: context.spaceId, projectId: current.access.projectId,
      resourceId: current.access.resourceId, resourceType: current.access.resourceType}}), value};
  }
  function comparable(action: OntologyOperationAction, input: Readonly<Record<string, unknown>>, result: Awaited<ReturnType<typeof read>>) {
    const value = structuredClone(result.value) as Record<string, unknown> | null;
    const page = value?.page as {nextCursor?: unknown} | undefined;
    if (typeof page?.nextCursor === "string") page.nextCursor = cursor.decode(binding(action, input, result.authorityFingerprint), page.nextCursor);
    return {...result, value};
  }
  return {owner, operations: (Object.keys(ONTOLOGY_OPERATIONS) as OntologyOperationAction[]).map((action): PlatformOperationContribution => ({
    definition: {operationId: ONTOLOGY_OPERATIONS[action].replace(/\.v1$/u, ""), apiName: ONTOLOGY_OPERATIONS[action], version: "1.0.0", owner,
      title: titles[action], description: descriptions[action], scope: "project", projectAccess: "read", resultAccess: "custom", effect: "read", execution: "sync",
      allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"], requiredPermissions: [], surfaces: ["http", "mcp", "agent", "workflow", "application"],
      sdk: ontologyOperationSdkPolicy(action),
      inputSchema: ontologyOperationInput(action), outputSchema: ontologyOperationOutput(action)},
    isReady: () => Boolean(services.objects()?.providers && services.ontology() && services.auth()?.resolveObjectSecurityPrincipal && services.projects()),
    authorize: async (_input, context) => {await authority(context);},
    authorizeTarget: async (target, context) => {await resolveOntologyOperationSdkGrant(services, action, target, undefined, context);},
    resolveSdkGrant: (target, requested, context) => resolveOntologyOperationSdkGrant(services, action, target, requested, context),
    execute: (input, context) => safe(() => read(action, input, context)),
    authorizeResult: (input, output, context) => safe(async () => {
      // Re-run the same native read under today's credential ceiling and source evidence.
      // A cached count, relation, property or row never becomes a permanent authorization grant.
      const current = await read(action, input, context), saved = output as Awaited<ReturnType<typeof read>>;
      if (hash(comparable(action, input, current)) !== hash(comparable(action, input, saved)))
        throw new PlatformOperationError("ontology_result_changed", "Objects, sources or current permissions changed; refresh this result.", 409);
    })}))};
}
async function safe<T>(work: () => Promise<T>) {
  try {return await work();} catch (error) {
    if (error instanceof PlatformOperationError) throw error;
    if (error instanceof OntologySourceAuthorityError) throw new PlatformOperationError(error.code, error.publicMessage, error.status);
    const status = (error as {status?: number})?.status;
    throw new PlatformOperationError("ontology_read_unavailable", "Object read or its current source authorization is unavailable.",
      typeof status === "number" && status >= 400 && status <= 599 ? status : 409);
  }
}
const titles: Record<OntologyOperationAction, string> = {types: "List visible Object types", type: "Inspect Object properties", links: "List published relationships",
  query: "Query business Objects", get: "Read one business Object", traverse: "Follow an Object relationship", aggregate: "Aggregate business Objects",
  linkAggregate: "Count linked Objects", sets: "List visible saved ObjectSets", set: "Inspect a saved ObjectSet", setQuery: "Query saved ObjectSet members", setAggregate: "Aggregate saved ObjectSet members"};
const descriptions: Record<OntologyOperationAction, string> = {types: "List actual published provider-backed Object types and visible business properties in the current project or data resource.",
  type: "Inspect a visible Object type without source configuration, private field mappings or policy expressions.", links: "Read published relationships between currently visible Object types.",
  query: "Run a bounded native Object query with current row, field, source and project authorization and a credential-bound cursor.",
  get: "Read one currently authorized Object and its visible business values.", traverse: "Follow a typed published relationship and return only authorized linked business Objects.",
  aggregate: "Execute native metrics and grouping after Object and field security; no unfiltered cache or administrator read is substituted.",
  linkAggregate: "Count authorized linked Objects for explicitly selected source Objects through the published typed relationship.",
  sets: "List up to the native directory's bounded visible saved ObjectSets without private query definitions or source paths.",
  set: "Read current saved ObjectSet metadata after its domain access policy.", setQuery: "Resolve a saved ObjectSet on the server and query its governed membership through the native index.",
  setAggregate: "Compute a native metric over the currently authorized membership of a saved ObjectSet."};
