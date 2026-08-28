import type {
  DataConnectionSecurityMarkings,
  DataConnectionSnapshotActionability,
  DataConnectionSource,
  DataConnectionStatus,
  DataConnectionSync
} from "./data_connection.js";
import type { ModelStudioSchemaField } from "./models.js";
import type { ControlPanelApprovalRecord } from "./control_panel.js";
import type { CalculationExpression } from "./calculation.js";
import type { PipelinePythonFunctionUdfTransform } from "./pipeline_python_function_udf.js";
export type {
  PipelinePythonFunctionUdf,
  PipelinePythonFunctionUdfInputBinding,
  PipelinePythonFunctionUdfParameter,
  PipelinePythonFunctionUdfPreview,
  PipelinePythonFunctionUdfTransform
} from "./pipeline_python_function_udf.js";
export { DATA_PIPELINE_RESOURCE_TYPE } from "./pipeline_resource.js";
export type { PipelineResourceType } from "./pipeline_resource.js";
import type { PipelineResourceType } from "./pipeline_resource.js";

export type PipelinePreviewNodeKind = "source" | "sync" | "output" | "join" | "union" | "trainedModel" | "pythonFunction";

export interface PipelinePreviewColumn {
  key: string;
  label: string;
  type: string;
  origin?: string;
  sourceId?: string;
  sourceField?: string;
  ontologyDataSourceId?: string;
}

export interface PipelineModelResourceBinding {
  projectId: string;
  resourceId: string;
  resourceType: "model";
  resourceName?: string;
}

export interface PipelineDatasetReference {
  datasetId: string;
  fileId?: string;
  fileName?: string;
  fileSha256?: string;
  name?: string;
  path?: string;
  sourceId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  schema?: ModelStudioSchemaField[];
}

export interface PipelineTrainedModelReference {
  modelId: string;
  modelName: string;
  modelVersionId: string;
  modelResource?: PipelineModelResourceBinding;
  artifactUri?: string;
  adapterKind?: "python" | "onnx" | "sklearn";
  inputSchema?: ModelStudioSchemaField[];
  outputSchema?: ModelStudioSchemaField[];
}

export interface PipelineTrainedModelPreviewRequest {
  sourceId: string;
  model: PipelineTrainedModelReference;
  inputDatasetName?: string;
  outputDatasetName?: string;
}

export interface PipelinePythonFunctionUdfPreviewRequest {
  input: PipelineJoinPreviewInputRequest;
  transform: PipelinePythonFunctionUdfTransform;
}

export interface PipelineJoinPreviewInputRequest {
  nodeKind: Exclude<PipelinePreviewNodeKind, "pythonFunction">;
  sourceId?: string;
  syncId?: string;
  target?: string;
  join?: PipelineJoinPreviewRequest;
  union?: PipelineUnionPreviewRequest;
  trainedModel?: PipelineTrainedModelPreviewRequest;
}

export interface PipelineJoinPreviewRequest {
  leftSourceId: string;
  rightSourceId: string;
  leftInput?: PipelineJoinPreviewInputRequest;
  rightInput?: PipelineJoinPreviewInputRequest;
  joinType?: "inner" | "left" | "right" | "full" | "knn";
  leftKey?: string;
  rightKey?: string;
  neighborCount?: number;
  distanceOutputColumnKey?: string;
}

export interface PipelineUnionPreviewRequest {
  inputs: PipelineJoinPreviewInputRequest[];
}

export const PIPELINE_UNION_MAX_INPUTS = 32;

export interface PipelinePreviewRequest {
  nodeKind: PipelinePreviewNodeKind;
  sourceId?: string;
  syncId?: string;
  target?: string;
  fieldNames?: string[];
  limit?: number;
  samplingStrategy?: PipelineSamplingStrategy;
  syncReadMode?: PipelineSyncReadMode;
  join?: PipelineJoinPreviewRequest;
  union?: PipelineUnionPreviewRequest;
  trainedModel?: PipelineTrainedModelPreviewRequest;
  pythonFunction?: PipelinePythonFunctionUdfPreviewRequest;
}

/** Official Pipeline Builder preview-table ceiling before explicit input sampling. */
export const PIPELINE_PREVIEW_DEFAULT_ROW_LIMIT = 500;

export interface PipelinePreviewInputSide {
  sourceId: string;
  columns: PipelinePreviewColumn[];
}

export interface PipelinePreviewResponse {
  ok: boolean;
  kind: "pipeline_preview";
  generatedAt: string;
  nodeKind: PipelinePreviewNodeKind;
  title: string;
  datasetName: string;
  columns: PipelinePreviewColumn[];
  rows: string[][];
  rowCount: number;
  masked: boolean;
  inputs?: {
    left?: PipelinePreviewInputSide;
    right?: PipelinePreviewInputSide;
    union?: PipelinePreviewInputSide[];
  };
  provenance: {
    provider: "data_connection_preview" | "derived_join_preview" | "derived_union_preview" | "model_studio_inference_preview" | "python_function_udf_preview" | "registry_projection";
    actionable: boolean;
    actionability: DataConnectionSnapshotActionability;
    sourceIds: string[];
    syncIds: string[];
    security: DataConnectionSecurityMarkings;
    diagnostics: string[];
  };
}

export interface PipelineGraphJoinTransform {
  id: string;
  label: string;
  leftNodeId: string;
  rightNodeId: string;
  joinType: "inner" | "left" | "right" | "full" | "knn";
  leftKey: string;
  rightKey: string;
  rightPrefix?: string;
  rightSelectedColumnKeys?: string[];
  neighborCount?: number;
  distanceOutputColumnKey?: string;
  x: number;
  y: number;
}

export interface PipelineGraphJoinDraft {
  id?: string;
  label?: string;
  leftNodeId: string;
  rightNodeId: string;
  joinType: "inner" | "left" | "right" | "full" | "knn";
  leftKey: string;
  rightKey: string;
  rightPrefix?: string;
  rightSelectedColumnKeys?: string[];
  neighborCount?: number;
  distanceOutputColumnKey?: string;
  x?: number;
  y?: number;
}

export interface PipelineGraphUnionTransform {
  id: string;
  label: string;
  inputNodeIds: string[];
  x: number;
  y: number;
}

export interface PipelineGraphUnionDraft {
  id?: string;
  label?: string;
  inputNodeIds: string[];
  x?: number;
  y?: number;
}

export interface PipelineGraphTrainedModelTransform {
  id: string;
  label: string;
  sourceNodeId: string;
  sourceId?: string;
  model: PipelineTrainedModelReference;
  inputDatasetName?: string;
  outputDatasetName?: string;
  x: number;
  y: number;
}

export interface PipelineGraphTrainedModelDraft {
  id?: string;
  label?: string;
  sourceNodeId: string;
  model: PipelineTrainedModelReference;
  inputDatasetName?: string;
  outputDatasetName?: string;
  x?: number;
  y?: number;
}

export interface PipelineGraphRequest {
  query?: string;
  joins?: PipelineGraphJoinDraft[];
  unions?: PipelineGraphUnionDraft[];
  trainedModels?: PipelineGraphTrainedModelDraft[];
  dataConnectionInputs?: PipelineDataConnectionInputBinding[];
  limit?: number;
}

export interface PipelineGraphOutputPayload {
  target: string;
  syncs: DataConnectionSync[];
  ontologyOutput?: PipelineOntologyOutputDefinition;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  resourceId?: string;
  resourceType?: string;
  mirrorIds?: string[];
  activeRowCount?: number;
  latestUpdatedAt?: string;
}

export type PipelineGraphNodePayload =
  | DataConnectionSource
  | DataConnectionSync
  | PipelineGraphOutputPayload
  | { join: PipelineGraphJoinTransform }
  | { union: PipelineGraphUnionTransform }
  | { trainedModel: PipelineGraphTrainedModelTransform };

export interface PipelineGraphOperationalState {
  kind:
    | "catalog_template"
    | "configured_source"
    | "runnable_sync"
    | "configuration_required"
    | "stale"
    | "blocked"
    | "materialized_output"
    | "declared_output";
  runnable: boolean;
  configured?: boolean;
  blockers: string[];
  lastCheckedAt?: string;
  lastRunAt?: string;
  latestMaterializedAt?: string;
  activeRowCount?: number;
}

export interface PipelineGraphNode {
  id: string;
  kind: PipelinePreviewNodeKind;
  label: string;
  subtitle: string;
  status: DataConnectionStatus;
  x: number;
  y: number;
  sourceId?: string;
  syncId?: string;
  target?: string;
  payload: PipelineGraphNodePayload;
  operationalState?: PipelineGraphOperationalState;
  previewRequest?: PipelinePreviewRequest;
  provenance: {
    sourceContract: string;
    confidence: "declared" | "derived" | "fallback";
  };
}

export interface PipelineGraphEdge {
  id: string;
  from: string;
  to: string;
  status: DataConnectionStatus;
  relationType: "source_syncs_to_output" | "sync_materializes_output" | "transform_reads_input" | "model_scores_input";
  provenance: {
    sourceContract: string;
    confidence: "declared" | "derived" | "fallback";
  };
}

export interface PipelineGraphResponse {
  ok: true;
  kind: "pipeline_graph";
  generatedAt: string;
  query?: string;
  nodes: PipelineGraphNode[];
  edges: PipelineGraphEdge[];
  outputs: PipelineGraphOutputPayload[];
  summary: {
    sources: number;
    syncs: number;
    outputs: number;
    joins: number;
    unions?: number;
    trainedModels: number;
  };
  provenance: {
    providers: string[];
    diagnostics: string[];
  };
}

export interface PipelineProjectBinding {
  projectId: string;
  resourceId: string;
  resourceType: PipelineResourceType;
  resourceName?: string;
}

export type PipelineWelcomeActionId = "foundryData" | "importToFoundry" | "uploadLocal" | "imageTable" | "manualEntry";
export type PipelinePreviewTab = "selection" | "preview" | "join" | "transformations" | "suggestions";
export type PipelineOutputsPanelMode = "outputs" | "outputConfig" | "mediaSet" | "virtualTable" | "linkType" | "timeSeriesSync" | "geotemporalSeriesSync" | "deploy" | "jobGroup" | "parameters" | "customFunctions";
export type PipelineLocalDeploymentStatus = "idle" | "running" | "succeeded" | "dirty";
export type PipelineSyncReadMode = "snapshot" | "incremental";
export type PipelineSamplingStrategy = "none" | "firstRows" | "profiledRows" | `percentage:${number}`;
export const pipelineNodeViewColors = ["blue", "green", "orange", "purple", "gray"] as const;
export type PipelineNodeViewColor = typeof pipelineNodeViewColors[number];
export interface PipelineColorGroupDefinition {
  color: PipelineNodeViewColor;
  name: string;
}
export type PipelineTransformCastType = "String" | "Integer" | "Long" | "Double" | "Boolean" | "Date" | "Timestamp";

export type PipelineParameterKind =
  | "constant"
  | "regex"
  | "struct_locator"
  | "column"
  | "expression";

interface PipelineParameterDefinitionBase {
  id: string;
  name: string;
  description?: string;
}

export type PipelineParameterDefinition =
  | (PipelineParameterDefinitionBase & {
      kind: "constant";
      valueType: PipelineTransformCastType;
      value?: string | number | boolean;
    })
  | (PipelineParameterDefinitionBase & {
      kind: Exclude<PipelineParameterKind, "constant">;
      value?: string;
    });

export type PipelineTransformExpressionValue =
  | { kind: "column"; columnKey: string }
  | { kind: "literal"; value: string }
  | { kind: "parameter"; parameterId: string }
  | { kind: "argument"; argumentId: string };

export interface PipelineCustomFunctionArgument {
  id: string;
  name: string;
  valueType: PipelineTransformCastType;
  bindingMode?: "expression" | "column";
  description?: string;
}

interface PipelineCustomFunctionDefinitionBase {
  id: string;
  name: string;
  description?: string;
  arguments: PipelineCustomFunctionArgument[];
}

export type PipelineCustomFunctionDefinition =
  | (PipelineCustomFunctionDefinitionBase & {
      kind: "expression";
      definition: {
        language: "calculation";
        source: string;
        expression: CalculationExpression;
      };
    })
  | (PipelineCustomFunctionDefinitionBase & {
      kind: "transform";
      steps: PipelineTransformStep[];
    });

export interface PipelineNodePosition {
  x: number;
  y: number;
}

export interface PipelineCanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface PipelineNodeViewState {
  color?: PipelineNodeViewColor;
  hidden?: boolean;
}

export interface PipelineNodeFolder {
  id: string;
  name: string;
  parentId?: string;
  nodeIds: string[];
  hidden?: boolean;
}

export interface PipelineWorkspaceLayout {
  pipelineStarted?: boolean;
  pipelineStartMode?: PipelineWelcomeActionId;
  previewCollapsed?: boolean;
  outputsCollapsed?: boolean;
  nodePositions?: Record<string, PipelineNodePosition>;
  viewport?: PipelineCanvasViewport;
  activeNodeId?: string;
  previewTab?: PipelinePreviewTab;
  outputsPanelMode?: PipelineOutputsPanelMode;
  outputFolderSelected?: boolean;
  localDeploymentStatus?: PipelineLocalDeploymentStatus;
  coachVisible?: boolean;
  syncReadModes?: Record<string, PipelineSyncReadMode>;
  samplingStrategies?: Record<string, PipelineSamplingStrategy>;
  nodeViewStates?: Record<string, PipelineNodeViewState>;
  nodeFolders?: PipelineNodeFolder[];
  colorGroups?: PipelineColorGroupDefinition[];
  collapsedColorGroups?: PipelineNodeViewColor[];
}

export interface PipelineTransformStep {
  id: string;
  kind: "trimWhitespace" | "cast" | "constructOntologyGeoPoint" | "filterRows" | "flattenStruct" | "concatenateStrings" | "multiplyNumbers" | "aggregate" | "dropColumns" | "selectColumns" | "applyToMultipleColumns" | "explodeArray" | "splitString" | "transformArrayElement" | "arrayElementsToColumns" | "extractJsonRows" | "extractTextFromImage" | "imageToEmbeddings" | "batchInference" | "customFunction";
  columnKey: string;
  latitudeColumnKey?: string;
  longitudeColumnKey?: string;
  castType?: PipelineTransformCastType;
  castFormats?: string[];
  timeZone?: string;
  operator?: "equals" | "notEquals" | "contains" | "startsWith" | "endsWith" | "regexFind" | "regexMatch" | "isNull" | "isNotNull";
  value?: string;
  filterMode?: "keep" | "remove";
  conditionMode?: "all" | "any";
  expressionFunction?: "parseJsonString";
  jsonInputColumnKey?: string;
  sampleJson?: string;
  sourceJsonText?: string;
  sourceFileName?: string;
  jsonSchema?: string;
  maxDepth?: number;
  columnPrefix?: string;
  separator?: string;
  sourceColumnKeys?: string[];
  expressionValues?: PipelineTransformExpressionValue[];
  customFunctionId?: string;
  customFunctionArguments?: Record<string, PipelineTransformExpressionValue>;
  outputColumnKey?: string;
  groupColumnKeys?: string[];
  aggregateColumnKey?: string;
  aggregateFunction?: "sum" | "count" | "average";
  dropColumnKeys?: string[];
  multiColumnKeys?: string[];
  multiColumnFunction?: "cast";
  multiColumnCastType?: PipelineTransformCastType;
  multiColumnRegexPattern?: string;
  multiColumnRegexReplacement?: string;
  keepUnmatchedColumns?: boolean;
  keepEmptyArrays?: boolean;
  splitPattern?: string;
  splitLimit?: number;
  arrayElementFunction?: "regexReplace";
  arrayElementPattern?: string;
  arrayElementReplacement?: string;
  arrayElementOutputColumnKeys?: string[];
  allowJsonMultiline?: boolean;
  modelId?: string;
  modelName?: string;
  modelVersionId?: string;
  modelResource?: PipelineModelResourceBinding;
  modelArtifactUri?: string;
  modelInputSchema?: ModelStudioSchemaField[];
  modelOutputSchema?: ModelStudioSchemaField[];
  inputDatasetName?: string;
  inputDataset?: PipelineDatasetReference;
  outputDatasetName?: string;
  missingParameterIds?: string[];
  mediaMimeType?: string;
  mediaSizeBytes?: number;
  outputMode?: "simple" | "withErrors";
  ocrMethod?: "imageOcr" | "layoutAware";
  imageTextOutputFormat?: "text" | "textAndTables" | "fullExtract";
  ocrBlocks?: Array<Record<string, unknown>>;
  flattenFields?: Array<{
    key: string;
    type: string;
  }>;
  conditions?: Array<{
    columnKey: string;
    operator: "equals" | "notEquals" | "contains" | "startsWith" | "endsWith" | "regexFind" | "regexMatch" | "isNull" | "isNotNull";
    value?: string;
    treatEmptyAsNull?: boolean;
    customFunctionId?: string;
    customFunctionArguments?: Record<string, PipelineTransformExpressionValue>;
  }>;
}

export interface PipelineLocalFilePreview {
  kind: "tabular" | "unstructured";
  fileName: string;
  mimeType?: string;
  sizeBytes: number;
  columns: PipelinePreviewColumn[];
  rows: string[][];
  rowCount: number;
  datasetName: string;
  recordPath?: string;
  datasetReference?: PipelineDatasetReference;
  contentText?: string;
  ocrBlocks?: Array<Record<string, unknown>>;
}

export interface PipelineLocalUploadRecord {
  resourceId: string;
  resourceName: string;
  uploadedAt: string;
  sourceDataset?: PipelineDatasetReference;
  files: PipelineLocalFilePreview[];
}

export type PipelineCheckpointStrategy = "shortTermDisk" | "memory" | "outputData";

export interface PipelineCheckpointDefinition {
  strategy: PipelineCheckpointStrategy;
}

export interface PipelineLocalTransformRecord {
  id: string;
  sourceNodeId: string;
  label: string;
  createdAt: string;
  steps: PipelineTransformStep[];
  preview: PipelineLocalFilePreview;
  parameterDigest?: string;
  customFunctionDigest?: string;
  checkpoint?: PipelineCheckpointDefinition;
}

export interface PipelineOntologyOutputDefinition {
  objectTypeName: string;
  objectTypePluralName?: string;
  objectTypeId?: string;
  icon?: string;
  color?: string;
  primaryKeyColumnKey?: string;
  /** Explicit opt-in for governed Action writes against the materialized Dataset. */ manualEditsAllowed?: boolean;
  /** Mutable is required for update/delete Actions; append-only supports create Actions only. */ writeMode?: "mutable" | "append_only_governed";
  fields?: Array<{
    columnKey: string;
    /** Optional target Ontology property id when the output column uses a portable canonical name. */
    propertyId?: string;
    displayName: string;
    type: string;
    primaryKey?: boolean; required?: boolean;
  }>;
}

export interface PipelineOntologyOutputPublication {
  objectTypeId: string;
  datasourceId: string;
  status: "branchPreview" | "published";
  contractDigest: string;
  draftId?: string;
  publishedVersion?: string;
}

export interface PipelineOntologyLinkSideDefinition {
  displayName: string;
  pluralDisplayName?: string;
  apiName: string;
}

export interface PipelineOntologyLinkOutputBaseDefinition {
  id: string;
  label: string;
  fromOutputId: string;
  toOutputId: string;
  fromSide: PipelineOntologyLinkSideDefinition;
  toSide: PipelineOntologyLinkSideDefinition;
}

export interface PipelineOntologyForeignKeyLinkOutputDefinition extends PipelineOntologyLinkOutputBaseDefinition {
  joinMethod: "foreign_key";
  cardinality: "one_to_one" | "many_to_one";
  sourcePropertyColumnKey: string;
  targetPropertyColumnKey: string;
  unresolvedTargetPolicy?: "reject" | "omit";
}

export interface PipelineOntologyDatasetLinkOutputDefinition extends PipelineOntologyLinkOutputBaseDefinition {
  joinMethod: "dataset";
  cardinality: "many_to_many";
  backingOutputId: string;
  fromColumnKey: string;
  toColumnKey: string;
  fromPropertyColumnKey: string;
  toPropertyColumnKey: string;
}

export type PipelineOntologyLinkOutputDefinition =
  | PipelineOntologyForeignKeyLinkOutputDefinition
  | PipelineOntologyDatasetLinkOutputDefinition;

export interface PipelineOntologyLinkOutputPublication {
  linkTypeId: string;
  fromObjectTypeId: string;
  toObjectTypeId: string;
  status: "branchPreview" | "published";
  contractDigest: string;
  draftId?: string;
  publishedVersion?: string;
}

export interface PipelineTimeSeriesSyncOutputDefinition {
  syncId: string;
  title: string;
  sourceOutputId: string;
  seriesIdColumnKey: string;
  timestampColumnKey: string;
  valueColumnKey: string;
  ingestionTimeColumnKey?: string;
  timestampUnit?: "seconds" | "milliseconds" | "microseconds" | "nanoseconds";
  optimizedBuild?: boolean;
  scheduleOnDatasetUpdate?: boolean;
}

export interface PipelineTimeSeriesSyncOutputPublication {
  syncId: string;
  datasetResourceId: string;
  status: "branchPreview" | "built";
  contractDigest: string;
  seriesCount: number;
  pointCount: number;
  builtAt?: string;
}

export interface PipelineGeotemporalSeriesSyncOutputDefinition {
  syncId: string;
  title: string;
  sourceOutputId: string;
  seriesIdColumnKey: string;
  timestampColumnKey: string;
  positionColumnKey: string;
  altitudeColumnKey?: string;
  timestampUnit?: "seconds" | "milliseconds" | "microseconds" | "nanoseconds";
  livePropertyColumnKeys?: string[];
  staticPropertyColumnKeys?: string[];
  ttlSeconds?: number;
  observationType?: string;
  sourceSystem?: string;
  namespace?: string;
}

export interface PipelineGeotemporalSeriesSyncOutputPublication {
  syncId: string;
  datasetResourceId: string;
  mapLayerResourceId: string;
  status: "branchPreview" | "built";
  contractDigest: string;
  seriesCount: number;
  pointCount: number;
  rejectedPointCount: number;
  builtAt?: string;
}

export type PipelineMediaSetMediaType = "document" | "image" | "audio" | "video" | "multimodal";

export interface PipelineMediaSetOutputDefinition {
  mediaSetId: string;
  title: string;
  mediaType: PipelineMediaSetMediaType;
  format: string;
  transactionMode: "transactional";
}

export interface PipelineMediaSetItemArtifact {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  contentBase64: string;
}

export interface PipelineMediaSetOutputPublication {
  mediaSetId: string;
  sourceOutputId: string;
  status: "branchPreview" | "built";
  contractDigest: string;
  itemCount: number;
  transactionId?: string;
  builtAt?: string;
}

export type PipelineVirtualTableLocator =
  | {
      kind: "database_table";
      database: string;
      schema: string;
      table: string;
    }
  | {
      kind: "object_storage";
      path: string;
      format: "avro" | "delta" | "iceberg" | "parquet";
      catalog?: string;
    };

export interface PipelineVirtualTableOutputDefinition {
  virtualTableId: string;
  title: string;
  sourceId: string;
  locator: PipelineVirtualTableLocator;
}

export interface PipelineVirtualTableOutputPublication {
  virtualTableId: string;
  sourceOutputId: string;
  sourceId: string;
  status: "built";
  /** Append-only transactions are inferred from governed incremental build evidence; users do not configure a write mode. */
  transactionType: "SNAPSHOT" | "APPEND";
  contractDigest: string;
  externalLocation: string;
  externalPrefix?: string;
  objectEtag?: string;
  builtAt: string;
}

export interface PipelineLocalOutputRecord {
  id: string;
  sourceNodeId: string;
  targetName: string;
  createdAt: string;
  preview: PipelineLocalFilePreview;
  parameterDigest?: string;
  customFunctionDigest?: string;
  ontologyOutput?: PipelineOntologyOutputDefinition;
  /** Canonical Machinery state-changelog projection computed during each governed build. */
  processLogOutput?: {
    processIdColumnKey: string;
    stateColumnKey: string;
    timestampColumnKey: string;
    isDeletedColumnKey?: string;
    owningRid?: string;
  };
  mediaSetOutput?: PipelineMediaSetOutputDefinition;
  virtualTableOutput?: PipelineVirtualTableOutputDefinition;
  governance?: {
    dataClass: "public" | "governed" | "licensed" | "production" | "synthetic";
    requiredForDeploy?: boolean;
    freshness?: {
      timestampColumnKey: string;
      maxAgeMinutes: number;
    };
    eventReplay?: PipelineEventReplaySourceDeclaration;
    eventReplayRegistration?: PipelineEventReplaySourceRegistration;
    eventReplayRegistrationHistory?: PipelineEventReplaySourceRegistration[];
  };
  materializationProvenance?: {
    provider: "governed_mapping_blueprint";
    sourceIds: string[];
    syncIds: string[];
    snapshotIds: string[];
    activeViewTransactionIds?: string[];
    security: DataConnectionSecurityMarkings;
    diagnostics: string[];
  };
}

export type PipelineDatasetOutputWriteMode =
  | "default"
  | "alwaysAppend"
  | "appendOnlyNewRows"
  | "changelog"
  | "snapshotDifference"
  | "snapshotReplace"
  | "snapshotReplaceAndRemove";

export interface PipelineDatasetOutputSchemaColumn {
  key: string;
  label?: string;
  type: string;
  sourceColumnKey: string;
  required?: boolean;
}

export type PipelineDatasetOutputExpectation =
  | {
      id: string;
      kind: "rowCountMinimum" | "rowCountMaximum";
      threshold: number;
      enabled?: boolean;
    }
  | {
      id: string;
      kind: "columnNonNull" | "columnUnique";
      columnKey: string;
      enabled?: boolean;
    }
  | {
      id: string;
      kind: "primaryKey";
      columnKeys: string[];
      enabled?: boolean;
    };

export interface PipelineDatasetOutputSettings {
  schema?: {
    mode: "inherit" | "configured";
    columns: PipelineDatasetOutputSchemaColumn[];
  };
  expectations?: PipelineDatasetOutputExpectation[];
  writeMode?: {
    mode: PipelineDatasetOutputWriteMode;
    primaryKeyColumnKeys?: string[];
    postFilteringColumnKey?: string;
  };
  writeFormat?: "csv" | "parquet";
  overwriteDataset?: {
    resourceId: string;
    claimId: string;
    status: "requested" | "claimed";
    requestedAt: string;
    expectedUpdatedAt: string;
    claimedAt?: string;
  };
}

export interface PipelineDatasetOutputContractEvidence {
  schemaMode: "inherit" | "configured";
  configuredColumnCount: number;
  droppedColumnCount: number;
  writeMode: PipelineDatasetOutputWriteMode;
  writeFormat?: "csv" | "parquet";
  primaryKeyColumnKeys?: string[];
  postFilteringColumnKey?: string;
  expectationDefinitions?: PipelineDatasetOutputExpectation[];
  writeResult?: {
    transactionType: "SNAPSHOT" | "APPEND";
    previousRowCount: number;
    inputRowCount: number;
    activeRowCount: number;
    writtenRowCount: number;
    duplicateRowCount: number;
    existingKeyRowCount: number;
    removedRowCount: number;
    initialized: boolean;
  };
  expectations: Array<{
    id: string;
    kind: PipelineDatasetOutputExpectation["kind"];
    status: "passed";
    observedValue?: number;
    checkedRowCount?: number;
    columnKeys?: string[];
  }>;
}

export interface PipelineDefaultWriteModeRunEvidence {
  syncId: string;
  runId: string;
  transactionType?: "snapshot" | "append" | "update";
  status: "completed" | "blocked" | "queued";
  finishedAt: string;
  rowCount?: number;
  mirroredEventCount: number;
}

export interface PipelineDefaultWriteModeEvidence {
  previousBuildAt?: string;
  incrementalSyncIds: string[];
  runs: PipelineDefaultWriteModeRunEvidence[];
  appendEligible: boolean;
  deltaMaterialized: boolean;
  reasons: string[];
}

export interface PipelineEventReplaySourceDeclaration {
  mode: "append_events" | "change_log";
  payloadMode: "full_object_state" | "domain_event";
  eventTimeColumnKey: string;
  completenessWatermarkColumnKey: string;
  objectIdentityColumnKeys: string[];
  sequenceColumnKey?: string;
  operationColumnKey?: string;
  allowedUse: "operational_replay" | "analytics_only" | "prohibited";
  sourceContract: {
    version: 1;
    licence: {
      policyId: string;
      grantId: string;
      validFrom: string;
      validityMode?: "fixed_term" | "perpetual";
      validUntil: string;
    };
    retention: {
      policyId: string;
      mode: "append_only" | "compacted_with_replay_guarantee";
      retentionStartColumnKey: string;
      minimumRetentionDays: number;
    };
  };
}

export interface PipelineEventReplaySourceRegistration {
  version: 1;
  projectId: string;
  resourceId: string;
  outputId: string;
  outputCreatedAt: string;
  declarationDigest: string;
  contractDigest: string;
  registeredAt: string;
  registeredBy: string;
  lifecycleAction?: PipelineEventReplaySourceLifecycleAction;
  lifecycleStatus?: "active" | "revoked";
  approvalId?: string;
  approvedAt?: string;
  approvedBy?: string;
  predecessorContractDigest?: string;
}

export type PipelineEventReplaySourceLifecycleAction = "onboard" | "renew" | "supersede" | "revoke";

export interface PipelineEventReplaySourceApprovalRequest {
  action: PipelineEventReplaySourceLifecycleAction;
  outputId: string;
  expectedOutputCreatedAt: string;
  declaration: PipelineEventReplaySourceDeclaration;
  requestedBy?: string;
}

export interface PipelineEventReplaySourceApprovalResponse {
  ok: true;
  kind: "pipeline_event_replay_source_approval";
  generatedAt: string;
  approval: ControlPanelApprovalRecord;
}

export type PipelineEventReplaySourceGovernanceStatus =
  | "active"
  | "expiring"
  | "expired"
  | "revoked"
  | "invalid";

export interface PipelineEventReplaySourceGovernanceItem {
  outputId: string;
  outputName: string;
  status: PipelineEventReplaySourceGovernanceStatus;
  severity: "info" | "warning" | "critical";
  evaluatedAt: string;
  licenceValidUntil: string;
  licenceValidityMode?: "fixed_term" | "perpetual";
  daysUntilExpiry?: number;
  approvalId?: string;
  approvalConsumption: "consumed" | "not_consumed" | "legacy" | "unavailable";
  blockers: string[];
}

export interface PipelineEventReplaySourceGovernanceResponse {
  ok: true;
  kind: "pipeline_event_replay_source_governance";
  generatedAt: string;
  projectBinding: PipelineProjectBinding;
  items: PipelineEventReplaySourceGovernanceItem[];
  summary: {
    total: number;
    active: number;
    expiring: number;
    expired: number;
    revoked: number;
    invalid: number;
    unconsumedApprovals: number;
  };
}

export interface PipelineEventReplaySourceOnboardRequest {
  action?: PipelineEventReplaySourceLifecycleAction;
  approvalId?: string;
  outputId: string;
  expectedOutputCreatedAt: string;
  declaration: PipelineEventReplaySourceDeclaration;
  registeredBy?: string;
}

export interface PipelineMappingBlueprintDraft {
  id: string;
  name: string;
  importedAt: string;
  sourceJson: string;
  inputSourceIds: string[];
  outputNames: string[];
  targetObjectTypeId: string;
  maxObservationAgeMinutes: number;
  status: "prepared" | "materialized";
  materializedAt?: string;
  materializedOutputIds?: string[];
  snapshotIds?: string[];
  activeViewTransactionIds?: string[];
}

export interface PipelineMappingBlueprintMaterializeRequest {
  draftId: string;
  materializedBy?: string;
}

export interface PipelineDeploymentRecord {
  status: PipelineLocalDeploymentStatus;
  /** Pipeline Builder authoring branch. */
  branchName?: string;
  /** Global/data branch used for input resolution and output materialization. */
  dataBranchName?: string;
  /** Ordered global/data branches used when the current data branch has no built input. */
  fallbackDataBranchNames?: string[];
  /** @deprecated Use fallbackDataBranchNames. */
  fallbackBranchNames?: string[];
  startedAt?: string;
  deployedAt?: string;
  durationMs?: number;
  deployedBy?: string;
  scope?: PipelineDeploymentScope;
  executionId?: string;
  artifacts?: PipelineDeploymentArtifact[];
  ontologyLinkPublications?: PipelineOntologyLinkOutputPublication[];
  timeSeriesSyncPublications?: PipelineTimeSeriesSyncOutputPublication[];
  geotemporalSeriesSyncPublications?: PipelineGeotemporalSeriesSyncOutputPublication[];
  mediaSetPublications?: PipelineMediaSetOutputPublication[];
  virtualTablePublications?: PipelineVirtualTableOutputPublication[];
  buildSettings?: PipelineBuildSettings;
}

export type PipelineBatchComputeProfile =
  | "extra_small"
  | "small"
  | "medium"
  | "large"
  | "extra_large";

export interface PipelineBuildSettings {
  mode: "batch";
  computeProfile: PipelineBatchComputeProfile;
  profileManagement: "fixed" | "managed";
  nativeAcceleration: boolean;
  jobGroups?: PipelineJobGroupDefinition[];
}

export interface PipelineJobGroupDefinition {
  id: string;
  name: string;
  outputIds: string[];
  computeProfile?: PipelineBatchComputeProfile;
}

export type PipelineBuildScheduleEventTrigger =
  | {
      kind: "parent_update";
      parentResourceId: string;
    }
  | {
      /** Official Pipeline Builder event: the logic used to compute the output changed. */
      kind: "new_logic";
    }
  | {
      /** Official Pipeline Builder event: a governed job completed successfully. */
      kind: "job_succeeded";
      jobResourceId: string;
    }
  | {
      /** Official Pipeline Builder event: another schedule completed successfully. */
      kind: "schedule_succeeded";
      scheduleId: string;
    };

export type PipelineBuildScheduleTimeTrigger = {
  kind: "time";
  cadence: "hourly" | "daily" | "weekly" | "monthly";
  interval: number;
  minute: number;
  hour?: number;
  dayOfWeek?: number;
  dayOfMonth?: number;
  timezone: string;
};

export type PipelineBuildScheduleTrigger =
  | PipelineBuildScheduleEventTrigger
  | PipelineBuildScheduleTimeTrigger
  | {
      /** Official Pipeline Builder compound trigger (AND/OR), recursively nestable. */
      kind: "compound";
      operator: "and" | "or";
      triggers: [PipelineBuildScheduleTrigger, PipelineBuildScheduleTrigger];
    };

export interface PipelineBuildScheduleRunRecord {
  runId: string;
  triggerKind: PipelineBuildScheduleTrigger["kind"];
  status: "succeeded" | "failed";
  startedAt: string;
  finishedAt: string;
  executionId?: string;
  observedParentUpdateAt?: string;
  observedLogicUpdateAt?: string;
  observedEventAt?: string;
  /** Dot-separated condition paths (for example 0.1) are used for nested compounds. */
  observedTriggerAtByIndex?: Record<string, string>;
  error?: string;
}

export interface PipelineBuildSchedulePendingRunRecord {
  runId: string;
  executionId: string;
  triggerKind: PipelineBuildScheduleTrigger["kind"];
  startedAt: string;
  scheduledFor?: string;
  observedParentUpdateAt?: string;
  observedLogicUpdateAt?: string;
  observedEventAt?: string;
  /** Dot-separated condition paths (for example 0.1) are used for nested compounds. */
  observedTriggerAtByIndex?: Record<string, string>;
}

export interface PipelineBuildScheduleRecord {
  scheduleId: string;
  targetOutputId: string;
  targetOutputName: string;
  enabled: boolean;
  trigger: PipelineBuildScheduleTrigger;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  nextRunAt?: string;
  lastObservedParentUpdateAt?: string;
  lastObservedLogicUpdateAt?: string;
  lastObservedEventAt?: string;
  /** Dot-separated condition paths (for example 0.1) are used for nested compounds. */
  lastObservedTriggerAtByIndex?: Record<string, string>;
  /** Durable reservation written before a scheduled deployment begins. */
  pendingRun?: PipelineBuildSchedulePendingRunRecord;
  lastRun?: PipelineBuildScheduleRunRecord;
  runtimeUpdatedAt?: string;
}

export interface PipelineBuildSchedulesResponse {
  ok: true;
  kind: "pipeline_build_schedules";
  generatedAt: string;
  projectBinding: PipelineProjectBinding;
  schedules: PipelineBuildScheduleRecord[];
}

export type PipelineBuildScheduleMutationRequest =
  | {
      operation: "create";
      targetOutputId: string;
      enabled?: boolean;
      trigger: PipelineBuildScheduleTrigger;
    }
  | {
      operation: "update";
      scheduleId: string;
      expectedUpdatedAt: string;
      enabled: boolean;
      trigger: PipelineBuildScheduleTrigger;
    }
  | {
      operation: "delete";
      scheduleId: string;
      expectedUpdatedAt: string;
    };

export interface PipelineBuildScheduleMutationResponse extends Omit<PipelineBuildSchedulesResponse, "kind"> {
  kind: "pipeline_build_schedule_mutation";
}

export interface PipelineDeploymentArtifact {
  targetId: string;
  nodeKind: "output" | "join" | "union" | "localOutput" | "checkpoint";
  datasetResourceId?: string;
  checkpoint?: {
    strategy: PipelineCheckpointStrategy;
    jobGroupIds: string[];
    datasetResourceId?: string;
  };
  datasetName: string;
  materializedAt: string;
  rowCount: number;
  columns: PipelinePreviewColumn[];
  rows: string[][];
  outputContract?: PipelineDatasetOutputContractEvidence;
  defaultWriteModeEvidence?: PipelineDefaultWriteModeEvidence;
  datasetTarget?: {
    resourceId: string;
    claimId: string;
    status: "requested" | "claimed";
    requestedAt: string;
    expectedUpdatedAt: string;
    claimedAt?: string;
    previousOwnershipKey?: string;
  };
  ontologyOutput?: PipelineOntologyOutputDefinition;
  ontologyPublication?: PipelineOntologyOutputPublication;
  mediaSetOutput?: PipelineMediaSetOutputDefinition;
  mediaSetItems?: PipelineMediaSetItemArtifact[];
  virtualTableOutput?: PipelineVirtualTableOutputDefinition;
  virtualTablePublication?: PipelineVirtualTableOutputPublication;
  provenance: {
    provider: string;
    sourceIds: string[];
    syncIds: string[];
    security: DataConnectionSecurityMarkings;
    diagnostics: string[];
  };
}

export interface PipelineDeploymentScope {
  mode: "allOutputs" | "selectedOutputs";
  jobGroups?: Array<{
    id: string;
    name: string;
    outputIds: string[];
    computeProfile: PipelineBatchComputeProfile;
  }>;
  joinCount?: number;
  joinIds?: string[];
  unionCount?: number;
  unionIds?: string[];
  outputCount: number;
  outputIds: string[];
  syncCount: number;
  syncIds: string[];
}

export interface PipelineDataConnectionInputBinding {
  sourceId: string;
  syncIds: string[];
}

export interface PipelineWorkspaceState {
  version: 1;
  projectBinding: PipelineProjectBinding;
  layout: PipelineWorkspaceLayout;
  dataConnectionInputs?: PipelineDataConnectionInputBinding[];
  localUploads: PipelineLocalUploadRecord[];
  localTransforms: PipelineLocalTransformRecord[];
  localJoins: PipelineGraphJoinTransform[];
  localUnions?: PipelineGraphUnionTransform[];
  localOutputs: PipelineLocalOutputRecord[];
  ontologyLinkOutputs?: PipelineOntologyLinkOutputDefinition[];
  timeSeriesSyncOutputs?: PipelineTimeSeriesSyncOutputDefinition[];
  geotemporalSeriesSyncOutputs?: PipelineGeotemporalSeriesSyncOutputDefinition[];
  datasetOutputSettings?: Record<string, PipelineDatasetOutputSettings>;
  parameters?: PipelineParameterDefinition[];
  customFunctions?: PipelineCustomFunctionDefinition[];
  mappingBlueprints?: PipelineMappingBlueprintDraft[];
  buildSettings?: PipelineBuildSettings;
  deployment?: PipelineDeploymentRecord;
}

export interface PipelineWorkspaceSaveRequest {
  expectedResourceUpdatedAt?: string;
  workspace: PipelineWorkspaceState;
  savedBy?: string;
}

export interface PipelineWorkspaceDeployRequest {
  expectedResourceUpdatedAt?: string;
  expectedBranchHeadRevisionId?: string;
  branchName?: string;
  workspace?: PipelineWorkspaceState;
  deployedBy?: string;
  scope?: PipelineDeploymentScope;
}

export interface PipelineProjectResourceSummary {
  projectId: string;
  resourceId: string;
  resourceType: string;
  name: string;
  status: string;
  updatedAt: string;
}

export type PipelineOutputCapabilityReason =
  | "runtime_not_installed"
  | "project_not_enrolled";

export interface PipelineOutputRuntimeCapabilities {
  geotemporalSeriesSync: {
    enabled: boolean;
    reason?: PipelineOutputCapabilityReason;
  };
}

export interface PipelineWorkspaceResponse {
  ok: true;
  kind: "pipeline_workspace";
  generatedAt: string;
  persisted: boolean;
  projectBinding: PipelineProjectBinding;
  outputCapabilities?: PipelineOutputRuntimeCapabilities;
  workspace: PipelineWorkspaceState;
  resource: PipelineProjectResourceSummary;
}

export type PipelineBranchStatus = "active" | "archived";
export type PipelineRevisionKind = "branch_created" | "workspace_saved" | "proposal_merged";
export type PipelineProposalStatus = "open" | "merged" | "closed";

export interface PipelineProposalApprovalRecord {
  approvedAt: string;
  approvedBy: string;
}

export interface PipelineRevisionRecord {
  revisionId: string;
  branchName: string;
  parentRevisionId?: string;
  kind: PipelineRevisionKind;
  createdAt: string;
  createdBy: string;
  workspace: PipelineWorkspaceState;
}

export interface PipelineBranchRecord {
  name: string;
  /** Global branch used to read and write datasets for this Pipeline Builder branch. */
  globalBranchName: string;
  status: PipelineBranchStatus;
  protected: boolean;
  createdAt: string;
  createdBy: string;
  baseBranchName?: string;
  baseRevisionId?: string;
  headRevisionId: string;
  workspace: PipelineWorkspaceState;
}

export interface PipelineProposalRecord {
  proposalId: string;
  title: string;
  description: string;
  sourceBranch: string;
  targetBranch: string;
  sourceRevisionId: string;
  targetRevisionId: string;
  status: PipelineProposalStatus;
  createdAt: string;
  createdBy: string;
  contributorActorIds: string[];
  approvals: PipelineProposalApprovalRecord[];
  mergedAt?: string;
  mergedBy?: string;
  closedAt?: string;
  closedBy?: string;
}

export interface PipelineBranchFallbackRule {
  branchName: string;
  fallbackBranchNames: string[];
}

export interface PipelineVersionControlState {
  version: 1;
  defaultBranch: "main";
  branches: PipelineBranchRecord[];
  revisions: PipelineRevisionRecord[];
  proposals: PipelineProposalRecord[];
  fallbackBranches: PipelineBranchFallbackRule[];
  approvalRequired: boolean;
  proposalTemplate: string;
}

export interface PipelineVersionControlResponse {
  ok: true;
  kind: "pipeline_version_control";
  generatedAt: string;
  persisted: boolean;
  projectBinding: PipelineProjectBinding;
  state: PipelineVersionControlState;
  resource: PipelineProjectResourceSummary;
}

export type PipelineVersionControlMutationRequest =
  | {
      operation: "createBranch";
      name: string;
      globalBranchName?: string;
      fromBranch: string;
      fromRevisionId?: string;
    }
  | {
      operation: "saveBranch";
      branchName: string;
      expectedHeadRevisionId: string;
      workspace: PipelineWorkspaceState;
    }
  | {
      operation: "createProposal";
      title: string;
      description?: string;
      sourceBranch: string;
      targetBranch: string;
    }
  | {
      operation: "mergeProposal";
      proposalId: string;
    }
  | {
      operation: "closeProposal";
      proposalId: string;
    }
  | {
      operation: "approveProposal";
      proposalId: string;
    }
  | {
      operation: "revokeProposalApproval";
      proposalId: string;
    }
  | {
      operation: "archiveBranch";
      branchName: string;
    }
  | {
      operation: "restoreBranch";
      branchName: string;
    }
  | {
      operation: "setBranchProtection";
      branchName: string;
      protected: boolean;
    }
  | {
      operation: "setGovernanceSettings";
      protectedBranches: string[];
      fallbackBranches: PipelineBranchFallbackRule[];
      approvalRequired: boolean;
      proposalTemplate: string;
    };

export interface PipelineVersionControlMutationResponse extends Omit<PipelineVersionControlResponse, "kind"> {
  kind: "pipeline_version_control_mutation";
  operation: PipelineVersionControlMutationRequest["operation"];
}

export interface PipelineWorkspaceDeployResponse {
  ok: true;
  kind: "pipeline_workspace_deploy";
  generatedAt: string;
  persisted: true;
  projectBinding: PipelineProjectBinding;
  outputCapabilities?: PipelineOutputRuntimeCapabilities;
  workspace: PipelineWorkspaceState;
  resource: PipelineProjectResourceSummary;
  deployment: PipelineDeploymentRecord;
}

export interface PipelineEventReplaySourceOnboardResponse extends Omit<PipelineWorkspaceResponse, "kind"> {
  kind: "pipeline_event_replay_source_onboard";
  registration: PipelineEventReplaySourceRegistration;
  deploymentRequired: true;
}
