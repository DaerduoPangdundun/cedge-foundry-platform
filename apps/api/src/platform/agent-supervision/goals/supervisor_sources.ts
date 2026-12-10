import type { PlatformAgentStudioService } from "../../agents/platform_agent_contract.js";
import type { AgentGoalState } from "./supervisor_repository.js";
import { goalFilters } from "./supervisor_authority.js";
import { sessionFilesGoalEvent } from "./supervisor_file_events.js";
import { receiveGoalEvent } from "./supervisor_intake.js";
import { goalEvent } from "./supervisor_model.js";

const checkpointType = "source.session_manifest";

export async function readGoalSessionManifest(agents: PlatformAgentStudioService, state: AgentGoalState) {
  if (!state.goal.sessionId || !agents.listSessionFiles) return;
  const files = await agents.listSessionFiles(state.goal.agentId, state.goal.sessionId, goalFilters(state));
  if (files.agentId !== state.goal.agentId || files.sessionId !== state.goal.sessionId || files.session.sessionId !== state.goal.sessionId) throw new Error("Supervisor source manifest escaped its owned Session");
  return sessionFilesGoalEvent(files);
}

/** Durable manifest checkpoint and intake admission commit together; failed notifications are replayable. */
export function reconcileGoalSessionManifest(state: AgentGoalState, event: NonNullable<Awaited<ReturnType<typeof readGoalSessionManifest>>>, baseline = false): void {
  const previous = [...state.events].reverse().find(value => value.type === checkpointType);
  if (previous?.message === event.id) return;
  if (!baseline) receiveGoalEvent(state, event);
  goalEvent(state, checkpointType, event.id);
}
