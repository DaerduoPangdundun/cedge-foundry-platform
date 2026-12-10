import { DeveloperApplicationError } from "../developer_application_error.js";
import { randomUUID } from "node:crypto";
import { withCompensatedPlatformSecretDelete, withCompensatedPlatformSecretPut } from "../../secrets/platform_secret_store.js";
import { type StoredDeveloperApplicationAuthorizationClient } from "../developer_application_persistence.js";
import type { DeveloperApplicationAccessContext, DeveloperApplicationService } from "../contracts/developer_application_contract.js";
import { assertMutable, requiredText, requiredSafeId, boundedLimit, contextAllowsProject } from "../validation/developer_application_values.js";
import { publicAuthorizationClient, authorizationClientAllowlist, generateAuthorizationClientSecret, authorizationClientSecretRef, constantTimeTextEqual } from "./developer_application_credential_values.js";
import type { DeveloperApplicationRuntime } from "../runtime/developer_application_runtime.js";
import type { DeveloperApplicationBoundTokenIssuer } from "./developer_application_tokens.js";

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
  | "requiredSecretStore"
>;

type Operations = Pick<
  DeveloperApplicationService,
  | "listAuthorizationClients"
  | "createAuthorizationClient"
  | "rotateAuthorizationClient"
  | "revokeAuthorizationClient"
  | "exchangeAuthorizationClientToken"
>;

export function createDeveloperApplicationAuthorizationClientOperations(ports: Ports, issueBoundToken: DeveloperApplicationBoundTokenIssuer): Operations {
  const { namespace, store, now, tenant, requireApplication, withApplicationLock, appendAudit, auditEvent, requiredSecretStore } = ports;
  const requireAuthorizationClient = async (
    applicationId: string,
    clientId: string,
    context: DeveloperApplicationAccessContext,
    permission: "view" | "edit" = "view",
  ): Promise<StoredDeveloperApplicationAuthorizationClient> => {
    await requireApplication(applicationId, context, permission);
    const client = await store.getAuthorizationClient(
      namespace,
      applicationId,
      requiredSafeId(clientId, "authorization client id"),
      tenant(context),
    );
    if (!client || !contextAllowsProject(client.projectId, context)) {
      throw new DeveloperApplicationError(
        "authorization client not found",
        404,
        "AUTHORIZATION_CLIENT_NOT_FOUND",
      );
    }
    return client;
  };
  return {
    listAuthorizationClients: async (applicationId, limit, context) => {
      await requireApplication(applicationId, context);
      return (
        await store.listAuthorizationClients(
          namespace,
          applicationId,
          boundedLimit(limit),
          tenant(context),
        )
      ).map(publicAuthorizationClient);
    },

    createAuthorizationClient: (applicationId, request, context) =>
      withApplicationLock(applicationId, context, async () => {
        const application = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertMutable(application);
        const displayName = requiredText(request.displayName, "displayName");
        const allowedModes = application.authorizationProfile.modes ?? [
          application.authorizationProfile.mode,
        ];
        const authorizationMode =
          request.authorizationMode ?? application.authorizationProfile.mode;
        if (!allowedModes.includes(authorizationMode)) {
          throw new DeveloperApplicationError(
            "authorization mode is not enabled for this application",
            422,
            "AUTHORIZATION_MODE_NOT_ENABLED",
          );
        }
        const confidential = authorizationMode === "service_principal";
        const principalId = confidential
          ? requiredSafeId(request.principalId, "principal id")
          : undefined;
        const clientId = `foundry-client-${randomUUID()}`;
        const at = now();
        const client: StoredDeveloperApplicationAuthorizationClient = {
          clientId,
          applicationId,
          projectId: application.projectId,
          displayName,
          clientType: confidential ? "confidential" : "public",
          authorizationMode: confidential
            ? "service_principal"
            : "user_delegated",
          ...(principalId ? { principalId } : {}),
          redirectUris: authorizationClientAllowlist(
            request.redirectUris,
            application.authorizationProfile.redirectUris,
            "redirect URI",
          ),
          corsOrigins: authorizationClientAllowlist(
            request.corsOrigins,
            application.authorizationProfile.corsOrigins,
            "CORS origin",
          ),
          status: "active",
          credentialVersion: 1,
          secretConfigured: confidential,
          createdAt: at,
          createdBy: context.actor,
          updatedAt: at,
          updatedBy: context.actor,
        };
        let clientSecret: string | undefined;
        const creationAudit = auditEvent(
          "developer-application.authorization-client.created",
          applicationId,
          context,
          {
            authorizationMode: client.authorizationMode,
            clientId,
            clientType: client.clientType,
            principalId,
          },
        );
        if (confidential) {
          clientSecret = generateAuthorizationClientSecret(clientId);
          const secrets = requiredSecretStore();
          const secretRef = authorizationClientSecretRef(
            applicationId,
            clientId,
          );
          await withCompensatedPlatformSecretPut(
            secrets,
            {
              ref: secretRef,
              scope: "platform",
              purpose: "developer_application_client_secret",
              value: clientSecret,
              label: `${application.displayName} / ${displayName}`,
              actor: { userId: context.actor },
            },
            async (storedSecretRef) => {
              await store.commitAuthorizationClientMutation(
                namespace,
                { ...client, secretRef: storedSecretRef },
                creationAudit,
                { createOnly: true, ...tenant(context) },
              );
            },
            { tenant: tenant(context) },
          );
        } else {
          await store.commitAuthorizationClientMutation(
            namespace,
            client,
            creationAudit,
            { createOnly: true, ...tenant(context) },
          );
        }
        return {
          client: publicAuthorizationClient(client),
          ...(clientSecret ? { clientSecret } : {}),
        };
      }),

    rotateAuthorizationClient: (applicationId, clientId, context) =>
      withApplicationLock(applicationId, context, async () => {
        const client = await requireAuthorizationClient(
          applicationId,
          clientId,
          context,
          "edit",
        );
        if (client.status !== "active") {
          throw new DeveloperApplicationError(
            "authorization client is revoked",
            410,
            "AUTHORIZATION_CLIENT_REVOKED",
          );
        }
        if (client.clientType !== "confidential" || !client.secretRef) {
          throw new DeveloperApplicationError(
            "public authorization clients do not have a client secret",
            409,
            "AUTHORIZATION_CLIENT_NOT_CONFIDENTIAL",
          );
        }
        const clientSecret = generateAuthorizationClientSecret(client.clientId);
        const at = now();
        const updated: StoredDeveloperApplicationAuthorizationClient = {
          ...client,
          credentialVersion: client.credentialVersion + 1,
          secretConfigured: true,
          updatedAt: at,
          updatedBy: context.actor,
          lastRotatedAt: at,
          lastRotatedBy: context.actor,
        };
        const rotationAudit = auditEvent(
          "developer-application.authorization-client.rotated",
          applicationId,
          context,
          {
            clientId: client.clientId,
            credentialVersion: updated.credentialVersion,
            priorCredentialVersion: client.credentialVersion,
          },
        );
        await withCompensatedPlatformSecretPut(
          requiredSecretStore(),
          {
            ref: client.secretRef.ref,
            scope: client.secretRef.scope,
            purpose: client.secretRef.purpose,
            value: clientSecret,
            label: client.secretRef.label ?? client.displayName,
            actor: { userId: context.actor },
          },
          async (secretRef) => {
            await store.commitAuthorizationClientMutation(
              namespace,
              { ...updated, secretRef },
              rotationAudit,
              tenant(context),
            );
          },
          { tenant: tenant(context) },
        );
        return { client: publicAuthorizationClient(updated), clientSecret };
      }),

    revokeAuthorizationClient: (applicationId, clientId, context) =>
      withApplicationLock(applicationId, context, async () => {
        const client = await requireAuthorizationClient(
          applicationId,
          clientId,
          context,
          "edit",
        );
        if (client.status === "revoked")
          return publicAuthorizationClient(client);
        const at = now();
        const revoked: StoredDeveloperApplicationAuthorizationClient = {
          ...client,
          status: "revoked",
          credentialVersion: client.credentialVersion + 1,
          secretConfigured: false,
          secretRef: undefined,
          updatedAt: at,
          updatedBy: context.actor,
          revokedAt: at,
          revokedBy: context.actor,
        };
        const revocationAudit = auditEvent(
          "developer-application.authorization-client.revoked",
          applicationId,
          context,
          {
            clientId: client.clientId,
            credentialVersion: revoked.credentialVersion,
          },
        );
        const persistRevocation = () =>
          store.commitAuthorizationClientMutation(
            namespace,
            revoked,
            revocationAudit,
            tenant(context),
          );
        if (client.secretRef) {
          await withCompensatedPlatformSecretDelete(
            requiredSecretStore(),
            client.secretRef,
            persistRevocation,
            {
              actor: { userId: context.actor },
              tenant: tenant(context),
            },
          );
        } else {
          await persistRevocation();
        }
        return publicAuthorizationClient(revoked);
      }),

    exchangeAuthorizationClientToken: async (
      applicationId,
      clientId,
      request,
      context,
    ) => {
      const application = await requireApplication(applicationId, context);
      const client = await requireAuthorizationClient(
        applicationId,
        clientId,
        context,
      );
      if (client.status !== "active") {
        throw new DeveloperApplicationError(
          "authorization client is revoked",
          403,
          "AUTHORIZATION_CLIENT_REVOKED",
        );
      }
      if (
        client.clientType !== "confidential" ||
        !client.principalId ||
        !client.secretRef
      ) {
        throw new DeveloperApplicationError(
          "authorization client does not support client credential exchange",
          409,
          "AUTHORIZATION_CLIENT_NOT_CONFIDENTIAL",
        );
      }
      if (context.principalSource !== "api_key") {
        throw new DeveloperApplicationError(
          "confidential client exchange requires a verified service-account API key",
          403,
          "AUTHORIZATION_CLIENT_API_KEY_REQUIRED",
        );
      }
      if (context.actor !== client.principalId) {
        throw new DeveloperApplicationError(
          "authorization client principal binding mismatch",
          403,
          "AUTHORIZATION_CLIENT_PRINCIPAL_MISMATCH",
        );
      }
      const suppliedSecret = requiredText(request.clientSecret, "clientSecret");
      const expectedSecret = await requiredSecretStore().getSecret(
        client.secretRef,
        tenant(context),
      );
      if (
        !expectedSecret ||
        !constantTimeTextEqual(suppliedSecret, expectedSecret)
      ) {
        throw new DeveloperApplicationError(
          "invalid authorization client credentials",
          401,
          "AUTHORIZATION_CLIENT_CREDENTIAL_INVALID",
        );
      }
      await appendAudit(
        "developer-application.authorization-client.exchanged",
        applicationId,
        context,
        {
          clientId: client.clientId,
          credentialVersion: client.credentialVersion,
          principalId: client.principalId,
        },
      );
      return issueBoundToken(application, request, context, client);
    }
  };
}
