import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { requiredActionWriteTenantScope } from "./write_proposal_lifecycle.js";
import { proposalNamespace } from "./write_proposal_repository.js";
import type { PlatformWriteProposalServicesOptions } from "./write_proposal_service.js";

const pendingByStore = new WeakMap<object, Map<string, Promise<void>>>();

export function withProposalCreationLock<T>(
  records: object,
  options: PlatformWriteProposalServicesOptions,
  scope: PlatformTenantScope & { projectId?: string },
  task: () => Promise<T>
): Promise<T> {
  return withActionWriteLock(records, options, scope, "proposal-scope", scope.projectId ?? "global", task);
}

export function withProposalMutationLock<T>(
  records: object,
  options: PlatformWriteProposalServicesOptions,
  proposalId: string,
  scope: PlatformTenantScope | undefined,
  task: () => Promise<T>
): Promise<T> {
  return withActionWriteLock(records, options, scope, "proposal", proposalId, task);
}

export function withExecutionOutboxMutationLock<T>(
  records: object,
  options: PlatformWriteProposalServicesOptions,
  outboxId: string,
  scope: PlatformTenantScope | undefined,
  task: () => Promise<T>
): Promise<T> {
  return withActionWriteLock(records, options, scope, "outbox", outboxId, task);
}

async function withActionWriteLock<T>(
  records: object,
  options: PlatformWriteProposalServicesOptions,
  scope: PlatformTenantScope | undefined,
  kind: "proposal-scope" | "proposal" | "outbox",
  id: string,
  task: () => Promise<T>
): Promise<T> {
  const tenant = requiredActionWriteTenantScope(scope);
  const identity = [proposalNamespace(options), tenant.organizationId, tenant.spaceId, id].map(encodeURIComponent).join(":");
  const key = `governed-write:${kind}:${identity}`;
  const kernel = options.kernelPersistence;
  if (kernel?.withAdvisoryLock) return kernel.withAdvisoryLock(key, task);

  const store = options.persistence ?? kernel?.writeProposals ?? records;
  let locks = pendingByStore.get(store);
  if (!locks) {
    locks = new Map();
    pendingByStore.set(store, locks);
  }
  const previous = locks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const released = new Promise<void>((resolve) => { release = resolve; });
  const tail = previous.then(() => released);
  locks.set(key, tail);
  await previous;
  try {
    return await task();
  } finally {
    release();
    if (locks.get(key) === tail) locks.delete(key);
  }
}
