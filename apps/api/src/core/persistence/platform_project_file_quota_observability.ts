import { AsyncLocalStorage } from "node:async_hooks";

export interface PlatformProjectFileQuota {
  limitBytes: number;
  limitSource: string;
  logFields?: Readonly<Record<string, string>>;
}

export interface PlatformProjectFileQuotaDecision extends PlatformProjectFileQuota {
  operation: "project-resource-files.append" | "project-resource-files.replace";
  usedBytes: string;
  incomingBytes: string;
  replacedBytes: string;
  growthBytes: string;
  projectedBytes: string;
}

const observers = new AsyncLocalStorage<(decision: PlatformProjectFileQuotaDecision) => void>();

export function withProjectFileQuotaObserver<T>(observe: (decision: PlatformProjectFileQuotaDecision) => void, task: () => T): T {
  return observers.run(observe, task);
}

export function reportProjectFileQuotaDenial(decision: PlatformProjectFileQuotaDecision): void {
  observers.getStore()?.(decision);
}
