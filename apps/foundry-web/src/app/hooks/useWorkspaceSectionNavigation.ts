import { useCallback, useEffect, useRef, useState } from "react";
import { clearObjectExplorerTargetParams } from "../../features/object-explorer/public/objectExplorerPublic";
import { clearSqlStudioPublishedFunctionRouteTarget } from "../../features/sql-studio/model/sqlStudioRoute";
import { aipLogicModeUrl, clearAipLogicSourceRouteTarget, parseAipLogicRouteTarget } from "../../shared/aip-logic-route";
import type { SectionId } from "../../shared/types";
import { sectionFromRouteValue } from "../../shared/section-registry";
import { legacyCadWorkspaceRedirectPath } from "../../shared/cad-workspace-route";
import { clearCodeRepositoryRouteTarget } from "../../shared/code-repository-route";
import { ONTOLOGY_BRANCH_ROUTE_PARAM, ontologyWorkspacePath, parseOntologyCanonicalRoute } from "../../shared/ontology-route";
import {
  projectIdFromWorkspaceRoute,
  workspaceHistoryStateWithProjectId
} from "../../shared/workspace-route-state";

function sectionFromUrl(): SectionId {
  if (typeof window === "undefined") return "overview";
  if (legacyCadWorkspaceRedirectPath(window.location.href)) return "cad";
  const url = new URL(window.location.href);
  if (parseAipLogicRouteTarget(url)) return "aipLogic";
  if (parseOntologyCanonicalRoute(url)) return "ontology";
  const pathSection = url.pathname.replace(/^\/foundry\/?/, "").split("/")[0];
  const raw = url.searchParams.get("section") ?? url.searchParams.get("app") ?? url.hash.replace(/^#\/?/, "") ?? pathSection;
  if (raw === "ontology") return "overview";
  return sectionFromRouteValue(raw) ?? "overview";
}

function syncSectionNavigationUrl(section: SectionId): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (section !== "ontology") url.searchParams.delete(ONTOLOGY_BRANCH_ROUTE_PARAM);
  if (section !== "sqlStudio") clearSqlStudioPublishedFunctionRouteTarget(url);
  if (section !== "aipLogic") clearAipLogicSourceRouteTarget(url);
  if (section !== "cad") {
    url.searchParams.delete("modelingSessionId");
    url.searchParams.delete("cadDrawingResourceId");
    url.searchParams.delete("cadDrawingSha256");
  }
  const routeProjectId = projectIdFromWorkspaceRoute(window.location.href, window.history.state);
  const ontologyRoute = parseOntologyCanonicalRoute(url);
  const removedLegacyOntologyRoute = !ontologyRoute && url.searchParams.get("section") === "ontology";
  if (removedLegacyOntologyRoute) {
    [
      "objectTypeId",
      "objectTypeTab",
      "actionTypeId",
      "actionTypeTab",
      "functionId",
      "functionTab",
      "linkTypeId",
      "returnObjectTypeId",
      "ontologyResourceType",
      "ontologyResourceId",
      "ontologyCategory",
      "sourceMappingId",
      "ontologyView",
      "ontologyReview"
    ].forEach((key) => url.searchParams.delete(key));
  }
  if (section !== "aipLogic" && parseAipLogicRouteTarget(url)) {
    url.pathname = "/foundry/";
  }
  if (section !== "ontology" && ontologyRoute) {
    url.pathname = "/foundry/";
    url.search = "";
  }
  if (section === "ontology") {
    if (!ontologyRoute) {
      url.pathname = ontologyWorkspacePath(routeProjectId);
      url.search = "";
      url.hash = "";
    }
    url.searchParams.delete("section");
    url.searchParams.delete("projectId");
    const state = workspaceHistoryStateWithProjectId(window.history.state, routeProjectId);
    window.history.replaceState(state, "", `${url.pathname}${url.search}${url.hash}`);
    return;
  }
  url.searchParams.set("section", section);
  if (routeProjectId) {
    url.searchParams.set("projectId", routeProjectId);
  } else {
    url.searchParams.delete("projectId");
  }
  const state = workspaceHistoryStateWithProjectId(window.history.state, routeProjectId);
  if (section === "aipLogic" && !parseAipLogicRouteTarget(url)) {
    const aipLogicUrl = new URL(aipLogicModeUrl(url, "home"), window.location.href);
    if (routeProjectId) {
      aipLogicUrl.searchParams.set("projectId", routeProjectId);
    } else {
      aipLogicUrl.searchParams.delete("projectId");
    }
    window.history.replaceState(state, "", `${aipLogicUrl.pathname}${aipLogicUrl.search}${aipLogicUrl.hash}`);
    return;
  }
  if (section !== "aipLogic") url.searchParams.delete("mode");
  if (section !== "controlPanel") {
    url.searchParams.delete("controlPanelView");
    url.searchParams.delete("controlPanelModule");
  }
  if (section !== "datasetPreview") {
    url.searchParams.delete("datasetTab");
    url.searchParams.delete("datasetCompare");
  }
  if (section !== "dataConnection") url.searchParams.delete("sourceCatalog");
  if (section === "files") {
    ["sourceId", "sourceTab", "syncId"].forEach((key) => url.searchParams.delete(key));
  }
  if (section !== "objectExplorer") clearObjectExplorerTargetParams(url.searchParams);
  if (section !== "workflowLineage") {
    [
      "workflowLineageMode",
      "workflowLineageView",
      "workflowLineageWorkshopDraftId",
      "workflowLineageFocusResourceId",
      "workflowLineageArtifactId",
      "workflowLineageEntrySource",
      "openSavedGraph",
      "resumeDraft"
    ].forEach((param) => url.searchParams.delete(param));
  }
  if (section !== "vertex") {
    url.searchParams.delete("vertexGraphId");
  }
  if (section !== "workshop") url.searchParams.delete("freeApp");
  if (section !== "code") {
    url.searchParams.delete("freeApplicationResourceId");
    clearCodeRepositoryRouteTarget(url);
  }
  const resourceType = url.searchParams.get("resourceType");
  const isMapResource = resourceType === "runtime-map"
    || resourceType === "runtime-map-template"
    || resourceType === "runtime-map-layer";
  if (
    (isMapResource && section !== "map")
    || (section === "map" && resourceType && !isMapResource)
  ) {
    ["resourceId", "resourceType", "resourceName", "mapLayerReturn"].forEach(
      (key) => url.searchParams.delete(key)
    );
  }
  window.history.replaceState(state, "", `${url.pathname}${url.search}${url.hash}`);
}

export function useWorkspaceSectionNavigation(options: {
  onPopStateSection?: (section: SectionId) => void;
} = {}) {
  const [section, setSection] = useState<SectionId>(() => sectionFromUrl());
  const onPopStateSectionRef = useRef(options.onPopStateSection);

  useEffect(() => {
    onPopStateSectionRef.current = options.onPopStateSection;
  }, [options.onPopStateSection]);

  useEffect(() => {
    syncSectionNavigationUrl(section);
  }, [section]);

  useEffect(() => {
    function handlePopState() {
      const nextSection = sectionFromUrl();
      if (nextSection === "cad" && legacyCadWorkspaceRedirectPath(window.location.href)) syncSectionNavigationUrl(nextSection);
      onPopStateSectionRef.current?.(nextSection);
      setSection(nextSection);
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const navigateToSection = useCallback((nextSection: SectionId) => {
    const target = nextSection === "workshop" && typeof window !== "undefined" && legacyCadWorkspaceRedirectPath(window.location.href)
      ? "cad" : nextSection;
    syncSectionNavigationUrl(target);
    setSection(target);
  }, []);

  return {
    navigateToSection,
    section
  };
}
