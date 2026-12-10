import type {PlatformAiService, PlatformObjectService, PlatformOntologyService} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformProjectService} from "../projects/platform_project_contract.js";
import type {PlatformAnalysisService} from "./analysis_read_contract.js";
import {createAnalysisReadEngine} from "./analysis_read_engine.js";
import {analysisWorkspace} from "./analysis_workspace.js";

export interface PlatformAnalysisServiceDependencies {
  ontology: PlatformOntologyService;
  objects?: PlatformObjectService;
  ai?: PlatformAiService;
  projects?: PlatformProjectService;
}
export const PLATFORM_ANALYSIS_OBJECT_METRIC_CONCURRENCY = 4;

export function createPlatformAnalysisService(dependencies: PlatformAnalysisServiceDependencies): PlatformAnalysisService {
  const read = createAnalysisReadEngine(dependencies);
  return {read, workspace: options => analysisWorkspace(dependencies, read, options ?? {})};
}
