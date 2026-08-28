import type { PlatformProjectResourceResponse } from "#shared/projects";
import { useEffect, useState } from "react";
import type { MapResourceBinding } from "../model/resource/mapResource";
import {
  MAP_RESOURCE_TYPE
} from "../model/resource/mapResource";
import { MAP_TEMPLATE_RESOURCE_TYPE } from "../model/templates/mapTemplate";
import { loadMapResourceWithRetry } from "../runtime/services/mapResourceService";

type LoadedMapInitialResource = {
  key: string;
  response: PlatformProjectResourceResponse;
};

export function mapInitialResourceKey(
  binding: MapResourceBinding
): string | null {
  return (
    [MAP_RESOURCE_TYPE, MAP_TEMPLATE_RESOURCE_TYPE]
      .includes(binding.resourceType ?? "")
    && binding.projectId
    && binding.resourceId
  )
    ? `${binding.projectId}\u0000${binding.resourceId}`
    : null;
}

export function useMapInitialResource({
  binding,
  invalidResourceMessage,
  key,
  onError,
  onLoading,
  reloadToken = 0
}: {
  binding: MapResourceBinding;
  invalidResourceMessage: string;
  key: string | null;
  onError: (error: string | null) => void;
  onLoading: (loading: boolean) => void;
  reloadToken?: number;
}): LoadedMapInitialResource | null {
  const [loaded, setLoaded] = useState<LoadedMapInitialResource | null>(null);

  useEffect(() => {
    if (!key || !binding.projectId || !binding.resourceId) {
      setLoaded(null);
      onError(null);
      onLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setLoaded(null);
    onError(null);
    onLoading(true);
    void loadMapResourceWithRetry(
      binding.projectId,
      binding.resourceId,
      controller.signal
    ).then((response) => {
      if (!controller.signal.aborted) setLoaded({ key, response });
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      onError(error instanceof Error ? error.message : invalidResourceMessage);
      onLoading(false);
    });
    return () => controller.abort();
  }, [
    binding.projectId,
    binding.resourceId,
    invalidResourceMessage,
    key,
    onError,
    onLoading,
    reloadToken
  ]);

  return loaded;
}
