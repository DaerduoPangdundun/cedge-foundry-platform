import type {
  SimulationProfile,
  SimulationRun,
  SimulationRunProfileBinding,
  SimulationScenario,
  SimulationExchangeCompatibilityDescriptor,
  SimulationVersionedComponentReference
} from "#shared/simulation";
import type { SimulationTickRunner, SimulationTickRunnerInput } from "../runtime/simulation_adapters.js";

export type SimulationProfileExecutionMode = "inline" | "worker" | "hybrid";

export interface SimulationProfileManifest {
  readonly profileId: SimulationProfile;
  readonly profileVersion: string;
  readonly aliases?: readonly SimulationProfile[];
  readonly inputSchemaVersion: string;
  readonly executionMode: SimulationProfileExecutionMode;
  readonly rulePack: SimulationVersionedComponentReference;
  readonly predictionModel?: SimulationVersionedComponentReference;
  readonly solver?: SimulationVersionedComponentReference;
  readonly supportedObjectTypeIds: readonly string[];
  readonly eventTypePrefixes: readonly string[];
  readonly metricKeyPrefixes: readonly string[];
  readonly allowedActionTypeIds: readonly string[];
  readonly exchange?: Readonly<SimulationExchangeCompatibilityDescriptor>;
}

export interface SimulationProfileValidationIssue {
  readonly code: string;
  readonly message: string;
  readonly field?: string;
}

export interface SimulationProfileCapability {
  readonly manifest: SimulationProfileManifest;
  readonly tickRunner: SimulationTickRunner;
  validateScenario?(scenario: SimulationScenario): readonly SimulationProfileValidationIssue[];
  validateRun?(run: SimulationRun): readonly SimulationProfileValidationIssue[];
  validateTick?(input: SimulationTickRunnerInput): readonly SimulationProfileValidationIssue[];
}

export interface SimulationProfileResolution {
  readonly capability: SimulationProfileCapability;
  readonly requestedProfile: SimulationProfile;
}

export interface SimulationProfileRegistry {
  list(): readonly SimulationProfileManifest[];
  resolve(profile: SimulationProfile): SimulationProfileResolution | undefined;
  validateScenario(scenario: SimulationScenario): void;
  bindingFor(
    scenario: SimulationScenario,
    parametersHash: string
  ): SimulationRunProfileBinding;
  validateRun(run: SimulationRun): void;
}
