import {
  Apps,
  Catalog,
  ChartLine,
  ChartNetwork,
  ChatBot,
  Code,
  CodeReference,
  Cube,
  Dashboard,
  FlowStream,
  DataBase,
  DataVis_1,
  FlowModeler,
  Map as MapIcon,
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

type CarbonIconComponent = ComponentType<{ className?: string }>;

const carbonSectionIcons: Partial<Record<SectionId, CarbonIconComponent>> = {
  agentStudio: ChatBot,
  controlPanel: Settings,
  aipLogic: FlowModeler,
  analysis: DataVis_1,
  code: Code,
  developerConsole: CodeReference,
  dataConnection: DataBase,
  datasetPreview: DataBase,
  files: Catalog,
  marketplace: Store,
  map: MapIcon,
  modelStudio: Cube,
  notepad: Notebook,
  objectExplorer: Search,
  ontology: Cube,
  overview: Dashboard,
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
  sectionId
}: {
  className?: string;
  sectionId?: SectionId;
}) {
  const IconComponent = sectionId ? carbonSectionIcons[sectionId] : undefined;
  return IconComponent ? <IconComponent className={className} /> : <Apps className={className} />;
}
