import type { I18nApi, MessageKey } from "../../../i18n";
import type { FileExplorerRecord, Selection } from "../../../shared/types";
import {
  notepadContentFirstHeading,
  notepadContentPreview,
  type NotepadDocumentContent
} from "../runtime/notepadDocument";
import type { NotepadDocument } from "./notepadProjectResources";

export type NotepadDocumentView = "recents" | "createdByMe" | "favorites" | "all";
export type NotepadReferenceTone = "briefing" | "metrics" | "template";
export type NotepadDocumentPatch = Partial<NotepadDocument>;

export const notepadDocumentViews: Array<{ id: NotepadDocumentView; labelKey: MessageKey }> = [
  { id: "recents", labelKey: "notepad.viewRecents" },
  { id: "createdByMe", labelKey: "notepad.viewCreatedByMe" },
  { id: "favorites", labelKey: "notepad.viewFavorites" },
  { id: "all", labelKey: "notepad.viewAll" }
];

export const notepadReferenceExamples: Array<{
  tone: NotepadReferenceTone;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
}> = [
  {
    tone: "briefing",
    titleKey: "notepad.referenceBriefingTitle",
    descriptionKey: "notepad.referenceBriefingDescription"
  },
  {
    tone: "metrics",
    titleKey: "notepad.referenceMetricsTitle",
    descriptionKey: "notepad.referenceMetricsDescription"
  },
  {
    tone: "template",
    titleKey: "notepad.referenceTemplateTitle",
    descriptionKey: "notepad.referenceTemplateDescription"
  }
];

export function visibleNotepadDocuments(
  documents: NotepadDocument[],
  view: NotepadDocumentView
): NotepadDocument[] {
  const sorted = [...documents];
  if (view === "favorites") return sorted.filter((document) => document.aipAssist);
  return sorted;
}

export function notepadDocumentPath(
  document: NotepadDocument,
  projectContext: FileExplorerRecord | null,
  i18n: I18nApi
): string {
  const segments = [
    projectContext?.portfolio,
    projectContext?.name ?? document.projectName,
    i18n.t("notepad.title")
  ]
    .map((segment) => segment?.trim())
    .filter((segment): segment is string => Boolean(segment));
  return `/${segments.join("/")}`;
}

export function documentSummary(content: NotepadDocumentContent, i18n: I18nApi): string {
  const firstTextLine = notepadContentFirstHeading(content) ?? notepadContentPreview(content);
  return firstTextLine
    ? i18n.t("notepad.sourcePreview", { text: firstTextLine })
    : i18n.t("notepad.sourcePreviewEmpty");
}

export function documentPreview(content: NotepadDocumentContent, i18n: I18nApi): string {
  return notepadContentPreview(content) ?? i18n.t("notepad.emptyDocument");
}

export function uniqueNotepadDocumentId(title: string, documents: NotepadDocument[]): string {
  const base = slug(title);
  const ids = new Set(documents.map((document) => document.id));
  if (!ids.has(base)) return base;
  let index = 2;
  while (ids.has(`${base}-${index}`)) index += 1;
  return `${base}-${index}`;
}

export function selectedNotepadResourceId(selection: Selection, projectId: string): string | null {
  if (!selection || typeof selection.payload !== "object" || selection.payload === null || Array.isArray(selection.payload)) return null;
  const payload = selection.payload as Record<string, unknown>;
  const resource = typeof payload.resource === "object" && payload.resource !== null && !Array.isArray(payload.resource)
    ? payload.resource as Record<string, unknown>
    : payload;
  const selectedProjectId = textValue(payload.projectId) ?? textValue(resource.projectId);
  const resourceId = textValue(payload.resourceId) ?? textValue(resource.resourceId);
  const resourceType = textValue(payload.resourceType) ?? textValue(resource.resourceType);
  if (selectedProjectId !== projectId || resourceType !== "runtime-notepad" || !resourceId) return null;
  return resourceId;
}

function slug(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "untitled-document";
}

function textValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
