/** Serializable business contracts shared by MCP, HTTP and internal callers. */
import type { ToolRunFailure } from "./tools.js";

export type PlatformOperationCredentialSource = "verified_session" | "api_key" | "function_runtime" | "mcp_oauth";
export type PlatformOperationOwnerKind = "platform" | "application" | "plugin";
export type PlatformOperationSurface = "mcp" | "http" | "agent" | "workflow" | "application";
export type PlatformOperationEffect =
  | "read" | "compute" | "cancel" | "draft" | "proposal" | "confirm" | "publish" | "execute" | "external_writeback";

export const PLATFORM_OPERATION_GOVERNANCE_STATUSES = {
  propose: ["proposed"], preview: ["previewed"], confirm: ["approved"],
  execute: ["blocked", "waiting_enablement", "waiting_executor", "ready_for_retry", "executed", "failed", "reverted"]
} as const;
export type PlatformOperationGovernanceAction = keyof typeof PLATFORM_OPERATION_GOVERNANCE_STATUSES;
export type PlatformOperationGovernanceStatus = typeof PLATFORM_OPERATION_GOVERNANCE_STATUSES[PlatformOperationGovernanceAction][number];

/** Synchronous domain commands retain their native receipt and state vocabulary. */
export interface PlatformOperationNativeCommand {
  provider: string;
  action: string;
  statuses: string[];
}
export interface PlatformOperationNativeCommandReceipt {
  command: { provider: string; action: string; receiptId: string; status: string; occurredAt: string };
}

export interface PlatformOperationOwner {
  kind: PlatformOperationOwnerKind;
  id: string;
  version?: string;
}

/** Actual business target, separate from an application's publication context. */
export type PlatformOperationTarget =
  | { kind: "project"; resourceId?: never; resourceType?: never }
  | { kind: "ontology_resource"; resourceKind: "action_type" | "object_type" | "link_type" | "interface"; resourceId: string; resourceType?: never }
  | { kind: "project_resource"; resourceId: string; resourceType: string }
  | { kind: "data_connection_source"; resourceId: string; resourceType: "data-connection-source"; sourceId: string };

export type PlatformOperationSdkPinValue = string | number | boolean | null;
/** Public exact domain witness; it contains no credentials or editable provider configuration. */
export interface PlatformOperationSdkAuthoritySnapshot {
  provider: string;
  revision: string;
  values: Record<string, PlatformOperationSdkPinValue>;
}
export interface PlatformOperationSdkGrant {
  authoritySnapshot: PlatformOperationSdkAuthoritySnapshot;
  requestPins: Record<string, PlatformOperationSdkPinValue>;
}
/** Only actual project resources belong in the HTTP resource ACL scope. */
export function platformOperationTargetResourceScope(target: PlatformOperationTarget): {resourceId?: string; resourceType?: string} {
  return target.kind === "project_resource" || target.kind === "data_connection_source"
    ? {resourceId: target.resourceId, resourceType: target.resourceType} : {};
}

/** Current domain installation grant, independent of the global handler activation generation. */
export interface PlatformOperationScopeAuthority { provider: string; revision: string }

/** A native completion contract, distinct from durable admission and its queued receipt. */
export interface PlatformOperationCompletionDefinition {
  provider: string;
  version: string;
  outputSchema: Record<string, unknown>;
  /** Finite access lifetime; the actual native credential may require a shorter TTL. */
  maxTtlMs: number;
  /** Native results are reopened on delivery; ephemeral completion must never acquire a saved payload/ref. */
  retention: "native" | "ephemeral";
}

export interface PlatformOperationDefinition {
  scopeAuthority?: { provider: string };
  operationId: string;
  /** Explicit stable, owner-qualified name, including the API major version. */
  apiName: string;
  version: string;
  owner: PlatformOperationOwner;
  title: string;
  description: string;
  effect: PlatformOperationEffect;
  execution: "sync" | "job";
  scope: "project" | "tenant";
  /** Omission preserves the original read-access contract. */
  projectAccess?: "read" | "write";
  /** Optional restriction for operations that cannot preserve delegated credential limits in background work. */
  allowedPrincipalSources?: PlatformOperationCredentialSource[];
  /** Only these domain-owned task lifecycle actions are supported. */
  job?: { provider: string; action: "submit" | "retry" | "cancel"; completion?: PlatformOperationCompletionDefinition };
  /** Domain-governed stages return native receipts; admission is distinct from completed execution. */
  governance?: { provider: string; action: PlatformOperationGovernanceAction };
  /** A native synchronous mutation, distinct from approval stages and durable jobs. */
  nativeCommand?: PlatformOperationNativeCommand;
  /** When present, invocation must bind an exact resource of one of these types. */
  resourceTypes?: string[];
  /** An exact resource context is required even when the operation supports every resource type. */
  resourceRequired?: boolean;
  /** Explicit SDK opt-in; the owning domain must authorize the exact target. */
  sdk?: { target: PlatformOperationTarget["kind"]; authority?: {provider: string}; requestPins?: Record<string, string>;
    /** Omission retains active-only targets; additional native states need an explicit domain resolver. */
    resourceStates?: Array<"active" | "draft"> };
  /** Custom result policy can bind saved output to a publication or other domain witness. */
  resultAccess?: "same_authorized_input" | "custom";
  /** Inline-only delivery for sources without durable result authority. Omission preserves saved results. */
  resultRetention?: "ephemeral";
  /** Whether the business operation can interact with systems outside this platform. */
  externalInteraction?: boolean;
  requiredPermissions: string[];
  surfaces: PlatformOperationSurface[];
  /** Trusted registration policy only; the registry permits a bounded exception
   * solely for the native project-file upload chunk contract. Never caller input. */
  inputByteLimit?: number;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
}

export const PLATFORM_OPERATION_JOB_STATUSES = [
  "queued", "running", "waiting", "retry_wait", "completed", "rejected", "failed", "interrupted", "cancel_requested", "canceled"
] as const;
export type PlatformOperationJobStatus = typeof PLATFORM_OPERATION_JOB_STATUSES[number];

export interface PlatformOperationJobRef {
  provider: string;
  jobId: string;
  status: PlatformOperationJobStatus;
  attempt: number;
  createdAt: string;
  updatedAt: string;
  cancellationRequestedAt?: string;
  cancellationCompletedAt?: string;
}

/** Returned only once the domain has durably admitted the task. */
export interface PlatformOperationJobAdmission {
  job: PlatformOperationJobRef;
}

/** Native domain receipt; its exact stage/status determines what has actually happened. */
export interface PlatformOperationGovernanceReceipt {
  governance: { provider: string; action: PlatformOperationGovernanceAction; receiptId: string; status: PlatformOperationGovernanceStatus; occurredAt: string };
}

export function isReadOnlyPlatformOperation(definition: PlatformOperationDefinition): boolean {
  return definition.execution === "sync" && ["read", "compute"].includes(definition.effect)
    && definition.projectAccess !== "write" && definition.job === undefined && definition.governance === undefined && definition.nativeCommand === undefined;
}

/** Reviewed bounded CAD compilers and ephemeral live-view admissions only. */
export function isSupportedPlatformMcpComputeOperation(definition: PlatformOperationDefinition): boolean {
  if (definition.apiName === "platform.cad.drafting.create.v1") {
    const sdk=definition.sdk;
    return definition.operationId === "platform.cad.drafting.create" && definition.version === "1.0.0"
      && definition.owner.kind === "platform" && definition.owner.id === "cad" && definition.owner.version === "1.0.0"
      && definition.scope === "project" && definition.projectAccess === "write" && definition.effect === "compute" && definition.execution === "sync"
      && definition.resultAccess === "custom" && definition.resultRetention === "ephemeral" && definition.externalInteraction === false
      && definition.job === undefined && definition.governance === undefined && definition.nativeCommand === undefined
      && definition.scopeAuthority === undefined && definition.requiredPermissions.length === 0 && definition.inputByteLimit === undefined
      && definition.allowedPrincipalSources?.length === 2 && new Set(definition.allowedPrincipalSources).size === 2
      && definition.allowedPrincipalSources.includes("verified_session") && definition.allowedPrincipalSources.includes("mcp_oauth")
      && definition.surfaces.length === 2 && new Set(definition.surfaces).size === 2 && definition.surfaces.includes("http") && definition.surfaces.includes("mcp")
      && sdk?.target === "project" && sdk.authority?.provider === "platform.cad.drafting.authority.v1"
      && Object.keys(sdk).length === 3 && Object.keys(sdk).every(key=>["target","authority","requestPins"].includes(key))
      && Object.keys(sdk.authority).length === 1 && Boolean(sdk.requestPins && Object.keys(sdk.requestPins).length === 1
        && sdk.requestPins.expectedEngineRevision === "engineRevision");
  }
  return ["platform.cad.modeling.preview.v1", "platform.cad.modeling.from-source.v1",
    "platform.cad.modeling.result.release.v1", "platform.cad.modeling.source.result.release.v1",
    "platform.cad.modeling.result.revise.v1", "platform.cad.modeling.source.result.revise.v1",
    "platform.cad.modeling.live.open.v1", "platform.cad.modeling.source.live.open.v1"].includes(definition.apiName)
    && definition.owner.kind === "platform" && definition.owner.id === "cad" && definition.scope === "project"
    && definition.effect === "compute" && definition.execution === "sync" && definition.projectAccess === "write"
    && definition.resultAccess === "custom" && definition.resultRetention === "ephemeral" && definition.externalInteraction === false
    && definition.job === undefined && definition.governance === undefined && definition.nativeCommand === undefined
    && Boolean(definition.sdk?.authority && definition.allowedPrincipalSources?.length
      && definition.allowedPrincipalSources.every(source => source === "verified_session" || source === "mcp_oauth"))
    && definition.surfaces.length > 0 && definition.surfaces.every(surface => surface === "http" || surface === "mcp");
}

export function isSupportedPlatformMcpLifecycleOperation(definition: PlatformOperationDefinition): boolean {
  if (definition.projectAccess !== "write" || !definition.job || definition.nativeCommand !== undefined || typeof definition.job.provider !== "string"
    || !/^[a-z][a-z0-9_.-]{0,127}$/.test(definition.job.provider)) return false;
  return ["compute", "execute"].includes(definition.effect) && definition.execution === "job" && ["submit", "retry"].includes(definition.job.action)
    || definition.effect === "cancel" && definition.execution === "sync" && definition.job.action === "cancel";
}

export function platformOperationPermission(definition: PlatformOperationDefinition): "read" | "write" {
  return isReadOnlyPlatformOperation(definition) ? "read" : "write";
}

export function isSupportedPlatformGovernedOperation(definition: PlatformOperationDefinition): boolean {
  return definition.execution === "sync" && definition.projectAccess === "write" && definition.job === undefined && definition.nativeCommand === undefined
    && definition.resultAccess === "custom" && definition.allowedPrincipalSources?.length === 1
    && definition.allowedPrincipalSources[0] === "verified_session" && Boolean(definition.governance
      && typeof definition.governance.provider === "string" && /^[a-z][a-z0-9_.-]{0,127}$/.test(definition.governance.provider)
      && (definition.governance.action === "propose" && definition.effect === "proposal"
        || definition.governance.action === "preview" && definition.effect === "execute"
        || definition.governance.action === "confirm" && definition.effect === "confirm"
        || definition.governance.action === "execute" && ["execute", "external_writeback"].includes(definition.effect)));
}

/** Native commands explicitly opt into primary human/API-key sources through HTTP/MCP only. */
export function isSupportedPlatformNativeCommand(definition: PlatformOperationDefinition): boolean {
  const command = definition.nativeCommand;
  const supportedScope = definition.scope === "project" || (definition.scope === "tenant"
    && definition.owner.kind === "platform" && definition.owner.id === "projects" && definition.apiName === "platform.projects.create.v1"
    && command?.provider === "platform.projects.create.v1" && command.action === "create" && definition.effect === "execute"
    && definition.requiredPermissions.includes("project.create"));
  return definition.execution === "sync" && supportedScope && definition.projectAccess === "write" && definition.job === undefined && definition.governance === undefined
    && definition.resultAccess === "custom" && Boolean(definition.allowedPrincipalSources?.length && definition.allowedPrincipalSources.length <= 3
      && new Set(definition.allowedPrincipalSources).size === definition.allowedPrincipalSources.length
      && definition.allowedPrincipalSources.every(source => source === "verified_session" || source === "api_key" || source === "mcp_oauth"))
    && ["execute", "publish", "cancel"].includes(definition.effect) && Array.isArray(definition.surfaces) && definition.surfaces.length > 0
    && definition.surfaces.every(surface => surface === "http" || surface === "mcp")
    && Boolean(command && typeof command.provider === "string" && typeof command.action === "string"
      && /^[a-z][a-z0-9_.-]{0,127}$/.test(command.provider) && /^[a-z][a-z0-9_.-]{0,63}$/.test(command.action)
      && Array.isArray(command.statuses) && command.statuses.length > 0 && command.statuses.length <= 32
      && new Set(command.statuses).size === command.statuses.length
      && command.statuses.every(status => typeof status === "string" && /^[a-z][a-z0-9_.-]{0,63}$/.test(status)));
}

export interface PlatformOperationIdentity {
  operationId: string;
  apiName: string;
  version: string;
  owner: PlatformOperationOwner;
  /** Changes on activation and process restart; stale catalog entries cannot select a new handler. */
  generation: string;
  /** Stable semantic contract identity; unlike activation generation it survives an unchanged restart. */
  contractDigest: string;
}

export type PlatformOperationResult = {
  kind: "platform_operation_result";
  operation: PlatformOperationIdentity;
  execution: {
    scopeAuthority?: PlatformOperationScopeAuthority;
    /** Host-recorded execution origin; result readers still authorize their current transport. */
    surface?: PlatformOperationSurface;
    actor: string;
    organizationId: string;
    spaceId: string;
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
  };
} & (
  | { ok: true; data: unknown }
  | { ok: false; error: { code: string; message: string }; failure?: ToolRunFailure }
);
