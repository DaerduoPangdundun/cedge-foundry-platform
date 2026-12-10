import { DeveloperApplicationError } from "../developer_application_error.js";
import { normalizeSelection, emptySelection, assertSelectionWithinLimit } from "../developer_application_selection.js";
import { randomUUID } from "node:crypto";
import { normalizeOperationBindings } from "../developer_application_operation_bindings.js";
import type { DeveloperApplicationOperationBinding } from "#shared/developer-applications";
import type { DeveloperApplicationBindingRecord, DeveloperApplicationRecord } from "#shared/developer-applications";
import { withCompensatedPlatformSecretDeletes } from "../../secrets/platform_secret_store.js";
import { type StoredDeveloperApplicationAuthorizationClient, type StoredDeveloperApplicationLongLivedToken } from "../developer_application_persistence.js";
import type { DeveloperApplicationService, CreateDeveloperApplicationServiceOptions } from "../contracts/developer_application_contract.js";
import { assertRevision, assertMutable, text, requiredText, assertSafeId, requiredSafeId, boundedLimit, contextAllowsProject } from "../validation/developer_application_values.js";
import { normalizeAuthorizationProfile, normalizeLoadedApplication, applicationIcon, applicationIconColor, normalizeSlug, authorizedSecurityMarkings } from "./developer_application_configuration.js";
import { requiredHostingDomain, boundedCsp } from "../hosting/developer_application_hosting_assets.js";
import type { DeveloperApplicationRuntime } from "../runtime/developer_application_runtime.js";

type Ports = Pick<
  DeveloperApplicationRuntime,
  | "namespace"
  | "store"
  | "now"
  | "tenant"
  | "applicationAllowsContext"
  | "requireApplication"
  | "withApplicationLock"
  | "withApplicationSlugLock"
  | "auditEvent"
  | "requiredSecretStore"
>;

type Operations = Pick<
  DeveloperApplicationService,
  | "list"
  | "get"
  | "create"
  | "update"
  | "replaceResources"
  | "archive"
>;

export function createDeveloperApplicationLifecycleOperations(ports: Ports, options: Pick<CreateDeveloperApplicationServiceOptions, "resolveOperationBinding">): Operations {
  const { namespace, store, now, tenant, applicationAllowsContext, requireApplication, withApplicationLock, withApplicationSlugLock, auditEvent, requiredSecretStore } = ports;

  return {
    list: async (projectId, limit, context) => {
      assertSafeId(projectId, "project id");
      if (!contextAllowsProject(projectId, context)) return [];
      return (
        await store.listApplications(
          namespace,
          projectId,
          boundedLimit(limit),
          tenant(context),
        )
      )
        .map(normalizeLoadedApplication)
        .filter((application) =>
          applicationAllowsContext(application, context),
        );
    },

    get: async (applicationId, context) => {
      const storedApplication = await store.getApplication(
        namespace,
        requiredSafeId(applicationId, "application id"),
        tenant(context),
      );
      const application = storedApplication
        ? normalizeLoadedApplication(storedApplication)
        : null;
      return application && applicationAllowsContext(application, context)
        ? application
        : null;
    },

    create: async (request, context) => {
      const projectId = requiredSafeId(request.projectId, "project id");
      if (!contextAllowsProject(projectId, context)) {
        throw new DeveloperApplicationError(
          "developer application project access is forbidden",
          403,
          "APPLICATION_PROJECT_FORBIDDEN",
        );
      }
      const displayName = requiredText(request.displayName, "displayName");
      const slug = normalizeSlug(request.slug ?? displayName);
      return withApplicationSlugLock(projectId, slug, context, async () => {
        const existing = await store.findActiveApplicationBySlug(
          namespace,
          projectId,
          slug,
          tenant(context),
        );
        if (existing) {
          throw new DeveloperApplicationError(
            "developer application slug already exists in project",
            409,
            "APPLICATION_SLUG_CONFLICT",
            { slug },
          );
        }
        const at = now();
        const applicationType =
          request.applicationType === "backend_service" ||
            request.applicationType === "client_and_backend"
            ? request.applicationType
            : "client";
        const application: DeveloperApplicationRecord = {
          applicationId: `developer-app-${randomUUID()}`,
          projectId,
          ...(request.parentFolderId
            ? { parentFolderId: requiredSafeId(request.parentFolderId, "parent folder id") }
            : {}),
          ...(request.ontologyId
            ? { ontologyId: requiredSafeId(request.ontologyId, "ontology id") }
            : {}),
          ...(request.securityMarkingIds?.length
            ? { securityMarkingIds: authorizedSecurityMarkings(request.securityMarkingIds, context) }
            : {}),
          slug,
          displayName,
          description: text(request.description) ?? "",
          icon: applicationIcon(request.icon),
          iconColor: applicationIconColor(request.iconColor),
          applicationType,
          ...(request.legacyOauthClient ? { legacyOauthClient: true } : {}),
          status: "draft",
          revision: 1,
          resourceSelection: emptySelection(),
          authorizationProfile: normalizeAuthorizationProfile(
            {
              ...request.authorizationProfile,
              ...(request.legacyOauthClient
                ? { restrictionMode: "unrestricted" as const }
                : {}),
              sharedOrganizationIds: request.authorizationProfile
                ?.sharedOrganizationIds ?? [tenant(context).organizationId],
              sharedPrincipalIds: request.authorizationProfile
                ?.sharedPrincipalIds ?? [context.actor],
              sharedPrincipalRoles: request.authorizationProfile
                ?.sharedPrincipalRoles ?? { [context.actor]: "owner" },
            },
            applicationType,
          ),
          createdAt: at,
          createdBy: context.actor,
          updatedAt: at,
          updatedBy: context.actor,
        };
        await store.commitApplicationMutation(
          namespace,
          application,
          auditEvent(
            "developer-application.created",
            application.applicationId,
            context,
            { projectId, revision: 1 },
          ),
          tenant(context),
        );
        return application;
      });
    },

    update: (applicationId, request, context) =>
      withApplicationLock(applicationId, context, async () => {
        const existing = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertRevision(existing, request.expectedRevision);
        assertMutable(existing);
        const at = now();
        const authorizationProfile = request.authorizationProfile
          ? normalizeAuthorizationProfile(
            {
              ...existing.authorizationProfile,
              ...request.authorizationProfile,
            },
            existing.applicationType,
          )
          : existing.authorizationProfile;
        const switchingToUnrestricted =
          existing.authorizationProfile.restrictionMode !== "unrestricted" &&
          authorizationProfile.restrictionMode === "unrestricted";
        let hosting = existing.hosting;
        if (request.hosting === null) {
          hosting = undefined;
        } else if (request.hosting) {
          if (existing.applicationType !== "client") {
            throw new DeveloperApplicationError(
              "website hosting is only available for client-facing applications",
              409,
              "HOSTING_CLIENT_APPLICATION_REQUIRED",
            );
          }
          const domain = requiredHostingDomain(request.hosting);
          const hostedBindings = (
            await store.listAllBindings(
              namespace,
              applicationId,
              tenant(context),
            )
          ).filter(
            (binding) =>
              binding.kind === "hosted_application" &&
              binding.status === "active",
          );
          const binding = request.hosting.bindingId
            ? hostedBindings.find(
              (entry) => entry.bindingId === request.hosting?.bindingId,
            )
            : undefined;
          if (request.hosting.bindingId && !binding) {
            throw new DeveloperApplicationError(
              "the selected hosted application binding is unavailable",
              409,
              "HOSTED_APPLICATION_BINDING_REQUIRED",
            );
          }
          const hostname =
            domain.domainType === "custom_domain"
              ? domain.customDomain!
              : `${domain.subdomain}.foundry.local`;
          const sameApprovedDomain =
            existing.hosting?.hostname === hostname &&
            existing.hosting.bindingId === binding?.bindingId &&
            existing.hosting.status === "ready";
          hosting = {
            ...domain,
            hostname,
            url: `https://${hostname}`,
            status: sameApprovedDomain ? "ready" : "pending_approval",
            ...(binding ? { bindingId: binding.bindingId } : {}),
            requestedAt: sameApprovedDomain
              ? existing.hosting!.requestedAt
              : at,
            requestedBy: sameApprovedDomain
              ? existing.hosting!.requestedBy
              : context.actor,
            environment: "local",
            ...(sameApprovedDomain && existing.hosting?.approvedAt
              ? {
                approvedAt: existing.hosting.approvedAt,
                approvedBy: existing.hosting.approvedBy,
                ...(existing.hosting.productionAssetId
                  ? { productionAssetId: existing.hosting.productionAssetId }
                  : {}),
              }
              : {}),
            ...(request.hosting.contentSecurityPolicy !== undefined
              ? {
                contentSecurityPolicy: boundedCsp(
                  request.hosting.contentSecurityPolicy,
                ),
              }
              : existing.hosting?.contentSecurityPolicy
                ? {
                  contentSecurityPolicy:
                    existing.hosting.contentSecurityPolicy,
                }
                : {}),
          };
        }
        const updated: DeveloperApplicationRecord = {
          ...existing,
          ...(request.parentFolderId !== undefined
            ? {
              parentFolderId: request.parentFolderId === null
                ? undefined
                : requiredSafeId(request.parentFolderId, "parent folder id"),
            }
            : {}),
          ...(request.ontologyId !== undefined
            ? {
              ontologyId: request.ontologyId === null
                ? undefined
                : requiredSafeId(request.ontologyId, "ontology id"),
            }
            : {}),
          ...(request.securityMarkingIds !== undefined
            ? { securityMarkingIds: authorizedSecurityMarkings(request.securityMarkingIds, context) }
            : {}),
          ...(request.displayName !== undefined
            ? { displayName: requiredText(request.displayName, "displayName") }
            : {}),
          ...(request.description !== undefined
            ? { description: text(request.description) ?? "" }
            : {}),
          ...(request.icon !== undefined
            ? { icon: applicationIcon(request.icon) }
            : {}),
          ...(request.iconColor !== undefined
            ? { iconColor: applicationIconColor(request.iconColor) }
            : {}),
          ...(request.status ? { status: request.status } : {}),
          ...(request.authorizationProfile ? { authorizationProfile } : {}),
          ...(request.hosting !== undefined ? { hosting } : {}),
          ...(switchingToUnrestricted
            ? {
              resourceSelection: {
                ...existing.resourceSelection,
                platformOperations: [],
              },
            }
            : {}),
          revision: existing.revision + 1,
          updatedAt: at,
          updatedBy: context.actor,
        };
        await store.commitApplicationMutation(
          namespace,
          updated,
          auditEvent("developer-application.updated", applicationId, context, {
            restrictionMode: updated.authorizationProfile.restrictionMode,
            revision: updated.revision,
            ...(switchingToUnrestricted
              ? { platformOperationRestrictionsRemoved: true }
              : {}),
            ...(request.hosting !== undefined
              ? { hosting: hosting ?? null }
              : {}),
          }),
          tenant(context),
        );
        return updated;
      }),

    replaceResources: (applicationId, request, context) =>
      withApplicationLock(applicationId, context, async () => {
        const existing = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertRevision(existing, request.expectedRevision);
        assertMutable(existing);
        const resourceSelection = normalizeSelection({
          ...request.resources,
          operationBindings: undefined,
          resourceAliases: request.resources.resourceAliases ?? existing.resourceSelection.resourceAliases,
          ...(existing.authorizationProfile.restrictionMode === "unrestricted"
            ? { platformOperations: [] }
            : {}),
        });
        assertSelectionWithinLimit(resourceSelection);
        if (request.resources.operationBindings !== undefined) {
          const bindings = normalizeOperationBindings(request.resources.operationBindings, { allowUnresolved: true });
          assertSelectionWithinLimit({ ...resourceSelection, operationBindings: bindings });
          if (bindings.length && !options.resolveOperationBinding) throw new DeveloperApplicationError("Operation binding authority is unavailable", 503, "OPERATION_BINDING_AUTHORITY_UNAVAILABLE");
          const resolvedBindings: DeveloperApplicationOperationBinding[] = [];
          for (const binding of bindings) {
            const grant = await options.resolveOperationBinding!(binding, { ...context, projectId: existing.projectId }, { mint: true });
            resolvedBindings.push(grant ? { ...binding, ...grant } : binding);
          }
          resourceSelection.operationBindings = normalizeOperationBindings(resolvedBindings);
        }
        assertSelectionWithinLimit(resourceSelection);
        const updated: DeveloperApplicationRecord = {
          ...existing,
          resourceSelection,
          revision: existing.revision + 1,
          updatedAt: now(),
          updatedBy: context.actor,
        };
        await store.commitApplicationMutation(
          namespace,
          updated,
          auditEvent(
            "developer-application.resources-replaced",
            applicationId,
            context,
            {
              revision: updated.revision,
              resources: updated.resourceSelection,
            },
          ),
          tenant(context),
        );
        return updated;
      }),

    archive: (applicationId, request, context) =>
      withApplicationLock(applicationId, context, async () => {
        const existing = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertRevision(existing, request.expectedRevision);
        const archivedAt = now();
        const authorizationClients = await store.listAllAuthorizationClients(
          namespace,
          applicationId,
          tenant(context),
        );
        const revokedClients = authorizationClients
          .filter((entry) => entry.status === "active")
          .map((client): StoredDeveloperApplicationAuthorizationClient => ({
            ...client,
            status: "revoked",
            credentialVersion: client.credentialVersion + 1,
            secretConfigured: false,
            secretRef: undefined,
            updatedAt: archivedAt,
            updatedBy: context.actor,
            revokedAt: archivedAt,
            revokedBy: context.actor,
          }));
        const bindings = await store.listAllBindings(
          namespace,
          applicationId,
          tenant(context),
        );
        const removedBindings = bindings
          .filter((entry) => entry.status === "active")
          .map((binding): DeveloperApplicationBindingRecord => ({
            ...binding,
            status: "removed",
            updatedAt: archivedAt,
            updatedBy: context.actor,
            removedAt: archivedAt,
            removedBy: context.actor,
          }));
        const longLivedTokens = await store.listLongLivedTokens(
          namespace,
          applicationId,
          10_000,
          tenant(context),
        );
        const revokedLongLivedTokens = longLivedTokens
          .filter((entry) => entry.status === "active")
          .map((token): StoredDeveloperApplicationLongLivedToken => ({
            ...token,
            status: "revoked",
            revokedAt: archivedAt,
            revokedBy: context.actor,
          }));
        const updated: DeveloperApplicationRecord = {
          ...existing,
          status: "archived",
          revision: existing.revision + 1,
          updatedAt: archivedAt,
          updatedBy: context.actor,
        };
        const secretRefs = authorizationClients
          .filter((client) => client.status === "active" && client.secretRef)
          .map((client) => client.secretRef!);
        const archiveAudit = auditEvent(
          "developer-application.archived",
          applicationId,
          context,
          {
            removedBindings: removedBindings.length,
            revision: updated.revision,
            revokedAuthorizationClients: revokedClients.length,
            revokedLongLivedTokens: revokedLongLivedTokens.length,
          },
        );
        const commitArchive = () =>
          store.commitArchive(
            namespace,
            {
              application: updated,
              authorizationClients: revokedClients,
              bindings: removedBindings,
              longLivedTokens: revokedLongLivedTokens,
            },
            archiveAudit,
            tenant(context),
          );
        if (secretRefs.length) {
          await withCompensatedPlatformSecretDeletes(
            requiredSecretStore(),
            secretRefs,
            commitArchive,
            { actor: { userId: context.actor }, tenant: tenant(context) },
          );
        } else {
          await commitArchive();
        }
        return updated;
      })
  };
}
