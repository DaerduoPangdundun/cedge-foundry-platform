import {createHash} from "node:crypto";
import type {PlatformPersistenceService} from "../../core/persistence/platform_persistence_service.js";
import type {DataConnectionProjectScope} from "../scope/project_scope.js";
type Receipt<T> = {status: "dispatching" | "completed"; requestDigest: string; response?: T};
/** Durable native-command admission. An interrupted dispatch is never silently executed twice. */
export async function executeDataConnectionNativeCommand<T>(options: {persistence?: PlatformPersistenceService; namespace?: string; action: string;
  scope: DataConnectionProjectScope; idempotencyKey?: string; request: unknown; authorityRevision?: string; authorize?: () => Promise<void>}, execute: () => Promise<T>): Promise<T> {
  if (!options.idempotencyKey || !options.authorityRevision) {await options.authorize?.(); return execute();}
  const persistence = options.persistence;
  const executions = persistence?.executions;
  if (!persistence?.withAdvisoryLock || !executions?.compareAndSetExecution || !options.scope.organizationId || !options.scope.spaceId || !options.scope.actor || !options.scope.projectId)
    throw Object.assign(new Error("Persistent scoped command admission is unavailable."), {status: 503});
  const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const identity = digest({action: options.action, actor: options.scope.actor, projectId: options.scope.projectId, resourceId: options.scope.resourceId,
    resourceType: options.scope.resourceType, idempotencyKey: options.idempotencyKey});
  const key = {namespace: options.namespace ?? "default", executionId: `data-connection-native-command:${identity}`, kindId: "data-connection.native-command",
    organizationId: options.scope.organizationId, spaceId: options.scope.spaceId};
  const requestDigest = digest({request: options.request, authorityRevision: options.authorityRevision});
  return persistence.withAdvisoryLock(`${key.namespace}:${key.organizationId}:${key.spaceId}:native-data-command:${identity}`, async () => {
    await options.authorize?.();
    await executions.registerKind({...key, displayName: "Data Connection native command receipt", scope: "project", lifecycle: "run",
      allowedStatuses: ["dispatching", "completed"], terminalStatuses: ["completed"], defaultMaxAttempts: 1});
    const previous = await executions.getExecution<Receipt<T>>(key.namespace, key.executionId, key);
    if (previous) {
      if (previous.kindId !== key.kindId || previous.projectId !== options.scope.projectId || previous.body.requestDigest !== requestDigest)
        throw Object.assign(new Error("Command key already binds another request or source contract."), {status: 409});
      if (previous.status !== "completed" || previous.body.status !== "completed" || previous.body.response === undefined)
        throw Object.assign(new Error("Previous command dispatch has an uncertain outcome; inspect native run history before retrying."), {status: 409});
      return structuredClone(previous.body.response);
    }
    const now = new Date().toISOString();
    const execution = {...key, projectId: options.scope.projectId, resourceId: options.scope.resourceId, attempt: 1, maxAttempts: 1,
      queuedAt: now, startedAt: now, changedAt: now, changedBy: options.scope.actor};
    const admitted = await executions.compareAndSetExecution!<Receipt<T>>({...execution, status: "dispatching", body: {status: "dispatching", requestDigest}}, null);
    if (!admitted) throw Object.assign(new Error("Native command admission changed concurrently."), {status: 409});
    const response = await execute();
    await options.authorize?.();
    const finishedAt = new Date().toISOString();
    const completed = await executions.compareAndSetExecution!<Receipt<T>>({...execution, status: "completed", changedAt: finishedAt, finishedAt,
      body: {status: "completed", requestDigest, response}}, admitted.revision);
    if (!completed) throw Object.assign(new Error("Native command receipt changed concurrently; dispatch must not be replayed."), {status: 409});
    return response;
  }, {timeoutMs: 10000});
}
