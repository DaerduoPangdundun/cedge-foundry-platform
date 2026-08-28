import type { Messages } from "./en-US";
import agentStudioMessages from "../catalogs/de-DE/agent-studio.json";
import aipControlMessages from "../catalogs/de-DE/aip-control.json";
import analysisMessages from "../catalogs/de-DE/analysis.json";
import authMessages from "../catalogs/de-DE/auth.json";
import codeMessages from "../catalogs/de-DE/code.json";
import controlPanelMessages from "../catalogs/de-DE/control-panel.json";
import dataConnectionMessages from "../catalogs/de-DE/data-connection.json";
import datasetPreviewMessages from "../catalogs/de-DE/dataset-preview.json";
import developerConsoleMessages from "../catalogs/de-DE/developer-console.json";
import filesMessages from "../catalogs/de-DE/files.json";
import governanceMessages from "../catalogs/de-DE/governance.json";
import logicMessages from "../catalogs/de-DE/logic.json";
import machineryMessages from "../catalogs/de-DE/machinery.json";
import mapMessages from "../catalogs/de-DE/map.json";
import marketingMessages from "../catalogs/de-DE/marketing.json";
import marketplaceMessages from "../catalogs/de-DE/marketplace.json";
import modelStudioMessages from "../catalogs/de-DE/model-studio.json";
import notepadMessages from "../catalogs/de-DE/notepad.json";
import ontologyActionMessages from "../catalogs/de-DE/ontology-actions.json";
import ontologyDetailMessages from "../catalogs/de-DE/ontology-detail.json";
import ontologyMessages from "../catalogs/de-DE/ontology.json";
import pipelineMessages from "../catalogs/de-DE/pipeline.json";
import resourceManagementMessages from "../catalogs/de-DE/resource-management.json";
import shellMessages from "../catalogs/de-DE/shell.json";
import sqlStudioMessages from "../catalogs/de-DE/sql-studio.json";
import vertexMessages from "../catalogs/de-DE/vertex.json";
import workflowLineageMessages from "../catalogs/de-DE/workflow-lineage.json";
import workshopMessages from "../catalogs/de-DE/workshop.json";

export const deDE = {
  ...shellMessages, ...authMessages, ...marketingMessages, ...controlPanelMessages,
  ...aipControlMessages, ...governanceMessages, ...resourceManagementMessages,
  ...dataConnectionMessages, ...datasetPreviewMessages, ...pipelineMessages,
  ...analysisMessages, ...logicMessages, ...agentStudioMessages, ...filesMessages,
  ...notepadMessages, ...codeMessages, ...developerConsoleMessages, ...workshopMessages,
  ...mapMessages, ...machineryMessages, ...ontologyMessages, ...ontologyDetailMessages,
  ...ontologyActionMessages, ...marketplaceMessages, ...modelStudioMessages,
  ...workflowLineageMessages, ...sqlStudioMessages, ...vertexMessages
} satisfies Messages;
