import {createHash} from "node:crypto";
import {RUNTIME_NOTEPAD_RESOURCE_TYPE, parseNotepadDocumentContentEnvelope, notepadContentPlainText, type NotepadDocumentContentEnvelope} from "#shared/notepad";
import type {PlatformProjectAccessOptions, PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
export const notepadAuthorityDigest = (value: unknown): string => {
  const canonical = (item: unknown): unknown => Array.isArray(item) ? item.map(canonical) : item && typeof item === "object"
    ? Object.fromEntries(Object.entries(item).filter(([, entry]) => entry !== undefined).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, entry]) => [key, canonical(entry)])) : item;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
};
export const notepadDocumentError = (message = "Notepad document or current source authority is unavailable.", status = 403) => Object.assign(new Error(message), {status});
export interface NotepadDocumentPin {documentId: string; version: string; sha256: string}
export async function resolveNotepadDocumentAuthority(projects: PlatformProjectService, projectId: string, documentId: string, access: PlatformProjectAccessOptions) {
  if (!projects.getResource || !access.actor || !access.organizationId || !access.spaceId) throw notepadDocumentError();
  await projects.authorizeResource?.(projectId, documentId, "read", access);
  const {resource} = await projects.getResource(projectId, documentId, access);
  if (resource.projectId !== projectId || resource.resourceId !== documentId || resource.resourceType !== RUNTIME_NOTEPAD_RESOURCE_TYPE
    || !["active", "draft"].includes(resource.status)) throw notepadDocumentError();
  const content = parseNotepadDocumentContentEnvelope(resource.metadata?.content);
  if (!content) throw notepadDocumentError("Stored Notepad content is invalid.", 409);
  const pin: NotepadDocumentPin = {documentId, version: resource.updatedAt, sha256: notepadAuthorityDigest(content)};
  return {resource, content, pin};
}
export interface NotepadReferencePin {resourceId: string; resourceType: string; version: string; sha256: string}
export async function resolveNotepadReferenceAuthority(projects: PlatformProjectService, projectId: string, ids: readonly string[], access: PlatformProjectAccessOptions) {
  if (!projects.getResource || ids.length > 100) throw notepadDocumentError();
  const result = [];
  for (const resourceId of [...new Set(ids)].sort()) {
    await projects.authorizeResource?.(projectId, resourceId, "read", access);
    const {resource} = await projects.getResource(projectId, resourceId, access);
    if (resource.projectId !== projectId || resource.resourceId !== resourceId || !["active", "draft"].includes(resource.status)
      || !(resource.resourceType === RUNTIME_NOTEPAD_RESOURCE_TYPE || resource.resourceType === "upload-files" && resource.metadata?.notepadAiReference === true)) throw notepadDocumentError();
    const content: NotepadDocumentContentEnvelope | null = resource.resourceType === RUNTIME_NOTEPAD_RESOURCE_TYPE ? parseNotepadDocumentContentEnvelope(resource.metadata?.content) : null;
    const text = content ? notepadContentPlainText(content) : resource.metadata?.plainText;
    if (typeof text !== "string") throw notepadDocumentError("Reference has no governed readable text.", 422);
    const pin: NotepadReferencePin = {resourceId, resourceType: resource.resourceType, version: resource.updatedAt, sha256: notepadAuthorityDigest(content ?? text)};
    result.push({resource, text, pin});
  }
  return result;
}
