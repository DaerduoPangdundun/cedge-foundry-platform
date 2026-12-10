import type { IntakeFollowupWorkflow } from "./intake_followup_worker.js";
import type { IntakeFollowupSourceBinding } from "./intake_followup_source.js";
export type IntakeFollowupConfiguration = IntakeFollowupWorkflow & IntakeFollowupSourceBinding;
