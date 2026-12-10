import {isReadOnlyPlatformOperation, type PlatformOperationDefinition} from '#shared/platform-operations';
import {PROJECT_OPERATIONS} from '../../projects/operations/project_operation_contract.js';

/** Project reads plus the authorized project directory; never tenant administration. */
export function isMcpAccountReadOperation(definition: PlatformOperationDefinition): boolean {
    return isReadOnlyPlatformOperation(definition)
        && (definition.scope === 'project' || definition.apiName === PROJECT_OPERATIONS.catalog)
        && definition.surfaces.includes('mcp')
        && (definition.apiName === PROJECT_OPERATIONS.catalog || Boolean(definition.sdk?.authority))
        && (!definition.allowedPrincipalSources || definition.allowedPrincipalSources.includes('mcp_oauth'));
}

/** Account-wide delegation preserves operation provenance and every native domain gate. */
export function isMcpAccountAccessOperation(definition: PlatformOperationDefinition, scope: string): boolean {
    const scopes = scope.split(' ');
    const required = isReadOnlyPlatformOperation(definition) ? 'mcp:read'
        : ['compute', 'cancel'].includes(definition.effect) || definition.execution === 'job' ? 'mcp:compute' : 'mcp:write';
    return scopes.includes(required) && definition.surfaces.includes('mcp')
        && (!definition.allowedPrincipalSources || definition.allowedPrincipalSources.includes('mcp_oauth'));
}
