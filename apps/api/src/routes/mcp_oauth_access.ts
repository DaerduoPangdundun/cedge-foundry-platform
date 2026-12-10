import {cadTimingSpan} from "../platform/cad/cad_timing.js";
import type { IncomingMessage } from "node:http";
import { isDeepStrictEqual } from "node:util";
import { platformOperationAuthorityDigest } from "../platform/operations/platform_operation_project_authority.js";
import type {PlatformOperationDefinition, PlatformOperationIdentity, PlatformOperationTarget} from "#shared/platform-operations";
import {isMcpAccountReadOperation,isMcpAccountAccessOperation} from '../platform/mcp/oauth/platform_mcp_oauth_account_read.js';
import { platformOperationTargetResourceScope } from "#shared/platform-operations";
import type { PlatformAuthSessionResponse } from "#shared/identity";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { McpOAuthService, McpOAuthVerifiedGrant } from "../platform/mcp/oauth/platform_mcp_oauth_contract.js";
import type {McpToolSurfaceRecord} from "#shared/mcp";
import { bindVerifiedRouteCredential, refreshRouteSession } from "./route_auth.js";
import { requestHasApplicationToken } from "./applications/application_restrictions.js";
import { HttpRouteError } from "../http/route_helpers.js";
import { isPlatformMcpCredentialPath as isMcpCredentialPath } from "../http/platform_mcp_http_security.js";
import type {McpOAuthStoredResultScope} from '../platform/mcp/oauth/platform_mcp_oauth_result_scope.js';

interface OAuthRequest { service: McpOAuthService; auth: PlatformAuthService; token: string; grant: McpOAuthVerifiedGrant; transportGrant: McpOAuthVerifiedGrant; connectionUrl: URL;
  presentationStatus?: Promise<PlatformAuthSessionResponse["auth"]>;
  nativeCadAuthorizations: Map<string, McpOAuthVerifiedGrant> }
const requests = new WeakMap<IncomingMessage, OAuthRequest>();
declare const modelRefreshBrand: unique symbol;
export interface McpOAuthNativeCadModelRefresh {readonly [modelRefreshBrand]: true}
interface NativeCadModelRefresh {
  request: IncomingMessage;
  auth: PlatformAuthService;
  bound?: OAuthRequest;
  scope: {projectId?: string; resourceId?: string; resourceType?: string};
  credential?: {
    service: McpOAuthService;
    session: PlatformAuthSessionResponse;
    digest: string;
    currentDigest(): string;
  };
}
const nativeCadModelRefreshes = new WeakMap<McpOAuthNativeCadModelRefresh, NativeCadModelRefresh>();
export { isMcpCredentialPath };
function denied(message = "OAuth MCP authority is unavailable", status = 403): never { throw new HttpRouteError(message, status); }
function scopeFor(grant: McpOAuthVerifiedGrant): {projectId?: string; resourceId?: string; resourceType?: string} {
  return (grant.accessMode === 'all_projects_read' || grant.accessMode === 'all_projects_access') ? {} : {projectId: grant.projectId, ...platformOperationTargetResourceScope(grant.target)};
}
function selectedReadScope(url: URL) {
  return Object.fromEntries(['projectId','resourceId','resourceType'].flatMap(key => url.searchParams.has(key) ? [[key,url.searchParams.get(key)!]] : []));
}
function sameTransportGrant(fresh: McpOAuthVerifiedGrant, original: McpOAuthVerifiedGrant): boolean {
  return fresh.grantId === original.grantId && fresh.actor === original.actor && fresh.clientId === original.clientId
    && fresh.organizationId === original.organizationId && fresh.spaceId === original.spaceId
    && fresh.resource === original.resource && fresh.issuer === original.issuer && fresh.accessMode === original.accessMode
    && isDeepStrictEqual(scopeFor(fresh), scopeFor(original)) && isDeepStrictEqual(fresh.target, original.target);
}
async function sessionForGrant(bound: OAuthRequest, fresh: McpOAuthVerifiedGrant): Promise<PlatformAuthSessionResponse> {
  bound.presentationStatus ??= Promise.resolve().then(() => bound.auth.status()).then(status => structuredClone(status));
  return {ok: true, authenticated: true,
    user: {...fresh.user, organizationId: fresh.organizationId, defaultSpaceId: fresh.spaceId},
    principal: fresh.principal,
    auth: structuredClone(await cadTimingSpan("route.presentation", () => bound.presentationStatus!))};
}

/** One resolver invocation owns this opaque checkpoint. It never enters the route-session cache. */
export function beginMcpOAuthNativeCadModelRefresh(request: IncomingMessage, auth: PlatformAuthService,
  scope: {projectId?: string; resourceId?: string; resourceType?: string}): McpOAuthNativeCadModelRefresh {
  const refresh = Object.freeze({}) as McpOAuthNativeCadModelRefresh;
  nativeCadModelRefreshes.set(refresh, {request, auth, bound: requests.get(request), scope: Object.fromEntries(
    Object.entries(scope).filter(([, value]) => value !== undefined))});
  return refresh;
}
export function consumeMcpOAuthNativeCadModelSession(request: IncomingMessage, auth: PlatformAuthService,
  refresh: McpOAuthNativeCadModelRefresh): PlatformAuthSessionResponse {
  const owned = nativeCadModelRefreshes.get(refresh);
  nativeCadModelRefreshes.delete(refresh);
  const current = owned?.credential, bound = owned?.bound;
  if (!owned || !current || !bound || owned.request !== request || owned.auth !== auth || requests.get(request) !== bound
    || bound.auth !== auth || bound.service !== current.service || current.currentDigest() !== current.digest)
    denied("The native CAD model credential checkpoint is unavailable");
  return current.session;
}

/** Authenticate the independent OAuth primary credential before the ordinary cookie/API-key router boundary. */
export async function bindMcpOAuthRequest(request: IncomingMessage, url: URL, context: { auth?: PlatformAuthService; oauth?: McpOAuthService }): Promise<boolean> {
  const header = request.headers.authorization, token = typeof header === "string" && /^Bearer [^\s]+$/i.test(header) ? header.slice(7) : undefined;
  if (!token?.startsWith("fma.")) return false;
  if (!isMcpCredentialPath(url.pathname) || !context.oauth?.isAccessToken(token) || !context.auth) denied("OAuth is unavailable for this endpoint", 401);
  if (request.headers.cookie || requestHasApplicationToken(request) || url.searchParams.has("scope") && url.searchParams.get("scope") !== "project"
    || url.searchParams.get("includeRuntimeTools") === "true") denied("OAuth requires its MCP scope and cannot mix credentials");
  const grant = await context.oauth.verifyAccessToken(token, context.oauth.resource);
  const expected = scopeFor(grant);
  for (const key of ["projectId", "resourceId", "resourceType"] as const) {
    const supplied = url.searchParams.getAll(key);
    if (supplied.length > 1 || (grant.accessMode !== 'all_projects_read' && grant.accessMode !== 'all_projects_access') && supplied.length && supplied[0] !== expected[key]) denied("OAuth target does not match the requested MCP scope");
    if (expected[key]) url.searchParams.set(key, expected[key]!);
  }
  const bound: OAuthRequest = { service: context.oauth, auth: context.auth, token, grant, transportGrant: grant, connectionUrl: new URL(url), nativeCadAuthorizations: new Map() };
  requests.set(request, bound);
  // Public login presentation is request-owned. Business identity comes from the
  // original credential resolver or one invocation's validated native refresh.
  bindVerifiedRouteCredential(request, context.auth, async () => {
    const fresh = await bound.service.verifyAccessToken(bound.token, bound.service.resource);
    if (!sameTransportGrant(fresh, grant)) denied();
    bound.grant = fresh;
    return sessionForGrant(bound, fresh);
  });
  return true;
}
export function hasMcpOAuthRequest(request: IncomingMessage): boolean { return requests.has(request); }
export function hasMcpAccountRequest(request:IncomingMessage):boolean {
  const mode=requests.get(request)?.grant.accessMode;return mode==='all_projects_read'||mode==='all_projects_access';
}
export function hasMcpFullAccountRequest(request:IncomingMessage):boolean {return requests.get(request)?.grant.accessMode==='all_projects_access';}
export async function rememberMcpOAuthResultScope(request:IncomingMessage,scope:McpOAuthStoredResultScope,result:{resultRef?:{resultId:string;sha256:string}}){
  const bound=requests.get(request);if(!bound||!hasMcpAccountRequest(request)||!result.resultRef)return;
  await refreshRouteSession(request,bound.auth);await bound.service.rememberResultScope(bound.grant,result.resultRef.resultId,result.resultRef.sha256,scope);
}
export async function resolveMcpOAuthResultScope(request:IncomingMessage,resultId:string){
  const bound=requests.get(request);if(!bound||!hasMcpAccountRequest(request))denied();
  await refreshRouteSession(request,bound.auth);return bound.service.resolveResultScope(bound.grant,resultId);
}
export async function authorizeMcpOAuthStoredResult(request:IncomingMessage,resultId:string,sha256:string,scope:{projectId?:string;resourceId?:string;resourceType?:string},result:unknown){
  if(!hasMcpFullAccountRequest(request))return;
  const grant=requests.get(request)!.grant,operation=result as {kind?:string;execution?:{actor?:string;organizationId?:string;spaceId?:string;projectId?:string;resourceId?:string;resourceType?:string}};
  const execution=operation?.execution;
  if(operation?.kind!=='platform_operation_result'||!execution||execution.actor!==grant.actor||execution.organizationId!==grant.organizationId||execution.spaceId!==grant.spaceId
    ||['projectId','resourceId','resourceType'].some(key=>execution[key as keyof typeof execution]!==scope[key as keyof typeof scope]))denied('The original operation execution does not match this MCP credential');
  const original=await resolveMcpOAuthResultScope(request,resultId);
  const selected=Object.fromEntries(['projectId','resourceId','resourceType'].flatMap(key=>scope[key as keyof typeof scope]===undefined?[]:[[key,scope[key as keyof typeof scope]]]));
  if(original.sha256!==sha256||!isDeepStrictEqual(original.scope,selected))denied('The result does not match its original MCP credential or scope');
}
/** Capture only the current server-issued OAuth primary credential; never the human login cookie. */
export async function captureMcpOAuthModelCredential(request: IncomingMessage) {
  const bound=requests.get(request);if(!bound) denied('An authenticated MCP credential is required',401);
  await refreshRouteSession(request,bound.auth);
  return bound.service.captureModelAuthorityCredential(bound.grant);
}
/** Finish a catalog read against a still-live original connection; no domain proof is cached. */
export async function reauthorizeMcpOAuthRequest(request: IncomingMessage): Promise<void> {
  const bound = requests.get(request);
  if (bound) await refreshRouteSession(request, bound.auth);
}
export async function authorizeMcpOAuthOperation(request: IncomingMessage, identity: Omit<PlatformOperationIdentity, "generation">,
  input?: Readonly<Record<string, unknown>>, url?: URL): Promise<void> {
  const bound = requests.get(request); if (!bound) return;
  await refreshRouteSession(request, bound.auth);
  const { generation: _generation, ...stable } = identity as PlatformOperationIdentity;
  const authorizedGrant = bound.grant;
  await bound.service.authorizeOperation(authorizedGrant, { operation: stable, target: authorizedGrant.target,
    ...((authorizedGrant.accessMode === 'all_projects_read' || authorizedGrant.accessMode === 'all_projects_access') ? {scope: selectedReadScope(url ?? bound.connectionUrl)} : {}),
    ...(input !== undefined ? { input } : {}), surface: "mcp" });
  if (input !== undefined) {
    const key = nativeCadAuthorizationKey(stable, input);
    if (!bound.nativeCadAuthorizations.has(key) && bound.nativeCadAuthorizations.size >= 100) bound.nativeCadAuthorizations.delete(bound.nativeCadAuthorizations.keys().next().value!);
    bound.nativeCadAuthorizations.set(key, authorizedGrant);
  }
}
function nativeCadAuthorizationKey(identity: Omit<PlatformOperationIdentity, "generation">, input: Readonly<Record<string, unknown>>) {
  return platformOperationAuthorityDigest({identity, input});
}
/** Server-only inner CAD identity checkpoint. The outer dispatch and delivery still use full domain authorization. */
export async function refreshMcpOAuthNativeCadOperationCredential(request: IncomingMessage, identity: Omit<PlatformOperationIdentity, "generation">,
  input: Readonly<Record<string, unknown>>, url?: URL,
  modelRefresh?: McpOAuthNativeCadModelRefresh): Promise<void | McpOAuthNativeCadModelRefresh> {
  const bound = requests.get(request); if (!bound) return;
  const consumer = modelRefresh === undefined ? undefined : nativeCadModelRefreshes.get(modelRefresh);
  if (modelRefresh !== undefined && (!consumer || consumer.request !== request || consumer.auth !== bound.auth
    || consumer.bound !== bound || consumer.credential))
    denied("The native CAD model credential checkpoint has a different owner");
  const {generation: _generation, ...stable} = identity as PlatformOperationIdentity;
  const original = bound.nativeCadAuthorizations.get(nativeCadAuthorizationKey(stable, input));
  if (!original) denied("The exact CAD request has not passed full outer authorization");
  const account = original.accessMode === 'all_projects_read' || original.accessMode === 'all_projects_access';
  const currentScope = () => account ? selectedReadScope(url ?? bound.connectionUrl) : scopeFor(original);
  const currentDigest = () => platformOperationAuthorityDigest({operation: stable, target: original.target, input, scope: currentScope()});
  const digest = currentDigest();
  const service = bound.service;
  const refreshed = await service.refreshNativeCadOperationCredential(original, {operation: stable, target: original.target, input, surface: "mcp",
    ...(account ? {scope: currentScope()} : {})});
  if (refreshed === undefined) return;
  if (!refreshed || !refreshed.grant || requests.get(request) !== bound || bound.service !== service
    || refreshed.authority !== bound.auth || !sameTransportGrant(refreshed.grant, bound.transportGrant)
    || currentDigest() !== digest) denied("The original native CAD credential changed during refresh");
  if (!consumer) return;
  // Scope normalization outside this exact selector keeps the ordinary session resolver.
  if (!isDeepStrictEqual(consumer.scope, currentScope())) return;
  const session = await sessionForGrant(bound, refreshed.grant);
  if (requests.get(request) !== bound || currentDigest() !== digest) denied("The native CAD request changed during refresh");
  consumer.credential = {service, session, digest, currentDigest};
  return modelRefresh;
}
export async function authorizeMcpOAuthCatalogEntry(request: IncomingMessage, name: string, definition?: PlatformOperationDefinition): Promise<boolean> {
  const bound = requests.get(request); if (!bound) return true;
  if (bound.grant.accessMode === 'all_projects_access') return Boolean(definition && isMcpAccountAccessOperation(definition, bound.grant.grantedScope ?? ''));
  if (bound.grant.accessMode === 'all_projects_read') return Boolean(definition && isMcpAccountReadOperation(definition));
  const candidates = bound.grant.operationBindings.filter(binding => binding.operation.apiName === name);
  if (candidates.length !== 1) return false;
  await authorizeMcpOAuthOperation(request, candidates[0]!.operation); return true;
}
export function mcpOAuthTarget(request: IncomingMessage): PlatformOperationTarget | undefined { return requests.get(request)?.grant.target; }

/** Revalidated server-only grant identity. No access token or client-supplied identifier escapes. */
export async function resolveMcpOAuthCredentialIdentity(request: IncomingMessage): Promise<{kind: "mcp_oauth"; id: string; expiresAt: string}> {
  const bound = requests.get(request);
  if (!bound) denied("An authenticated OAuth request is required");
  await refreshRouteSession(request, bound.auth);
  return {kind: "mcp_oauth", id: bound.grant.grantId, expiresAt: bound.grant.expiresAt};
}

/** Exact consent pins are public business parameters. Show them in the caller's
 * authorized catalog so independent clients can construct a valid request. */
export function projectMcpOAuthToolInput(request: IncomingMessage, tool: McpToolSurfaceRecord): McpToolSurfaceRecord {
  const bound = requests.get(request);
  if (!bound) return tool;
  if ((bound.grant.accessMode === 'all_projects_read' || bound.grant.accessMode === 'all_projects_access')) return tool;
  const bindings = bound.grant.operationBindings.filter(binding => binding.operation.apiName === tool.source.id);
  if (tool.kind !== "platform_operation" || bindings.length !== 1) denied();
  const pins = bindings[0]!.requestPins ?? {}, schema = tool.schema.inputSchema;
  if (!schema || schema.type !== "object") denied("OAuth operation input schema is unavailable", 503);
  const properties = {...schema.properties as Record<string, Record<string, unknown>>};
  for (const [name, value] of Object.entries(pins)) {
    if (!Object.hasOwn(properties, name) || typeof properties[name] !== "object" || properties[name] === null
      || Array.isArray(properties[name]) || Object.hasOwn(properties[name]!, "const") && !isDeepStrictEqual(properties[name]!.const, value)) {
      denied("OAuth operation parameters no longer match their consented contract", 409);
    }
    properties[name] = {...properties[name], const: value, default: value};
  }
  return {...tool, schema: {...tool.schema, inputSchema: {...schema, properties,
    required: [...new Set([...(schema.required as string[] | undefined ?? []), ...Object.keys(pins)])]}}};
}
