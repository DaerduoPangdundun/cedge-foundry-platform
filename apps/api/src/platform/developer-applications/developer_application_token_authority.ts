import type {DeveloperApplicationRecord, DeveloperApplicationResourceSelection, DeveloperApplicationRestrictedResourceKind,
  DeveloperApplicationRestrictionRequirement, DeveloperApplicationVerifiedContext, DeveloperApplicationUsageRecord, OsdkResourceManifest} from "#shared/developer-applications";
import type {PlatformPrincipalSource} from "#shared/identity";
import type {DeveloperApplicationAccessContext, CreateDeveloperApplicationServiceOptions} from "./developer_application_service.js";
import type {DeveloperApplicationTokenClaims} from "./developer_application_token.js";
import type {DeveloperApplicationAuditEvent, DeveloperApplicationPersistence, StoredDeveloperApplicationLongLivedToken} from "./developer_application_persistence.js";
import {DeveloperApplicationError} from "./developer_application_error.js";
import {normalizeOperationBindings, intersectOperationBindings, canonicalOperationBinding, operationBindingAuditMetadata} from "./developer_application_operation_bindings.js";

interface TokenAuthorityPorts {
  namespace: string; store: DeveloperApplicationPersistence; now(): string;
  tenant(context: DeveloperApplicationAccessContext): {organizationId: string; spaceId: string};
  requireApplication(id: string, context: DeveloperApplicationAccessContext): Promise<DeveloperApplicationRecord>;
  resolveOperationBinding?: CreateDeveloperApplicationServiceOptions["resolveOperationBinding"];
  appendAudit(type: string, id: string, context: DeveloperApplicationAccessContext, payload: Record<string, unknown>): Promise<void>;
  auditEvent(type: string, id: string, context: DeveloperApplicationAccessContext, payload: Record<string, unknown>): DeveloperApplicationAuditEvent;
  saveUsage(decision: DeveloperApplicationUsageRecord["decision"], claims: DeveloperApplicationTokenClaims,
    requirement: DeveloperApplicationRestrictionRequirement, context: DeveloperApplicationAccessContext, reason?: string, latency?: number): Promise<void>;
  errorCode(error: unknown): string;
}
/** One native policy path for primary SDK requests and sealed background references. */
export function createDeveloperApplicationTokenAuthority(ports: TokenAuthorityPorts) {
  const {namespace, store, now, tenant, requireApplication, resolveOperationBinding, appendAudit, auditEvent, saveUsage, errorCode} = ports;
  return {authorizeClaims: async (claims: DeveloperApplicationTokenClaims, longLivedToken: StoredDeveloperApplicationLongLivedToken | undefined,
    requirement: DeveloperApplicationRestrictionRequirement, context: DeveloperApplicationAccessContext,
    authorizationStartedAt = performance.now()): Promise<DeveloperApplicationVerifiedContext> => {
      try {
        const scope = tenant(context);
        if (
          claims.actor !== context.actor ||
          claims.organizationId !== scope.organizationId ||
          claims.spaceId !== scope.spaceId
        ) {
          throw new DeveloperApplicationError(
            "application token identity binding mismatch",
            403,
            "APPLICATION_TOKEN_IDENTITY_MISMATCH",
          );
        }
        if (
          claims.primaryCredentialSource &&
          claims.primaryCredentialSource !==
            verifiedCredentialSource(context.principalSource)
        ) {
          throw new DeveloperApplicationError(
            "application token primary credential binding mismatch",
            403,
            "APPLICATION_TOKEN_CREDENTIAL_SOURCE_MISMATCH",
          );
        }
        if (!requirement.projectId) {
          throw new DeveloperApplicationError(
            "application token requests require explicit project scope",
            403,
            "APPLICATION_TOKEN_PROJECT_REQUIRED",
          );
        }
        if (
          (context.projectId && claims.projectId !== context.projectId) ||
          (requirement.projectId && claims.projectId !== requirement.projectId)
        ) {
          throw new DeveloperApplicationError(
            "application token project binding mismatch",
            403,
            "APPLICATION_TOKEN_PROJECT_MISMATCH",
          );
        }
        const boundContext = { ...context, projectId: claims.projectId };
        const application = await requireApplication(
          claims.applicationId,
          boundContext,
        );
        if (
          application.authorizationProfile.sharedOrganizationIds?.length &&
          !application.authorizationProfile.sharedOrganizationIds.includes(
            scope.organizationId,
          )
        ) {
          throw new DeveloperApplicationError(
            "application is not shared with this organization",
            403,
            "APPLICATION_ORGANIZATION_FORBIDDEN",
          );
        }
        if (
          application.authorizationProfile.sharedPrincipalIds?.length &&
          !application.authorizationProfile.sharedPrincipalIds.some(
            (principalId) =>
              principalId === context.actor ||
              context.actorGroups?.includes(principalId),
          )
        ) {
          throw new DeveloperApplicationError(
            "application is not shared with this principal",
            403,
            "APPLICATION_PRINCIPAL_FORBIDDEN",
          );
        }
        if (application.status !== "active") {
          throw new DeveloperApplicationError(
            "developer application is not active",
            403,
            "APPLICATION_NOT_ACTIVE",
          );
        }
        if (claims.authorizationClientId) {
          const authorizationClient = await store.getAuthorizationClient(
            namespace,
            claims.applicationId,
            claims.authorizationClientId,
            tenant(context),
          );
          if (!authorizationClient || authorizationClient.status !== "active") {
            throw new DeveloperApplicationError(
              "authorization client is revoked or missing",
              403,
              "AUTHORIZATION_CLIENT_REVOKED",
            );
          }
          if (
            authorizationClient.credentialVersion !==
              claims.authorizationClientCredentialVersion ||
            (authorizationClient.clientType === "confidential" &&
              authorizationClient.principalId !== claims.actor)
          ) {
            throw new DeveloperApplicationError(
              "application token authorization client binding is stale",
              403,
              "AUTHORIZATION_CLIENT_BINDING_STALE",
            );
          }
        }
        const version = await store.getVersion(
          namespace,
          claims.applicationId,
          claims.semver,
          tenant(context),
        );
        if (
          !version ||
          version.versionId !== claims.versionId ||
          version.snapshotSha256 !== claims.manifestSha256
        ) {
          throw new DeveloperApplicationError(
            "application token SDK binding is invalid",
            403,
            "APPLICATION_TOKEN_VERSION_MISMATCH",
          );
        }
        if (version.status === "revoked") {
          throw new DeveloperApplicationError(
            "SDK version is revoked",
            403,
            "SDK_VERSION_REVOKED",
          );
        }
        const operationBindings = intersectOperationBindings(application.resourceSelection.operationBindings, version.resourceManifest.selection.operationBindings);
        if (requirement.operation === "platform.operation") {
          const binding = normalizeOperationBindings([requirement.operationBinding])[0]!;
          if (!operationBindings.some(candidate => canonicalOperationBinding(candidate) === canonicalOperationBinding(binding))) {
            throw new DeveloperApplicationError("Exact application operation binding is not published and currently selected", 403, "APPLICATION_OPERATION_BINDING_FORBIDDEN");
          }
          if (!resolveOperationBinding) throw new DeveloperApplicationError("Operation binding authority is unavailable", 503, "OPERATION_BINDING_AUTHORITY_UNAVAILABLE");
          await resolveOperationBinding(binding, boundContext);
        } else if (requirement.operation !== "platform.operations.discover" &&
          application.authorizationProfile.restrictionMode === "restricted" &&
          (!application.resourceSelection.platformOperations.includes(
            requirement.operation,
          ) ||
            !version.resourceManifest.selection.platformOperations.includes(
              requirement.operation,
            ))
        ) {
          throw new DeveloperApplicationError(
            "application token operation is not allowed",
            403,
            "APPLICATION_OPERATION_FORBIDDEN",
            {
              operation: requirement.operation,
            },
          );
        }
        for (const resource of requirement.resources ?? []) {
          if (
            application.authorizationProfile.restrictionMode === "restricted" &&
            (!applicationSelectionIncludesResource(
              application.resourceSelection,
              version.resourceManifest,
              resource.kind,
              resource.id,
            ) ||
              !manifestIncludesResource(
                version.resourceManifest,
                resource.kind,
                resource.id,
              ))
          ) {
            throw new DeveloperApplicationError(
              "application token resource is not allowed",
              403,
              "APPLICATION_RESOURCE_FORBIDDEN",
              {
                resourceId: resource.id,
                resourceKind: resource.kind,
              },
            );
          }
        }
        await appendAudit(
          "developer-application.token-authorized",
          claims.applicationId,
          boundContext,
          {
            operation: requirement.operation,
            ...operationBindingAuditMetadata(requirement),
            resources: requirement.resources ?? [],
            semver: claims.semver,
            tokenId: claims.tokenId,
            versionId: claims.versionId,
          },
        );
        await saveUsage(
          "authorized",
          claims,
          requirement,
          boundContext,
          undefined,
          performance.now() - authorizationStartedAt,
        );
        if (longLivedToken) {
          await store.commitLongLivedTokenMutation(
            namespace,
            { ...longLivedToken, lastUsedAt: now() },
            auditEvent(
              "developer-application.long-lived-token.used",
              claims.applicationId,
              boundContext,
              {
                tokenId: claims.tokenId,
                operation: requirement.operation,
              },
            ),
            tenant(boundContext),
          );
        }
        return {
          operationBindings: structuredClone(operationBindings),
          applicationId: claims.applicationId,
          projectId: claims.projectId,
          versionId: claims.versionId,
          semver: claims.semver,
          manifestSha256: claims.manifestSha256,
          tokenId: claims.tokenId,
          actor: claims.actor,
          ...(claims.authorizationClientId
            ? { authorizationClientId: claims.authorizationClientId }
            : {}),
          ...(claims.primaryCredentialSource
            ? { primaryCredentialSource: claims.primaryCredentialSource }
            : {}),
          authorizationMode: claims.authorizationMode,
          expiresAt: new Date(claims.expiresAt * 1000).toISOString(),
        };
      } catch (error) {
        const reasonCode =
          errorCode(error) ?? "APPLICATION_AUTHORIZATION_FAILED";
        await Promise.allSettled([
          saveUsage(
            "denied",
            claims,
            requirement,
            { ...context, projectId: claims.projectId },
            reasonCode,
            performance.now() - authorizationStartedAt,
          ),
          appendAudit(
            "developer-application.token-denied",
            claims.applicationId,
            { ...context, projectId: claims.projectId },
            {
              operation: requirement.operation,
              reasonCode,
              ...operationBindingAuditMetadata(requirement),
              resources: requirement.resources ?? [],
              semver: claims.semver,
              tokenId: claims.tokenId,
              versionId: claims.versionId,
            },
          ),
        ]);
        throw error;
      }
  }};
}

function selectionIncludesResource(
  selection: DeveloperApplicationResourceSelection,
  kind: NonNullable<
    DeveloperApplicationRestrictionRequirement["resources"]
  >[number]["kind"],
  id: string,
): boolean {
  if (kind === "object_type") return selection.objectTypeIds.includes(id);
  if (kind === "interface_type") return selection.interfaceTypeIds.includes(id);
  if (kind === "link_type") return selection.linkTypeIds.includes(id);
  if (kind === "action_type") return selection.actionTypeIds.includes(id);
  return selection.logicFunctionIds.includes(id);
}

function manifestIncludesResource(
  manifest: OsdkResourceManifest,
  kind: DeveloperApplicationRestrictedResourceKind,
  resourceId: string,
): boolean {
  switch (kind) {
    case "object_type":
      return (
        manifest.selection.objectTypeIds.includes(resourceId) ||
        (manifest.interfaceTypes ?? []).some(
          (interfaceType) =>
            (manifest.selection.interfaceTypeIds ?? []).includes(
              interfaceType.id,
            ) && interfaceType.implementedBy.includes(resourceId),
        )
      );
    case "interface_type":
      return (manifest.selection.interfaceTypeIds ?? []).includes(resourceId);
    case "link_type":
      return manifest.selection.linkTypeIds.includes(resourceId);
    case "action_type":
      return manifest.selection.actionTypeIds.includes(resourceId);
    case "logic_function":
      return manifest.selection.logicFunctionIds.includes(resourceId);
  }
}

function applicationSelectionIncludesResource(
  selection: DeveloperApplicationResourceSelection,
  manifest: OsdkResourceManifest,
  kind: DeveloperApplicationRestrictedResourceKind,
  resourceId: string,
): boolean {
  if (selectionIncludesResource(selection, kind, resourceId)) return true;
  return (
    kind === "object_type" &&
    (manifest.interfaceTypes ?? []).some(
      (interfaceType) =>
        selection.interfaceTypeIds.includes(interfaceType.id) &&
        interfaceType.implementedBy.includes(resourceId),
    )
  );
}

export function verifiedCredentialSource(
  source: PlatformPrincipalSource | undefined,
): "api_key" | "verified_session" | undefined {
  return source === "api_key" || source === "verified_session"
    ? source
    : undefined;
}

/** Both raw credentials and durable references re-read this same canonical token policy. */
export function developerApplicationLongLivedClaims(stored: StoredDeveloperApplicationLongLivedToken, now: () => string): DeveloperApplicationTokenClaims {
    if (stored.status !== "active") {
      throw new DeveloperApplicationError(
        "long-lived application token is revoked",
        403,
        "APPLICATION_TOKEN_REVOKED",
      );
    }
    const expiresAt = Math.floor(new Date(stored.expiresAt).getTime() / 1_000);
    if (
      !Number.isFinite(expiresAt) ||
      expiresAt <= Math.floor(new Date(now()).getTime() / 1_000)
    ) {
      throw new DeveloperApplicationError(
        "long-lived application token expired",
        401,
        "APPLICATION_TOKEN_EXPIRED",
      );
    }
  return {
        version: 1,
        tokenId: stored.tokenId,
        actor: stored.actor,
        applicationId: stored.applicationId,
        projectId: stored.projectId,
        versionId: stored.versionId,
        semver: stored.semver,
        manifestSha256: stored.manifestSha256,
        organizationId: stored.organizationId,
        spaceId: stored.spaceId,
        authorizationMode: stored.authorizationMode,
        issuedAt: Math.floor(new Date(stored.issuedAt).getTime() / 1_000),
        expiresAt,
      };
}
