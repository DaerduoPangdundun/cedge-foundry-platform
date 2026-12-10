import type { PlatformPrincipal } from '#shared/identity';
import type { DeveloperApplicationOperationBinding } from '#shared/developer-applications';
import type { PlatformOperationIdentity, PlatformOperationTarget } from '#shared/platform-operations';
import type { PlatformAuthService, PlatformAuthUser } from '../../identity/platform_auth.js';
import type { PlatformProjectService } from '../../projects/platform_project_contract.js';
import type { PlatformOperationRegistry } from '../../operations/platform_operation_registry.js';
import type { PlatformExecutionKernelPersistence } from '../../executions/platform_execution_kernel.js';
import type {ModelAuthorityCredentialSnapshot} from '../../identity/credentials/platform_model_authority_credential.js';
import type {McpOAuthStoredResultScope} from './platform_mcp_oauth_result_scope.js';
export interface McpOAuthActor {
    actor: string;
    organizationId: string;
    spaceId: string;
    principal: PlatformPrincipal;
}
export interface McpOAuthVerifiedGrant extends McpOAuthActor {
    accessMode?: 'all_projects_read' | 'all_projects_access';
    grantedScope?: string;
    grantId: string;
    clientId: string;
    user: PlatformAuthUser;
    projectId: string;
    target: PlatformOperationTarget;
    operationBindings: DeveloperApplicationOperationBinding[];
    expiresAt: string;
    resource: string;
    issuer: string;
}
export interface McpOAuthNativeCadCredential {
    grant: McpOAuthVerifiedGrant;
    authority: PlatformAuthService;
}
export interface McpOAuthAuthorizeOperation {
    scope?: {projectId?: string; resourceId?: string; resourceType?: string};
    operation: Omit<PlatformOperationIdentity, 'generation'>;
    target: PlatformOperationTarget;
    input?: Readonly<Record<string, unknown>>;
    surface: 'mcp' | 'http';
}
export interface McpOAuthAuthorizationParameters {
    response_type: string;
    client_id: string;
    redirect_uri: string;
    resource: string;
    code_challenge: string;
    code_challenge_method: string;
    state?: string;
    scope?: string;
}
export type McpOAuthConsentSelection = {allProjectsRead: true} | {allProjectsAccess: true} | {
    projectId: string;
    target: PlatformOperationTarget;
    operationNames: string[];
}
export interface McpOAuthClientRegistration {
    client_name?: string;
    redirect_uris: string[];
    grant_types?: string[];
    response_types?: string[];
    token_endpoint_auth_method?: string;
}
export interface McpOAuthServiceOptions {
    doubaoAppId?: string;
    doubaoAppSecret?: string;
    doubaoPublicOrigin?: string;
    publicOrigin: string;
    allowLoopbackHttp?: boolean;
    storageTenant: {
        organizationId: string;
        spaceId: string;
    };
    namespace: string;
    kernel: PlatformExecutionKernelPersistence;
    auth(): PlatformAuthService | undefined;
    operations(): PlatformOperationRegistry | undefined;
    projects(): PlatformProjectService | undefined;
    consentTargets?(actor: McpOAuthActor, projectId: string): Promise<Array<{target: PlatformOperationTarget; targetName: string}>>;
    dynamicRegistration?: boolean;
    now?: () => string;
    accessTokenTtlSeconds?: number;
    refreshTokenTtlSeconds?: number;
}
export interface McpOAuthConsentOption {
    projectId: string;
    projectName: string;
    target: PlatformOperationTarget;
    targetName: string;
    operations: Array<{
        effect?: import('#shared/platform-operations').PlatformOperationEffect;
        apiName: string;
        title: string;
    }>;
}
export interface McpOAuthConsentQuery {
    projectId?: string;
    target?: PlatformOperationTarget;
    /** Directory entries confer no operations until one exact target is selected. */
    directory?: boolean;
    /** Native domain directories are explicitly expanded after the ordinary resource directory. */
    includeNativeTargets?: boolean;
    authorization?: { requestId: string; csrfToken: string };
    signal?: AbortSignal;
}
export interface McpOAuthService {
    doubao?: import('../doubao/doubao_contract.js').DoubaoService;
    readonly loginTenant?: {organizationId: string; spaceId: string};
    isAccessToken(value: string): boolean;
    readonly issuer: string;
    readonly resource: string;
    readonly dynamicRegistration: boolean;
    protectedResourceMetadata(): Record<string, unknown>;
    authorizationServerMetadata(): Record<string, unknown>;
    registerClient(input: McpOAuthClientRegistration): Promise<{
        client_id: string;
        client_name: string;
        redirect_uris: string[];
        grant_types: string[];
        response_types: string[];
        token_endpoint_auth_method: 'none';
    }>;
    beginAuthorization(parameters: McpOAuthAuthorizationParameters, actor: McpOAuthActor): Promise<{
        requestId: string;
        csrfToken: string;
        clientName: string;
        redirectUri: string;
        expiresAt: string;
    }>;
    consentProjects(actor: McpOAuthActor, signal?: AbortSignal): Promise<Array<{ projectId: string; projectName: string }>>;
    consentOptions(actor: McpOAuthActor, query?: McpOAuthConsentQuery): Promise<McpOAuthConsentOption[]>;
    consent(requestId: string, csrfToken: string, selection: McpOAuthConsentSelection | false, actor: McpOAuthActor): Promise<{
        redirectUri: string;
    }>;
    exchangeCode(input: {
        grant_type: string;
        client_id: string;
        code: string;
        redirect_uri: string;
        resource: string;
        code_verifier: string;
    }): Promise<{
        access_token: string;
        refresh_token: string;
        token_type: 'Bearer';
        expires_in: number;
        scope: string;
    }>;
    refreshToken(input: {
        grant_type: 'refresh_token';
        client_id: string;
        refresh_token: string;
        resource?: string;
        scope?: string;
    }): Promise<{access_token: string; refresh_token: string; token_type: 'Bearer'; expires_in: number; scope: string}>;
    verifyAccessToken(token: string, resource?: string): Promise<McpOAuthVerifiedGrant>;
    captureModelAuthorityCredential(grant: McpOAuthVerifiedGrant): Promise<ModelAuthorityCredentialSnapshot>;
    rememberResultScope(grant:McpOAuthVerifiedGrant,resultId:string,sha256:string,scope:McpOAuthStoredResultScope):Promise<void>;
    resolveResultScope(grant:McpOAuthVerifiedGrant,resultId:string):Promise<{scope:McpOAuthStoredResultScope;sha256:string}>;
    authorizeOperation(grant: McpOAuthVerifiedGrant, request: McpOAuthAuthorizeOperation): Promise<void>;
    /** Server-only CAD lease checkpoint after this exact request passed full domain authorization.
     * Refreshes the original credential and contract; it confers no execution or result authority. */
    refreshNativeCadOperationCredential(grant: McpOAuthVerifiedGrant, request: McpOAuthAuthorizeOperation): Promise<McpOAuthNativeCadCredential | void>;
    revoke(token: string, clientId: string): Promise<void>;
}
export class McpOAuthError extends Error {
    constructor(readonly code: string, message: string, readonly status = 400) { super(message); }
}
