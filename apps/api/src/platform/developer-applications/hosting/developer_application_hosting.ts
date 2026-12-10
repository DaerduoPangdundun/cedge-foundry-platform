import { DeveloperApplicationError } from "../developer_application_error.js";
import { normalizeSelection } from "../developer_application_selection.js";
import { randomUUID } from "node:crypto";
import JSZip from "jszip";
import { normalizeOperationBindings } from "../developer_application_operation_bindings.js";
import type { DeveloperApplicationAuthorizationClientRecord, DeveloperApplicationRecord } from "#shared/developer-applications";
import { type StoredDeveloperApplicationHostingAsset } from "../developer_application_persistence.js";
import type { DeveloperApplicationService, CreateDeveloperApplicationServiceOptions } from "../contracts/developer_application_contract.js";
import { assertMutable, requiredSafeId, boundedLimit, contextAllowsProject, sha256Hex } from "../validation/developer_application_values.js";
import { normalizeSlug } from "../lifecycle/developer_application_configuration.js";
import { MAX_HOSTING_ARCHIVE_BYTES, requiredHostingInstallDomain, publicHostingAsset, inspectHostingArchive, remapMarketplaceWebsiteAsset, safeHostingFileName, safeHostingAssetPath, hostingMediaType } from "./developer_application_hosting_assets.js";
import type { DeveloperApplicationRuntime } from "../runtime/developer_application_runtime.js";

type Ports = Pick<
  DeveloperApplicationRuntime,
  | "namespace"
  | "store"
  | "blobStore"
  | "now"
  | "tenant"
  | "requireApplication"
  | "withApplicationLock"
  | "appendAudit"
  | "auditEvent"
>;

type Operations = Pick<
  DeveloperApplicationService,
  | "listHostingAssets"
  | "exportMarketplacePackage"
  | "installMarketplacePackage"
  | "uploadHostingAsset"
  | "deployHostingAsset"
  | "approveHostingDomain"
  | "readHostingAssetFile"
>;

type ApplicationManagement = Pick<
  DeveloperApplicationService,
  | "create"
  | "update"
  | "replaceResources"
  | "createAuthorizationClient"
  | "revokeAuthorizationClient"
>;

export function createDeveloperApplicationHostingOperations(
  ports: Ports,
  options: Pick<CreateDeveloperApplicationServiceOptions, "resolveOperationBinding">,
  getService: () => ApplicationManagement,
): Operations {
  const { namespace, store, blobStore, now, tenant, requireApplication, withApplicationLock, appendAudit, auditEvent } = ports;

  return {
    listHostingAssets: async (applicationId, limit, context) => {
      await requireApplication(applicationId, context);
      return (
        await store.listHostingAssets(
          namespace,
          applicationId,
          boundedLimit(limit),
          tenant(context),
        )
      ).map(publicHostingAsset);
    },

    exportMarketplacePackage: async (applicationId, context) => {
      const application = await requireApplication(
        applicationId,
        context,
        "edit",
      );
      const clients = (
        await store.listAllAuthorizationClients(
          namespace,
          applicationId,
          tenant(context),
        )
      )
        .filter((client) => client.status === "active")
        .map((client) => ({
          displayName: client.displayName,
          clientType: client.clientType,
          redirectUris: [...client.redirectUris],
          corsOrigins: [...client.corsOrigins],
        }));
      const assets = await store.listHostingAssets(
        namespace,
        applicationId,
        10_000,
        tenant(context),
      );
      const asset = application.hosting?.productionAssetId
        ? assets.find(
          (candidate) =>
            candidate.assetId === application.hosting?.productionAssetId,
        )
        : [...assets].sort((left, right) => right.version - left.version)[0];
      const content = asset ? await blobStore.read(asset.blobRef) : undefined;
      return {
        schemaVersion: 1,
        exportedAt: now(),
        sourceApplicationId: application.applicationId,
        application: {
          slug: application.slug,
          displayName: application.displayName,
          description: application.description,
          icon: application.icon,
          iconColor: application.iconColor,
          applicationType: application.applicationType,
          authorizationProfile: {
            ...application.authorizationProfile,
            redirectUris: [...application.authorizationProfile.redirectUris],
            corsOrigins: [...application.authorizationProfile.corsOrigins],
            sharedOrganizationIds: [],
            sharedPrincipalIds: [],
            sharedPrincipalRoles: {},
          },
          resourceSelection: normalizeSelection(application.resourceSelection),
        },
        authorizationClients: clients,
        ...(application.hosting
          ? {
            website: {
              domainType: application.hosting.domainType,
              ...(application.hosting.contentSecurityPolicy
                ? {
                  contentSecurityPolicy:
                    application.hosting.contentSecurityPolicy,
                }
                : {}),
              ...(asset && content
                ? {
                  asset: {
                    fileName: asset.fileName,
                    mediaType: "application/zip" as const,
                    sha256: asset.sha256,
                    contentBase64: content.toString("base64"),
                  },
                }
                : {}),
            },
          }
          : {}),
      };
    },

    installMarketplacePackage: async (request, context) => {
      const projectId = requiredSafeId(request.projectId, "project id");
      if (!contextAllowsProject(projectId, context))
        throw new DeveloperApplicationError(
          "marketplace target project is forbidden",
          403,
          "APPLICATION_PROJECT_FORBIDDEN",
        );
      const installationId = requiredSafeId(
        request.installationId,
        "installation id",
      );
      const packaged = request.package;
      if (packaged?.schemaVersion !== 1)
        throw new DeveloperApplicationError(
          "unsupported Developer Application package schema",
          400,
          "MARKETPLACE_APPLICATION_PACKAGE_INVALID",
        );
      const importedBindings = normalizeOperationBindings(packaged.application.resourceSelection.operationBindings);
      if (importedBindings.length) {
        const source = await store.getApplication(namespace, packaged.sourceApplicationId, tenant(context));
        if (!source || source.projectId !== projectId) throw new DeveloperApplicationError("Marketplace operation bindings require explicit target-project reselection", 403, "MARKETPLACE_OPERATION_BINDINGS_REQUIRE_RESELECTION");
        if (!options.resolveOperationBinding) throw new DeveloperApplicationError("Operation binding authority is unavailable", 503, "OPERATION_BINDING_AUTHORITY_UNAVAILABLE");
        for (const binding of importedBindings) await options.resolveOperationBinding(binding, { ...context, projectId });
      }
      const stableSlug = normalizeSlug(
        `${packaged.application.slug}-${sha256Hex(Buffer.from(installationId)).slice(0, 8)}`,
      );
      const targeted = request.targetApplicationId
        ? await requireApplication(request.targetApplicationId, { ...context, projectId }, "edit")
        : undefined;
      if (targeted && targeted.projectId !== projectId) {
        throw new DeveloperApplicationError(
          "Marketplace upgrade target is outside the installation project",
          403,
          "MARKETPLACE_APPLICATION_PROJECT_CONFLICT",
        );
      }
      const existing = targeted ?? await store.findActiveApplicationBySlug(
        namespace,
        projectId,
        stableSlug,
        tenant(context),
      );
      const targetHostingDomain = packaged.website
        ? packaged.website.domainType === "custom_domain"
          ? {
            customDomain: requiredHostingInstallDomain(
              request.customDomain,
              "customDomain",
            ),
          }
          : {
            subdomain: requiredHostingInstallDomain(
              request.subdomain,
              "subdomain",
            ),
          }
        : undefined;
      const targetHostingUrl = targetHostingDomain
        ? `https://${"customDomain" in targetHostingDomain ? targetHostingDomain.customDomain : `${targetHostingDomain.subdomain}.foundry.local`}`
        : undefined;
      if (existing && existing.applicationType !== packaged.application.applicationType) {
        throw new DeveloperApplicationError(
          "a Marketplace upgrade cannot change the Developer Application type",
          409,
          "MARKETPLACE_APPLICATION_TYPE_CONFLICT",
        );
      }
      let application = existing
        ? await getService().update(
          existing.applicationId,
          {
            expectedRevision: existing.revision,
            ...(request.parentFolderId ? { parentFolderId: request.parentFolderId } : {}),
            ...(request.ontologyId ? { ontologyId: request.ontologyId } : {}),
            ...(request.securityMarkingIds
              ? { securityMarkingIds: request.securityMarkingIds }
              : {}),
            displayName: packaged.application.displayName,
            description: packaged.application.description,
            icon: packaged.application.icon,
            iconColor: packaged.application.iconColor,
            authorizationProfile: {
              ...packaged.application.authorizationProfile,
              redirectUris: targetHostingUrl
                ? [`${targetHostingUrl}/auth/callback`]
                : packaged.application.authorizationProfile.redirectUris,
              corsOrigins: targetHostingUrl
                ? [targetHostingUrl]
                : packaged.application.authorizationProfile.corsOrigins,
              sharedOrganizationIds: [tenant(context).organizationId],
              sharedPrincipalIds: [context.actor],
              sharedPrincipalRoles: { [context.actor]: "owner" },
            },
          },
          { ...context, projectId },
        )
        : await getService().create(
          {
            projectId,
            ...(request.parentFolderId ? { parentFolderId: request.parentFolderId } : {}),
            ...(request.ontologyId ? { ontologyId: request.ontologyId } : {}),
            ...(request.securityMarkingIds
              ? { securityMarkingIds: request.securityMarkingIds }
              : {}),
            slug: stableSlug,
            displayName: packaged.application.displayName,
            description: packaged.application.description,
            icon: packaged.application.icon,
            iconColor: packaged.application.iconColor,
            applicationType: packaged.application.applicationType,
            authorizationProfile: {
              ...packaged.application.authorizationProfile,
              redirectUris: targetHostingUrl
                ? [`${targetHostingUrl}/auth/callback`]
                : packaged.application.authorizationProfile.redirectUris,
              corsOrigins: targetHostingUrl
                ? [targetHostingUrl]
                : packaged.application.authorizationProfile.corsOrigins,
              sharedOrganizationIds: [tenant(context).organizationId],
              sharedPrincipalIds: [context.actor],
              sharedPrincipalRoles: { [context.actor]: "owner" },
            },
          },
          { ...context, projectId },
        );
      application = await getService().replaceResources(
        application.applicationId,
        {
          expectedRevision: application.revision,
          resources: packaged.application.resourceSelection,
        },
        { ...context, projectId },
      );
      const installedClients: DeveloperApplicationAuthorizationClientRecord[] =
        [];
      const currentClients = existing
        ? await store.listAllAuthorizationClients(namespace, application.applicationId, tenant(context))
        : [];
      for (const client of packaged.authorizationClients) {
        const redirectUris = targetHostingUrl && client.clientType === "public"
          ? [`${targetHostingUrl}/auth/callback`]
          : client.redirectUris;
        const corsOrigins = targetHostingUrl && client.clientType === "public"
          ? [targetHostingUrl]
          : client.corsOrigins;
        const matching = currentClients.find((candidate) =>
          candidate.status === "active"
          && candidate.displayName === client.displayName
          && candidate.clientType === client.clientType
          && JSON.stringify(candidate.redirectUris) === JSON.stringify(redirectUris)
          && JSON.stringify(candidate.corsOrigins) === JSON.stringify(corsOrigins)
        );
        if (matching) {
          installedClients.push(matching);
          continue;
        }
        for (const stale of currentClients.filter((candidate) =>
          candidate.status === "active"
          && candidate.displayName === client.displayName
          && candidate.clientType === client.clientType
        )) {
          await getService().revokeAuthorizationClient(
            application.applicationId,
            stale.clientId,
            { ...context, projectId },
          );
        }
        const created = await getService().createAuthorizationClient(
          application.applicationId,
          {
            displayName: client.displayName,
            ...(client.clientType === "confidential"
              ? { principalId: context.actor }
              : {}),
            redirectUris,
            corsOrigins,
          },
          { ...context, projectId },
        );
        installedClients.push(created.client);
      }
      if (packaged.website) {
        application = await getService().update(
          application.applicationId,
          {
            expectedRevision: application.revision,
            hosting: {
              ...targetHostingDomain,
              contentSecurityPolicy: packaged.website.contentSecurityPolicy,
            },
          },
          { ...context, projectId },
        );
        if (packaged.website.asset) {
          const sourceBytes = Buffer.from(
            packaged.website.asset.contentBase64,
            "base64",
          );
          if (sha256Hex(sourceBytes) !== packaged.website.asset.sha256)
            throw new DeveloperApplicationError(
              "packaged website asset failed integrity verification",
              422,
              "MARKETPLACE_APPLICATION_ASSET_INVALID",
            );
          const bytes = await remapMarketplaceWebsiteAsset(sourceBytes, {
            clientId: installedClients[0]?.clientId,
            foundryUrl: "https://foundry.local",
            ontologyRid: `ri.ontology.main.ontology.${projectId}`,
            redirectUrl: `${targetHostingUrl}/auth/callback`,
          });
          // The asset is validated and persisted now, but cannot become production until the target domain is approved.
          const entries = await inspectHostingArchive(bytes);
          const assetId = `hosting-asset-${randomUUID()}`;
          const blob = await blobStore.write({
            collection: "developer-application-hosting-assets",
            content: bytes,
            fileName: safeHostingFileName(packaged.website.asset.fileName),
            mediaType: "application/zip",
            metadata: {
              applicationId: application.applicationId,
              assetId,
              projectId,
            },
          });
          const existingAssets = await store.listHostingAssets(
            namespace,
            application.applicationId,
            10_000,
            tenant(context),
          );
          await store.commitHostingAssetMutation(
            namespace,
            {
              assetId,
              applicationId: application.applicationId,
              projectId,
              version: Math.max(0, ...existingAssets.map((candidate) => candidate.version)) + 1,
              fileName: safeHostingFileName(packaged.website.asset.fileName),
              mediaType: "application/zip",
              sha256: blob.sha256,
              bytes: blob.sizeBytes,
              entryCount: entries.length,
              status: "uploaded",
              uploadedAt: now(),
              uploadedBy: context.actor,
              blobRef: blob.blobRef,
              entries,
            },
            auditEvent(
              "developer-application.marketplace-hosting-asset.installed",
              application.applicationId,
              context,
              { installationId, assetId },
            ),
            { ...tenant(context), createOnly: true },
          );
        }
      }
      await appendAudit(
        "developer-application.marketplace-installed",
        application.applicationId,
        context,
        { installationId, sourceApplicationId: packaged.sourceApplicationId },
      );
      return {
        ok: true,
        kind: "developer_application_marketplace_installation",
        generatedAt: now(),
        application,
        authorizationClients: installedClients,
        domainApprovalRequired:
          application.hosting?.status === "pending_approval",
      };
    },

    uploadHostingAsset: (applicationId, input, context) =>
      withApplicationLock(applicationId, context, async () => {
        const application = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertMutable(application);
        if (application.applicationType !== "client") {
          throw new DeveloperApplicationError(
            "website hosting is only available for client-facing applications",
            409,
            "HOSTING_CLIENT_APPLICATION_REQUIRED",
          );
        }
        if (!application.hosting || application.hosting.status !== "ready") {
          throw new DeveloperApplicationError(
            "an approved application domain is required before uploading website assets",
            409,
            "HOSTING_DOMAIN_REQUIRED",
          );
        }
        if (
          input.mediaType !== "application/zip" &&
          input.mediaType !== "application/x-zip-compressed"
        ) {
          throw new DeveloperApplicationError(
            "website asset must be a ZIP archive",
            415,
            "HOSTING_ARCHIVE_MEDIA_TYPE_INVALID",
          );
        }
        if (
          !input.content.length ||
          input.content.length > MAX_HOSTING_ARCHIVE_BYTES
        ) {
          throw new DeveloperApplicationError(
            "website asset archive exceeds the 64 MiB limit",
            413,
            "HOSTING_ARCHIVE_TOO_LARGE",
          );
        }
        const entries = await inspectHostingArchive(input.content);
        const existing = await store.listHostingAssets(
          namespace,
          applicationId,
          10_000,
          tenant(context),
        );
        const uploadedAt = now();
        const assetId = `hosting-asset-${randomUUID()}`;
        const blob = await blobStore.write({
          collection: "developer-application-hosting-assets",
          content: input.content,
          fileName: safeHostingFileName(input.fileName),
          mediaType: "application/zip",
          metadata: {
            applicationId,
            assetId,
            projectId: application.projectId,
          },
        });
        const asset: StoredDeveloperApplicationHostingAsset = {
          assetId,
          applicationId,
          projectId: application.projectId,
          version: Math.max(0, ...existing.map((entry) => entry.version)) + 1,
          fileName: safeHostingFileName(input.fileName),
          mediaType: "application/zip",
          sha256: blob.sha256,
          bytes: blob.sizeBytes,
          entryCount: entries.length,
          status: "uploaded",
          uploadedAt,
          uploadedBy: context.actor,
          blobRef: blob.blobRef,
          entries,
        };
        await store.commitHostingAssetMutation(
          namespace,
          asset,
          auditEvent(
            "developer-application.hosting-asset.uploaded",
            applicationId,
            context,
            {
              assetId,
              bytes: asset.bytes,
              entryCount: asset.entryCount,
              sha256: asset.sha256,
              version: asset.version,
            },
          ),
          { ...tenant(context), createOnly: true },
        );
        return publicHostingAsset(asset);
      }),

    deployHostingAsset: (applicationId, assetId, context) =>
      withApplicationLock(applicationId, context, async () => {
        const application = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertMutable(application);
        if (!application.hosting)
          throw new DeveloperApplicationError(
            "application hosting is not configured",
            409,
            "HOSTING_DOMAIN_REQUIRED",
          );
        const asset = await store.getHostingAsset(
          namespace,
          applicationId,
          requiredSafeId(assetId, "hosting asset id"),
          tenant(context),
        );
        if (!asset)
          throw new DeveloperApplicationError(
            "hosting asset not found",
            404,
            "HOSTING_ASSET_NOT_FOUND",
          );
        if (
          application.hosting.productionAssetId === asset.assetId &&
          asset.status === "deployed"
        )
          return publicHostingAsset(asset);
        const deployedAt = now();
        const deployed: StoredDeveloperApplicationHostingAsset = {
          ...asset,
          status: "deployed",
          deployedAt,
          deployedBy: context.actor,
        };
        await store.commitHostingAssetMutation(
          namespace,
          deployed,
          auditEvent(
            "developer-application.hosting-asset.deployed",
            applicationId,
            context,
            {
              assetId: asset.assetId,
              version: asset.version,
            },
          ),
          tenant(context),
        );
        const updated: DeveloperApplicationRecord = {
          ...application,
          hosting: { ...application.hosting, productionAssetId: asset.assetId },
          revision: application.revision + 1,
          updatedAt: deployedAt,
          updatedBy: context.actor,
        };
        await store.commitApplicationMutation(
          namespace,
          updated,
          auditEvent(
            "developer-application.hosting-production.updated",
            applicationId,
            context,
            {
              assetId: asset.assetId,
              version: asset.version,
              revision: updated.revision,
            },
          ),
          tenant(context),
        );
        return publicHostingAsset(deployed);
      }),

    approveHostingDomain: (applicationId, context) =>
      withApplicationLock(applicationId, context, async () => {
        const application = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertMutable(application);
        if (
          !context.actorPermissions?.includes(
            "third-party-application:approve-domain",
          )
        ) {
          throw new DeveloperApplicationError(
            "information security approval permission is required",
            403,
            "HOSTING_DOMAIN_APPROVAL_FORBIDDEN",
          );
        }
        if (!application.hosting)
          throw new DeveloperApplicationError(
            "application domain request not found",
            404,
            "HOSTING_DOMAIN_NOT_FOUND",
          );
        if (application.hosting.status === "ready") return application;
        const approvedAt = now();
        const updated: DeveloperApplicationRecord = {
          ...application,
          hosting: {
            ...application.hosting,
            status: "ready",
            approvedAt,
            approvedBy: context.actor,
          },
          revision: application.revision + 1,
          updatedAt: approvedAt,
          updatedBy: context.actor,
        };
        await store.commitApplicationMutation(
          namespace,
          updated,
          auditEvent(
            "developer-application.hosting-domain.approved",
            applicationId,
            context,
            {
              hostname: updated.hosting?.hostname,
              revision: updated.revision,
            },
          ),
          tenant(context),
        );
        return updated;
      }),

    readHostingAssetFile: async (applicationId, assetId, path, context) => {
      const application = await requireApplication(applicationId, context);
      const resolvedAssetId =
        assetId === "production"
          ? application.hosting?.productionAssetId
          : assetId;
      if (!resolvedAssetId)
        throw new DeveloperApplicationError(
          "application has no deployed website asset",
          404,
          "HOSTING_ASSET_NOT_DEPLOYED",
        );
      const asset = await store.getHostingAsset(
        namespace,
        applicationId,
        requiredSafeId(resolvedAssetId, "hosting asset id"),
        tenant(context),
      );
      if (!asset)
        throw new DeveloperApplicationError(
          "hosting asset not found",
          404,
          "HOSTING_ASSET_NOT_FOUND",
        );
      const archive = await blobStore.read(asset.blobRef);
      const zip = await JSZip.loadAsync(archive);
      const requestedPath = safeHostingAssetPath(path || "index.html");
      let entry = zip.file(requestedPath);
      let servedPath = requestedPath;
      if (!entry && assetId === "production" && !zip.file("404.html")) {
        entry = zip.file("index.html");
        servedPath = "index.html";
      }
      if (!entry || entry.dir)
        throw new DeveloperApplicationError(
          "hosted website file not found",
          404,
          "HOSTING_FILE_NOT_FOUND",
        );
      return {
        content: await entry.async("nodebuffer"),
        ...(application.hosting?.contentSecurityPolicy
          ? { contentSecurityPolicy: application.hosting.contentSecurityPolicy }
          : {}),
        mediaType: hostingMediaType(servedPath),
        path: servedPath,
      };
    }
  };
}
