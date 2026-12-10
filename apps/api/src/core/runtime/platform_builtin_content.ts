import type { LogicFunctionDefinition } from "#shared/logic";
import type { PlatformProjectDefinition } from "#shared/projects";
import type {
  WorkshopDocumentSearchSource,
  WorkshopDraftRecord,
  WorkshopPublishedAppRecord
} from "#shared/workshop";
import type {
  PlatformProjectResourceFileContentResponse,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord
} from "../../platform/projects/platform_project_contract.js";
import type { FoundryPlatformOntologyContribution } from "../../presets/platform/foundry_platform_ontology.js";

export interface PlatformBuiltInProjectContent {
  definition: PlatformProjectDefinition;
  resources(): PlatformProjectResourceRecord[];
  files(projectId: string, resourceId: string): PlatformProjectResourceFileRecord[] | undefined;
  file(projectId: string, resourceId: string, fileId: string): PlatformProjectResourceFileRecord | null | undefined;
  readFile(appRoot: string, projectId: string, resourceId: string, fileId: string): Promise<PlatformProjectResourceFileContentResponse | null | undefined>;
  isFileResource(projectId: string, resourceId: string): boolean;
}

export interface WorkshopBuiltInDocumentChunk {
  id: string;
  sourceId: string;
  chunkNumber: number;
  pageNumber: number;
  heading: string;
  text: string;
  highlights: string[];
}

export interface WorkshopBuiltInDocumentSource extends WorkshopDocumentSearchSource {
  pdfUrl: string;
  sourceUrl: string;
  pageCount: number;
  projectId: string;
  resourceId: string;
  fileId: string;
}

export interface PlatformBuiltInWorkshopContent {
  draft: WorkshopDraftRecord;
  publishedApp: WorkshopPublishedAppRecord;
  documentChunks: readonly WorkshopBuiltInDocumentChunk[];
  documentSources: readonly WorkshopBuiltInDocumentSource[];
}

export interface PlatformBuiltInContent {
  project?: PlatformBuiltInProjectContent;
  workshop?: PlatformBuiltInWorkshopContent;
  logicFunctions?: readonly LogicFunctionDefinition[];
  ontology?: FoundryPlatformOntologyContribution;
}

let content: PlatformBuiltInContent = {};

// One server edition configures built-in content before runtime construction.
export function configurePlatformBuiltInContent(contribution: PlatformBuiltInContent): void {
  content = contribution;
}

export function platformBuiltInContent(): PlatformBuiltInContent {
  return content;
}
