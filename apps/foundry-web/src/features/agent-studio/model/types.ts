import type {
  PlatformAgentRunRecord,
  PlatformAgentRunResponse,
  PlatformAgentStatus,
  PlatformAgentTestRunResponse,
  PlatformAgentTypeId,
  PlatformAgentVariableKind
} from "#shared/agents";
import type { PlatformSavedObjectSetResponse } from "#shared/objects";
import type { MessageKey } from "../../../i18n";

export type AgentTypeId = PlatformAgentTypeId;
export type StudioStepId = "agentType" | "nameLocation";
export type StudioMode = "home" | "wizard" | "editor";
export type EditorPanelId = "overview" | "configuration" | "conversations" | "monitoring" | "usage" | "evaluation" | "sessionLogs";
export type ApplicationVariableKind = PlatformAgentVariableKind;
export type AgentAutosaveState = "idle" | "pending" | "saving" | "saved" | "error";

export type AgentRunTranscriptDraft = {
  input: string;
  toolNames: string[];
  phase: "reading" | "checking_tools" | "calling_tools" | "answering" | "failed";
  startedAtMs?: number;
  activityMessage?: string;
  activityDetail?: string;
  progressEvents?: AgentRunProgressEvent[];
  error?: string;
};

export type AgentRunProgressEvent = {
  phase:
    | "schema_context"
    | "retrieval_context"
    | "long_turn_memory"
    | "evidence"
    | "output_validation"
    | "model_turn"
    | "tool_call"
    | "post_query_command"
    | "final_answer"
    | "runtime_error";
  status: "running" | "completed" | "failed" | "skipped";
  message: string;
  turn?: number;
  toolName?: string;
  toolCallId?: string;
  error?: string;
  metadata?: Record<string, unknown>;
};

export type AgentRunTranscriptTurn = {
  imageUrls?: string[];
  id: string;
  input: string;
  progressEvents?: AgentRunProgressEvent[];
  toolNames: string[];
  pendingRun?: AgentRunTranscriptDraft;
  run?: PlatformAgentTestRunResponse | PlatformAgentRunResponse | PlatformAgentRunRecord;
};

export type AgentConversationSummary = {
  conversationId: string;
  title: string;
  turnCount: number;
  createdAt: string;
  updatedAt: string;
};

export type RuntimeObjectTypeOption = {
  optionKey?: string;
  id: string;
  label: string;
  icon: string;
  sampleCount?: number;
  objectCount?: number;
  objectCountStatus?: "ready" | "indexing" | "stale" | "unavailable";
  apiName?: string;
  category?: string;
  description?: string;
  ontologyName?: string;
  linkedObjectTypeCount?: number;
  dataSources?: string[];
  objectProjectId?: string;
  objectResourceId?: string;
  objectResourceType?: string;
  properties?: Array<{
    id: string;
    label: string;
    required?: boolean;
    type: string;
  }>;
};

export type QueryObjectsToolConfig = {
  description: string;
  maxRows: number;
  selectionMode: "fixed" | "dynamic";
  objectTypeIds: string[];
  allowedObjectTypeIds: string[];
  objectProjectId: string;
  objectResourceId: string;
  objectResourceType: string;
};

export type QueryConnectionRecordsToolConfig = {
  description: string;
  sourceId: string;
  sourceName: string;
  targetDatasetId: string;
  datasetResourceId: string;
  datasetResourceType: string;
  maxRows: number;
  freshnessSeconds: number;
  previewFields: string[];
  timestampFields: string[];
  defaultConnectionId?: string;
  connections?: Array<{
    id: string;
    label?: string;
    sourceId: string;
    targetDatasetId: string;
    datasetResourceId: string;
    datasetResourceType?: string;
    maxRows?: number;
    freshnessSeconds?: number;
    previewFields?: string[];
    timestampFields?: string[];
  }>;
};

export type CallFunctionToolConfig = {
  description: string;
  functionId: string;
  functionProjectId: string;
  functionResourceId: string;
  functionResourceType: string;
};

export type ApplyActionToolConfig = {
  description: string;
  actionTypeId: string;
  objectTypeId: string;
};

export type UpdateApplicationVariableToolConfig = {
  description: string;
  variableId: string;
};

export type AgentCommandBindingConfig = {
  commandId: string;
  appId: string;
  title: string;
  description: string;
  additionalDescription: string;
  requiresApproval: boolean;
  targetApp: string;
  parameterOverrides: Array<{ parameterId: string; value: string }>;
};

export type CommandsToolConfig = {
  activeCommandId: string;
  commands: AgentCommandBindingConfig[];
};

export type LogicFunctionToolOption = {
  id: string;
  label: string;
  description?: string;
  functionInterfaceDecorator?: string;
  status?: string;
  version?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  inputCount: number;
  outputCount: number;
  objectTypeIds: string[];
};

export type ActionTypeToolOption = {
  id: string;
  label: string;
  description?: string;
  riskLevel?: string;
  approvalRequired?: boolean;
  objectTypeIds: string[];
  parameterCount: number;
};

export const DEFAULT_QUERY_OBJECTS_TOOL_CONFIG: QueryObjectsToolConfig = {
  description: "",
  maxRows: 100,
  selectionMode: "fixed",
  objectTypeIds: [],
  allowedObjectTypeIds: [],
  objectProjectId: "",
  objectResourceId: "",
  objectResourceType: ""
};

export const DEFAULT_QUERY_CONNECTION_RECORDS_TOOL_CONFIG: QueryConnectionRecordsToolConfig = {
  description: "",
  sourceId: "",
  sourceName: "",
  targetDatasetId: "",
  datasetResourceId: "",
  datasetResourceType: "dataset",
  maxRows: 12,
  freshnessSeconds: 300,
  previewFields: ["subject", "textBody", "from", "to", "receivedAt", "internalDate", "sentDate"],
  timestampFields: ["receivedAt", "internalDate", "sentDate"]
};

export const DEFAULT_CALL_FUNCTION_TOOL_CONFIG: CallFunctionToolConfig = {
  description: "",
  functionId: "",
  functionProjectId: "",
  functionResourceId: "",
  functionResourceType: ""
};

export const DEFAULT_APPLY_ACTION_TOOL_CONFIG: ApplyActionToolConfig = {
  description: "",
  actionTypeId: "",
  objectTypeId: ""
};

export const DEFAULT_UPDATE_APPLICATION_VARIABLE_TOOL_CONFIG: UpdateApplicationVariableToolConfig = {
  description: "",
  variableId: ""
};

export const DEFAULT_COMMANDS_TOOL_CONFIG: CommandsToolConfig = {
  activeCommandId: "",
  commands: []
};

export type ObjectSetSaveResponse = PlatformSavedObjectSetResponse;

export type AgentHomeRow = {
  id: string;
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: "runtime-agent";
  title: string;
  subtitle: string;
  createdBy: string;
  lastModified: string;
  status?: PlatformAgentStatus;
};

export type AgentTypeOption = {
  id: AgentTypeId;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  rows: Array<{ icon: string; textKey: MessageKey }>;
};

export type ReferenceExample = {
  id: string;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  marketplaceProductId: string;
  icon: "video" | "application" | "function";
  tone: "blue" | "teal" | "violet";
};

export type StudioCopy = {
  homeTitle: string;
  homeSubtitle: string;
  searchPlaceholder: string;
  newAgent: string;
  helpLabel: string;
  viewLabel: string;
  recents: string;
  createdByMe: string;
  favorites: string;
  all: string;
  resource: string;
  createdBy: string;
  lastModified: string;
  exploreTitle: string;
  exploreSubtitle: string;
  platformHome: string;
  saveDraft: string;
  view: string;
  back: string;
  continue: string;
  createAgent: string;
  publish: string;
  selectedType: string;
  agentTypeTitle: string;
  agentTypeDescription: string;
  backHome: string;
  noDescription: string;
  nameTitle: string;
  nameDescription: string;
  nameLabel: string;
  descriptionLabel: string;
  locationLabel: string;
  browse: string;
  saveLocation: string;
  chooseLocation: string;
  selectLocation: string;
  avatarLabel: string;
  identityPreview: string;
  contextTitle: string;
  contextDescription: string;
  retrievalContext: string;
  toolContext: string;
  applicationState: string;
  selectedContext: string;
  modelTitle: string;
  modelDescription: string;
  modelProvider: string;
  temperature: string;
  deterministic: string;
  creative: string;
  guardrails: string;
  citations: string;
  approval: string;
  feedback: string;
  promptLabel: string;
  summaryTitle: string;
  summaryDescription: string;
  configuration: string;
  readiness: string;
  readyType: string;
  readyContext: string;
  readyModel: string;
  readyGovernance: string;
  type: string;
  location: string;
  model: string;
  contexts: string;
  tools: string;
  systemPrompt: string;
  noContext: string;
};
