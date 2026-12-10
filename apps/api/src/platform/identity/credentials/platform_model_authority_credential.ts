import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PlatformPrincipal } from "#shared/identity";
import type { PlatformAuthRepository } from "../repositories/platform_auth_repository.js";
import { PlatformAuthError, principalForUser, publicUser, type PlatformAuthAuthorizationModelResponse } from "../model/platform_auth_model.js";
import { listPlatformAuthUserGroups, resolvePlatformAuthRequest } from "../service/platform_auth_service_helpers.js";
import { apiKeyCredentialFromRequest, inspectPlatformAuthApiKeyToken } from "./platform_auth_api_keys.js";
export type ModelAuthorityCredentialReference = {
    kind: "session" | "api_key" | "mcp_oauth";
    organizationId: string;
    spaceId: string;
    actor: string;
    credentialId: string;
    fingerprint: string;
    issuer?: string;
    namespace?: string;
    clientId?: string;
    expiresAt?: string;
};
export interface ModelAuthorityCredentialSnapshot {
    reference: ModelAuthorityCredentialReference;
    principal: PlatformPrincipal;
    expiresAt?: string;
}
const fail = () => new PlatformAuthError("Original model credential is unavailable, expired or revoked", 403);
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const nonempty = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 512 && value === value.trim();
export function validModelAuthorityCredentialReference(value: unknown): value is ModelAuthorityCredentialReference {
    if (!value || typeof value !== "object" || Array.isArray(value))
        return false;
    const ref = value as ModelAuthorityCredentialReference;
    const external = ref.kind === 'mcp_oauth';
    return Object.keys(ref).length === (external ? 10 : 6) && ["session", "api_key", "mcp_oauth"].includes(ref.kind)
        && (!external || [ref.issuer,ref.namespace,ref.clientId].every(nonempty) && typeof ref.expiresAt === 'string' && Number.isFinite(Date.parse(ref.expiresAt)))
        && [ref.organizationId, ref.spaceId, ref.actor, ref.credentialId].every(nonempty) && /^[a-f0-9]{64}$/u.test(ref.fingerprint);
}
/** Server-only canonical credential ports. No raw access/refresh token survives capture. */
export function createModelAuthorityCredentialOperations(options: {
    repository: PlatformAuthRepository;
    secret: string;
    requireAuthorizationModel: () => Promise<PlatformAuthAuthorizationModelResponse>;
}) {
    const { repository, secret } = options;
    async function resolve(reference: ModelAuthorityCredentialReference): Promise<ModelAuthorityCredentialSnapshot> {
        if (!validModelAuthorityCredentialReference(reference))
            throw fail();
        const tenant = {
            organizationId: reference.organizationId, spaceId: reference.spaceId
        };
        let fingerprint: string, expiresAt: string | undefined;
        if (reference.kind === "session") {
            const session = await repository.getSession(reference.credentialId, tenant);
            if (!session || session.organizationId !== reference.organizationId || session.spaceId !== reference.spaceId || session.userId !== reference.actor || session.revokedAt || !Number.isFinite(Date.parse(session.expiresAt)) || Date.parse(session.expiresAt) <= Date.now())
                throw fail();
            // Native token rotation updates issuedAt/tokenHash. The canonical session id
            // and device remain stable; an old access-token secret is never replayed.
            fingerprint = hash(["session", session.sessionId, session.userId, session.organizationId, session.spaceId, session.nativeDevice?.deviceId ?? null]);
            expiresAt = session.expiresAt;
        }
        else {
            const key = await repository.getApiKey(reference.credentialId, tenant);
            if (!key || key.organizationId !== reference.organizationId || key.spaceId !== reference.spaceId || key.userId !== reference.actor || key.status !== "active" || key.expiresAt && (!Number.isFinite(Date.parse(key.expiresAt)) || Date.parse(key.expiresAt) <= Date.now()))
                throw fail();
            const account = await repository.getServiceAccount(key.serviceAccountId, tenant);
            if (!account || account.organizationId !== reference.organizationId || account.defaultSpaceId !== reference.spaceId || account.status !== "active" || account.userId !== reference.actor)
                throw fail();
            fingerprint = hash(["api_key", key.apiKeyId, key.userId, key.serviceAccountId, key.createdAt, key.tokenHash]);
            expiresAt = key.expiresAt;
        }
        if (fingerprint !== reference.fingerprint)
            throw fail();
        const user = await repository.getUser(reference.actor, tenant);
        if (!user || user.organizationId !== reference.organizationId || user.defaultSpaceId !== reference.spaceId || user.status !== "active")
            throw fail();
        const groups = await listPlatformAuthUserGroups(repository, user), authorization = await options.requireAuthorizationModel();
        return {
            reference: structuredClone(reference), principal: {
                ...principalForUser(publicUser(user), groups, authorization), source: reference.kind === "session" ? "verified_session" : "api_key"
            }, ...(expiresAt ? {
                expiresAt
            } : {})
        };
    }
    return {
        resolveModelAuthorityCredential: resolve,
        async captureModelAuthorityCredential(request: IncomingMessage): Promise<ModelAuthorityCredentialSnapshot> {
            const authenticated = await resolvePlatformAuthRequest(repository, secret, request), principal = authenticated.principal, user = authenticated.user;
            if (!authenticated.authenticated || !user || !principal || principal.id !== user.userId || !["verified_session", "api_key"].includes(principal.source ?? ""))
                throw fail();
            const rawKey = apiKeyCredentialFromRequest(request)?.token;
            const inspectedKey = rawKey ? inspectPlatformAuthApiKeyToken(rawKey) : undefined;
            const tenant = authenticated.session
                ? {
                    organizationId: authenticated.session.organizationId, spaceId: authenticated.session.spaceId
                }
                : inspectedKey?.kind === "accepted" ? {
                    organizationId: inspectedKey.locator.organizationId, spaceId: inspectedKey.locator.spaceId
                } : undefined;
            if (!tenant || !nonempty(tenant.organizationId) || !nonempty(tenant.spaceId))
                throw fail();
            const scope = {
                organizationId: tenant.organizationId, spaceId: tenant.spaceId
            };
            let reference: ModelAuthorityCredentialReference;
            if (authenticated.session) {
                const session = await repository.getSession(authenticated.session.sessionId, scope);
                if (!session || session.userId !== user.userId)
                    throw fail();
                reference = {
                    kind: "session", ...scope, actor: user.userId, credentialId: session.sessionId, fingerprint: hash(["session", session.sessionId, session.userId, session.organizationId, session.spaceId, session.nativeDevice?.deviceId ?? null])
                };
            }
            else {
                const token = apiKeyCredentialFromRequest(request)?.token, inspection = token ? inspectPlatformAuthApiKeyToken(token) : undefined;
                if (!inspection || inspection.kind === "invalid")
                    throw fail();
                const key = await repository.getApiKey(inspection.locator.apiKeyId, scope);
                if (!key || key.userId !== user.userId)
                    throw fail();
                reference = {
                    kind: "api_key", ...scope, actor: user.userId, credentialId: key.apiKeyId, fingerprint: hash(["api_key", key.apiKeyId, key.userId, key.serviceAccountId, key.createdAt, key.tokenHash])
                };
            }
            const current = await resolve(reference);
            return {
                ...current, principal
            };
        }
    };
}
