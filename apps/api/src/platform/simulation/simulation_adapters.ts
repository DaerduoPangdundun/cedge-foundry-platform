import type {
  SimulationActionIntent,
  SimulationEventInput,
  SimulationLimits,
  SimulationMetricInput,
  SimulationObjectState,
  SimulationObjectStatePatch,
  SimulationProjectScope,
  SimulationRun,
  SimulationRunnerDiagnosticInput,
  SimulationScenario,
  SimulationSnapshotReference,
  SimulationTickAdvanceRequest
} from "#shared/simulation";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";

export type SimulationSnapshotMaterializerMode = "none" | "manual" | "object_set";
export type SimulationRuleEngineMode = "none" | "inline" | "worker";
export type SimulationMetricStoreMode = "memory" | "postgres" | "timeseries";
export type SimulationSpatialMode = "none" | "semantic" | "postgis";
export type SimulationProposalBridgeMode = "none" | "governed_write";

export interface SimulationAdapterManifest {
  snapshotMaterializer: SimulationSnapshotMaterializerMode;
  ruleEngine: SimulationRuleEngineMode;
  metricStore: SimulationMetricStoreMode;
  spatial: SimulationSpatialMode;
  proposalBridge: SimulationProposalBridgeMode;
}

export interface SimulationSnapshotMaterializeInput {
  scenario: SimulationScenario;
  runId: string;
  snapshot?: SimulationSnapshotReference;
  scope?: SimulationProjectScope;
  objectSetAccess?: PlatformObjectSetAccessRequest;
  actor?: string;
}

export interface SimulationSnapshotMaterializer {
  readonly mode: SimulationSnapshotMaterializerMode;
  materialize(input: SimulationSnapshotMaterializeInput): Promise<SimulationSnapshotReference>;
}

export interface SimulationTickRunnerInput {
  currentState: SimulationObjectState[];
  run: SimulationRun;
  request: SimulationTickAdvanceRequest;
  intents: SimulationActionIntent[];
  limits: SimulationLimits;
  scope?: SimulationProjectScope;
}

export interface SimulationTickRunnerOutput {
  events: SimulationEventInput[];
  metrics: SimulationMetricInput[];
  statePatches: SimulationObjectStatePatch[];
  diagnostics: SimulationRunnerDiagnosticInput[];
}

export interface SimulationTickRunner {
  readonly mode: SimulationRuleEngineMode;
  advance(input: SimulationTickRunnerInput): Promise<SimulationTickRunnerOutput>;
}

export interface SimulationProposalDraftInput {
  run: SimulationRun;
  eventIds: string[];
  metricIds: string[];
  actionTypeId?: string;
  scope?: SimulationProjectScope;
  actor?: string;
}

export interface SimulationProposalDraftResult {
  status: "unsupported" | "drafted";
  proposalId?: string;
  diagnostics: string[];
}

export interface SimulationProposalBridge {
  readonly mode: SimulationProposalBridgeMode;
  draft(input: SimulationProposalDraftInput): Promise<SimulationProposalDraftResult>;
}

export interface SimulationAdapters {
  snapshotMaterializer: SimulationSnapshotMaterializer;
  tickRunner: SimulationTickRunner;
  proposalBridge: SimulationProposalBridge;
  metricStore: SimulationMetricStoreMode;
  spatial: SimulationSpatialMode;
}

export function simulationAdapterManifest(adapters: SimulationAdapters): SimulationAdapterManifest {
  return {
    snapshotMaterializer: adapters.snapshotMaterializer.mode,
    ruleEngine: adapters.tickRunner.mode,
    metricStore: adapters.metricStore,
    spatial: adapters.spatial,
    proposalBridge: adapters.proposalBridge.mode
  };
}

export function createDetachedSimulationAdapters(): SimulationAdapters {
  return {
    snapshotMaterializer: {
      mode: "none",
      async materialize(input) {
        return {
          ...(input.snapshot ?? {}),
          sourceSavedObjectSetId: input.snapshot?.sourceSavedObjectSetId ?? input.scenario.savedObjectSetId,
          ontologyVersion: input.snapshot?.ontologyVersion ?? input.scenario.ontologyVersion,
          frozenAt: input.snapshot?.frozenAt ?? new Date().toISOString()
        };
      }
    },
    tickRunner: {
      mode: "none",
      async advance() {
        return {
          events: [],
          metrics: [],
          statePatches: [],
          diagnostics: ["detached simulation tick runner is not attached"]
        };
      }
    },
    proposalBridge: {
      mode: "none",
      async draft() {
        return {
          status: "unsupported",
          diagnostics: ["simulation proposal bridge is not attached"]
        };
      }
    },
    metricStore: "memory",
    spatial: "none"
  };
}
