import type {
  PlatformOperationDefinition, PlatformOperationJobAdmission, PlatformOperationJobRef,
  PlatformOperationScopeAuthority, PlatformOperationTarget
} from "#shared/platform-operations";
import type {PlatformOperationContext} from "./platform_operation_registry.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import {validateOperationSchema} from "./platform_operation_schema_validation.js";

/** Provider-owned immutable handle. Only whitelist source/request pins belong in value, never another execution payload. */
export interface PlatformOperationTaskBinding {
  job: PlatformOperationJobRef;
  target: PlatformOperationTarget;
  authorityExpiresAt: string;
  value: Readonly<Record<string, unknown>>;
  /** Captured by the registry, not by the client or native provider. */
  scopeAuthority?: PlatformOperationScopeAuthority;
}

export interface PlatformOperationTaskSnapshot {
  job: PlatformOperationJobRef;
  status: "working" | "completed" | "cancelled";
  /** A completed native business outcome, validated against both completion and original operation schemas. */
  data?: unknown;
  /** A business failure is a completed tool error, not a failed JSON-RPC request. */
  isError?: boolean;
}

/** Server-only recovery proof from the native owner. Access retains the original private credential ceiling. */
export interface PlatformOperationTaskRecoveredAdmission {
  admission: Readonly<PlatformOperationJobAdmission>;
  access: PlatformObjectSetAccessRequest;
  /** Original native admission witness, required for a scoped installation. Never substitute the current installation. */
  scopeAuthority?: PlatformOperationScopeAuthority;
}

export interface PlatformOperationTaskRecovery {
  admission: import("#shared/platform-operations").PlatformOperationResult;
  access: PlatformObjectSetAccessRequest;
  binding: PlatformOperationTaskBinding;
}

/** Trusted callbacks supplied by a native owner at registration. No callback or handle is accepted from transport JSON. */
export interface PlatformOperationCompletionProvider {
  /** Optional read availability, distinct from admission/worker readiness. Omission preserves the owner's original readiness gate. */
  isReady?(): boolean;
  /** Exact null means no native record; a denied or inconsistent record must throw and cannot fall back to admission. */
  recoverAdmission?(input: Readonly<Record<string, unknown>>, context: PlatformOperationContext): Promise<PlatformOperationTaskRecoveredAdmission | null>;
  bind(input: Readonly<Record<string, unknown>>, admission: Readonly<PlatformOperationJobAdmission>, context: PlatformOperationContext): Promise<PlatformOperationTaskBinding>;
  read(binding: Readonly<PlatformOperationTaskBinding>, context: PlatformOperationContext): Promise<PlatformOperationTaskSnapshot>;
  cancel(binding: Readonly<PlatformOperationTaskBinding>, context: PlatformOperationContext): Promise<void>;
}

export function validPlatformOperationCompletion(definition:PlatformOperationDefinition, provider:PlatformOperationCompletionProvider|undefined):boolean {
  const completion=definition.job?.completion;
  if(completion===undefined)return provider===undefined;
  if(!completion||typeof completion!=="object"||Array.isArray(completion)||!provider
    ||Object.keys(completion).some(key=>!["provider","version","outputSchema","maxTtlMs","retention"].includes(key))
    ||definition.execution!=="job"||!["submit","retry"].includes(definition.job!.action)
    ||!Array.isArray(definition.surfaces)||!definition.surfaces.includes("mcp")||definition.resultAccess!=="custom"
    ||!Array.isArray(definition.allowedPrincipalSources)||definition.allowedPrincipalSources.length<1||definition.allowedPrincipalSources.some(source=>!["verified_session","api_key","mcp_oauth"].includes(source))||new Set(definition.allowedPrincipalSources).size!==definition.allowedPrincipalSources.length
    ||typeof completion.provider!=="string"||!/^[a-z][a-z0-9_.-]{0,127}$/.test(completion.provider)
    ||typeof completion.version!=="string"||!/^\d+\.\d+\.\d+$/.test(completion.version)
    ||!Number.isSafeInteger(completion.maxTtlMs)||completion.maxTtlMs<1000||completion.maxTtlMs>86_400_000
    ||!["native","ephemeral"].includes(completion.retention)
    ||typeof provider.bind!=="function"||typeof provider.read!=="function"||typeof provider.cancel!=="function"
    ||provider.isReady!==undefined&&typeof provider.isReady!=="function"
    ||provider.recoverAdmission!==undefined&&typeof provider.recoverAdmission!=="function")return false;
  const schema=completion.outputSchema;
  if(!schema||typeof schema!=="object"||Array.isArray(schema)||schema.$schema&&schema.$schema!=="https://json-schema.org/draft/2020-12/schema")return false;
  const validation=validateOperationSchema(schema,undefined);
  return validation.valid || validation.schemaInvalid!==true;
}
