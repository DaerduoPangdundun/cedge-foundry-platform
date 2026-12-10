import {cadTimingSpan} from "../../cad/cad_timing.js";
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { isReadOnlyPlatformOperation, isSupportedPlatformMcpComputeOperation, platformOperationTargetResourceScope } from '#shared/platform-operations';
import type { PlatformPrincipal } from '#shared/identity';
import type { DeveloperApplicationOperationBinding } from '#shared/developer-applications';
import type { PlatformOperationDefinition, PlatformOperationTarget } from '#shared/platform-operations';
import { intersectPlatformPrincipal } from '../../identity/access/platform_principal_authority.js';
import { platformOperationAuthorityDigest as digest } from '../../operations/platform_operation_project_authority.js';
import { normalizeOperationBindings } from '../../developer-applications/developer_application_operation_bindings.js';
import { decodeBoundedBase64UrlJson } from '../../../core/limits/platform_bounded_encoding.js';
import { McpOAuthStore, oauthScopeSchema, type McpOAuthGrantRecord, type McpOAuthClientRecord, type McpOAuthStored } from './platform_mcp_oauth_store.js';
import { McpOAuthError, type McpOAuthServiceOptions, type McpOAuthService, type McpOAuthActor, type McpOAuthVerifiedGrant, type McpOAuthAuthorizeOperation } from './platform_mcp_oauth_contract.js';
import { isNativeCadCredentialRefreshOperation } from './platform_mcp_oauth_native_cad.js';
import {verifiedPlatformObjectAccess} from '../../identity/access/platform_verified_object_access.js';
import {bindPlatformModelAccessContext, copyPlatformModelAccessContext} from '../../model-resources/platform_model_access_context.js';
import {boundedMcpReads} from '../platform_mcp_bounded_reads.js';
import {resolveMcpOAuthHumanIdentity} from './platform_mcp_oauth_identity.js';
import {isMcpAccountReadOperation,isMcpAccountAccessOperation} from './platform_mcp_oauth_account_read.js';
import {bindExternalModelCredentialResolver} from '../../identity/credentials/platform_external_model_credential.js';
import type {ModelAuthorityCredentialReference,ModelAuthorityCredentialSnapshot} from '../../identity/credentials/platform_model_authority_credential.js';
import {McpOAuthResultScopeStore} from './platform_mcp_oauth_result_scope.js';
import {createDoubaoService} from '../doubao/doubao_service.js';
export type { McpOAuthService, McpOAuthVerifiedGrant, McpOAuthServiceOptions } from './platform_mcp_oauth_contract.js';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const eq = (left: string, right: string) => left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right));
// A short durable retry window lets concurrent client requests share one rotation.
// Only a holder of the old refresh secret can decrypt the cached response.
function encryptRefreshResponse(token: string, response: Awaited<ReturnType<McpOAuthService['refreshToken']>>) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', createHash('sha256').update(token).digest(), iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(response), 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url');
}
function decryptRefreshResponse(token: string, value: string): Awaited<ReturnType<McpOAuthService['refreshToken']>> {
    const bytes = Buffer.from(value, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', createHash('sha256').update(token).digest(), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'));
}
/** Consent cannot delegate an operation that rejects the resulting OAuth principal. */
function oauthOperation(definition: PlatformOperationDefinition, scope = 'mcp:read'): boolean {
    const scopes = scope.split(' ');
    return (isReadOnlyPlatformOperation(definition) && scopes.includes('mcp:read')
        || isSupportedPlatformMcpComputeOperation(definition) && scopes.includes('mcp:compute')) && definition.surfaces.includes('mcp')
        && (!definition.allowedPrincipalSources || definition.allowedPrincipalSources.includes('mcp_oauth'))
        && Boolean(definition.sdk?.authority);
}
function requestedScope(value?: string): NonNullable<McpOAuthGrantRecord['requestedScope']> {
    const values = (value ?? 'mcp:read mcp:write mcp:compute').split(' '), supported = ['mcp:read','mcp:write','mcp:compute'];
    if (!values.length || new Set(values).size !== values.length || values.some(item => !supported.includes(item)))
        return error('invalid_scope', 'Supported scopes are mcp:read, mcp:write and mcp:compute.');
    return oauthScopeSchema.parse(supported.filter(item => values.includes(item)).join(' '));
}
function error(code = 'invalid_request', message = 'OAuth request is invalid.', status = 400): never { throw new McpOAuthError(code, message, status); }
function origin(value: string, allowLoopback = false) { const url = new URL(value); if (url.origin !== value || url.username || url.password || url.protocol !== 'https:' && !(allowLoopback && url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))
    error('server_error', 'OAuth requires an explicitly configured secure public origin.', 503); return url.origin; }
function redirect(value: string) { const url = new URL(value); if (value.length > 2048 || url.username || url.password || url.hash || url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))
    error('invalid_redirect_uri', 'A registered HTTPS or loopback redirect is required.'); return value; }
function opaque(prefix: string, record: {
    recordId: string;
    organizationId: string;
    spaceId: string;
}) { return `${prefix}.${Buffer.from(JSON.stringify([record.organizationId, record.spaceId, record.recordId])).toString('base64url')}.${secret()}`; }
function locator(token: string, prefix: string) { try {
    if (token.length > 2048)
        error();
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== prefix || !/^[A-Za-z0-9_-]{43}$/.test(parts[2]))
        error();
    const value = decodeBoundedBase64UrlJson(parts[1], 1536, 'OAuth locator');
    if (!Array.isArray(value) || value.length !== 3 || value.some(item => typeof item !== 'string' || !item.length || item.length > 256))
        error();
    return {
        organizationId: value[0] as string, spaceId: value[1] as string, recordId: value[2] as string
    };
}
catch {
    error('invalid_grant', 'OAuth credential is invalid.');
} }
export function createMcpOAuthService(options: McpOAuthServiceOptions): McpOAuthService {
    const issuer = origin(options.publicOrigin, options.allowLoopbackHttp), resource = `${issuer}/api/mcp`, store = new McpOAuthStore(options.kernel, options.namespace), now = options.now ?? (() => new Date().toISOString());
    if (!options.storageTenant.organizationId || !options.storageTenant.spaceId)
        error('server_error', 'OAuth storage tenant is required.', 503);
    const ttl = options.accessTokenTtlSeconds ?? 24 * 60 * 60;
    const refreshTtl = options.refreshTokenTtlSeconds ?? 30 * 24 * 60 * 60;
    const resultScopes=new McpOAuthResultScopeStore(options.kernel,options.namespace);
    if (!Number.isSafeInteger(ttl) || ttl < 60 || ttl > 86400
        || !Number.isSafeInteger(refreshTtl) || refreshTtl < ttl || refreshTtl > 90 * 86400)
        error('server_error', 'OAuth token lifetime is invalid.', 503);
    const issued = new WeakMap<object, {
        recordId: string;
        organizationId: string;
        spaceId: string;
        tokenHash: string;
        verifiedDigest: string;
    }>();
    // A successful outer domain check is a prerequisite, never a reusable execution grant.
    // The route retains this original issued object only within its IncomingMessage.
    const nativeCadAuthorizations = new WeakMap<object, Map<string, string>>();
    const authorizationKey = (request: McpOAuthAuthorizeOperation) => digest({operation: request.operation, target: request.target, input: request.input});
    const grantAuthorityDigest = (record: McpOAuthGrantRecord) => digest({recordId: record.recordId, issuer: record.issuer, resource: record.resource,
        organizationId: record.organizationId, spaceId: record.spaceId, actor: record.actor, clientId: record.clientId, principal: record.principal,
        projectId: record.projectId, accessMode: record.accessMode, requestedScope: record.requestedScope, grantedScope: record.grantedScope, operationBindings: record.operationBindings,
        tokenHash: record.tokenHash, tokenExpiresAt: record.tokenExpiresAt});
    const nativeResolvers = new WeakMap<NonNullable<ReturnType<McpOAuthServiceOptions['auth']>>, (reference: ModelAuthorityCredentialReference) => Promise<ModelAuthorityCredentialSnapshot>>();
    function bindNativeCredentialAuthority(authority: NonNullable<ReturnType<McpOAuthServiceOptions['auth']>>) {
        let resolver = nativeResolvers.get(authority);
        if (!resolver) {
            resolver = async reference => {
                if (options.auth() !== authority)
                    error('access_denied', 'Original OAuth identity authority changed.', 403);
                const snapshot = await resolveNativeCredential(reference);
                if (options.auth() !== authority)
                    error('access_denied', 'Original OAuth identity authority changed.', 403);
                return snapshot;
            };
            nativeResolvers.set(authority, resolver);
        }
        bindExternalModelCredentialResolver(authority, issuer, options.namespace, resolver);
    }
    const operations = () => options.operations() ?? error('server_error', 'OAuth operation authority is unavailable.', 503);
    async function fresh(actor: McpOAuthActor, humanSession = false) {
        if (actor.principal.id !== actor.actor || humanSession && actor.principal.source !== 'verified_session')
            error('access_denied', 'A human platform session is required.', 403);
        const authority = options.auth();
        const identity = await cadTimingSpan("oauth.human", () => resolveMcpOAuthHumanIdentity(authority, actor));
        if (!authority || options.auth() !== authority)
            error('server_error', 'OAuth human identity authority changed.', 503);
        bindNativeCredentialAuthority(authority);
        return identity;
    }
    const access = (actor: McpOAuthActor, projectId: string | undefined, target: PlatformOperationTarget, reauthorizeCredential?: () => Promise<void>) => {
        // Preview, consent, exchange and calls must resolve the same delegated domain authority.
        // The human session remains the separate authority for approving the pending request.
        const principal: PlatformPrincipal = {...actor.principal, source: 'mcp_oauth'};
        const scoped = {organizationId: actor.organizationId, spaceId: actor.spaceId, ...platformOperationTargetResourceScope(target),
            ...(projectId ? {projectId} : {}), principal, mode: 'read' as const};
        if (reauthorizeCredential) {
            bindPlatformModelAccessContext(scoped, {actorId: actor.actor, organizationId: actor.organizationId, spaceId: actor.spaceId,
                principal, resolvePrincipal: async (id, tenant) => {
                if (id !== actor.actor || tenant.organizationId !== actor.organizationId || tenant.spaceId !== actor.spaceId) return null;
                await reauthorizeCredential();
                const current = await fresh({...actor, principal});
                await reauthorizeCredential();
                return current.principal;
            }});
        } else {
            const original = verifiedPlatformObjectAccess(actor);
            if (original) copyPlatformModelAccessContext(original, scoped);
        }
        return scoped;
    };
    // An explicit compute grant must pass both the registry's use-mode gate and
    // the native domain's current write ACL. Read grants keep their read mode.
    const sdkAccess = (scoped: ReturnType<typeof access>, definition: PlatformOperationDefinition) => {
        const delegated = {...scoped, mode: isSupportedPlatformMcpComputeOperation(definition) ? 'use' as const : 'read' as const};
        copyPlatformModelAccessContext(scoped, delegated);
        return delegated;
    };
    async function client(clientId: string, read = (id: string): Promise<McpOAuthStored<McpOAuthClientRecord> | null> => store.read<McpOAuthClientRecord>('client', id, options.storageTenant)) { const current = await read(clientId); if (!current || current.record.status !== 'active' || current.record.issuer !== issuer)
        error('invalid_client', 'OAuth client is unavailable.', 401); return current.record; }
    async function active(recordId: string, tenant: {
        organizationId: string;
        spaceId: string;
    }) { return store.withGrantClientReads(recordId, tenant, options.storageTenant, async reads => {
        const current = await reads.readGrant(); if (!current || current.record.status !== 'active' || current.record.issuer !== issuer || current.record.resource !== resource || !current.record.tokenExpiresAt || current.record.tokenExpiresAt <= now()
            || (current.record.accessMode === 'all_projects_read' || current.record.accessMode === 'all_projects_access'
                ? (current.record.accessMode === 'all_projects_read' ? current.record.grantedScope !== 'mcp:read' || !current.record.requestedScope?.split(' ').includes('mcp:read')
                    : !current.record.grantedScope || current.record.grantedScope !== current.record.requestedScope)
                    || Boolean(current.record.projectId) || Boolean(current.record.operationBindings?.length)
                : !current.record.projectId || !current.record.operationBindings?.length))
        error('invalid_token', 'OAuth grant is expired or revoked.', 401); await client(current.record.clientId, reads.readClient); return current;
    }); }
    function issueVerifiedGrant(record: McpOAuthGrantRecord, current: Awaited<ReturnType<typeof fresh>>,
        location: {recordId: string; organizationId: string; spaceId: string} = record): McpOAuthVerifiedGrant {
        const actor = {actor: record.actor, organizationId: record.organizationId, spaceId: record.spaceId, principal: record.principal};
        const account = record.accessMode === 'all_projects_read' || record.accessMode === 'all_projects_access';
        const target: PlatformOperationTarget = account ? {kind: 'project'} : record.operationBindings![0].target;
        if (!account && record.operationBindings!.some(binding => digest(binding.target) !== digest(target)))
            error('server_error', 'OAuth grant target is inconsistent.', 503);
        const result: McpOAuthVerifiedGrant = {
            ...actor, grantId: record.recordId, clientId: record.clientId, user: {
                ...current.user, roles: current.principal.roles ?? [], groups: current.principal.groups ?? [], permissions: current.principal.permissions ?? [], organizationIds: current.principal.organizationIds ?? [], markingIds: current.principal.markingIds ?? [], classificationIds: current.principal.classificationIds ?? [], attributes: current.principal.attributes ?? {}
            }, ...(record.accessMode ? {accessMode: record.accessMode} : {}), grantedScope: record.grantedScope, projectId: record.projectId ?? '', target, principal: {
                ...current.principal, source: 'mcp_oauth'
            }, operationBindings: structuredClone(record.operationBindings ?? []), expiresAt: record.tokenExpiresAt!, resource, issuer
        };
        issued.set(result, {
            recordId: location.recordId, organizationId: location.organizationId, spaceId: location.spaceId, tokenHash: record.tokenHash!, verifiedDigest: digest(result)
        });
        return result;
    }
    async function authorizeAccountRead(verified: McpOAuthVerifiedGrant, request: McpOAuthAuthorizeOperation) {
        const proof = issued.get(verified);
        if (!proof || request.surface !== 'mcp' || digest(verified) !== proof.verifiedDigest)
            error('access_denied', 'A current MCP read credential is required.', 403);
        const {record} = await active(proof.recordId, proof);
        const definition = operations().describe(request.operation.apiName);
        const full = record.accessMode === 'all_projects_access';
        if ((!full && record.accessMode !== 'all_projects_read') || record.tokenHash !== proof.tokenHash
            || record.actor !== verified.actor || record.clientId !== verified.clientId
            || record.organizationId !== verified.organizationId || record.spaceId !== verified.spaceId
            || !definition || !(full ? isMcpAccountAccessOperation(definition, record.grantedScope!) : isMcpAccountReadOperation(definition)))
            error('access_denied', 'The operation is outside this connection scope.', 403);
        const authority = options.auth();
        const identity = await fresh({actor: record.actor, organizationId: record.organizationId,
            spaceId: record.spaceId, principal: record.principal});
        const scoped = access({...verified, principal: identity.principal}, request.scope?.projectId, {kind: 'project'}, async () => {
            const current = await active(proof.recordId, proof);
            if (current.record.tokenHash !== proof.tokenHash || current.record.accessMode !== record.accessMode)
                error('invalid_token', 'OAuth read credential changed.', 401);
        });
        if (request.scope?.resourceId) Object.assign(scoped, {resourceId: request.scope.resourceId});
        if (request.scope?.resourceType) Object.assign(scoped, {resourceType: request.scope.resourceType});
        if (full && definition.projectAccess === 'write') Object.assign(scoped, {mode: 'use'});
        operations().assertContract(request.operation, scoped, 'mcp');
        await operations().authorizeScope(request.operation.apiName, scoped, 'mcp');
        const delivery = await active(proof.recordId, proof);
        if (delivery.record.tokenHash !== proof.tokenHash || grantAuthorityDigest(record) !== grantAuthorityDigest(delivery.record))
            error('invalid_token', 'OAuth read credential changed during authorization.', 401);
        return {record, identity, authority, definition};
    }
    function nativeReference(record: McpOAuthGrantRecord): ModelAuthorityCredentialReference {
        return {kind:'mcp_oauth', organizationId:record.organizationId, spaceId:record.spaceId, actor:record.actor,
            credentialId:record.recordId, fingerprint:hash(grantAuthorityDigest(record)), issuer, namespace:options.namespace,
            clientId:record.clientId, expiresAt:record.tokenExpiresAt!};
    }
    async function currentAccountReference(verified:McpOAuthVerifiedGrant){
        const proof=issued.get(verified);
        if(!proof||digest(verified)!==proof.verifiedDigest)error('access_denied','A current account MCP credential is required.',403);
        const {record}=await active(proof.recordId,proof);
        if(record.tokenHash!==proof.tokenHash||!['all_projects_read','all_projects_access'].includes(record.accessMode??''))error('access_denied','An account MCP credential is required.',403);
        await fresh({actor:record.actor,organizationId:record.organizationId,spaceId:record.spaceId,principal:record.principal});
        if(grantAuthorityDigest((await active(proof.recordId,proof)).record)!==grantAuthorityDigest(record))error('invalid_token','The MCP credential changed.',401);
        return nativeReference(record);
    }
    async function resolveNativeCredential(reference: ModelAuthorityCredentialReference): Promise<ModelAuthorityCredentialSnapshot> {
        if (reference.kind !== 'mcp_oauth' || reference.issuer !== issuer || reference.namespace !== options.namespace)
            error('access_denied','The original MCP credential belongs to a different authority.',403);
        const {record} = await active(reference.credentialId,reference);
        if (record.accessMode !== 'all_projects_access' || !record.grantedScope?.split(' ').some(value=>value === 'mcp:write' || value === 'mcp:compute')
            || digest(nativeReference(record)) !== digest(reference))
            error('invalid_token','The original MCP write credential is unavailable or changed.',401);
        const identity = await fresh({actor:record.actor,organizationId:record.organizationId,spaceId:record.spaceId,principal:record.principal});
        const delivery = await active(record.recordId,record);
        if (grantAuthorityDigest(delivery.record) !== grantAuthorityDigest(record))
            error('invalid_token','The original MCP credential changed during native authorization.',401);
        return {reference:nativeReference(record),principal:{...identity.principal,source:'mcp_oauth'},expiresAt:record.tokenExpiresAt};
    }
    async function pendingConsent(requestId: string, csrfToken: string, actor: McpOAuthActor) {
        if (actor.principal.source !== 'verified_session')
            error('access_denied', 'A human platform session is required.', 403);
        const location = locator(requestId, 'fmr'), pending = await store.read<McpOAuthGrantRecord>('grant', location.recordId, location);
        if (!pending || pending.record.status !== 'pending_consent' || pending.record.issuer !== issuer || pending.record.resource !== resource
            || pending.record.actor !== actor.actor || pending.record.organizationId !== actor.organizationId || pending.record.spaceId !== actor.spaceId
            || pending.record.authorizationExpiresAt <= now() || !eq(pending.record.requestHash, hash(requestId)) || !eq(pending.record.csrfHash, hash(csrfToken)))
            error('access_denied', 'Consent is invalid or expired.', 403);
        await client(pending.record.clientId);
        return pending;
    }
    const projectAccessFor = (actor: McpOAuthActor, principal: PlatformPrincipal) => ({
        organizationId: actor.organizationId, spaceId: actor.spaceId, actor: actor.actor, actorGroups: principal.groups ?? [],
        actorPermissions: principal.permissions ?? [], actorMarkingIds: principal.markingIds ?? []
    });
    const service: McpOAuthService = {
        isAccessToken: (value) => value.startsWith('fma.'), issuer, resource, loginTenant: {...options.storageTenant}, dynamicRegistration: options.dynamicRegistration === true,
        protectedResourceMetadata: () => ({
            resource, authorization_servers: [issuer], scopes_supported: ['mcp:read', 'mcp:write', 'mcp:compute'], bearer_methods_supported: ['header'], resource_name: 'CEDGE MCP authorized operations'
        }),
        authorizationServerMetadata: () => ({
            issuer, authorization_endpoint: `${issuer}/api/mcp/oauth/authorize`, token_endpoint: `${issuer}/api/mcp/oauth/token`, revocation_endpoint: `${issuer}/api/mcp/oauth/revoke`, ...(options.dynamicRegistration ? {
                registration_endpoint: `${issuer}/api/mcp/oauth/register`
            } : {}), response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], token_endpoint_auth_methods_supported: ['none'], code_challenge_methods_supported: ['S256'], scopes_supported: ['mcp:read', 'mcp:write', 'mcp:compute'], authorization_response_iss_parameter_supported: true
        }),
        async registerClient(input) {
            const grants = input.grant_types ?? ['authorization_code'];
            if (!Array.isArray(input.redirect_uris) || !input.redirect_uris.length || input.redirect_uris.length > 10 || input.token_endpoint_auth_method && input.token_endpoint_auth_method !== 'none'
                || !Array.isArray(grants) || !grants.length || grants.length > 2 || new Set(grants).size !== grants.length || !grants.includes('authorization_code')
                || grants.some(value => value !== 'authorization_code' && value !== 'refresh_token') || input.response_types?.some(value => value !== 'code'))
                error('invalid_client_metadata');
            const redirects = [...new Set(input.redirect_uris.map(redirect))], name = input.client_name ?? 'MCP client';
            if (name.length > 128 || /[\u0000-\u001f\u007f]/.test(name))
                error('invalid_client_metadata');
            const record: McpOAuthClientRecord = {
                schemaVersion: 1, kind: 'client', recordId: randomUUID(), ...options.storageTenant, issuer, status: 'active', clientName: name, redirectUris: redirects, createdAt: now(), updatedAt: now()
            };
            await store.save(record, null);
            return {
                client_id: record.recordId, client_name: name, redirect_uris: redirects, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none'
            };
        },
        async beginAuthorization(parameters, actor) {
            const current = await fresh(actor, true), registered = await client(parameters.client_id), scope = requestedScope(parameters.scope);
            if (parameters.response_type !== 'code' || parameters.resource !== resource || parameters.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(parameters.code_challenge) || parameters.state && parameters.state.length > 1024)
                error();
            if (!registered.redirectUris.includes(parameters.redirect_uri))
                error('invalid_redirect_uri');
            const csrfToken = secret(), recordId = randomUUID(), requestId = opaque('fmr', {
                recordId, organizationId: actor.organizationId, spaceId: actor.spaceId
            }), record: McpOAuthGrantRecord = {
                schemaVersion: 1, kind: 'grant', requestedScope: scope, recordId, organizationId: actor.organizationId, spaceId: actor.spaceId, issuer, status: 'pending_consent', clientId: registered.recordId, actor: actor.actor, principal: {
                    ...current.principal, id: actor.actor, source: 'verified_session'
                }, redirectUri: parameters.redirect_uri, resource, codeChallenge: parameters.code_challenge, ...(parameters.state ? {
                    state: parameters.state
                } : {}), csrfHash: hash(csrfToken), requestHash: hash(requestId), authorizationExpiresAt: new Date(Date.parse(now()) + 300000).toISOString(), createdAt: now(), updatedAt: now()
            };
            await store.save(record, null);
            return {
                requestId, csrfToken, clientName: registered.clientName, redirectUri: registered.redirectUris.find(value => value === parameters.redirect_uri)!, expiresAt: record.authorizationExpiresAt
            };
        },
        async consentProjects(actor, signal) {
            signal?.throwIfAborted();
            const identity = await fresh(actor, true), projects = options.projects();
            if (!projects) error('server_error', 'Project authority is unavailable.', 503);
            signal?.throwIfAborted();
            const page = await projects.listProjects({...projectAccessFor(actor, identity.principal), limit: 100, status: 'active'});
            signal?.throwIfAborted();
            return page.items.map(project => ({projectId: project.projectId, projectName: project.name}));
        },
        async consentOptions(actor, query = {}) {
            query.signal?.throwIfAborted();
            if (query.target && !query.projectId || query.target && query.directory) error();
            const pending = query.authorization ? await pendingConsent(query.authorization.requestId, query.authorization.csrfToken, actor) : undefined;
            const identity = await fresh(actor, true), projects = options.projects();
            if (!projects)
                error('server_error', 'Project authority is unavailable.', 503);
            const projectAccess = projectAccessFor(actor, identity.principal);
            query.signal?.throwIfAborted();
            const selected = query.projectId ? (await projects.getProject(query.projectId, projectAccess)).project : undefined;
            if (query.projectId && (!selected || selected.status !== 'active')) error('access_denied', 'Project is unavailable.', 403);
            const page = selected ? {items: [selected]} : await projects.listProjects({
                ...projectAccess, limit: 100, status: 'active'
            }), choices = [];
            for (const project of page.items) {
                query.signal?.throwIfAborted();
                const targets: Array<{
                    target: PlatformOperationTarget;
                    name: string;
                }> = query.target ? [{target: query.target, name: query.target.kind === 'project' ? '项目读取' : query.target.resourceId}] : [{
                        target: {
                            kind: 'project'
                        }, name: '项目读取'
                    }];
                if (!query.target) {
                    let cursor: string | undefined;
                    const cursors = new Set<string>();
                    do {
                        query.signal?.throwIfAborted();
                        const resources = await projects.listResources(project.projectId, {
                            ...projectAccess, limit: 100, readShape: 'directory', metadataKeys: [], ...(cursor ? {cursor} : {})
                        });
                        targets.push(...resources.items.map(item => ({
                            target: {kind: 'project_resource' as const, resourceId: item.resourceId, resourceType: item.resourceType}, name: item.name
                        })));
                        cursor = query.directory ? resources.page.nextCursor ?? undefined : undefined;
                        if (cursor && cursors.has(cursor)) error('server_error', 'Resource directory cursor did not advance.', 503);
                        if (cursor) cursors.add(cursor);
                    } while (cursor);
                    query.signal?.throwIfAborted();
                    const seen = new Set(targets.map(item => digest(item.target)));
                    const extras = !query.directory || query.includeNativeTargets
                        ? await options.consentTargets?.({...actor,principal:identity.principal},project.projectId) ?? [] : [];
                    for(const extra of extras) {
                        const key = digest(extra.target);
                        if (!seen.has(key)) { targets.push({target: extra.target, name: extra.targetName}); seen.add(key); }
                    }
                }
                for (const item of targets) {
                    query.signal?.throwIfAborted();
                    const target = item.target;
                    // These names already passed the project directory ACL. They confer no operations.
                    if (query.directory && (target.kind === 'project' || target.kind === 'project_resource')) {
                        choices.push({projectId: project.projectId, projectName: project.name, target, targetName: item.name, operations: []});
                        continue;
                    }
                    const scoped = access({
                        ...actor, principal: identity.principal
                    }, project.projectId, target);
                    const candidates = operations().list(scoped, 'mcp').filter(entry => oauthOperation(entry.definition, pending?.record.requestedScope)
                        && entry.definition.sdk?.target === target.kind);
                    const reads = await boundedMcpReads(candidates, async entry => {
                        query.signal?.throwIfAborted();
                        const definition = entry.definition;
                        try {
                            await operations().resolveSdkGrant(entry.identity, target, undefined, sdkAccess(scoped, definition), 'mcp');
                            return {
                                apiName: definition.apiName, title: definition.title, effect: definition.effect
                            };
                        }
                        catch { query.signal?.throwIfAborted(); return undefined; /* Unready or inaccessible domain targets are not consent choices. */ }
                    });
                    const allowed = reads.filter((item): item is NonNullable<typeof item> => item !== undefined);
                    if (allowed.length)
                        choices.push({
                            projectId: project.projectId, projectName: project.name, target, targetName: item.name, operations: allowed
                        });
                }
            }
            query.signal?.throwIfAborted();
            if (query.authorization) await pendingConsent(query.authorization.requestId, query.authorization.csrfToken, actor);
            return choices;
        },
        async consent(requestId, csrfToken, selection, actor) {
            const pending = await pendingConsent(requestId, csrfToken, actor);
            const current = await fresh({
                ...actor, principal: intersectPlatformPrincipal(pending.record.principal, actor.principal)
            }, true), record = pending.record;
            await client(record.clientId);
            const url = new URL(record.redirectUri);
            url.searchParams.set('iss', issuer);
            if (record.state)
                url.searchParams.set('state', record.state);
            if (selection === false) {
                await store.save({
                    ...record, status: 'denied', updatedAt: now()
                }, pending.revision);
                url.searchParams.set('error', 'access_denied');
                return {
                    redirectUri: url.href
                };
            }
            if ('allProjectsRead' in selection || 'allProjectsAccess' in selection) {
                const full = 'allProjectsAccess' in selection;
                if (!full && !record.requestedScope?.split(' ').includes('mcp:read'))
                    error('invalid_scope', 'The client did not request read access.');
                const code = opaque('fmc', record);
                await store.save({...record, accessMode: full ? 'all_projects_access' : 'all_projects_read', grantedScope: full ? record.requestedScope! : 'mcp:read',
                    status: 'code_issued', principal: {...current.principal, id: actor.actor, source: 'verified_session'},
                    codeHash: hash(code), updatedAt: now()}, pending.revision);
                url.searchParams.set('code', code);
                return {redirectUri: url.href};
            }
            if (!selection.projectId || !selection.operationNames.length || selection.operationNames.length > 100)
                error();
            const scoped = access({
                ...actor, principal: current.principal
            }, selection.projectId, selection.target), bindings: DeveloperApplicationOperationBinding[] = [];
            for (const name of [...new Set(selection.operationNames)]) {
                const entry = operations().list(scoped, 'mcp').find(entry => entry.definition.apiName === name);
                if (!entry || !oauthOperation(entry.definition, record.requestedScope))
                    error('access_denied', 'Only operations within the requested scopes and explicit target consent are available.', 403);
                const { generation: _generation, ...operation } = entry.identity;
                const resolved = await operations().resolveSdkGrant(operation, selection.target, undefined, sdkAccess(scoped, entry.definition), 'mcp');
                bindings.push({
                    operation, target: selection.target, ...resolved
                });
            }
            const normalized = normalizeOperationBindings(bindings), code = opaque('fmc', record);
            const delegated = bindings.map(binding => operations().describe(binding.operation.apiName)!);
            const grantedScope = requestedScope([
                ...(delegated.some(isReadOnlyPlatformOperation) ? ['mcp:read'] : []),
                ...(delegated.some(isSupportedPlatformMcpComputeOperation) ? ['mcp:compute'] : [])
            ].join(' '));
            await store.save({
                ...record, grantedScope, status: 'code_issued', principal: {
                    ...current.principal, id: actor.actor, source: 'verified_session'
                }, projectId: selection.projectId, operationBindings: normalized, codeHash: hash(code), updatedAt: now()
            }, pending.revision);
            url.searchParams.set('code', code);
            return {
                redirectUri: url.href
            };
        },
        async exchangeCode(input) {
            if (input.grant_type !== 'authorization_code' || input.resource !== resource || !/^[A-Za-z0-9._~-]{43,128}$/.test(input.code_verifier))
                error('invalid_grant');
            const location = locator(input.code, 'fmc'), pending = await store.read<McpOAuthGrantRecord>('grant', location.recordId, location);
            await client(input.client_id);
            if (!pending || pending.record.authorizationExpiresAt <= now() || pending.record.issuer !== issuer || pending.record.resource !== resource || pending.record.clientId !== input.client_id || pending.record.redirectUri !== input.redirect_uri || !pending.record.codeHash || !eq(pending.record.codeHash, hash(input.code)) || !eq(pending.record.codeChallenge, createHash('sha256').update(input.code_verifier).digest('base64url')))
                error('invalid_grant', 'Authorization code, client, resource, redirect or PKCE does not match.');
            if (pending.record.status === 'active') {
                await store.save({
                    ...pending.record, status: 'revoked', revokedAt: now(), updatedAt: now()
                }, pending.revision);
                error('invalid_grant', 'Authorization code was already consumed.');
            }
            if (pending.record.status !== 'code_issued')
                error('invalid_grant', 'Authorization code was already consumed.');
            const identity = await fresh({
                actor: pending.record.actor, organizationId: pending.record.organizationId, spaceId: pending.record.spaceId, principal: pending.record.principal
            });
            for (const binding of pending.record.operationBindings ?? []) {
                if (!binding.authoritySnapshot || !pending.record.projectId)
                    error('invalid_grant');
                const definition = operations().describe(binding.operation.apiName);
                if (!definition || !oauthOperation(definition, pending.record.requestedScope)) error('invalid_grant', 'Consented operation is unavailable.');
                const proof = await operations().resolveSdkGrant(binding.operation, binding.target, binding.authoritySnapshot, sdkAccess(access({
                    actor: pending.record.actor, organizationId: pending.record.organizationId, spaceId: pending.record.spaceId, principal: identity.principal
                }, pending.record.projectId, binding.target, async () => {
                    const current = await store.read<McpOAuthGrantRecord>('grant', pending.record.recordId, pending.record);
                    if (!current || current.revision !== pending.revision || current.record.status !== 'code_issued'
                        || current.record.authorizationExpiresAt <= now() || !current.record.codeHash || !eq(current.record.codeHash, hash(input.code)))
                        error('invalid_grant', 'Authorization code changed during domain authorization.');
                    await client(current.record.clientId);
                }), definition), 'mcp');
                if (digest(proof.authoritySnapshot) !== digest(binding.authoritySnapshot) || digest(proof.requestPins) !== digest(binding.requestPins))
                    error('invalid_grant', 'Consented domain authority changed.');
            }
            const token = opaque('fma', pending.record), refresh = opaque('fmf', pending.record), updated = {
                ...pending.record, status: 'active' as const, tokenHash: hash(token), tokenExpiresAt: new Date(Date.parse(now()) + ttl * 1000).toISOString(),
                refreshTokenHash: hash(refresh), refreshTokenExpiresAt: new Date(Date.parse(now()) + refreshTtl * 1000).toISOString(), updatedAt: now()
            };
            await store.save(updated, pending.revision);
            return {
                access_token: token, refresh_token: refresh, token_type: 'Bearer', expires_in: ttl, scope: pending.record.grantedScope ?? 'mcp:read'
            };
        },
        async refreshToken(input) {
            if (input.grant_type !== 'refresh_token' || input.resource !== undefined && input.resource !== resource)
                error('invalid_grant', 'OAuth resource does not match.');
            const location = locator(input.refresh_token, 'fmf'), tokenHash = hash(input.refresh_token);
            await client(input.client_id);
            for (let attempt = 0; attempt < 3; attempt++) {
                const current = await store.read<McpOAuthGrantRecord>('grant', location.recordId, location);
                if (!current || current.record.status !== 'active' || current.record.clientId !== input.client_id
                    || current.record.issuer !== issuer || current.record.resource !== resource
                    || !current.record.refreshTokenExpiresAt || current.record.refreshTokenExpiresAt <= now())
                    error('invalid_grant', 'OAuth refresh credential is expired or revoked.');
                const record = current.record;
                if (input.scope !== undefined && requestedScope(input.scope) !== record.grantedScope)
                    error('invalid_scope', 'Refresh must retain the consented scope.');
                if (record.refreshRetryHash === tokenHash && record.refreshRetryUntil && record.refreshRetryUntil > now() && record.refreshRetryResponse) {
                    await fresh({actor: record.actor, organizationId: record.organizationId, spaceId: record.spaceId, principal: record.principal});
                    const delivery = await store.read<McpOAuthGrantRecord>('grant', location.recordId, location);
                    if (!delivery || delivery.revision !== current.revision)
                        continue;
                    const response = decryptRefreshResponse(input.refresh_token, record.refreshRetryResponse);
                    return {...response, expires_in: Math.max(0, Math.floor((Date.parse(record.tokenExpiresAt!) - Date.parse(now())) / 1000))};
                }
                if (record.usedRefreshTokenHashes?.includes(tokenHash)) {
                    // Reuse of a rotated credential revokes the entire connection.
                    try {
                        await store.save({...record, status: 'revoked', revokedAt: now(), updatedAt: now()}, current.revision);
                    } catch (failure) {
                        if (!(failure instanceof McpOAuthError) || failure.code !== 'invalid_grant' || attempt === 2) throw failure;
                        continue;
                    }
                    error('invalid_grant', 'OAuth refresh credential was already consumed.');
                }
                if (!record.refreshTokenHash || !eq(record.refreshTokenHash, tokenHash))
                    error('invalid_grant', 'OAuth refresh credential is invalid.');
                await fresh({actor: record.actor, organizationId: record.organizationId, spaceId: record.spaceId, principal: record.principal});
                const token = opaque('fma', record), refresh = opaque('fmf', record), timestamp = now();
                const response = {access_token: token, refresh_token: refresh, token_type: 'Bearer' as const, expires_in: ttl, scope: record.grantedScope ?? 'mcp:read'};
                // CAS also prevents renewal from overwriting a concurrent revocation.
                try {
                    await store.save({...record, tokenHash: hash(token), tokenExpiresAt: new Date(Date.parse(timestamp) + ttl * 1000).toISOString(),
                        refreshTokenHash: hash(refresh), refreshTokenExpiresAt: new Date(Date.parse(timestamp) + refreshTtl * 1000).toISOString(),
                        usedRefreshTokenHashes: [...(record.usedRefreshTokenHashes ?? []), tokenHash], refreshRetryHash: tokenHash,
                        refreshRetryUntil: new Date(Date.parse(timestamp) + 30000).toISOString(),
                        refreshRetryResponse: encryptRefreshResponse(input.refresh_token, response), updatedAt: timestamp}, current.revision);
                    return response;
                } catch (failure) {
                    if (!(failure instanceof McpOAuthError) || failure.code !== 'invalid_grant' || attempt === 2) throw failure;
                }
            }
            return error('invalid_grant', 'OAuth authorization changed during refresh.');
        },
        async verifyAccessToken(token, expectedResource = resource) {
            if (expectedResource !== resource)
                error('invalid_token', 'OAuth audience does not match.', 401);
            let location;
            try {
                location = locator(token, 'fma');
            }
            catch {
                error('invalid_token', 'OAuth token is invalid.', 401);
            }
            const { record } = await active(location.recordId, location);
            if (!record.tokenHash || !eq(record.tokenHash, hash(token)))
                error('invalid_token', 'OAuth token is invalid.', 401);
            const actor = {
                actor: record.actor, organizationId: record.organizationId, spaceId: record.spaceId, principal: record.principal
            }, current = await fresh(actor);
            return issueVerifiedGrant(record, current, location);
        },
        async rememberResultScope(verified,resultId,sha256,scope){
            const reference=await currentAccountReference(verified);
            await resultScopes.remember(reference,resultId,sha256,scope);
            await currentAccountReference(verified);
        },
        async resolveResultScope(verified,resultId){
            const reference=await currentAccountReference(verified),value=await resultScopes.read(reference,resultId);
            if(!value)error('access_denied','No original MCP result binding is available.',403);
            await currentAccountReference(verified);
            return{scope:value.scope,sha256:value.sha256};
        },
        async captureModelAuthorityCredential(verified) {
            const proof = issued.get(verified);
            if (!proof || digest(verified) !== proof.verifiedDigest) error('access_denied','A current MCP credential is required.',403);
            const {record} = await active(proof.recordId,proof);
            if (record.tokenHash !== proof.tokenHash) error('invalid_token','The MCP credential changed.',401);
            return resolveNativeCredential(nativeReference(record));
        },
        async authorizeOperation(verified, request) {
            if (verified.accessMode === 'all_projects_read' || verified.accessMode === 'all_projects_access') {
                await authorizeAccountRead(verified, request);
                return;
            }
            const proof = issued.get(verified);
            if (!proof || request.surface !== 'mcp')
                error('access_denied', 'OAuth is restricted to explicitly granted MCP operations.', 403);
            const { record } = await active(proof.recordId, proof);
            if (record.tokenHash !== proof.tokenHash || verified.actor !== record.actor || verified.clientId !== record.clientId || verified.projectId !== record.projectId || digest(request.target) !== digest(verified.target))
                error('access_denied', 'OAuth grant does not match the requested target.', 403);
            const identity = await fresh({
                actor: record.actor, organizationId: record.organizationId, spaceId: record.spaceId, principal: record.principal
            }), scoped = access({
                ...verified, principal: {
                    ...identity.principal, source: 'mcp_oauth'
                }
            }, record.projectId!, request.target, async () => {
                const current = await active(proof.recordId, proof);
                if (current.record.tokenHash !== proof.tokenHash) error('invalid_token', 'OAuth grant changed during domain authorization.', 401);
            }), definition = operations().describe(request.operation.apiName);
            const binding = record.operationBindings!.find(binding => digest(binding.operation) === digest(request.operation) && digest(binding.target) === digest(request.target));
            if (!binding?.authoritySnapshot || !definition || !oauthOperation(definition, record.requestedScope))
                error('access_denied', 'OAuth operation was not granted.', 403);
            const resolved = await operations().resolveSdkGrant(binding.operation, binding.target, binding.authoritySnapshot, sdkAccess(scoped, definition), 'mcp');
            if (digest(resolved.authoritySnapshot) !== digest(binding.authoritySnapshot) || digest(resolved.requestPins) !== digest(binding.requestPins))
                error('access_denied', 'OAuth domain authority changed.', 403);
            if (request.input !== undefined && Object.entries(binding.requestPins ?? {}).some(([name, value]) => !Object.hasOwn(request.input!, name) || digest(request.input![name]) !== digest(value)))
                error('access_denied', 'OAuth request must match every exact consented pin.', 403);
            const delivery = await active(proof.recordId, proof);
            if (delivery.record.tokenHash !== proof.tokenHash)
                error('invalid_token', 'OAuth grant changed during authorization.', 401);
            if (request.input !== undefined && isNativeCadCredentialRefreshOperation(definition)) {
                if (digest(verified) !== proof.verifiedDigest || grantAuthorityDigest(record) !== grantAuthorityDigest(delivery.record))
                    error('access_denied', 'OAuth CAD authority changed during full authorization.', 403);
                let authorizations = nativeCadAuthorizations.get(verified);
                if (!authorizations) nativeCadAuthorizations.set(verified, authorizations = new Map());
                const key = authorizationKey(request);
                if (!authorizations.has(key) && authorizations.size >= 100) authorizations.delete(authorizations.keys().next().value!);
                authorizations.set(key, grantAuthorityDigest(delivery.record));
            }
        },
        async refreshNativeCadOperationCredential(verified, request) {
            if (verified.accessMode === 'all_projects_read' || verified.accessMode === 'all_projects_access') {
                const current = await authorizeAccountRead(verified, request);
                if (request.input === undefined || !isNativeCadCredentialRefreshOperation(current.definition)) return;
                if (!current.authority || options.auth() !== current.authority)
                    error('server_error', 'OAuth human identity authority changed.', 503);
                return {grant: issueVerifiedGrant(current.record, current.identity), authority: current.authority};
            }
            const proof = issued.get(verified), previous = nativeCadAuthorizations.get(verified)?.get(authorizationKey(request));
            if (!proof || !previous || request.surface !== 'mcp' || request.input === undefined || digest(verified) !== proof.verifiedDigest)
                error('access_denied', 'A fully authorized native CAD request is required for this credential checkpoint.', 403);
            const {record} = await active(proof.recordId, proof);
            if (record.tokenHash !== proof.tokenHash || grantAuthorityDigest(record) !== previous)
                error('access_denied', 'OAuth CAD grant changed after full authorization.', 403);
            const definition = operations().describe(request.operation.apiName);
            if (!definition || !isNativeCadCredentialRefreshOperation(definition) || !oauthOperation(definition, record.requestedScope)
                || verified.actor !== record.actor || verified.clientId !== record.clientId || verified.projectId !== record.projectId
                || verified.organizationId !== record.organizationId || verified.spaceId !== record.spaceId
                || digest(request.target) !== digest(verified.target))
                error('access_denied', 'OAuth credential refresh is restricted to the exact native CAD request.', 403);
            const bindings = record.operationBindings!.filter(binding => digest(binding.operation) === digest(request.operation)
                && digest(binding.target) === digest(request.target));
            const binding = bindings.length === 1 ? bindings[0] : undefined;
            if (!binding?.authoritySnapshot || !binding.requestPins
                || Object.entries(binding.requestPins).some(([name, value]) => !Object.hasOwn(request.input!, name)
                    || digest(request.input![name]) !== digest(value)))
                error('access_denied', 'OAuth CAD request no longer matches its exact consented pins.', 403);
            const authority = options.auth();
            const identity = await fresh({actor: record.actor, organizationId: record.organizationId, spaceId: record.spaceId, principal: record.principal});
            const scoped = access({...verified, principal: {...identity.principal, source: 'mcp_oauth'}}, record.projectId!, request.target);
            // Current visibility, owner, contract, source and permission gates still run.
            // Native CAD leases own project/file/runtime/source checks at every checkpoint.
            operations().assertContract(binding.operation, sdkAccess(scoped, definition), 'mcp');
            const delivery = await active(proof.recordId, proof);
            if (delivery.record.tokenHash !== proof.tokenHash || grantAuthorityDigest(delivery.record) !== previous)
                error('invalid_token', 'OAuth CAD authority changed during credential refresh.', 401);
            if (!authority || options.auth() !== authority)
                error('server_error', 'OAuth human identity authority changed.', 503);
            return {grant: issueVerifiedGrant(record, identity), authority};
        },
        async revoke(token, clientId) {
            let location;
            try { location = locator(token, token.startsWith('fma.') ? 'fma' : token.startsWith('fmf.') ? 'fmf' : 'fmc'); }
            catch { return; }
            for (let attempt = 0; attempt < 3; attempt++) {
                const current = await store.read<McpOAuthGrantRecord>('grant', location.recordId, location);
                if (!current || current.record.clientId !== clientId) return;
                const expected = token.startsWith('fma.') ? current.record.tokenHash : token.startsWith('fmf.') ? current.record.refreshTokenHash : current.record.codeHash;
                if (!expected || !eq(expected, hash(token)) || current.record.status === 'revoked') return;
                try {
                    await store.save({...current.record,status:'revoked',revokedAt:now(),updatedAt:now()},current.revision);
                    return;
                } catch (failure) {
                    if (!(failure instanceof McpOAuthError) || failure.code !== 'invalid_grant' || attempt === 2) throw failure;
                }
            }
        }
    };
    const authority = options.auth();
    if (authority) bindNativeCredentialAuthority(authority);
    if (options.doubaoAppSecret && issuer === options.doubaoPublicOrigin) {
        service.doubao = createDoubaoService(options, service, options.doubaoAppSecret);
    }
    return service;
}
