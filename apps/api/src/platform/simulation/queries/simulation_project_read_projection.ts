import type {SimulationProfileRegistry} from "../profile-registry/simulation_profile.js";
import type {SimulationRun, SimulationScenario} from "#shared/simulation";
import type {SimulationStore} from "../stores/simulation_store.js";
import type {SimulationReadAuthorityOptions, SimulationReadRequest, SimulationReadProjection} from "./simulation_read_contract.js";
import {resolveSimulationReadAuthority, simulationSavedSource, simulationReadDigest as hash, SimulationReadAuthorityError} from "../access/simulation_read_authority.js";
import {verifySimulationSnapshotReadProof, simulationLedgerDigest} from "../snapshots/simulation_snapshot_read_proof.js";
const safeScenario = ({scenarioId,name,profile,status,savedObjectSetId,ontologyVersion,createdAt,updatedAt}: SimulationScenario) => ({scenarioId,name,profile,status,savedObjectSetId,ontologyVersion,createdAt,updatedAt});
const safeRun = ({runId,scenarioId,profile,status,clockMode,currentTick,createdAt,updatedAt,startedAt,completedAt,ledger,snapshot}: SimulationRun) => ({runId,scenarioId,profile,status,clockMode,currentTick,createdAt,updatedAt,startedAt,completedAt, ledger, snapshot: {snapshotId:snapshot.snapshotId,sourceSavedObjectSetId:snapshot.sourceSavedObjectSetId,objectCount:snapshot.objectCount,ontologyVersion:snapshot.ontologyVersion,frozenAt:snapshot.frozenAt}});
const LIMIT = 500;
/** Read committed native ledger rows only. Does not materialize snapshots, dispatch workers, refresh jobs or write simulation state. */
export async function readSimulationProjectProjection(store: SimulationStore, options: SimulationReadAuthorityOptions, request: SimulationReadRequest, profiles?: SimulationProfileRegistry): Promise<SimulationReadProjection> {
  const deny = (status = 403): never => {throw new SimulationReadAuthorityError(status);};
  const tenant = {organizationId: request.organizationId, spaceId: request.spaceId, projectId: request.projectId};
  const owns = (value: SimulationScenario | SimulationRun) => value.createdBy === request.consumer.actorId && value.projectId === request.projectId && value.organizationId === request.organizationId && value.spaceId === request.spaceId;
  async function read() {
    const authority = await resolveSimulationReadAuthority(options, request), witnesses: unknown[] = [];
    async function scenario(id: string) {
      const value = await store.getScenario(id, tenant);
      if (!value || !owns(value) || !value.savedObjectSetId) return deny(404);
      if (Boolean(value.resourceId) !== Boolean(value.resourceType)) return deny();
      if (value.resourceId) {const resource = (await authority.projects.getResource!(request.projectId, value.resourceId, authority.access)).resource;
        if (!resource || resource.resourceType !== value.resourceType || resource.status !== "active") return deny();}
      const source = await simulationSavedSource(options, request, value.savedObjectSetId); witnesses.push({scenario: value, source: source.revision});
      return {value, source};
    }
    async function run(value: SimulationRun) {
      if (!owns(value)) return deny(404);
      const parent = await scenario(value.scenarioId), proof = verifySimulationSnapshotReadProof(options, parent.value, value, profiles);
      if (value.snapshot.sourceSavedObjectSetId !== parent.value.savedObjectSetId || proof.sourceRevision !== parent.source.revision) return deny(409);
      const counts = await store.ledgerCounts(value.runId,tenant);
      if (counts.events >= LIMIT || counts.metrics >= LIMIT || counts.states >= LIMIT) return deny(413);
      const [events,metrics,states] = await Promise.all([store.listEvents(value.runId,{},LIMIT,tenant),store.listMetrics(value.runId,{},LIMIT,tenant),store.listState(value.runId,{},LIMIT,tenant)]);
      if ([events,metrics,states].some(rows=>rows.length >= LIMIT) || proof.ledgerDigest !== simulationLedgerDigest(events,metrics,states)) return deny(409);
      witnesses.push({run: value, source: proof.sourceRevision}); return parent.source;
    }
    let items: Record<string, unknown>[];
    if (request.action === "scenarios") {
      const candidates = await store.listScenarios(tenant, LIMIT); if (candidates.length >= LIMIT) return deny(413);
      items = [];
      for (const row of candidates.filter(owns)) {
        try {await scenario(row.scenarioId); items.push(safeScenario(row));}
        catch (error) {if (error instanceof SimulationReadAuthorityError && [403,404].includes(error.status)) continue; throw error;}
      }
    } else if (request.action === "scenario") items = [safeScenario((await scenario(request.scenarioId!)).value)];
    else if (request.action === "runs") {
      await scenario(request.scenarioId!);
      const candidates = await store.listRuns(request.scenarioId!, tenant, LIMIT); if (candidates.length >= LIMIT) return deny(413);
      items = [];
      for (const row of candidates.filter(owns)) {
        try {await run(row); items.push(safeRun(row));}
        catch (error) {if (error instanceof SimulationReadAuthorityError && [403,404,409].includes(error.status)) continue; throw error;}
      }
    } else {
      const value = await store.getRun(request.runId!, tenant); if (!value) return deny(404);
      const source = await run(value);
      if (request.action === "run") items = [safeRun(value)];
      else {
        const counts = await store.ledgerCounts(value.runId, tenant);
        if (counts.metrics >= LIMIT || counts.events >= LIMIT || counts.states >= LIMIT) return deny(413);
        const [metrics, events, states] = await Promise.all([store.listMetrics(value.runId, {}, LIMIT, tenant), store.listEvents(value.runId, {}, LIMIT, tenant), store.listState(value.runId, {}, LIMIT, tenant)]);
        if ([metrics,events,states].some(rows => rows.length >= LIMIT)) return deny(413);
        const inSet = (type?: string, id?: string) => Boolean(type === source.objectTypeId && id && source.objectIds.has(id));
        const visibleEvents = events.filter(row => (!request.filters?.eventType || row.eventType===request.filters.eventType) && (!request.filters?.fromTick || row.tickIndex>=request.filters.fromTick) && (!request.filters?.toTick || row.tickIndex<=request.filters.toTick)).filter(row => !row.subjectObjectId && !row.subjectObjectTypeId || inSet(row.subjectObjectTypeId,row.subjectObjectId));
        const visibleMetrics = metrics.filter(row => (!request.filters?.metricKey || row.metricKey===request.filters.metricKey) && (!request.filters?.scopeType || row.scopeType===request.filters.scopeType) && (!request.filters?.scopeId || row.scopeId===request.filters.scopeId) && (!request.filters?.fromTick || row.tickIndex>=request.filters.fromTick) && (!request.filters?.toTick || row.tickIndex<=request.filters.toTick)).filter(row => row.scopeType === "object" ? Boolean(row.scopeId && source.objectIds.has(row.scopeId)) : row.scopeType === "run" ? !row.scopeId || row.scopeId === value.runId : row.scopeType === "scenario" ? !row.scopeId || row.scopeId === value.scenarioId : row.scopeType === "object_type" && row.scopeId === source.objectTypeId);
        const visibleStates = states.filter(row => (!request.filters?.objectTypeId || row.objectTypeId===request.filters.objectTypeId) && (!request.filters?.objectId || row.objectId===request.filters.objectId)).filter(row => inSet(row.objectTypeId,row.objectId));
        if (request.action === "metrics") items = visibleMetrics.map(({metricId,runId,tickIndex,simTime,scopeType,scopeId,metricKey,metricValue,unit,createdAt}) => ({metricId,runId,tickIndex,simTime,scopeType,scopeId,metricKey,metricValue,unit,createdAt}));
        else if (request.action === "events") items = visibleEvents.map(({eventId,runId,tickIndex,eventType,subjectObjectId,subjectObjectTypeId,createdAt}) => ({eventId,runId,tickIndex,eventType,subjectObjectId,subjectObjectTypeId,createdAt}));
        else if (request.action === "state") items = visibleStates.map(({runId,objectId,objectTypeId,tickIndex,updatedAt}) => ({runId,objectId,objectTypeId,tickIndex,updatedAt}));
        else items = [{runId: value.runId, scenarioId: value.scenarioId, eventIds: visibleEvents.map(row=>row.eventId), metricIds: visibleMetrics.map(row=>row.metricId), objectStateRefs: visibleStates.map(({objectId,objectTypeId,tickIndex})=>({objectId,objectTypeId,tickIndex}))}];
        witnesses.push({metrics,events,states,counts});
      }
    }
    const fresh = await resolveSimulationReadAuthority(options, request);
    if (fresh.fingerprint !== authority.fingerprint) return deny(409);
    return {items, revision: hash({items,witnesses})};
  }
  const before = await read(), after = await read();
  if (before.revision !== after.revision) return deny(409);
  return {...after, items: JSON.parse(JSON.stringify(after.items)) as Record<string, unknown>[], coverage: {complete: false, limitations: ["original_owner_only", "current_saved_object_set_and_project_dataset_sources_only", "legacy_unsealed_runs_not_exposed", "only_native_manual_dispatcher_profiles_proved_no_model_delegation", "raw_parameters_payload_state_and_proofs_not_exposed", "unproved_region_node_and_other_metric_scopes_not_exposed", "worker_control_and_model_delegation_not_exposed", "bounded_500_rows_fail_closed"]}};
}
