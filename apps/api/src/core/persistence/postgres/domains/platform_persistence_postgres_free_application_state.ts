import type pg from "pg";
import {FREE_APPLICATION_STATE_LIMITS,assertFreeApplicationStateKey,assertFreeApplicationStateValue,type FreeApplicationStateScope} from "#shared/applications";
import type {FreeApplicationStoredState,PlatformFreeApplicationStatePersistence} from "../../platform_free_application_state_persistence.js";
import {PlatformPersistenceConflictError} from "../../platform_persistence_helpers.js";
import {queryPostgresTenant} from "../platform_persistence_postgres_tenant.js";
import {serializedPostgresJsonbValue} from "../platform_persistence_postgres_jsonb_batches.js";
export class PostgresFreeApplicationStatePersistence implements PlatformFreeApplicationStatePersistence {
  constructor(private readonly pool:pg.Pool,private readonly ready:()=>Promise<void>){}
  async readState(namespace:string,scope:FreeApplicationStateScope):Promise<FreeApplicationStoredState|null>{await this.ready();
    const rows=await queryPostgresTenant<{entries:FreeApplicationStoredState["entries"]}>(this.pool,scope,
      `select entries from platform_free_application_states where organization_id=$1 and space_id=$2 and namespace=$3 and project_id=$4 and application_resource_id=$5 and actor=$6`,
      [scope.organizationId,scope.spaceId,namespace,scope.projectId,scope.applicationResourceId,scope.actor]);
    return rows.rows[0]?{scope:{...scope},entries:rows.rows[0].entries}:null;
  }
  async saveState(namespace:string,state:FreeApplicationStoredState):Promise<void>{await this.ready();const {scope,entries}=state;
    if(!namespace||(["organizationId","spaceId","projectId","applicationResourceId","actor"] as const).some(key=>typeof scope[key]!=="string"||!scope[key].trim()||scope[key].length>200))throw new Error("invalid application state scope");
    if(Object.keys(entries).length>FREE_APPLICATION_STATE_LIMITS.keys)throw new Error("application state exceeds its bounded metadata allowance");
    for(const [key,entry] of Object.entries(entries)){assertFreeApplicationStateKey(key);assertFreeApplicationStateValue(entry.value);
      if(Object.keys(entry).some(field=>!["value","revision","updatedAt"].includes(field))||!Number.isSafeInteger(entry.revision)||entry.revision<1||typeof entry.updatedAt!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(entry.updatedAt)||!Number.isFinite(Date.parse(entry.updatedAt)))throw new Error("invalid application state entry");}
    const encoded=serializedPostgresJsonbValue(entries,{maxBytes:FREE_APPLICATION_STATE_LIMITS.scopeBytes,valueLabel:"application state"});
    try {
      await queryPostgresTenant(this.pool,scope,
        `insert into platform_free_application_states (organization_id,space_id,namespace,project_id,application_resource_id,actor,entries,updated_at)
         values ($1,$2,$3,$4,$5,$6,$7::jsonb,now()) on conflict (organization_id,space_id,namespace,project_id,application_resource_id,actor)
         do update set entries=excluded.entries,updated_at=excluded.updated_at where platform_free_application_states.entries is distinct from excluded.entries`,
        [scope.organizationId,scope.spaceId,namespace,scope.projectId,scope.applicationResourceId,scope.actor,encoded.json]);
    } catch (error) {
      const failure = error as {code?: string; constraint?: string} | null;
      if (failure?.code === "23503" && (failure.constraint === "platform_cad_state_sealed_tool_result"
        || failure.constraint === "platform_tool_result_references_target_fk")) {
        throw new PlatformPersistenceConflictError("a saved CAD result is unavailable");
      }
      throw error;
    }
  }
}
