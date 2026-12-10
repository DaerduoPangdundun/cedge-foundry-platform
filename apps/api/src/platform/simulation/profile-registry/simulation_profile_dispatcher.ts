import type { SimulationTickRunner } from "../runtime/simulation_adapters.js";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import {
  assertNoValidationIssues,
  requireSimulationProfile
} from "./simulation_profile_registry.js";
import type { SimulationProfileRegistry } from "./simulation_profile.js";
import { simulationProfileParametersHash } from "./simulation_profile_parameters_hash.js";
import { simulationCapabilityProfileDigest } from "./simulation_profile_contract.js";

const nativeDispatchers = new WeakMap<SimulationTickRunner, SimulationProfileRegistry>();
export const simulationProfileDispatcherRegistry = (runner: SimulationTickRunner) => nativeDispatchers.get(runner);

export function createSimulationProfileDispatcher(
  registry: SimulationProfileRegistry
): SimulationTickRunner {
  const runner: SimulationTickRunner = {
    mode: "inline",
    async advance(input) {
      const resolution = assertSimulationRunProfileCompatibility(registry, input.run);
      const binding = input.run.profileBinding!;
      assertNoValidationIssues(
        resolution.capability.validateTick?.(input) ?? [],
        "simulation tick is incompatible with its profile"
      );
      const output = await resolution.capability.tickRunner.advance(input);
      if (
        output.events.length === 0
        && output.metrics.length === 0
        && output.statePatches.length === 0
        && output.diagnostics.length === 0
      ) {
        throw new SimulationServiceError(
          `simulation profile ${binding.profileId} returned an unexplained empty output`,
          422
        );
      }
      assertSimulationProfileOutputBoundary(resolution.capability.manifest, output);
      return output;
    }
  };
  nativeDispatchers.set(runner, registry);
  return runner;
}

export function assertSimulationRunProfileCompatibility(
  registry: SimulationProfileRegistry,
  run: import("#shared/simulation").SimulationRun
): import("./simulation_profile.js").SimulationProfileResolution {
  const requestedProfile = run.profile;
  if (!requestedProfile) throw new SimulationServiceError("simulation run does not carry a frozen profile identity", 409);
  const resolution = requireSimulationProfile(registry, requestedProfile);
  const binding = run.profileBinding;
  if (!binding) throw new SimulationServiceError("simulation run does not carry a frozen profile binding", 409);
  if (!bindingMatchesManifest(binding, resolution.capability.manifest)) {
    throw new SimulationServiceError(
      `simulation run profile binding ${binding.profileId}@${binding.profileVersion} does not match registered profile ${resolution.capability.manifest.profileId}@${resolution.capability.manifest.profileVersion}`,
      409
    );
  }
  const actualParametersHash = simulationProfileParametersHash(run.parameters);
  if (actualParametersHash !== binding.parametersHash) {
    throw new SimulationServiceError(
      `simulation run parameters hash does not match frozen profile binding; expected ${binding.parametersHash}, received ${actualParametersHash}`,
      409
    );
  }
  const frozenManifestDigest = run.snapshot.lineage?.profileManifestDigest;
  if (typeof frozenManifestDigest === "string"
    && frozenManifestDigest !== simulationCapabilityProfileDigest(resolution.capability.manifest)) {
    throw new SimulationServiceError(
      `simulation run Profile manifest digest is stale; expected ${simulationCapabilityProfileDigest(resolution.capability.manifest)}, received ${frozenManifestDigest}`,
      409
    );
  }
  assertNoValidationIssues(
    resolution.capability.validateRun?.(run) ?? [],
    "simulation run is incompatible with its profile"
  );
  return resolution;
}

function bindingMatchesManifest(
  binding: import("#shared/simulation").SimulationRunProfileBinding,
  manifest: import("./simulation_profile.js").SimulationProfileManifest
): boolean {
  return binding.profileId === manifest.profileId
    && binding.profileVersion === manifest.profileVersion
    && binding.inputSchemaVersion === manifest.inputSchemaVersion
    && binding.executionMode === manifest.executionMode
    && sameComponent(binding.rulePack, manifest.rulePack)
    && sameOptionalComponent(binding.predictionModel, manifest.predictionModel)
    && sameOptionalComponent(binding.solver, manifest.solver);
}

function sameOptionalComponent(
  left: import("#shared/simulation").SimulationVersionedComponentReference | undefined,
  right: import("#shared/simulation").SimulationVersionedComponentReference | undefined
): boolean {
  return left === undefined && right === undefined
    || (left !== undefined && right !== undefined && sameComponent(left, right));
}

function sameComponent(
  left: import("#shared/simulation").SimulationVersionedComponentReference,
  right: import("#shared/simulation").SimulationVersionedComponentReference
): boolean {
  return left.id === right.id && left.version === right.version;
}

export function assertSimulationProfileOutputBoundary(
  manifest: import("./simulation_profile.js").SimulationProfileManifest,
  output: Awaited<ReturnType<SimulationTickRunner["advance"]>>
): void {
  const invalidEvent = output.events.find((event) => !matchesPrefix(event.eventType, manifest.eventTypePrefixes));
  if (invalidEvent) {
    throw new SimulationServiceError(
      `simulation profile ${manifest.profileId} emitted undeclared event type ${invalidEvent.eventType}`,
      422
    );
  }
  const invalidMetric = output.metrics.find((metric) => !matchesPrefix(metric.metricKey, manifest.metricKeyPrefixes));
  if (invalidMetric) {
    throw new SimulationServiceError(
      `simulation profile ${manifest.profileId} emitted undeclared metric key ${invalidMetric.metricKey}`,
      422
    );
  }
  const invalidState = output.statePatches.find((state) => !matchesIdentity(state.objectTypeId, manifest.supportedObjectTypeIds));
  if (invalidState) {
    throw new SimulationServiceError(
      `simulation profile ${manifest.profileId} emitted undeclared object type ${invalidState.objectTypeId}`,
      422
    );
  }
  for (const event of output.events) {
    if (event.eventType !== "simulation.decision_option.recommended") continue;
    const actionTypeId = typeof event.payload?.actionTypeId === "string" ? event.payload.actionTypeId : undefined;
    if (!actionTypeId || !matchesIdentity(actionTypeId, manifest.allowedActionTypeIds)) {
      throw new SimulationServiceError(
        `simulation profile ${manifest.profileId} emitted an undeclared recommendation action type`,
        422
      );
    }
  }
}

function matchesPrefix(value: string, prefixes: readonly string[]): boolean {
  return prefixes.includes("*") || prefixes.some((prefix) => value.startsWith(prefix));
}

function matchesIdentity(value: string, identities: readonly string[]): boolean {
  return identities.includes("*") || identities.includes(value);
}
