import type {PlatformObjectSetAccessRequest} from "#shared/objects";

export interface PlatformOperationFinalizer {commit(): void; abort(): void}
type Register = (finalizer: PlatformOperationFinalizer) => void;
interface Binding {scope: object; identity: string; register: Register}
const FINALIZER = Symbol("platform.operationFinalizer");
const identity = (access: PlatformObjectSetAccessRequest) => JSON.stringify([access.principal?.id,access.organizationId,access.spaceId,access.projectId,access.resourceId,access.resourceType]);
const read = (access: PlatformObjectSetAccessRequest) => {
  const binding = (access as {[FINALIZER]?: Binding})[FINALIZER];
  return binding && binding.identity === identity(access) ? binding : undefined;
};

/** A server-only operation transaction. JSON and model-provided arguments cannot register hooks. */
export function createPlatformOperationFinalizers(access: PlatformObjectSetAccessRequest) {
  let hook: PlatformOperationFinalizer | undefined, state: "open" | "committed" | "aborted" = "open";
  const binding: Binding = {scope: Object.freeze({}),identity:identity(access),register: value => {
    if (state !== "open" || hook || typeof value?.commit !== "function" || typeof value.abort !== "function") throw new Error("Operation finalizer is unavailable");
    hook = value;
  }};
  Object.defineProperty(access, FINALIZER, {value:binding,enumerable:true});
  return {
    commit() {
      if (state !== "open") throw new Error("Operation was already finalized");
      hook?.commit(); state = "committed";
    },
    abort() {
      if (state !== "open") return;
      state = "aborted"; hook?.abort();
    }
  };
}
export function registerPlatformOperationFinalizer(access: PlatformObjectSetAccessRequest, finalizer: PlatformOperationFinalizer): void {
  const binding = read(access);
  if (!binding) throw new Error("An original operation finalizer scope is required");
  binding.register(finalizer);
}
export function readPlatformOperationFinalizerScope(access: PlatformObjectSetAccessRequest): object | undefined {return read(access)?.scope;}
export function copyPlatformOperationFinalizers(source: PlatformObjectSetAccessRequest, target: PlatformObjectSetAccessRequest): void {
  const binding = read(source);
  if (!binding) return;
  if (binding.identity !== identity(target)) throw new Error("Operation finalizer scope changed");
  Object.defineProperty(target, FINALIZER, {value:binding,enumerable:true});
}
