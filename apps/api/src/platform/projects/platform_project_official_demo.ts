import { readFileSync } from "node:fs";
import { readFile as readFileAsync } from "node:fs/promises";
import { join } from "node:path";
import {
  DATA_PIPELINE_RESOURCE_TYPE,
  NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
  NOTEPAD_DOCUMENT_CONTENT_KIND,
  NOTEPAD_DOCUMENT_CONTENT_VERSION,
  NOTEPAD_EDITOR_SCHEMA_VERSION,
  OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_APP_ID,
  OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT_ID,
  OFFICIAL_DEMO_HALLOWEEN_RAG_LOGIC_RESOURCE_ID,
  OFFICIAL_DEMO_HALLOWEEN_RAG_LOGIC_RESOURCE_NAME,
  OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_ID,
  OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_NAME,
  OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_RESOURCE_ID,
  OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_RESOURCE_NAME,
  OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_FILE,
  OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID,
  OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_NAME,
  OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_FILE,
  OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID,
  OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_NAME,
  OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID,
  OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_NAME,
  OFFICIAL_DEMO_PROJECT,
  OFFICIAL_DEMO_PROJECT_ID,
  OFFICIAL_DEMO_SCHOOL_POLICY_LOGIC_RESOURCE_ID,
  OFFICIAL_DEMO_SCHOOL_POLICY_LOGIC_RESOURCE_NAME,
  OFFICIAL_DEMO_SCHOOL_POLICY_NOTEPAD_RESOURCE_ID,
  OFFICIAL_DEMO_SCHOOL_POLICY_NOTEPAD_RESOURCE_NAME,
  OFFICIAL_DEMO_WORKSHOP_DOCUMENT_FILES,
  OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID,
  OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_NAME,
  RUNTIME_NOTEPAD_RESOURCE_TYPE,
  WORKSHOP_RESOURCE_TYPE,
  type PipelineLocalFilePreview,
  type PipelineWorkspaceState
} from "#shared";
import type {
  PlatformProjectResourceFileContentResponse,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord
} from "./platform_project_contract.js";

const PIPELINE_WORKSPACE_METADATA_KEY = "pipelineWorkspace";
const BUILT_IN_PROJECT_CREATED_AT = "2026-05-24T00:00:00.000Z";
const BUILT_IN_PROJECT_ACTOR = "platform-admin";
const OFFICIAL_DEMO_DATASET_ASSET_DIR = join(process.cwd(), "apps", "foundry-web", "public", "assets", "demo-datasets");
const OFFICIAL_DEMO_PIPELINE_ASSET_DIR = join(process.cwd(), "apps", "foundry-web", "public", "assets", "demo-pipeline");

type PipelineLocalTransformRecord = PipelineWorkspaceState["localTransforms"][number];
type PipelineLocalOutputRecord = PipelineWorkspaceState["localOutputs"][number];
type PipelineLocalTransformStep = PipelineLocalTransformRecord["steps"][number];

interface OfficialDemoPipelinePreviewColumn {
  key: string;
  type: string;
  origin: string;
}

interface OfficialDemoPipelineUploadBlueprint {
  nodeId: string;
  resourceId: string;
  resourceName: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  datasetId: string;
  resourceType: string;
  datasetName: string;
  columns: OfficialDemoPipelinePreviewColumn[];
}

interface OfficialDemoPipelineTransformBlueprint {
  id: string;
  sourceNodeId: string;
  label: string;
  steps: Array<Record<string, unknown>>;
}

interface OfficialDemoPipelineOutputBlueprint {
  id: string;
  sourceNodeId: string;
  targetName: string;
  fileName: string;
  datasetName: string;
  columns: Array<OfficialDemoPipelinePreviewColumn & { sourceKey: string }>;
  ontologyOutput: NonNullable<PipelineLocalOutputRecord["ontologyOutput"]>;
}

interface OfficialDemoPipelineWorkspaceBlueprint {
  version: PipelineWorkspaceState["version"];
  projectBinding: PipelineWorkspaceState["projectBinding"];
  layout: PipelineWorkspaceState["layout"];
  localUploads: OfficialDemoPipelineUploadBlueprint[];
  localTransforms: OfficialDemoPipelineTransformBlueprint[];
  localOutputs: OfficialDemoPipelineOutputBlueprint[];
}
export function officialDemoProjectDocumentFileRecords(): PlatformProjectResourceFileRecord[] {
  return OFFICIAL_DEMO_WORKSHOP_DOCUMENT_FILES.map((file) => ({
    projectId: OFFICIAL_DEMO_PROJECT_ID,
    resourceId: OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID,
    fileId: file.fileId,
    fileName: file.fileName,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    sha256: file.sha256,
    createdAt: BUILT_IN_PROJECT_CREATED_AT,
    createdBy: BUILT_IN_PROJECT_ACTOR
  }));
}

export function officialDemoHauntologyHousesFileRecord(): PlatformProjectResourceFileRecord {
  return {
    projectId: OFFICIAL_DEMO_PROJECT_ID,
    resourceId: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID,
    fileId: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_FILE.fileId,
    fileName: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_FILE.fileName,
    mimeType: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_FILE.mimeType,
    sizeBytes: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_FILE.sizeBytes,
    sha256: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_FILE.sha256,
    createdAt: BUILT_IN_PROJECT_CREATED_AT,
    createdBy: BUILT_IN_PROJECT_ACTOR
  };
}

export function officialDemoHauntologyMonstersFileRecord(): PlatformProjectResourceFileRecord {
  return {
    projectId: OFFICIAL_DEMO_PROJECT_ID,
    resourceId: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID,
    fileId: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_FILE.fileId,
    fileName: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_FILE.fileName,
    mimeType: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_FILE.mimeType,
    sizeBytes: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_FILE.sizeBytes,
    sha256: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_FILE.sha256,
    createdAt: BUILT_IN_PROJECT_CREATED_AT,
    createdBy: BUILT_IN_PROJECT_ACTOR
  };
}

function officialDemoPipelineColumn(
  key: string,
  type: string,
  origin: string
): PipelineLocalFilePreview["columns"][number] {
  return { key, label: key, type, origin };
}

function officialDemoDatasetReference(input: {
  datasetId: string;
  resourceId: string;
  resourceType: string;
  name: string;
}): NonNullable<PipelineLocalFilePreview["datasetReference"]> {
  return {
    datasetId: input.datasetId,
    name: input.name,
    projectId: OFFICIAL_DEMO_PROJECT_ID,
    resourceId: input.resourceId,
    resourceType: input.resourceType,
    sourceId: `official-demo.${input.name}`,
    path: `/${OFFICIAL_DEMO_PROJECT.portfolio}/${OFFICIAL_DEMO_PROJECT.projectName}/${input.name}`
  };
}

function officialDemoDatasetAssetPath(fileName: string): string {
  return join(OFFICIAL_DEMO_DATASET_ASSET_DIR, fileName);
}

function readOfficialDemoDatasetText(fileName: string): string {
  return readFileSync(officialDemoDatasetAssetPath(fileName), "utf8");
}

function readOfficialDemoPipelineWorkspaceBlueprint(fileName: string): OfficialDemoPipelineWorkspaceBlueprint {
  const parsed = JSON.parse(readFileSync(join(OFFICIAL_DEMO_PIPELINE_ASSET_DIR, fileName), "utf8")) as Partial<OfficialDemoPipelineWorkspaceBlueprint>;
  if (
    parsed.version !== 1 ||
    parsed.projectBinding?.projectId !== OFFICIAL_DEMO_PROJECT_ID ||
    parsed.projectBinding.resourceId !== OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_ID ||
    parsed.projectBinding.resourceType !== DATA_PIPELINE_RESOURCE_TYPE ||
    !parsed.layout ||
    !Array.isArray(parsed.localUploads) ||
    !Array.isArray(parsed.localTransforms) ||
    !Array.isArray(parsed.localOutputs) ||
    !parsed.localUploads.some((upload) => upload.resourceId === OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID) ||
    !parsed.localUploads.some((upload) => upload.resourceId === OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID) ||
    !parsed.localTransforms.some((transform) => transform.label === "Produce Embeddings") ||
    !parsed.localOutputs.some((output) => output.ontologyOutput.objectTypeId === "bdb3dd9c-302c-4290-8789-b565e9b6190c") ||
    !parsed.localOutputs.some((output) => output.ontologyOutput.objectTypeId === "b19ea211-5a73-4733-b02a-106a35e00b33")
  ) {
    throw new Error(`invalid official demo pipeline workspace asset: ${fileName}`);
  }
  return parsed as OfficialDemoPipelineWorkspaceBlueprint;
}

const OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_BLUEPRINT = readOfficialDemoPipelineWorkspaceBlueprint(
  "official-demo-haunted-house-pipeline-workspace.json"
);

function parseOfficialDemoCsvRecords(text: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? "";
    if (char === "\"") {
      if (inQuotes && text[index + 1] === "\"") {
        cell += "\"";
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      record.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      record.push(cell);
      if (record.some((value) => value.trim())) records.push(record);
      record = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  record.push(cell);
  if (record.some((value) => value.trim())) records.push(record);
  return records;
}

function officialDemoCsvPreviewRows(text: string): { columns: string[]; rows: string[][] } {
  const records = parseOfficialDemoCsvRecords(text);
  const columns = records[0] ?? [];
  return { columns, rows: records.slice(1) };
}

function officialDemoHauntologyHousesPreview(): PipelineLocalFilePreview {
  const contentText = readOfficialDemoDatasetText(OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_FILE.fileName);
  const parsed = officialDemoCsvPreviewRows(contentText);
  const columns = [
    officialDemoPipelineColumn("house_id", "String", OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_NAME),
    officialDemoPipelineColumn("name", "String", OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_NAME),
    officialDemoPipelineColumn("location", "String", OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_NAME),
    officialDemoPipelineColumn("vibe", "String", OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_NAME),
    officialDemoPipelineColumn("scare_aura", "Integer", OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_NAME),
    officialDemoPipelineColumn("capacity", "Integer", OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_NAME),
    officialDemoPipelineColumn("lat", "Double", OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_NAME),
    officialDemoPipelineColumn("lng", "Double", OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_NAME),
    officialDemoPipelineColumn("description", "String", OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_NAME)
  ];
  const sourceIndexes = columns.map((column) => parsed.columns.findIndex((sourceColumn) => sourceColumn === column.key));
  const datasetReference = officialDemoDatasetReference({
    datasetId: "hauntology_houses",
    resourceId: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID,
    resourceType: "upload-files",
    name: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_NAME
  });
  return {
    kind: "tabular",
    fileName: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_FILE.fileName,
    mimeType: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_FILE.mimeType,
    sizeBytes: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_FILE.sizeBytes,
    columns,
    rows: parsed.rows.map((row) => sourceIndexes.map((sourceIndex) => sourceIndex >= 0 ? row[sourceIndex] ?? "" : "")),
    rowCount: parsed.rows.length,
    datasetName: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_NAME,
    datasetReference,
    contentText
  };
}

function officialDemoHauntologyMonstersPreview(): PipelineLocalFilePreview {
  const contentText = readOfficialDemoDatasetText(OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_FILE.fileName);
  const parsed = officialDemoCsvPreviewRows(contentText);
  const columns = [
    officialDemoPipelineColumn("monster_id", "String", OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_NAME),
    officialDemoPipelineColumn("monster_name", "String", OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_NAME),
    officialDemoPipelineColumn("monster_type", "String", OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_NAME),
    officialDemoPipelineColumn("scare_level", "String", OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_NAME),
    officialDemoPipelineColumn("mobility", "String", OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_NAME),
    officialDemoPipelineColumn("preferred_vibe", "String", OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_NAME),
    officialDemoPipelineColumn("notes", "String", OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_NAME),
    officialDemoPipelineColumn("profile_text", "String", OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_NAME)
  ];
  const sourceIndexes = columns.map((column) => parsed.columns.findIndex((sourceColumn) => sourceColumn === column.key));
  const datasetReference = officialDemoDatasetReference({
    datasetId: "hauntology_monsters_attributes",
    resourceId: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID,
    resourceType: "upload-files",
    name: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_NAME
  });
  return {
    kind: "tabular",
    fileName: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_FILE.fileName,
    mimeType: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_FILE.mimeType,
    sizeBytes: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_FILE.sizeBytes,
    columns,
    rows: parsed.rows.map((row) => sourceIndexes.map((sourceIndex) => sourceIndex >= 0 ? row[sourceIndex] ?? "" : "")),
    rowCount: parsed.rows.length,
    datasetName: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_NAME,
    datasetReference,
    contentText
  };
}

function officialDemoMonsterObjectOutputPreview(monstersPreview: PipelineLocalFilePreview): PipelineLocalFilePreview {
  const columnMap = [
    { sourceKey: "monster_id", key: "Monster Id", type: "String" },
    { sourceKey: "monster_name", key: "Name", type: "String" },
    { sourceKey: "monster_type", key: "Type", type: "String" },
    { sourceKey: "scare_level", key: "Scare Level", type: "Integer" },
    { sourceKey: "preferred_vibe", key: "Preferred Vibe", type: "String" },
    { sourceKey: "mobility", key: "Mobility", type: "String" },
    { sourceKey: "notes", key: "Notes", type: "String" },
    { sourceKey: "profile_text", key: "Profile Text", type: "String" }
  ];
  const sourceIndexes = columnMap.map((column) => monstersPreview.columns.findIndex((sourceColumn) => sourceColumn.key === column.sourceKey));
  return {
    ...monstersPreview,
    fileName: "Monster.csv",
    columns: columnMap.map((column) => officialDemoPipelineColumn(column.key, column.type, "Monster")),
    rows: monstersPreview.rows.map((row) => sourceIndexes.map((sourceIndex) => sourceIndex >= 0 ? row[sourceIndex] ?? "" : "")),
    datasetName: "Monster"
  };
}

function officialDemoEmbeddingModel(): { modelId: string; modelName: string } {
  return {
    modelId: "runtime-default",
    modelName: "runtime-default"
  };
}

function officialDemoHauntedHouseEmbeddingPreview(housesPreview: PipelineLocalFilePreview): PipelineLocalFilePreview {
  return {
    ...housesPreview,
    fileName: "Produce Embeddings.transform",
    columns: [
      ...housesPreview.columns,
      officialDemoPipelineColumn("text_to_embeddings", "embeddedvector", "Produce Embeddings")
    ],
    rows: housesPreview.rows.map((row) => [...row, ""]),
    datasetName: "Produce Embeddings"
  };
}

function officialDemoHauntedHouseObjectOutputPreview(embeddingsPreview: PipelineLocalFilePreview): PipelineLocalFilePreview {
  const columnMap = [
    { sourceKey: "text_to_embeddings", key: "Embedding", type: "embeddedvector" },
    { sourceKey: "house_id", key: "House Id", type: "String" },
    { sourceKey: "name", key: "Name", type: "String" },
    { sourceKey: "location", key: "Location", type: "String" },
    { sourceKey: "vibe", key: "Vibe", type: "String" },
    { sourceKey: "scare_aura", key: "Scare Aura", type: "Integer" },
    { sourceKey: "capacity", key: "Capacity", type: "Integer" },
    { sourceKey: "lat", key: "Lat", type: "Double" },
    { sourceKey: "lng", key: "Lng", type: "Double" },
    { sourceKey: "description", key: "Description", type: "String" }
  ];
  const sourceIndexes = columnMap.map((column) => embeddingsPreview.columns.findIndex((sourceColumn) => sourceColumn.key === column.sourceKey));
  return {
    ...embeddingsPreview,
    fileName: "Haunted House.csv",
    columns: columnMap.map((column) => officialDemoPipelineColumn(column.key, column.type, "Haunted House")),
    rows: embeddingsPreview.rows.map((row) => sourceIndexes.map((sourceIndex) => sourceIndex >= 0 ? row[sourceIndex] ?? "" : "")),
    datasetName: "Haunted House"
  };
}

function officialDemoHauntedHousePipelineWorkspace(): PipelineWorkspaceState {
  const embeddingModel = officialDemoEmbeddingModel();
  const housesPreview = officialDemoHauntologyHousesPreview();
  const monstersPreview = officialDemoHauntologyMonstersPreview();
  const housesNodeId = `local-upload:${OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID}:0`;
  const monstersNodeId = `local-upload:${OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID}:0`;
  const embeddingsNodeId = `local-transform:${housesNodeId}`;
  const hauntedHouseObjectOutputId = `local-output:${embeddingsNodeId}`;
  const monsterObjectOutputId = `local-output:${monstersNodeId}`;
  const embeddingsPreview = officialDemoHauntedHouseEmbeddingPreview(housesPreview);
  const hauntedHouseObjectPreview = officialDemoHauntedHouseObjectOutputPreview(embeddingsPreview);
  const monsterObjectPreview = officialDemoMonsterObjectOutputPreview(monstersPreview);
  return {
    version: 1,
    projectBinding: {
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      resourceId: OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_ID,
      resourceType: DATA_PIPELINE_RESOURCE_TYPE,
      resourceName: OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_NAME
    },
    layout: {
      pipelineStarted: true,
      pipelineStartMode: "foundryData",
      previewTab: "selection",
      outputsPanelMode: "outputs",
      outputFolderSelected: false,
      localDeploymentStatus: "idle",
      nodePositions: {
        [housesNodeId]: { x: 20, y: 24 },
        [embeddingsNodeId]: { x: 48, y: 24 },
        [hauntedHouseObjectOutputId]: { x: 76, y: 24 },
        [monstersNodeId]: { x: 20, y: 84 },
        [monsterObjectOutputId]: { x: 48, y: 84 }
      },
      viewport: { x: 0, y: 0, zoom: 1 }
    },
    localUploads: [
      {
        resourceId: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID,
        resourceName: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_NAME,
        uploadedAt: BUILT_IN_PROJECT_CREATED_AT,
        sourceDataset: housesPreview.datasetReference,
        files: [housesPreview]
      },
      {
        resourceId: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID,
        resourceName: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_NAME,
        uploadedAt: BUILT_IN_PROJECT_CREATED_AT,
        sourceDataset: monstersPreview.datasetReference,
        files: [monstersPreview]
      }
    ],
    localTransforms: [{
      id: embeddingsNodeId,
      sourceNodeId: housesNodeId,
      label: "Produce Embeddings",
      createdAt: BUILT_IN_PROJECT_CREATED_AT,
      steps: [
        {
          id: "text-to-embeddings-input",
          kind: "concatenateStrings",
          columnKey: "name",
          separator: " ",
          expressionValues: [
            { kind: "literal", value: "The house is called" },
            { kind: "column", columnKey: "name" },
            { kind: "literal", value: "The vibe of the house is" },
            { kind: "column", columnKey: "vibe" },
            { kind: "literal", value: "The description of the house is" },
            { kind: "column", columnKey: "description" },
            { kind: "literal", value: "The scare level of the house is" },
            { kind: "column", columnKey: "scare_aura" }
          ],
          sourceColumnKeys: ["name", "vibe", "description", "scare_aura"],
          outputColumnKey: "text_to_embeddings_input"
        },
        {
          id: "text-to-embeddings",
          kind: "imageToEmbeddings",
          columnKey: "text_to_embeddings_input",
          modelId: embeddingModel.modelId,
          modelName: embeddingModel.modelName,
          outputColumnKey: "text_to_embeddings",
          outputMode: "simple",
          mediaMimeType: "text/plain"
        }
      ],
      preview: embeddingsPreview
    }],
    localJoins: [],
    localOutputs: [
      {
        id: monsterObjectOutputId,
        sourceNodeId: monstersNodeId,
        targetName: "Monster",
        createdAt: BUILT_IN_PROJECT_CREATED_AT,
        preview: monsterObjectPreview,
        ontologyOutput: {
          objectTypeName: "Monster",
          objectTypePluralName: "Monsters",
          objectTypeId: "b19ea211-5a73-4733-b02a-106a35e00b33",
          icon: "key",
          color: "#d64b8a",
          primaryKeyColumnKey: "Monster Id",
          fields: monsterObjectPreview.columns.map((column) => ({
            columnKey: column.key,
            displayName: column.key,
            type: column.type,
            ...(column.key === "Monster Id" ? { primaryKey: true } : {})
          }))
        }
      },
      {
        id: hauntedHouseObjectOutputId,
        sourceNodeId: embeddingsNodeId,
        targetName: "Haunted House",
        createdAt: BUILT_IN_PROJECT_CREATED_AT,
        preview: hauntedHouseObjectPreview,
        ontologyOutput: {
          objectTypeName: "Haunted House",
          objectTypePluralName: "Haunted Houses",
          objectTypeId: "bdb3dd9c-302c-4290-8789-b565e9b6190c",
          icon: "office",
          color: "#d64b8a",
          primaryKeyColumnKey: "House Id",
          fields: hauntedHouseObjectPreview.columns.map((column) => ({
            columnKey: column.key,
            displayName: column.key,
            type: column.type,
            ...(column.key === "House Id" ? { primaryKey: true } : {})
          }))
        }
      }
    ]
  };
}

function notepadText(text: string): { type: "text"; text: string } {
  return { type: "text", text };
}

function notepadParagraph(nodeId: string, text: string): Record<string, unknown> {
  return { type: "paragraph", attrs: { nodeId }, content: [notepadText(text)] };
}

function notepadHeading(nodeId: string, level: 1 | 2 | 3, text: string): Record<string, unknown> {
  return { type: "heading", attrs: { nodeId, level }, content: [notepadText(text)] };
}

function notepadBulletList(nodeId: string, items: string[]): Record<string, unknown> {
  return {
    type: "bulletList",
    attrs: { nodeId },
    content: items.map((text, index) => ({
      type: "listItem",
      attrs: { nodeId: `${nodeId}-item-${index + 1}` },
      content: [notepadParagraph(`${nodeId}-paragraph-${index + 1}`, text)]
    }))
  };
}

function officialDemoSchoolPolicyNotepadContent(): Record<string, unknown> {
  return {
    kind: NOTEPAD_DOCUMENT_CONTENT_KIND,
    version: NOTEPAD_DOCUMENT_CONTENT_VERSION,
    editorSchemaVersion: NOTEPAD_EDITOR_SCHEMA_VERSION,
    collaborationProtocolVersion: NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
    pageSetup: {
      pageSize: "A4",
      orientation: "portrait",
      marginTopMm: 20,
      marginRightMm: 20,
      marginBottomMm: 20,
      marginLeftMm: 20
    },
    document: {
      type: "doc",
      content: [
        notepadHeading("heading-school-policy-kb", 1, "国际学校政策知识库"),
        notepadParagraph("paragraph-scope", "面向招生、学生支持、教师和家长沟通场景，统一回答校历、出勤、健康安全、语言支持、学术诚信和升学相关政策问题。"),
        notepadHeading("heading-attendance", 2, "出勤与请假"),
        notepadBulletList("list-attendance", [
          "学生因病缺勤时，监护人应在当日 09:00 前通过家校系统提交说明。连续缺勤三天以上需要补充医疗证明。",
          "计划性请假应至少提前五个工作日提交，班主任和年级主任共同确认学习补偿安排。",
          "考试、校外学习和签证相关请假必须由年级主任升级审核，助手回答时需要提示人工确认。"
        ]),
        notepadHeading("heading-eal", 2, "EAL 与学习支持"),
        notepadBulletList("list-eal", [
          "新生入学后两周内完成英语水平筛查，EAL 支持计划由 EAL 教师、班主任和家长共同确认。",
          "教学材料可按词汇预教、句型脚手架、双语词表和视觉提示进行分层，但不得降低课程目标。",
          "涉及诊断、心理健康或特殊教育判断时，助手只能提供流程说明，不能替代专业评估。"
        ]),
        notepadHeading("heading-integrity", 2, "学术诚信与 AI 使用"),
        notepadBulletList("list-integrity", [
          "学生可以使用 AI 进行头脑风暴、语法检查和学习计划整理，但必须在作业中声明使用范围。",
          "禁止提交由 AI 直接生成且未经学生实质性改写、论证或引用标注的作品。",
          "疑似违规案例应进入教师初审、学生说明、学术主任复核的流程，所有结论需保留证据链。"
        ])
      ]
    }
  };
}

export function officialDemoProjectResourceRecords(): PlatformProjectResourceRecord[] {
  const files = officialDemoProjectDocumentFileRecords();
  const hauntologyFile = officialDemoHauntologyHousesFileRecord();
  const hauntologyMonstersFile = officialDemoHauntologyMonstersFileRecord();
  return [
    {
      resourceId: OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID,
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      name: OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_NAME,
      kind: "file",
      resourceType: "upload-files",
      status: "active",
      icon: "document",
      createdAt: BUILT_IN_PROJECT_CREATED_AT,
      createdBy: BUILT_IN_PROJECT_ACTOR,
      updatedAt: BUILT_IN_PROJECT_CREATED_AT,
      updatedBy: BUILT_IN_PROJECT_ACTOR,
      tags: ["official", "demo", "workshop", "pdf"],
      section: "datasetPreview",
      fileCount: files.length,
      fileNames: files.map((file) => file.fileName),
      files,
      metadata: {
        source: OFFICIAL_DEMO_PROJECT_ID,
        datasetId: OFFICIAL_DEMO_PROJECT_ID,
        indexId: "workshop-document-search",
        documentSourceIds: OFFICIAL_DEMO_WORKSHOP_DOCUMENT_FILES.map((file) => file.sourceId)
      }
    },
    {
      resourceId: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID,
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      name: OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_NAME,
      kind: "file",
      resourceType: "upload-files",
      status: "active",
      icon: "panel-table",
      createdAt: BUILT_IN_PROJECT_CREATED_AT,
      createdBy: BUILT_IN_PROJECT_ACTOR,
      updatedAt: BUILT_IN_PROJECT_CREATED_AT,
      updatedBy: BUILT_IN_PROJECT_ACTOR,
      tags: ["official", "demo", "halloween", "dataset"],
      section: "datasetPreview",
      fileCount: 1,
      fileNames: [hauntologyFile.fileName],
      files: [hauntologyFile],
      metadata: {
        source: OFFICIAL_DEMO_PROJECT_ID,
        datasetId: OFFICIAL_DEMO_PROJECT_ID,
        tableName: "hauntology_houses",
        rowCount: 5,
        columns: ["house_id", "name", "location", "vibe", "scare_aura", "capacity", "lat", "lng", "description"]
      }
    },
    {
      resourceId: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID,
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      name: OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_NAME,
      kind: "file",
      resourceType: "upload-files",
      status: "active",
      icon: "panel-table",
      createdAt: BUILT_IN_PROJECT_CREATED_AT,
      createdBy: BUILT_IN_PROJECT_ACTOR,
      updatedAt: BUILT_IN_PROJECT_CREATED_AT,
      updatedBy: BUILT_IN_PROJECT_ACTOR,
      tags: ["official", "demo", "halloween", "dataset"],
      section: "datasetPreview",
      fileCount: 1,
      fileNames: [hauntologyMonstersFile.fileName],
      files: [hauntologyMonstersFile],
      metadata: {
        source: OFFICIAL_DEMO_PROJECT_ID,
        datasetId: OFFICIAL_DEMO_PROJECT_ID,
        tableName: "hauntology_monsters_attributes",
        rowCount: 9,
        columns: ["monster_id", "monster_name", "monster_type", "scare_level", "mobility", "preferred_vibe", "notes", "profile_text"]
      }
    },
    {
      resourceId: OFFICIAL_DEMO_SCHOOL_POLICY_NOTEPAD_RESOURCE_ID,
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      name: OFFICIAL_DEMO_SCHOOL_POLICY_NOTEPAD_RESOURCE_NAME,
      kind: "file",
      resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE,
      status: "active",
      icon: "document",
      createdAt: BUILT_IN_PROJECT_CREATED_AT,
      createdBy: BUILT_IN_PROJECT_ACTOR,
      updatedAt: "2026-07-03T00:00:00.000Z",
      updatedBy: BUILT_IN_PROJECT_ACTOR,
      tags: ["official", "demo", "international-school", "policy", "notepad", "aip-assist"],
      section: "notepad",
      metadata: {
        source: "notepad",
        title: OFFICIAL_DEMO_SCHOOL_POLICY_NOTEPAD_RESOURCE_NAME,
        projectName: OFFICIAL_DEMO_PROJECT.projectName,
        owner: "Platform Admin",
        updatedAt: "2026年7月3日",
        notepadStatus: "published",
        aipAssist: true,
        documentationTitle: OFFICIAL_DEMO_SCHOOL_POLICY_NOTEPAD_RESOURCE_NAME,
        description: "国际学校政策问答、EAL 支持和学术诚信场景的可信知识源。",
        content: officialDemoSchoolPolicyNotepadContent()
      }
    },
    {
      resourceId: OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_ID,
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      name: OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_NAME,
      kind: "workspace",
      resourceType: DATA_PIPELINE_RESOURCE_TYPE,
      status: "draft",
      icon: "flow-linear",
      createdAt: BUILT_IN_PROJECT_CREATED_AT,
      createdBy: BUILT_IN_PROJECT_ACTOR,
      updatedAt: BUILT_IN_PROJECT_CREATED_AT,
      updatedBy: BUILT_IN_PROJECT_ACTOR,
      tags: ["official", "demo", "halloween", "pipeline"],
      section: "pipeline",
      metadata: {
        source: OFFICIAL_DEMO_PROJECT_ID,
        createMode: "pipeline-create-dialog",
        pipelineType: "batch",
        batchCompute: "standard",
        sourceResourceIds: [
          OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID,
          OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID
        ],
        [PIPELINE_WORKSPACE_METADATA_KEY]: officialDemoHauntedHousePipelineWorkspace()
      }
    },
    {
      resourceId: OFFICIAL_DEMO_HALLOWEEN_RAG_LOGIC_RESOURCE_ID,
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      name: OFFICIAL_DEMO_HALLOWEEN_RAG_LOGIC_RESOURCE_NAME,
      kind: "workspace",
      resourceType: "runtime-logic",
      status: "draft",
      icon: "flows",
      createdAt: BUILT_IN_PROJECT_CREATED_AT,
      createdBy: BUILT_IN_PROJECT_ACTOR,
      updatedAt: BUILT_IN_PROJECT_CREATED_AT,
      updatedBy: BUILT_IN_PROJECT_ACTOR,
      tags: ["official", "demo", "halloween", "logic", "rag"],
      section: "logic",
      metadata: {
        source: OFFICIAL_DEMO_PROJECT_ID,
        artifactType: "logic",
        functionId: "logic.findBestHauntedHouseForMonster",
        objectTypeIds: [
          "b19ea211-5a73-4733-b02a-106a35e00b33",
          "bdb3dd9c-302c-4290-8789-b565e9b6190c"
        ]
      }
    },
    {
      resourceId: OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID,
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      name: OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_NAME,
      kind: "workspace",
      resourceType: "runtime-logic",
      status: "draft",
      icon: "flows",
      createdAt: BUILT_IN_PROJECT_CREATED_AT,
      createdBy: BUILT_IN_PROJECT_ACTOR,
      updatedAt: BUILT_IN_PROJECT_CREATED_AT,
      updatedBy: BUILT_IN_PROJECT_ACTOR,
      tags: ["official", "demo", "logic", "object-action"],
      section: "logic",
      metadata: {
        source: OFFICIAL_DEMO_PROJECT_ID,
        artifactType: "logic",
        functionId: "logic.createFlightTrainingIncidentReportWithAip",
        objectTypeIds: ["FlightTrainingIncidentReport"]
      }
    },
    {
      resourceId: OFFICIAL_DEMO_SCHOOL_POLICY_LOGIC_RESOURCE_ID,
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      name: OFFICIAL_DEMO_SCHOOL_POLICY_LOGIC_RESOURCE_NAME,
      kind: "workspace",
      resourceType: "runtime-logic",
      status: "draft",
      icon: "flows",
      createdAt: BUILT_IN_PROJECT_CREATED_AT,
      createdBy: BUILT_IN_PROJECT_ACTOR,
      updatedAt: "2026-07-03T00:00:00.000Z",
      updatedBy: BUILT_IN_PROJECT_ACTOR,
      tags: ["official", "demo", "international-school", "policy", "logic", "agent-tool"],
      section: "logic",
      metadata: {
        source: OFFICIAL_DEMO_PROJECT_ID,
        artifactType: "logic",
        functionId: "logic.answerInternationalSchoolPolicyQuestion",
        sourceResourceIds: [OFFICIAL_DEMO_SCHOOL_POLICY_NOTEPAD_RESOURCE_ID],
        objectTypeIds: ["SchoolPolicy"]
      }
    },
    {
      resourceId: OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_RESOURCE_ID,
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      name: OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_RESOURCE_NAME,
      kind: "link",
      resourceType: WORKSHOP_RESOURCE_TYPE,
      status: "active",
      icon: "application",
      createdAt: BUILT_IN_PROJECT_CREATED_AT,
      createdBy: BUILT_IN_PROJECT_ACTOR,
      updatedAt: BUILT_IN_PROJECT_CREATED_AT,
      updatedBy: BUILT_IN_PROJECT_ACTOR,
      tags: ["official", "demo", "workshop", "rag"],
      section: "workshop",
      metadata: {
        artifactType: "workshop",
        appId: OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_APP_ID,
        draftId: OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT_ID,
        resourceType: WORKSHOP_RESOURCE_TYPE,
        source: OFFICIAL_DEMO_PROJECT_ID
      }
    }
  ];
}
export function officialDemoResourceFileRecordsForResource(
  projectId: string,
  resourceId: string
): PlatformProjectResourceFileRecord[] | undefined {
  if (projectId !== OFFICIAL_DEMO_PROJECT_ID) return undefined;
  if (resourceId === OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID) return officialDemoProjectDocumentFileRecords();
  if (resourceId === OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID) return [officialDemoHauntologyHousesFileRecord()];
  if (resourceId === OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID) return [officialDemoHauntologyMonstersFileRecord()];
  return undefined;
}

export function officialDemoResourceFileMetadata(
  projectId: string,
  resourceId: string,
  fileId: string
): PlatformProjectResourceFileRecord | null | undefined {
  const files = officialDemoResourceFileRecordsForResource(projectId, resourceId);
  if (!files) return undefined;
  return files.find((file) => file.fileId === fileId) ?? null;
}

function officialDemoDocumentAssetPath(appRoot: string, fileName: string): string {
  return join(appRoot, "apps", "foundry-web", "public", "assets", "demo-documents", fileName);
}

export async function readOfficialDemoResourceFileContent(
  appRoot: string,
  projectId: string,
  resourceId: string,
  fileId: string
): Promise<PlatformProjectResourceFileContentResponse | null | undefined> {
  if (projectId !== OFFICIAL_DEMO_PROJECT_ID) return undefined;
  if (resourceId === OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID) {
    const file = officialDemoProjectDocumentFileRecords().find((candidate) => candidate.fileId === fileId);
    if (!file) return null;
    return { file, content: await readFileAsync(officialDemoDocumentAssetPath(appRoot, file.fileName)) };
  }
  if (resourceId === OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID) {
    const file = officialDemoHauntologyHousesFileRecord();
    if (file.fileId !== fileId) return null;
    return { file, content: await readFileAsync(officialDemoDatasetAssetPath(file.fileName)) };
  }
  if (resourceId === OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID) {
    const file = officialDemoHauntologyMonstersFileRecord();
    if (file.fileId !== fileId) return null;
    return { file, content: await readFileAsync(officialDemoDatasetAssetPath(file.fileName)) };
  }
  return undefined;
}

export function isOfficialDemoBuiltInFileResource(projectId: string, resourceId: string): boolean {
  return projectId === OFFICIAL_DEMO_PROJECT_ID && (
    resourceId === OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID ||
    resourceId === OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID ||
    resourceId === OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID
  );
}
