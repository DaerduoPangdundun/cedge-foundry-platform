import type pg from "pg";
import {APPLICATION_RESULT_SHARE_LIMITS,ApplicationResultShareLimitError,assertApplicationResultShareLease,assertApplicationResultShareScope,
  type ApplicationResultShareLease,type ApplicationResultShareScope,type PlatformApplicationResultSharePersistence} from "../../platform_application_result_share_persistence.js";
import type {ResolvedPlatformTenantScope} from "../../../../platform/tenancy/platform_tenant_scope.js";
import {queryPostgresTenant,withPostgresTenantClient} from "../platform_persistence_postgres_tenant.js";
import {serializedPostgresJsonbValue} from "../platform_persistence_postgres_jsonb_batches.js";
import {writeBatchTransactionGuardStatements} from "../platform_persistence_postgres_model.js";

type Row={organization_id:string;space_id:string;namespace:string;share_id:string;project_id:string;application_resource_id:string;actor:string;
  capability:string;reference:Record<string,unknown>;authority:Record<string,unknown>;reference_resource_id:string;source_resource_id:string|null;
  title:string;created_at:Date|string;expires_at:Date|string;token_sha256:string;password_hash:string|null;revoked_at:Date|string|null};
const fromRow=(row:Row):ApplicationResultShareLease=>({schemaVersion:1,shareId:row.share_id,scope:{organizationId:row.organization_id,spaceId:row.space_id,projectId:row.project_id,applicationResourceId:row.application_resource_id,actor:row.actor},
  capability:row.capability,reference:row.reference,authority:row.authority,referenceResourceId:row.reference_resource_id,...(row.source_resource_id?{sourceResourceId:row.source_resource_id}:{}),
  title:row.title,createdAt:new Date(row.created_at).toISOString(),expiresAt:new Date(row.expires_at).toISOString(),tokenSha256:row.token_sha256,
  ...(row.password_hash?{passwordHash:row.password_hash}:{}),...(row.revoked_at?{revokedAt:new Date(row.revoked_at).toISOString()}: {})});
const fields=(namespace:string,scope:ApplicationResultShareScope)=>[scope.organizationId,scope.spaceId,namespace,scope.projectId,scope.applicationResourceId,scope.actor];
const ownerWhere="organization_id=$1 and space_id=$2 and namespace=$3 and project_id=$4 and application_resource_id=$5 and actor=$6";

export class PostgresApplicationResultSharePersistence implements PlatformApplicationResultSharePersistence {
  constructor(private readonly pool:pg.Pool,private readonly ready:()=>Promise<void>){}
  async createLease(namespace:string,lease:ApplicationResultShareLease):Promise<void>{assertApplicationResultShareLease(namespace,lease);await this.ready();
    const reference=serializedPostgresJsonbValue(lease.reference,{maxBytes:APPLICATION_RESULT_SHARE_LIMITS.referenceBytes,valueLabel:"application share reference"});
    const authority=serializedPostgresJsonbValue(lease.authority,{maxBytes:APPLICATION_RESULT_SHARE_LIMITS.authorityBytes,valueLabel:"application share authority"});
    await withPostgresTenantClient(this.pool,lease.scope,async client=>{
      await client.query("begin");try{
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        const params=fields(namespace,lease.scope);
        const lock=serializedPostgresJsonbValue(["application-result-share-owner",...params],{maxBytes:4096,valueLabel:"application share lock identity"});
        await client.query("select pg_advisory_xact_lock(hashtextextended($1,0))",[lock.json]);
        await client.query(`delete from platform_application_result_shares where ${ownerWhere} and (revoked_at is not null or expires_at<=$7::timestamptz)`,[...params,lease.createdAt]);
        const count=await client.query<{count:string}>(`select count(*)::text as count from platform_application_result_shares where ${ownerWhere}`,params);
        if(Number(count.rows[0]?.count??"0")>=APPLICATION_RESULT_SHARE_LIMITS.ownerLeases)throw new ApplicationResultShareLimitError();
        await client.query(`insert into platform_application_result_shares (organization_id,space_id,namespace,project_id,application_resource_id,actor,
          share_id,capability,reference,authority,reference_resource_id,source_resource_id,title,created_at,expires_at,token_sha256,password_hash)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13,$14::timestamptz,$15::timestamptz,$16,$17)`,
          [...params,lease.shareId,lease.capability,reference.json,authority.json,lease.referenceResourceId,lease.sourceResourceId??null,lease.title,lease.createdAt,lease.expiresAt,lease.tokenSha256,lease.passwordHash??null]);
        await client.query("commit");
      }catch(error){await client.query("rollback");throw error;}
    });
  }
  async getLease(namespace:string,tenant:ResolvedPlatformTenantScope,shareId:string):Promise<ApplicationResultShareLease|null>{await this.ready();
    const result=await queryPostgresTenant<Row>(this.pool,tenant,"select * from platform_application_result_shares where organization_id=$1 and space_id=$2 and namespace=$3 and share_id=$4",[tenant.organizationId,tenant.spaceId,namespace,shareId]);
    return result.rows[0]?fromRow(result.rows[0]):null;
  }
  async listLeases(namespace:string,scope:ApplicationResultShareScope):Promise<ApplicationResultShareLease[]>{assertApplicationResultShareScope(namespace,scope);await this.ready();
    const result=await queryPostgresTenant<Row>(this.pool,scope,`select * from platform_application_result_shares where ${ownerWhere} order by created_at desc,share_id desc limit ${APPLICATION_RESULT_SHARE_LIMITS.ownerLeases}`,fields(namespace,scope));return result.rows.map(fromRow);
  }
  async revokeLease(namespace:string,scope:ApplicationResultShareScope,shareId:string,at:string):Promise<boolean>{assertApplicationResultShareScope(namespace,scope);await this.ready();
    const result=await queryPostgresTenant(this.pool,scope,`update platform_application_result_shares set revoked_at=coalesce(revoked_at,$8::timestamptz) where ${ownerWhere} and share_id=$7 returning share_id`,[...fields(namespace,scope),shareId,at]);return Boolean(result.rows.length);
  }
}
