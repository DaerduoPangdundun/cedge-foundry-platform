import {assertFreeApplicationStateKey,assertFreeApplicationStateValue,FREE_APPLICATION_STATE_LIMITS,type FreeApplicationStateScope,type FreeApplicationStateEntry,type FreeApplicationSaveStateRequest} from "#shared/applications";
import type {PlatformPersistenceService} from "../../../core/persistence/platform_persistence_service.js";
import {PlatformPersistenceConflictError} from "../../../core/persistence/platform_persistence_helpers.js";
import {HttpRouteError} from "../../../http/route_helpers.js";
import {canonicalApplicationJson} from "./free_application_json.js";
export function createFreeApplicationStateStore(options:{persistence:PlatformPersistenceService;namespace:string}) {
  const {persistence,namespace}=options,store=persistence.freeApplicationState;
  if(!store||!persistence.withAdvisoryLock)throw new HttpRouteError("durable application state is unavailable",503);
  const identity=(scope:FreeApplicationStateScope)=>JSON.stringify([namespace,scope.organizationId,scope.spaceId,scope.projectId,scope.applicationResourceId,scope.actor]);
  async function read(scope:FreeApplicationStateScope){const state=await store!.readState(namespace,scope);
    if(state&&(["organizationId","spaceId","projectId","applicationResourceId","actor"] as const).some(field=>state.scope[field]!==scope[field]))throw new HttpRouteError("application state scope changed",409);
    return state??{scope:{...scope},entries:{}};
  }
  return {
    async load(scope:FreeApplicationStateScope,key:string):Promise<FreeApplicationStateEntry>{assertFreeApplicationStateKey(key);const state=await read(scope),entry=Object.hasOwn(state.entries,key)?state.entries[key]:undefined;
      return entry?{key,...entry}:{key,revision:0,updatedAt:null,value:null};},
    async save(scope:FreeApplicationStateScope,input:FreeApplicationSaveStateRequest):Promise<FreeApplicationStateEntry>{
      assertFreeApplicationStateKey(input.key);assertFreeApplicationStateValue(input.value);
      if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0)throw new HttpRouteError("invalid application state revision",400);
      return persistence.withAdvisoryLock!(`free-application-state:${identity(scope)}`,async()=>{
        const state=await read(scope),entry=Object.hasOwn(state.entries,input.key)?state.entries[input.key]:undefined;
        if((entry?.revision??0)!==input.expectedRevision)throw new HttpRouteError("application state changed; reload before saving",409);
        if(entry&&canonicalApplicationJson(entry.value)===canonicalApplicationJson(input.value))return {key:input.key,...entry};
        if(!entry&&Object.keys(state.entries).length>=FREE_APPLICATION_STATE_LIMITS.keys)throw new HttpRouteError("application state key limit exceeded",413);
        if(entry?.revision===Number.MAX_SAFE_INTEGER)throw new HttpRouteError("application state revision limit exceeded",409);
        const updated={revision:(entry?.revision??0)+1,updatedAt:new Date().toISOString(),value:structuredClone(input.value)};
        state.entries={...state.entries,[input.key]:updated};
        if(Buffer.byteLength(JSON.stringify(state.entries))>FREE_APPLICATION_STATE_LIMITS.scopeBytes)throw new HttpRouteError("application state metadata limit exceeded",413);
        try {await store!.saveState(namespace,state);}
        catch(error){if(error instanceof PlatformPersistenceConflictError)throw new HttpRouteError(error.message,409);throw error;}
        return {key:input.key,...updated};
      },{timeoutMs:5000});
    }
  };
}
