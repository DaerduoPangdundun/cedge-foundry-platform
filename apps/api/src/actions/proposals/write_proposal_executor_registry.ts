import {runtimeAuthorizedExecutor} from "./write_proposal_runtime_executor.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import type {
  PlatformGovernedWriteExecutorBinding,
  PlatformWriteProposalServicesOptions
} from "./write_proposal_service.js";

interface PlatformGovernedWriteExecutorIdentity {
  actionTypeId?: string;
  operation: string;
}

export function governedWriteExecutorFor(
  options: PlatformWriteProposalServicesOptions,
  identity: PlatformGovernedWriteExecutorIdentity
): PlatformGovernedWriteExecutorBinding | undefined {
  const bindings = options.executorBindings ?? [];
  const actionMatches = identity.actionTypeId
    ? bindings.filter((binding) => binding.actionTypeIds.includes(identity.actionTypeId!))
    : [];
  const matches = actionMatches.length
    ? actionMatches
    : bindings.filter((binding) => binding.operations?.includes(identity.operation));
  if (matches.length > 1) {
    throw new HttpRouteError(
      `multiple governed write executors are registered for '${identity.actionTypeId ?? identity.operation}'`,
      500
    );
  }
  if (matches[0]) {
    // A plugin's operation alias is not permission to run its executor under a different Action definition.
    if (matches[0].actionTypeIds.some(id => options.actionRuntimeAuthority?.owns(id))
      && (!identity.actionTypeId || !matches[0].actionTypeIds.includes(identity.actionTypeId))) {
      throw new HttpRouteError("Plugin executor requires its actual contributed Action identity", 404);
    }
    return runtimeAuthorizedExecutor(matches[0], options);
  }
  return options.executor
    ? runtimeAuthorizedExecutor({
        actionTypeIds: [],
        executor: options.executor,
        ...(options.realWriteEnabled ? { realWriteEnabled: options.realWriteEnabled } : {})
      }, options)
    : undefined;
}

export function validateGovernedWriteExecutorBindings(
  bindings: PlatformGovernedWriteExecutorBinding[]
): void {
  const owners = new Map<string, string>();
  for (const binding of bindings) {
    const identities = [
      ...binding.actionTypeIds.map((id) => `action:${id.trim()}`),
      ...(binding.operations ?? []).map((operation) => `operation:${operation.trim()}`)
    ].filter((identity) => !identity.endsWith(":"));
    if (!identities.length) {
      throw new Error(`Governed write executor '${binding.executor.name}' has no Action identity binding.`);
    }
    for (const identity of identities) {
      const owner = owners.get(identity);
      if (owner) {
        throw new Error(
          `Governed write executor binding '${identity}' is owned by both '${owner}' and '${binding.executor.name}'.`
        );
      }
      owners.set(identity, binding.executor.name);
    }
  }
}
