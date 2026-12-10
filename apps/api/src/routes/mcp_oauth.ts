import {mcpOAuthStyles,mcpOAuthConsentScriptFor,mcpOAuthBrandFor,mcpOAuthReturnStatusFor} from './mcp_oauth_presentation.js';
import {mcpOAuthCopy,resolveMcpOAuthLocale,type McpOAuthLocale} from './mcp_oauth_i18n.js';
import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { readBody, sendJson } from '../http/http.js';
import { HttpRouteError, readJsonBodyWithLimitAndSchema } from '../http/route_helpers.js';
import { requireRouteSessionUser, routeSessionTenantScope } from './route_auth.js';
import { PLATFORM_PERMISSION_PLATFORM_ADMIN, type PlatformAuthService } from '../platform/identity/platform_auth.js';
import { requireStrongRoutePermission } from '../http/route_strong_session_auth.js';
import { McpOAuthError, type McpOAuthService, type McpOAuthActor } from '../platform/mcp/oauth/platform_mcp_oauth_contract.js';
import { developerApplicationOperationBindingSchema } from '../platform/developer-applications/developer_application_operation_bindings.js';
import {bindToolRouteModelAccess} from './capabilities/tool_model_access.js';
import {bindVerifiedPlatformObjectAccess} from '../platform/identity/access/platform_verified_object_access.js';
export interface McpOAuthRouteContext {
    oauth: McpOAuthService;
    auth?: PlatformAuthService;
}
const paths = new Set(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/api/mcp', '/.well-known/oauth-authorization-server', '/api/mcp/oauth/register', '/api/mcp/oauth/clients', '/api/mcp/oauth/authorize', '/api/mcp/oauth/options', '/api/mcp/oauth/consent', '/api/mcp/oauth/token', '/api/mcp/oauth/revoke']);
const text = z.string().min(1).max(4096);
const authorizationSchema = z.object({
    response_type: text, client_id: text, redirect_uri: text, resource: text, code_challenge: text, code_challenge_method: text, state: text.optional(), scope: text.optional(), selection_mode: z.literal('exact').optional(), ui_locales: z.string().max(256).optional()
}).strict();
const clientSchema = z.object({
    application_type:z.enum(['native','web']).optional(),scope:z.string().max(128).regex(/^(?:mcp:(?:read|write|compute))(?: mcp:(?:read|write|compute))*$/).optional(),client_name: z.string().max(128).optional(), redirect_uris: z.array(z.string().url()).min(1).max(10), grant_types: z.array(z.string()).max(2).optional(), response_types: z.array(z.string()).max(2).optional(), token_endpoint_auth_method: z.string().optional()
}).strict();
const exchangeSchema = z.object({
    grant_type: text, client_id: text, code: text, redirect_uri: text, resource: text, code_verifier: text
}).strict();
const refreshSchema = z.object({
    grant_type: z.literal('refresh_token'), client_id: text, refresh_token: text,
    resource: text.optional(), scope: text.optional()
}).strict();
const selectionSchema = z.object({
    projectId: text, target: developerApplicationOperationBindingSchema.shape.target, operationNames: z.array(z.string().max(128)).min(1).max(100)
}).strict();
const consentSchema = z.object({
    requestId: text, csrfToken: text, selection: z.union([z.literal(false), z.object({allProjectsRead: z.literal(true)}).strict(), z.object({allProjectsAccess: z.literal(true)}).strict(), selectionSchema])
}).strict();
const optionsSchema = z.object({projectId: text, target: text.optional(), includeNativeTargets: z.literal('true').optional(), ui_locales: z.string().max(256).optional()}).strict();
async function liveConsentRead<T>(response: ServerResponse, read: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const disconnected = new AbortController();
    const close = () => { if (!response.writableEnded) disconnected.abort(); };
    response.once('close', close);
    try { return await read(disconnected.signal); }
    finally { response.off('close', close); }
}
function form(value: string) { if (value.includes('\ufffd'))
    throw new McpOAuthError('invalid_request', 'Invalid UTF-8 in OAuth body.'); const result: Record<string, string> = {}; for (const [key, item] of new URLSearchParams(value)) {
    if (key.includes('\ufffd') || item.includes('\ufffd'))
        throw new McpOAuthError('invalid_request', 'Invalid UTF-8 in OAuth parameter.');
    if (Object.hasOwn(result, key))
        throw new McpOAuthError('invalid_request', 'Duplicate OAuth parameter.');
    result[key] = item;
} return result; }
const escape = (value: string) => value.replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]!));
function html(response: ServerResponse, body: string, script: string, clientName: string, locale: McpOAuthLocale) {
    const copy = mcpOAuthCopy(locale);
    const nonce = randomBytes(24).toString('base64url');
    response.setHeader('Content-Security-Policy', `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`);
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Language', locale);
    response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8'
    });
    response.end(`<!doctype html><html lang="${locale}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(copy.pageTitle)}</title><link rel="stylesheet" nonce="${nonce}" href="/vendor/blueprint/6.15.0/blueprint.css"><style nonce="${nonce}">${mcpOAuthStyles}</style><main class="bp6-card bp6-elevation-1"><header class="oauth-header">${mcpOAuthBrandFor(copy)}${clientName ? `<div class="app-name">${escape(clientName)}</div>` : ''}</header><div id="consent-content">${body}</div>${mcpOAuthReturnStatusFor(copy)}<p id="error" role="alert"></p><div class="footer">${escape(copy.footer)}</div></main>${script ? `<script nonce="${nonce}">const oauthLocale=${safeJson(locale)},oauthCopy=${safeJson(copy)};${mcpOAuthConsentScriptFor(copy)}${script}</script>` : ''}</html>`);
}
function safeJson(value: unknown) { return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029'); }
async function actor(request: IncomingMessage, context: McpOAuthRouteContext): Promise<McpOAuthActor> {
    const session = await requireRouteSessionUser(request, context.auth);
    if (session.principal?.source !== 'verified_session') throw new McpOAuthError('access_denied', 'A human platform session is required.', 403);
    const access = {...routeSessionTenantScope(session), principal: session.principal, mode: 'read' as const};
    bindToolRouteModelAccess(request, context.auth, session, access, async () => undefined);
    return bindVerifiedPlatformObjectAccess({actor: session.user.userId, ...routeSessionTenantScope(session), principal: session.principal}, access);
}
function consentPage(response: ServerResponse, authorization: {
    requestId: string;
    csrfToken: string;
    clientName: string;
    redirectUri: string;
}, projects: Array<{projectId: string; projectName: string}>, locale: McpOAuthLocale) {
    const copy = mcpOAuthCopy(locale);
    const projectOptions = projects.map(project => `<option value="${escape(project.projectId)}">${escape(project.projectName)}</option>`).join('');
    html(response, `<h1>${escape(copy.exactTitle)}</h1><p><strong>${escape(authorization.clientName)}</strong> ${escape(copy.exactIntro)}</p><p>${escape(copy.exactDescription)}</p><small>${escape(copy.redirectLabel)} ${escape(authorization.redirectUri)}</small><form id="consent"><label>${escape(copy.project)} <select id="project"><option value="">${escape(copy.chooseProject)}</option>${projectOptions}</select></label><label>${escape(copy.resource)} <select id="target" disabled><option value="">${escape(copy.firstProject)}</option></select></label><button type="button" id="native" class="bp6-button secondary" disabled>${escape(copy.showNative)}</button><div id="operations"></div><button type="submit" id="allow" disabled>${escape(copy.allowSelected)}</button><button type="button" id="deny" class="bp6-button secondary">${escape(copy.cancel)}</button></form>`, `const authorization=${safeJson(authorization)},choices=[],projects=${safeJson(projects)};
const project=document.getElementById('project'),target=document.getElementById('target'),operations=document.getElementById('operations'),allow=document.getElementById('allow'),errorBox=document.getElementById('error'),native=document.getElementById('native');
let targetChoices=[],selectedChoice,revision=0,lookup;
function resetOperations(){selectedChoice=undefined;operations.replaceChildren();allow.disabled=true;errorBox.textContent='';}
function beginLookup(){lookup?.abort();lookup=new AbortController();return lookup;}
async function readOptions(parameters,signal){const response=await fetch('/api/mcp/oauth/options?'+new URLSearchParams({...parameters,ui_locales:oauthLocale}),{credentials:'same-origin',signal,headers:{'x-mcp-authorization-request':authorization.requestId,'x-mcp-authorization-csrf':authorization.csrfToken}});const result=await response.json();if(!response.ok)throw Error(result.error_description||oauthCopy.optionsFailure);return result.choices;}
function showError(error,current){if(current===revision&&error.name!=='AbortError')errorBox.textContent=error.message;}
async function loadTargets(includeNative){const current=++revision,controller=beginLookup();resetOperations();target.disabled=true;native.disabled=true;target.replaceChildren(new Option(project.value?oauthCopy.loadingResources:oauthCopy.firstProject,''));if(!project.value)return;try{const entries=await readOptions({projectId:project.value,...(includeNative?{includeNativeTargets:'true'}:{})},controller.signal);if(current!==revision)return;targetChoices=entries;target.replaceChildren(new Option(oauthCopy.chooseResource,''));entries.forEach((choice,index)=>target.append(new Option(choice.targetName,String(index))));target.disabled=!entries.length;native.disabled=includeNative;if(!entries.length)errorBox.textContent=oauthCopy.noResources;}catch(error){showError(error,current);if(current===revision)native.disabled=false;}}
project.onchange=()=>loadTargets(false);native.onclick=()=>loadTargets(true);
target.onchange=async()=>{const current=++revision,controller=beginLookup();resetOperations();if(target.value==='')return;try{const candidate=targetChoices[Number(target.value)];if(!candidate)return;const entries=await readOptions({projectId:project.value,target:JSON.stringify(candidate.target)},controller.signal);if(current!==revision)return;selectedChoice=entries[0];if(!selectedChoice?.operations.length){errorBox.textContent=oauthCopy.noOperations;return;}selectedChoice.operations.forEach(operation=>{const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=operation.apiName;input.onchange=()=>{allow.disabled=!operations.querySelector('input:checked');};label.append(input,document.createTextNode(' ['+(operation.effect==='compute'?oauthCopy.computeCapability:oauthCopy.readCapability)+'] '+operation.title));operations.append(label);});}catch(error){showError(error,current);}};
async function submit(selection){lookup?.abort();return sendConsent(authorization,selection);}
document.getElementById('consent').onsubmit=async event=>{event.preventDefault();try{if(!selectedChoice)throw Error(oauthCopy.selectResourceOperations);const operationNames=Array.from(operations.querySelectorAll('input:checked')).map(input=>input.value);await submit({projectId:selectedChoice.projectId,target:selectedChoice.target,operationNames});}catch(error){errorBox.textContent=error.message;}};
document.getElementById('deny').onclick=()=>submit(false).catch(error=>{errorBox.textContent=error.message;});`, authorization.clientName, locale);
}
function loginPage(response: ServerResponse, tenant: {organizationId: string; spaceId: string}, locale: McpOAuthLocale) {
    const copy = mcpOAuthCopy(locale);
    html(response, `<h1>${escape(copy.loginTitle)}</h1><p>${escape(copy.loginIntro)}</p><form id="login"><label>${escape(copy.username)} <input name="username" autocomplete="username" required></label><label>${escape(copy.password)} <input name="password" type="password" autocomplete="current-password" required></label><button>${escape(copy.loginContinue)}</button></form>`, `const loginTenant=${safeJson(tenant)};document.getElementById('login').onsubmit=async event=>{event.preventDefault();try{const body={...Object.fromEntries(new FormData(event.target)),...loginTenant};const response=await fetch('/api/auth/login',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-requested-with':'XMLHttpRequest','accept-language':oauthLocale},body:JSON.stringify(body)});const result=await response.json();if(!response.ok)throw Error(result.error||oauthCopy.loginFailure);location.reload();}catch(error){document.getElementById('error').textContent=error.message;}};`, '', locale);
}
function accountReadPage(response: ServerResponse, authorization: {requestId: string; csrfToken: string; clientName: string; redirectUri: string}, locale: McpOAuthLocale, exactUrl?: string) {
    const copy = mcpOAuthCopy(locale);
    html(response, `<div class="eyebrow">${escape(copy.clientRequest)}</div><h1>${escape(copy.accountTitle)}</h1><p>${escape(copy.readAccess)}</p><p class="scope-note">${escape(copy.readNote)}</p><button id="allow" class="bp6-button bp6-intent-primary">${escape(copy.grantConnect)}</button><button id="deny" class="bp6-button secondary">${escape(copy.cancel)}</button>${exactUrl ? `<p><a href="${escape(exactUrl)}">${escape(copy.restrictedAccess)}</a></p>` : ''}`, `const authorization=${safeJson(authorization)},choices=[];async function submit(selection){return sendConsent(authorization,selection);}for(const [id,selection] of [['allow',{allProjectsRead:true}],['deny',false]])document.getElementById(id).onclick=()=>submit(selection).catch(error=>{document.getElementById('error').textContent=error.message;});`, authorization.clientName, locale);
}
function accountAccessPage(response: ServerResponse, authorization: {requestId: string; csrfToken: string; clientName: string; redirectUri: string}, scope: string, locale: McpOAuthLocale) {
    const copy = mcpOAuthCopy(locale);
    const capabilities = [scope.includes('mcp:read') ? copy.readCapability : '', scope.includes('mcp:write') ? copy.writeCapability : '', scope.includes('mcp:compute') ? copy.computeCapability : ''].filter(Boolean).join(' / ');
    html(response, `<div class="eyebrow">${escape(copy.clientRequest)}</div><h1>${escape(copy.accountTitle)}</h1><div class="permissions">${escape(capabilities)}</div><p>${escape(copy.accountAccess)}</p><p class="scope-note">${escape(copy.accessNote)}</p><button id="allow" class="bp6-button bp6-intent-primary">${escape(copy.grantConnect)}</button><button id="deny" class="bp6-button secondary">${escape(copy.cancel)}</button>`, `const authorization=${safeJson(authorization)},choices=[];async function submit(selection){return sendConsent(authorization,selection);}for(const [id,selection] of [['allow',{allProjectsAccess:true}],['deny',false]])document.getElementById(id).onclick=()=>submit(selection).catch(error=>{document.getElementById('error').textContent=error.message;});`, authorization.clientName, locale);
}
export async function handleMcpOAuthRoutes(request: IncomingMessage, response: ServerResponse, url: URL, context: McpOAuthRouteContext): Promise<boolean> {
    if (!paths.has(url.pathname))
        return false;
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Pragma', 'no-cache');
    const locale = resolveMcpOAuthLocale(request, url, context.oauth.issuer);
    try {
        const canonical = new URL(context.oauth.issuer);
        if (typeof request.headers.host !== 'string' || request.headers.host !== canonical.host)
            throw new McpOAuthError('invalid_request', 'OAuth request Host does not match its configured issuer.', 403);
        if (request.method === 'GET' && url.pathname.startsWith('/.well-known/')) {
            sendJson(response, url.pathname === '/.well-known/oauth-authorization-server' ? context.oauth.authorizationServerMetadata() : context.oauth.protectedResourceMetadata());
            return true;
        }
        if (request.method === 'POST' && url.pathname === '/api/mcp/oauth/clients') {
            if (request.headers.origin !== context.oauth.issuer)
                throw new McpOAuthError('access_denied', 'Client management requires this platform origin.', 403);
            await actor(request, context);
            await requireStrongRoutePermission(request, context.auth, PLATFORM_PERMISSION_PLATFORM_ADMIN);
            if (request.headers['content-type']?.split(';')[0] !== 'application/json')
                throw new McpOAuthError('invalid_request', 'JSON client metadata is required.', 415);
            sendJson(response, await context.oauth.registerClient(await readJsonBodyWithLimitAndSchema(request, 16384, clientSchema)), 201);
            return true;
        }
        if (request.method === 'POST' && url.pathname === '/api/mcp/oauth/register') {
            if (!context.oauth.dynamicRegistration) {
                sendJson(response, {
                    error: 'not_found'
                }, 404);
                return true;
            }
            if (request.headers['content-type']?.split(';')[0] !== 'application/json')
                throw new McpOAuthError('invalid_request', 'JSON client metadata is required.', 415);
            sendJson(response, await context.oauth.registerClient(await readJsonBodyWithLimitAndSchema(request, 16384, clientSchema)), 201);
            return true;
        }
        if (request.method === 'GET' && url.pathname === '/api/mcp/oauth/authorize') {
            const parameters = authorizationSchema.parse(form(url.search.slice(1)));
            let identity: McpOAuthActor;
            try {
                identity = await actor(request, context);
            }
            catch (error) {
                if ((error as {
                    status?: number;
                }).status === 401) {
                    loginPage(response, context.oauth.loginTenant ?? {organizationId: 'platform', spaceId: 'platform-default'}, locale);
                    return true;
                }
                throw error;
            }
            await liveConsentRead(response, async signal => {
                const pending = await context.oauth.beginAuthorization(parameters, identity);
                if (parameters.selection_mode !== 'exact' && parameters.scope !== 'mcp:read') {
                    accountAccessPage(response, pending, parameters.scope ?? 'mcp:read mcp:write mcp:compute', locale);
                } else if (parameters.scope === 'mcp:read' && parameters.selection_mode !== 'exact') {
                    const exact = new URL(url);
                    exact.searchParams.set('selection_mode', 'exact');
                    accountReadPage(response, pending, locale, parameters.scope?.split(' ').includes('mcp:compute') ? exact.href : undefined);
                } else consentPage(response, pending, await context.oauth.consentProjects(identity, signal), locale);
            });
            return true;
        }
        if (request.method === 'GET' && url.pathname === '/api/mcp/oauth/options') {
            if (request.headers.origin !== undefined && request.headers.origin !== context.oauth.issuer
                || request.headers.origin !== context.oauth.issuer && request.headers['sec-fetch-site'] !== 'same-origin')
                throw new McpOAuthError('access_denied', 'Consent options require this platform origin.', 403);
            const requestId = request.headers['x-mcp-authorization-request'], csrfToken = request.headers['x-mcp-authorization-csrf'];
            if (typeof requestId !== 'string' || typeof csrfToken !== 'string')
                throw new McpOAuthError('access_denied', 'The current pending authorization is required.', 403);
            const input = optionsSchema.parse(form(url.search.slice(1)));
            const target = input.target ? developerApplicationOperationBindingSchema.shape.target.parse(JSON.parse(input.target)) : undefined;
            const identity = await actor(request, context);
            const choices = await liveConsentRead(response, signal => context.oauth.consentOptions(identity, {
                projectId: input.projectId, ...(target ? {target} : {directory: true, includeNativeTargets: input.includeNativeTargets === 'true'}), authorization: {requestId, csrfToken}, signal
            }));
            sendJson(response, {choices});
            return true;
        }
        if (request.method === 'POST' && url.pathname === '/api/mcp/oauth/consent') {
            if (request.headers.origin !== context.oauth.issuer)
                throw new McpOAuthError('access_denied', 'Consent must be submitted from this platform origin.', 403);
            if (request.headers['content-type']?.split(';')[0] !== 'application/json')
                throw new McpOAuthError('invalid_request', 'JSON consent is required.', 415);
            const input = await readJsonBodyWithLimitAndSchema(request, 32768, consentSchema);
            sendJson(response, await context.oauth.consent(input.requestId, input.csrfToken, input.selection, await actor(request, context)));
            return true;
        }
        if (request.method === 'POST' && ['/api/mcp/oauth/token', '/api/mcp/oauth/revoke'].includes(url.pathname)) {
            if (request.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded')
                throw new McpOAuthError('invalid_request', 'OAuth form encoding is required.', 415);
            if (request.headers.authorization)
                throw new McpOAuthError('invalid_client', 'This endpoint supports public clients using PKCE, without client credentials.', 401);
            const input = form(await readBody(request, 16384));
            if (url.pathname.endsWith('/token'))
                sendJson(response, input.grant_type === 'refresh_token'
                    ? await context.oauth.refreshToken(refreshSchema.parse(input))
                    : await context.oauth.exchangeCode(exchangeSchema.parse(input)));
            else {
                const parsed = z.object({
                    token: text, client_id: text, token_type_hint: z.enum(['access_token', 'refresh_token']).optional()
                }).strict().parse(input);
                await context.oauth.revoke(parsed.token, parsed.client_id);
                sendJson(response, {});
            }
            return true;
        }
        sendJson(response, {
            error: 'method_not_allowed'
        }, 405);
        return true;
    }
    catch (error) {
        if (response.destroyed) return true;
        const known = error instanceof McpOAuthError;
        const invalid = error instanceof z.ZodError || error instanceof SyntaxError || error instanceof HttpRouteError && error.status === 400;
        sendJson(response, {
            error: known ? error.code : invalid ? 'invalid_request' : 'server_error', error_description: known ? error.message : mcpOAuthCopy(locale).requestFailure
        }, known ? error.status : invalid ? 400 : typeof (error as {
            status?: number;
        }).status === 'number' ? (error as {
            status: number;
        }).status : 503);
        return true;
    }
}
