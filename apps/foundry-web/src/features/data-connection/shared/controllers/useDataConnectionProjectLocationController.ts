import { useEffect, useMemo, useState } from "react";
import type {
  FileExplorerRecord,
  PlatformProjectResourceRecord
} from "../../../../shared/types";
import {
  DATA_CONNECTION_PROJECT_LOCATION_RESOURCE_TYPES,
  loadDataConnectionProjectResources
} from "../services/dataConnectionClient";
import { sourceProjectLocationItems } from "../domain/projectLocationModel";

export function useDataConnectionProjectLocationController({
  currentProjectId,
  project
}: {
  currentProjectId: string | null;
  project: FileExplorerRecord | null;
}) {
  const [resources, setResources] = useState<PlatformProjectResourceRecord[]>([]);
  const projectLocationItems = useMemo(
    () => project ? sourceProjectLocationItems(project, resources) : [],
    [project, resources]
  );

  useEffect(() => {
    if (!currentProjectId) {
      setResources([]);
      return undefined;
    }
    const controller = new AbortController();
    setResources([]);
    loadDataConnectionProjectResources(currentProjectId, {
      resourceTypes: DATA_CONNECTION_PROJECT_LOCATION_RESOURCE_TYPES,
      signal: controller.signal
    })
      .then((response) => {
        if (!controller.signal.aborted) setResources(response.items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setResources([]);
      });
    return () => {
      controller.abort();
    };
  }, [currentProjectId]);

  return {
    projectLocationItems,
    resources
  };
}
