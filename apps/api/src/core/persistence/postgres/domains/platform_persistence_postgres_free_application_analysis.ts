import type pg from "pg";
import type {FreeApplicationJob,FreeApplicationJobScope} from "../../../../platform/applications/jobs/free_application_job_contract.js";
import type {FreeApplicationAnalysisQueue,PlatformFreeApplicationAnalysisPersistence} from "../../platform_free_application_analysis_persistence.js";
import {queryPostgresTenant,setPostgresTenantContext,withPostgresTenantClient} from "../platform_persistence_postgres_tenant.js";
import {platformSystemTenantScope,type ResolvedPlatformTenantScope} from "../../../../platform/tenancy/platform_tenant_scope.js";
import {serializedPostgresJsonbValue} from "../platform_persistence_postgres_jsonb_batches.js";
import {writeBatchTransactionGuardStatements} from "../platform_persistence_postgres_model.js";

/** One mutable row per tenant/project/application/actor; updating stages never creates resource versions. */
export class PostgresFreeApplicationAnalysisPersistence implements PlatformFreeApplicationAnalysisPersistence {
  constructor(private readonly pool:pg.Pool,private readonly ready:()=>Promise<void>){}
  async readQueue(namespace:string,scope:FreeApplicationJobScope):Promise<FreeApplicationAnalysisQueue|null>{
    await this.ready();
    const rows=await queryPostgresTenant<{jobs:FreeApplicationJob[]}>(this.pool,scope,
      `select jobs from platform_free_application_analysis_queues
       where organization_id=$1 and space_id=$2 and namespace=$3 and project_id=$4 and application_resource_id=$5 and actor=$6`,
      [scope.organizationId,scope.spaceId,namespace,scope.projectId,scope.applicationResourceId,scope.actor]);
    return rows.rows[0] ? {scope:{...scope},jobs:rows.rows[0].jobs} : null;
  }
  async saveQueue(namespace:string,queue:FreeApplicationAnalysisQueue):Promise<void>{
    await this.ready();
    const {scope,jobs}=queue;
    if(jobs.length>48||jobs.filter(job=>job.status==="queued"||job.status==="running").length>8){
      throw new Error("analysis queue exceeds its bounded metadata allowance");
    }
    const encoded=serializedPostgresJsonbValue(jobs,{maxBytes:120*1024,valueLabel:"application analysis queue"});
    await withPostgresTenantClient(this.pool,scope,async(client)=>{
      await client.query("begin");
      try{
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        const system=await setPostgresTenantContext(client,platformSystemTenantScope());
        // A tiny server-owned registry contains tenant IDs only, so restart recovery never bypasses tenant RLS.
        await client.query(`insert into platform_free_application_analysis_tenants
          (organization_id,space_id,namespace,tenant_organization_id,tenant_space_id) values ($1,$2,$3,$4,$5)
          on conflict do nothing`,[system.organizationId,system.spaceId,namespace,scope.organizationId,scope.spaceId]);
        await setPostgresTenantContext(client,scope);
        await client.query(
      `insert into platform_free_application_analysis_queues
         (organization_id,space_id,namespace,project_id,application_resource_id,actor,jobs,updated_at)
       values ($1,$2,$3,$4,$5,$6,$7::jsonb,now())
       on conflict (organization_id,space_id,namespace,project_id,application_resource_id,actor)
       do update set jobs=excluded.jobs,updated_at=excluded.updated_at`,
      [scope.organizationId,scope.spaceId,namespace,scope.projectId,scope.applicationResourceId,scope.actor,encoded.json]);
        await client.query("commit");
      }catch(error){await client.query("rollback");throw error;}
    });
  }
  async listTenantScopes(namespace:string):Promise<ResolvedPlatformTenantScope[]>{
    await this.ready();const system=platformSystemTenantScope();
    const rows=await queryPostgresTenant<{organizationId:string;spaceId:string}>(this.pool,system,
      `select tenant_organization_id as "organizationId",tenant_space_id as "spaceId" from platform_free_application_analysis_tenants
       where organization_id=$1 and space_id=$2 and namespace=$3 order by tenant_organization_id,tenant_space_id limit 1000`,
      [system.organizationId,system.spaceId,namespace]);
    return rows.rows;
  }
  async listPendingScopes(namespace:string,tenant:ResolvedPlatformTenantScope):Promise<FreeApplicationJobScope[]>{
    await this.ready();
    const rows=await queryPostgresTenant<{projectId:string;applicationResourceId:string;actor:string}>(this.pool,tenant,
      `select project_id as "projectId",application_resource_id as "applicationResourceId",actor from platform_free_application_analysis_queues
       where organization_id=$1 and space_id=$2 and namespace=$3 and jobs @? '$[*] ? (@.status == "queued" || @.status == "running")'
       order by updated_at,project_id,application_resource_id,actor limit 100`,[tenant.organizationId,tenant.spaceId,namespace]);
    return rows.rows.map(scope=>({...tenant,...scope}));
  }
}
