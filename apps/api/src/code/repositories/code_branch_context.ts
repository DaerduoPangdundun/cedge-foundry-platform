import { AsyncLocalStorage } from "node:async_hooks";

const branchContext = new AsyncLocalStorage<string | undefined>();

export function currentCodeBranch(): string | undefined {
  return branchContext.getStore();
}

export function runWithCodeBranch<T>(branch: string | undefined, task: () => T): T {
  const normalized = branch?.trim() || undefined;
  return branchContext.run(normalized, task);
}
