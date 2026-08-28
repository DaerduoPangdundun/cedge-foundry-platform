// Neutral service facade for host surfaces. Legacy Gotham filenames remain
// temporarily to keep the governed clients and their tests stable during the
// UI extraction; new hosts must import through this facade.
export {
  loadGothamBootstrap as loadOperationalApplicationBootstrap
} from "../gotham/services/gothamRuntimeClient";
export {
  loadGothamActivity as loadOperationalApplicationActivity
} from "../gotham/services/gothamActivityClient";
export {
  loadGothamDecisions as loadOperationalApplicationDecisions,
  loadGothamHistoricalDecisions as loadHistoricalOperationalApplicationDecisions,
  executeGothamProposalShadow as executeOperationalProposalShadow,
  approveGothamProposal as approveOperationalProposal,
  rejectGothamProposal as rejectOperationalProposal,
  withdrawGothamProposal as withdrawOperationalProposal,
  recordGothamProposalOutcome as recordOperationalProposalOutcome,
  reviewGothamProposalDecision as reviewOperationalProposalDecision
} from "../gotham/services/gothamDecisionClient";
export {
  OPERATIONAL_SITUATION_MAX_SOURCE_ITEMS,
  loadGothamSituation as loadOperationalApplicationSituation,
  loadGothamHistoricalSituation as loadHistoricalOperationalApplicationSituation
} from "../gotham/services/gothamSituationClient";
export {
  buildOperationalSituationScopeCandidate,
  loadOperationalSituationScopePreview,
  operationalSituationScopeAwarenessMatches,
  operationalSituationScopeAwarenessPath,
  runOperationalSituationScopeAwareness,
  operationalSituationScopePreviewPath
} from "./operationalSituationScopeClient";
export type { SituationScopeCandidate } from "./operationalSituationScopeClient";
export {
  runGothamAwareness as runOperationalApplicationAwareness
} from "../gotham/services/gothamAwarenessClient";
export {
  loadGothamSimulationLaunchTemplates as loadOperationalSimulationLaunchTemplates,
  executeGothamSimulationLaunch as executeOperationalSimulationLaunch,
  restoreGothamSimulationLaunch as restoreOperationalSimulationLaunch
} from "../gotham/services/gothamSimulationLaunchClient";
export {
  loadGothamObjectHistory as loadOperationalObjectHistory
} from "../gotham/services/gothamObjectHistoryClient";
export {
  loadGothamObjectSetHistoryFrame as loadOperationalObjectSetHistoryFrame,
  continueGothamObjectSetHistoryFrame as continueOperationalObjectSetHistoryFrame
} from "../gotham/services/gothamObjectSetHistoryFrameClient";
