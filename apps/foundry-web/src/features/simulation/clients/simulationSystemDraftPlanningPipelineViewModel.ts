import type { SimulationMinimalClosedLoopSurface } from "./simulationMinimalClosedLoopClient";
import type {
  SimulationSystemDraftPlanningPipelineResult,
  SimulationSystemDraftPlanningPipelineStatus
} from "./simulationSystemDraftPlanningPipeline";

export type SimulationSystemDraftPlanningPipelinePrimaryAction =
  | "inspect_blockers"
  | "review_changes"
  | "upgrade_fixtures"
  | "start_basic_loop";

export interface SimulationSystemDraftPlanningPipelineViewModel {
  actionCount: number;
  blockedSurfaceCount: number;
  diffChangeCount: number;
  fixtureCount: number;
  gapProfileCount: number;
  messages: string[];
  primaryAction: SimulationSystemDraftPlanningPipelinePrimaryAction;
  profileCount: number;
  readySurfaceCount: number;
  status: SimulationSystemDraftPlanningPipelineStatus;
  surfaces: SimulationSystemDraftPlanningPipelineSurfaceViewModel[];
  targetLevel: string;
}

export interface SimulationSystemDraftPlanningPipelineSurfaceViewModel {
  blocked: boolean;
  label: string;
  mode?: string;
  status: string;
  surface: SimulationMinimalClosedLoopSurface;
}

export function viewModelForSimulationSystemDraftPlanningPipeline(
  result: SimulationSystemDraftPlanningPipelineResult
): SimulationSystemDraftPlanningPipelineViewModel {
  return {
    actionCount: result.planning.plan.totals.actionCount,
    blockedSurfaceCount: result.readiness.blockedSurfaces.length,
    diffChangeCount: result.diff?.summary.totalChangeCount ?? 0,
    fixtureCount: result.snapshot.fixtureCount,
    gapProfileCount: result.planning.gaps.totals.gapProfileCount,
    messages: pipelineMessages(result),
    primaryAction: primaryActionForPipeline(result),
    profileCount: result.snapshot.profileCount,
    readySurfaceCount: result.readiness.readySurfaces.length,
    status: result.status,
    surfaces: surfaceViewModels(result),
    targetLevel: result.snapshot.targetLevel
  };
}

function primaryActionForPipeline(
  result: SimulationSystemDraftPlanningPipelineResult
): SimulationSystemDraftPlanningPipelinePrimaryAction {
  if (result.status === "blocked") return "inspect_blockers";
  if (result.status === "changed") return "review_changes";
  if (result.status === "degraded") return "upgrade_fixtures";
  return "start_basic_loop";
}

function pipelineMessages(
  result: SimulationSystemDraftPlanningPipelineResult
): string[] {
  const messages = [
    ...result.readiness.blockers,
    ...(result.policy?.reasons ?? []),
    ...result.readiness.gapWarnings
  ];
  if (messages.length > 0) return uniqueMessages(messages);
  return [`simulation planning pipeline is ${result.status}`];
}

function surfaceViewModels(
  result: SimulationSystemDraftPlanningPipelineResult
): SimulationSystemDraftPlanningPipelineSurfaceViewModel[] {
  return result.readiness.requiredSurfaces.map((surface) => {
    const blocked = result.readiness.blockedSurfaces.find((item) => item.surface === surface);
    return {
      blocked: !!blocked,
      label: surfaceLabel(surface),
      mode: blocked?.mode,
      status: blocked?.status ?? "ready",
      surface
    };
  });
}

function surfaceLabel(surface: SimulationMinimalClosedLoopSurface): string {
  if (surface === "proposal_evidence") return "proposal evidence";
  if (surface === "replay_evidence") return "replay evidence";
  return surface;
}

function uniqueMessages(messages: string[]): string[] {
  return [...new Set(messages)];
}
