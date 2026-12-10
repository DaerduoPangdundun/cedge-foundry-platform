import { createDeveloperApplicationTokenAuthority, developerApplicationLongLivedClaims, verifiedCredentialSource } from "../developer_application_token_authority.js";
import { createDeveloperApplicationExecutionAuthority, verifyDeveloperApplicationExecutionAuthority } from "../developer_application_execution_authority.js";
import { DeveloperApplicationError } from "../developer_application_error.js";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { DeveloperApplicationRecord, DeveloperApplicationTokenIssueRequest, DeveloperApplicationTokenRecord } from "#shared/developer-applications";
import { canonicalJson } from "#osdk-generator";
import { type StoredDeveloperApplicationAuthorizationClient, type StoredDeveloperApplicationLongLivedToken } from "../developer_application_persistence.js";
import { configureDeveloperApplicationTokenSecret, issueDeveloperApplicationToken, verifyDeveloperApplicationToken, type DeveloperApplicationTokenClaims } from "../developer_application_token.js";
import type { DeveloperApplicationAccessContext, DeveloperApplicationService, CreateDeveloperApplicationServiceOptions } from "../contracts/developer_application_contract.js";
import { requiredText, assertSafeId, requiredSafeId, requiredSemver, boundedLimit, errorCode } from "../validation/developer_application_values.js";
import { LONG_LIVED_TOKEN_PREFIX, DEFAULT_LONG_LIVED_TOKEN_DAYS, MAX_LONG_LIVED_TOKEN_DAYS, publicLongLivedToken, constantTimeTextEqual } from "./developer_application_credential_values.js";
import type { DeveloperApplicationRuntime } from "../runtime/developer_application_runtime.js";

type Ports = Pick<
  DeveloperApplicationRuntime,
  | "namespace"
  | "store"
  | "now"
  | "tenant"
  | "requireApplication"
  | "withApplicationLock"
  | "appendAudit"
  | "auditEvent"
  | "saveUsage"
>;

type Operations = Pick<
  DeveloperApplicationService,
  | "issueToken"
  | "listLongLivedTokens"
  | "createLongLivedToken"
  | "revokeLongLivedToken"
  | "authorizeToken"
  | "captureExecutionAuthority"
  | "authorizeExecutionAuthority"
>;

export type DeveloperApplicationBoundTokenIssuer = (application: DeveloperApplicationRecord, request: DeveloperApplicationTokenIssueRequest, context: DeveloperApplicationAccessContext,
  authorizationClient?: StoredDeveloperApplicationAuthorizationClient) => Promise<DeveloperApplicationTokenRecord>;

export function createDeveloperApplicationTokenOperations(ports: Ports, options: Pick<CreateDeveloperApplicationServiceOptions, "appRoot" | "tokenSecret" | "resolveOperationBinding">): {
  issueBoundToken: DeveloperApplicationBoundTokenIssuer;
  methods: Operations;
} {
  const { namespace, store, now, tenant, requireApplication, withApplicationLock, appendAudit, auditEvent, saveUsage } = ports;
  let applicationTokenSecret = options.tokenSecret;

  const signingSecret = () =>
  (applicationTokenSecret ??= configureDeveloperApplicationTokenSecret(
    options.appRoot,
  ));

  const issueBoundToken = async (
    application: DeveloperApplicationRecord,
    request: DeveloperApplicationTokenIssueRequest,
    context: DeveloperApplicationAccessContext,
    authorizationClient?: StoredDeveloperApplicationAuthorizationClient,
  ): Promise<DeveloperApplicationTokenRecord> => {
    if (application.status !== "active") {
      throw new DeveloperApplicationError(
        "developer application is not active",
        409,
        "APPLICATION_NOT_ACTIVE",
      );
    }
    const semver = request.semver
      ? requiredSemver(request.semver)
      : application.latestReadySdkVersion;
    if (!semver)
      throw new DeveloperApplicationError(
        "developer application has no ready SDK version",
        409,
        "SDK_VERSION_NOT_READY",
      );
    const version = await store.getVersion(
      namespace,
      application.applicationId,
      semver,
      tenant(context),
    );
    if (!version)
      throw new DeveloperApplicationError(
        "SDK version not found",
        404,
        "SDK_VERSION_NOT_FOUND",
      );
    if (version.status === "revoked") {
      throw new DeveloperApplicationError(
        "SDK version is revoked",
        403,
        "SDK_VERSION_REVOKED",
      );
    }
    const scope = tenant(context);
    const primaryCredentialSource = verifiedCredentialSource(
      context.principalSource,
    );
    let issued: ReturnType<typeof issueDeveloperApplicationToken>;
    try {
      issued = issueDeveloperApplicationToken(
        {
          actor: context.actor,
          applicationId: application.applicationId,
          projectId: application.projectId,
          versionId: version.versionId,
          semver: version.semver,
          manifestSha256: version.snapshotSha256,
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          authorizationMode:
            authorizationClient?.authorizationMode ??
            application.authorizationProfile.mode,
          ...(primaryCredentialSource ? { primaryCredentialSource } : {}),
          ...(authorizationClient
            ? {
              authorizationClientId: authorizationClient.clientId,
              authorizationClientCredentialVersion:
                authorizationClient.credentialVersion,
            }
            : {}),
          ttlSeconds: request.ttlSeconds,
        },
        signingSecret(),
        new Date(now()),
      );
    } catch (error) {
      throw new DeveloperApplicationError(
        error instanceof Error
          ? error.message
          : "invalid application token request",
        400,
        "INVALID_APPLICATION_TOKEN_REQUEST",
      );
    }
    const record: DeveloperApplicationTokenRecord = {
      applicationToken: issued.token,
      tokenType: "FoundryApplicationContext",
      applicationId: application.applicationId,
      projectId: application.projectId,
      versionId: version.versionId,
      semver: version.semver,
      manifestSha256: version.snapshotSha256,
      ...(authorizationClient
        ? {
          authorizationClientId: authorizationClient.clientId,
          authorizationClientCredentialVersion:
            authorizationClient.credentialVersion,
        }
        : {}),
      ...(primaryCredentialSource ? { primaryCredentialSource } : {}),
      issuedAt: new Date(issued.claims.issuedAt * 1000).toISOString(),
      expiresAt: new Date(issued.claims.expiresAt * 1000).toISOString(),
      requiresPlatformIdentity: true,
    };
    await appendAudit(
      "developer-application.token-issued",
      application.applicationId,
      context,
      {
        authorizationMode: issued.claims.authorizationMode,
        authorizationClientId: authorizationClient?.clientId,
        credentialVersion: authorizationClient?.credentialVersion,
        expiresAt: record.expiresAt,
        primaryCredentialSource,
        semver: version.semver,
        tokenId: issued.claims.tokenId,
        versionId: version.versionId,
      },
    );
    return record;
  };

  const resolveLongLivedToken = async (
    credential: string,
    context: DeveloperApplicationAccessContext,
  ): Promise<{
    claims: DeveloperApplicationTokenClaims;
    stored: StoredDeveloperApplicationLongLivedToken;
  }> => {
    const parts = credential.split(".");
    if (
      parts.length !== 4 ||
      parts[0] !== LONG_LIVED_TOKEN_PREFIX ||
      credential.length > 2_048
    ) {
      throw new DeveloperApplicationError(
        "invalid long-lived application token",
        401,
        "APPLICATION_TOKEN_INVALID",
      );
    }
    let applicationId: string;
    let tokenId: string;
    try {
      applicationId = Buffer.from(parts[1]!, "base64url").toString("utf8");
      tokenId = Buffer.from(parts[2]!, "base64url").toString("utf8");
      assertSafeId(applicationId, "application id");
      assertSafeId(tokenId, "token id");
    } catch {
      throw new DeveloperApplicationError(
        "invalid long-lived application token",
        401,
        "APPLICATION_TOKEN_INVALID",
      );
    }
    const stored = await store.getLongLivedToken(
      namespace,
      applicationId,
      tokenId,
      tenant(context),
    );
    if (
      !stored ||
      !constantTimeTextEqual(
        stored.tokenHash,
        createHash("sha256").update(credential).digest("hex"),
      )
    ) {
      throw new DeveloperApplicationError(
        "invalid long-lived application token",
        401,
        "APPLICATION_TOKEN_INVALID",
      );
    }
    return { stored, claims: developerApplicationLongLivedClaims(stored, now) };
  };

  const resolveTokenForAuthority = async (token: string, context: DeveloperApplicationAccessContext) => {
    if (token.startsWith(`${LONG_LIVED_TOKEN_PREFIX}.`)) {
      const resolved = await resolveLongLivedToken(token, context);
      return { claims: resolved.claims, longLivedToken: resolved.stored };
    }
    const verified = verifyDeveloperApplicationToken(token, signingSecret(), new Date(now()));
    if (!verified.ok) throw new DeveloperApplicationError(verified.reason, 401, "APPLICATION_TOKEN_INVALID");
    return { claims: verified.claims, longLivedToken: undefined };
  };

  const tokenAuthority = createDeveloperApplicationTokenAuthority({    
namespace, store, now, tenant, requireApplication,
    resolveOperationBinding: options.resolveOperationBinding, appendAudit, auditEvent, saveUsage, errorCode  
});
  return {
    issueBoundToken, methods: {
      issueToken: async (applicationId, request, context) => {
        const application = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        if (application.authorizationProfile.mode === "service_principal") {
          throw new DeveloperApplicationError(
            "service-principal applications require a confidential authorization client exchange",
            409,
            "AUTHORIZATION_CLIENT_REQUIRED",
          );
        }
        const publicClient = (
          await store.listAllAuthorizationClients(
            namespace,
            applicationId,
            tenant(context),
          )
        ).find(
          (client) =>
            client.clientType === "public" && client.status === "active",
        );
        return issueBoundToken(application, request, context, publicClient);
      },

      listLongLivedTokens: async (applicationId, limit, context) => {
        await requireApplication(applicationId, context);
        const tokens = await store.listLongLivedTokens(
          namespace,
          applicationId,
          boundedLimit(limit),
          tenant(context),
        );
        return tokens.map(publicLongLivedToken);
      },

      createLongLivedToken: (applicationId, request, context) =>
        withApplicationLock(applicationId, context, async () => {
          const application = await requireApplication(
            applicationId,
            context,
            "edit",
          );
          if (application.status !== "active") {
            throw new DeveloperApplicationError(
              "developer application is not active",
              409,
              "APPLICATION_NOT_ACTIVE",
            );
          }
          if (application.authorizationProfile.mode === "service_principal") {
            throw new DeveloperApplicationError(
              "service-principal applications must use a confidential authorization client",
              409,
              "AUTHORIZATION_CLIENT_REQUIRED",
            );
          }
          const displayName = requiredText(request.displayName, "displayName");
          const semver = request.semver
            ? requiredSemver(request.semver)
            : application.latestReadySdkVersion;
          if (!semver)
            throw new DeveloperApplicationError(
              "developer application has no ready SDK version",
              409,
              "SDK_VERSION_NOT_READY",
            );
          const version = await store.getVersion(
            namespace,
            applicationId,
            semver,
            tenant(context),
          );
          if (!version)
            throw new DeveloperApplicationError(
              "SDK version not found",
              404,
              "SDK_VERSION_NOT_FOUND",
            );
          if (version.status === "revoked")
            throw new DeveloperApplicationError(
              "SDK version is revoked",
              403,
              "SDK_VERSION_REVOKED",
            );
          const expiresInDays =
            request.expiresInDays ?? DEFAULT_LONG_LIVED_TOKEN_DAYS;
          if (
            !Number.isInteger(expiresInDays) ||
            expiresInDays < 1 ||
            expiresInDays > MAX_LONG_LIVED_TOKEN_DAYS
          ) {
            throw new DeveloperApplicationError(
              `long-lived token expiry must be between 1 and ${MAX_LONG_LIVED_TOKEN_DAYS} days`,
              422,
              "INVALID_LONG_LIVED_TOKEN_EXPIRY",
            );
          }
          const issuedAt = now();
          const tokenId = randomUUID();
          const credential = [
            LONG_LIVED_TOKEN_PREFIX,
            Buffer.from(applicationId, "utf8").toString("base64url"),
            Buffer.from(tokenId, "utf8").toString("base64url"),
            randomBytes(32).toString("base64url"),
          ].join(".");
          const scope = tenant(context);
          const stored: StoredDeveloperApplicationLongLivedToken = {
            tokenId,
            displayName,
            applicationId,
            projectId: application.projectId,
            versionId: version.versionId,
            semver: version.semver,
            manifestSha256: version.snapshotSha256,
            actor: context.actor,
            status: "active",
            issuedAt,
            expiresAt: new Date(
              new Date(issuedAt).getTime() + expiresInDays * 86_400_000,
            ).toISOString(),
            createdBy: context.actor,
            tokenHash: createHash("sha256").update(credential).digest("hex"),
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            authorizationMode: application.authorizationProfile.mode,
          };
          await store.commitLongLivedTokenMutation(
            namespace,
            stored,
            auditEvent(
              "developer-application.long-lived-token.created",
              applicationId,
              context,
              {
                tokenId,
                displayName,
                semver: version.semver,
                expiresAt: stored.expiresAt,
              },
            ),
            { ...tenant(context), createOnly: true },
          );
          return {
            token: publicLongLivedToken(stored),
            applicationToken: credential,
          };
        }),

      revokeLongLivedToken: (applicationId, tokenId, context) =>
        withApplicationLock(applicationId, context, async () => {
          await requireApplication(applicationId, context, "edit");
          const stored = await store.getLongLivedToken(
            namespace,
            applicationId,
            requiredSafeId(tokenId, "token id"),
            tenant(context),
          );
          if (!stored)
            throw new DeveloperApplicationError(
              "long-lived application token not found",
              404,
              "LONG_LIVED_TOKEN_NOT_FOUND",
            );
          if (stored.status === "revoked") return publicLongLivedToken(stored);
          const revoked: StoredDeveloperApplicationLongLivedToken = {
            ...stored,
            status: "revoked",
            revokedAt: now(),
            revokedBy: context.actor,
          };
          await store.commitLongLivedTokenMutation(
            namespace,
            revoked,
            auditEvent(
              "developer-application.long-lived-token.revoked",
              applicationId,
              context,
              { tokenId: stored.tokenId },
            ),
            tenant(context),
          );
          return publicLongLivedToken(revoked);
        }),

      authorizeToken: async (token, requirement, context) => {
        const started = performance.now(), resolved = await resolveTokenForAuthority(token, context);
        return tokenAuthority.authorizeClaims(resolved.claims, resolved.longLivedToken, requirement, context, started);
      },

      captureExecutionAuthority: async (token, requirement, context) => {
        const resolved = await resolveTokenForAuthority(token, context);
        await tokenAuthority.authorizeClaims(resolved.claims, resolved.longLivedToken, requirement, context);
        return createDeveloperApplicationExecutionAuthority(resolved.claims, requirement, namespace, signingSecret(), resolved.longLivedToken?.tokenHash);
      },

      authorizeExecutionAuthority: async (reference, requirement, context) => {
        const body = verifyDeveloperApplicationExecutionAuthority(reference, requirement, namespace, signingSecret(), new Date(now()).getTime());
        let stored: StoredDeveloperApplicationLongLivedToken | undefined;
        if (body.longLivedTokenHash) {
          stored = await store.getLongLivedToken(namespace, body.claims.applicationId, body.claims.tokenId, tenant(context)) ?? undefined;
          if (!stored || !constantTimeTextEqual(stored.tokenHash, body.longLivedTokenHash)
            || canonicalJson(developerApplicationLongLivedClaims(stored, now)) !== canonicalJson(body.claims)) {
            throw new DeveloperApplicationError("Application execution credential changed or was revoked", 403, "APPLICATION_EXECUTION_CREDENTIAL_REVOKED");
          }
        }
        return tokenAuthority.authorizeClaims(body.claims, stored, requirement, context);
      }
    }
  };
}
