import type { PlatformApplicationLaunchResponse } from "#shared/applications";
export const FREE_APPLICATION_NATIVE_METHODS = new Set(["nativeOperations.call", "readOperations.call", "connectorReadOperations.call", "nativeJobs.status", "nativeJobs.cancel", "nativeJobs.readWindow", "nativeJobs.queryIndex"]);
export interface FreeApplicationNativeHttp {
    get(path: string, signal: AbortSignal): Promise<unknown>;
    post(path: string, body: unknown, signal: AbortSignal): Promise<unknown>;
}
/** Host-only HTTP bridge. The opaque sandbox receives neither endpoint credentials nor native admission proofs. */
export function createFreeApplicationNativeOperationBridge(launch: PlatformApplicationLaunchResponse, options: {
    http: FreeApplicationNativeHttp;
    assertCurrent(signal?: AbortSignal): Promise<void>;
    assertActive(): void;
}) {
    const pending = new Set<AbortController>();
    let disposed = false;
    const query = new URLSearchParams({ projectId: launch.binding.projectId, version: String(launch.binding.applicationVersion), artifactSha256: launch.artifact.sha256 });
    const base = `/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/native-operations`;
    function object(value: unknown): Record<string, unknown> { if (!value || typeof value !== "object" || Array.isArray(value))
        throw new Error("Invalid native operation request."); return value as Record<string, unknown>; }
    function keys(value: Record<string, unknown>, allowed: string[]) { if (Object.keys(value).some(key => !allowed.includes(key)))
        throw new Error("Unexpected native operation selector."); }
    const handle = (value: unknown) => { if (typeof value !== "string" || !/^app-native-[a-f0-9]{64}$/u.test(value))
        throw new Error("Invalid native job handle."); return value; };
    async function execute(operation: string, payload: unknown): Promise<unknown> {
        if (!FREE_APPLICATION_NATIVE_METHODS.has(operation))
            throw new Error("Unsupported native operation.");
        options.assertActive();
        if (disposed)
            throw new Error("Native application frame is closed.");
        if (pending.size >= 20)
            throw new Error("Too many native operation requests.");
        const controller = new AbortController();
        pending.add(controller);
        try {
            await options.assertCurrent(controller.signal);
            options.assertActive();
            controller.signal.throwIfAborted();
            const value = object(payload);
            let result: unknown;
            if(operation==="connectorReadOperations.call"){
                keys(value,["alias","input"]);
                if(typeof value.alias!=="string"||!launch.bridge.connectorReadOperationBindings?.some(binding=>binding.alias===value.alias))throw new Error("The connector read alias is not published.");
                const connectorBase=`/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/connector-read-operations`;
                result=await options.http.post(`${connectorBase}/call?${query}`,{alias:value.alias,input:object(value.input??{})},controller.signal);
            } else if(operation==="readOperations.call"){
                keys(value,["alias","input"]);
                if(typeof value.alias!=="string"||!launch.bridge.readOperationBindings?.some(binding=>binding.alias===value.alias))throw new Error("The read alias is not published.");
                const readBase=`/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/read-operations`;
                result=await options.http.post(`${readBase}/call?${query}`,{alias:value.alias,input:object(value.input??{})},controller.signal);
            } else if (operation === "nativeOperations.call") {
                keys(value, ["alias", "input", "idempotencyKey"]);
                if (typeof value.alias !== "string" || !launch.bridge.nativeOperationBindings?.some(binding => binding.alias === value.alias))
                    throw new Error("The native alias is not published.");
                if (typeof value.idempotencyKey !== "string" || !value.idempotencyKey.trim() || value.idempotencyKey.length > 128)
                    throw new Error("A native idempotency key is required.");
                result = await options.http.post(`${base}/call?${query}`, { alias: value.alias, input: object(value.input ?? {}), idempotencyKey: value.idempotencyKey }, controller.signal);
            }
            else {
                keys(value, operation === "nativeJobs.readWindow" ? ["handle", "offset", "limit"] : operation === "nativeJobs.queryIndex" ? ["handle", "startOrdinal", "limit", "kinds", "text"] : ["handle"]);
                const id = handle(value.handle), suffix = operation === "nativeJobs.status" ? "status" : operation === "nativeJobs.cancel" ? "cancel" : operation === "nativeJobs.readWindow" ? "window" : "index";
                const path = `${base}/jobs/${encodeURIComponent(id)}/${suffix}?${query}`;
                if (suffix === "status")
                    result = await options.http.get(path, controller.signal);
                else {
                    const { handle: _, ...selection } = value;
                    result = await options.http.post(path, selection, controller.signal);
                }
            }
            await options.assertCurrent(controller.signal);
            options.assertActive();
            controller.signal.throwIfAborted();
            return result;
        }
        finally {
            pending.delete(controller);
        }
    }
    return { execute, dispose() { disposed = true; for (const controller of pending)
            controller.abort(new Error("Native frame disposed.")); pending.clear(); } };
}
