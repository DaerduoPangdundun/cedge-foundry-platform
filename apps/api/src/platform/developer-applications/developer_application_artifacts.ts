import type { DeveloperApplicationRecord, OsdkArtifactLanguage, OsdkVersionRecord } from "#shared/developer-applications";
export function osdkPackageArtifacts(
  version: OsdkVersionRecord,
): NonNullable<OsdkVersionRecord["artifacts"]> {
  if (version.artifacts?.length) return version.artifacts;
  const distribution = version.distribution ?? {
    registry: "foundry-internal" as const,
    packageId: osdkRegistryPackageId(version.applicationId),
    integrity: sha256Integrity(version.artifact.sha256),
    publishedAt: version.createdAt,
    publishedBy: version.createdBy,
  };
  return [
    {
      language: "typescript",
      ecosystem: "npm",
      packageName: version.packageName,
      artifact: version.artifact,
      distribution,
    },
  ];
}

export function osdkRegistryPackageId(
  applicationId: string,
  language: OsdkArtifactLanguage = "typescript",
): string {
  return language === "typescript"
    ? `osdk-package:${applicationId}`
    : `osdk-package:${applicationId}:${language}`;
}

export function osdkRegistryArtifactPath(
  application: Pick<DeveloperApplicationRecord, "applicationId" | "projectId">,
  semver: string,
  language?: OsdkArtifactLanguage,
): string {
  const suffix = language
    ? `/artifacts/${encodeURIComponent(language)}`
    : "/artifact";
  return `/api/osdk-registry/packages/${encodeURIComponent(application.applicationId)}/versions/${encodeURIComponent(semver)}${suffix}?projectId=${encodeURIComponent(application.projectId)}`;
}

export function sha256Integrity(hexDigest: string): string {
  return `sha256-${Buffer.from(hexDigest, "hex").toString("base64")}`;
}
