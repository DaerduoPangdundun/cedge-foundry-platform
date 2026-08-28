import {
  DEFAULT_WORKSHOP_DOCUMENT_DATASET_ID,
  DEFAULT_WORKSHOP_DOCUMENT_QUERY
} from "#shared/workshop";
import { OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID } from "#shared";
import type { WorkshopDataSource } from "../workshopTypes";

export const defaultDocumentSearchQuery = DEFAULT_WORKSHOP_DOCUMENT_QUERY;

export const documentSearchWorkshopDataSource: WorkshopDataSource = {
  id: DEFAULT_WORKSHOP_DOCUMENT_DATASET_ID,
  name: "Official demo workshop documents",
  sourceType: "dataset",
  system: "Project resource",
  status: "added",
  rowCount: 0,
  connectionDetails: [
    "media_reference",
    "extracted_text",
    "embedding"
  ],
  outputs: ["WorkshopDocumentSearchResult"],
  outputMappings: ["WorkshopDocumentSearchResult"],
  sourceRid: OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID
};

export function normalizedTerms(value: string): string[] {
  return normalizedText(value)
    .split(/\s+/)
    .filter((term) => term.length > 2)
    .map((term) => term === "deicing" ? "icing" : term);
}

function normalizedText(value: string): string {
  return value
    .toLocaleLowerCase()
    .replace(/de-icing/g, "deicing")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
