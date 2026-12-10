import type pg from "pg";
import type { AgentGoalScope, AgentSituationControl } from "#shared/agents";
import type { AgentSituationRepository, SituationCaseState, SituationEvidenceState, SituationListScope, SituationMonitorState, SituationUnit } from "../../../../platform/agent-supervision/platform_agent_supervision_storage.js";
import { mutateSituationUnit, situationCreateDigest, validateSituationCase, validateSituationMonitor } from "../../../../platform/agent-supervision/platform_agent_supervision_storage.js";
import { situationLimit, situationPageCursor, validateSituationKey } from "../../../../platform/agent-supervision/platform_agent_supervision_storage.js";
import { validateGoalScope, goalIdentifier } from "../../../../platform/agent-supervision/platform_agent_supervision_storage.js";
import { PlatformAgentError } from "../../../../platform/agents/models/platform_agent_model.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";

const COMPLETE = "organization_id=$1 and space_id=$2 and namespace=$3 and project_id=$4 and resource_id=$5 and agent_id=$6 and actor=$7";
const MONITOR = COMPLETE+" and monitor_id=$8";
const params = (ns:string,s:AgentGoalScope,id:string) => [s.organizationId,s.spaceId,ns,s.projectId,s.resourceId,s.agentId,s.actor,id];
const json = (value:unknown,maxBytes:number) => serializedPostgresJsonbValue(value,{maxBytes,valueLabel:"Agent situation state"}).json;

export class PostgresAgentSituationRepository implements AgentSituationRepository {
  constructor(private readonly pool:pg.Pool,private readonly ready:()=>Promise<void>) {}
  async supportsBusinessResolution(){
    await this.ready();const result=await this.pool.query("select 1 from pg_constraint c where c.conrelid=to_regclass('platform_agent_situation_cases') and c.conname='platform_agent_situation_business_resolution_v1' and c.contype='c' and c.convalidated and exists(select 1 from pg_trigger t where t.tgrelid=c.conrelid and t.tgname='platform_agent_situation_resolution_guard' and t.tgenabled in ('O','A'))");
    return result.rowCount===1;
  }
  private async transaction<T>(scope:SituationListScope,work:(client:pg.PoolClient)=>Promise<T>):Promise<T> {
    await this.ready(); const client = await this.pool.connect();
    try { await client.query("begin"); for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await client.query("select set_config('foundry.organization_id',$1,true),set_config('foundry.space_id',$2,true)",[scope.organizationId,scope.spaceId]);
      const result = await work(client); await client.query("commit"); return result;
    } catch(error) { try {await client.query("rollback");} catch {} throw error; } finally {client.release();}
  }
  private async load(client:pg.PoolClient,ns:string,scope:AgentGoalScope,id:string,lock=false) {
    const row = (await client.query(`select monitor,authority,cursor from platform_agent_situation_monitors where ${MONITOR}${lock?" for update":""}`,params(ns,scope,id))).rows[0];
    if (!row) return null;
    const state:SituationMonitorState = {monitor:row.monitor,authority:row.authority,cursor:row.cursor}; validateSituationMonitor(state); return state;
  }
  private where(ns:string,scope:SituationListScope) {
    const values:unknown[] = [scope.organizationId,scope.spaceId,ns], clauses=["organization_id=$1","space_id=$2","namespace=$3"];
    for (const [field,column] of [["projectId","project_id"],["resourceId","resource_id"],["agentId","agent_id"],["actor","actor"]] as const) if (scope[field]!==undefined) {values.push(scope[field]);clauses.push(`${column}=$${values.length}`);}
    return {values,clauses};
  }
  async create(ns:string,state:SituationMonitorState,requestId:string) {
    validateGoalScope(ns,state.monitor); goalIdentifier(requestId,"monitor request",200); validateSituationMonitor(state);
    if (state.monitor.caseCount!==0) throw new PlatformAgentError("New monitor cannot contain case history",400);
    return this.transaction(state.monitor,async client => {
      const p=params(ns,state.monitor,state.monitor.monitorId),digest=situationCreateDigest(state);
      await client.query("select pg_advisory_xact_lock(hashtextextended($1,0))",[json([...p.slice(0,7),requestId],8192)]);
      const old = (await client.query(`select monitor_id,request_digest from platform_agent_situation_monitors where ${COMPLETE} and request_id=$8`,[...p.slice(0,7),requestId])).rows[0];
      if (old) {if(old.request_digest!==digest)throw new PlatformAgentError("Monitor request has different configuration",409);return (await this.load(client,ns,state.monitor,old.monitor_id))!;}
      const m=state.monitor;
      await client.query(`insert into platform_agent_situation_monitors
        (organization_id,space_id,namespace,project_id,resource_id,agent_id,actor,monitor_id,request_id,request_digest,status,version,revision,next_check_at,updated_at,lease_until,monitor,authority,cursor)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18::jsonb,$19::jsonb)`,
        [...p,requestId,digest,m.status,m.version,m.revision,m.nextCheckAt,m.updatedAt,state.cursor.leaseUntil??null,json(m,1048576),json(state.authority,4194304),json(state.cursor,131072)]);
      return structuredClone(state);
    });
  }
  async read(ns:string,scope:AgentGoalScope,id:string) {validateGoalScope(ns,scope);validateSituationKey(ns,scope,id);return this.transaction(scope,c=>this.load(c,ns,scope,id));}
  async list(ns:string,scope:SituationListScope,options:{dueAt?:string;limit?:number;after?:string}={}) {
    validateSituationKey(ns,scope); const cursor=situationPageCursor(options.after);
    return this.transaction(scope,async client => {
      const {values,clauses}=this.where(ns,scope);
      if(options.dueAt){values.push(options.dueAt);clauses.push(`status='active' and next_check_at<=$${values.length}::timestamptz and (lease_until is null or lease_until<=$${values.length}::timestamptz)`);}
      if(cursor){values.push(cursor[0],cursor[1]);clauses.push(`(updated_at,monitor_id)>($${values.length-1}::timestamptz,$${values.length})`);}
      values.push(situationLimit(options.limit,101));
      const rows=(await client.query(`select monitor,authority,cursor from platform_agent_situation_monitors where ${clauses.join(" and ")} order by updated_at,monitor_id limit $${values.length}`,values)).rows;
      return rows.map(row=>{const state:SituationMonitorState={monitor:row.monitor,authority:row.authority,cursor:row.cursor};validateSituationMonitor(state);return state;});
    });
  }
  async readCase(ns:string,scope:AgentGoalScope,id:string,caseId:string) {
    validateGoalScope(ns,scope);validateSituationKey(ns,scope,id);
    return this.transaction(scope,async client=>{const state=await this.load(client,ns,scope,id);if(!state)return null;
      const row=(await client.query(`select payload from platform_agent_situation_cases where ${MONITOR} and case_id=$9`,[...params(ns,scope,id),caseId])).rows[0];
      if(!row)return null;validateSituationCase(row.payload,state);return row.payload as SituationCaseState;});
  }
  async listCases(ns:string,scope:AgentGoalScope,id:string,options:{limit?:number;after?:string}={}) {
    validateGoalScope(ns,scope);validateSituationKey(ns,scope,id);const cursor=situationPageCursor(options.after);
    return this.transaction(scope,async client=>{const state=await this.load(client,ns,scope,id);if(!state)return [];
      const values:unknown[]=params(ns,scope,id);let after="";
      if(cursor){values.push(cursor[0],cursor[1]);after=` and (updated_at,case_id)>($9::timestamptz,$10)`;}
      values.push(situationLimit(options.limit,101));
      const rows=(await client.query(`select payload from platform_agent_situation_cases where ${MONITOR}${after} order by updated_at,case_id limit $${values.length}`,values)).rows;
      return rows.map(r=>{validateSituationCase(r.payload,state);return r.payload as SituationCaseState;});});
  }
  async workingCases(ns:string,scope:SituationListScope,limit?:number,dueAt?:string) {
    validateSituationKey(ns,scope);return this.transaction(scope,async client=>{const {values,clauses}=this.where(ns,scope);
      let work="(work_status in ('pending','active','canceling') or payload#>>'{assessment,state}' in ('pending','active','canceling') or payload#>>'{verification,state}' in ('pending','active','canceling') or payload#>>'{response,state}' in ('planning','preparing','prepared','verification_pending','canceling') or (payload#>>'{response,state}'='needs_human' and payload#>>'{response,attention}'='verification_pending'))";
      if(dueAt){values.push(dueAt);const p=`$${values.length}::timestamptz`;
        work="("+["investigation","assessment","verification","response"].map(kind=>`((payload#>>'{${kind},state}' in (${kind==="response"?"'planning','preparing','prepared','verification_pending','canceling'":"'pending','active','canceling'"})${kind==="response"?" or (payload#>>'{response,state}'='needs_human' and payload#>>'{response,attention}'='verification_pending')":""}) and coalesce((payload#>>'{${kind},nextAttemptAt}')::timestamptz,${p})<=${p} and coalesce((payload#>>'{${kind},leaseUntil}')::timestamptz,${p})<=${p})`).join(" or ")+")";}
      values.push(situationLimit(limit));
      const rows=(await client.query(`select payload from platform_agent_situation_cases where ${clauses.join(" and ")} and ${work} order by updated_at,case_id limit $${values.length}`,values)).rows;
      const result:SituationCaseState[]=[];
      for(const row of rows){const c=row.payload as SituationCaseState,state=await this.load(client,ns,c,c.monitorId);if(!state)throw new PlatformAgentError("Case monitor is missing",409);validateSituationCase(c,state);result.push(c);}return result;});
  }
  private async journal<T>(ns:string,scope:AgentGoalScope,id:string,kind:string,caseId?:string,after=0,limit?:number):Promise<T[]> {
    validateGoalScope(ns,scope);validateSituationKey(ns,scope,id);
    return this.transaction(scope,async client=>{const p:unknown[]=[...params(ns,scope,id),kind,caseId??null,after,situationLimit(limit)];
      return (await client.query(`select payload from platform_agent_situation_events where ${MONITOR} and kind=$9 and case_id is not distinct from $10 and seq>$11 order by seq limit $12`,p)).rows.map(r=>r.payload as T);});
  }
  evidence(ns:string,s:AgentGoalScope,id:string,caseId:string,after?:number,limit?:number){return this.journal<SituationEvidenceState>(ns,s,id,"observation",caseId,after,limit);}
  controls(ns:string,s:AgentGoalScope,id:string,caseId?:string,after?:number,limit?:number){return this.journal<AgentSituationControl>(ns,s,id,caseId?"case_control":"monitor_control",caseId,after,limit);}

  async change<T>(ns:string,scope:AgentGoalScope,id:string,caseIds:string[],fn:(unit:SituationUnit)=>T,options:{expectedVersion?:number;renewCredential?:boolean;policyChange?:boolean}={}):Promise<T> {
    validateGoalScope(ns,scope);validateSituationKey(ns,scope,id);
    if(caseIds.length>100||new Set(caseIds).size!==caseIds.length||caseIds.some(id=>!/^[a-f0-9]{64}$/.test(id)))throw new PlatformAgentError("Invalid bounded case mutation",400);
    return this.transaction(scope,async client=>{
      const before=await this.load(client,ns,scope,id,true);if(!before)throw new PlatformAgentError("Monitor not found",404);
      const p=params(ns,scope,id);
      const rows=(await client.query(`select payload from platform_agent_situation_cases where ${MONITOR} and case_id=any($9::text[])`,[...p,caseIds])).rows;
      const selected=new Map<string,SituationCaseState>(rows.map(r=>[r.payload.caseId,r.payload]));
      const changed=mutateSituationUnit(before,selected,caseIds,fn,options),state=changed.unit.state,m=state.monitor;
      const writeAuthority=options.renewCredential||options.policyChange;
      await client.query(`update platform_agent_situation_monitors set monitor=$9::jsonb,cursor=$10::jsonb,status=$11,version=$12,revision=$13,next_check_at=$14,updated_at=$15,lease_until=$16${writeAuthority?",authority=$17::jsonb":""} where ${MONITOR}`,
        [...p,json(m,1048576),json(state.cursor,131072),m.status,m.version,m.revision,m.nextCheckAt,m.updatedAt,state.cursor.leaseUntil??null,...(writeAuthority?[json(state.authority,4194304)]:[])]);
      for(const c of changed.changed){const values=[...p,c.caseId,c.status,c.version,c.revision,c.lastEvidenceSeq,c.investigation?.state??null,json(c,262144),c.updatedAt];
        const written=await client.query(`insert into platform_agent_situation_cases(organization_id,space_id,namespace,project_id,resource_id,agent_id,actor,monitor_id,case_id,status,version,revision,evidence_seq,work_status,payload,updated_at)
          values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16)
          on conflict(organization_id,space_id,namespace,monitor_id,case_id) do update set status=excluded.status,version=excluded.version,revision=excluded.revision,evidence_seq=excluded.evidence_seq,work_status=excluded.work_status,payload=excluded.payload,updated_at=excluded.updated_at
          where platform_agent_situation_cases.version=excluded.version-1 returning case_id`,values);
        if(written.rowCount!==1)throw new PlatformAgentError("Case version changed",409);
      }
      for(const e of changed.unit.evidence)await client.query(`insert into platform_agent_situation_events(organization_id,space_id,namespace,project_id,resource_id,agent_id,actor,monitor_id,case_id,event_id,kind,seq,payload)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'observation',$11,$12::jsonb)`,[...p,e.caseId,e.id,e.seq,json(e,16384)]);
      for(const c of changed.unit.controls)await client.query(`insert into platform_agent_situation_events(organization_id,space_id,namespace,project_id,resource_id,agent_id,actor,monitor_id,case_id,event_id,kind,seq,payload)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)`,[...p,c.caseId??null,c.id,c.caseId?"case_control":"monitor_control",c.revision,json(c,16384)]);
      return changed.result as T;
    });
  }
}
