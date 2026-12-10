import type {
  SimulationExchangeProfileBinding,
  SimulationPreviewExchangeRequest,
  SimulationPreviewExchangeResponse
} from "#shared/simulation";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformObjectService } from "../../../core/runtime/platform_runtime_services.js";
import { simulationCapabilityProfileDigest } from "../profile-registry/simulation_profile_contract.js";
import type { SimulationProfileManifest } from "../profile-registry/simulation_profile.js";

export interface SimulationPreviewExchangeAdapter {
  readonly profileId: string;
  readonly manifest: SimulationProfileManifest;
  preview(options: {
    request: SimulationPreviewExchangeRequest<any>;
    objects: Pick<PlatformObjectService, "getSavedObjectSet">;
    access: PlatformObjectSetAccessRequest;
  }): Promise<SimulationPreviewExchangeResponse<any>>;
  prepareRun(options: {
    request: SimulationPreviewExchangeRequest<any>;
    objects: Pick<PlatformObjectService, "getSavedObjectSet">;
    access: PlatformObjectSetAccessRequest;
  }): Promise<SimulationExchangeRunPlan>;
}

export interface SimulationExchangeRunPlan {
  readonly preview: SimulationPreviewExchangeResponse<any>;
  readonly scenario: {
    readonly name: string;
    readonly description: string;
    readonly profileId: string;
    readonly projectId: string;
    readonly frozenAt: string;
    readonly savedObjectSetId: string;
    readonly parameters: Record<string, unknown>;
  };
}

export class SimulationPreviewExchangeDispatcher {
  readonly #adapters: ReadonlyMap<string, SimulationPreviewExchangeAdapter>;

  constructor(adapters: readonly SimulationPreviewExchangeAdapter[]) {
    const byProfile = new Map<string, SimulationPreviewExchangeAdapter>();
    for (const adapter of adapters) {
      if (!adapter.profileId.trim()) throw new Error("simulation exchange adapter profileId is required");
      if (adapter.manifest.profileId !== adapter.profileId) throw new Error(`simulation exchange adapter ${adapter.profileId} manifest identity diverges`);
      if (!adapter.manifest.exchange) throw new Error(`simulation exchange adapter ${adapter.profileId} has no compatibility contract`);
      if (byProfile.has(adapter.profileId)) throw new Error(`duplicate simulation exchange adapter ${adapter.profileId}`);
      byProfile.set(adapter.profileId, adapter);
    }
    this.#adapters = byProfile;
  }

  async preview(options: {
    request: SimulationPreviewExchangeRequest<any>;
    objects: Pick<PlatformObjectService, "getSavedObjectSet">;
    access: PlatformObjectSetAccessRequest;
  }): Promise<SimulationPreviewExchangeResponse<any>> {
    const profileId = options.request?.scenario?.profileId;
    if (typeof profileId !== "string" || !profileId.trim()) throw new Error("simulation exchange profileId is required");
    const adapter = this.#adapters.get(profileId);
    if (!adapter) throw new Error(`no simulation exchange adapter is registered for ${profileId}`);
    assertCompatibleExchangeRequest(options.request, adapter.manifest);
    const response = await adapter.preview(options);
    assertCompatibleExchangeResponse(options.request.simulationBinding, response, adapter.manifest);
    return response;
  }

  async prepareRun(options: {
    request: SimulationPreviewExchangeRequest<any>;
    objects: Pick<PlatformObjectService, "getSavedObjectSet">;
    access: PlatformObjectSetAccessRequest;
  }): Promise<SimulationExchangeRunPlan> {
    const profileId = options.request?.scenario?.profileId;
    if (typeof profileId !== "string" || !profileId.trim()) throw new Error("simulation exchange profileId is required");
    const adapter = this.#adapters.get(profileId);
    if (!adapter) throw new Error(`no simulation exchange adapter is registered for ${profileId}`);
    assertCompatibleExchangeRequest(options.request, adapter.manifest);
    const plan = await adapter.prepareRun(options);
    assertCompatibleExchangeResponse(options.request.simulationBinding, plan.preview, adapter.manifest);
    return plan;
  }

  profileIds(): readonly string[] {
    return [...this.#adapters.keys()].sort();
  }

  assertJobSchema(profileId: string, schemaVersion: string): void {
    const adapter = this.#adapters.get(profileId);
    if (!adapter) throw new Error(`no simulation exchange adapter is registered for ${profileId}`);
    if (!adapter.manifest.exchange?.jobSchemaVersions.includes(schemaVersion)) {
      throw new Error(`Simulation exchange job schemaVersion ${schemaVersion} is not supported by ${profileId}`);
    }
  }
}

function assertCompatibleExchangeRequest(
  request: SimulationPreviewExchangeRequest,
  manifest: SimulationProfileManifest
): void {
  const contract = manifest.exchange;
  if (!contract) throw new Error(`Simulation profile ${manifest.profileId} does not declare an exchange compatibility contract`);
  const binding = request.simulationBinding;
  if (!binding || binding.schemaVersion !== "platform.simulation-profile-binding/v1") {
    throw new Error("Simulation exchange requires a versioned simulationBinding");
  }
  if (binding.profileId !== manifest.profileId || request.scenario.profileId !== manifest.profileId) {
    throw new Error("Simulation exchange profile identity diverges from the registered adapter");
  }
  if (binding.profileVersion !== manifest.profileVersion) {
    throw new Error(`Simulation exchange profileVersion is incompatible; expected ${manifest.profileVersion}`);
  }
  const digest = simulationCapabilityProfileDigest(manifest);
  if (binding.manifestDigest !== digest) {
    throw new Error(`Simulation exchange manifest digest is stale for ${manifest.profileId}`);
  }
  if (!contract.requestSchemaVersions.includes(request.schemaVersion)) {
    throw new Error(`Simulation exchange schemaVersion ${request.schemaVersion} is not supported by ${manifest.profileId}`);
  }
  if (binding.inputSchemaVersion !== request.scenario.inputSchemaVersion
    || !contract.inputSchemaVersions.includes(request.scenario.inputSchemaVersion)) {
    throw new Error(`Simulation exchange inputSchemaVersion ${request.scenario.inputSchemaVersion} is incompatible with ${manifest.profileId}`);
  }
  assertSameIdentities(binding.actionTypeIds, manifest.allowedActionTypeIds, "Simulation exchange ActionTypes diverge from the registered profile");
  if (!Array.isArray(binding.acceptedProjectionSchemaVersions) || binding.acceptedProjectionSchemaVersions.length === 0) {
    throw new Error("Simulation exchange must declare at least one accepted projection schema version");
  }
}

function assertCompatibleExchangeResponse(
  binding: SimulationExchangeProfileBinding,
  response: SimulationPreviewExchangeResponse,
  manifest: SimulationProfileManifest
): void {
  const projectionSchemaVersion = response.projection.schemaVersion;
  if (!manifest.exchange?.projectionSchemaVersions.includes(projectionSchemaVersion)) {
    throw new Error(`Simulation adapter emitted undeclared projection schemaVersion ${projectionSchemaVersion}`);
  }
  if (!binding.acceptedProjectionSchemaVersions.includes(projectionSchemaVersion)) {
    throw new Error(`Simulation caller does not accept projection schemaVersion ${projectionSchemaVersion}`);
  }
}

function assertSameIdentities(left: readonly string[], right: readonly string[], message: string): void {
  const normalized = (values: readonly string[]) => [...new Set(values)].sort().join("\u0000");
  if (normalized(left) !== normalized(right)) throw new Error(message);
}
