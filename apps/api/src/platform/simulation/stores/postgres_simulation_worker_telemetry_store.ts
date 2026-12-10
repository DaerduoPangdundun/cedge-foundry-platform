import pg from "pg";
import type {
  SimulationProjectScope,
  SimulationWorkerFleetAlert,
  SimulationWorkerFleetAlertTransitionAction,
  SimulationWorkerFleetAlertTransitionEvent,
  SimulationWorkerFleetObservation,
  SimulationWorkerFleetTelemetryRetentionPolicy
} from "#shared/simulation";
import {
  queryPostgresTenant,
  withPostgresTenantClient
} from "../../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import type { SimulationWorkerTelemetryStore } from "./simulation_worker_store.js";

interface PayloadRow<T> extends pg.QueryResultRow {
  payload: T;
}

interface AlertStateRow extends pg.QueryResultRow {
  alert_kind: SimulationWorkerFleetAlert["kind"];
  active: boolean;
  severity: SimulationWorkerFleetAlert["severity"] | null;
  opened_at: Date | null;
  changed_at: Date;
  payload: SimulationWorkerFleetAlert;
}

interface ObservationTimeRow extends pg.QueryResultRow {
  observed_at: Date;
}

export function createPostgresSimulationWorkerTelemetryStore(options: {
  pool: pg.Pool;
  ready?: () => Promise<void>;
  scope?: SimulationProjectScope;
}): SimulationWorkerTelemetryStore {
  const ready = options.ready ?? (async () => undefined);
  const baseScope = options.scope ?? {};
  const tenantScope = (scope?: SimulationProjectScope) => platformTenantScope({ ...baseScope, ...scope });
  const projectId = (scope?: SimulationProjectScope) => requiredProjectId({ ...baseScope, ...scope });

  return {
    async recordObservation(observation, retention, scope) {
      await ready();
      const project = projectId(scope);
      if (observation.projectId !== project) {
        throw new SimulationServiceError("simulation worker observation project mismatch", 409);
      }
      return withPostgresTenantClient(options.pool, tenantScope(scope), async (client, tenant) => {
        await client.query("begin");
        try {
          await client.query(
            "select pg_advisory_xact_lock(hashtextextended($1, 0))",
            [`simulation-worker-telemetry|${tenant.organizationId}|${tenant.spaceId}|${project}`]
          );
          const replay = await client.query<PayloadRow<SimulationWorkerFleetObservation>>(
            `select payload
             from platform_simulation_worker_fleet_observations
             where organization_id = $1 and space_id = $2 and project_id = $3 and observation_id = $4`,
            [tenant.organizationId, tenant.spaceId, project, observation.observationId]
          );
          if (replay.rows[0]) {
            const replayEvents = await client.query<PayloadRow<SimulationWorkerFleetAlertTransitionEvent>>(
              `select payload
               from platform_simulation_worker_fleet_alert_events
               where organization_id = $1 and space_id = $2 and project_id = $3
                 and payload ->> 'observationId' = $4
               order by alert_kind asc`,
              [tenant.organizationId, tenant.spaceId, project, observation.observationId]
            );
            await client.query("commit");
            return {
              observation: clone(replay.rows[0].payload),
              replayed: true,
              transitions: replayEvents.rows.map((row) => clone(row.payload))
            };
          }
          const latest = await client.query<ObservationTimeRow>(
            `select observed_at
             from platform_simulation_worker_fleet_observations
             where organization_id = $1 and space_id = $2 and project_id = $3
             order by observed_at desc, observation_id desc
             limit 1`,
            [tenant.organizationId, tenant.spaceId, project]
          );
          if (latest.rows[0] && Date.parse(observation.observedAt) <= latest.rows[0].observed_at.getTime()) {
            throw new SimulationServiceError(
              "simulation worker observation time must advance beyond the latest durable observation",
              409
            );
          }
          await client.query(
            `insert into platform_simulation_worker_fleet_observations
               (organization_id, space_id, project_id, observed_at, observation_id, payload)
             values ($1, $2, $3, $4::timestamptz, $5, $6::jsonb)`,
            [tenant.organizationId, tenant.spaceId, project, observation.observedAt, observation.observationId, JSON.stringify(observation)]
          );
          const states = await client.query<AlertStateRow>(
            `select alert_kind, active, severity, opened_at, changed_at, payload
             from platform_simulation_worker_fleet_alert_states
             where organization_id = $1 and space_id = $2 and project_id = $3
             for update`,
            [tenant.organizationId, tenant.spaceId, project]
          );
          const existing = new Map(states.rows.map((row) => [row.alert_kind, row]));
          const current = new Map(observation.alerts.map((alert) => [alert.kind, alert]));
          const transitions: SimulationWorkerFleetAlertTransitionEvent[] = [];
          for (const [kind, alert] of current) {
            const prior = existing.get(kind);
            const action = transitionAction(prior, alert);
            const event = action ? transitionEvent(observation, alert, action, prior?.severity ?? undefined) : undefined;
            if (event) transitions.push(event);
            await client.query(
              `insert into platform_simulation_worker_fleet_alert_states
                 (organization_id, space_id, project_id, alert_kind, active, severity, opened_at, changed_at, resolved_at, payload)
               values ($1, $2, $3, $4, true, $5, $6::timestamptz, $7::timestamptz, null, $8::jsonb)
               on conflict (organization_id, space_id, project_id, alert_kind) do update set
                 active = true,
                 severity = excluded.severity,
                 opened_at = excluded.opened_at,
                 changed_at = excluded.changed_at,
                 resolved_at = null,
                 payload = excluded.payload`,
              [
                tenant.organizationId,
                tenant.spaceId,
                project,
                kind,
                alert.severity,
                prior?.active && prior.opened_at ? prior.opened_at.toISOString() : observation.observedAt,
                event ? observation.observedAt : prior?.changed_at.toISOString() ?? observation.observedAt,
                JSON.stringify(alert)
              ]
            );
          }
          for (const [kind, prior] of existing) {
            if (!prior.active || current.has(kind)) continue;
            const event = resolvedTransitionEvent(observation, prior.payload, prior.severity ?? undefined);
            transitions.push(event);
            await client.query(
              `update platform_simulation_worker_fleet_alert_states
               set active = false, severity = null, changed_at = $4::timestamptz,
                   resolved_at = $4::timestamptz
               where organization_id = $1 and space_id = $2 and project_id = $3 and alert_kind = $5`,
              [tenant.organizationId, tenant.spaceId, project, observation.observedAt, kind]
            );
          }
          for (const event of transitions) {
            await client.query(
              `insert into platform_simulation_worker_fleet_alert_events
                 (organization_id, space_id, project_id, occurred_at, event_id, alert_kind, action, payload)
               values ($1, $2, $3, $4::timestamptz, $5, $6, $7, $8::jsonb)`,
              [tenant.organizationId, tenant.spaceId, project, event.timestamp, event.eventId, event.alertKind, event.action, JSON.stringify(event)]
            );
          }
          await pruneTelemetry(client, tenant.organizationId, tenant.spaceId, project, observation.observedAt, retention);
          await client.query("commit");
          return {
            observation: clone(observation),
            replayed: false,
            transitions: transitions.sort((a, b) => a.alertKind.localeCompare(b.alertKind)).map(clone)
          };
        } catch (error) {
          await client.query("rollback").catch(() => undefined);
          throw error;
        }
      });
    },

    async listObservations(query, scope) {
      await ready();
      validateCursor(query.beforeObservedAt, query.beforeObservationId);
      const project = projectId(scope);
      const tenant = tenantScope(scope);
      const params: unknown[] = [tenant.organizationId, tenant.spaceId, project, query.limit + 1];
      const cursor = query.beforeObservedAt && query.beforeObservationId;
      if (cursor) params.push(query.beforeObservedAt, query.beforeObservationId);
      const result = await queryPostgresTenant<PayloadRow<SimulationWorkerFleetObservation>>(
        options.pool,
        tenantScope(scope),
        `select payload
         from platform_simulation_worker_fleet_observations
         where organization_id = $1 and space_id = $2 and project_id = $3
           ${cursor ? "and (observed_at, observation_id) < ($5::timestamptz, $6)" : ""}
         order by observed_at desc, observation_id desc
         limit $4`,
        params
      );
      const hasMore = result.rows.length > query.limit;
      const observations = result.rows.slice(0, query.limit).map((row) => clone(row.payload));
      const last = hasMore ? observations[observations.length - 1] : undefined;
      return {
        observations,
        ...(last ? { nextCursor: { observedAt: last.observedAt, observationId: last.observationId } } : {})
      };
    },

    async listAlertTransitions(query, scope) {
      await ready();
      validateCursor(query.beforeTimestamp, query.beforeEventId);
      const project = projectId(scope);
      const tenant = tenantScope(scope);
      const params: unknown[] = [tenant.organizationId, tenant.spaceId, project, query.limit + 1];
      const cursor = query.beforeTimestamp && query.beforeEventId;
      if (cursor) params.push(query.beforeTimestamp, query.beforeEventId);
      const result = await queryPostgresTenant<PayloadRow<SimulationWorkerFleetAlertTransitionEvent>>(
        options.pool,
        tenantScope(scope),
        `select payload
         from platform_simulation_worker_fleet_alert_events
         where organization_id = $1 and space_id = $2 and project_id = $3
           ${cursor ? "and (occurred_at, event_id) < ($5::timestamptz, $6)" : ""}
         order by occurred_at desc, event_id desc
         limit $4`,
        params
      );
      const hasMore = result.rows.length > query.limit;
      const events = result.rows.slice(0, query.limit).map((row) => clone(row.payload));
      const last = hasMore ? events[events.length - 1] : undefined;
      return {
        events,
        ...(last ? { nextCursor: { timestamp: last.timestamp, eventId: last.eventId } } : {})
      };
    }
  };
}

function transitionAction(
  prior: AlertStateRow | undefined,
  alert: SimulationWorkerFleetAlert
): Exclude<SimulationWorkerFleetAlertTransitionAction, "resolved"> | undefined {
  if (!prior?.active) return "opened";
  if (prior.severity === alert.severity) return undefined;
  return prior.severity === "warning" && alert.severity === "critical" ? "escalated" : "deescalated";
}

function transitionEvent(
  observation: SimulationWorkerFleetObservation,
  alert: SimulationWorkerFleetAlert,
  action: Exclude<SimulationWorkerFleetAlertTransitionAction, "resolved">,
  previousSeverity?: SimulationWorkerFleetAlert["severity"]
): SimulationWorkerFleetAlertTransitionEvent {
  return {
    eventId: `${observation.observationId}:${alert.kind}:${action}`,
    projectId: observation.projectId,
    timestamp: observation.observedAt,
    alertKind: alert.kind,
    action,
    ...(previousSeverity ? { previousSeverity } : {}),
    severity: alert.severity,
    observed: alert.observed,
    ...(alert.threshold !== undefined ? { threshold: alert.threshold } : {}),
    message: alert.message,
    observationId: observation.observationId
  };
}

function resolvedTransitionEvent(
  observation: SimulationWorkerFleetObservation,
  alert: SimulationWorkerFleetAlert,
  previousSeverity?: SimulationWorkerFleetAlert["severity"]
): SimulationWorkerFleetAlertTransitionEvent {
  return {
    eventId: `${observation.observationId}:${alert.kind}:resolved`,
    projectId: observation.projectId,
    timestamp: observation.observedAt,
    alertKind: alert.kind,
    action: "resolved",
    ...(previousSeverity ? { previousSeverity } : {}),
    observed: alert.observed,
    ...(alert.threshold !== undefined ? { threshold: alert.threshold } : {}),
    message: alert.message,
    observationId: observation.observationId
  };
}

async function pruneTelemetry(
  client: pg.PoolClient,
  organizationId: string,
  spaceId: string,
  projectId: string,
  observedAt: string,
  retention: SimulationWorkerFleetTelemetryRetentionPolicy
): Promise<void> {
  const observationCutoff = new Date(Date.parse(observedAt) - retention.observationRetentionDays * 86_400_000).toISOString();
  const eventCutoff = new Date(Date.parse(observedAt) - retention.alertEventRetentionDays * 86_400_000).toISOString();
  await client.query(
    `delete from platform_simulation_worker_fleet_observations
     where organization_id = $1 and space_id = $2 and project_id = $3 and observed_at < $4::timestamptz`,
    [organizationId, spaceId, projectId, observationCutoff]
  );
  await client.query(
    `delete from platform_simulation_worker_fleet_observations
     where ctid in (
       select ctid from platform_simulation_worker_fleet_observations
       where organization_id = $1 and space_id = $2 and project_id = $3
       order by observed_at desc, observation_id desc offset $4
     )`,
    [organizationId, spaceId, projectId, retention.maxObservationsPerProject]
  );
  await client.query(
    `delete from platform_simulation_worker_fleet_alert_events
     where organization_id = $1 and space_id = $2 and project_id = $3 and occurred_at < $4::timestamptz`,
    [organizationId, spaceId, projectId, eventCutoff]
  );
  await client.query(
    `delete from platform_simulation_worker_fleet_alert_events
     where ctid in (
       select ctid from platform_simulation_worker_fleet_alert_events
       where organization_id = $1 and space_id = $2 and project_id = $3
       order by occurred_at desc, event_id desc offset $4
     )`,
    [organizationId, spaceId, projectId, retention.maxAlertEventsPerProject]
  );
}

function requiredProjectId(scope: SimulationProjectScope): string {
  const value = scope.projectId?.trim();
  if (!value) throw new SimulationServiceError("simulation worker telemetry projectId is required", 400);
  return value;
}

function validateCursor(timestamp?: string, id?: string): void {
  if (Boolean(timestamp) !== Boolean(id)) {
    throw new SimulationServiceError("simulation worker telemetry cursor requires timestamp and id", 400);
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
