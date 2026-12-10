import { useEffect, useState } from "react";
import type { Selection } from "../../../shared/types";
import { loadDatasetResource } from "../clients/datasetPreviewClient";
import { datasetResourceFromSelection } from "../domain/datasetPreviewModel";

/** Reload native Dataset links through the current project resource API. SQL
 * preview links keep their own resolver; a late response cannot change selection. */
export function useDatasetPreviewRouteResource(input: {
  projectId?: string;
  hasResource: boolean;
  onSelect: (selection: Selection) => void;
}) {
  const query = typeof window === "undefined" ? null : new URL(window.location.href).searchParams;
  const projectId = query?.get("projectId")?.trim();
  const resourceId = query?.get("resourceId")?.trim();
  const enabled = !input.hasResource && query?.get("section") === "datasetPreview" && !query?.get("sqlTable")
    && Boolean(projectId && resourceId && input.projectId === projectId);
  const [status, setStatus] = useState<"idle" | "loading" | "failed">("idle");
  const { onSelect } = input;
  useEffect(() => {
    if (!enabled || !projectId || !resourceId) { setStatus("idle"); return; }
    let cancelled = false;
    setStatus("loading");
    void loadDatasetResource({ projectId, resourceId }).then(resource => {
      if (cancelled) return;
      const selection: Selection = { type: "projectfile", id: resource.resourceId, payload: resource };
      if (!datasetResourceFromSelection(selection)) throw new Error("The requested resource is not a Dataset");
      setStatus("idle");
      onSelect(selection);
    }).catch(() => { if (!cancelled) setStatus("failed"); });
    return () => { cancelled = true; };
  }, [enabled, projectId, resourceId, onSelect]);
  return enabled ? status : "idle";
}
