import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  WorkshopDocumentSearchSource,
  WorkshopDraftRecord,
  WorkshopPublishedAppRecord
} from "#shared/workshop";
import { WORKSHOP_RESOURCE_TYPE, normalizeWorkshopDraftPayload } from "#shared/workshop";
import {
  OFFICIAL_DEMO_PROJECT_ID,
  OFFICIAL_DEMO_WORKSHOP_DOCUMENT_FILES,
  OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID,
  officialDemoProjectResourceFileUrl
} from "#shared/projects";

export interface OfficialDemoWorkshopDocumentChunk {
  id: string;
  sourceId: string;
  chunkNumber: number;
  pageNumber: number;
  heading: string;
  text: string;
  highlights: string[];
}

export interface OfficialDemoWorkshopDocumentSource extends WorkshopDocumentSearchSource {
  pdfUrl: string;
  sourceUrl: string;
  pageCount: number;
  projectId: string;
  resourceId: string;
  fileId: string;
}

const OFFICIAL_DEMO_WORKSHOP_ASSET_DIR = join(process.cwd(), "apps", "foundry-web", "public", "assets", "demo-workshop");

export const OFFICIAL_DEMO_WORKSHOP_DOCUMENT_SEARCH_SOURCES: OfficialDemoWorkshopDocumentSource[] =
  OFFICIAL_DEMO_WORKSHOP_DOCUMENT_FILES.map((file) => ({
    id: file.sourceId,
    title: file.title,
    fileName: file.fileName,
    pdfUrl: officialDemoProjectResourceFileUrl(OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID, file.fileId),
    sourceUrl: file.sourceUrl,
    pageCount: file.pageCount,
    projectId: OFFICIAL_DEMO_PROJECT_ID,
    resourceId: OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID,
    fileId: file.fileId
  }));

function readOfficialDemoWorkshopDocumentChunks(fileName: string): OfficialDemoWorkshopDocumentChunk[] {
  const parsed = JSON.parse(readFileSync(join(OFFICIAL_DEMO_WORKSHOP_ASSET_DIR, fileName), "utf8")) as Partial<OfficialDemoWorkshopDocumentChunk>[];
  if (!Array.isArray(parsed)) throw new Error(`invalid official demo Workshop document chunk asset: ${fileName}`);
  return parsed.map((chunk) => {
    if (
      typeof chunk.id !== "string" ||
      typeof chunk.sourceId !== "string" ||
      typeof chunk.heading !== "string" ||
      typeof chunk.text !== "string" ||
      typeof chunk.chunkNumber !== "number" ||
      typeof chunk.pageNumber !== "number" ||
      !Array.isArray(chunk.highlights)
    ) {
      throw new Error(`invalid official demo Workshop document chunk asset: ${fileName}`);
    }
    return {
      id: chunk.id,
      sourceId: chunk.sourceId,
      chunkNumber: chunk.chunkNumber,
      pageNumber: chunk.pageNumber,
      heading: chunk.heading,
      text: chunk.text,
      highlights: chunk.highlights.filter((highlight): highlight is string => typeof highlight === "string" && highlight.trim().length > 0)
    };
  });
}

function readOfficialDemoWorkshopDraft(fileName: string): WorkshopDraftRecord {
  const parsed = JSON.parse(readFileSync(join(OFFICIAL_DEMO_WORKSHOP_ASSET_DIR, fileName), "utf8")) as Partial<WorkshopDraftRecord>;
  if (
    typeof parsed.draftId !== "string" ||
    typeof parsed.appId !== "string" ||
    parsed.projectId !== OFFICIAL_DEMO_PROJECT_ID ||
    typeof parsed.resourceId !== "string" ||
    parsed.resourceType !== WORKSHOP_RESOURCE_TYPE ||
    parsed.projectBinding?.projectId !== OFFICIAL_DEMO_PROJECT_ID ||
    parsed.projectBinding?.resourceId !== parsed.resourceId ||
    parsed.projectBinding?.resourceType !== WORKSHOP_RESOURCE_TYPE ||
    typeof parsed.title !== "string" ||
    typeof parsed.purpose !== "string" ||
    !parsed.payload ||
    typeof parsed.payload !== "object" ||
    typeof parsed.createdAt !== "string" ||
    typeof parsed.updatedAt !== "string" ||
    typeof parsed.savedBy !== "string" ||
    typeof parsed.version !== "number"
  ) {
    throw new Error(`invalid official demo Workshop draft asset: ${fileName}`);
  }
  return {
    ...parsed,
    payload: normalizeWorkshopDraftPayload(parsed.payload, {
      strict: true,
      fallbackTitle: parsed.title,
      fallbackProjectId: parsed.projectId,
      fallbackPurpose: parsed.purpose,
    }),
  } as WorkshopDraftRecord;
}

export const OFFICIAL_DEMO_WORKSHOP_DOCUMENT_SEARCH_CHUNKS: OfficialDemoWorkshopDocumentChunk[] =
  readOfficialDemoWorkshopDocumentChunks("official-demo-workshop-document-chunks.json");

export const OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT: WorkshopDraftRecord =
  readOfficialDemoWorkshopDraft("official-demo-halloween-rag-workshop-draft.json");

export const OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_PUBLISHED_APP: WorkshopPublishedAppRecord = {
  ...OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT,
  publishedAt: "2026-06-21T00:00:00.000Z",
  publishedBy: "official-demo",
  draftVersion: OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT.version,
  version: 1,
  notes: "Built-in official demo app for the Halloween Edition RAG walkthrough.",
  sharePolicy: {
    mode: "project_members",
    inheritedProjectAccess: true,
    members: [],
    updatedAt: "2026-06-21T00:00:00.000Z",
    updatedBy: "official-demo"
  },
  auditTrail: [{
    eventId: "official-demo-halloween-rag-workshop-published",
    eventType: "published",
    at: "2026-06-21T00:00:00.000Z",
    actor: "official-demo",
    message: "Built-in Workshop app was published.",
    draftVersion: OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT.version,
    version: 1
  }],
  versionHistory: [{
    version: 1,
    draftVersion: OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT.version,
    title: OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT.title,
    purpose: OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT.purpose,
    payload: OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT.payload,
    publishedAt: "2026-06-21T00:00:00.000Z",
    publishedBy: "official-demo",
    notes: "Built-in official demo app for the Halloween Edition RAG walkthrough."
  }]
};
