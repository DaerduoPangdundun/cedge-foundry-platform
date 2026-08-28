import agentStudioMessages from "../catalogs/en-US/agent-studio.json";
import aipControlMessages from "../catalogs/en-US/aip-control.json";
import analysisMessages from "../catalogs/en-US/analysis.json";
import authMessages from "../catalogs/en-US/auth.json";
import codeMessages from "../catalogs/en-US/code.json";
import controlPanelMessages from "../catalogs/en-US/control-panel.json";
import dataConnectionMessages from "../catalogs/en-US/data-connection.json";
import datasetPreviewMessages from "../catalogs/en-US/dataset-preview.json";
import developerConsoleMessages from "../catalogs/en-US/developer-console.json";
import filesMessages from "../catalogs/en-US/files.json";
import governanceMessages from "../catalogs/en-US/governance.json";
import logicMessages from "../catalogs/en-US/logic.json";
import machineryMessages from "../catalogs/en-US/machinery.json";
import mapMessages from "../catalogs/en-US/map.json";
import marketingMessages from "../catalogs/en-US/marketing.json";
import marketplaceMessages from "../catalogs/en-US/marketplace.json";
import modelStudioMessages from "../catalogs/en-US/model-studio.json";
import notepadMessages from "../catalogs/en-US/notepad.json";
import ontologyActionMessages from "../catalogs/en-US/ontology-actions.json";
import ontologyDetailMessages from "../catalogs/en-US/ontology-detail.json";
import ontologyMessages from "../catalogs/en-US/ontology.json";
import pipelineMessages from "../catalogs/en-US/pipeline.json";
import resourceManagementMessages from "../catalogs/en-US/resource-management.json";
import shellMessages from "../catalogs/en-US/shell.json";
import sqlStudioMessages from "../catalogs/en-US/sql-studio.json";
import vertexMessages from "../catalogs/en-US/vertex.json";
import workflowLineageMessages from "../catalogs/en-US/workflow-lineage.json";
import workshopMessages from "../catalogs/en-US/workshop.json";

export const enUS = {
  ...shellMessages,
  ...authMessages,
  ...marketingMessages,
  ...controlPanelMessages,
  ...aipControlMessages,
  ...governanceMessages,
  ...resourceManagementMessages,
  ...dataConnectionMessages,
  ...datasetPreviewMessages,
  ...pipelineMessages,
  ...analysisMessages,
  ...logicMessages,
  ...agentStudioMessages,
  ...filesMessages,
  ...notepadMessages,
  ...codeMessages,
  ...developerConsoleMessages,
  ...workshopMessages,
  ...mapMessages,
  ...machineryMessages,
  ...ontologyMessages,
  ...ontologyDetailMessages,
  ...ontologyActionMessages,
  ...marketplaceMessages,
  ...modelStudioMessages,
  ...workflowLineageMessages,
  ...sqlStudioMessages,
  ...vertexMessages
} as const;

export type MessageKey = keyof typeof enUS;
export type Messages = Record<MessageKey, string>;
