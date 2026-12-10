import type {SimulationReadAction} from "../queries/simulation_read_contract.js";
export const SIMULATION_OPERATIONS = {scenarios: "platform.simulation.scenarios.v1", scenario: "platform.simulation.scenario.v1", runs: "platform.simulation.runs.v1", run: "platform.simulation.run.v1",
  metrics: "platform.simulation.metrics.v1", events: "platform.simulation.events.v1", state: "platform.simulation.state.v1", evidence: "platform.simulation.evidence.v1"} as const;
const text = {type: "string", maxLength: 4096}, count = {type: "integer", minimum: 0}, sha = {type: "string", pattern: "^[a-f0-9]{64}$"};
export const shape = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({type: "object", additionalProperties: false, properties, required});
const list = (items: unknown, maxItems = 500) => ({type: "array", items, maxItems});
export function simulationInput(action: SimulationReadAction) {
  const properties: Record<string, unknown> = {sourceRevision: sha, limit: {type: "integer", minimum: 1, maximum: 50}, cursor: {type: "string", maxLength: 8192}};
  const key = action === "scenarios" ? undefined : action === "scenario" || action === "runs" ? "scenarioId" : "runId";
  if (key) properties[key] = text; return shape(properties, key ? [key] : []);
}
export function simulationOutput(action: SimulationReadAction) {
  const scenario = shape({scenarioId: text, name: text, profile: text, status: text, savedObjectSetId: text, ontologyVersion: text, createdAt: text, updatedAt: text}, ["scenarioId","name","profile","status","savedObjectSetId","createdAt","updatedAt"]);
  const run = shape({runId: text, scenarioId: text, profile: text, status: text, clockMode: text, currentTick: count, createdAt: text, updatedAt: text, startedAt: text, completedAt: text, ledger: shape({authority:{const:"backend_ledger"},committedTicks:count,lastCommittedTick:count,updatedAt:text},["authority","committedTicks"]), snapshot: shape({snapshotId:text,sourceSavedObjectSetId:text,objectCount:count,ontologyVersion:text,frozenAt:text},[])}, ["runId","scenarioId","status","clockMode","currentTick","createdAt","updatedAt"]);
  const metric = shape({metricId: text, runId: text, tickIndex: count, simTime: text, scopeType: text, scopeId: text, metricKey: text, metricValue: {type: "number"}, unit: text, createdAt: text}, ["metricId","runId","tickIndex","simTime","scopeType","metricKey","metricValue","createdAt"]);
  const event = shape({eventId: text, runId: text, tickIndex: count, eventType: text, subjectObjectId: text, subjectObjectTypeId: text, createdAt: text}, ["eventId","runId","tickIndex","eventType","createdAt"]);
  const state = shape({runId: text, objectId: text, objectTypeId: text, tickIndex: count, updatedAt: text});
  const evidence = shape({runId: text, scenarioId: text, eventIds: list(text), metricIds: list(text), objectStateRefs: list(shape({objectId: text, objectTypeId: text, tickIndex: count}))});
  return shape({authorityFingerprint: sha, projectionRevision: sha, sourceRevision: sha,
    coverage: shape({complete: {const: false}, limitations: list(text, 16)}), value: shape({items: list(action === "scenarios" || action === "scenario" ? scenario : action === "runs" || action === "run" ? run : action === "metrics" ? metric : action === "events" ? event : action === "state" ? state : evidence, 50), page: shape({limit: count, nextCursor: {type: ["string","null"], maxLength: 8192}})})});
}
