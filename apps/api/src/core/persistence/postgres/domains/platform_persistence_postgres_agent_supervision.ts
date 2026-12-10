import type pg from "pg";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import { AGENT_GOAL_PERSISTENCE_LIMITS as LIMITS, type AgentGoalScope } from "#shared/agents";
import type { AgentGoalAdmission, AgentGoalChangeOptions, AgentGoalListScope, AgentGoalRepository, AgentGoalState } from "../../../../platform/agent-supervision/platform_agent_supervision_storage.js";
import { activeGoalAssignment, goalAdmissionAccepted, goalAdmissionCounts, goalScopeMatches, mutateGoalState, validateGoalAdmission } from "../../../../platform/agent-supervision/platform_agent_supervision_storage.js";
import { AgentGoalPersistenceError, goalCreateDigest, goalIdentifier, goalScopeTuple, goalTupleKey, normalizeGoalState, validateGoalScope, validateGoalState } from "../../../../platform/agent-supervision/platform_agent_supervision_storage.js";
import { appendGoalChild, goalChildRecords } from "../../../../platform/agent-supervision/platform_agent_supervision_storage.js";
import { serializedPostgresJsonbBatches, serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";

const COMPLETE_SCOPE = "organization_id=$1 and space_id=$2 and namespace=$3 and project_id=$4 and resource_id=$5 and agent_id=$6 and actor=$7";
const GOAL_SCOPE = COMPLETE_SCOPE + " and goal_id=$8";
const MAX_CHILDREN = LIMITS.tickets + LIMITS.inputs + LIMITS.assignments + LIMITS.events + LIMITS.effects;
const scopeParams = (namespace: string, scope: AgentGoalScope, id?: string): unknown[] => [scope.organizationId, scope.spaceId, namespace, scope.projectId, scope.resourceId, scope.agentId, scope.actor, ...(id ? [id] : [])];

/** Goal row locks fence synchronous decisions. Launches and other effects run only after this transaction commits. */
export class PostgresAgentGoalRepository implements AgentGoalRepository {
  constructor(private readonly pool: pg.Pool, private readonly ready: () => Promise<void>) { }

  private async transaction<T>(namespace: string, scope: AgentGoalListScope, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    validateGoalScope(namespace, scope, false);
    await this.ready();
    const client = await this.pool.connect();
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await client.query("select set_config('foundry.organization_id',$1,true),set_config('foundry.space_id',$2,true)", [scope.organizationId, scope.spaceId]);
      const result = await fn(client);
      await client.query("commit");
      return result;
    } catch (error) {
      try { await client.query("rollback"); } catch { /* Preserve the original transaction error. */ }
      throw error;
    } finally { client.release(); }
  }

  private async assertChildBudget(client: pg.PoolClient, params: unknown[], rootBytes: number): Promise<void> {
    const result = await client.query(`select count(*)::int as count,coalesce(sum(octet_length(payload::text)),0)::bigint as bytes from platform_agent_goal_records where ${GOAL_SCOPE}`, params);
    const count = Number(result.rows[0]?.count ?? 0), bytes = Number(result.rows[0]?.bytes ?? 0);
    const kinds = await client.query(`select kind,count(*)::int as count from platform_agent_goal_records where ${GOAL_SCOPE} group by kind`, params);
    const kindLimits: Record<string, number> = { ticket: LIMITS.tickets, input: LIMITS.inputs, assignment: LIMITS.assignments, event: LIMITS.events, effect: LIMITS.effects };
    if (kinds.rows.some(r => !(r.kind in kindLimits) || r.count > kindLimits[r.kind])) throw new AgentGoalPersistenceError("Stored Goal lifetime record limit exceeded", 413);
    if (count > MAX_CHILDREN || bytes + rootBytes > LIMITS.aggregateBytes) throw new AgentGoalPersistenceError("Stored Goal aggregate exceeds its read budget", 413);
  }
  async readByIdentity(namespace:string,scope:Pick<AgentGoalScope,"organizationId"|"spaceId"|"projectId"|"actor">,id:string):Promise<AgentGoalState|null>{
    validateGoalScope(namespace,scope,false);goalIdentifier(scope.projectId,"project id");goalIdentifier(scope.actor,"actor");goalIdentifier(id,"id",256);
    return this.transaction(namespace,scope,async client=>{
      const row=(await client.query("select resource_id,agent_id from platform_agent_goals where organization_id=$1 and space_id=$2 and namespace=$3 and project_id=$4 and actor=$5 and goal_id=$6",
        [scope.organizationId,scope.spaceId,namespace,scope.projectId,scope.actor,id])).rows[0];
      return row?this.load(client,namespace,{...scope,resourceId:row.resource_id,agentId:row.agent_id},id):null;
    });
  }

  private async load(client: pg.PoolClient, namespace: string, scope: AgentGoalScope, id: string, lock = false): Promise<AgentGoalState | null> {
    const params = scopeParams(namespace, scope, id);
    const root = await client.query(`select goal,authority,version,octet_length(goal::text) as goal_bytes,octet_length(authority::text) as authority_bytes from platform_agent_goals where ${GOAL_SCOPE}${lock ? " for update" : " for share"}`, params);
    const row = root.rows[0];
    if (!row) return null;
    if (Number(row.goal_bytes) > LIMITS.goalBytes || Number(row.authority_bytes) > LIMITS.authorityBytes) throw new AgentGoalPersistenceError("Stored Goal root exceeds its read budget", 413);
    if (!goalScopeMatches(row.goal, scope) || Number(row.version) !== row.goal.version) throw new AgentGoalPersistenceError("Stored Goal scope or version is inconsistent", 500);
    await this.assertChildBudget(client, params, Number(row.goal_bytes) + Number(row.authority_bytes));
    const state: AgentGoalState = { goal: row.goal, authority: row.authority, tickets: [], inputs: [], assignments: [], events: [], effects: [] };
    const rows = await client.query(`select kind,payload from platform_agent_goal_records where ${GOAL_SCOPE} and active order by kind,record_id limit ${MAX_CHILDREN + 1}`, params);
    if (rows.rows.length > MAX_CHILDREN) throw new AgentGoalPersistenceError("Stored Goal has excessive children", 413);
    for (const child of rows.rows) appendGoalChild(state, child.kind, child.payload);
    state.inputs.sort((a, b) => a.seq - b.seq); state.events.sort((a, b) => a.seq - b.seq);
    validateGoalState(state);
    return state;
  }

  private async children(client: pg.PoolClient, namespace: string, state: AgentGoalState): Promise<void> {
    const params = scopeParams(namespace, state.goal, state.goal.goalId);
    const keys: Array<{ kind: string; record_id: string }> = [];
    for (const batch of serializedPostgresJsonbBatches(goalChildRecords(state), record => {
      keys.push({ kind: record.kind, record_id: record.recordId });
      const p = record.payload;
      return {        
kind: record.kind, record_id: record.recordId, payload: p, child_status: "status" in p ? p.status : null,
        generation: "generation" in p ? p.generation : null, lease_token: "leaseToken" in p ? p.leaseToken ?? null : null,
        lease_until: "leaseUntil" in p ? p.leaseUntil ?? null : null, model_key: "modelKey" in p ? p.modelKey ?? null : null,
        usage_state: "usageState" in p ? p.usageState ?? null : null      
};
    }, { maxRows: 100, maxBytes: 2_097_152 })) {
      const written = await client.query(`insert into platform_agent_goal_records
        (organization_id,space_id,namespace,project_id,resource_id,agent_id,actor,goal_id,kind,record_id,payload,active,aggregate_version,child_status,generation,lease_token,lease_until,model_key,usage_state)
        select $1,$2,$3,$4,$5,$6,$7,$8,r.kind,r.record_id,r.payload,true,$10,r.child_status,r.generation,r.lease_token,r.lease_until,r.model_key,r.usage_state
        from jsonb_to_recordset($9::jsonb) as r(kind text,record_id text,payload jsonb,child_status text,generation bigint,lease_token text,lease_until timestamptz,model_key text,usage_state text)
        on conflict(organization_id,space_id,namespace,goal_id,kind,record_id) do update set
          payload=excluded.payload,active=true,aggregate_version=excluded.aggregate_version,child_status=excluded.child_status,generation=excluded.generation,
          lease_token=excluded.lease_token,lease_until=excluded.lease_until,model_key=excluded.model_key,usage_state=excluded.usage_state
        where platform_agent_goal_records.active or platform_agent_goal_records.payload=excluded.payload
        returning record_id`, [...params, batch.json, state.goal.version]);
      if (written.rowCount !== batch.rowCount) throw new AgentGoalPersistenceError("Retired Goal record identity cannot be reused for different content", 409);
    }
    const keyJson = serializedPostgresJsonbValue(keys, { maxBytes: LIMITS.aggregateBytes, valueLabel: "Goal active child keys" }).json;
    await client.query(`update platform_agent_goal_records set active=false,aggregate_version=$9 where ${GOAL_SCOPE} and active
      and not exists(select 1 from jsonb_to_recordset($10::jsonb) as k(kind text,record_id text) where k.kind=platform_agent_goal_records.kind and k.record_id=platform_agent_goal_records.record_id)`, [...params, state.goal.version, keyJson]);
    const rootBytes = (await client.query(`select octet_length(goal::text)+octet_length(authority::text) as bytes from platform_agent_goals where ${GOAL_SCOPE}`, params)).rows[0]?.bytes ?? 0;
    await this.assertChildBudget(client, params, Number(rootBytes));
  }

  async create(namespace: string, input: AgentGoalState, requestId: string): Promise<AgentGoalState> {
    validateGoalScope(namespace, input.goal); goalIdentifier(requestId, "request id", 256);
    const state = normalizeGoalState(input); validateGoalState(state);
    if (state.assignments.some(activeGoalAssignment)) throw new AgentGoalPersistenceError("New Goal cannot contain running assignments", 400);
    const digest = goalCreateDigest(state), g = state.goal;
    return this.transaction(namespace, g, async client => {
      const scope = scopeParams(namespace, g);
      await client.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [goalTupleKey([...goalScopeTuple(namespace, g), g.conversationId])]);
      const old = await client.query(`select goal_id,request_digest from platform_agent_goals where ${COMPLETE_SCOPE} and conversation_id=$8 and request_id=$9`, [...scope, g.conversationId, requestId]);
      if (old.rows[0]) {
        if (!old.rows[0].request_digest) throw new AgentGoalPersistenceError("Legacy Goal request has no complete idempotency digest; read the existing Goal", 409);
        if (old.rows[0].request_digest !== digest) throw new AgentGoalPersistenceError("Goal idempotency key has different input or configuration", 409);
        return (await this.load(client, namespace, g, old.rows[0].goal_id))!;
      }
      const goalJson = serializedPostgresJsonbValue(g, { maxBytes: LIMITS.goalBytes, valueLabel: "Goal root" }).json;
      const authorityJson = serializedPostgresJsonbValue(state.authority, { maxBytes: LIMITS.authorityBytes, valueLabel: "Goal authority" }).json;
      try {
        await client.query(`insert into platform_agent_goals(organization_id,space_id,namespace,project_id,resource_id,agent_id,actor,conversation_id,goal_id,request_id,status,version,goal,authority,updated_at,request_digest)
          values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb,$15,$16)`, [...scope, g.conversationId, g.goalId, requestId, g.status, g.version, goalJson, authorityJson, g.updatedAt, digest]);
      } catch (error) {
        if ((error as { code?: string }).code === "23505") throw new AgentGoalPersistenceError("An unfinished Goal or request identity already exists for this conversation", 409);
        throw error;
      }
      await this.children(client, namespace, state);
      return structuredClone(state);
    });
  }

  async read(namespace: string, scope: AgentGoalScope, id: string): Promise<AgentGoalState | null> {
    validateGoalScope(namespace, scope); goalIdentifier(id, "id", 256);
    return this.transaction(namespace, scope, client => this.load(client, namespace, scope, id));
  }

  async list(namespace: string, scope: AgentGoalListScope, conversationId?: string): Promise<AgentGoalState[]> {
    validateGoalScope(namespace, scope, false); if (conversationId !== undefined) goalIdentifier(conversationId, "conversation id", 256);
    return this.transaction(namespace, scope, async client => {
      const params: unknown[] = [scope.organizationId, scope.spaceId, namespace], clauses = ["organization_id=$1", "space_id=$2", "namespace=$3"];
      for (const [field, column] of [["projectId", "project_id"], ["resourceId", "resource_id"], ["agentId", "agent_id"], ["actor", "actor"]] as const) if (scope[field] !== undefined) { params.push(scope[field]); clauses.push(`${column}=$${params.length}`); }
      if (conversationId !== undefined) { params.push(conversationId); clauses.push(`conversation_id=$${params.length}`); } else clauses.push(`(status in ('active','reviewing','pausing','stopping') or exists(select 1 from platform_agent_goal_records r where r.organization_id=platform_agent_goals.organization_id and r.space_id=platform_agent_goals.space_id and r.namespace=platform_agent_goals.namespace and r.goal_id=platform_agent_goals.goal_id and r.active and
        ((r.kind='assignment' and (r.child_status in ('running','launching') or r.usage_state='unknown')) or (r.kind='effect' and r.child_status in ('pending','running')))))`);
      const rows = await client.query(`select goal_id,project_id,resource_id,agent_id,actor from platform_agent_goals where ${clauses.join(" and ")} order by updated_at,goal_id limit 100`, params);
      const result: AgentGoalState[] = [];
      for (const row of rows.rows) {
        const complete: AgentGoalScope = { organizationId: scope.organizationId, spaceId: scope.spaceId, projectId: row.project_id, resourceId: row.resource_id, agentId: row.agent_id, actor: row.actor };
        const state = await this.load(client, namespace, complete, row.goal_id); if (state) result.push(state);
      }
      return result;
    });
  }

  private async lockAdmission(client: pg.PoolClient, namespace: string, scope: AgentGoalScope, admission: AgentGoalAdmission): Promise<void> {
    validateGoalAdmission(admission);
    for (const key of [[namespace, scope.organizationId, scope.spaceId, "tenant"], [namespace, scope.organizationId, scope.spaceId, "project", scope.projectId], [namespace, scope.organizationId, scope.spaceId, "model", admission.modelKey]]) {
      await client.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [goalTupleKey(key)]);
    }
  }

  async change<T>(namespace: string, scope: AgentGoalScope, id: string, fn: (state: AgentGoalState) => T, options: AgentGoalChangeOptions = {}): Promise<T> {
    validateGoalScope(namespace, scope); goalIdentifier(id, "id", 256);
    return this.transaction(namespace, scope, async client => {
      if (options.admission) await this.lockAdmission(client, namespace, scope, options.admission);
      const previous = await this.load(client, namespace, scope, id, true);
      if (!previous) throw new AgentGoalPersistenceError("Goal not found", 404);
      const changed = mutateGoalState(previous, fn, options);
      if (options.admission) {
        const admission = options.admission;
        for (const a of changed.state.assignments) if (activeGoalAssignment(a) && !a.modelKey) a.modelKey = admission.modelKey;
        const counted = await client.query(`select count(*)::int as tenant_count,count(*) filter(where project_id=$5)::int as project_count,
          count(*) filter(where model_key is null or model_key=$6)::int as model_count from platform_agent_goal_records
          where organization_id=$1 and space_id=$2 and namespace=$3 and goal_id<>$4 and active and kind='assignment' and child_status in ('launching','running')`, [scope.organizationId, scope.spaceId, namespace, id, scope.projectId, admission.modelKey]);
        const own = goalAdmissionCounts(changed.state, scope, admission), counts = counted.rows[0];
        if (!goalAdmissionAccepted({ tenant: own.tenant + counts.tenant_count, project: own.project + counts.project_count, model: own.model + counts.model_count }, admission)) return undefined as T;
        validateGoalState(changed.state);
      }
      const g = changed.state.goal, params = scopeParams(namespace, scope, id);
      const goalJson = serializedPostgresJsonbValue(g, { maxBytes: LIMITS.goalBytes, valueLabel: "Goal root" }).json;
      const authorityJson = serializedPostgresJsonbValue(changed.state.authority, { maxBytes: LIMITS.authorityBytes, valueLabel: "Goal authority" }).json;
      const updated = await client.query(`update platform_agent_goals set goal=$9::jsonb,authority=$10::jsonb,status=$11,version=$12,updated_at=$13 where ${GOAL_SCOPE} and version=$14 returning goal_id`, [...params, goalJson, authorityJson, g.status, g.version, g.updatedAt, previous.goal.version]);
      if (updated.rowCount !== 1) throw new AgentGoalPersistenceError("Goal version changed", 409);
      await this.children(client, namespace, changed.state);
      return changed.result;
    });
  }
}
