import type {PlatformExecutionUpsert} from "../../platform/executions/platform_execution_kernel.js";
import type {PlatformPersistenceWriteOperation} from "./platform_persistence_service.js";

/** Uses the existing execution ledger, never a second command queue. */
export interface PlatformExecutionCompareAndSetWriteOperation {
  kind: "execution.compare-and-set";
  execution: PlatformExecutionUpsert;
  expectedRevision: number | null;
}
declare const commitGuardBrand: unique symbol;
export interface PlatformPersistenceCommitGuard {readonly [commitGuardBrand]: true}
const guards = new WeakMap<PlatformPersistenceCommitGuard, {check: () => Promise<void>; beforeCommitOnly: boolean}>();
/** Server-only: a JSON option cannot substitute for the original credential resolver. */
export function createPlatformPersistenceCommitGuard(
  check: () => Promise<void>, { beforeCommitOnly = false } = {}
): PlatformPersistenceCommitGuard {
  const guard = Object.freeze({}) as PlatformPersistenceCommitGuard;
  guards.set(guard, {check, beforeCommitOnly});
  return guard;
}
export interface PlatformPersistenceWriteBatchOptions {guard?: PlatformPersistenceCommitGuard}
export async function assertPlatformPersistenceCommitGuard(
  options?: PlatformPersistenceWriteBatchOptions, stage: "beforeWrite" | "beforeCommit" = "beforeCommit"
): Promise<void> {
  if (!options?.guard) return;
  const entry = guards.get(options.guard);
  if (!entry) throw new Error("Unrecognized persistence commit authority");
  if (!entry.beforeCommitOnly || stage === "beforeCommit") await entry.check();
}
/** The first supported atomic ledger combination is one project command and its event. */
export function assertPlatformExecutionBatchShape(operations: readonly PlatformPersistenceWriteOperation[]): void {
  if (!operations.some(op => op.kind === "execution.compare-and-set")) return;
  const ledger = operations.filter(op => op.kind === "execution.compare-and-set");
  const projects = operations.filter(op => op.kind === "project.upsert");
  const events = operations.filter(op => op.kind === "event.append");
  if (operations.length !== 3 || ledger.length !== 1 || projects.length !== 1 || events.length !== 1)
    throw new Error("Unsupported atomic execution batch");
  const execution = ledger[0]!.execution, project = projects[0]!, event = events[0]!.event;
  if (project.expectedUpdatedAt === undefined || execution.projectId !== project.project.projectId
    || execution.namespace !== project.namespace || event.namespace !== project.namespace
    || event.recordId !== project.project.projectId || execution.organizationId !== project.organizationId
    || execution.spaceId !== project.spaceId || event.organizationId !== project.organizationId || event.spaceId !== project.spaceId)
    throw new Error("Atomic execution batch scope does not match");
}
