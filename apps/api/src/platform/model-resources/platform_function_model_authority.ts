import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PlatformPrincipal } from "#shared/identity";
import type { AipRegisteredModel } from "#shared/aip-control";
import type { PlatformAuthRouteSession, PlatformAuthService, PlatformAuthUser } from "../identity/platform_auth.js";
import type { ModelAuthorityCredentialReference } from "../identity/credentials/platform_model_authority_credential.js";
import { validModelAuthorityCredentialReference } from "../identity/credentials/platform_model_authority_credential.js";
import { intersectPlatformPrincipal } from "../identity/access/platform_principal_authority.js";
import type { PlatformFunctionRuntimeModelPublication } from "../identity/credentials/platform_function_runtime_token.js";
import { validPlatformFunctionRuntimeModelPublication } from "../identity/credentials/platform_function_runtime_token.js";
import type { PlatformExecutionKernelPersistence, PlatformExecutionRecord } from "../executions/platform_execution_kernel.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { createAipLlmProviderConfig, createAipEmbeddingProviderConfig, readAipControlSettings, type AipModelAccessContext } from "../../aip_control/aip_control.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type { PlatformModelResourceRegistryService } from "./platform_model_resource_registry.js";
import type { DeveloperApplicationService } from "../developer-applications/developer_application_service.js";
import type { DeveloperApplicationExecutionAuthorityReference } from "../developer-applications/developer_application_execution_authority.js";
import { validFunctionModelAuthorityReference, type FunctionModelAuthorityReference } from "./platform_function_model_authority_reference.js";
export { validFunctionModelAuthorityReference, type FunctionModelAuthorityReference } from "./platform_function_model_authority_reference.js";
export interface FunctionModelAccessContext extends AipModelAccessContext {
    authorityExpiresAt: string;
    authorityReference: FunctionModelAuthorityReference;
}
interface Scope {
    organizationId: string;
    spaceId: string;
}
interface Binding extends Scope {
    actor: string;
    functionId: string;
    runId: string;
    publication: PlatformFunctionRuntimeModelPublication;
}
interface ModelGrant {
    modelId: string;
    kind: "chat" | "embedding";
    sha256: string;
    sourceSha256: string;
}
interface State extends Binding {
    schemaVersion: 1;
    credential: ModelAuthorityCredentialReference;
    ceiling: PlatformPrincipal;
    models: ModelGrant[];
    issuedAt: string;
    expiresAt: string;
    auxiliary?: DeveloperApplicationExecutionAuthorityReference;
}
export interface FunctionModelAuthorityServiceOptions {
    kernel: PlatformExecutionKernelPersistence;
    namespace: string;
    auth: () => PlatformAuthService | undefined;
    appRoot: string;
    storage?: PlatformStorageOptions;
    persistence: PlatformPersistenceService;
    modelResources?: Pick<PlatformModelResourceRegistryService, "registry">;
    developerApplications?: () => DeveloperApplicationService | undefined;
    now?: () => number;
    maxLifetimeMs?: number;
}
export interface FunctionModelAuthorityService {
    admit(input: {
        request: IncomingMessage;
        session: PlatformAuthRouteSession & {
            user: PlatformAuthUser;
        };
        publication: PlatformFunctionRuntimeModelPublication;
        runId: string;
    }): Promise<{
        reference: FunctionModelAuthorityReference;
        expiresAt: string;
    }>;
    resolve(input: Binding & {
        reference: FunctionModelAuthorityReference;
        modelId?: string;
    }): Promise<FunctionModelAccessContext>;
}
export class FunctionModelAuthorityError extends Error {
    constructor(message: string, readonly status = 403) { super(message); this.name = "FunctionModelAuthorityError"; }
}
function fail(message = "Original model execution authority is unavailable, expired or changed.", status = 403): never {
    throw new FunctionModelAuthorityError(message, status);
}
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => [key, canonical(item)])) : value;
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
const KIND = "model.original-authority", nonempty = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 512 && value === value.trim();
const requirement = (publication: PlatformFunctionRuntimeModelPublication) => ({
    operation: "logic.run" as const, projectId: publication.projectId, resources: [{
            kind: "logic_function" as const, id: publication.functionId
        }]
});
function accessContext(binding: Binding, principal: PlatformPrincipal) {
    return {
        actor: binding.actor, organizationId: binding.organizationId, spaceId: binding.spaceId, projectId: binding.publication.projectId,
        actorGroups: principal.groups ?? [], actorPermissions: principal.permissions ?? [], actorMarkingIds: principal.markingIds ?? [], principalSource: principal.source
    };
}
/** Immutable, tenant-bound original authority. A model budget is not this grant. */
export function createFunctionModelAuthorityService(options: FunctionModelAuthorityServiceOptions): FunctionModelAuthorityService {
    const now = options.now ?? Date.now, kernel = options.kernel, namespace = options.namespace, lifetime = options.maxLifetimeMs ?? 60 * 60000;
    if (!nonempty(namespace) || !kernel.compareAndSetExecution || !Number.isSafeInteger(lifetime) || lifetime < 1 || lifetime > 24 * 60 * 60000)
        fail("Model authority persistence configuration is unavailable.", 503);
    const auth = () => { const value = options.auth(); if (!value?.captureModelAuthorityCredential || !value.resolveModelAuthorityCredential)
        fail("Canonical original credential authority is unavailable.", 503); return value; };
    function bindingValid(binding: Binding) {
        if (![binding.actor, binding.organizationId, binding.spaceId, binding.functionId, binding.runId].every(nonempty)
            || !validPlatformFunctionRuntimeModelPublication(binding.publication) || binding.publication.functionId !== binding.functionId)
            fail();
    }
    const idFor = (binding: Binding) => "model-authority/" + hash([namespace, binding.organizationId, binding.spaceId, binding.functionId, binding.runId]);
    const refFor = (state: State): FunctionModelAuthorityReference => ({
        namespace, executionId: idFor(state), authoritySha256: hash(state)
    });
    async function initialize(scope: Scope) { const kind = await kernel.getKind(namespace, KIND, scope); if (!kind)
        await kernel.registerKind({
            ...scope, namespace, kindId: KIND, displayName: "Original model authority", scope: "mixed", lifecycle: "task", allowedStatuses: ["active", "revoked"], terminalStatuses: ["revoked"], defaultMaxAttempts: 1, metadata: {
                internal: true, purpose: "model_original_authority"
            }
        }); }
    function stateFrom(record: PlatformExecutionRecord<State> | null, input: Binding, reference: FunctionModelAuthorityReference): State {
        if (!record || record.status !== "active" || record.kindId !== KIND || record.namespace !== namespace || record.organizationId !== input.organizationId || record.spaceId !== input.spaceId
            || record.executionId !== idFor(input) || record.projectId !== input.publication.projectId || record.resourceId !== input.publication.resourceId)
            fail();
        const value = record.body;
        if (value?.schemaVersion !== 1 || hash(value) !== reference.authoritySha256 || value.actor !== input.actor || value.organizationId !== input.organizationId || value.spaceId !== input.spaceId
            || value.functionId !== input.functionId || value.runId !== input.runId || hash(value.publication) !== hash(input.publication) || !validModelAuthorityCredentialReference(value.credential)
            || value.ceiling?.id !== input.actor || !Array.isArray(value.models) || value.models.length > 256 || !Number.isFinite(Date.parse(value.expiresAt)) || Date.parse(value.expiresAt) <= now())
            fail();
        return structuredClone(value);
    }
    async function current(state: State): Promise<PlatformPrincipal> {
        const credential = await auth().resolveModelAuthorityCredential!(state.credential);
        if (credential.reference.actor !== state.actor || credential.reference.organizationId !== state.organizationId || credential.reference.spaceId !== state.spaceId
            || credential.principal.id !== state.actor || credential.principal.source !== state.ceiling.source)
            fail();
        const principal = intersectPlatformPrincipal(credential.principal, state.ceiling);
        if (state.auxiliary) {
            const applications = options.developerApplications?.();
            if (!applications?.authorizeExecutionAuthority)
                fail("Original SDK authority cannot be revalidated.", 503);
            await applications.authorizeExecutionAuthority(state.auxiliary, requirement(state.publication), accessContext(state, principal));
        }
        return principal;
    }
    async function load(input: Binding & {
        reference: FunctionModelAuthorityReference;
    }) {
        bindingValid(input);
        if (!validFunctionModelAuthorityReference(input.reference) || input.reference.namespace !== namespace || input.reference.executionId !== idFor(input))
            fail();
        return stateFrom(await kernel.getExecution<State>(namespace, input.reference.executionId, input), input, input.reference);
    }
    function modelAccess(state: State, check: () => Promise<PlatformPrincipal>, authorizeModel?: AipModelAccessContext["authorizeModel"]): AipModelAccessContext {
        return {
            actorId: state.actor, organizationId: state.organizationId, spaceId: state.spaceId, principal: structuredClone(state.ceiling), ...(authorizeModel ? {
                authorizeModel
            } : {}), resolvePrincipal: async (actor, tenant) => {
                if (actor !== state.actor || tenant.organizationId !== state.organizationId || tenant.spaceId !== state.spaceId)
                    fail();
                return check();
            }
        };
    }
    async function modelContract(modelId: string, kind: "chat" | "embedding", context: AipModelAccessContext) {
        const tenant = {
            organizationId: context.organizationId, spaceId: context.spaceId
        };
        const settings = await readAipControlSettings(options.appRoot, options.storage, options.persistence, options.modelResources, tenant);
        const model = settings.registeredModels.find(item => item.id === modelId && item.kind === kind), provider = settings.providerConnections.find(item => item.id === model?.providerConnectionId);
        if (!model || model.status !== "enabled" || provider?.status === "disabled")
            fail();
        const base = {
            appRoot: options.appRoot, storage: options.storage, persistence: options.persistence, modelResources: options.modelResources, modelId, enforceAccess: true, tenant, actor: {
                userId: context.actorId, username: context.actorId
            }, modelAccess: context
        };
        const { config } = kind === "chat" ? await createAipLlmProviderConfig(base) : await createAipEmbeddingProviderConfig(base);
        if (!config.apiKey && config.authMode !== "none")
            fail("The original model credential is not configured.");
        return {
            sourceSha256: hash({
                model, provider: provider ?? null
            }), sha256: hash({
                model, provider: provider ?? null, configuration: {
                    provider: config.provider, model: config.model, apiBase: config.apiBase, apiPath: "apiPath" in config ? config.apiPath : null, authMode: config.authMode, requestFormat: "requestFormat" in config ? config.requestFormat : null
                }
            })
        };
    }
    return {
        async admit({ request, session, publication, runId }) {
            const captured = await auth().captureModelAuthorityCredential!(request), binding: Binding = {
                actor: session.user.userId, organizationId: captured.reference.organizationId, spaceId: captured.reference.spaceId, functionId: publication.functionId, runId, publication
            };
            bindingValid(binding);
            if (session.principal?.id !== binding.actor || captured.principal.id !== binding.actor || session.principal.source !== captured.principal.source)
                fail();
            const ceiling = intersectPlatformPrincipal(captured.principal, session.principal), issuedAt = new Date(now()).toISOString();
            let auxiliary: DeveloperApplicationExecutionAuthorityReference | undefined;
            const header = request.headers["x-foundry-application-token"], token = (Array.isArray(header) ? header[0] : header)?.trim();
            if (token) {
                const applications = options.developerApplications?.();
                if (!applications?.captureExecutionAuthority)
                    fail("Original SDK authority cannot be admitted.", 503);
                auxiliary = await applications.captureExecutionAuthority(token, requirement(publication), accessContext(binding, ceiling));
            }
            const expiresAt = new Date(Math.min(now() + lifetime, auxiliary ? Date.parse(auxiliary.expiresAt) : Number.POSITIVE_INFINITY)).toISOString();
            const state: State = {
                schemaVersion: 1, ...binding, credential: captured.reference, ceiling, models: [], issuedAt, expiresAt, ...(auxiliary ? {
                    auxiliary
                } : {})
            };
            const settings = await readAipControlSettings(options.appRoot, options.storage, options.persistence, options.modelResources, binding);
            const selected = settings.registeredModels.filter((model): model is AipRegisteredModel & {
                kind: "chat" | "embedding";
            } => ["chat", "embedding"].includes(model.kind) && model.status === "enabled");
            if (selected.length > 256)
                fail("Model authority admission exceeds the bounded model catalogue.", 409);
            const context = modelAccess(state, () => current(state));
            const grants = await mapWithConcurrency(selected, 4, async (model) => {
                try {
                    return {
                        modelId: model.id, kind: model.kind, ...await modelContract(model.id, model.kind, context)
                    };
                }
                catch (error) {
                    if ((error as {
                        status?: number;
                    })?.status && [401, 403, 409].includes((error as {
                        status: number;
                    }).status))
                        return undefined;
                    throw error;
                }
            });
            state.models = grants.filter((value): value is ModelGrant => Boolean(value)).sort((a, b) => a.modelId.localeCompare(b.modelId));
            if (!state.models.length)
                fail("No model is authorized by the original execution credential.");
            await current(state);
            await initialize(binding);
            const reference = refFor(state), stamp = new Date(now()).toISOString(), existing = await kernel.getExecution<State>(namespace, reference.executionId, binding);
            if (existing) {
                if (existing.body?.credential && hash(existing.body.credential) === hash(state.credential) && hash(existing.body.publication) === hash(publication)) {
                    const oldReference = refFor(existing.body), stored = stateFrom(existing, binding, oldReference);
                    await current(stored);
                    return {
                        reference: oldReference, expiresAt: stored.expiresAt
                    };
                }
                fail("The execution already has a different original credential binding.", 409);
            }
            const saved = await kernel.compareAndSetExecution!({
                organizationId: binding.organizationId, spaceId: binding.spaceId, namespace, executionId: reference.executionId, kindId: KIND, projectId: publication.projectId, resourceId: publication.resourceId, status: "active", attempt: 1, maxAttempts: 1, queuedAt: stamp, startedAt: stamp, changedAt: stamp, changedBy: binding.actor, body: state, metadata: {
                    internal: true, purpose: "model_original_authority"
                }
            }, null);
            if (!saved)
                fail("Original model authority admission conflicted; reuse the existing verified execution.", 409);
            await current(state);
            return {
                reference, expiresAt
            };
        },
        async resolve(input) {
            const state = await load(input), check = async () => current(await load(input));
            await check();
            const context = modelAccess(state, check, async (selected) => {
                const fresh = await load(input);
                await current(fresh);
                const grant = fresh.models.find(model => model.modelId === selected.modelId && model.kind === selected.kind);
                if (!grant)
                    fail("This model was not part of the original execution grant.");
                const settings = await readAipControlSettings(options.appRoot, options.storage, options.persistence, options.modelResources, input);
                const model = settings.registeredModels.find(item => item.id === grant.modelId && item.kind === grant.kind), provider = settings.providerConnections.find(item => item.id === model?.providerConnectionId);
                if (!model || hash({
                    model, provider: provider ?? null
                }) !== grant.sourceSha256)
                    fail("The original model source grant changed.");
                await check();
            });
            if (input.modelId) {
                const grant = state.models.find(model => model.modelId === input.modelId);
                if (!grant || (await modelContract(grant.modelId, grant.kind, context)).sha256 !== grant.sha256)
                    fail("The model was not admitted or its original source changed.");
            }
            await check();
            return {
                ...context, authorityExpiresAt: state.expiresAt, authorityReference: structuredClone(input.reference)
            };
        }
    };
}
