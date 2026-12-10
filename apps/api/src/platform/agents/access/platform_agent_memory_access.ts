import {PlatformAgentError} from "../models/platform_agent_model.js";
import type {PlatformAgentStudioService} from "../platform_agent_contract.js";
import type {MemoryInvocationOptions, MemoryRuntimeAuthorityOptions} from "../../../memory/retrieval/memory_runtime_authority.js";

const INVOCATION = Symbol("agent.memoryInvocation");
const owners = new WeakMap<PlatformAgentStudioService, Pick<MemoryRuntimeAuthorityOptions, "authorizeIndexOwner" | "readAgentSessionFile" | "authorizeIndexDeletion" | "authorizeIndexMaintenanceDeletion">>();

/** Transport-owned in-process capability, absent from serialized requests and worker payloads. */
export function bindAgentMemoryInvocation<T extends object>(request: T, invocation: MemoryInvocationOptions): T {
  Object.defineProperty(request, INVOCATION, {value: invocation, enumerable: true});
  return request;
}
export function agentMemoryInvocation(request: object): MemoryInvocationOptions {
  return (request as {[INVOCATION]?: MemoryInvocationOptions})[INVOCATION] ?? {};
}
export function registerAgentMemorySourceAuthority(service: PlatformAgentStudioService,
  authority: Pick<MemoryRuntimeAuthorityOptions, "authorizeIndexOwner" | "readAgentSessionFile" | "authorizeIndexDeletion" | "authorizeIndexMaintenanceDeletion">): void {
  owners.set(service, authority);
}
export function agentMemorySourceAuthority(service: () => PlatformAgentStudioService | undefined): Pick<MemoryRuntimeAuthorityOptions, "authorizeIndexOwner" | "readAgentSessionFile" | "authorizeIndexDeletion" | "authorizeIndexMaintenanceDeletion"> {
  function current() {
    const instance = service(), authority = instance ? owners.get(instance) : undefined;
    if (!authority) throw new PlatformAgentError("Agent memory source owner unavailable", 503);
    return authority;
  }
  return {
    authorizeIndexMaintenanceDeletion: async (...args) => {
      const owner = current();
      if (!owner.authorizeIndexMaintenanceDeletion) throw new PlatformAgentError("Agent memory maintenance owner unavailable", 503);
      return owner.authorizeIndexMaintenanceDeletion(...args);
    },
    authorizeIndexDeletion: async (...args) => {
      const owner = current();
      if (!owner.authorizeIndexDeletion) throw new PlatformAgentError("Agent memory deletion owner unavailable", 503);
      await owner.authorizeIndexDeletion(...args);
    },
    authorizeIndexOwner: async (...args) => {
      const owner = current();
      if (!owner.authorizeIndexOwner) throw new PlatformAgentError("Agent memory index owner unavailable", 503);
      await owner.authorizeIndexOwner(...args);
    },
    readAgentSessionFile: async (...args) => {
      const owner = current();
      if (!owner.readAgentSessionFile) throw new PlatformAgentError("Agent memory file owner unavailable", 503);
      return owner.readAgentSessionFile(...args);
    }
  };
}
