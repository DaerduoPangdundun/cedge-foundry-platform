import { MACHINERY_RESOURCE_TYPE } from "#shared/machinery";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { Selection } from "../../../shared/types";

/** Preserve the loaded process identity so reloads reopen the governed resource. */
export function machineryWorkspaceRoute(href: string, projectId: string, resourceId: string): string {
  const url = new URL(href);
  url.searchParams.set("section", "machinery");
  url.searchParams.set("projectId", projectId);
  url.searchParams.set("resourceId", resourceId);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function machineryResourceFromSelection(selection: Selection): PlatformProjectResourceRecord | null {
  if (!selection?.payload || typeof selection.payload !== "object") return null;
  const payload = selection.payload as Record<string, unknown>;
  const nested = payload.resource;
  const candidate = nested && typeof nested === "object" ? nested as Record<string, unknown> : payload;
  return candidate.resourceType === MACHINERY_RESOURCE_TYPE && typeof candidate.resourceId === "string"
    && typeof candidate.projectId === "string" ? candidate as unknown as PlatformProjectResourceRecord : null;
}

export function machineryResourceIdFromLocation(): string | null {
  if (typeof window === "undefined") return null;
  return new URL(window.location.href).searchParams.get("resourceId")?.trim() || null;
}
