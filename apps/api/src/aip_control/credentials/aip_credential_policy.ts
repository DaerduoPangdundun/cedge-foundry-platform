import type { AipControlSettings, AipProviderConnection, AipRegisteredModel, PlatformSecretMetadata, PlatformSecretRef, PlatformSecretScope } from "#shared/aip-control";
import { safeSecretRefSegment, type PlatformSecretOwner } from "../../platform/secrets/platform_secret_store.js";
import { cleanOptionalString } from "../aip_control_model_normalization.js";
import { AipControlSettingsError } from "../aip_control_errors.js";
import type { AipCredentialActor } from "../contracts/aip_control_contracts.js";

function normalizeCredentialRef(value: unknown): PlatformSecretRef | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Partial<PlatformSecretRef>;
  const ref = cleanOptionalString(raw.ref);
  if (!ref) return undefined;
  const scope = normalizeCredentialScope(raw.scope);
  const purpose = cleanOptionalString(raw.purpose) ?? "aip_model_api_key";
  return {
    kind: "platform_secret_ref",
    scope,
    purpose,
    ref: safeSecretRefSegment(ref),
    ...(cleanOptionalString(raw.label) ? { label: cleanOptionalString(raw.label) } : {}),
    ...(scope === "user" && cleanOptionalString(raw.ownerUserId) ? { ownerUserId: cleanOptionalString(raw.ownerUserId) } : {}),
    ...(scope === "user" && cleanOptionalString(raw.ownerUsername) ? { ownerUsername: cleanOptionalString(raw.ownerUsername) } : {}),
    ...(cleanOptionalString(raw.updatedAt) ? { updatedAt: cleanOptionalString(raw.updatedAt) } : {}),
    ...(cleanOptionalString(raw.updatedBy) ? { updatedBy: cleanOptionalString(raw.updatedBy) } : {}),
    ...(raw.status === "missing" || raw.status === "configured" ? { status: raw.status } : {})
  };
}

export function normalizeCredentialRefs(value: unknown): PlatformSecretRef[] {
  const refs = Array.isArray(value)
    ? value.map(normalizeCredentialRef).filter((ref): ref is PlatformSecretRef => Boolean(ref))
    : [];
  return dedupeCredentialRefs(refs);
}

export function modelCredentialRefs(model: AipRegisteredModel | null | undefined): PlatformSecretRef[] {
  return normalizeCredentialRefs(model?.credentialRefs);
}

export function providerConnectionCredentialRefs(connection: AipProviderConnection | null | undefined): PlatformSecretRef[] {
  return normalizeCredentialRefs(connection?.credentialRefs);
}

export function upsertModelCredentialRef(existing: PlatformSecretRef[], credentialRef: PlatformSecretRef): PlatformSecretRef[] {
  return upsertCredentialRef(existing, credentialRef);
}

export function upsertCredentialRef(existing: PlatformSecretRef[], credentialRef: PlatformSecretRef): PlatformSecretRef[] {
  return dedupeCredentialRefs([
    credentialRef,
    ...existing.filter((item) => credentialRefIdentity(item) !== credentialRefIdentity(credentialRef))
  ]);
}

function dedupeCredentialRefs(refs: PlatformSecretRef[]): PlatformSecretRef[] {
  const byIdentity = new Map<string, PlatformSecretRef>();
  for (const ref of refs) {
    const identity = credentialRefIdentity(ref);
    if (!byIdentity.has(identity)) byIdentity.set(identity, ref);
  }
  return Array.from(byIdentity.values());
}

export function credentialRefIdentity(ref: PlatformSecretRef): string {
  if (ref.scope === "platform") return `${ref.purpose}:platform`;
  return [
    ref.purpose,
    "user",
    cleanOptionalString(ref.ownerUserId) ?? "",
    cleanOptionalString(ref.ownerUsername)?.toLowerCase() ?? "",
    ref.ref
  ].join(":");
}

export function selectAipModelCredentialRef(
  settings: AipControlSettings,
  selectedModel: AipRegisteredModel | null,
  actor?: AipCredentialActor | null
): PlatformSecretRef | undefined {
  const refs = [
    ...modelCredentialRefs(selectedModel),
    ...providerConnectionCredentialRefs(providerConnectionForModel(settings, selectedModel))
  ];
  return selectAipCredentialRef(refs, actor);
}

export function selectAipCredentialRef(
  refs: PlatformSecretRef[],
  actor?: AipCredentialActor | null
): PlatformSecretRef | undefined {
  const actorUserId = cleanOptionalString(actor?.userId);
  const actorUsername = cleanOptionalString(actor?.username)?.toLowerCase();
  if (actorUserId || actorUsername) {
    const userRef = refs.find((ref) => {
      if (ref.scope !== "user") return false;
      const ownerUserId = cleanOptionalString(ref.ownerUserId);
      const ownerUsername = cleanOptionalString(ref.ownerUsername)?.toLowerCase();
      return Boolean(
        (actorUserId && ownerUserId === actorUserId)
        || (actorUsername && ownerUsername === actorUsername)
      );
    });
    if (userRef) return userRef;
  }
  return refs.find((ref) => ref.scope === "platform");
}

export function providerConnectionForModel(
  settings: AipControlSettings,
  selectedModel: AipRegisteredModel | null | undefined
): AipProviderConnection | undefined {
  if (!selectedModel) return undefined;
  const connectionId = cleanOptionalString(selectedModel.providerConnectionId);
  return settings.providerConnections.find((connection) => connection.id === connectionId)
    ?? settings.providerConnections.find((connection) =>
      connection.provider === selectedModel.provider && connection.kind === selectedModel.kind
    )
    ?? settings.providerConnections.find((connection) => connection.provider === selectedModel.provider);
}

export function isAipCredentialVisibleToActor(
  credential: PlatformSecretMetadata,
  actor?: AipCredentialActor | null
): boolean {
  if (credential.scope === "platform") return false;
  if (!actor) return false;
  const ownerUserId = cleanOptionalString(credential.ownerUserId);
  const ownerUsername = cleanOptionalString(credential.ownerUsername)?.toLowerCase();
  const actorUserId = cleanOptionalString(actor.userId);
  const actorUsername = cleanOptionalString(actor.username)?.toLowerCase();
  return Boolean(
    (ownerUserId && actorUserId && ownerUserId === actorUserId)
    || (ownerUsername && actorUsername && ownerUsername === actorUsername)
  );
}

export function normalizeCredentialScope(scope: unknown): PlatformSecretScope {
  return scope === "platform" ? "platform" : "user";
}

export function ownerFromActor(actor?: AipCredentialActor | null): PlatformSecretOwner {
  const userId = cleanOptionalString(actor?.userId);
  const username = cleanOptionalString(actor?.username) ?? cleanOptionalString(actor?.displayName);
  if (!userId && !username) {
    throw new AipControlSettingsError("user-scoped credentials require an authenticated platform account", 401);
  }
  return {
    ...(userId ? { userId } : {}),
    ...(username ? { username } : {})
  };
}
