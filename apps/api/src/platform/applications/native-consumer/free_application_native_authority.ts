import {readPublishedApplicationArtifact} from "../publication/free_application_published_artifact.js";
import { createHmac, timingSafeEqual, randomBytes } from "node:crypto";
import { openSync, writeFileSync, closeSync } from "node:fs";
import { PLATFORM_FREE_APPLICATION_RESOURCE_TYPE, type PlatformFreeApplicationNativeSelection, type PlatformFreeApplicationNativeBinding, type PlatformFreeApplicationPublication } from "#shared/applications";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { NativeApplicationCredentialSelection, NativeApplicationCredentialPurpose } from "../../operations/platform_operation_native_application_credential.js";
import { platformOperationAuthorityDigest as hash, resolvePlatformOperationProjectAuthority } from "../../operations/platform_operation_project_authority.js";
import { copyPlatformModelAccessContext,platformModelAccessHasAdditionalAuthority,readPlatformModelAccessContext } from "../../model-resources/platform_model_access_context.js";
import { platformRuntimeSecretPath, readPlatformRuntimeSecretFile } from "../../../core/runtime/security/platform_runtime_secret_file.js";
import { freeApplicationPublication } from "../publication/free_application_publication.js";
import type { FreeApplicationNativeConsumerOptions } from "./free_application_native_consumer.js";
/** Authoring has no SDK or opaque model-delegation policy. This gate is not used by the supported App provider. */
export function assertNativeApplicationAuthoringAccess(access:PlatformObjectSetAccessRequest):void {
    const original=readPlatformModelAccessContext(access);
    if(!original||platformModelAccessHasAdditionalAuthority(access)||original.authorizeModel)
        throw Object.assign(new Error("Native application authoring does not support additional credential authority."),{status:403});
}
export const APPLICATION_PDF_EXECUTE = "platform.drawing-documents.application.execute.v1";
const fail = (message = "The published application's native capability changed.", status = 403): never => { throw Object.assign(new Error(message), { status }); };
export interface NativePublicationIdentity {
    organizationId: string;
    spaceId: string;
    projectId: string;
    applicationResourceId: string;
    version: number;
    artifactSha256: string;
    sourceTransactionId: string;
}
export type PreparedNativeBinding = Omit<PlatformFreeApplicationNativeBinding, "seal">;
export function createFreeApplicationNativeAuthority(options: FreeApplicationNativeConsumerOptions) {
    const preparedProofs = new WeakMap<object, string>();
    function key(create = false) {
        const path = platformRuntimeSecretPath(options.appRoot, "application-native-publication-key");
        const old = readPlatformRuntimeSecretFile(path);
        if (old)
            return /^[A-Za-z0-9_-]{43}$/u.test(old) ? old : fail("Invalid native publication secret.", 503);
        if (!create)
            return fail("Native publication seal is unavailable.", 503);
        const value = randomBytes(32).toString("base64url");
        try {
            const fd = openSync(path, "wx", 0o600);
            try {
                writeFileSync(fd, value + "\n", "utf8");
            }
            finally {
                closeSync(fd);
            }
        }
        catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST")
                throw error;
            const winner = readPlatformRuntimeSecretFile(path);
            return winner && /^[A-Za-z0-9_-]{43}$/u.test(winner) ? winner : fail();
        }
        return value;
    }
    const sign = (identity: NativePublicationIdentity, binding: PreparedNativeBinding, create = false) => createHmac("sha256", key(create)).update("native-published-app-binding-v1\0" + hash({ namespace: options.namespace, identity, binding })).digest("hex");
    function digest(binding: Omit<PreparedNativeBinding, "bindingSha256">) { return hash(binding); }
    function sourceAccess(access: PlatformObjectSetAccessRequest, target: PlatformFreeApplicationNativeSelection["target"]) { const value = { ...access, resourceId: target.resourceId, resourceType: target.resourceType }; copyPlatformModelAccessContext(access, value); return value; }
    function context(access: PlatformObjectSetAccessRequest) { if (!access.principal?.id || !access.organizationId || !access.spaceId)
        return fail(); return { actor: access.principal.id, organizationId: access.organizationId, spaceId: access.spaceId, access, surface: "application" as const }; }
    async function prepareSelections(access: PlatformObjectSetAccessRequest, selections: readonly PlatformFreeApplicationNativeSelection[]): Promise<PreparedNativeBinding[]> {
        assertNativeApplicationAuthoringAccess(access);
        if (selections.length > 16 || new Set(selections.map(item => item.alias)).size !== selections.length)
            return fail("Native aliases must be unique and bounded.", 422);
        const projects = options.projects(), registry = options.operations(), drawing = options.drawingDocuments();
        if (!projects || !registry || !drawing)
            return fail("Native application services are unavailable.", 503);
        await resolvePlatformOperationProjectAuthority({ projects: options.projects, auth: options.auth }, context(access), { mode: "write", requireResource: true, resourceTypes: [PLATFORM_FREE_APPLICATION_RESOURCE_TYPE], allowedPrincipalSources: ["verified_session"] });
        const bindings: PreparedNativeBinding[] = [];
        for (const input of selections) {
            if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/u.test(input.alias) || input.operation.apiName !== APPLICATION_PDF_EXECUTE || input.target.kind !== "project_resource" || input.target.resourceType !== "upload-files")
                return fail("Unsupported native application selection.", 422);
            const source = sourceAccess(access, input.target);
            registry.assertContract(input.operation, source, "application");
            const pins = await drawing.resolvePins(context(source), input.branchName);
            const base = { ...structuredClone(input), authoritySnapshot: { provider: "platform.free-application.native.pdf.v1", revision: hash({ target: input.target, pins }), values: { ...pins } }, requestPins: { ...pins } };
            const prepared = { ...base, bindingSha256: digest(base) };
            preparedProofs.set(prepared, hash({ binding: prepared, organizationId: access.organizationId, spaceId: access.spaceId, projectId: access.projectId, applicationResourceId: access.resourceId }));
            bindings.push(prepared);
        }
        return bindings;
    }
    function sealBindings(prepared: readonly PreparedNativeBinding[], identity: NativePublicationIdentity) { return prepared.map(binding => { if (preparedProofs.get(binding) !== hash({ binding, organizationId: identity.organizationId, spaceId: identity.spaceId, projectId: identity.projectId, applicationResourceId: identity.applicationResourceId }))
        return fail("Native bindings require trusted preparation.", 409); return { ...structuredClone(binding), seal: sign(identity, binding, true) }; }); }
    async function publication(access: PlatformObjectSetAccessRequest, identity: NativePublicationIdentity, purpose: NativeApplicationCredentialPurpose) {
        return readPublishedApplicationArtifact(options,access,identity,purpose);
    }
    async function authorize(selection: Readonly<NativeApplicationCredentialSelection>, access: PlatformObjectSetAccessRequest, purpose: NativeApplicationCredentialPurpose) {
        if (selection.projectId !== access.projectId || selection.target.resourceId !== access.resourceId || selection.target.resourceType !== access.resourceType)
            return fail();
        const identity = { organizationId: access.organizationId!, spaceId: access.spaceId!, projectId: selection.projectId, applicationResourceId: selection.applicationResourceId, version: selection.applicationVersion, artifactSha256: selection.artifactSha256, sourceTransactionId: selection.sourceTransactionId };
        const pub = await publication(access, identity, purpose);
        const binding = pub.bridge.nativeOperationBindings?.find(item => item.alias === selection.alias);
        if (!binding || binding.bindingSha256 !== selection.bindingSha256 || hash(binding.operation) !== hash(selection.operation) || hash(binding.target) !== hash(selection.target))
            return fail();
        const { seal, ...prepared } = binding, { bindingSha256, ...base } = prepared;
        if (digest(base) !== bindingSha256 || !equal(seal, sign(identity, prepared)))
            return fail();
        const registry = options.operations();
        if (!registry)
            return fail("Native registry unavailable.", 503);
        registry.assertResultOriginContract(binding.operation, access, "application");
        const drawing = options.drawingDocuments();
        if (!drawing)
            return fail("Native drawing services unavailable.", 503);
        const pins = await drawing.resolvePins(context(access), binding.branchName);
        if (hash(pins) !== hash(binding.requestPins))
            return fail("Published native source pins changed.", 409);
        // Artifact/source IO must not allow a concurrent publication/ACL change to pass delivery.
        const after = await resolvePlatformOperationProjectAuthority({ projects: options.projects, auth: options.auth }, context({ ...access, resourceId: selection.applicationResourceId, resourceType: PLATFORM_FREE_APPLICATION_RESOURCE_TYPE }), { mode: purpose === "use" ? "write" : "read", requireResource: true, requireActiveResource: true, resourceTypes: [PLATFORM_FREE_APPLICATION_RESOURCE_TYPE], allowedPrincipalSources: ["verified_session"] });
        if (hash(after.resource && freeApplicationPublication(after.resource)) !== hash(pub))
            return fail("Application publication changed during authorization.", 409);
    }
    async function resolvePublication(access: PlatformObjectSetAccessRequest, expected: {
        projectId: string;
        applicationResourceId: string;
        version: number;
        artifactSha256: string;
    }) {
        const app = { ...access, resourceId: expected.applicationResourceId, resourceType: PLATFORM_FREE_APPLICATION_RESOURCE_TYPE };
        copyPlatformModelAccessContext(access, app);
        const auth = await resolvePlatformOperationProjectAuthority({ projects: options.projects, auth: options.auth }, context(app), { mode: "read", requireResource: true, requireActiveResource: true, resourceTypes: [PLATFORM_FREE_APPLICATION_RESOURCE_TYPE], allowedPrincipalSources: ["verified_session"] });
        const pub = auth.resource && freeApplicationPublication(auth.resource);
        if (!pub)
            return fail();
        const identity = { organizationId: access.organizationId!, spaceId: access.spaceId!, projectId: expected.projectId, applicationResourceId: expected.applicationResourceId, version: expected.version, artifactSha256: expected.artifactSha256, sourceTransactionId: pub.sourceTransactionId };
        return { identity, publication: await publication(access, identity, "read") };
    }
    const signHandle = (value: unknown, create = true) => createHmac("sha256", key(create)).update("native-published-app-handle-v1\0" + hash({ namespace: options.namespace, value })).digest("hex");
    return { prepareSelections, sealBindings, authorize, publication, resolvePublication, signHandle, verifyHandle: (value: unknown, seal: string) => equal(seal, signHandle(value, false)) };
}
function equal(a: string, b: string) { return /^[a-f0-9]{64}$/u.test(a) && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b)); }
