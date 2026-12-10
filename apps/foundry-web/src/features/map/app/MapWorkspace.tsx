import { Spinner } from "@blueprintjs/core";
import type { PlatformApplicationsResponse } from "#shared/applications";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Selection } from "../../../shared/types";
import { apiGet } from "../../../shared/api";
import { withProjectIdQuery } from "../../../shared/project-query";
import { useProductApplicationHome } from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import { MapLayerEditor } from "../components/layer-editor/MapLayerEditor";
import {
  mapLayerEditorBinding,
  mapLayerEditorReturnUrl,
  mapLayerEditorUrl,
  type MapLayerEditorBinding
} from "../model/overlays/mapLayerEditorModel";
import {
  MAP_RESOURCE_TYPE,
  mapResourceBinding,
  readRecentMapResourceId,
  savedMapResourceUrl,
  selectRestorableMapResource,
  writeRecentMapResourceId,
  type MapResourceBinding
} from "../model/resource/mapResource";
import { MAP_TEMPLATE_RESOURCE_TYPE } from "../model/templates/mapTemplate";
import { mapProjectScope } from "../runtime/services/mapObjectRecordService";
import { loadMapResources } from "../runtime/services/mapResourceService";
import { MapApp } from "./MapApp";

export function MapWorkspace({
  applicationRegistry,
  preferredProjectId
}: {
  applicationRegistry?: PlatformApplicationsResponse | null;
  preferredProjectId?: string;
  selection: Selection;
}) {
  const { projectId } = mapProjectScope(window.location.search, preferredProjectId);
  return (
    <ProjectMapWorkspace
      key={projectId ?? ""}
      applicationRegistry={projectId ? null : applicationRegistry}
      projectId={projectId}
    />
  );
}

function ProjectMapWorkspace({
  applicationRegistry,
  projectId
}: {
  applicationRegistry?: PlatformApplicationsResponse | null;
  projectId?: string;
}) {
  const i18n = useI18n();
  const search = window.location.search;
  const [editorBinding, setEditorBinding] = useState<MapLayerEditorBinding | null>(
    () => mapLayerEditorBinding(null, search)
  );
  const explicitMapBinding = useMemo(() => {
    const binding = mapResourceBinding(search, projectId);
    return binding.projectId
      && binding.resourceId
      && [MAP_RESOURCE_TYPE, MAP_TEMPLATE_RESOURCE_TYPE].includes(binding.resourceType ?? "")
      ? binding
      : null;
  }, [projectId, search]);
  const [projectApplicationRegistry, setProjectApplicationRegistry] = useState<
    PlatformApplicationsResponse | null
  >(applicationRegistry ?? null);
  const [resolvedMapBinding, setResolvedMapBinding] = useState<MapResourceBinding | null>(
    explicitMapBinding
  );
  const [applicationHome, setApplicationHome] = useState(false);
  const [applicationHomeEpoch, setApplicationHomeEpoch] = useState(0);
  const [resolvingMap, setResolvingMap] = useState(Boolean(
    !editorBinding && !explicitMapBinding && projectId
  ));
  const openApplicationHome = useCallback(() => {
    setEditorBinding(null);
    setResolvedMapBinding(null);
    setResolvingMap(false);
    setApplicationHome(true);
    setApplicationHomeEpoch((current) => current + 1);
  }, []);
  useProductApplicationHome(openApplicationHome);

  useEffect(() => {
    if (!projectId) {
      setProjectApplicationRegistry(applicationRegistry ?? null);
      return undefined;
    }
    const controller = new AbortController();
    void apiGet<PlatformApplicationsResponse>(
      withProjectIdQuery("/api/apps?limit=50", projectId),
      { signal: controller.signal }
    ).then((response) => {
      if (!controller.signal.aborted) {
        setProjectApplicationRegistry(response);
      }
    }).catch(() => undefined);
    return () => controller.abort();
  }, [applicationRegistry, projectId]);

  useEffect(() => {
    if (applicationHome || editorBinding || explicitMapBinding || !projectId) {
      setResolvingMap(false);
      return undefined;
    }
    const controller = new AbortController();
    setResolvingMap(true);
    void loadMapResources(projectId, controller.signal)
      .then((resources) => {
        if (controller.signal.aborted) return;
        const recentResourceId = readRecentMapResourceId(window.localStorage, projectId);
        const resource = selectRestorableMapResource(resources, recentResourceId);
        if (!resource) {
          setResolvedMapBinding(null);
          return;
        }
        writeRecentMapResourceId(window.localStorage, projectId, resource.resourceId);
        window.history.replaceState(
          window.history.state,
          "",
          savedMapResourceUrl(window.location.href, resource)
        );
        setResolvedMapBinding({
          projectId,
          resourceId: resource.resourceId,
          resourceName: resource.name,
          resourceType: MAP_RESOURCE_TYPE
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResolvedMapBinding(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setResolvingMap(false);
      });
    return () => controller.abort();
  }, [applicationHome, editorBinding, explicitMapBinding, projectId]);

  useEffect(() => {
    if (!editorBinding) return;
    window.history.replaceState(
      window.history.state,
      "",
      mapLayerEditorUrl(window.location.href, editorBinding)
    );
  }, [editorBinding]);

  if (editorBinding) {
    return (
      <MapLayerEditor
        binding={editorBinding}
        onExit={() => {
          const returnUrl = mapLayerEditorReturnUrl(window.location.href);
          if (returnUrl) {
            window.history.replaceState(window.history.state, "", returnUrl);
            setEditorBinding(null);
            return;
          }
          const url = new URL(window.location.href);
          ["projectId", "resourceId", "resourceType", "resourceName"].forEach(
            (key) => url.searchParams.delete(key)
          );
          window.history.replaceState(
            window.history.state,
            "",
            `${url.pathname}?${url.searchParams.toString()}${url.hash}`
          );
          setEditorBinding(null);
        }}
      />
    );
  }
  if (resolvingMap) {
    return (
      <section className="map-workspace-loading" aria-label={i18n.t("map.loading")}>
        <Spinner size={28} />
        <span>{i18n.t("map.loading")}</span>
      </section>
    );
  }
  const resourceBinding = applicationHome ? undefined : explicitMapBinding ?? resolvedMapBinding ?? undefined;
  const mapKey = resourceBinding ? `resource:${resourceBinding.resourceId}` : `application-home:${applicationHomeEpoch}`;
  return (
    <MapApp
      key={mapKey}
      applicationRegistry={projectApplicationRegistry}
      preferredProjectId={projectId}
      resourceBinding={resourceBinding}
    />
  );
}
