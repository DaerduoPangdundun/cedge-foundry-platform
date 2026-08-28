import { useCallback, useRef, useState } from "react";
import type { MapResourceBinding } from "../model/resource/mapResource";
import { useMapInitialResource } from "./useMapInitialResource";

export function useMapInitialResourceRecovery({
  binding,
  invalidResourceMessage,
  resourceKey
}: {
  binding: MapResourceBinding;
  invalidResourceMessage: string;
  resourceKey: string | null;
}) {
  const restoredResourceIdRef = useRef<string | null>(null);
  const [resourceLoading, setResourceLoading] = useState(Boolean(resourceKey));
  const [resourceError, setResourceError] = useState<string | null>(null);
  const [initialResourceFailure, setInitialResourceFailure] = useState<string | null>(null);
  const [resourceReloadToken, setResourceReloadToken] = useState(0);
  const [catalogReloadToken, setCatalogReloadToken] = useState(0);
  const handleInitialResourceError = useCallback((error: string | null) => {
    setInitialResourceFailure(error);
    setResourceError(error);
  }, []);
  const loadedInitialResource = useMapInitialResource({
    binding,
    invalidResourceMessage,
    key: resourceKey,
    onError: handleInitialResourceError,
    onLoading: setResourceLoading,
    reloadToken: resourceReloadToken
  });
  const markInitialResourceFailure = useCallback((message: string) => {
    setInitialResourceFailure(message);
    setResourceError(message);
    setResourceLoading(false);
  }, []);
  const markInitialResourceRestored = useCallback((resourceId: string) => {
    restoredResourceIdRef.current = resourceId;
    setInitialResourceFailure(null);
    setResourceLoading(false);
  }, []);
  const retryInitialResource = useCallback(() => {
    restoredResourceIdRef.current = null;
    setInitialResourceFailure(null);
    setResourceError(null);
    setResourceLoading(true);
    setResourceReloadToken((current) => current + 1);
    setCatalogReloadToken((current) => current + 1);
  }, []);

  return {
    catalogReloadToken,
    loadedInitialResource,
    markInitialResourceFailure,
    markInitialResourceRestored,
    resourceError,
    resourceLoading,
    resourceUnavailable: Boolean(resourceKey && initialResourceFailure && !resourceLoading),
    restoredResourceIdRef,
    retryInitialResource,
    setResourceError,
    setResourceLoading
  };
}
