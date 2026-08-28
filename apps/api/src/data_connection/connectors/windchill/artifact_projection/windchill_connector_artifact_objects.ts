import type {
  DataConnectionSchemaField,
  DataConnectionSyncArtifact,
  DataConnectionSyncSnapshot
} from "#shared/data-connection";
import type { PlatformObjectProviderRegistryResponse, PlatformObjectRecord } from "#shared/objects";
import {
  platformObjectProviderRegistry,
  type PlatformObjectProviderDefinition
} from "../../../../platform/objects/platform_object_provider.js";
import { ontologyProjectDatasetDataSourceId } from "../../../../ontology/registry/platform_ontology_dataset_sources.js";

type ArtifactObjectMapper = (
  snapshot: DataConnectionSyncSnapshot,
  artifact: DataConnectionSyncArtifact,
  row: string[],
  index: number
) => PlatformObjectRecord | null;

const ENTITY_OBJECT_MAPPERS: Record<string, ArtifactObjectMapper> = {
  "entityset:ProdMgmt/Parts": partObject,
  "entityset:ProdMgmt/PartUses": bomUsageObject,
  "entityset:DocMgmt/Documents": documentObject,
  "entityset:DocMgmt/DocumentContents": documentContentObject,
  "entityset:CADDocumentMgmt/CADDocuments": cadDocumentObject,
  "entityset:CADDocumentMgmt/CADDocumentUses": cadRelationshipObject,
  "entityset:ChangeMgmt/ChangeRequests": changeItemObject,
  "entityset:ChangeMgmt/ChangeNotices": changeItemObject,
  "entityset:ChangeMgmt/ChangeTasks": changeItemObject
};

const WINDCHILL_ARTIFACT_PROVIDERS: Array<PlatformObjectProviderDefinition<Record<string, unknown>>> = [
  provider("WindchillPart", "entityset:ProdMgmt/Parts", "number", "name"),
  provider("WindchillBomUsage", "entityset:ProdMgmt/PartUses", "objectId", "childPart", [
    "windchill-bom-parent-part",
    "windchill-bom-child-part"
  ]),
  provider("WindchillDocument", "entityset:DocMgmt/Documents", "number", "name"),
  provider("WindchillDocumentContent", "entityset:DocMgmt/DocumentContents", "objectId", "fileName", [
    "windchill-content-document"
  ]),
  provider("WindchillCadDocument", "entityset:CADDocumentMgmt/CADDocuments", "number", "name", [
    "windchill-cad-related-part"
  ]),
  provider("WindchillCadRelationship", "entityset:CADDocumentMgmt/CADDocumentUses", "objectId", "childCad", [
    "windchill-cad-parent",
    "windchill-cad-child"
  ]),
  provider("WindchillChangeItem", "entityset:ChangeMgmt/ChangeRequests", "number", "name")
];

export function windchillArtifactObjectProviderRegistry(): PlatformObjectProviderRegistryResponse {
  return platformObjectProviderRegistry(WINDCHILL_ARTIFACT_PROVIDERS);
}

export function materializeWindchillObjectsFromSyncSnapshots(
  snapshots: DataConnectionSyncSnapshot[]
): PlatformObjectRecord[] {
  return latestObjectRecords(snapshots
    .filter((snapshot) => snapshot.status === "completed")
    .sort(compareSnapshotsNewestFirst)
    .flatMap((snapshot) => materializeWindchillObjectsFromSnapshot(snapshot)));
}

export function materializeWindchillObjectsFromSnapshot(
  snapshot: DataConnectionSyncSnapshot
): PlatformObjectRecord[] {
  return (snapshot.artifacts ?? []).flatMap((artifact) => {
    const mapper = artifact.entityRef ? ENTITY_OBJECT_MAPPERS[artifact.entityRef] : undefined;
    if (!mapper || !isWindchillTabularArtifact(artifact) || !artifact.rows?.length) return [];
    return artifact.rows
      .map((row, index) => mapper(snapshot, artifact, row, index))
      .filter((record): record is PlatformObjectRecord => Boolean(record));
  });
}

function isWindchillTabularArtifact(artifact: DataConnectionSyncArtifact): boolean {
  return artifact.kind === "sample_table" || artifact.kind === "snapshot_table";
}

function partObject(
  snapshot: DataConnectionSyncSnapshot,
  artifact: DataConnectionSyncArtifact,
  row: string[],
  index: number
): PlatformObjectRecord | null {
  const values = artifactRow(artifact, row);
  const number = first(values, "Number", "Object ID");
  if (!number) return null;
  return objectRecord(snapshot, artifact, index, {
    objectTypeId: "WindchillPart",
    objectId: number,
    displayName: first(values, "Name", "Number") ?? number,
    properties: {
      number,
      name: first(values, "Name"),
      state: first(values, "State"),
      version: first(values, "Version"),
      defaultUnit: first(values, "Default Unit"),
      source: first(values, "Source"),
      view: first(values, "View"),
      endItem: booleanValue(first(values, "End Item")),
      modifiedAt: first(values, "Modified At"),
      rawType: first(values, "Raw Type")
    }
  });
}

function bomUsageObject(
  snapshot: DataConnectionSyncSnapshot,
  artifact: DataConnectionSyncArtifact,
  row: string[],
  index: number
): PlatformObjectRecord | null {
  const values = artifactRow(artifact, row);
  const parentPart = first(values, "Parent Part");
  const childPart = first(values, "Child Part");
  if (!parentPart || !childPart) return null;
  const findNumber = first(values, "Find Number", "Line Number");
  return objectRecord(snapshot, artifact, index, {
    objectTypeId: "WindchillBomUsage",
    objectId: [parentPart, childPart, findNumber].filter(Boolean).join(":"),
    displayName: `${parentPart} uses ${childPart}`,
    properties: {
      parentPart,
      childPart,
      quantity: numberValue(first(values, "Quantity")),
      unit: first(values, "Unit"),
      findNumber,
      lineNumber: first(values, "Line Number"),
      modifiedAt: first(values, "Modified At"),
      rawType: first(values, "Raw Type")
    },
    links: {
      "windchill-bom-parent-part": [parentPart],
      "windchill-bom-child-part": [childPart]
    }
  });
}

function documentObject(
  snapshot: DataConnectionSyncSnapshot,
  artifact: DataConnectionSyncArtifact,
  row: string[],
  index: number
): PlatformObjectRecord | null {
  const values = artifactRow(artifact, row);
  const number = first(values, "Number", "Object ID");
  if (!number) return null;
  return objectRecord(snapshot, artifact, index, {
    objectTypeId: "WindchillDocument",
    objectId: number,
    displayName: first(values, "Name", "Number") ?? number,
    properties: {
      number,
      name: first(values, "Name"),
      state: first(values, "State"),
      version: first(values, "Version"),
      documentType: first(values, "Document Type"),
      folder: first(values, "Folder"),
      lifeCycle: first(values, "Life Cycle"),
      modifiedAt: first(values, "Modified At"),
      rawType: first(values, "Raw Type")
    }
  });
}

function documentContentObject(
  snapshot: DataConnectionSyncSnapshot,
  artifact: DataConnectionSyncArtifact,
  row: string[],
  index: number
): PlatformObjectRecord | null {
  const values = artifactRow(artifact, row);
  const fileName = first(values, "File Name", "Object ID");
  const documentNumber = first(values, "Document Number");
  if (!fileName && !documentNumber) return null;
  return objectRecord(snapshot, artifact, index, {
    objectTypeId: "WindchillDocumentContent",
    objectId: [documentNumber, fileName, index + 1].filter(Boolean).join(":"),
    displayName: fileName ?? documentNumber ?? "Document content",
    properties: {
      documentNumber,
      fileName,
      contentRole: first(values, "Content Role"),
      mimeType: first(values, "Mime Type"),
      fileSize: numberValue(first(values, "File Size")),
      downloadUrl: first(values, "Download URL"),
      modifiedAt: first(values, "Modified At")
    },
    links: documentNumber ? { "windchill-content-document": [documentNumber] } : undefined
  });
}

function cadDocumentObject(
  snapshot: DataConnectionSyncSnapshot,
  artifact: DataConnectionSyncArtifact,
  row: string[],
  index: number
): PlatformObjectRecord | null {
  const values = artifactRow(artifact, row);
  const number = first(values, "Number", "Object ID");
  if (!number) return null;
  const relatedPart = first(values, "Related Part");
  return objectRecord(snapshot, artifact, index, {
    objectTypeId: "WindchillCadDocument",
    objectId: number,
    displayName: first(values, "Name", "File Name", "Number") ?? number,
    properties: {
      number,
      name: first(values, "Name"),
      state: first(values, "State"),
      version: first(values, "Version"),
      cadType: first(values, "CAD Type"),
      authoringApplication: first(values, "Authoring Application"),
      fileName: first(values, "File Name"),
      relatedPart,
      modifiedAt: first(values, "Modified At"),
      rawType: first(values, "Raw Type")
    },
    links: relatedPart ? { "windchill-cad-related-part": [relatedPart] } : undefined
  });
}

function cadRelationshipObject(
  snapshot: DataConnectionSyncSnapshot,
  artifact: DataConnectionSyncArtifact,
  row: string[],
  index: number
): PlatformObjectRecord | null {
  const values = artifactRow(artifact, row);
  const parentCad = first(values, "Parent CAD");
  const childCad = first(values, "Child CAD");
  if (!parentCad || !childCad) return null;
  return objectRecord(snapshot, artifact, index, {
    objectTypeId: "WindchillCadRelationship",
    objectId: [parentCad, childCad, first(values, "Relationship Type")].filter(Boolean).join(":"),
    displayName: `${parentCad} references ${childCad}`,
    properties: {
      parentCad,
      childCad,
      relationshipType: first(values, "Relationship Type"),
      referenceDesignator: first(values, "Reference Designator"),
      modifiedAt: first(values, "Modified At"),
      rawType: first(values, "Raw Type")
    },
    links: {
      "windchill-cad-parent": [parentCad],
      "windchill-cad-child": [childCad]
    }
  });
}

function changeItemObject(
  snapshot: DataConnectionSyncSnapshot,
  artifact: DataConnectionSyncArtifact,
  row: string[],
  index: number
): PlatformObjectRecord | null {
  const values = artifactRow(artifact, row);
  const number = first(values, "Number", "Object ID");
  if (!number) return null;
  return objectRecord(snapshot, artifact, index, {
    objectTypeId: "WindchillChangeItem",
    objectId: number,
    displayName: first(values, "Name", "Number") ?? number,
    properties: {
      number,
      name: first(values, "Name"),
      state: first(values, "State"),
      version: first(values, "Version"),
      category: first(values, "Category"),
      priority: first(values, "Priority"),
      needDate: first(values, "Need Date"),
      affectedCount: numberValue(first(values, "Affected Count")),
      resultingCount: numberValue(first(values, "Resulting Count")),
      modifiedAt: first(values, "Modified At"),
      rawType: first(values, "Raw Type"),
      entityRef: artifact.entityRef
    }
  });
}

function objectRecord(
  snapshot: DataConnectionSyncSnapshot,
  artifact: DataConnectionSyncArtifact,
  index: number,
  input: Pick<PlatformObjectRecord, "objectTypeId" | "objectId" | "displayName" | "properties" | "links">
): PlatformObjectRecord {
  return {
    objectTypeId: input.objectTypeId,
    objectId: input.objectId,
    ...(input.displayName ? { displayName: input.displayName } : {}),
    properties: stripEmpty({
      ...input.properties,
      artifactId: artifact.artifactId,
      entityRef: artifact.entityRef,
      syncSnapshotId: snapshot.snapshotId
    }),
    ...(input.links ? { links: input.links } : {}),
    source: {
      sourceSystem: "windchill",
      dataSourceId: windchillArtifactDataSourceId(snapshot, artifact),
      recordId: `${artifact.artifactId}:${index}`,
      providerId: "data-connection.windchill.artifact",
      dataConnectionSourceId: snapshot.sourceId,
      sourceInstanceId: snapshot.sourceInstanceId,
      syncIds: [snapshot.syncId],
      latestSyncSnapshotId: snapshot.snapshotId,
      providerVersion: snapshot.providerVersion
    },
    updatedAt: artifact.generatedAt || snapshot.finishedAt
  };
}

function latestObjectRecords(records: PlatformObjectRecord[]): PlatformObjectRecord[] {
  const latestByObjectKey = new Map<string, PlatformObjectRecord>();
  for (const record of records) {
    const key = `${record.objectTypeId}:${record.objectId}`;
    if (!latestByObjectKey.has(key)) {
      latestByObjectKey.set(key, record);
    }
  }
  return Array.from(latestByObjectKey.values());
}

function compareSnapshotsNewestFirst(left: DataConnectionSyncSnapshot, right: DataConnectionSyncSnapshot): number {
  return right.finishedAt.localeCompare(left.finishedAt)
    || right.startedAt.localeCompare(left.startedAt)
    || right.snapshotId.localeCompare(left.snapshotId);
}

function windchillArtifactDataSourceId(
  snapshot: DataConnectionSyncSnapshot,
  artifact: DataConnectionSyncArtifact
): string | undefined {
  if (snapshot.projectId) {
    return ontologyProjectDatasetDataSourceId(snapshot.projectId, snapshot.resourceId ?? snapshot.syncId);
  }
  return artifact.entityRef;
}

function provider(
  objectTypeId: string,
  dataSourceId: string,
  primaryKey: string,
  displayField: string,
  linkTypeIds: string[] = []
): PlatformObjectProviderDefinition<Record<string, unknown>> {
  return {
    id: `data-connection.windchill.artifact.${objectTypeId}`,
    objectTypeId,
    dataSourceId,
    mode: "derived",
    primaryKey,
    displayField,
    fallbackIdPrefix: objectTypeId,
    lineage: {
      dataConnectionSourceId: "source-windchill-wrs-core",
      providerVersion: "windchill-artifact-objects-v1"
    },
    links: linkTypeIds.map((linkTypeId) => ({
      linkTypeId,
      resolve: () => []
    }))
  };
}

function artifactRow(artifact: DataConnectionSyncArtifact, row: string[]): Record<string, string> {
  return Object.fromEntries(
    (artifact.fields ?? [])
      .map((field, index) => [field.name, row[index] ?? ""] as const)
      .filter(([name]) => name.trim())
  );
}

function first(values: Record<string, string>, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = values[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

function numberValue(value: string | undefined): number | string | undefined {
  if (!value) return undefined;
  const parsed = Number(value.replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : value;
}

function booleanValue(value: string | undefined): boolean | string | undefined {
  if (!value) return undefined;
  const normalized = value.trim().toLowerCase();
  if (["true", "yes", "1"].includes(normalized)) return true;
  if (["false", "no", "0"].includes(normalized)) return false;
  return value;
}

function stripEmpty(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== undefined && value !== "")
  );
}
