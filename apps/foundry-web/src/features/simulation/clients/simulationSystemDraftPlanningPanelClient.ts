import type { SimulationCapabilitiesResponse } from "#shared/simulation";
import { loadSimulationCapabilities } from "./simulationCapabilitiesClient";
import {
  runSimulationSystemDraftPlanningPipeline,
  type SimulationSystemDraftPlanningPipelineOptions,
  type SimulationSystemDraftPlanningPipelineResult
} from "./simulationSystemDraftPlanningPipeline";
import type { SimulationSystemDraftPlanningBaselineSource } from "./simulationSystemDraftPlanningBaseline";
import {
  viewModelForSimulationSystemDraftPlanningPipeline,
  type SimulationSystemDraftPlanningPipelineViewModel
} from "./simulationSystemDraftPlanningPipelineViewModel";

export interface SimulationSystemDraftPlanningPanelData {
  baseline?: SimulationSystemDraftPlanningPanelBaseline;
  capabilities: SimulationCapabilitiesResponse;
  generatedAt: string;
  pipeline: SimulationSystemDraftPlanningPipelineResult;
  viewModel: SimulationSystemDraftPlanningPipelineViewModel;
}

export interface SimulationSystemDraftPlanningPanelBaseline {
  source?: SimulationSystemDraftPlanningBaselineSource;
}

export interface SimulationSystemDraftPlanningPanelOptions extends SimulationSystemDraftPlanningPipelineOptions {
  baselineSource?: SimulationSystemDraftPlanningBaselineSource;
}

export async function loadSimulationSystemDraftPlanningPanelData(
  options: SimulationSystemDraftPlanningPanelOptions = {}
): Promise<SimulationSystemDraftPlanningPanelData> {
  const capabilities = await loadSimulationCapabilities();
  return buildSimulationSystemDraftPlanningPanelData(capabilities, options);
}

export function buildSimulationSystemDraftPlanningPanelData(
  capabilities: SimulationCapabilitiesResponse,
  options: SimulationSystemDraftPlanningPanelOptions = {}
): SimulationSystemDraftPlanningPanelData {
  const pipeline = runSimulationSystemDraftPlanningPipeline(capabilities, options);
  return {
    baseline: options.previousSnapshot ? { source: options.baselineSource } : undefined,
    capabilities,
    generatedAt: capabilities.generatedAt,
    pipeline,
    viewModel: viewModelForSimulationSystemDraftPlanningPipeline(pipeline)
  };
}
