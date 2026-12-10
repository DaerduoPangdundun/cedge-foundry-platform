import type { FreeApplicationNativeConsumerOptions, FreeApplicationNativeScope, FreeApplicationNativeHandle } from "./free_application_native_consumer.js";
import type { createFreeApplicationNativeAuthority } from "./free_application_native_authority.js";
import { platformOperationAuthorityDigest as hash } from "../../operations/platform_operation_project_authority.js";
const KIND = "platform.free-application.native-handle.v1";
interface HandleBody {
    value: FreeApplicationNativeHandle;
    seal: string;
}
const fail = (message = "Native application handle is unavailable.", status = 403): never => { throw Object.assign(new Error(message), { status }); };
/** An immutable reference ledger only. It has no execution payload, claim, lease or worker. */
export function createFreeApplicationNativeHandles(options: FreeApplicationNativeConsumerOptions, authority: ReturnType<typeof createFreeApplicationNativeAuthority>) {
    const kernel = () => options.persistence()?.executions ?? fail("Native handle persistence unavailable.", 503);
    function tenant(scope: FreeApplicationNativeScope) { if (!scope.access.organizationId || !scope.access.spaceId || !scope.access.principal)
        return fail(); return { organizationId: scope.access.organizationId, spaceId: scope.access.spaceId }; }
    function id(value: FreeApplicationNativeHandle) { return "app-native-" + hash({ application: value.application, jobId: value.job.jobId, attempt: value.job.attempt, actor: value.actor, organizationId: value.organizationId, spaceId: value.spaceId }); }
    const stable = (value: FreeApplicationNativeHandle) => ({ ...value, job: { provider: value.job.provider, jobId: value.job.jobId, attempt: value.job.attempt } });
    function validate(scope: FreeApplicationNativeScope, handle: string, body: HandleBody) {
        const value = body?.value;
        if (!value || !authority.verifyHandle(value, body.seal) || id(value) !== handle || value.version !== 1 || value.actor !== scope.access.principal?.id
            || value.organizationId !== scope.access.organizationId || value.spaceId !== scope.access.spaceId || value.application.projectId !== scope.projectId || value.application.applicationResourceId !== scope.applicationResourceId
            || value.application.applicationVersion !== scope.version || value.application.artifactSha256 !== scope.artifactSha256 || !Number.isFinite(Date.parse(value.expiresAt)) || Date.parse(value.expiresAt) <= Date.now())
            return fail();
        return value;
    }
    return {
        async put(scope: FreeApplicationNativeScope, value: FreeApplicationNativeHandle) {
            const db = kernel(), t = tenant(scope), handle = id(value), body = { value, seal: authority.signHandle(value) };
            validate(scope, handle, body);
            const existing = await db.getExecution<HandleBody>(options.namespace, handle, t);
            if (existing) {
                validate(scope, handle, existing.body);
                if (hash(stable(existing.body.value)) !== hash(stable(value)))
                    return fail("Native handle binding changed.", 409);
                return handle;
            }
            if (!db.compareAndSetExecution)
                return fail("Atomic native handle persistence unavailable.", 503);
            if (!await db.getKind(options.namespace, KIND, t))
                await db.registerKind({ ...t, namespace: options.namespace, kindId: KIND, displayName: "Published application native reference", scope: "project", lifecycle: "task", allowedStatuses: ["bound"], terminalStatuses: ["bound"], defaultMaxAttempts: 1 });
            scope.signal?.throwIfAborted();
            const now = new Date().toISOString();
            const saved = await db.compareAndSetExecution({ ...t, namespace: options.namespace, kindId: KIND, executionId: handle, projectId: scope.projectId, resourceId: scope.applicationResourceId,
                status: "bound", attempt: 1, maxAttempts: 1, queuedAt: now, startedAt: now, finishedAt: now, changedAt: now, body }, null);
            if (!saved) {
                const concurrent = await db.getExecution<HandleBody>(options.namespace, handle, t);
                if (!concurrent || hash(stable(concurrent.body.value)) !== hash(stable(value)))
                    return fail("Native handle race changed binding.", 409);
                validate(scope, handle, concurrent.body);
            }
            return handle;
        },
        async get(scope: FreeApplicationNativeScope, handle: string) {
            if (!/^app-native-[a-f0-9]{64}$/u.test(handle))
                return fail();
            const row = await kernel().getExecution<HandleBody>(options.namespace, handle, tenant(scope));
            if (!row || row.kindId !== KIND || row.projectId !== scope.projectId || row.resourceId !== scope.applicationResourceId || row.currentAttempt !== 1 || row.status !== "bound")
                return fail();
            scope.signal?.throwIfAborted();
            return validate(scope, handle, row.body);
        }
    };
}
