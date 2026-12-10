import type { Messages } from "./en-US";
import agentStudioMessages from "../catalogs/zh-HK/agent-studio.json";
import aipControlMessages from "../catalogs/zh-HK/aip-control.json";
import analysisMessages from "../catalogs/zh-HK/analysis.json";
import authMessages from "../catalogs/zh-HK/auth.json";
import codeMessages from "../catalogs/zh-HK/code.json";
import controlPanelMessages from "../catalogs/zh-HK/control-panel.json";
import dataConnectionMessages from "../catalogs/zh-HK/data-connection.json";
import datasetPreviewMessages from "../catalogs/zh-HK/dataset-preview.json";
import developerConsoleMessages from "../catalogs/zh-HK/developer-console.json";
import filesMessages from "../catalogs/zh-HK/files.json";
import governanceMessages from "../catalogs/zh-HK/governance.json";
import logicMessages from "../catalogs/zh-HK/logic.json";
import machineryMessages from "../catalogs/zh-HK/machinery.json";
import mapMessages from "../catalogs/zh-HK/map.json";
import marketplaceMessages from "../catalogs/zh-HK/marketplace.json";
import modelStudioMessages from "../catalogs/zh-HK/model-studio.json";
import notepadMessages from "../catalogs/zh-HK/notepad.json";
import ontologyActionMessages from "../catalogs/zh-HK/ontology-actions.json";
import ontologyDetailMessages from "../catalogs/zh-HK/ontology-detail.json";
import ontologyMessages from "../catalogs/zh-HK/ontology.json";
import pipelineMessages from "../catalogs/zh-HK/pipeline.json";
import resourceManagementMessages from "../catalogs/zh-HK/resource-management.json";
import shellMessages from "../catalogs/zh-HK/shell.json";
import sqlStudioMessages from "../catalogs/zh-HK/sql-studio.json";
import vertexMessages from "../catalogs/zh-HK/vertex.json";
import workflowLineageMessages from "../catalogs/zh-HK/workflow-lineage.json";
import workshopMessages from "../catalogs/zh-HK/workshop.json";

export const zhHK = {
  ...shellMessages, ...authMessages, ...controlPanelMessages,
  ...aipControlMessages, ...governanceMessages, ...resourceManagementMessages,
  ...dataConnectionMessages, ...datasetPreviewMessages, ...pipelineMessages,
  ...analysisMessages, ...logicMessages, ...agentStudioMessages, ...filesMessages,
  ...notepadMessages, ...codeMessages, ...developerConsoleMessages, ...workshopMessages,
  ...mapMessages, ...machineryMessages, ...ontologyMessages, ...ontologyDetailMessages,
  ...ontologyActionMessages, ...marketplaceMessages, ...modelStudioMessages,
  ...workflowLineageMessages, ...sqlStudioMessages, ...vertexMessages
} satisfies Messages;
