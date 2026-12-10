import type {PlatformAuthService} from '../../identity/platform_auth.js';
import {intersectPlatformPrincipal} from '../../identity/access/platform_principal_authority.js';
import {McpOAuthError, type McpOAuthActor} from './platform_mcp_oauth_contract.js';

/** No result or Promise survives one OAuth identity checkpoint. Missing adapters
 * retain their original ports; a present native port can never fall back on error. */
export async function resolveMcpOAuthHumanIdentity(auth: PlatformAuthService | undefined, actor: McpOAuthActor) {
  const unavailable = () => new McpOAuthError('server_error', 'OAuth human identity authority is unavailable.', 503);
  if (!auth) throw unavailable();
  if (auth.resolveHumanExecutionActor !== undefined) {
    if (typeof auth.resolveHumanExecutionActor !== 'function') throw unavailable();
    const value: unknown = await auth.resolveHumanExecutionActor(actor.actor,
      {organizationId: actor.organizationId, spaceId: actor.spaceId});
    if (value === null) throw new McpOAuthError('access_denied', 'Current identity is unavailable.', 403);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw unavailable();
    const captured = structuredClone(value) as {user?: Record<string, unknown>; principal?: Record<string, unknown>};
    const {user, principal} = captured;
    const strings = (items: unknown): items is string[] => Array.isArray(items) && items.every(item => typeof item === 'string');
    if (!user || !principal || user.userId !== actor.actor || user.organizationId !== actor.organizationId || user.status !== 'active'
      || principal.id !== actor.actor || principal.source !== 'verified_session'
      || !strings(user.roles) || !strings(user.groups) || !strings(user.permissions)
      || !strings(principal.roles) || !strings(principal.groups) || !strings(principal.permissions)) throw unavailable();
    const result = captured as unknown as NonNullable<Awaited<ReturnType<NonNullable<PlatformAuthService['resolveHumanExecutionActor']>>>>;
    return {user: result.user, principal: intersectPlatformPrincipal(result.principal, actor.principal)};
  }
  if (!auth.resolveHumanObjectSecurityPrincipal || !auth.resolveExecutionActor) throw unavailable();
  const [principal, resolved] = await Promise.all([
    auth.resolveHumanObjectSecurityPrincipal(actor.actor, actor), auth.resolveExecutionActor(actor.actor, actor)
  ]);
  if (!principal || !resolved) throw new McpOAuthError('access_denied', 'Current identity is unavailable.', 403);
  return {user: resolved.user, principal: intersectPlatformPrincipal(principal, actor.principal)};
}
