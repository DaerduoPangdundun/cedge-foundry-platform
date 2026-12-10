import { DeveloperApplicationError } from "../developer_application_error.js";
import { osdkPackageArtifacts, osdkRegistryPackageId, osdkRegistryArtifactPath, sha256Integrity } from '../developer_application_artifacts.js';
import { randomUUID } from "node:crypto";
import type { DeveloperApplicationRecord, OsdkCompatibilityAuditRecord, OsdkArtifactReference, OsdkGenerationRecord, OsdkRegistryPackageRecord, OsdkRegistryVersionSummary, OsdkVersionRecord } from "#shared/developer-applications";
import { OSDK_GENERATOR_VERSION, canonicalJson, generateJavaOsdkPackage, generateOsdkPackage, generatePythonOsdkPackage, osdkManifestSha256 } from "#osdk-generator";
import type { DeveloperApplicationAccessContext, DeveloperApplicationService } from "../contracts/developer_application_contract.js";
import { assertRevision, assertMutable, requiredSafeId, requiredIdempotencyKey, requiredSemver, parseSemver, compareSemver, boundedLimit, contextAllowsProject, errorCode, sha256Hex } from "../validation/developer_application_values.js";
import { issue } from "../validation/developer_application_selection_validation.js";
import { buildManifest, compatibilityReport, assertCompatibleVersion, assertOsdkArtifactSize, readExactOsdkArtifact } from "./developer_application_sdk_manifest.js";
import type { DeveloperApplicationRuntime } from "../runtime/developer_application_runtime.js";
import type { DeveloperApplicationSelectionValidator } from "../validation/developer_application_selection_validation.js";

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
  | "validate"
  | "generate"
  | "getGeneration"
  | "listVersions"
  | "getVersion"
  | "auditCompatibility"
  | "listCompatibilityAudits"
  | "updateVersionStatus"
  | "listRegistryPackages"
  | "getRegistryPackage"
  | "readArtifact"
>;

export function createDeveloperApplicationSdkOperations(ports: Ports, validateSelection: DeveloperApplicationSelectionValidator): Operations {
  const { namespace, store, blobStore, now, tenant, requireApplication, withApplicationLock, appendAudit, auditEvent } = ports;
  const registryPackageFor = async (
    application: DeveloperApplicationRecord,
    context: DeveloperApplicationAccessContext,
  ): Promise<OsdkRegistryPackageRecord | null> => {
    const versions = (
      await store.listAllVersions(
        namespace,
        application.applicationId,
        tenant(context),
      )
    ).sort((left, right) =>
      compareSemver(parseSemver(right.semver), parseSemver(left.semver)),
    );
    if (!versions.length) return null;
    const summaries = versions.map((version): OsdkRegistryVersionSummary => {
      const distribution = version.distribution ?? {
        registry: "foundry-internal" as const,
        packageId: osdkRegistryPackageId(application.applicationId),
        integrity: sha256Integrity(version.artifact.sha256),
        publishedAt: version.createdAt,
        publishedBy: version.createdBy,
      };
      const packageArtifacts = osdkPackageArtifacts(version);
      return {
        versionId: version.versionId,
        semver: version.semver,
        status: version.status,
        generatorVersion: version.generatorVersion,
        manifestSha256: version.snapshotSha256,
        artifactSha256: version.artifact.sha256,
        artifactBytes: version.artifact.bytes,
        integrity: distribution.integrity,
        compatibility: version.compatibility,
        publishedAt: distribution.publishedAt,
        publishedBy: distribution.publishedBy,
        artifactPath: osdkRegistryArtifactPath(application, version.semver),
        artifacts: packageArtifacts.map((entry) => ({
          language: entry.language,
          ecosystem: entry.ecosystem,
          packageName: entry.packageName,
          artifactSha256: entry.artifact.sha256,
          artifactBytes: entry.artifact.bytes,
          integrity: entry.distribution.integrity,
          artifactPath: osdkRegistryArtifactPath(
            application,
            version.semver,
            entry.language,
          ),
        })),
      };
    });
    return {
      packageId:
        versions[0]?.distribution?.packageId ??
        osdkRegistryPackageId(application.applicationId),
      registry: "foundry-internal",
      packageName: versions[0]!.packageName,
      applicationId: application.applicationId,
      applicationSlug: application.slug,
      applicationDisplayName: application.displayName,
      projectId: application.projectId,
      ...(summaries.find((version) => version.status === "ready")?.semver
        ? {
          latestVersion: summaries.find(
            (version) => version.status === "ready",
          )!.semver,
        }
        : {}),
      versions: summaries,
    };
  };
  return {
    validate: async (applicationId, context) => {
      const application = await requireApplication(applicationId, context);
      const snapshot = await validateSelection(application, context);
      await appendAudit(
        "developer-application.validated",
        applicationId,
        context,
        {
          ok: snapshot.result.ok,
          issueCount: snapshot.result.issues.length,
          revision: application.revision,
        },
      );
      return snapshot.result;
    },

    generate: (applicationId, request, context) =>
      withApplicationLock(applicationId, context, async () => {
        const requestedSemver = requiredSemver(request.semver);
        const idempotencyKey = requiredIdempotencyKey(request.idempotencyKey);
        const existingGeneration = await store.findGenerationByIdempotencyKey(
          namespace,
          applicationId,
          idempotencyKey,
          tenant(context),
        );
        if (existingGeneration) {
          if (existingGeneration.requestedSemver !== requestedSemver) {
            throw new DeveloperApplicationError(
              "idempotency key was already used for a different SDK version",
              409,
              "IDEMPOTENCY_KEY_CONFLICT",
              {
                generationId: existingGeneration.generationId,
              },
            );
          }
          return existingGeneration;
        }

        const application = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertRevision(application, request.expectedApplicationRevision);
        assertMutable(application);
        if (
          await store.getVersion(
            namespace,
            applicationId,
            requestedSemver,
            tenant(context),
          )
        ) {
          throw new DeveloperApplicationError(
            "SDK version already exists",
            409,
            "SDK_VERSION_CONFLICT",
            { semver: requestedSemver },
          );
        }
        const queuedAt = now();
        const running: OsdkGenerationRecord = {
          generationId: `osdk-generation-${randomUUID()}`,
          applicationId,
          projectId: application.projectId,
          idempotencyKey,
          requestedSemver,
          status: "running",
          attempt: 1,
          queuedAt,
          startedAt: queuedAt,
          requestedBy: context.actor,
          diagnostics: [],
        };
        await store.saveGeneration(namespace, running, tenant(context));
        try {
          const validation = await validateSelection(application, context);
          if (!validation.result.ok) {
            throw new DeveloperApplicationError(
              "developer application resource selection is invalid",
              422,
              "RESOURCE_SELECTION_INVALID",
              {
                issues: validation.result.issues,
              },
            );
          }
          const previous = application.latestReadySdkVersion
            ? await store.getVersion(
              namespace,
              applicationId,
              application.latestReadySdkVersion,
              tenant(context),
            )
            : ((
              await store.listVersions(
                namespace,
                applicationId,
                1,
                tenant(context),
              )
            )[0] ?? null);
          const manifest = buildManifest(
            application,
            requestedSemver,
            validation,
            now(),
          );
          const compatibility = compatibilityReport(previous, manifest);
          assertCompatibleVersion(
            previous,
            requestedSemver,
            compatibility.requiredBump,
          );
          const generated = generateOsdkPackage(manifest);
          const generatedPython = generatePythonOsdkPackage(manifest);
          const generatedJava = generateJavaOsdkPackage(manifest);
          assertOsdkArtifactSize(generated.artifact.length, "TypeScript");
          assertOsdkArtifactSize(generatedPython.artifact.length, "Python");
          assertOsdkArtifactSize(generatedJava.artifact.length, "Java");
          const blob = await blobStore.write({
            collection: "osdk-artifacts",
            content: generated.artifact,
            fileName: generated.fileName,
            mediaType: "application/gzip",
            metadata: {
              applicationId,
              projectId: application.projectId,
              semver: requestedSemver,
              manifestSha256: generated.manifestSha256,
            },
          });
          if (
            blob.sha256 !== generated.artifactSha256 ||
            blob.sizeBytes !== generated.artifact.length
          ) {
            throw new DeveloperApplicationError(
              "stored SDK artifact failed integrity verification",
              500,
              "ARTIFACT_INTEGRITY_FAILED",
            );
          }
          const pythonBlob = await blobStore.write({
            collection: "osdk-artifacts",
            content: generatedPython.artifact,
            fileName: generatedPython.fileName,
            mediaType: "application/zip",
            metadata: {
              applicationId,
              projectId: application.projectId,
              semver: requestedSemver,
              language: "python",
              manifestSha256: generatedPython.manifestSha256,
            },
          });
          if (
            pythonBlob.sha256 !== generatedPython.artifactSha256 ||
            pythonBlob.sizeBytes !== generatedPython.artifact.length
          ) {
            throw new DeveloperApplicationError(
              "stored Python SDK artifact failed integrity verification",
              500,
              "ARTIFACT_INTEGRITY_FAILED",
            );
          }
          const javaBlob = await blobStore.write({
            collection: "osdk-artifacts",
            content: generatedJava.artifact,
            fileName: generatedJava.fileName,
            mediaType: "application/zip",
            metadata: {
              applicationId,
              projectId: application.projectId,
              semver: requestedSemver,
              language: "java",
              manifestSha256: generatedJava.manifestSha256,
            },
          });
          if (
            javaBlob.sha256 !== generatedJava.artifactSha256 ||
            javaBlob.sizeBytes !== generatedJava.artifact.length
          ) {
            throw new DeveloperApplicationError(
              "stored Java SDK artifact failed integrity verification",
              500,
              "ARTIFACT_INTEGRITY_FAILED",
            );
          }
          const createdAt = now();
          const typescriptArtifact: OsdkArtifactReference = {
            backend: blob.backend,
            blobRef: blob.blobRef,
            fileName: generated.fileName,
            mimeType: "application/gzip",
            sha256: blob.sha256,
            bytes: blob.sizeBytes,
          };
          const typescriptDistribution = {
            registry: "foundry-internal" as const,
            packageId: osdkRegistryPackageId(applicationId),
            integrity: sha256Integrity(blob.sha256),
            publishedAt: createdAt,
            publishedBy: context.actor,
          };
          const pythonArtifact: OsdkArtifactReference = {
            backend: pythonBlob.backend,
            blobRef: pythonBlob.blobRef,
            fileName: generatedPython.fileName,
            mimeType: "application/zip",
            sha256: pythonBlob.sha256,
            bytes: pythonBlob.sizeBytes,
          };
          const javaArtifact: OsdkArtifactReference = {
            backend: javaBlob.backend,
            blobRef: javaBlob.blobRef,
            fileName: generatedJava.fileName,
            mimeType: "application/zip",
            sha256: javaBlob.sha256,
            bytes: javaBlob.sizeBytes,
          };
          const version: OsdkVersionRecord = {
            versionId: `osdk-version-${randomUUID()}`,
            applicationId,
            projectId: application.projectId,
            packageName: manifest.packageName,
            semver: requestedSemver,
            status: "ready",
            generatorVersion: OSDK_GENERATOR_VERSION,
            resourceManifest: manifest,
            sourceVersions: manifest.sourceVersions,
            snapshotSha256: osdkManifestSha256(manifest),
            artifact: typescriptArtifact,
            distribution: typescriptDistribution,
            artifacts: [
              {
                language: "typescript",
                ecosystem: "npm",
                packageName: generated.packageName,
                artifact: typescriptArtifact,
                distribution: typescriptDistribution,
              },
              {
                language: "python",
                ecosystem: "pypi",
                packageName: generatedPython.packageName,
                artifact: pythonArtifact,
                distribution: {
                  registry: "foundry-internal",
                  packageId: osdkRegistryPackageId(applicationId, "python"),
                  integrity: sha256Integrity(pythonBlob.sha256),
                  publishedAt: createdAt,
                  publishedBy: context.actor,
                },
              },
              {
                language: "java",
                ecosystem: "maven",
                packageName: generatedJava.packageName,
                artifact: javaArtifact,
                distribution: {
                  registry: "foundry-internal",
                  packageId: osdkRegistryPackageId(applicationId, "java"),
                  integrity: sha256Integrity(javaBlob.sha256),
                  publishedAt: createdAt,
                  publishedBy: context.actor,
                },
              },
            ],
            compatibility,
            createdAt,
            createdBy: context.actor,
          };
          const succeeded: OsdkGenerationRecord = {
            ...running,
            status: "succeeded",
            finishedAt: createdAt,
            version,
            diagnostics: validation.result.issues
              .filter((issue) => issue.severity === "warning")
              .map((issue) => issue.message),
          };
          const updatedApplication: DeveloperApplicationRecord = {
            ...application,
            latestReadySdkVersion: requestedSemver,
            status: "active",
            revision: application.revision + 1,
            updatedAt: createdAt,
            updatedBy: context.actor,
          };
          await store.commitGenerationSuccess(
            namespace,
            {
              application: updatedApplication,
              generation: succeeded,
              version,
            },
            auditEvent("osdk.generation.succeeded", applicationId, context, {
              artifactSha256: version.artifact.sha256,
              artifactLanguages: version.artifacts?.map(
                (entry) => entry.language,
              ),
              generationId: running.generationId,
              manifestSha256: version.snapshotSha256,
              semver: requestedSemver,
            }),
            tenant(context),
          );
          return succeeded;
        } catch (error) {
          // Artifacts are content-addressed and can be shared by other immutable
          // SDK versions. A failed generation cannot safely delete a blob without
          // proving that no persisted version references it; leave reclamation to
          // a reachability-aware artifact GC.
          const finishedAt = now();
          const failed: OsdkGenerationRecord = {
            ...running,
            status: "failed",
            finishedAt,
            diagnostics: [
              error instanceof Error ? error.message : String(error),
            ],
            problemCode: errorCode(error),
          };
          await store.commitGenerationFailure(
            namespace,
            failed,
            auditEvent("osdk.generation.failed", applicationId, context, {
              generationId: running.generationId,
              problemCode: failed.problemCode,
              semver: requestedSemver,
            }),
            tenant(context),
          );
          if (error instanceof DeveloperApplicationError) {
            throw new DeveloperApplicationError(
              error.message,
              error.status,
              String(error.details.code ?? "GENERATION_FAILED"),
              {
                ...error.details,
                generationId: running.generationId,
              },
            );
          }
          throw new DeveloperApplicationError(
            "OSDK generation failed",
            500,
            "GENERATION_FAILED",
            {
              generationId: running.generationId,
            },
          );
        }
      }),

    getGeneration: async (generationId, context) => {
      const generation = await store.getGeneration(
        namespace,
        requiredSafeId(generationId, "generation id"),
        tenant(context),
      );
      return generation && contextAllowsProject(generation.projectId, context)
        ? generation
        : null;
    },

    listVersions: async (applicationId, limit, context) => {
      await requireApplication(applicationId, context);
      return store.listVersions(
        namespace,
        applicationId,
        boundedLimit(limit),
        tenant(context),
      );
    },

    getVersion: async (applicationId, semver, context) => {
      await requireApplication(applicationId, context);
      return store.getVersion(
        namespace,
        applicationId,
        requiredSemver(semver),
        tenant(context),
      );
    },

    auditCompatibility: async (applicationId, semver, context) => {
      const application = await requireApplication(
        applicationId,
        context,
        "edit",
      );
      const normalizedSemver = requiredSemver(semver);
      const version = await store.getVersion(
        namespace,
        applicationId,
        normalizedSemver,
        tenant(context),
      );
      if (!version)
        throw new DeveloperApplicationError(
          "SDK version not found",
          404,
          "SDK_VERSION_NOT_FOUND",
        );
      const auditedAt = now();
      const validation = await validateSelection(
        {
          ...application,
          projectId: version.projectId,
          resourceSelection: version.resourceManifest.selection,
        },
        context,
      );
      const currentManifest = buildManifest(
        application,
        normalizedSemver,
        validation,
        auditedAt,
      );
      const compatibility = compatibilityReport(version, currentManifest);
      const sourceVersionDrift =
        canonicalJson(version.sourceVersions) !==
        canonicalJson(validation.result.sourceVersions);
      const hasBreakingChange = compatibility.changes.some(
        (change) => change.breaking,
      );
      const hasValidationError = validation.result.issues.some(
        (entry) => entry.severity === "error",
      );
      const status =
        hasBreakingChange || hasValidationError
          ? ("incompatible" as const)
          : sourceVersionDrift ||
            compatibility.changes.length ||
            validation.result.issues.length
            ? ("degraded" as const)
            : ("compatible" as const);
      const audit: OsdkCompatibilityAuditRecord = {
        auditId: `osdk-compatibility-audit-${randomUUID()}`,
        applicationId,
        projectId: version.projectId,
        versionId: version.versionId,
        semver: normalizedSemver,
        status,
        sourceVersions: {
          packaged: version.sourceVersions,
          current: validation.result.sourceVersions,
        },
        compatibility,
        validationIssues: validation.result.issues,
        auditedAt,
        auditedBy: context.actor,
      };
      await store.commitCompatibilityAudit(
        namespace,
        audit,
        auditEvent("osdk.compatibility-audited", applicationId, context, {
          auditId: audit.auditId,
          changeCount: compatibility.changes.length,
          semver: normalizedSemver,
          status,
        }),
        tenant(context),
      );
      return audit;
    },

    listCompatibilityAudits: async (applicationId, semver, limit, context) => {
      await requireApplication(applicationId, context);
      return store.listCompatibilityAudits(
        namespace,
        applicationId,
        semver ? requiredSemver(semver) : undefined,
        boundedLimit(limit),
        tenant(context),
      );
    },

    updateVersionStatus: (applicationId, semver, status, context) =>
      withApplicationLock(applicationId, context, async () => {
        await requireApplication(applicationId, context, "edit");
        const normalizedSemver = requiredSemver(semver);
        const existing = await store.getVersion(
          namespace,
          applicationId,
          normalizedSemver,
          tenant(context),
        );
        if (!existing)
          throw new DeveloperApplicationError(
            "SDK version not found",
            404,
            "SDK_VERSION_NOT_FOUND",
          );
        if (
          existing.status === "revoked" ||
          (existing.status === "deprecated" && status === "deprecated")
        )
          return existing;
        return store.commitVersionStatusMutation(
          namespace,
          existing,
          status,
          context.actor,
          auditEvent(`osdk.version.${status}`, applicationId, context, {
            semver: normalizedSemver,
          }),
          tenant(context),
        );
      }),

    listRegistryPackages: async (projectId, limit, context) => {
      const normalizedProjectId = requiredSafeId(projectId, "project id");
      if (!contextAllowsProject(normalizedProjectId, context)) return [];
      const applications = await store.listApplications(
        namespace,
        normalizedProjectId,
        boundedLimit(limit),
        tenant(context),
      );
      const packages = await Promise.all(
        applications.map((application) =>
          registryPackageFor(application, context),
        ),
      );
      return packages
        .filter((entry): entry is OsdkRegistryPackageRecord => entry !== null)
        .sort(
          (left, right) =>
            left.packageName.localeCompare(right.packageName) ||
            left.applicationId.localeCompare(right.applicationId),
        );
    },

    getRegistryPackage: async (applicationId, context) => {
      const application = await store.getApplication(
        namespace,
        requiredSafeId(applicationId, "application id"),
        tenant(context),
      );
      if (!application || !contextAllowsProject(application.projectId, context))
        return null;
      return registryPackageFor(application, context);
    },

    readArtifact: async (
      applicationId,
      semver,
      context,
      language = "typescript",
    ) => {
      await requireApplication(applicationId, context);
      const version = await store.getVersion(
        namespace,
        applicationId,
        requiredSemver(semver),
        tenant(context),
      );
      if (!version)
        throw new DeveloperApplicationError(
          "SDK version not found",
          404,
          "SDK_VERSION_NOT_FOUND",
        );
      const selected = osdkPackageArtifacts(version).find(
        (entry) => entry.language === language,
      );
      if (!selected)
        throw new DeveloperApplicationError(
          "SDK language artifact not found",
          404,
          "SDK_ARTIFACT_NOT_FOUND",
          { language },
        );
      assertOsdkArtifactSize(selected.artifact.bytes, language);
      const content = await readExactOsdkArtifact(
        blobStore.stream(selected.artifact.blobRef),
        selected.artifact.bytes,
      );
      if (
        content.length !== selected.artifact.bytes ||
        sha256Hex(content) !== selected.artifact.sha256
      ) {
        throw new DeveloperApplicationError(
          "SDK artifact integrity verification failed",
          500,
          "ARTIFACT_INTEGRITY_FAILED",
        );
      }
      await appendAudit("osdk.artifact.downloaded", applicationId, context, {
        artifactSha256: selected.artifact.sha256,
        language,
        semver: version.semver,
      });
      return { version, artifact: selected.artifact, content };
    }
  };
}
