import type {
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSourceCredentialRecord,
  DataConnectionSourceCredentialRotateRequest,
  DataConnectionSourceCredentialRotateResponse,
  DataConnectionSourceCredentialsResponse,
  DataConnectionSourceCredentialRotationPolicy,
  DataConnectionSourceCredentialStatus
} from "#shared/data-connection";
import type { PlatformSecretMetadata, PlatformSecretRef } from "#shared/secrets";
import {
  buildPlatformSecretRef,
  safeSecretRefSegment,
  type PlatformSecretStore
} from "../../platform/secrets/platform_secret_store.js";
import { platformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";

const DATA_CONNECTION_CREDENTIAL_PURPOSE = "data_connection_credential";
const DEFAULT_ROTATION_INTERVAL_DAYS = 90;
const DEFAULT_ROTATION_WARN_BEFORE_DAYS = 14;
const DEFAULT_ROTATION_POLICY: DataConnectionSourceCredentialRotationPolicy = {
  intervalDays: DEFAULT_ROTATION_INTERVAL_DAYS,
  warnBeforeDays: DEFAULT_ROTATION_WARN_BEFORE_DAYS
};

export interface DataConnectionSourceCredentialStore {
  putSecret: PlatformSecretStore["putSecret"];
  deleteSecret: PlatformSecretStore["deleteSecret"];
  listSecrets: PlatformSecretStore["listSecrets"];
}

export async function deleteDataConnectionSourceCredential(
  store: DataConnectionSourceCredentialStore,
  sourceId: string,
  scope: DataConnectionProjectScope = {}
): Promise<boolean> {
  const ref = sourceCredentialRef({ id: sourceId, name: sourceId }, scope);
  return Boolean(await store.deleteSecret(ref, platformTenantScope(scope)));
}

export async function listDataConnectionSourceCredentials(
  store: DataConnectionSourceCredentialStore,
  registry: DataConnectionRegistryResponse,
  scope: DataConnectionProjectScope = {},
  now = new Date()
): Promise<DataConnectionSourceCredentialsResponse> {
  const generatedAt = now.toISOString();
  const metadata = await store.listSecrets({
    purpose: DATA_CONNECTION_CREDENTIAL_PURPOSE
  }, platformTenantScope(scope));
  const metadataByRef = new Map(metadata.map((secret) => [secretMapKey(secret), secret]));
  const credentials = registry.sources.map((source) =>
    sourceCredentialRecord(source, scope, generatedAt, metadataByRef.get(secretMapKey(sourceCredentialRef(source, scope))), now)
  );
  return {
    ok: credentials.every((credential) => credential.status !== "missing" && credential.status !== "expired"),
    kind: "data_connection_source_credentials",
    generatedAt,
    credentials,
    summary: summarizeCredentials(credentials)
  };
}

export async function rotateDataConnectionSourceCredential(
  store: DataConnectionSourceCredentialStore,
  registry: DataConnectionRegistryResponse,
  request: DataConnectionSourceCredentialRotateRequest,
  scope: DataConnectionProjectScope = {},
  now = new Date()
): Promise<DataConnectionSourceCredentialRotateResponse> {
  const source = registry.sources.find((candidate) => candidate.id === request.sourceId);
  if (!source) {
    const error = new Error(`Data Connection source not found: ${request.sourceId}`);
    (error as { status?: number }).status = 404;
    throw error;
  }
  if (!sourceCredentialRequired(source)) {
    const error = new Error(`Data Connection source ${source.id} does not require a platform credential.`);
    (error as { status?: number }).status = 409;
    throw error;
  }
  const value = sourceCredentialValue(registry, source, request);
  if (!value) {
    const error = new Error("Data Connection source credential value is required.");
    (error as { status?: number }).status = 400;
    throw error;
  }
  const ref = sourceCredentialRef(source, { ...scope, ...request });
  const updatedRef = await store.putSecret({
    ref: ref.ref,
    scope: ref.scope,
    purpose: DATA_CONNECTION_CREDENTIAL_PURPOSE,
    value,
    label: request.label ?? ref.label ?? `${source.name} credential`,
    actor: {
      username: request.requestedBy ?? scope.actor,
      displayName: request.requestedBy ?? scope.actor
    }
  }, platformTenantScope(scope));
  const rotatedSource: DataConnectionSource = {
    ...source,
    credentialRef: updatedRef,
    credentialRotation: request.rotationIntervalDays
      ? { intervalDays: request.rotationIntervalDays, warnBeforeDays: source.credentialRotation?.warnBeforeDays ?? DEFAULT_ROTATION_POLICY.warnBeforeDays }
      : source.credentialRotation
  };
  const generatedAt = now.toISOString();
  return {
    ok: true,
    kind: "data_connection_source_credential_rotate",
    generatedAt,
    credential: sourceCredentialRecord(rotatedSource, scope, generatedAt, updatedRef, now)
  };
}

function sourceCredentialValue(
  registry: DataConnectionRegistryResponse,
  source: DataConnectionSource,
  request: DataConnectionSourceCredentialRotateRequest
): string {
  const values = request.values && typeof request.values === "object" && !Array.isArray(request.values)
    ? Object.fromEntries(Object.entries(request.values).map(([key, value]) => [key.trim(), typeof value === "string" ? value.trim() : ""]))
    : null;
  const configuredSource = source.projectBindings?.some((binding) => binding.origin === "configured_source") ?? false;
  const credentialFields = registry.sourceTypes
    ?.find((sourceType) => sourceType.id === source.kind)
    ?.configuration?.credentialModes.flatMap((mode) => mode.fields) ?? [];
  if (configuredSource && credentialFields.length) {
    if (!values) return "";
    const allowedKeys = new Set(credentialFields.map((field) => field.key));
    const unknownKey = Object.keys(values).find((key) => !allowedKeys.has(key));
    if (unknownKey) {
      const error = new Error(`Unknown Data Connection credential field: ${unknownKey}`);
      (error as { status?: number }).status = 400;
      throw error;
    }
    const missingField = credentialFields.find((field) => field.required && !values[field.key]);
    if (missingField) {
      const error = new Error(`Data Connection credential field is required: ${missingField.key}`);
      (error as { status?: number }).status = 400;
      throw error;
    }
    return JSON.stringify(Object.fromEntries(
      credentialFields
        .map((field) => [field.key, values[field.key] ?? ""] as const)
        .filter(([, value]) => Boolean(value))
    ));
  }
  return typeof request.value === "string" ? request.value.trim() : "";
}

export function sourceCredentialRef(
  source: Pick<DataConnectionSource, "id" | "name" | "credentialRef">,
  scope: Pick<DataConnectionProjectScope, "projectId" | "resourceId" | "resourceType"> = {}
): PlatformSecretRef {
  if (source.credentialRef) return source.credentialRef;
  const scopeSegment = scope.projectId ? `project:${scope.projectId}` : "platform";
  const resourceSegment = scope.resourceId ? `:${scope.resourceType ?? "resource"}:${scope.resourceId}` : "";
  return buildPlatformSecretRef({
    scope: "platform",
    purpose: DATA_CONNECTION_CREDENTIAL_PURPOSE,
    ref: safeSecretRefSegment(`data-connection:${scopeSegment}${resourceSegment}:source:${source.id}:credential`),
    label: `${source.name} credential`,
    status: "missing"
  });
}

export function sourceCredentialRequired(source: Pick<DataConnectionSource, "authMode">): boolean {
  return source.authMode === "basic"
    || source.authMode === "api_key"
    || source.authMode === "oauth2"
    || source.authMode === "platform_persistence"
    || source.authMode === "proposal_gate";
}

function sourceCredentialRecord(
  source: DataConnectionSource,
  scope: DataConnectionProjectScope,
  generatedAt: string,
  metadataOrRef: PlatformSecretMetadata | PlatformSecretRef | undefined,
  now: Date
): DataConnectionSourceCredentialRecord {
  const required = sourceCredentialRequired(source);
  const defaultRef = sourceCredentialRef(source, scope);
  const secretRef = metadataOrRef
    ? {
        ...defaultRef,
        ...metadataOrRef,
        status: "configured" as const
      }
    : required
      ? defaultRef
      : undefined;
  const policy = source.credentialRotation ?? (required ? DEFAULT_ROTATION_POLICY : undefined);
  const rotation = policy && secretRef?.updatedAt
    ? rotationState(policy, secretRef.updatedAt, now)
    : undefined;
  const status = !required
    ? "not_required"
    : !metadataOrRef
      ? "missing"
      : rotation?.status ?? "configured";
  return {
    credentialId: defaultRef.ref,
    sourceId: source.id,
    sourceName: source.name,
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
    authMode: source.authMode,
    required,
    status,
    ...(secretRef ? { secretRef } : {}),
    ...(rotation ? { rotation } : {}),
    diagnostics: credentialDiagnostics(required, status, rotation),
    generatedAt
  };
}

function rotationState(
  policy: DataConnectionSourceCredentialRotationPolicy,
  lastRotatedAt: string,
  now: Date
): NonNullable<DataConnectionSourceCredentialRecord["rotation"]> {
  const rotatedAt = new Date(lastRotatedAt);
  const nextRotationAt = addDays(rotatedAt, positiveDays(policy.intervalDays, DEFAULT_ROTATION_INTERVAL_DAYS)).toISOString();
  const warnAt = addDays(new Date(nextRotationAt), -positiveDays(policy.warnBeforeDays, DEFAULT_ROTATION_WARN_BEFORE_DAYS));
  const status: DataConnectionSourceCredentialStatus = now >= new Date(nextRotationAt)
    ? "expired"
    : now >= warnAt
      ? "rotation_due"
      : "configured";
  return {
    policy,
    lastRotatedAt,
    nextRotationAt,
    status
  };
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function secretMapKey(ref: Pick<PlatformSecretRef, "scope" | "ref">): string {
  return `${ref.scope}:${ref.ref}`;
}

function positiveDays(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function credentialDiagnostics(
  required: boolean,
  status: DataConnectionSourceCredentialStatus,
  rotation: DataConnectionSourceCredentialRecord["rotation"]
): string[] {
  if (!required) return ["This source does not require a platform-managed credential."];
  if (status === "missing") return ["Store a source-scoped credential in the platform secret boundary before live execution."];
  if (status === "expired") return [`Credential rotation is overdue since ${rotation?.nextRotationAt ?? "the configured rotation date"}.`];
  if (status === "rotation_due") return [`Credential rotation is due by ${rotation?.nextRotationAt ?? "the configured rotation date"}.`];
  return ["Credential metadata is configured in the platform secret boundary."];
}

function summarizeCredentials(credentials: DataConnectionSourceCredentialRecord[]): DataConnectionSourceCredentialsResponse["summary"] {
  return {
    total: credentials.length,
    required: credentials.filter((credential) => credential.required).length,
    configured: credentials.filter((credential) => credential.status === "configured").length,
    missing: credentials.filter((credential) => credential.status === "missing").length,
    rotationDue: credentials.filter((credential) => credential.status === "rotation_due").length,
    expired: credentials.filter((credential) => credential.status === "expired").length
  };
}
