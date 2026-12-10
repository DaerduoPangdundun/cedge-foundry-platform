import type {DataConnectionRegistryResponse, DataConnectionSyncRunRequest, DataConnectionSyncRunResponse} from "#shared/data-connection";
import type {PlatformPersistenceService} from "../../core/persistence/platform_persistence_service.js";
import type {DataConnectionExecutionOptions} from "../service_contract.js";
import type {DataConnectionProjectScope} from "./project_scope.js";
import {sourceRuntimeReauthorization, type ResolveDataConnectionSourceRuntimeAuthority} from "./source_runtime_authority.js";
import {executeDataConnectionNativeCommand} from "../storage/native_command_receipt.js";

type Registry = (scope: DataConnectionProjectScope) => Promise<DataConnectionRegistryResponse>;
const unavailable = () => Object.assign(new Error("The source runtime is unavailable."), {status: 404});

/** Native admission and result boundaries share one captured source epoch. */
export function createDataConnectionRuntimeAuthorization(registry: Registry, resolve?: ResolveDataConnectionSourceRuntimeAuthority) {
  async function options(scope: DataConnectionProjectScope, sourceIds: string[], inherited: DataConnectionExecutionOptions): Promise<DataConnectionExecutionOptions> {
    if (!resolve) return inherited;
    const current = await registry(scope);
    const selected = sourceIds.map(id => {
      const source = current.sources.find(source => source.id === id);
      if (!source) throw unavailable();
      return source;
    });
    const reauthorize = sourceRuntimeReauthorization(selected, scope, resolve);
    const authorize = async () => {await reauthorize(); await inherited.authorize?.();};
    await authorize();
    return {...inherited, authorize};
  }
  async function readObject<T>(scope: DataConnectionProjectScope, sourceTypeId: string, sourceId: string | undefined, read: () => Promise<T>): Promise<T> {
    if (!resolve) return read();
    const current = await registry(scope);
    const selected = current.sources.filter(source => source.kind === sourceTypeId && (!sourceId || source.id === sourceId));
    if (!selected.length) throw unavailable();
    const authorize = sourceRuntimeReauthorization(selected, scope, resolve);
    await authorize();
    const result = await read();
    await authorize();
    return result;
  }
  async function readSource<T>(scope: DataConnectionProjectScope, sourceId: string, read: (current: DataConnectionRegistryResponse) => Promise<T>): Promise<T> {
    const current = await registry(scope);
    const authorize = sourceRuntimeReauthorization(current.sources.filter(source => source.id === sourceId), scope, resolve);
    await authorize();
    const result = await read(current);
    await authorize();
    return result;
  }
  async function executeSync(request: DataConnectionSyncRunRequest, inherited: DataConnectionExecutionOptions,
    storage: {persistence?: PlatformPersistenceService; namespace?: string},
    syncRegistry: (request: DataConnectionSyncRunRequest) => Promise<DataConnectionRegistryResponse>,
    run: (request: DataConnectionSyncRunRequest, options: DataConnectionExecutionOptions) => Promise<DataConnectionSyncRunResponse>) {
    let execution = inherited;
    if (resolve) {
      const current = await syncRegistry(request);
      const sourceIds = request.syncIds.map(id => {
        const sync = current.syncs.find(sync => sync.id === id);
        if (!sync) throw unavailable();
        return sync.sourceId;
      });
      execution = await options(request, sourceIds, inherited);
    }
    return executeDataConnectionNativeCommand({...storage, action: "run_sync", scope: {...request, actor: request.requestedBy},
      idempotencyKey: request.idempotencyKey, request, authorityRevision: execution.authorityRevision, authorize: execution.authorize}, () => run(request, execution));
  }
  return {options, readObject, readSource, executeSync};
}
