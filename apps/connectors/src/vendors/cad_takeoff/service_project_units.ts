import { createHash } from "node:crypto";
import { normalizeCadProjectUnitPolicy, type CadProjectUnitPolicy } from "#shared/projects";
import type { DataConnectionConnectorRuntime } from "../../connector_runtime.js";
import {isCadCompleteQuantityRuntime,type CadCompleteQuantityRuntime,type CadCompleteQuantityExportRequest,type CadCompleteQuantityConsumer,type CadCompleteQuantityIdentityRequest} from "./service_complete_quantity.js";
import type { CadTakeoffConnectorServiceConfig } from "./service_config.js";
import {isCadCompleteAreaRuntime,type CadCompleteAreaRuntime,type CadCompleteAreaIdentityRequest,type CadCompleteAreaExportRequest,type CadCompleteAreaExportOutput} from "./service_complete_area.js";
import {isCadSourceLayoutViewRuntime,type CadSourceLayoutViewRuntime} from "./service_source_view_candidates.js";

export function cadProjectUnitPolicyIdentity(policy?: CadProjectUnitPolicy | null): string {
  return createHash("sha256").update(JSON.stringify(policy ? normalizeCadProjectUnitPolicy(policy) : null)).digest("hex");
}

/** Reuse the native queue and raw DWG conversion; isolate all projected caches by confirmation. */
export function withCadProjectUnitRuntimes(base:CadCompleteQuantityRuntime & CadCompleteAreaRuntime & CadSourceLayoutViewRuntime,config:CadTakeoffConnectorServiceConfig,
  createScoped:(policy:CadProjectUnitPolicy|undefined)=>CadCompleteQuantityRuntime & CadCompleteAreaRuntime & CadSourceLayoutViewRuntime):CadCompleteQuantityRuntime & CadCompleteAreaRuntime & CadSourceLayoutViewRuntime;
export function withCadProjectUnitRuntimes(base:CadCompleteQuantityRuntime & CadCompleteAreaRuntime,config:CadTakeoffConnectorServiceConfig,
  createScoped:(policy:CadProjectUnitPolicy|undefined)=>CadCompleteQuantityRuntime & CadCompleteAreaRuntime):CadCompleteQuantityRuntime & CadCompleteAreaRuntime;
export function withCadProjectUnitRuntimes(base:CadCompleteQuantityRuntime,config:CadTakeoffConnectorServiceConfig,
  createScoped:(policy:CadProjectUnitPolicy|undefined)=>CadCompleteQuantityRuntime):CadCompleteQuantityRuntime;
export function withCadProjectUnitRuntimes(base:DataConnectionConnectorRuntime,config:CadTakeoffConnectorServiceConfig,
  createScoped:(policy:CadProjectUnitPolicy|undefined)=>DataConnectionConnectorRuntime):DataConnectionConnectorRuntime;
export function withCadProjectUnitRuntimes(
  base: DataConnectionConnectorRuntime,
  config: CadTakeoffConnectorServiceConfig,
  createScoped: (policy: CadProjectUnitPolicy | undefined) => DataConnectionConnectorRuntime
): DataConnectionConnectorRuntime|CadCompleteQuantityRuntime {
  const runtimes = new Map<string, DataConnectionConnectorRuntime>();
  const baseIdentity = cadProjectUnitPolicyIdentity(config.projectUnitPolicy);
  const select = (request: { config?: Record<string, unknown> }) => {
    const supplied = request.config && Object.hasOwn(request.config, "projectUnitPolicy");
    const value = supplied ? request.config!.projectUnitPolicy : config.projectUnitPolicy;
    const policy = value === null || value === undefined && !supplied ? undefined : normalizeCadProjectUnitPolicy(value);
    const key = cadProjectUnitPolicyIdentity(policy);
    if (key === baseIdentity) return base;
    const existing = runtimes.get(key);
    if (existing) { runtimes.delete(key); runtimes.set(key, existing); return existing; }
    const runtime = createScoped(policy);
    runtimes.set(key, runtime);
    // Eviction leaves running requests intact. A reread uses content-bound persistent artifacts.
    while (runtimes.size > 3) runtimes.delete(runtimes.keys().next().value!);
    return runtime;
  };
  let runtime:DataConnectionConnectorRuntime = {
    ...base,
    testConnection: request => select(request).testConnection!(request),
    discoverSources: request => select(request).discoverSources!(request),
    inspectSchema: request => select(request).inspectSchema!(request),
    previewRecords: request => select(request).previewRecords!(request),
    planSync: request => select(request).planSync!(request),
    runSyncStream: request => select(request).runSyncStream!(request)
  };
  if(isCadCompleteAreaRuntime(base)){
    const area:CadCompleteAreaRuntime={...runtime,
      readCompleteAreaIdentity:(request:CadCompleteAreaIdentityRequest)=>{
        const scoped=select(request);if(!isCadCompleteAreaRuntime(scoped))throw new Error("CAD complete area scope is unavailable");
        return scoped.readCompleteAreaIdentity(request);
      },
      exportCompleteArea:<T>(request:CadCompleteAreaExportRequest,consume:(output:CadCompleteAreaExportOutput)=>Promise<T>)=>{
        const scoped=select(request);if(!isCadCompleteAreaRuntime(scoped))throw new Error("CAD complete area scope is unavailable");
        return scoped.exportCompleteArea(request,consume);
      }};
    runtime=area;
  }
  if(isCadSourceLayoutViewRuntime(base)){
    const views:CadSourceLayoutViewRuntime={...runtime,
      readSourceLayoutViewIdentity:request=>{
        const scoped=select(request);if(!isCadSourceLayoutViewRuntime(scoped))throw new Error("CAD source view scope is unavailable");
        return scoped.readSourceLayoutViewIdentity(request);
      },
      readSourceLayoutViewCandidates:(request,authorize)=>{
        const scoped=select(request);if(!isCadSourceLayoutViewRuntime(scoped))throw new Error("CAD source view scope is unavailable");
        return scoped.readSourceLayoutViewCandidates(request,authorize);
      }};
    runtime=views;
  }
  if(isCadCompleteQuantityRuntime(base))return {...runtime,
    readCompleteQuantityIdentity:(request:CadCompleteQuantityIdentityRequest)=>{
      const scoped=select(request);if(!isCadCompleteQuantityRuntime(scoped))throw new Error("CAD complete quantity scope is unavailable");
      return scoped.readCompleteQuantityIdentity(request);
    },
    exportCompleteQuantity:<T>(request:CadCompleteQuantityExportRequest,consume:CadCompleteQuantityConsumer<T>)=>{
      const scoped=select(request);if(!isCadCompleteQuantityRuntime(scoped))throw new Error("CAD complete quantity scope is unavailable");
      return scoped.exportCompleteQuantity(request,consume);
    }};
  return runtime;
}
