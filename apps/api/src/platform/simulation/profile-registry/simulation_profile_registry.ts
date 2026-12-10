import type { SimulationProfile, SimulationRunProfileBinding, SimulationScenario } from "#shared/simulation";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import type {
  SimulationProfileCapability,
  SimulationProfileManifest,
  SimulationProfileRegistry,
  SimulationProfileResolution,
  SimulationProfileValidationIssue
} from "./simulation_profile.js";

export function createSimulationProfileRegistry(
  capabilities: readonly SimulationProfileCapability[]
): SimulationProfileRegistry {
  const ordered = [...capabilities];
  const byIdentity = new Map<string, SimulationProfileCapability>();

  for (const capability of ordered) {
    validateManifest(capability.manifest);
    registerIdentity(byIdentity, capability.manifest.profileId, capability);
    for (const alias of capability.manifest.aliases ?? []) {
      registerIdentity(byIdentity, alias, capability);
    }
  }

  return {
    list() {
      return ordered.map((capability) => cloneManifest(capability.manifest));
    },
    resolve(profile) {
      const requestedProfile = normalizeIdentity(profile, "profile");
      const capability = byIdentity.get(requestedProfile);
      return capability ? { capability, requestedProfile } : undefined;
    },
    validateScenario(scenario) {
      const resolution = requireResolution(byIdentity, scenario.profile);
      assertNoValidationIssues(
        resolution.capability.validateScenario?.(scenario) ?? [],
        "simulation scenario is incompatible with its profile"
      );
      assertAllowedActions(resolution.capability.manifest, scenario.allowedActionTypeIds);
      assertRulePack(resolution.capability.manifest, scenario.rulePackId);
    },
    bindingFor(scenario, parametersHash) {
      this.validateScenario(scenario);
      const resolution = requireResolution(byIdentity, scenario.profile);
      return bindingFromManifest(resolution.capability.manifest, parametersHash);
    },
    validateRun(run) {
      if (!run.profile) {
        throw new SimulationServiceError("simulation run does not carry a frozen profile identity", 409);
      }
      const resolution = requireResolution(byIdentity, run.profile);
      assertNoValidationIssues(
        resolution.capability.validateRun?.(run) ?? [],
        "simulation run is incompatible with its profile"
      );
    }
  };
}

export function requireSimulationProfile(
  registry: SimulationProfileRegistry,
  profile: SimulationProfile
): SimulationProfileResolution {
  const resolution = registry.resolve(profile);
  if (!resolution) {
    throw new SimulationServiceError(`simulation profile is not registered: ${String(profile).trim()}`, 422);
  }
  return resolution;
}

export function assertNoValidationIssues(
  issues: readonly SimulationProfileValidationIssue[],
  message: string
): void {
  if (!issues.length) return;
  const detail = issues.map((issue) => `${issue.code}: ${issue.message}`).join("; ");
  throw new SimulationServiceError(`${message}: ${detail}`, 422);
}

function requireResolution(
  byIdentity: ReadonlyMap<string, SimulationProfileCapability>,
  profile: SimulationProfile
): SimulationProfileResolution {
  const requestedProfile = normalizeIdentity(profile, "profile");
  const capability = byIdentity.get(requestedProfile);
  if (!capability) {
    throw new SimulationServiceError(`simulation profile is not registered: ${requestedProfile}`, 422);
  }
  return { capability, requestedProfile };
}

function bindingFromManifest(
  manifest: SimulationProfileManifest,
  parametersHash: string
): SimulationRunProfileBinding {
  return {
    profileId: manifest.profileId,
    profileVersion: manifest.profileVersion,
    inputSchemaVersion: manifest.inputSchemaVersion,
    executionMode: manifest.executionMode,
    rulePack: { ...manifest.rulePack },
    ...(manifest.predictionModel ? { predictionModel: { ...manifest.predictionModel } } : {}),
    ...(manifest.solver ? { solver: { ...manifest.solver } } : {}),
    parametersHash
  };
}

function validateManifest(manifest: SimulationProfileManifest): void {
  normalizeIdentity(manifest.profileId, "profileId");
  normalizeIdentity(manifest.profileVersion, "profileVersion");
  normalizeIdentity(manifest.inputSchemaVersion, "inputSchemaVersion");
  normalizeIdentity(manifest.rulePack.id, "rulePack.id");
  normalizeIdentity(manifest.rulePack.version, "rulePack.version");
  for (const [field, versions] of Object.entries(manifest.exchange ?? {})) {
    if (!Array.isArray(versions) || versions.length === 0) throw new Error(`simulation profile exchange.${field} must be non-empty`);
    for (const version of versions) normalizeIdentity(version, `exchange.${field}`);
    if (new Set(versions).size !== versions.length) throw new Error(`simulation profile exchange.${field} must not contain duplicates`);
  }
  for (const alias of manifest.aliases ?? []) normalizeIdentity(alias, "alias");
  if (manifest.aliases?.includes(manifest.profileId)) {
    throw new Error(`simulation profile ${manifest.profileId} repeats its canonical id as an alias`);
  }
}

function registerIdentity(
  target: Map<string, SimulationProfileCapability>,
  identity: SimulationProfile,
  capability: SimulationProfileCapability
): void {
  const normalized = normalizeIdentity(identity, "profile identity");
  const existing = target.get(normalized);
  if (existing) {
    throw new Error(
      `simulation profile identity ${normalized} is registered by both ${existing.manifest.profileId} and ${capability.manifest.profileId}`
    );
  }
  target.set(normalized, capability);
}

function assertRulePack(manifest: SimulationProfileManifest, requestedRulePackId: string | undefined): void {
  if (!requestedRulePackId || requestedRulePackId === manifest.rulePack.id) return;
  throw new SimulationServiceError(
    `simulation rule pack ${requestedRulePackId} is incompatible with profile ${manifest.profileId}; expected ${manifest.rulePack.id}`,
    422
  );
}

function assertAllowedActions(manifest: SimulationProfileManifest, requested: readonly string[]): void {
  const supported = new Set(manifest.allowedActionTypeIds);
  if (supported.has("*")) return;
  const unsupported = requested.filter((actionTypeId) => !supported.has(actionTypeId));
  if (!unsupported.length) return;
  throw new SimulationServiceError(
    `simulation profile ${manifest.profileId} does not allow action types: ${unsupported.join(", ")}`,
    422
  );
}

function normalizeIdentity(value: string, field: string): string {
  const normalized = value.trim();
  if (!normalized) throw new Error(`simulation profile ${field} is required`);
  return normalized;
}

function cloneManifest(manifest: SimulationProfileManifest): SimulationProfileManifest {
  return {
    ...manifest,
    aliases: manifest.aliases ? [...manifest.aliases] : undefined,
    rulePack: { ...manifest.rulePack },
    predictionModel: manifest.predictionModel ? { ...manifest.predictionModel } : undefined,
    solver: manifest.solver ? { ...manifest.solver } : undefined,
    supportedObjectTypeIds: [...manifest.supportedObjectTypeIds],
    eventTypePrefixes: [...manifest.eventTypePrefixes],
    metricKeyPrefixes: [...manifest.metricKeyPrefixes],
    allowedActionTypeIds: [...manifest.allowedActionTypeIds],
    ...(manifest.exchange ? {
      exchange: {
        requestSchemaVersions: [...manifest.exchange.requestSchemaVersions],
        jobSchemaVersions: [...manifest.exchange.jobSchemaVersions],
        inputSchemaVersions: [...manifest.exchange.inputSchemaVersions],
        projectionSchemaVersions: [...manifest.exchange.projectionSchemaVersions]
      }
    } : {})
  };
}
