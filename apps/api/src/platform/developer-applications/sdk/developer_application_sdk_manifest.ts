import { DeveloperApplicationError } from "../developer_application_error.js";
import { resourceAliasChanges } from "../developer_application_resource_aliases.js";
import { operationBindingChanges } from "../developer_application_operation_bindings.js";
import type { DeveloperApplicationRecord, OsdkCompatibilityChange, OsdkCompatibilityLevel, OsdkCompatibilityReport, OsdkResourceManifest, OsdkVersionRecord } from "#shared/developer-applications";
import { OSDK_GENERATOR_VERSION, canonicalJson } from "#osdk-generator";
import { parseSemver, compareSemver } from "../validation/developer_application_values.js";
import { ValidationSnapshot, byId, selectedDefinitions } from "../validation/developer_application_selection_validation.js";

export const MAX_OSDK_ARTIFACT_BYTES = 64 * 1024 * 1024;

export function buildManifest(
  application: DeveloperApplicationRecord,
  semver: string,
  validation: ValidationSnapshot,
  generatedAt: string,
): OsdkResourceManifest {
  const selection = validation.result.normalizedSelection;
  const objects = byId(validation.ontology.objectTypes);
  const interfaces = byId(validation.ontology.interfaces ?? []);
  const links = byId(validation.ontology.links);
  const actions = byId(validation.actions.actionTypes);
  const functions = byId(validation.logicFunctions);
  return {
    schemaVersion: 1,
    applicationId: application.applicationId,
    projectId: application.projectId,
    packageName: `@foundry-platform/osdk-${application.slug}`,
    packageVersion: semver,
    generatorVersion: OSDK_GENERATOR_VERSION,
    selection,
    sourceVersions: validation.result.sourceVersions,
    objectTypes: selectedDefinitions(selection.objectTypeIds, objects),
    interfaceTypes: selectedDefinitions(selection.interfaceTypeIds, interfaces),
    links: selectedDefinitions(selection.linkTypeIds, links),
    actionTypes: selectedDefinitions(selection.actionTypeIds, actions),
    logicFunctions: selectedDefinitions(selection.logicFunctionIds, functions),
    generatedAt,
  };
}

export function compatibilityReport(
  previous: OsdkVersionRecord | null,
  manifest: OsdkResourceManifest,
): OsdkCompatibilityReport {
  if (!previous)
    return { level: "initial", requiredBump: "initial", changes: [] };
  const changes: OsdkCompatibilityChange[] = [
    ...resourceAliasChanges(previous.resourceManifest.selection.resourceAliases, manifest.selection.resourceAliases),
    ...operationBindingChanges(previous.resourceManifest.selection.operationBindings, manifest.selection.operationBindings),
    ...definitionChanges(
      "object_type",
      previous.resourceManifest.objectTypes,
      manifest.objectTypes,
    ),
    ...definitionChanges(
      "interface_type",
      previous.resourceManifest.interfaceTypes ?? [],
      manifest.interfaceTypes ?? [],
    ),
    ...definitionChanges(
      "link_type",
      previous.resourceManifest.links,
      manifest.links,
    ),
    ...definitionChanges(
      "action_type",
      previous.resourceManifest.actionTypes,
      manifest.actionTypes,
    ),
    ...definitionChanges(
      "logic_function",
      previous.resourceManifest.logicFunctions,
      manifest.logicFunctions,
    ),
    ...stringResourceChanges(
      "platform_operation",
      previous.resourceManifest.selection.platformOperations,
      manifest.selection.platformOperations,
    ),
  ];
  const requiredBump: OsdkCompatibilityLevel = changes.some(
    (change) => change.breaking,
  )
    ? "major"
    : changes.some((change) => change.kind === "added")
      ? "minor"
      : "patch";
  return {
    level: requiredBump,
    requiredBump,
    previousVersion: previous.semver,
    changes,
  };
}

export function definitionChanges(
  resourceKind: OsdkCompatibilityChange["resourceKind"],
  previous: Array<{ id: string }>,
  current: Array<{ id: string }>,
): OsdkCompatibilityChange[] {
  const previousMap = byId(previous);
  const currentMap = byId(current);
  const changes: OsdkCompatibilityChange[] = [];
  for (const [id, definition] of previousMap) {
    const next = currentMap.get(id);
    if (!next)
      changes.push({
        kind: "removed",
        resourceKind,
        resourceId: id,
        detail: "Resource removed from manifest.",
        breaking: true,
      });
    else if (canonicalJson(definition) !== canonicalJson(next)) {
      changes.push({
        kind: "changed",
        resourceKind,
        resourceId: id,
        detail: "Resource definition changed.",
        breaking: true,
      });
    }
  }
  for (const id of currentMap.keys()) {
    if (!previousMap.has(id))
      changes.push({
        kind: "added",
        resourceKind,
        resourceId: id,
        detail: "Resource added to manifest.",
        breaking: false,
      });
  }
  return changes.sort(changeSort);
}

export function stringResourceChanges(
  resourceKind: OsdkCompatibilityChange["resourceKind"],
  previous: string[],
  current: string[],
): OsdkCompatibilityChange[] {
  const before = new Set(previous);
  const after = new Set(current);
  return [
    ...previous
      .filter((id) => !after.has(id))
      .map((id): OsdkCompatibilityChange => ({
        kind: "removed",
        resourceKind,
        resourceId: id,
        detail: "Operation removed from manifest.",
        breaking: true,
      })),
    ...current
      .filter((id) => !before.has(id))
      .map((id): OsdkCompatibilityChange => ({
        kind: "added",
        resourceKind,
        resourceId: id,
        detail: "Operation added to manifest.",
        breaking: false,
      })),
  ].sort(changeSort);
}

export function assertCompatibleVersion(
  previous: OsdkVersionRecord | null,
  requested: string,
  requiredBump: OsdkCompatibilityLevel,
): void {
  if (!previous) return;
  const before = parseSemver(previous.semver);
  const after = parseSemver(requested);
  if (compareSemver(after, before) <= 0) {
    throw new DeveloperApplicationError(
      "SDK version must be greater than the latest ready version",
      409,
      "SDK_VERSION_NOT_INCREASING",
      {
        previousVersion: previous.semver,
        requestedVersion: requested,
      },
    );
  }
  const satisfies =
    requiredBump === "major"
      ? after.major > before.major
      : requiredBump === "minor"
        ? after.major > before.major ||
        (after.major === before.major && after.minor > before.minor)
        : true;
  if (!satisfies) {
    throw new DeveloperApplicationError(
      `SDK changes require a ${requiredBump} version bump`,
      409,
      "SDK_VERSION_BUMP_REQUIRED",
      {
        previousVersion: previous.semver,
        requestedVersion: requested,
        requiredBump,
      },
    );
  }
}

export function changeSort(
  left: OsdkCompatibilityChange,
  right: OsdkCompatibilityChange,
): number {
  return (
    left.resourceKind.localeCompare(right.resourceKind) ||
    left.resourceId.localeCompare(right.resourceId) ||
    left.kind.localeCompare(right.kind)
  );
}

export function assertOsdkArtifactSize(bytes: number, language: string): void {
  if (
    !Number.isSafeInteger(bytes) ||
    bytes < 0 ||
    bytes > MAX_OSDK_ARTIFACT_BYTES
  ) {
    throw new DeveloperApplicationError(
      `${language} SDK artifact exceeds the ${MAX_OSDK_ARTIFACT_BYTES}-byte limit`,
      413,
      "ARTIFACT_SIZE_LIMIT_EXCEEDED",
    );
  }
}

export async function readExactOsdkArtifact(
  stream: AsyncIterable<Buffer>,
  expectedBytes: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of stream) {
    totalBytes += chunk.byteLength;
    if (totalBytes > expectedBytes || totalBytes > MAX_OSDK_ARTIFACT_BYTES) {
      throw new DeveloperApplicationError(
        "SDK artifact content size does not match its persisted metadata",
        500,
        "ARTIFACT_INTEGRITY_FAILED",
      );
    }
    chunks.push(chunk);
  }
  if (totalBytes !== expectedBytes) {
    throw new DeveloperApplicationError(
      "SDK artifact content size does not match its persisted metadata",
      500,
      "ARTIFACT_INTEGRITY_FAILED",
    );
  }
  return Buffer.concat(chunks, totalBytes);
}
