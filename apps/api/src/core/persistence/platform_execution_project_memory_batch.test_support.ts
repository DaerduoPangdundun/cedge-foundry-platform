import type {PlatformPersistenceService, PlatformPersistenceWriteOperation} from "./platform_persistence_service.js";
import type {MemoryPlatformPersistenceContext} from "./platform_persistence_memory_state.test_support.js";
import {PlatformPersistenceConflictError} from "./platform_persistence_helpers.js";
import {projectKey} from "./platform_persistence_memory_helpers_keys.test_support.js";
import {prepareMemoryExecutionBatch} from "./platform_execution_kernel_memory.test_support.js";
import {isDeepStrictEqual} from "node:util";

/** All async authority work is already over. Re-read real maps and commit without yielding. */
export function commitMemoryExecutionProjectBatch(context: MemoryPlatformPersistenceContext,
  service: Partial<PlatformPersistenceService>, operations: readonly PlatformPersistenceWriteOperation[]): void {
  const ledger = operations.find(op => op.kind === "execution.compare-and-set");
  const project = operations.find(op => op.kind === "project.upsert");
  const event = operations.find(op => op.kind === "event.append");
  if (!ledger || !project || !event) throw new Error("Incomplete execution transaction");
  const key = projectKey({namespace:project.namespace,organizationId:project.organizationId,spaceId:project.spaceId,id:project.project.projectId});
  const current = context.projects.get(key);
  if (project.expectedUpdatedAt === null ? Boolean(current) : current?.updatedAt !== project.expectedUpdatedAt)
    throw new PlatformPersistenceConflictError("Project changed before execution transaction");
  const canonical = (value: typeof current) => {
    if (!value) return value;
    const {role: _role,effectiveAccess: _access,...head} = value;
    return head;
  };
  if (project.expectedProject && !isDeepStrictEqual(canonical(current),canonical(project.expectedProject)))
    throw new PlatformPersistenceConflictError("Project contract changed before execution transaction");
  const detachedProject = structuredClone(project.project), detachedEvent = structuredClone(event.event);
  const commitExecution = prepareMemoryExecutionBatch(service.executions, ledger.execution, ledger.expectedRevision);
  commitExecution();
  context.projects.set(key, detachedProject);
  context.eventSequence += 1;
  context.events.push({...detachedEvent,eventId:String(context.eventSequence),createdAt:new Date().toISOString()});
}
