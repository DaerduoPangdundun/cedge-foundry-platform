import type { Messages } from "./en-US";
import agentStudioMessages from "../catalogs/ja-JP/agent-studio.json";
import aipControlMessages from "../catalogs/ja-JP/aip-control.json";
import analysisMessages from "../catalogs/ja-JP/analysis.json";
import authMessages from "../catalogs/ja-JP/auth.json";
import codeMessages from "../catalogs/ja-JP/code.json";
import controlPanelMessages from "../catalogs/ja-JP/control-panel.json";
import dataConnectionMessages from "../catalogs/ja-JP/data-connection.json";
import datasetPreviewMessages from "../catalogs/ja-JP/dataset-preview.json";
import developerConsoleMessages from "../catalogs/ja-JP/developer-console.json";
import filesMessages from "../catalogs/ja-JP/files.json";
import governanceMessages from "../catalogs/ja-JP/governance.json";
import logicMessages from "../catalogs/ja-JP/logic.json";
import machineryMessages from "../catalogs/ja-JP/machinery.json";
import mapMessages from "../catalogs/ja-JP/map.json";
import marketingMessages from "../catalogs/ja-JP/marketing.json";
import marketplaceMessages from "../catalogs/ja-JP/marketplace.json";
import modelStudioMessages from "../catalogs/ja-JP/model-studio.json";
import notepadMessages from "../catalogs/ja-JP/notepad.json";
import ontologyActionMessages from "../catalogs/ja-JP/ontology-actions.json";
import ontologyDetailMessages from "../catalogs/ja-JP/ontology-detail.json";
import ontologyMessages from "../catalogs/ja-JP/ontology.json";
import pipelineMessages from "../catalogs/ja-JP/pipeline.json";
import resourceManagementMessages from "../catalogs/ja-JP/resource-management.json";
import shellMessages from "../catalogs/ja-JP/shell.json";
import sqlStudioMessages from "../catalogs/ja-JP/sql-studio.json";
import vertexMessages from "../catalogs/ja-JP/vertex.json";
import workflowLineageMessages from "../catalogs/ja-JP/workflow-lineage.json";
import workshopMessages from "../catalogs/ja-JP/workshop.json";

export const jaJP = {
  ...shellMessages, ...authMessages, ...marketingMessages, ...controlPanelMessages,
  ...aipControlMessages, ...governanceMessages, ...resourceManagementMessages,
  ...dataConnectionMessages, ...datasetPreviewMessages, ...pipelineMessages,
  ...analysisMessages, ...logicMessages, ...agentStudioMessages, ...filesMessages,
  ...notepadMessages, ...codeMessages, ...developerConsoleMessages, ...workshopMessages,
  ...mapMessages, ...machineryMessages, ...ontologyMessages, ...ontologyDetailMessages,
  ...ontologyActionMessages, ...marketplaceMessages, ...modelStudioMessages,
  ...workflowLineageMessages, ...sqlStudioMessages, ...vertexMessages
} satisfies Messages;
