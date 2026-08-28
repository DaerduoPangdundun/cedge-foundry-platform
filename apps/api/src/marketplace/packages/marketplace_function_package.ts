import { createHash, randomUUID } from "node:crypto";
import { gunzipSync } from "node:zlib";
import type {
  MarketplaceFunctionPackage,
  MarketplaceFunctionResolution,
  MarketplaceInstallation
} from "#shared/marketplace";

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
const SHA256 = /^[a-f0-9]{64}$/;
const PUBLISHED_FUNCTION_RID = /^ri\.cedgeco\.main\.logic-function\.[a-zA-Z0-9_.-]+$/;

export function marketplaceFunctionPackageIssues(packaged: MarketplaceFunctionPackage): string[] {
  const issues: string[] = [];
  const definition = packaged.definition;
  const metadata = packaged.artifact?.metadata;
  if (!definition?.id) issues.push("Function package is missing function ID.");
  if (!definition?.version || !SEMVER.test(definition.version)) {
    issues.push(`Function '${definition?.id ?? "unknown"}' must package a semantic version.`);
  }
  if (!definition?.source?.artifact) {
    issues.push(`Function '${definition?.id ?? "unknown"}' must bind an immutable Code Repository artifact.`);
  }
  if (!definition?.source?.repositoryId?.trim()) {
    issues.push(`Function '${definition?.id ?? "unknown"}' must declare its source Code Repository.`);
  }
  if (!metadata || !SHA256.test(metadata.sha256)) {
    issues.push(`Function '${definition?.id ?? "unknown"}' has invalid artifact metadata.`);
  } else {
    let bytes: Buffer;
    try {
      bytes = Buffer.from(packaged.artifact.contentBase64, "base64");
    } catch {
      bytes = Buffer.alloc(0);
    }
    if (
      bytes.length !== metadata.sizeBytes
      || createHash("sha256").update(bytes).digest("hex") !== metadata.sha256
    ) {
      issues.push(`Function '${definition?.id ?? "unknown"}' artifact bytes do not match the packaged digest.`);
    }
    if (definition.source?.artifact?.artifactSha256 !== metadata.sha256) {
      issues.push(`Function '${definition?.id ?? "unknown"}' definition and package artifact digests differ.`);
    }
    if (!definition.source?.artifact?.buildId) {
      issues.push(`Function '${definition?.id ?? "unknown"}' is missing a build ID.`);
    }
  }
  if (packaged.includeSourceCode && !definition.source?.repositoryId) {
    issues.push(`Function '${definition?.id ?? "unknown"}' cannot include source without a repository ID.`);
  }
  return issues;
}

export function marketplaceFunctionArtifactIssues(packaged: MarketplaceFunctionPackage): string[] {
  const issues: string[] = [];
  const definition = packaged.definition;
  const metadata = packaged.artifact?.metadata;
  if (!metadata || !definition?.source?.repositoryId || !definition.source.artifact?.entrypoint) return issues;
  try {
    const bytes = Buffer.from(packaged.artifact.contentBase64, "base64");
    const bundle = JSON.parse(gunzipSync(bytes).toString("utf8")) as {
      formatVersion?: unknown;
      repoId?: unknown;
      sourceDigest?: unknown;
      files?: unknown;
      entrypoints?: unknown;
    };
    if (bundle.formatVersion !== 1 || !Array.isArray(bundle.files)) {
      issues.push(`Function '${definition.id}' artifact bundle is not a supported Code Build bundle.`);
    }
    if (bundle.repoId !== definition.source.repositoryId) {
      issues.push(`Function '${definition.id}' artifact bundle belongs to a different Code Repository.`);
    }
    if (bundle.sourceDigest !== metadata.sourceDigest) {
      issues.push(`Function '${definition.id}' artifact bundle source digest does not match its metadata.`);
    }
    if (!Array.isArray(bundle.entrypoints) || !bundle.entrypoints.includes(definition.source.artifact.entrypoint)) {
      issues.push(`Function '${definition.id}' artifact bundle does not contain its declared entrypoint.`);
    }
  } catch {
    issues.push(`Function '${definition.id}' artifact bundle is not readable.`);
  }
  return issues;
}

export function resolveMarketplaceFunctions(
  packages: readonly MarketplaceFunctionPackage[],
  existing: readonly MarketplaceInstallation[],
  inputValues: Record<string, string>
): MarketplaceFunctionResolution[] {
  const previous = existing
    .slice()
    .sort((left, right) => right.installedAt.localeCompare(left.installedAt));
  return packages.map((packaged) => {
    const definition = packaged.definition;
    const prior = previous.flatMap((installation) => installation.functionResolutions ?? [])
      .find((resolution) => resolution.packagedFunctionId === definition.id);
    const installedFunctionId = packaged.versionMode === "deduplication"
      && prior
      && PUBLISHED_FUNCTION_RID.test(prior.installedFunctionId)
      ? prior.installedFunctionId
      : `ri.cedgeco.main.logic-function.${randomUUID()}`;
    const version = packaged.versionMode === "stable"
      ? definition.version
      : prior
        ? nextMinor(prior.version)
        : "0.1.0";
    const customAliases = Object.fromEntries((packaged.aliases?.custom ?? []).map((alias) => [
      alias.key,
      inputValues[aliasInputId(definition.id, "custom", alias.key)] ?? alias.value
    ]));
    const sourceAliases = Object.fromEntries((packaged.aliases?.sources ?? []).map((alias) => [
      alias.key,
      inputValues[aliasInputId(definition.id, "source", alias.key)] ?? alias.rid
    ]));
    return {
      packagedFunctionId: definition.id,
      installedFunctionId,
      version,
      ...(definition.apiName ? { apiName: prior?.apiName ?? definition.apiName } : {}),
      versionMode: packaged.versionMode,
      artifactSha256: packaged.artifact.metadata.sha256,
      customAliases,
      sourceAliases
    };
  });
}

export function aliasInputId(
  functionId: string,
  kind: "custom" | "source",
  key: string
): string {
  return `function.${functionId}.${kind}.${key}`;
}

function nextMinor(version: string): string {
  const match = SEMVER.exec(version);
  if (!match) return "0.1.0";
  return `${match[1]}.${Number(match[2]) + 1}.0`;
}
