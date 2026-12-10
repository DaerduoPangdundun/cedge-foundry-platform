import type {AipModelAccessContext} from "../../../aip_control/aip_model_access.js";
import type {PlatformObjectService, PlatformOntologyService} from "../../../core/runtime/platform_runtime_services.js";
import type {PlatformProjectService} from "../../projects/platform_project_contract.js";
export interface SimulationReadAuthorityOptions {
  appRoot: string;
  namespace?: string;
  projects(): PlatformProjectService | undefined;
  objects(): PlatformObjectService | undefined;
  ontology(): PlatformOntologyService | undefined;
}
export type SimulationReadAction = "scenarios" | "scenario" | "runs" | "run" | "metrics" | "events" | "state" | "evidence";
export interface SimulationReadRequest {
  organizationId: string; spaceId: string; projectId: string; consumer: AipModelAccessContext;
  action: SimulationReadAction; scenarioId?: string; runId?: string;
  filters?: {eventType?:string;metricKey?:string;scopeType?:string;scopeId?:string;objectTypeId?:string;objectId?:string;fromTick?:number;toTick?:number};
}
export interface SimulationReadProjection {
  revision: string;
  items: Record<string, unknown>[];
  coverage: {complete: false; limitations: string[]};
}
