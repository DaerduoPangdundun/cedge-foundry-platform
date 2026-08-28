import type { PlatformAgentDraftRecord, PlatformAgentRunRequest } from "#shared/agents";
import type {
  PlatformAgentRuntimeKernelPlugin,
  PlatformAgentRuntimeProfileCapabilities
} from "./platform_agent_runtime_kernel.js";

export const PLATFORM_AGENT_RUNTIME_PROFILE_PLUGIN_ID = "foundry.runtime-profile";

export type PlatformAgentRuntimeProfileId =
  | "standard"
  | "evidence_first"
  | "assist"
  | "headless_job"
  | "test_harness"
  | (string & {});

export interface PlatformAgentRuntimeProfile {
  id: PlatformAgentRuntimeProfileId;
  plugins: readonly PlatformAgentRuntimeKernelPlugin[];
}

export interface PlatformAgentRuntimeProfileDefinition {
  id: PlatformAgentRuntimeProfileId;
  capabilities: PlatformAgentRuntimeProfileCapabilities;
  plugins?: readonly PlatformAgentRuntimeKernelPlugin[];
}

export interface PlatformAgentRuntimeProfileRegistry {
  resolve(id: PlatformAgentRuntimeProfileId): PlatformAgentRuntimeProfileDefinition | undefined;
  list(): readonly PlatformAgentRuntimeProfileDefinition[];
}

export interface PlatformAgentRuntimeProfileContext {
  draft: PlatformAgentDraftRecord;
  request: PlatformAgentRunRequest;
}

export type PlatformAgentRuntimeProfileFactory = (
  context: PlatformAgentRuntimeProfileContext
) => PlatformAgentRuntimeProfile | Promise<PlatformAgentRuntimeProfile>;

const RESOLVED_RUNTIME_PROFILE = Symbol("resolved-platform-agent-runtime-profile");

export interface ResolvedPlatformAgentRuntimeProfile extends PlatformAgentRuntimeProfile {
  readonly capabilities: PlatformAgentRuntimeProfileCapabilities;
  readonly [RESOLVED_RUNTIME_PROFILE]: true;
}

const BUILT_IN_PROFILE_CAPABILITIES = [
  {
    id: "standard",
    execution: "standard",
    interaction: "interactive",
    durableSession: "required",
    resume: "supported",
    writeGovernance: "proposal_only"
  },
  {
    id: "evidence_first",
    execution: "evidence_first",
    interaction: "interactive",
    durableSession: "required",
    resume: "supported",
    writeGovernance: "proposal_only"
  },
  {
    id: "assist",
    execution: "assist",
    interaction: "interactive",
    durableSession: "required",
    resume: "supported",
    writeGovernance: "proposal_only"
  },
  {
    id: "headless_job",
    execution: "headless_job",
    interaction: "batch",
    durableSession: "required",
    resume: "required",
    writeGovernance: "proposal_only"
  },
  {
    id: "test_harness",
    execution: "test_harness",
    interaction: "batch",
    durableSession: "required",
    resume: "supported",
    writeGovernance: "proposal_only"
  }
] as const satisfies readonly PlatformAgentRuntimeProfileCapabilities[];

function validatedCapabilities(
  id: string,
  capabilities: PlatformAgentRuntimeProfileCapabilities
): PlatformAgentRuntimeProfileCapabilities {
  if (capabilities.id !== id) throw new Error(`Agent runtime profile ${id} capability id mismatch`);
  if (![
    "standard",
    "evidence_first",
    "assist",
    "headless_job",
    "test_harness",
    "custom"
  ].includes(capabilities.execution)) {
    throw new Error(`Agent runtime profile ${id} has invalid execution capability`);
  }
  if (capabilities.interaction !== "interactive" && capabilities.interaction !== "batch") {
    throw new Error(`Agent runtime profile ${id} has invalid interaction capability`);
  }
  if (capabilities.durableSession !== "required") {
    throw new Error(`Agent runtime profile ${id} must require durable sessions`);
  }
  if (!(["unsupported", "supported", "required"] as const).includes(capabilities.resume)) {
    throw new Error(`Agent runtime profile ${id} has invalid resume capability`);
  }
  if (capabilities.writeGovernance !== "proposal_only") {
    throw new Error(`Agent runtime profile ${id} must preserve proposal-only write governance`);
  }
  return Object.freeze({ ...capabilities });
}

function frozenDefinition(
  definition: PlatformAgentRuntimeProfileDefinition
): PlatformAgentRuntimeProfileDefinition {
  const id = definition.id.trim();
  if (!id) throw new Error("Agent runtime profile definition id is required");
  return Object.freeze({
    id,
    capabilities: validatedCapabilities(id, definition.capabilities),
    plugins: Object.freeze([...(definition.plugins ?? [])])
  });
}

export function createPlatformAgentRuntimeProfileRegistry(
  customDefinitions: readonly PlatformAgentRuntimeProfileDefinition[] = []
): PlatformAgentRuntimeProfileRegistry {
  const definitions = new Map<string, PlatformAgentRuntimeProfileDefinition>();
  const builtIns = BUILT_IN_PROFILE_CAPABILITIES.map((capabilities) => ({
    id: capabilities.id,
    capabilities: { ...capabilities },
    plugins: []
  }));
  for (const candidate of [...builtIns, ...customDefinitions]) {
    const definition = frozenDefinition(candidate);
    if (definitions.has(definition.id)) {
      throw new Error(`Agent runtime profile ${definition.id} is registered more than once`);
    }
    definitions.set(definition.id, definition);
  }
  const ordered = Object.freeze([...definitions.values()]);
  return Object.freeze({
    resolve: (id: PlatformAgentRuntimeProfileId) => definitions.get(id),
    list: () => ordered
  });
}

export const defaultPlatformAgentRuntimeProfileRegistry = createPlatformAgentRuntimeProfileRegistry();

function runtimeProfilePlugin(
  capabilities: PlatformAgentRuntimeProfileCapabilities
): PlatformAgentRuntimeKernelPlugin {
  return {
    id: PLATFORM_AGENT_RUNTIME_PROFILE_PLUGIN_ID,
    setup: (context) => context.provide("runtime.profile", capabilities)
  };
}

export function defaultPlatformAgentRuntimeProfile(
  context: PlatformAgentRuntimeProfileContext
): PlatformAgentRuntimeProfile {
  return {
    id: context.draft.executionMode === "evidence_first"
      ? "evidence_first"
      : context.draft.agentType === "assist"
        ? "assist"
        : "standard",
    plugins: []
  };
}

export function validatePlatformAgentRuntimeProfile(
  profile: PlatformAgentRuntimeProfile | ResolvedPlatformAgentRuntimeProfile,
  registry: PlatformAgentRuntimeProfileRegistry = defaultPlatformAgentRuntimeProfileRegistry
): ResolvedPlatformAgentRuntimeProfile {
  if (RESOLVED_RUNTIME_PROFILE in profile) return profile;
  const id = profile.id.trim();
  if (!id) throw new Error("Agent runtime profile id is required");
  const definition = registry.resolve(id);
  if (!definition) throw new Error(`Agent runtime profile ${id} is not registered`);
  const plugins = [...(definition.plugins ?? []), ...profile.plugins];
  const pluginIds = new Set<string>();
  for (const plugin of plugins) {
    const pluginId = plugin.id.trim();
    if (!pluginId) throw new Error(`Agent runtime profile ${id} contains a plugin without an id`);
    if (pluginId === PLATFORM_AGENT_RUNTIME_PROFILE_PLUGIN_ID) {
      throw new Error(`Agent runtime profile ${id} cannot replace the profile capability service`);
    }
    if (pluginIds.has(pluginId)) {
      throw new Error(`Agent runtime profile ${id} contains duplicate plugin ${pluginId}`);
    }
    pluginIds.add(pluginId);
  }
  return Object.freeze({
    id,
    capabilities: definition.capabilities,
    plugins: Object.freeze([runtimeProfilePlugin(definition.capabilities), ...plugins]),
    [RESOLVED_RUNTIME_PROFILE]: true as const
  });
}

export async function resolvePlatformAgentRuntimeProfile(
  context: PlatformAgentRuntimeProfileContext,
  factory?: PlatformAgentRuntimeProfileFactory,
  registry: PlatformAgentRuntimeProfileRegistry = defaultPlatformAgentRuntimeProfileRegistry
): Promise<ResolvedPlatformAgentRuntimeProfile> {
  const profile = await (factory?.(context) ?? defaultPlatformAgentRuntimeProfile(context));
  return validatePlatformAgentRuntimeProfile(profile, registry);
}
