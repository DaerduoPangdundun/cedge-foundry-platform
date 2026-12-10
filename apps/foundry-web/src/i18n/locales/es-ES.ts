import spanishAipControlMessages from "../catalogs/es-ES/aip-control.json";
import spanishAgentStudioMessages from "../catalogs/es-ES/agent-studio.json";
import spanishAnalysisMessages from "../catalogs/es-ES/analysis.json";
import spanishAuthMessages from "../catalogs/es-ES/auth.json";
import spanishCodeMessages from "../catalogs/es-ES/code.json";
import spanishControlPanelMessages from "../catalogs/es-ES/control-panel.json";
import spanishDatasetPreviewMessages from "../catalogs/es-ES/dataset-preview.json";
import spanishDeveloperConsoleMessages from "../catalogs/es-ES/developer-console.json";
import spanishFilesMessages from "../catalogs/es-ES/files.json";
import spanishGovernanceMessages from "../catalogs/es-ES/governance.json";
import spanishLogicMessages from "../catalogs/es-ES/logic.json";
import spanishMachineryMessages from "../catalogs/es-ES/machinery.json";
import spanishMapMessages from "../catalogs/es-ES/map.json";
import spanishMarketplaceMessages from "../catalogs/es-ES/marketplace.json";
import spanishModelStudioMessages from "../catalogs/es-ES/model-studio.json";
import spanishNotepadMessages from "../catalogs/es-ES/notepad.json";
import spanishOntologyActionsMessages from "../catalogs/es-ES/ontology-actions.json";
import spanishOntologyDetailMessages from "../catalogs/es-ES/ontology-detail.json";
import spanishOntologyMessages from "../catalogs/es-ES/ontology.json";
import spanishPipelineMessages from "../catalogs/es-ES/pipeline.json";
import spanishDataConnectionMessages from "../catalogs/es-ES/data-connection.json";
import spanishResourceManagementMessages from "../catalogs/es-ES/resource-management.json";
import spanishVertexMessages from "../catalogs/es-ES/vertex.json";
import spanishWorkflowLineageMessages from "../catalogs/es-ES/workflow-lineage.json";
import spanishWorkshopMessages from "../catalogs/es-ES/workshop.json";
import spanishShellMessages from "../catalogs/es-ES/shell.json";
import spanishSqlStudioMessages from "../catalogs/es-ES/sql-studio.json";
import type { Messages } from "./en-US";

// Spanish is a complete reviewed catalog. Missing keys must fail the catalog
// quality gate instead of being hidden by an English runtime fallback.
export const esES: Messages = {
  ...spanishAipControlMessages,
  ...spanishAgentStudioMessages,
  ...spanishAnalysisMessages,
  ...spanishAuthMessages,
  ...spanishCodeMessages,
  ...spanishControlPanelMessages,
  ...spanishShellMessages,
  ...spanishSqlStudioMessages,
  ...spanishDatasetPreviewMessages,
  ...spanishDeveloperConsoleMessages,
  ...spanishFilesMessages,
  ...spanishGovernanceMessages,
  ...spanishLogicMessages,
  ...spanishMachineryMessages,
  ...spanishMapMessages,
  ...spanishMarketplaceMessages,
  ...spanishModelStudioMessages,
  ...spanishNotepadMessages,
  ...spanishOntologyActionsMessages,
  ...spanishOntologyDetailMessages,
  ...spanishOntologyMessages,
  ...spanishPipelineMessages,
  ...spanishDataConnectionMessages,
  ...spanishResourceManagementMessages,
  ...spanishVertexMessages,
  ...spanishWorkflowLineageMessages,
  ...spanishWorkshopMessages
};
