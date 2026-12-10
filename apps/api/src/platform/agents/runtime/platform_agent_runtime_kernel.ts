import type { RegisteredToolDescriptor } from "#shared";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentResourceType,
  PlatformAgentToolBinding
} from "#shared/agents";
import type { PlatformAgentRuntimeProgressEvent } from "./platform_agent_runtime_types.js";
import type { PlatformAgentRuntimeSession } from "./platform_agent_runtime_session.js";

export type PlatformAgentRuntimeKernelDisposer = () => void | Promise<void>;

export interface PlatformAgentRuntimeKernelServiceMap {
  "session.events": PlatformAgentRuntimeSession;
  "runtime.profile": PlatformAgentRuntimeProfileCapabilities;
}

export interface PlatformAgentRuntimeProfileCapabilities {
  id: string;
  execution: "standard" | "evidence_first" | "assist" | "headless_job" | "test_harness" | "custom";
  interaction: "interactive" | "batch";
  durableSession: "required";
  resume: "unsupported" | "supported" | "required";
  writeGovernance: "proposal_only";
}

export interface PlatformAgentRuntimeKernelEventMap {
  "runtime/progress": PlatformAgentRuntimeProgressEvent;
  "model/pre-request": {
    turn: number;
    messageCount: number;
    configuredToolNames: string[];
    stagedToolNames: string[];
  };
  "model/post-response": {
    turn: number;
    finishReason?: string;
    toolCallCount: number;
  };
  "tool/post-result": {
    turn: number;
    toolName: string;
    toolCallId: string;
    ok: boolean;
    error?: string;
  };
  "runtime/stopping": {
    status: "completed" | "failed" | "incomplete" | "canceled";
    error?: string;
  };
}

export type PlatformAgentRuntimeKernelEventName = keyof PlatformAgentRuntimeKernelEventMap;
export type PlatformAgentRuntimeKernelEventObserver<K extends PlatformAgentRuntimeKernelEventName> = (
  payload: Readonly<PlatformAgentRuntimeKernelEventMap[K]>,
  scope: Readonly<PlatformAgentRuntimeKernelScope>
) => void | Promise<void>;

export interface PlatformAgentRuntimeKernelScope {
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  actor?: string;
  organizationId?: string;
  spaceId?: string;
}

export interface PlatformAgentRuntimeKernelToolExecution {
  scope: Readonly<PlatformAgentRuntimeKernelScope>;
  draft: PlatformAgentDraftRecord;
  toolName: string;
  providerToolName: string;
  toolCallId: string;
  descriptor: RegisteredToolDescriptor;
  binding: PlatformAgentToolBinding;
  arguments: Readonly<Record<string, unknown>>;
  input: Readonly<Record<string, unknown>>;
  signal?: AbortSignal;
}

export interface PlatformAgentRuntimeKernelToolDecision {
  kind: "allow" | "deny";
  reason?: string;
  pluginId?: string;
}

export type PlatformAgentRuntimeKernelToolGuard = (
  execution: Readonly<PlatformAgentRuntimeKernelToolExecution>
) => string | undefined | Promise<string | undefined>;

export type PlatformAgentRuntimeKernelProgressObserver = (
  event: Readonly<PlatformAgentRuntimeProgressEvent>,
  scope: Readonly<PlatformAgentRuntimeKernelScope>
) => void | Promise<void>;

export interface PlatformAgentRuntimeKernelPluginContext {
  readonly pluginId: string;
  readonly profileId: string;
  readonly scope: Readonly<PlatformAgentRuntimeKernelScope>;
  guardTool(guard: PlatformAgentRuntimeKernelToolGuard): PlatformAgentRuntimeKernelDisposer;
  observeProgress(observer: PlatformAgentRuntimeKernelProgressObserver): PlatformAgentRuntimeKernelDisposer;
  on<K extends PlatformAgentRuntimeKernelEventName>(
    event: K,
    observer: PlatformAgentRuntimeKernelEventObserver<K>
  ): PlatformAgentRuntimeKernelDisposer;
  provide<K extends keyof PlatformAgentRuntimeKernelServiceMap>(
    service: K,
    value: PlatformAgentRuntimeKernelServiceMap[K]
  ): PlatformAgentRuntimeKernelDisposer;
  effect(disposer: PlatformAgentRuntimeKernelDisposer): PlatformAgentRuntimeKernelDisposer;
}

export interface PlatformAgentRuntimeKernelPlugin {
  id: string;
  requires?: readonly string[];
  setup(
    context: PlatformAgentRuntimeKernelPluginContext
  ): void | PlatformAgentRuntimeKernelDisposer | Promise<void | PlatformAgentRuntimeKernelDisposer>;
}

export interface PlatformAgentRuntimeKernel {
  readonly scope: Readonly<PlatformAgentRuntimeKernelScope>;
  readonly profileId: string;
  readonly pluginIds: readonly string[];
  checkpoint(): Promise<void>;
  progress(event: PlatformAgentRuntimeProgressEvent): Promise<void>;
  emit<K extends PlatformAgentRuntimeKernelEventName>(
    event: K,
    payload: PlatformAgentRuntimeKernelEventMap[K]
  ): Promise<void>;
  service<K extends keyof PlatformAgentRuntimeKernelServiceMap>(
    service: K
  ): PlatformAgentRuntimeKernelServiceMap[K] | undefined;
  requireService<K extends keyof PlatformAgentRuntimeKernelServiceMap>(
    service: K
  ): PlatformAgentRuntimeKernelServiceMap[K];
  authorizeTool(
    execution: Omit<PlatformAgentRuntimeKernelToolExecution, "scope" | "signal">
  ): Promise<PlatformAgentRuntimeKernelToolDecision>;
  dispose(): Promise<void>;
}

export interface PlatformAgentRuntimeKernelOptions {
  scope: PlatformAgentRuntimeKernelScope;
  profileId?: string;
  plugins?: readonly PlatformAgentRuntimeKernelPlugin[];
  signal?: AbortSignal;
  checkpoint?: () => Promise<void>;
  progress?: (event: PlatformAgentRuntimeProgressEvent) => Promise<void>;
}

interface MountedPlugin {
  id: string;
  effects: PlatformAgentRuntimeKernelDisposer[];
}

interface RegisteredToolGuard {
  pluginId: string;
  guard: PlatformAgentRuntimeKernelToolGuard;
}

interface RegisteredProgressObserver {
  pluginId: string;
  observer: PlatformAgentRuntimeKernelProgressObserver;
}

interface RegisteredKernelEventObserver<K extends PlatformAgentRuntimeKernelEventName = PlatformAgentRuntimeKernelEventName> {
  pluginId: string;
  event: K;
  observer: PlatformAgentRuntimeKernelEventObserver<K>;
}

interface RegisteredKernelService<K extends keyof PlatformAgentRuntimeKernelServiceMap = keyof PlatformAgentRuntimeKernelServiceMap> {
  pluginId: string;
  service: K;
  value: PlatformAgentRuntimeKernelServiceMap[K];
}

type AnyRegisteredKernelService = {
  [K in keyof PlatformAgentRuntimeKernelServiceMap]: RegisteredKernelService<K>;
}[keyof PlatformAgentRuntimeKernelServiceMap];

function pluginId(value: string): string {
  const normalized = value.trim();
  if (!normalized) throw new Error("Agent runtime kernel plugin id is required");
  return normalized;
}

function orderedPlugins(
  plugins: readonly PlatformAgentRuntimeKernelPlugin[]
): PlatformAgentRuntimeKernelPlugin[] {
  const byId = new Map<string, PlatformAgentRuntimeKernelPlugin>();
  for (const plugin of plugins) {
    const id = pluginId(plugin.id);
    if (byId.has(id)) throw new Error(`Duplicate Agent runtime kernel plugin: ${id}`);
    byId.set(id, { ...plugin, id });
  }
  for (const plugin of byId.values()) {
    for (const requirement of plugin.requires ?? []) {
      const requiredId = pluginId(requirement);
      if (!byId.has(requiredId)) {
        throw new Error(`Agent runtime kernel plugin ${plugin.id} requires missing plugin ${requiredId}`);
      }
    }
  }

  const pending = Array.from(byId.values());
  const mounted = new Set<string>();
  const ordered: PlatformAgentRuntimeKernelPlugin[] = [];
  while (pending.length) {
    const index = pending.findIndex((plugin) =>
      (plugin.requires ?? []).every((requirement) => mounted.has(pluginId(requirement)))
    );
    if (index < 0) {
      throw new Error(`Agent runtime kernel plugin dependency cycle: ${pending.map((plugin) => plugin.id).join(", ")}`);
    }
    const [next] = pending.splice(index, 1);
    if (!next) continue;
    ordered.push(next);
    mounted.add(next.id);
  }
  return ordered;
}

function once(disposer: PlatformAgentRuntimeKernelDisposer): PlatformAgentRuntimeKernelDisposer {
  let active = true;
  return async () => {
    if (!active) return;
    active = false;
    await disposer();
  };
}

async function disposeEffects(effects: PlatformAgentRuntimeKernelDisposer[]): Promise<void> {
  const failures: unknown[] = [];
  for (let index = effects.length - 1; index >= 0; index -= 1) {
    try {
      await effects[index]?.();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length) {
    throw new AggregateError(failures, "Agent runtime kernel plugin disposal failed");
  }
}

function abortReason(signal: AbortSignal | undefined): Error | undefined {
  if (!signal?.aborted) return undefined;
  return signal.reason instanceof Error ? signal.reason : new Error("agent runtime aborted");
}

function progressSnapshot(
  event: PlatformAgentRuntimeProgressEvent
): Readonly<PlatformAgentRuntimeProgressEvent> {
  return Object.freeze({
    ...event,
    ...(event.metadata ? { metadata: Object.freeze({ ...event.metadata }) } : {})
  });
}

function immutableEventPayload<K extends PlatformAgentRuntimeKernelEventName>(
  payload: PlatformAgentRuntimeKernelEventMap[K]
): Readonly<PlatformAgentRuntimeKernelEventMap[K]> {
  return deepFreezeKernelValue(JSON.parse(JSON.stringify(payload)) as PlatformAgentRuntimeKernelEventMap[K]);
}

function deepFreezeKernelValue<T>(value: T): T {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const nested of Object.values(value as Record<string, unknown>)) deepFreezeKernelValue(nested);
  return value;
}

export async function createPlatformAgentRuntimeKernel(
  options: PlatformAgentRuntimeKernelOptions
): Promise<PlatformAgentRuntimeKernel> {
  const scope = Object.freeze({ ...options.scope });
  const profileId = options.profileId?.trim() || "standard";
  const toolGuards: RegisteredToolGuard[] = [];
  const progressObservers: RegisteredProgressObserver[] = [];
  const eventObservers: RegisteredKernelEventObserver[] = [];
  const services = new Map<keyof PlatformAgentRuntimeKernelServiceMap, AnyRegisteredKernelService>();
  const mountedPlugins: MountedPlugin[] = [];
  let disposed = false;

  const removeRegistration = <T>(registrations: T[], registration: T): PlatformAgentRuntimeKernelDisposer =>
    once(() => {
      const index = registrations.indexOf(registration);
      if (index >= 0) registrations.splice(index, 1);
    });

  try {
    for (const plugin of orderedPlugins(options.plugins ?? [])) {
      const mounted: MountedPlugin = { id: plugin.id, effects: [] };
      const registerEffect = (disposer: PlatformAgentRuntimeKernelDisposer): PlatformAgentRuntimeKernelDisposer => {
        const registered = once(disposer);
        mounted.effects.push(registered);
        return registered;
      };
      const context: PlatformAgentRuntimeKernelPluginContext = {
        pluginId: plugin.id,
        profileId,
        scope,
        guardTool: (guard) => {
          const registration = { pluginId: plugin.id, guard };
          toolGuards.push(registration);
          return registerEffect(removeRegistration(toolGuards, registration));
        },
        observeProgress: (observer) => {
          const registration = { pluginId: plugin.id, observer };
          progressObservers.push(registration);
          return registerEffect(removeRegistration(progressObservers, registration));
        },
        on: (event, observer) => {
          const registration = {
            pluginId: plugin.id,
            event,
            observer
          } as RegisteredKernelEventObserver;
          eventObservers.push(registration);
          return registerEffect(removeRegistration(eventObservers, registration));
        },
        provide: <K extends keyof PlatformAgentRuntimeKernelServiceMap>(
          service: K,
          value: PlatformAgentRuntimeKernelServiceMap[K]
        ) => {
          const existing = services.get(service);
          if (existing) {
            throw new Error(`Agent runtime kernel service ${service} is already provided by ${existing.pluginId}`);
          }
          const registration: RegisteredKernelService<K> = { pluginId: plugin.id, service, value };
          services.set(service, registration as AnyRegisteredKernelService);
          return registerEffect(() => {
            if (services.get(service) === registration) services.delete(service);
          });
        },
        effect: registerEffect
      };
      mountedPlugins.push(mounted);
      const pluginDisposer = await plugin.setup(context);
      if (pluginDisposer) registerEffect(pluginDisposer);
    }
  } catch (error) {
    const effects = mountedPlugins.flatMap((plugin) => plugin.effects);
    try {
      await disposeEffects(effects);
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        "Agent runtime kernel plugin setup failed and rollback was incomplete"
      );
    }
    throw error;
  }

  const emit = async <K extends PlatformAgentRuntimeKernelEventName>(
    event: K,
    payload: PlatformAgentRuntimeKernelEventMap[K]
  ): Promise<void> => {
    if (disposed) throw new Error("Agent runtime kernel is disposed");
    const snapshot = immutableEventPayload(payload);
    for (const registration of [...eventObservers]) {
      if (registration.event !== event) continue;
      await (registration.observer as PlatformAgentRuntimeKernelEventObserver<K>)(snapshot, scope);
    }
  };

  const service = <K extends keyof PlatformAgentRuntimeKernelServiceMap>(
    serviceName: K
  ): PlatformAgentRuntimeKernelServiceMap[K] | undefined =>
    services.get(serviceName)?.value as PlatformAgentRuntimeKernelServiceMap[K] | undefined;

  const requireService = <K extends keyof PlatformAgentRuntimeKernelServiceMap>(
    serviceName: K
  ): PlatformAgentRuntimeKernelServiceMap[K] => {
    const value = service(serviceName);
    if (value === undefined) throw new Error(`Agent runtime kernel service ${serviceName} is not available`);
    return value;
  };

  return {
    scope,
    profileId,
    pluginIds: Object.freeze(mountedPlugins.map((plugin) => plugin.id)),
    checkpoint: async () => {
      if (disposed) throw new Error("Agent runtime kernel is disposed");
      const aborted = abortReason(options.signal);
      if (aborted) throw aborted;
      await options.checkpoint?.();
      const abortedAfterCheckpoint = abortReason(options.signal);
      if (abortedAfterCheckpoint) throw abortedAfterCheckpoint;
    },
    progress: async (event) => {
      if (disposed) throw new Error("Agent runtime kernel is disposed");
      const runtimeSessionId = services.get("session.events")?.value.id;
      const runtimeProfileId = services.get("runtime.profile")?.value.id ?? profileId;
      const snapshot = progressSnapshot({
        ...event,
        metadata: {
          ...(event.metadata ?? {}),
          runtimeProfileId,
          ...(runtimeSessionId ? { runtimeSessionId } : {})
        }
      });
      await options.progress?.(snapshot);
      for (const registration of [...progressObservers]) {
        await registration.observer(snapshot, scope);
      }
      await emit("runtime/progress", snapshot);
    },
    emit,
    service,
    requireService,
    authorizeTool: async (execution) => {
      if (disposed) {
        return { kind: "deny", reason: "Agent runtime kernel is disposed." };
      }
      const aborted = abortReason(options.signal);
      if (aborted) throw aborted;
      const scopedExecution: PlatformAgentRuntimeKernelToolExecution = Object.freeze({
        ...execution,
        scope,
        arguments: Object.freeze({ ...execution.arguments }),
        input: Object.freeze({ ...execution.input }),
        signal: options.signal
      });
      for (const registration of [...toolGuards]) {
        try {
          const reason = (await registration.guard(scopedExecution))?.trim();
          if (reason) return { kind: "deny", reason, pluginId: registration.pluginId };
        } catch {
          return {
            kind: "deny",
            reason: `Agent runtime policy guard ${registration.pluginId} failed closed.`,
            pluginId: registration.pluginId
          };
        }
      }
      return { kind: "allow" };
    },
    dispose: async () => {
      if (disposed) return;
      disposed = true;
      const effects = mountedPlugins.flatMap((plugin) => plugin.effects);
      await disposeEffects(effects);
    }
  };
}
