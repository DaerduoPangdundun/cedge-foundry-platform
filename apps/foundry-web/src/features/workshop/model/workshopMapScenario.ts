import type {
  SimulationScenario,
  SimulationScenarioResponse
} from "#shared/simulation";
import type { PlatformSavedObjectSetResponse } from "#shared/objects";
import {
  loadSimulationScenario
} from "../../simulation/clients/simulationDiscoveryClient";
import {
  createProjectScopedSimulationUrl
} from "../../simulation/clients/simulationClientUrl";
import {
  loadMapSavedObjectSetPage
} from "../../map/runtime/services/mapResourceService";

export const WORKSHOP_MAP_SCENARIO_OBJECT_LIMIT = 5_000;

export type WorkshopMapObjectFilter = {
  objectTypeId: string;
  objectIds: string[];
};

export type WorkshopMapScenarioRuntime = {
  filter: WorkshopMapObjectFilter;
  scenario: SimulationScenario;
  version: string;
};

type ScenarioLoaders = {
  loadScenario: (
    projectId: string,
    scenarioId: string,
    signal?: AbortSignal
  ) => Promise<SimulationScenarioResponse>;
  loadObjectSetPage: (
    projectId: string,
    objectSetId: string,
    cursor?: string,
    signal?: AbortSignal
  ) => Promise<PlatformSavedObjectSetResponse>;
};

const defaultLoaders: ScenarioLoaders = {
  loadScenario: (projectId, scenarioId, signal) => loadSimulationScenario(
    createProjectScopedSimulationUrl(projectId),
    scenarioId,
    signal
  ),
  loadObjectSetPage: loadMapSavedObjectSetPage
};

export async function loadWorkshopMapScenarioRuntime(
  projectId: string,
  scenarioId: string,
  signal?: AbortSignal,
  loaders: ScenarioLoaders = defaultLoaders
): Promise<WorkshopMapScenarioRuntime> {
  const response = await loaders.loadScenario(projectId, scenarioId, signal);
  const scenario = response.scenario;
  if (scenario.projectId && scenario.projectId !== projectId) {
    throw new Error("The selected Scenario is outside this Workshop project.");
  }
  const objectSetId = scenario.savedObjectSetId?.trim();
  if (!objectSetId) {
    throw new Error("The selected Scenario has no saved ObjectSet to render.");
  }

  const objectIds = new Set<string>();
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  let objectTypeId = "";
  let membershipVersion = "";
  do {
    const page = await loaders.loadObjectSetPage(projectId, objectSetId, cursor, signal);
    const pageObjectTypeId = page.objectSet.objectTypeId?.trim()
      || page.records[0]?.objectTypeId?.trim()
      || "";
    if (!pageObjectTypeId) {
      throw new Error("The Scenario ObjectSet does not declare an object type.");
    }
    if (objectTypeId && objectTypeId !== pageObjectTypeId) {
      throw new Error("The Scenario ObjectSet returned mixed object types.");
    }
    objectTypeId = pageObjectTypeId;
    membershipVersion = page.objectSet.membershipVersion;
    for (const objectId of page.objectSet.objectIds) {
      objectIds.add(objectId);
      if (objectIds.size > WORKSHOP_MAP_SCENARIO_OBJECT_LIMIT) {
        throw new Error(`Scenario ObjectSet exceeds the ${WORKSHOP_MAP_SCENARIO_OBJECT_LIMIT} object Map limit.`);
      }
    }
    const nextCursor = page.objectSet.nextObjectIdsCursor;
    if (!nextCursor) break;
    if (seenCursors.has(nextCursor)) {
      throw new Error("The Scenario ObjectSet returned a repeated cursor.");
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  } while (cursor);

  return {
    filter: { objectTypeId, objectIds: [...objectIds] },
    scenario,
    version: `${scenario.updatedAt}:${membershipVersion}`
  };
}
