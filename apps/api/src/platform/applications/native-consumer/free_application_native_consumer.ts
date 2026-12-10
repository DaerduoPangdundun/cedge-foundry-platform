import { copyPlatformModelAccessContext } from "../../model-resources/platform_model_access_context.js";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformFreeApplicationNativeSelection } from "#shared/applications";
import type { PlatformOperationJobRef } from "#shared/platform-operations";
import type { PlatformProjectService } from "../../projects/platform_project_contract.js";
import type { PlatformAuthService } from "../../identity/platform_auth.js";
import type { PlatformOperationRegistry } from "../../operations/platform_operation_registry.js";
import type { NativeApplicationCredentialAuthority, NativeApplicationCredentialSelection } from "../../operations/platform_operation_native_application_credential.js";
import type { PlatformDrawingDocumentService, DrawingJobRequest, DrawingTaskRequestPin, DrawingIndexQuery } from "../../drawing-documents/drawing_document_contract.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { platformOperationAuthorityDigest as hash, resolvePlatformOperationProjectAuthority } from "../../operations/platform_operation_project_authority.js";
import { createFreeApplicationNativeAuthority, APPLICATION_PDF_EXECUTE, assertNativeApplicationAuthoringAccess } from "./free_application_native_authority.js";
import { createFreeApplicationNativeHandles } from "./free_application_native_handles.js";
export interface FreeApplicationNativeConsumerOptions {
    appRoot: string;
    namespace: string;
    projects(): PlatformProjectService | undefined;
    auth(): PlatformAuthService | undefined;
    operations(): PlatformOperationRegistry | undefined;
    drawingDocuments(): PlatformDrawingDocumentService | undefined;
    persistence(): PlatformPersistenceService | undefined;
    delegate(): NativeApplicationCredentialAuthority | undefined;
}
export interface FreeApplicationNativeScope {
    projectId: string;
    applicationResourceId: string;
    version: number;
    artifactSha256: string;
    access: PlatformObjectSetAccessRequest;
    signal?: AbortSignal;
}
export interface FreeApplicationNativeHandle {
    version: 1;
    application: NativeApplicationCredentialSelection;
    job: PlatformOperationJobRef;
    request: DrawingTaskRequestPin;
    expiresAt: string;
    actor: string;
    organizationId: string;
    spaceId: string;
}
const fail = (message = "Native application operation is unavailable.", status = 403): never => { throw Object.assign(new Error(message), { status }); };
export function createFreeApplicationNativeConsumer(options: FreeApplicationNativeConsumerOptions) {
    const authority = createFreeApplicationNativeAuthority(options), handles = createFreeApplicationNativeHandles(options, authority);
    function native() { return options.drawingDocuments() ?? fail("Native drawing service unavailable.", 503); }
    async function selected(scope: FreeApplicationNativeScope, alias: string, purpose: "read" | "use") {
        scope.signal?.throwIfAborted();
        if (scope.access.projectId !== scope.projectId || scope.access.resourceId !== scope.applicationResourceId || scope.access.resourceType !== "runtime-free-application")
            return fail();
        const { identity, publication } = await authority.resolvePublication(scope.access, scope), binding = publication.bridge.nativeOperationBindings?.find(item => item.alias === alias);
        if (!binding || binding.operation.apiName !== APPLICATION_PDF_EXECUTE)
            return fail("The application alias is not published.");
        const selection: NativeApplicationCredentialSelection = { provider: "platform.free-application.native.v1", projectId: scope.projectId, applicationResourceId: scope.applicationResourceId,
            applicationVersion: scope.version, artifactSha256: scope.artifactSha256, sourceTransactionId: identity.sourceTransactionId, alias, bindingSha256: binding.bindingSha256, operation: binding.operation, target: binding.target };
        const delegate = options.delegate() ?? fail("Native delegated authority is unavailable.", 503);
        const access = await delegate.bind(scope.access, selection, purpose);
        const actor = access.principal?.id, organizationId = access.organizationId, spaceId = access.spaceId;
        if (!actor || !organizationId || !spaceId)
            return fail();
        const operation = options.operations()?.resolveResultOriginIdentity(binding.operation, access, "application") ?? fail("Native contract unavailable.", 503);
        scope.signal?.throwIfAborted();
        return { binding, selection, context: { operation, access, actor, organizationId, spaceId, surface: "application" as const, signal: scope.signal } };
    }
    async function load(scope: FreeApplicationNativeScope, handle: string, purpose: "read" | "use" = "read") {
        const row = await handles.get(scope, handle), current = await selected(scope, row.application.alias, purpose);
        if (hash(current.selection) !== hash(row.application) || row.actor !== current.context.actor)
            return fail();
        const value = await native().taskBinding(current.context, row.job, row.request);
        if (value.authorityExpiresAt !== row.expiresAt)
            return fail("The native handle expiry changed.", 409);
        return { row, ...current, value };
    }
    return { ...authority,
        async catalog(access: PlatformObjectSetAccessRequest, selection: {
            sourceResourceId: string;
            branchName?: string;
        }) {
            assertNativeApplicationAuthoringAccess(access);
            if (!selection.sourceResourceId || selection.sourceResourceId.length > 200)
                return fail("A source resource is required.", 422);
            const actor = access.principal?.id;
            if (!actor)
                return fail();
            await resolvePlatformOperationProjectAuthority({ projects: options.projects, auth: options.auth }, { actor, organizationId: access.organizationId!, spaceId: access.spaceId!, access, surface: "application" }, { mode: "write", requireResource: true, resourceTypes: ["runtime-free-application"], allowedPrincipalSources: ["verified_session"] });
            const target = { kind: "project_resource" as const, resourceId: selection.sourceResourceId, resourceType: "upload-files" as const }, source = { ...access, resourceId: target.resourceId, resourceType: target.resourceType };
            copyPlatformModelAccessContext(access, source);
            const ctx = { actor, organizationId: source.organizationId!, spaceId: source.spaceId!, access: source, surface: "application" as const };
            const pins = await native().resolvePins(ctx, selection.branchName);
            const items = (options.operations()?.list(source, "application") ?? []).filter(item => item.identity.apiName === APPLICATION_PDF_EXECUTE).map(item => { const { generation: _, ...operation } = item.identity; return { title: item.definition.title, operation, target, branchName: pins.branchName, requestPins: { ...pins }, authoritySnapshot: { provider: "platform.free-application.native.pdf.v1", revision: hash({ target, pins }), values: { ...pins } } }; });
            return { items };
        },
        async call(scope: FreeApplicationNativeScope, request: {
            alias: string;
            input: Record<string, unknown>;
            idempotencyKey: string;
        }) {
            if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/u.test(request.alias) || typeof request.idempotencyKey !== "string" || !request.idempotencyKey.trim() || request.idempotencyKey.length > 128)
                return fail("Invalid native call.", 422);
            const current = await selected(scope, request.alias, "use");
            for (const [key, value] of Object.entries(current.binding.requestPins))
                if (Object.hasOwn(request.input, key) && request.input[key] !== value)
                    return fail("Fixed native source pins cannot be overridden.", 409);
            if (Object.hasOwn(request.input, "idempotencyKey") && request.input.idempotencyKey !== request.idempotencyKey)
                return fail("Conflicting native job key.", 409);
            const input = { ...request.input, ...current.binding.requestPins, idempotencyKey: request.idempotencyKey };
            const registry = options.operations() ?? fail("Native registry unavailable.", 503);
            // The native owner recovers the exact key before normal admission; denied recovery never dispatches.
            const recovered = await native().recoverTaskAdmission(current.context, input as unknown as DrawingJobRequest);
            let job: PlatformOperationJobRef;
            if (recovered)
                job = recovered.admission.job;
            else {
                const result = await registry.invoke(APPLICATION_PDF_EXECUTE, input, current.context.access, { surface: "application", signal: scope.signal, expected: current.context.operation });
                if (!result.ok)
                    return fail("Native PDF admission was rejected.", 409);
                const admitted = result.data as {
                    job?: PlatformOperationJobRef;
                };
                if (!admitted.job)
                    return fail("Native admission has no job reference.", 409);
                job = admitted.job;
            }
            const bound = await native().taskBinding(current.context, job, input as unknown as DrawingJobRequest);
            const body: FreeApplicationNativeHandle = { version: 1, application: current.selection, job: bound.build.job, request: bound.request, expiresAt: bound.authorityExpiresAt, actor: current.context.actor, organizationId: current.context.organizationId, spaceId: current.context.spaceId };
            const handle = await handles.put(scope, body);
            await native().taskBinding(current.context, body.job, body.request);
            return { handle, job: bound.build.job, expiresAt: body.expiresAt };
        },
        async status(scope: FreeApplicationNativeScope, handle: string) { const current = await load(scope, handle); return { handle, build: current.value.build, expiresAt: current.row.expiresAt }; },
        async cancel(scope: FreeApplicationNativeScope, handle: string) {
            const current = await load(scope, handle, "use"), s = current.row.request.source;
            const build = await native().cancel(current.context, { jobId: current.row.job.jobId, expectedRevision: current.value.build.revision, expectedCatalogSha256: s.expectedCatalogSha256, engineRevision: s.engineRevision, branchName: s.branchName, transactionId: s.transactionId });
            return { handle, build };
        },
        async window(scope: FreeApplicationNativeScope, handle: string, selection: {
            offset?: number;
            limit?: number;
        }) { const current = await load(scope, handle); const window = await native().taskResultWindow(current.context, current.row.job, current.row.request, selection); await load(scope, handle); return { handle, ...window }; },
        async index(scope: FreeApplicationNativeScope, handle: string, selection: Pick<DrawingIndexQuery, "startOrdinal" | "limit" | "kinds" | "text">) { const current = await load(scope, handle); const index = await native().taskIndexProjection(current.context, current.row.job, current.row.request, selection); await load(scope, handle); return { handle, ...index }; }
    };
}
export type PlatformFreeApplicationNativeConsumer = ReturnType<typeof createFreeApplicationNativeConsumer>;
