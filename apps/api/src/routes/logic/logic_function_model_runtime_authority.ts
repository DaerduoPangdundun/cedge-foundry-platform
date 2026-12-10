import type { AipModelAccessContext } from "../../aip_control/aip_control.js";
import type { FunctionModelAuthorityService } from "../../platform/model-resources/platform_function_model_authority.js";
import { validFunctionModelAuthorityReference } from "../../platform/model-resources/platform_function_model_authority_reference.js";
import type { IncomingMessage } from "node:http";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { PlatformAuthRouteSession, PlatformAuthService, PlatformAuthUser } from "../../platform/identity/platform_auth.js";
import type { PlatformLogicService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { intersectPlatformPrincipal } from "../../platform/identity/access/platform_principal_authority.js";
import { platformOperationAuthorityDigest as digest } from "../../platform/operations/platform_operation_project_authority.js";
import { validPlatformFunctionRuntimeModelPublication, type PlatformFunctionRuntimeModelPublication, type PlatformFunctionRuntimeTokenClaims } from "../../platform/identity/credentials/platform_function_runtime_token.js";
import { refreshRouteSession, routeSessionHasVerifiedIdentity, routeSessionTenantScope } from "../../http/route_session_auth.js";
import { LogicServiceError } from "../../platform/logic/models/platform_logic_errors.js";

type Session = PlatformAuthRouteSession & { user: PlatformAuthUser };
interface Services { logic: PlatformLogicService; projects?: PlatformProjectService; auth?: PlatformAuthService; functionModelAuthority?: FunctionModelAuthorityService }
const deny = (message = "The Function model publication is unavailable or changed.") => new LogicServiceError(message, 403);

/** Resolve an actual immutable version, running native deployment and current repository ACL. */
export async function resolveFunctionRuntimeModelPublication(services: Services, session: Session,
  requested: Pick<LogicFunctionDefinition, "id" | "version">, modelAccess?: AipModelAccessContext): Promise<PlatformFunctionRuntimeModelPublication> {
  const tenant = routeSessionTenantScope(session), actor = session.user.userId;
  if (!services.auth?.resolveObjectSecurityPrincipal || !services.projects?.getResource || (!modelAccess && session.principal?.id !== actor)
    || modelAccess && (modelAccess.actorId !== actor || modelAccess.organizationId !== tenant.organizationId || modelAccess.spaceId !== tenant.spaceId)) throw deny();
  const fresh = modelAccess ? await modelAccess.resolvePrincipal(actor, tenant) : await services.auth.resolveObjectSecurityPrincipal(actor, tenant);
  if (!fresh || fresh.id !== actor) throw deny();
  const principal = intersectPlatformPrincipal(fresh, modelAccess?.principal ?? session.principal!);
  if (!principal.permissions?.includes("logic.run")) throw deny("Current Function execution permission is required.");
  const current = await services.logic.getFunction(requested.id, tenant), artifact = current?.source?.artifact;
  if (!current || current.version !== requested.version || current.status === "deprecated" || current.visibility === "hidden"
    || current.runtime?.deployment !== "deployed" || current.source?.kind !== "code_repository" || !current.source.repositoryId || !artifact) throw deny();
  const binding = current.projectBinding;
  if (!binding?.projectId || !binding.resourceId || !binding.resourceType) throw deny("A current Function repository resource is required for model dispatch.");
  const resource = (await services.projects.getResource(binding.projectId, binding.resourceId, { ...tenant, actor,
    actorGroups: principal.groups, actorPermissions: principal.permissions, actorMarkingIds: principal.markingIds })).resource;
  if (!resource || resource.projectId !== binding.projectId || resource.resourceId !== binding.resourceId
    || resource.resourceType !== binding.resourceType || resource.status !== "active") throw deny();
  const versions = (await services.logic.listFunctionVersions?.(current.id, tenant) ?? []).filter(version => version.version === current.version);
  if (versions.length !== 1 || versions[0]!.functionId !== current.id || versions[0]!.definition.id !== current.id || versions[0]!.definition.version !== current.version
    || digest(versions[0]!.definition.source?.artifact ?? null) !== digest(artifact)) throw deny("The immutable Function publication could not be verified.");
  const deployment = await services.logic.getFunctionDeployment?.(current.id, tenant);
  if (!deployment || deployment.repositoryId !== current.source.repositoryId || deployment.buildId !== artifact.buildId
    || deployment.artifactSha256 !== artifact.artifactSha256 || deployment.functionVersions[current.id] !== current.version
    || deployment.desiredState !== "running" || deployment.observedState !== "running" || !deployment.runtimeId
    || !Number.isInteger(deployment.replicas) || deployment.replicas! < deployment.configuration.minReplicas
    || deployment.replicas! > deployment.configuration.maxReplicas) throw deny("The Function repository deployment is not running.");
  return {functionId: current.id, version: current.version, definitionSha256: digest(current), repositoryId: current.source.repositoryId,
    buildId: artifact.buildId, artifactSha256: artifact.artifactSha256, deploymentId: deployment.deploymentId,
    deploymentRevision: deployment.revision, projectId: binding.projectId, resourceId: binding.resourceId, resourceType: binding.resourceType};
}

/** Call only after primary auth verified the signed Function token; JSON is not a proof source. */
export async function authorizeFunctionRuntimeModelPublication(request: IncomingMessage, services: Services,
  original: Session, input: {functionId: string; buildId: string; artifactSha256: string; modelId?: string}) {
  const header = request.headers.authorization;
  const token = (Array.isArray(header) ? header[0] : header)?.match(/^Bearer\s+(fprt1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/iu)?.[1];
  let claims: PlatformFunctionRuntimeTokenClaims;
  try {claims = JSON.parse(Buffer.from(token!.split(".")[1]!, "base64url").toString("utf8"));} catch {throw deny();}
  const publication = claims.modelPublication, tenant = routeSessionTenantScope(original);
  if (!validPlatformFunctionRuntimeModelPublication(publication) || claims.sub !== original.user.userId
    || claims.org !== tenant.organizationId || claims.space !== tenant.spaceId || claims.functionId !== input.functionId
    || publication.functionId !== input.functionId || publication.buildId !== input.buildId || publication.artifactSha256 !== input.artifactSha256)
    throw deny("A signed immutable Function model publication proof is required; obtain a new execution credential.");
  const reference = claims.modelAuthority;
  if (!validFunctionModelAuthorityReference(reference) || !services.functionModelAuthority) throw deny("A durable original model authority is required; obtain a new primary execution grant.");
  const binding = {reference,actor:original.user.userId,...tenant,functionId:publication.functionId,runId:claims.runId,publication,...(input.modelId?{modelId:input.modelId}:{})};
  const modelAccess = await services.functionModelAuthority.resolve(binding);
  const authorize = async () => {
    const session = await refreshRouteSession(request, services.auth!);
    if (!routeSessionHasVerifiedIdentity(session) || session.principal?.source !== "function_runtime"
      || session.user.userId !== original.user.userId || digest(routeSessionTenantScope(session)) !== digest(tenant)) throw deny();
    const currentAccess = await services.functionModelAuthority!.resolve(binding);
    if (digest(await resolveFunctionRuntimeModelPublication(services, session, {id: publication.functionId, version: publication.version}, currentAccess)) !== digest(publication)) throw deny();
  };
  await authorize();
  return {publication, authorize, modelAccess, reference, runId:claims.runId, claims};
}


/** Renew only an authenticated delegated execution; never recapture it as a primary identity. */
export async function refreshFunctionRuntimeModelToken(request: IncomingMessage, services: Services, session: Session) {
  if (session.principal?.source !== "function_runtime" || !services.auth) throw deny();
  const header=request.headers.authorization,token=(Array.isArray(header)?header[0]:header)?.match(/^Bearer\s+(fprt1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/iu)?.[1];
  let claims:PlatformFunctionRuntimeTokenClaims;
  try{claims=JSON.parse(Buffer.from(token!.split(".")[1]!,"base64url").toString("utf8"));}catch{throw deny();}
  if(!validPlatformFunctionRuntimeModelPublication(claims.modelPublication))throw deny();
  const source=await authorizeFunctionRuntimeModelPublication(request,services,session,{functionId:claims.functionId,buildId:claims.modelPublication.buildId,artifactSha256:claims.modelPublication.artifactSha256});
  const notAfter=Math.min((claims.executionNotAfter??claims.exp)*1000,Date.parse(source.modelAccess.authorityExpiresAt));
  await source.authorize();
  const seconds=Math.min(300,Math.floor((notAfter-Date.now())/1000));
  if(seconds<1)throw deny("Original model execution authority expired.");
  return services.auth.issueFunctionRuntimeToken(session.user,{functionId:claims.functionId,runId:claims.runId,tenant:routeSessionTenantScope(session),ttlSeconds:seconds,
    notAfter:new Date(notAfter).toISOString(),
    ...(claims.projectScope?{projectScope:claims.projectScope}:{}),modelPublication:source.publication,modelAuthority:source.reference,
    ...(claims.modelExecution?{modelExecution:claims.modelExecution}:{})});
}
