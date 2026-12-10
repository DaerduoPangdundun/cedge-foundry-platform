import frenchCoreMessages from "../catalogs/fr-FR/shell.json";
import frenchAgentStudioMessages from "../catalogs/fr-FR/agent-studio.json";
import frenchAnalysisMessages from "../catalogs/fr-FR/analysis.json";
import frenchAipControlMessages from "../catalogs/fr-FR/aip-control.json";
import frenchAuthMessages from "../catalogs/fr-FR/auth.json";
import frenchControlPanelMessages from "../catalogs/fr-FR/control-panel.json";
import frenchCodeMessages from "../catalogs/fr-FR/code.json";
import frenchDatasetPreviewMessages from "../catalogs/fr-FR/dataset-preview.json";
import frenchDataConnectionMessages from "../catalogs/fr-FR/data-connection.json";
import frenchDeveloperConsoleMessages from "../catalogs/fr-FR/developer-console.json";
import frenchFilesMessages from "../catalogs/fr-FR/files.json";
import frenchGovernanceMessages from "../catalogs/fr-FR/governance.json";
import frenchLogicMessages from "../catalogs/fr-FR/logic.json";
import frenchMachineryMessages from "../catalogs/fr-FR/machinery.json";
import frenchMapMessages from "../catalogs/fr-FR/map.json";
import frenchMarketplaceMessages from "../catalogs/fr-FR/marketplace.json";
import frenchModelStudioMessages from "../catalogs/fr-FR/model-studio.json";
import frenchNotepadMessages from "../catalogs/fr-FR/notepad.json";
import frenchOntologyActionsMessages from "../catalogs/fr-FR/ontology-actions.json";
import frenchOntologyDetailMessages from "../catalogs/fr-FR/ontology-detail.json";
import frenchOntologyManagerMessages from "../catalogs/fr-FR/ontology.json";
import frenchPipelineMessages from "../catalogs/fr-FR/pipeline.json";
import frenchResourceManagementMessages from "../catalogs/fr-FR/resource-management.json";
import frenchSqlStudioMessages from "../catalogs/fr-FR/sql-studio.json";
import frenchVertexMessages from "../catalogs/fr-FR/vertex.json";
import frenchWorkflowLineageMessages from "../catalogs/fr-FR/workflow-lineage.json";
import frenchWorkshopMessages from "../catalogs/fr-FR/workshop.json";
import { enUS, type Messages } from "./en-US";

const reviewedFrenchMessages = frenchCoreMessages satisfies Partial<Messages>;

// French is released progressively by product domain. English remains the
// explicit fallback until each domain has completed linguistic review.
export const frFR: Messages = {
  ...enUS,
  ...reviewedFrenchMessages,
  ...frenchAgentStudioMessages,
  ...frenchAnalysisMessages,
  ...frenchAipControlMessages,
  ...frenchAuthMessages,
  ...frenchControlPanelMessages,
  ...frenchCodeMessages,
  ...frenchDatasetPreviewMessages,
  ...frenchDataConnectionMessages,
  ...frenchDeveloperConsoleMessages,
  ...frenchFilesMessages,
  ...frenchGovernanceMessages,
  ...frenchLogicMessages,
  ...frenchMachineryMessages,
  ...frenchMapMessages,
  ...frenchMarketplaceMessages,
  ...frenchModelStudioMessages,
  ...frenchNotepadMessages,
  ...frenchOntologyActionsMessages,
  ...frenchOntologyDetailMessages,
  ...frenchOntologyManagerMessages,
  ...frenchPipelineMessages,
  ...frenchResourceManagementMessages,
  ...frenchSqlStudioMessages,
  ...frenchVertexMessages,
  ...frenchWorkflowLineageMessages,
  ...frenchWorkshopMessages
};
