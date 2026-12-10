import { createHash } from "node:crypto";
import type {
  DataConnectionMirrorSchemaGovernance,
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSyncArtifact,
  DataConnectionSyncRunRecord,
  DataConnectionSyncSnapshot
} from "#shared/data-connection";
import type {
  OntologyMirrorGovernanceMetadata,
  OntologySourceMappingDefinition
} from "#shared/ontology";
import type { PlatformOntologyDefinitionReplaceOperation } from "../../ontology/storage/platform_ontology_definition_persistence.js";
import { ontologyProjectDatasetDataSourceId } from "../../ontology/registry/platform_ontology_dataset_sources.js";

export interface DataConnectionMirrorOntologyDefinitionProjection {
  runId: string;
  mirrorId: string;
  draftId: string;
  title: string;
  publishedVersion: string;
  publishedAt: string;
  updatedAt: string;
  definitions: PlatformOntologyDefinitionReplaceOperation["definitions"];
}

export function mirroredDatasetOntologyDefinitionsFromSnapshot(
  registry: DataConnectionRegistryResponse,
  source: DataConnectionSource,
  run: DataConnectionSyncRunRecord,
  snapshot: DataConnectionSyncSnapshot,
  mirrorId: string,
  schemaGovernance: DataConnectionMirrorSchemaGovernance
): DataConnectionMirrorOntologyDefinitionProjection | undefined {
  const artifacts = (snapshot.artifacts ?? []).filter((artifact) => artifact.entityRef && artifact.fields?.length);
  if (!artifacts.length) return undefined;

  const publishedAt = run.finishedAt || snapshot.finishedAt;
  const dataSourceId = mirroredDatasetOntologyDataSourceId(source, run, snapshot);
  const scope = mirroredDatasetOntologyProjectScope(run);
  const mirrorGovernance = ontologyMirrorGovernance(source, run, mirrorId, schemaGovernance);
  const dataSource = {
    id: dataSourceId,
    label: `${source.name} mirrored dataset`,
    kind: "mirrored-dataset",
    status: "ready" as const,
    description: `Mirrored dataset rows from ${source.name} sync ${run.syncName}.`,
    evidence: [
      `Data Connection source ${source.id}`,
      `Sync ${run.syncId}`,
      `Run ${run.runId}`,
      `Mirror ${mirrorId}`
    ],
    mirrorGovernance,
    ...scope
  };
  const sourceMappings = artifacts.map((artifact): OntologySourceMappingDefinition => ({
    id: mirroredDatasetOntologySourceMappingId(source, run, artifact, schemaGovernance),
    label: artifact.name || artifact.entityRef!,
    description: `Physical source mapping observed from ${source.name} artifact ${artifact.artifactId}.`,
    sourceId: source.id,
    ...(run.sourceInstanceId ? { sourceInstanceId: run.sourceInstanceId } : {}),
    syncId: run.syncId,
    runId: run.runId,
    mirrorId,
    artifactId: artifact.artifactId,
    entityId: artifact.entityRef!,
    dataSourceId,
    ...(schemaGovernance.schemaDigest ? { schemaDigest: schemaGovernance.schemaDigest } : {}),
    fieldFingerprint: schemaGovernance.fieldFingerprint,
    status: schemaGovernance.publication.reviewState === "schema_changed_review_recommended"
      ? "review_required"
      : schemaGovernance.publication.reviewState === "schema_changed_review_approved"
        ? "mapped"
        : "unmapped",
    fields: (artifact.fields ?? []).map((field) => ({
      sourceField: field.name,
      sourceType: field.type,
      ...(typeof field.nullable === "boolean" ? { nullable: field.nullable } : {}),
      ...(field.origin ? { description: `Source field from ${field.origin}.` } : {})
    })),
    rowCount: artifact.rowCount ?? artifact.rows?.length ?? 0,
    observedAt: artifact.generatedAt || publishedAt,
    evidence: [
      `Data Connection source ${source.id}`,
      `Sync ${run.syncId}`,
      `Run ${run.runId}`,
      `Mirror ${mirrorId}`,
      `Artifact ${artifact.artifactId}`,
      ...mirroredDatasetArtifactIdentityEvidence(artifact)
    ],
    mirrorGovernance,
    ...scope
  }));

  return {
    runId: run.runId,
    mirrorId,
    draftId: `data-connection-mirror:${digest(mirrorId).slice(0, 24)}`,
    title: `${source.name} mirror ontology`,
    publishedVersion: `mirror:${schemaGovernance.fieldFingerprint.slice(0, 24)}`,
    publishedAt,
    updatedAt: publishedAt,
    definitions: [
      {
        definitionType: "data_source",
        definitionId: dataSource.id,
        ...scope,
        payload: dataSource
      },
      ...sourceMappings.map((sourceMapping) => ({
        definitionType: "source_mapping" as const,
        definitionId: sourceMapping.id,
        ...scope,
        payload: { ...sourceMapping }
      }))
    ]
  };
}

function mirroredDatasetArtifactIdentityEvidence(artifact: DataConnectionSyncArtifact): string[] {
  const identityMode = artifact.metadata?.identityMode;
  if (identityMode === "configured_primary_key") {
    return [
      "primary_key_deterministic=true",
      ...(artifact.metadata?.primaryKeyPaths
        ? [`primary_key_paths=${artifact.metadata.primaryKeyPaths}`]
        : [])
    ];
  }
  if (identityMode === "content_addressed") {
    return [
      "primary_key_deterministic=false",
      "Content-addressed row identity is valid for raw SNAPSHOT storage but must not be promoted as Ontology object identity."
    ];
  }
  return ["primary_key_deterministic=unknown"];
}

function mirroredDatasetOntologySourceMappingId(
  source: DataConnectionSource,
  run: DataConnectionSyncRunRecord,
  artifact: DataConnectionSyncArtifact,
  schemaGovernance: DataConnectionMirrorSchemaGovernance
): string {
  return [
    "source-mapping",
    stableDefinitionToken(run.projectId ?? "global"),
    stableDefinitionToken(run.sourceInstanceId ?? source.id),
    stableDefinitionToken(run.syncId),
    stableDefinitionToken(artifact.artifactId),
    schemaGovernance.fieldFingerprint.slice(0, 24)
  ].join(":");
}

function ontologyMirrorGovernance(
  source: DataConnectionSource,
  run: DataConnectionSyncRunRecord,
  mirrorId: string,
  schemaGovernance: DataConnectionMirrorSchemaGovernance
): OntologyMirrorGovernanceMetadata {
  return {
    source: "data_connection_mirror",
    sourceId: source.id,
    syncId: run.syncId,
    runId: run.runId,
    mirrorId,
    ...(schemaGovernance.schemaDigest ? { schemaDigest: schemaGovernance.schemaDigest } : {}),
    fieldFingerprint: schemaGovernance.fieldFingerprint,
    artifactIds: schemaGovernance.artifacts.map((artifact) => artifact.artifactId),
    publicationMode: schemaGovernance.publication.mode,
    reviewState: schemaGovernance.publication.reviewState,
    ...(schemaGovernance.change ? { schemaChange: schemaGovernance.change } : {}),
    evidence: [...schemaGovernance.evidence]
  };
}

function mirroredDatasetOntologyDataSourceId(
  source: DataConnectionSource,
  run: DataConnectionSyncRunRecord,
  snapshot: DataConnectionSyncSnapshot
): string {
  if (run.projectId && run.resourceId) {
    return ontologyProjectDatasetDataSourceId(run.projectId, run.resourceId);
  }
  return snapshot.ontologyDataSources[0] ?? `data-connection:mirror:${stableDefinitionToken(source.id)}`;
}

function mirroredDatasetOntologyProjectScope(
  run: DataConnectionSyncRunRecord
): Pick<PlatformOntologyDefinitionReplaceOperation["definitions"][number], "projectId" | "resourceId" | "resourceType" | "resourceName" | "projectBinding"> {
  if (!run.projectId) return {};
  return {
    projectId: run.projectId,
    ...(run.resourceId ? { resourceId: run.resourceId } : {}),
    ...(run.resourceType ? { resourceType: run.resourceType } : {}),
    projectBinding: {
      projectId: run.projectId,
      ...(run.resourceId ? { resourceId: run.resourceId } : {}),
      ...(run.resourceType ? { resourceType: run.resourceType } : {}),
      ...(run.sourceName ? { resourceName: run.sourceName } : {})
    }
  };
}

function stableDefinitionToken(value: string): string {
  return value.trim().replace(/[^A-Za-z0-9_.:-]+/g, "_") || "definition";
}

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
