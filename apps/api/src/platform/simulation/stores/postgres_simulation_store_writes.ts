import pg from "pg";
import type {
  SimulationActionIntent,
  SimulationEvent,
  SimulationMetric,
  SimulationObjectState
} from "#shared/simulation";
import type { SimulationTickCommit } from "./simulation_store.js";

export async function insertPostgresSimulationTick(
  client: pg.PoolClient,
  organizationId: string,
  spaceId: string,
  commit: SimulationTickCommit
): Promise<void> {
  const tick = commit.tick;
  await client.query(
    `insert into platform_simulation_ticks
      (organization_id, space_id, run_id, tick_index, tick_id, sim_time, status, payload,
       started_at, completed_at, duration_ms)
     values ($1, $2, $3, $4, $5, $6::timestamptz, $7, $8::jsonb, $9::timestamptz,
             $10::timestamptz, $11)`,
    [
      organizationId,
      spaceId,
      tick.runId,
      tick.tickIndex,
      tick.tickId,
      tick.simTime,
      tick.status,
      JSON.stringify(tick),
      tick.startedAt,
      tick.completedAt,
      tick.durationMs
    ]
  );
}

export async function insertPostgresSimulationIntents(
  client: pg.PoolClient,
  organizationId: string,
  spaceId: string,
  intents: SimulationActionIntent[]
): Promise<void> {
  if (!intents.length) return;
  await client.query(
    `insert into platform_simulation_action_intents
      (organization_id, space_id, run_id, intent_id, tick_index, actor_type, actor_id,
       action_type_id, target_object_set_id, target_object_ids, payload, created_at)
     select $1, $2, rows.run_id, rows.intent_id, rows.tick_index, rows.actor_type, rows.actor_id,
            rows.action_type_id, rows.target_object_set_id, rows.target_object_ids,
            rows.payload, rows.created_at::timestamptz
     from jsonb_to_recordset($3::jsonb) as rows(
       run_id text,
       intent_id text,
       tick_index integer,
       actor_type text,
       actor_id text,
       action_type_id text,
       target_object_set_id text,
       target_object_ids jsonb,
       payload jsonb,
       created_at text
     )`,
    [organizationId, spaceId, JSON.stringify(intents.map(intentRow))]
  );
}

export async function insertPostgresSimulationEvents(
  client: pg.PoolClient,
  organizationId: string,
  spaceId: string,
  events: SimulationEvent[]
): Promise<void> {
  if (!events.length) return;
  await client.query(
    `insert into platform_simulation_events
      (organization_id, space_id, run_id, event_id, tick_id, tick_index, event_index,
       event_type, subject_object_type_id, subject_object_id, payload, created_at)
     select $1, $2, rows.run_id, rows.event_id, rows.tick_id, rows.tick_index, rows.event_index,
            rows.event_type, rows.subject_object_type_id, rows.subject_object_id,
            rows.payload, rows.created_at::timestamptz
     from jsonb_to_recordset($3::jsonb) as rows(
       run_id text,
       event_id text,
       tick_id text,
       tick_index integer,
       event_index integer,
       event_type text,
       subject_object_type_id text,
       subject_object_id text,
       payload jsonb,
       created_at text
     )`,
    [organizationId, spaceId, JSON.stringify(events.map(eventRow))]
  );
}

export async function insertPostgresSimulationMetrics(
  client: pg.PoolClient,
  organizationId: string,
  spaceId: string,
  metrics: SimulationMetric[]
): Promise<void> {
  if (!metrics.length) return;
  await client.query(
    `insert into platform_simulation_metrics
      (organization_id, space_id, run_id, metric_id, tick_id, tick_index, sim_time,
       scope_type, scope_id, metric_key, metric_value, unit, dimensions, payload, created_at)
     select $1, $2, rows.run_id, rows.metric_id, rows.tick_id, rows.tick_index,
            rows.sim_time::timestamptz, rows.scope_type, rows.scope_id, rows.metric_key,
            rows.metric_value, rows.unit, rows.dimensions, rows.payload, rows.created_at::timestamptz
     from jsonb_to_recordset($3::jsonb) as rows(
       run_id text,
       metric_id text,
       tick_id text,
       tick_index integer,
       sim_time text,
       scope_type text,
       scope_id text,
       metric_key text,
       metric_value double precision,
       unit text,
       dimensions jsonb,
       payload jsonb,
       created_at text
     )`,
    [organizationId, spaceId, JSON.stringify(metrics.map(metricRow))]
  );
}

export async function upsertPostgresSimulationStates(
  client: pg.PoolClient,
  organizationId: string,
  spaceId: string,
  states: SimulationObjectState[]
): Promise<void> {
  if (!states.length) return;
  // PostgreSQL cannot update the same target row twice in one upsert. The last patch owns the state.
  const latest = new Map<string, SimulationObjectState>();
  for (const state of states) latest.set(JSON.stringify([state.runId, state.objectTypeId, state.objectId]), state);
  await client.query(
    `insert into platform_simulation_object_states
      (organization_id, space_id, run_id, object_type_id, object_id, tick_index,
       state, derived_metrics, payload, updated_at)
     select $1, $2, rows.run_id, rows.object_type_id, rows.object_id, rows.tick_index,
            rows.state, rows.derived_metrics, rows.payload, rows.updated_at::timestamptz
     from jsonb_to_recordset($3::jsonb) as rows(
       run_id text,
       object_type_id text,
       object_id text,
       tick_index integer,
       state jsonb,
       derived_metrics jsonb,
       payload jsonb,
       updated_at text
     )
     on conflict (organization_id, space_id, run_id, object_type_id, object_id)
     do update set tick_index = excluded.tick_index,
                   state = excluded.state,
                   derived_metrics = excluded.derived_metrics,
                   payload = excluded.payload,
                   updated_at = excluded.updated_at`,
    [organizationId, spaceId, JSON.stringify(Array.from(latest.values(), stateRow))]
  );
}

function intentRow(intent: SimulationActionIntent): Record<string, unknown> {
  return {
    run_id: intent.runId,
    intent_id: intent.intentId,
    tick_index: intent.tickIndex,
    actor_type: intent.actorType,
    actor_id: intent.actorId ?? null,
    action_type_id: intent.actionTypeId,
    target_object_set_id: intent.targetObjectSetId ?? null,
    target_object_ids: intent.targetObjectIds,
    payload: intent,
    created_at: intent.createdAt
  };
}

function eventRow(event: SimulationEvent): Record<string, unknown> {
  return {
    run_id: event.runId,
    event_id: event.eventId,
    tick_id: event.tickId,
    tick_index: event.tickIndex,
    event_index: event.eventIndex,
    event_type: event.eventType,
    subject_object_type_id: event.subjectObjectTypeId ?? null,
    subject_object_id: event.subjectObjectId ?? null,
    payload: event,
    created_at: event.createdAt
  };
}

function metricRow(metric: SimulationMetric): Record<string, unknown> {
  return {
    run_id: metric.runId,
    metric_id: metric.metricId,
    tick_id: metric.tickId,
    tick_index: metric.tickIndex,
    sim_time: metric.simTime,
    scope_type: metric.scopeType,
    scope_id: metric.scopeId ?? null,
    metric_key: metric.metricKey,
    metric_value: metric.metricValue,
    unit: metric.unit ?? null,
    dimensions: metric.dimensions,
    payload: metric,
    created_at: metric.createdAt
  };
}

function stateRow(state: SimulationObjectState): Record<string, unknown> {
  return {
    run_id: state.runId,
    object_type_id: state.objectTypeId,
    object_id: state.objectId,
    tick_index: state.tickIndex,
    state: state.state,
    derived_metrics: state.derivedMetrics,
    payload: state,
    updated_at: state.updatedAt
  };
}
