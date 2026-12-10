import {parseActionAutomation, parseActionAgentInput, parseActionAgentLifecycle} from "#shared/actions";
import type {ActionType} from "../../../shared/types";
import {actionTypeRevisionPayload} from "./ActionTypeRevisionModel";

/** Save through Foundry Config. Null explicitly removes a configuration section. */
export function actionTypeAgentConfigurationPayload(action: ActionType, input: unknown | null, lifecycle: unknown | null, automation: unknown | null = action.automation ?? null) {
  const parameters = (action.parameters ?? []).map(parameter => parameter.id);
  const payload = actionTypeRevisionPayload(action);
  delete payload.automation;
  delete payload.agentInput;
  delete payload.agentLifecycle;
  if (input !== null) payload.agentInput = parseActionAgentInput(input, parameters);
  if (lifecycle !== null) payload.agentLifecycle = parseActionAgentLifecycle(lifecycle, parameters);
  if (automation !== null) {
    const parsed = parseActionAutomation(automation, parameters);
    payload.automation = parsed;
    if (parsed.agent && (!payload.agentInput || !payload.agentLifecycle)) throw new Error("Agent automation requires input and lifecycle configuration");
  }
  return payload;
}
