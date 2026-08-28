import type { Messages } from "./en-US";
import agentStudioMessages from "../catalogs/zh-CN/agent-studio.json";
import aipControlMessages from "../catalogs/zh-CN/aip-control.json";
import analysisMessages from "../catalogs/zh-CN/analysis.json";
import authMessages from "../catalogs/zh-CN/auth.json";
import codeMessages from "../catalogs/zh-CN/code.json";
import controlPanelMessages from "../catalogs/zh-CN/control-panel.json";
import dataConnectionMessages from "../catalogs/zh-CN/data-connection.json";
import datasetPreviewMessages from "../catalogs/zh-CN/dataset-preview.json";
import developerConsoleMessages from "../catalogs/zh-CN/developer-console.json";
import filesMessages from "../catalogs/zh-CN/files.json";
import governanceMessages from "../catalogs/zh-CN/governance.json";
import logicMessages from "../catalogs/zh-CN/logic.json";
import machineryMessages from "../catalogs/zh-CN/machinery.json";
import mapMessages from "../catalogs/zh-CN/map.json";
import marketingMessages from "../catalogs/zh-CN/marketing.json";
import marketplaceMessages from "../catalogs/zh-CN/marketplace.json";
import modelStudioMessages from "../catalogs/zh-CN/model-studio.json";
import notepadMessages from "../catalogs/zh-CN/notepad.json";
import ontologyActionMessages from "../catalogs/zh-CN/ontology-actions.json";
import ontologyDetailMessages from "../catalogs/zh-CN/ontology-detail.json";
import ontologyMessages from "../catalogs/zh-CN/ontology.json";
import pipelineMessages from "../catalogs/zh-CN/pipeline.json";
import resourceManagementMessages from "../catalogs/zh-CN/resource-management.json";
import shellMessages from "../catalogs/zh-CN/shell.json";
import sqlStudioMessages from "../catalogs/zh-CN/sql-studio.json";
import vertexMessages from "../catalogs/zh-CN/vertex.json";
import workflowLineageMessages from "../catalogs/zh-CN/workflow-lineage.json";
import workshopMessages from "../catalogs/zh-CN/workshop.json";

export const zhCN = {
  ...shellMessages, ...authMessages, ...marketingMessages, ...controlPanelMessages,
  ...aipControlMessages, ...governanceMessages, ...resourceManagementMessages,
  ...dataConnectionMessages, ...datasetPreviewMessages, ...pipelineMessages,
  ...analysisMessages, ...logicMessages, ...agentStudioMessages, ...filesMessages,
  ...notepadMessages, ...codeMessages, ...developerConsoleMessages, ...workshopMessages,
  ...mapMessages, ...machineryMessages, ...ontologyMessages, ...ontologyDetailMessages,
  ...ontologyActionMessages, ...marketplaceMessages, ...modelStudioMessages,
  ...workflowLineageMessages, ...sqlStudioMessages, ...vertexMessages
} satisfies Messages;
