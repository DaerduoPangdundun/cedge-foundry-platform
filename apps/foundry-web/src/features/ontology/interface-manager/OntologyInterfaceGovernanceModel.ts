import type {
  OntologyWorkingState,
  OntologyWorkingStateHistoryEvent
} from "#shared/ontology";
import type {
  PlatformProjectRecord,
  ProjectResourceBinding
} from "../../../shared/types";

export type InterfacePermissionModel = {
  mode: "ontology_roles" | "project";
  project?: PlatformProjectRecord;
  binding?: ProjectResourceBinding;
};

export type InterfaceHistoryRow = {
  actor?: string;
  createdAt: string;
  eventId: string;
  eventType: string;
  phase: OntologyWorkingState["phase"];
  revision: number;
  title: string;
  workingStateId: string;
};

export function interfacePermissionModel(
  binding: ProjectResourceBinding | undefined,
  projects: PlatformProjectRecord[]
): InterfacePermissionModel {
  if (!binding?.projectId) return { mode: "ontology_roles" };
  return {
    mode: "project",
    binding,
    project: projects.find((project) => project.projectId === binding.projectId)
  };
}

export function interfaceWorkingStates(
  interfaceId: string,
  workingStates: OntologyWorkingState[]
): OntologyWorkingState[] {
  return workingStates
    .filter((state) => state.affectedResources.some(
      (resource) => resource.kind === "interface" && resource.id === interfaceId
    ))
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
}

export function interfaceHistoryRows(
  states: OntologyWorkingState[],
  eventsByWorkingState: ReadonlyMap<string, OntologyWorkingStateHistoryEvent[]>
): InterfaceHistoryRow[] {
  return states.flatMap((state) => {
    const events = eventsByWorkingState.get(state.workingStateId) ?? [];
    return events.map((event) => ({
      actor: event.actor,
      createdAt: event.createdAt,
      eventId: event.eventId,
      eventType: event.eventType,
      phase: state.phase,
      revision: state.revision,
      title: state.title,
      workingStateId: state.workingStateId
    }));
  }).sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
}
