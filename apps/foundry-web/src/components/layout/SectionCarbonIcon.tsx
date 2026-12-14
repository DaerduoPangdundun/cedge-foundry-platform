import {
  Apps,
  Catalog,
  ChartLine,
  ChartNetwork,
  ChatBot,
  Code,
  CodeReference,
  Cube,
  FlowStream,
  DataConnected,
  DataTable,
  DataVis_1,
  FlowModeler,
  Home,
  Map as MapIcon,
  MachineLearningModel,
  Notebook,
  Pipelines,
  Search,
  Settings,
  Sql,
  Store,
  TreeViewAlt
} from "@carbon/icons-react";
import type { ComponentType } from "react";
import type { SectionId } from "../../shared/types";

type CarbonIconComponent = ComponentType<{ className?: string; "data-project-icon-tone"?: string }>;

const carbonSectionIcons: Partial<Record<SectionId, CarbonIconComponent>> = {
  agentStudio: ChatBot,
  controlPanel: Settings,
  aipLogic: FlowModeler,
  analysis: DataVis_1,
  cad: Cube,
  electrical: ChartNetwork,
  code: Code,
  developerConsole: CodeReference,
  dataConnection: DataConnected,
  datasetPreview: DataTable,
  files: Catalog,
  marketplace: Store,
  map: MapIcon,
  modelStudio: MachineLearningModel,
  notepad: Notebook,
  objectExplorer: Search,
  ontology: Cube,
  overview: Home,
  pipeline: Pipelines,
  resourceManagement: ChartLine,
  sqlStudio: Sql,
  workflowLineage: TreeViewAlt,
  vertex: ChartNetwork,
  machinery: FlowStream,
  workshop: Apps
};

export function sectionCarbonIconAvailable(sectionId?: SectionId): boolean {
  return Boolean(sectionId && carbonSectionIcons[sectionId]);
}

export function SectionCarbonIcon({
  className = "product-top-bar__carbon-section-icon",
  sectionId,
  iconTone
}: {
  className?: string;
  sectionId?: SectionId;
  iconTone?: string;
}) {
  const IconComponent = sectionId ? carbonSectionIcons[sectionId] : undefined;
  return IconComponent ? <IconComponent className={className} data-project-icon-tone={iconTone} /> : <Apps className={className} data-project-icon-tone={iconTone} />;
}
