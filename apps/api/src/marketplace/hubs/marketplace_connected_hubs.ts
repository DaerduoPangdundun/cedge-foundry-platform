import { createHash } from "node:crypto";
import type {
  MarketplaceConnectedHub,
  MarketplaceConnectedHubInstallationPolicy,
  MarketplaceConnectedHubPublication,
  MarketplaceConnectedHubPublishRunResult,
  MarketplaceConnectedHubsResponse,
  MarketplaceConnectedHubUpsertRequest,
  MarketplaceFoundryProductManagedInstallRequest,
  MarketplaceProduct,
  MarketplaceProductVersion,
  MarketplaceResourceKind,
  MarketplaceStoreSeed,
} from "#shared/marketplace";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformSecretStore } from "../../platform/secrets/platform_secret_store.js";
import { withCompensatedPlatformSecretPut } from "../../platform/secrets/platform_secret_store.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { requireMarketplaceConnectedHubTenant } from "./marketplace_connected_hub_tenant.js";
import { MarketplaceError } from "../core/marketplace_error.js";
import type {
  MarketplaceConnectedHubStoredRecord,
  PlatformMarketplaceConnectedHubPersistence,
} from "./marketplace_connected_hub_persistence.js";

const CONNECTED_HUB_AREA = "marketplace-connected-hubs";
const HUB_SCAN_LIMIT = 500;
const PUBLICATION_LEASE_MS = 2 * 60_000;
const PUBLISH_RETRY_BASE_MS = 5_000;
const PUBLISH_RETRY_MAX_MS = 15 * 60_000;
const SAFE_RESOURCE_KINDS = new Set<MarketplaceResourceKind>([
  "ontology_object_type", "ontology_link", "action_type", "workshop_module", "toolbox",
  "scenario", "vertex_graph", "code_template", "data_source", "function", "runtime_plugin",
  "agent", "chatbot", "model", "media", "document", "data_pipeline", "developer_application",
]);

export interface MarketplaceConnectedHubClient {
  readonly name: string;
  verifyConnection(input: {
    hub: MarketplaceConnectedHub;
    clientSecret: string;
  }): Promise<{ valid: boolean; message?: string }>;
  /** The provider must treat idempotencyKey as a stable release-creation key. */
  publishProduct(input: {
    hub: MarketplaceConnectedHub;
    clientSecret: string;
    idempotencyKey: string;
    version: MarketplaceProductVersion;
  }): Promise<{ providerReleaseId?: string }>;
}

export interface MarketplaceConnectedHubDependencies {
  namespace: string;
  tenant: PlatformTenantScope;
  persistence?: PlatformPersistenceService;
  secrets?: PlatformSecretStore;
  client?: MarketplaceConnectedHubClient;
}

export async function listMarketplaceConnectedHubs(
  dependencies: MarketplaceConnectedHubDependencies,
): Promise<MarketplaceConnectedHubsResponse> {
  const tenant = enrollmentTenant(dependencies);
  const hubPersistence = dependencies.persistence?.marketplaceConnectedHubs;
  const hubs = hubPersistence
    ? (await hubPersistence.listHubs(
        dependencies.namespace,
        tenant,
        HUB_SCAN_LIMIT,
      )).map((record) => record.payload)
    : [];
  return {
    hubs: hubs.sort((left, right) => left.name.localeCompare(right.name)),
    infrastructure: {
      persistence: Boolean(dependencies.persistence?.status().enabled && hubPersistence),
      secretStore: Boolean(dependencies.secrets),
      providerAdapter: Boolean(dependencies.client),
    },
  };
}

export async function upsertMarketplaceConnectedHub(
  dependencies: MarketplaceConnectedHubDependencies,
  request: MarketplaceConnectedHubUpsertRequest,
  actor: string,
  stores: MarketplaceStoreSeed[],
  now = new Date(),
): Promise<MarketplaceConnectedHub> {
  const persistence = requirePersistence(dependencies);
  const secrets = requireSecrets(dependencies);
  const normalizedActor = requiredText(actor, "Connected hub update requires a verified actor", 200);
  const hubId = safeId(request.hubId, "Connected hub ID");
  const hubPersistence = persistence.marketplaceConnectedHubs!;
  const existing = await hubPersistence.getHub(
    dependencies.namespace,
    hubId,
    enrollmentTenant(dependencies),
  );
  const secretRef = marketplaceConnectedHubSecretRef(hubId);
  if (!request.clientSecret?.trim() && !existing) {
    throw new MarketplaceError("Connected hub client secret is required for a new connection.", 400);
  }
  const publishingStoreIds = normalizedIds(request.publishingStoreIds ?? existing?.payload.publishingStoreIds ?? []);
  const storesById = new Map(stores.map((store) => [store.storeId, store]));
  for (const storeId of publishingStoreIds) {
    const store = storesById.get(storeId);
    if (!store || store.kind !== "local") {
      throw new MarketplaceError(`Connected hub publishing store '${storeId}' must be a local Marketplace store.`, 422);
    }
  }
  const updatedAt = now.toISOString();
  const hub: MarketplaceConnectedHub = {
    hubId,
    name: requiredText(request.name, "Connected hub name is required", 200),
    hubUrl: normalizedHubUrl(request.hubUrl),
    apolloSpaceId: safeId(request.apolloSpaceId, "Apollo Space ID", 200),
    clientId: safeId(request.clientId, "Connected hub client ID", 300),
    clientSecretRef: secretRef,
    connection: { status: "unverified", message: "Connection must be verified after configuration changes." },
    publishingStoreIds,
    ...(optionalId(request.attachedEnvironmentId ?? existing?.payload.attachedEnvironmentId, 300)
      ? { attachedEnvironmentId: optionalId(request.attachedEnvironmentId ?? existing?.payload.attachedEnvironmentId, 300) }
      : {}),
    thirdPartyInstallationsEnabled: request.thirdPartyInstallationsEnabled
      ?? existing?.payload.thirdPartyInstallationsEnabled
      ?? false,
    installationPolicy: normalizeInstallationPolicy(
      request.installationPolicy,
      existing?.payload.installationPolicy,
    ),
    updatedAt,
    updatedBy: normalizedActor,
  };
  const persistHub = () => hubPersistence.upsertHub(
    dependencies.namespace,
    hub,
    {
      createdAt: existing?.createdAt ?? updatedAt,
      updatedAt,
      ...(existing ? { expectedUpdatedAt: existing.updatedAt } : {}),
    },
    enrollmentTenant(dependencies),
  );
  if (request.clientSecret?.trim()) {
    await withCompensatedPlatformSecretPut(secrets, {
      ref: secretRef,
      scope: "platform",
      purpose: "marketplace_connected_hub_client_secret",
      value: request.clientSecret,
      label: `Connected hub ${hub.name}`,
      actor: { userId: normalizedActor },
    }, persistHub, { actor: { userId: normalizedActor }, tenant: enrollmentTenant(dependencies) });
  } else {
    await persistHub();
  }
  await audit(dependencies, "marketplace_connected_hub_updated", hubId, {
    actor: normalizedActor,
    publishingStores: publishingStoreIds.length,
    thirdPartyInstallationsEnabled: hub.thirdPartyInstallationsEnabled,
  });
  return hub;
}

export async function verifyMarketplaceConnectedHub(
  dependencies: MarketplaceConnectedHubDependencies,
  hubIdInput: string,
  actor: string,
  now = new Date(),
): Promise<MarketplaceConnectedHub> {
  const persistence = requirePersistence(dependencies);
  const secrets = requireSecrets(dependencies);
  if (!dependencies.client) {
    throw new MarketplaceError("Connected hub provider adapter is not configured.", 503);
  }
  const hubId = safeId(hubIdInput, "Connected hub ID");
  const hubPersistence = persistence.marketplaceConnectedHubs!;
  const stored = await hubPersistence.getHub(
    dependencies.namespace,
    hubId,
    enrollmentTenant(dependencies),
  );
  if (!stored) throw new MarketplaceError("Connected hub was not found.", 404);
  const clientSecret = await secrets.getSecret(stored.payload.clientSecretRef, enrollmentTenant(dependencies));
  if (!clientSecret) throw new MarketplaceError("Connected hub client secret is missing.", 503);
  let verification: Awaited<ReturnType<MarketplaceConnectedHubClient["verifyConnection"]>>;
  try {
    verification = await dependencies.client.verifyConnection({ hub: stored.payload, clientSecret });
  } catch (error) {
    verification = { valid: false, message: safeError(error) };
  }
  const checkedAt = now.toISOString();
  const hub: MarketplaceConnectedHub = {
    ...stored.payload,
    connection: {
      status: verification.valid ? "valid" : "invalid",
      checkedAt,
      message: cleanMessage(verification.message ?? (verification.valid
        ? `Authenticated by ${dependencies.client.name}.`
        : "Authentication or network reachability failed.")),
    },
    updatedAt: checkedAt,
    updatedBy: requiredText(actor, "Connected hub verification requires a verified actor", 200),
  };
  await hubPersistence.upsertHub(
    dependencies.namespace,
    hub,
    { createdAt: stored.createdAt, updatedAt: checkedAt, expectedUpdatedAt: stored.updatedAt },
    enrollmentTenant(dependencies),
  );
  await audit(dependencies, "marketplace_connected_hub_verified", hubId, {
    actor: hub.updatedBy,
    status: hub.connection.status,
  });
  return hub;
}

export function marketplaceConnectedHubProductEligibility(product: MarketplaceProduct): {
  eligible: boolean;
  issues: string[];
} {
  const issues: string[] = [];
  if (product.devops?.folderTracking !== "strict") {
    issues.push("Product must use strict folder tracking.");
  }
  const sourceFolder = product.devops?.sourceFolder;
  if (
    !sourceFolder
    || !sourceFolder.projectId
    || !sourceFolder.snapshotDigest
    || !sourceFolder.capturedAt
    || !sourceFolder.discoveredResourceIds.length
  ) {
    issues.push("Product strict folder tracking must include a server-discovered source snapshot.");
  }
  const coordinate = product.devops?.mavenCoordinate;
  if (!coordinate || !validMavenSegment(coordinate.groupId, true) || !validMavenSegment(coordinate.artifactId, false)) {
    issues.push("Product must configure a valid Maven groupId and artifactId.");
  }
  return { eligible: issues.length === 0, issues };
}

export async function runMarketplaceConnectedHubPublishing(
  dependencies: MarketplaceConnectedHubDependencies,
  versions: MarketplaceProductVersion[],
  limit = 100,
  now = new Date(),
): Promise<MarketplaceConnectedHubPublishRunResult> {
  const persistence = requirePersistence(dependencies);
  const hubPersistence = persistence.marketplaceConnectedHubs!;
  const boundedLimit = Math.max(1, Math.min(Math.floor(limit), 500));
  const result: MarketplaceConnectedHubPublishRunResult = {
    configured: Boolean(dependencies.client && dependencies.secrets),
    scanned: 0,
    eligible: 0,
    ineligible: 0,
    attempted: 0,
    published: 0,
    retrying: 0,
    skipped: 0,
  };
  const hubs = (await listMarketplaceConnectedHubs(dependencies)).hubs;
  const candidates: Array<{ hub: MarketplaceConnectedHub; version: MarketplaceProductVersion }> = [];
  for (const hub of hubs) {
    for (const version of versions) {
      if (version.status !== "available" || !hub.publishingStoreIds.includes(version.product.storeId)) continue;
      result.scanned += 1;
      const eligibility = marketplaceConnectedHubProductEligibility(version.product);
      if (!eligibility.eligible) {
        result.ineligible += 1;
        continue;
      }
      result.eligible += 1;
      candidates.push({ hub, version });
    }
  }
  if (!dependencies.client || !dependencies.secrets) {
    result.skipped = candidates.length;
    return result;
  }
  for (const candidate of candidates.slice(0, boundedLimit)) {
    const publicationId = connectedHubPublicationId(candidate.hub.hubId, candidate.version);
    const lockKey = `marketplace:connected-hub-publication:${publicationId}`;
    const execute = async () => {
      const stored = await hubPersistence.getPublication(
        dependencies.namespace,
        publicationId,
        enrollmentTenant(dependencies),
      );
      if (!publicationDue(stored?.payload, now)) {
        result.skipped += 1;
        return;
      }
      if (candidate.hub.connection.status !== "valid") {
        await persistPublicationFailure(dependencies, hubPersistence, publicationId, stored, candidate, now, "Connected hub connection is not valid.");
        result.retrying += 1;
        return;
      }
      const clientSecret = await dependencies.secrets!.getSecret(
        candidate.hub.clientSecretRef,
        enrollmentTenant(dependencies),
      );
      if (!clientSecret) {
        await persistPublicationFailure(dependencies, hubPersistence, publicationId, stored, candidate, now, "Connected hub client secret is missing.");
        result.retrying += 1;
        return;
      }
      const attempts = (stored?.payload.attempts ?? 0) + 1;
      const idempotencyKey = connectedHubPublicationId(candidate.hub.hubId, candidate.version);
      const claimed: MarketplaceConnectedHubPublication = {
        publicationId,
        idempotencyKey,
        hubId: candidate.hub.hubId,
        storeId: candidate.version.product.storeId,
        productId: candidate.version.productId,
        version: candidate.version.version,
        status: "publishing",
        attempts,
        updatedAt: now.toISOString(),
        leaseUntil: new Date(now.getTime() + PUBLICATION_LEASE_MS).toISOString(),
      };
      await hubPersistence.upsertPublication(
        dependencies.namespace,
        claimed,
        {
          createdAt: stored?.createdAt ?? now.toISOString(),
          updatedAt: now.toISOString(),
          ...(stored ? { expectedUpdatedAt: stored.updatedAt } : {}),
        },
        enrollmentTenant(dependencies),
      );
      result.attempted += 1;
      try {
        const published = await dependencies.client!.publishProduct({
          hub: candidate.hub,
          clientSecret,
          idempotencyKey,
          version: candidate.version,
        });
        const completedAt = new Date().toISOString();
        const completed: MarketplaceConnectedHubPublication = {
          ...claimed,
          status: "published",
          updatedAt: completedAt,
          publishedAt: completedAt,
          ...(published.providerReleaseId ? { providerReleaseId: published.providerReleaseId } : {}),
        };
        delete completed.leaseUntil;
        await hubPersistence.upsertPublication(
          dependencies.namespace,
          completed,
          { createdAt: stored?.createdAt ?? claimed.updatedAt, updatedAt: completedAt },
          enrollmentTenant(dependencies),
        );
        result.published += 1;
        await audit(dependencies, "marketplace_connected_hub_product_published", publicationId, {
          hubId: candidate.hub.hubId,
          productId: candidate.version.productId,
          version: candidate.version.version,
        });
      } catch (error) {
        await persistPublicationFailure(
          dependencies,
          hubPersistence,
          publicationId,
          { payload: claimed, createdAt: stored?.createdAt ?? claimed.updatedAt, updatedAt: claimed.updatedAt },
          candidate,
          now,
          safeError(error),
        );
        result.retrying += 1;
      }
    };
    if (persistence.withAdvisoryLock) await persistence.withAdvisoryLock(lockKey, execute);
    else await execute();
  }
  result.skipped += Math.max(0, candidates.length - boundedLimit);
  return result;
}

export async function assertMarketplaceConnectedHubInstallationAllowed(
  dependencies: MarketplaceConnectedHubDependencies,
  request: MarketplaceFoundryProductManagedInstallRequest,
  product: MarketplaceProduct,
  targetSpaceId: string | undefined,
): Promise<void> {
  if (!request.hubId) return;
  const persistence = requirePersistence(dependencies);
  const hubId = safeId(request.hubId, "Connected hub ID");
  const stored = await persistence.marketplaceConnectedHubs!.getHub(
    dependencies.namespace,
    hubId,
    enrollmentTenant(dependencies),
  );
  if (!stored) throw new MarketplaceError("Connected hub was not found.", 404);
  const hub = stored.payload;
  if (hub.connection.status !== "valid") {
    throw new MarketplaceError("Connected hub installation requires a valid authenticated connection.", 409);
  }
  if (!hub.thirdPartyInstallationsEnabled) {
    throw new MarketplaceError("Third-party Foundry Product installations are not enabled for this connected hub.", 403);
  }
  if (!hub.attachedEnvironmentId || request.apolloEnvironmentId !== hub.attachedEnvironmentId) {
    throw new MarketplaceError("Connected hub installation requires the attached Apollo environment ID.", 422);
  }
  assertSpacePolicy(hub.installationPolicy, targetSpaceId);
  const manifest = product.resourceManifest;
  if (!manifest) {
    throw new MarketplaceError("Connected hub installation policy requires a complete typed resource manifest.", 422);
  }
  const denied = [...new Set(manifest.resources
    .map((resource) => resource.kind)
    .filter((kind) => hub.installationPolicy.deniedResourceKinds.includes(kind)))];
  if (denied.length) {
    throw new MarketplaceError(`Connected hub policy denies resource types: ${denied.join(", ")}.`, 422);
  }
  assertMarkingPolicy(hub.installationPolicy, product);
}

export function marketplaceConnectedHubSecretRef(hubId: string): string {
  return `marketplace:connected-hub:${safeId(hubId, "Connected hub ID")}:client-secret`;
}

export async function marketplaceConnectedHubReadinessCheck(
  dependencies: MarketplaceConnectedHubDependencies,
  versions: MarketplaceProductVersion[],
): Promise<{
  id: "connected_hubs";
  status: "ready" | "blocked" | "warning";
  message: string;
  details: Record<string, string | number | boolean>;
}> {
  const response = await listMarketplaceConnectedHubs(dependencies);
  const publishingHubs = response.hubs.filter((hub) => hub.publishingStoreIds.length > 0);
  const invalidHubs = publishingHubs.filter((hub) => hub.connection.status !== "valid");
  let eligibleProducts = 0;
  let ineligibleProducts = 0;
  for (const hub of publishingHubs) {
    for (const version of versions) {
      if (version.status !== "available" || !hub.publishingStoreIds.includes(version.product.storeId)) continue;
      if (marketplaceConnectedHubProductEligibility(version.product).eligible) eligibleProducts += 1;
      else ineligibleProducts += 1;
    }
  }
  const details = {
    hubs: response.hubs.length,
    publishingHubs: publishingHubs.length,
    invalidHubs: invalidHubs.length,
    eligibleProducts,
    ineligibleProducts,
    providerAdapter: response.infrastructure.providerAdapter,
    secretStore: response.infrastructure.secretStore,
  };
  if (!publishingHubs.length) {
    return { id: "connected_hubs", status: "ready", message: "No connected hub publishing whitelist is configured.", details };
  }
  if (!response.infrastructure.persistence || !response.infrastructure.secretStore || !response.infrastructure.providerAdapter) {
    return { id: "connected_hubs", status: "blocked", message: "Connected hub publishing is configured, but durable persistence, secret storage, or the provider adapter is unavailable.", details };
  }
  if (invalidHubs.length) {
    return { id: "connected_hubs", status: "blocked", message: "One or more whitelisted connected hubs do not have a valid authenticated connection.", details };
  }
  if (ineligibleProducts) {
    return { id: "connected_hubs", status: "warning", message: "Some releases will be skipped because they do not use strict folder tracking with a Maven coordinate; eligible products remain publishable.", details };
  }
  return { id: "connected_hubs", status: "ready", message: "Connected hub authentication, publishing infrastructure, and product eligibility checks passed.", details };
}

async function persistPublicationFailure(
  dependencies: MarketplaceConnectedHubDependencies,
  persistence: PlatformMarketplaceConnectedHubPersistence,
  publicationId: string,
  stored: MarketplaceConnectedHubStoredRecord<MarketplaceConnectedHubPublication> | null | undefined,
  candidate: { hub: MarketplaceConnectedHub; version: MarketplaceProductVersion },
  now: Date,
  error: string,
): Promise<void> {
  const previous = stored?.payload as MarketplaceConnectedHubPublication | undefined;
  const attempts = Math.max(1, previous?.attempts ?? 1);
  const updatedAt = new Date().toISOString();
  const retry: MarketplaceConnectedHubPublication = {
    publicationId,
    idempotencyKey: publicationId,
    hubId: candidate.hub.hubId,
    storeId: candidate.version.product.storeId,
    productId: candidate.version.productId,
    version: candidate.version.version,
    status: "retrying",
    attempts,
    updatedAt,
    nextAttemptAt: new Date(now.getTime() + retryDelay(attempts)).toISOString(),
    lastError: cleanMessage(error),
  };
  await persistence.upsertPublication(
    dependencies.namespace,
    retry,
    { createdAt: stored?.createdAt ?? updatedAt, updatedAt },
    enrollmentTenant(dependencies),
  );
}

function publicationDue(publication: MarketplaceConnectedHubPublication | undefined, now: Date): boolean {
  if (!publication) return true;
  if (publication.status === "published") return false;
  if (publication.status === "retrying") return !publication.nextAttemptAt || Date.parse(publication.nextAttemptAt) <= now.getTime();
  if (publication.status === "publishing") return !publication.leaseUntil || Date.parse(publication.leaseUntil) <= now.getTime();
  return true;
}

function connectedHubPublicationId(hubId: string, version: MarketplaceProductVersion): string {
  const digest = createHash("sha256").update(JSON.stringify([
    "marketplace-connected-hub-publication/v1", hubId, version.product.storeId,
    version.productId, version.version, version.publishedAt,
  ])).digest("hex");
  return `marketplace-hub-publication-${digest.slice(0, 40)}`;
}

function assertSpacePolicy(policy: MarketplaceConnectedHubInstallationPolicy, targetSpaceId: string | undefined): void {
  if (policy.spaceRestriction.mode === "any") return;
  if (!targetSpaceId) throw new MarketplaceError("Connected hub installation requires an authenticated target space.", 422);
  const contains = policy.spaceRestriction.spaceIds.includes(targetSpaceId);
  if (policy.spaceRestriction.mode === "allowlist" ? !contains : contains) {
    throw new MarketplaceError(`Connected hub policy blocks installation in space '${targetSpaceId}'.`, 422);
  }
}

function assertMarkingPolicy(policy: MarketplaceConnectedHubInstallationPolicy, product: MarketplaceProduct): void {
  const references = product.foundryProduct?.markingReferences;
  const classifications = references?.classification ?? [];
  const maxRank = policy.highestClassification?.rank ?? 0;
  const excessive = classifications.filter((marking) => marking.rank > maxRank);
  if (excessive.length) {
    throw new MarketplaceError(`Connected hub policy blocks classification markings above rank ${maxRank}: ${excessive.map((item) => item.markingId).join(", ")}.`, 422);
  }
  const allowedOrganization = new Set(policy.organizationMarkingIds);
  const disallowedOrganization = normalizedIds(references?.organization ?? []).filter((id) => !allowedOrganization.has(id));
  if (disallowedOrganization.length) {
    throw new MarketplaceError(`Connected hub policy blocks organization markings: ${disallowedOrganization.join(", ")}.`, 422);
  }
  const allowedMandatory = new Set(policy.mandatoryMarkingIds);
  const disallowedMandatory = normalizedIds(references?.mandatory ?? []).filter((id) => !allowedMandatory.has(id));
  if (disallowedMandatory.length) {
    throw new MarketplaceError(`Connected hub policy blocks mandatory markings: ${disallowedMandatory.join(", ")}.`, 422);
  }
}

function normalizeInstallationPolicy(
  request: Partial<MarketplaceConnectedHubInstallationPolicy> | undefined,
  existing: MarketplaceConnectedHubInstallationPolicy | undefined,
): MarketplaceConnectedHubInstallationPolicy {
  const deniedResourceKinds = normalizedIds(request?.deniedResourceKinds ?? existing?.deniedResourceKinds ?? [])
    .map((kind) => {
      if (!SAFE_RESOURCE_KINDS.has(kind as MarketplaceResourceKind)) {
        throw new MarketplaceError(`Connected hub denied resource type '${kind}' is unsupported.`, 422);
      }
      return kind as MarketplaceResourceKind;
    });
  const rawSpace = request?.spaceRestriction ?? existing?.spaceRestriction ?? { mode: "any" as const };
  const spaceRestriction = rawSpace.mode === "any"
    ? { mode: "any" as const }
    : { mode: rawSpace.mode, spaceIds: normalizedIds(rawSpace.spaceIds) };
  if (spaceRestriction.mode !== "any" && !spaceRestriction.spaceIds.length) {
    throw new MarketplaceError("Connected hub space allowlist or denylist requires at least one space ID.", 422);
  }
  const highest = request?.highestClassification ?? existing?.highestClassification;
  if (highest && (!optionalId(highest.markingId, 200) || !Number.isSafeInteger(highest.rank) || highest.rank < 0)) {
    throw new MarketplaceError("Connected hub highest classification marking is invalid.", 422);
  }
  return {
    deniedResourceKinds,
    spaceRestriction,
    ...(highest ? { highestClassification: { markingId: highest.markingId.trim(), rank: highest.rank } } : {}),
    organizationMarkingIds: normalizedIds(request?.organizationMarkingIds ?? existing?.organizationMarkingIds ?? []),
    mandatoryMarkingIds: normalizedIds(request?.mandatoryMarkingIds ?? existing?.mandatoryMarkingIds ?? []),
  };
}

function requirePersistence(dependencies: MarketplaceConnectedHubDependencies): PlatformPersistenceService {
  enrollmentTenant(dependencies);
  if (!dependencies.persistence?.status().enabled || !dependencies.persistence.marketplaceConnectedHubs) {
    throw new MarketplaceError("Connected hubs require durable platform persistence.", 503);
  }
  return dependencies.persistence;
}

function requireSecrets(dependencies: MarketplaceConnectedHubDependencies): PlatformSecretStore {
  if (!dependencies.secrets) throw new MarketplaceError("Connected hubs require the platform secret store.", 503);
  return dependencies.secrets;
}

function recordScope(dependencies: MarketplaceConnectedHubDependencies) {
  return {
    namespace: dependencies.namespace,
    area: CONNECTED_HUB_AREA,
    ...enrollmentTenant(dependencies),
  };
}

function enrollmentTenant(dependencies: MarketplaceConnectedHubDependencies): PlatformTenantScope {
  return requireMarketplaceConnectedHubTenant(dependencies.tenant);
}

async function audit(
  dependencies: MarketplaceConnectedHubDependencies,
  eventType: string,
  recordId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await dependencies.persistence?.appendEvent({
    ...recordScope(dependencies), eventType, recordId, payload,
  });
}

function normalizedHubUrl(input: unknown): string {
  const value = requiredText(input, "Apollo hub URL is required", 2_000);
  let url: URL;
  try { url = new URL(value); } catch { throw new MarketplaceError("Apollo hub URL is invalid.", 422); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new MarketplaceError("Apollo hub URL must be an HTTPS origin without credentials, query, or fragment.", 422);
  }
  return url.toString().replace(/\/$/u, "");
}

function requiredText(value: unknown, message: string, max: number): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized || normalized.length > max || /[\u0000-\u001f\u007f]/u.test(normalized)) {
    throw new MarketplaceError(message, 400);
  }
  return normalized;
}

function safeId(value: unknown, label: string, max = 200): string {
  const normalized = optionalId(value, max);
  if (!normalized) throw new MarketplaceError(`${label} is invalid.`, 400);
  return normalized;
}

function optionalId(value: unknown, max: number): string | undefined {
  const normalized = typeof value === "string" ? value.trim() : "";
  return normalized && normalized.length <= max && /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/u.test(normalized)
    ? normalized
    : undefined;
}

function normalizedIds(values: readonly unknown[]): string[] {
  return [...new Set(values.map((value) => optionalId(value, 300)).filter((value): value is string => Boolean(value)))].sort();
}

function validMavenSegment(value: string, allowDots: boolean): boolean {
  const pattern = allowDots
    ? /^[A-Za-z0-9_]+(?:[.-][A-Za-z0-9_]+)+$/u
    : /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,199}$/u;
  return typeof value === "string" && value.length <= 200 && pattern.test(value);
}

function retryDelay(attempts: number): number {
  return Math.min(PUBLISH_RETRY_MAX_MS, PUBLISH_RETRY_BASE_MS * (2 ** Math.max(0, attempts - 1)));
}

function safeError(error: unknown): string {
  return cleanMessage(error instanceof Error ? error.message : String(error));
}

function cleanMessage(message: string): string {
  return message.replace(/[\r\n]+/gu, " ").trim().slice(0, 1_000);
}
