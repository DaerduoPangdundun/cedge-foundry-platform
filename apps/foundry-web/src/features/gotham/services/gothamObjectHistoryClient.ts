import type { PlatformApplicationSummary } from "#shared/applications";
import type {
  PlatformObjectHistoryReadOptions,
  PlatformObjectHistoryResponse
} from "#shared/objects";
import { apiGet } from "../../../shared/api";
import { withProjectResourceQuery } from "../../../shared/project-query";
import {
  operationalWorkshopBinding,
  type OperationalObjectFocus
} from "../../operational-app/model/operationalApplication";

export function gothamObjectHistoryPath(
  application: PlatformApplicationSummary,
  focus: OperationalObjectFocus,
  query: PlatformObjectHistoryReadOptions = {}
): string | null {
  const binding = operationalWorkshopBinding(application);
  if (!binding) return null;
  const path = withProjectResourceQuery(
    `/api/objects/${encodeURIComponent(focus.objectTypeId)}/${encodeURIComponent(focus.objectId)}/history`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
  const url = new URL(path, "http://localhost");
  const limit = query.limit ?? 20;
  url.searchParams.set("limit", String(Math.max(1, Math.min(Math.floor(limit), 100))));
  if (query.from) url.searchParams.set("from", query.from);
  if (query.to) url.searchParams.set("to", query.to);
  if (query.cursor) url.searchParams.set("cursor", query.cursor);
  const objectSetId = query.objectSetId ?? focus.objectSetId;
  if (objectSetId) url.searchParams.set("objectSetId", objectSetId);
  return `${url.pathname}${url.search}`;
}

export function gothamObjectHistoryMatchesFocus(
  history: PlatformObjectHistoryResponse,
  focus: OperationalObjectFocus
): boolean {
  return history.objectTypeId === focus.objectTypeId && history.objectId === focus.objectId;
}

export async function loadGothamObjectHistory(
  application: PlatformApplicationSummary,
  focus: OperationalObjectFocus,
  signal?: AbortSignal,
  query?: PlatformObjectHistoryReadOptions
): Promise<PlatformObjectHistoryResponse> {
  const path = gothamObjectHistoryPath(application, focus, query);
  if (!path) throw new Error("The selected application does not have a supported object-history binding.");
  return apiGet<PlatformObjectHistoryResponse>(path, { signal });
}
