import { ontologyScopedResourceKey } from "#shared/ontology";
import { useEffect, useMemo } from "react";
import { ontologyLinkReturnTargetForRoute, ontologyRoutePathWithBranch, parseOntologyCanonicalRoute } from "../../shared/ontology-route";
import { projectReferenceMatchesFileRecord } from "../../shared/project-records";
import { projectBindingFromUnknown } from "../../shared/project-binding-model";
import type {
  ActionDetailTab, FileExplorerRecord, FoundryData, FunctionDetailTab, LinkDetailTab,
  ObjectDetailTab, OntologyManagerView, OntologyResourceCategory, SectionId, Selection
} from "../../shared/types";
import {
  isAmbiguousOntologyResourceRoute,
  ontologyActionDetailTabForRoute,
  ontologyActionTypeRoutePath,
  ontologyAuxiliaryResourceRoutePath,
  ontologyCreateSelectionMatchesRoute,
  ontologyFunctionDetailTabForRoute,
  ontologyFunctionRoutePath,
  ontologyLinkDetailTabForRoute,
  ontologyLinkTypeRoutePath,
  ontologyManagerViewRoutePath,
  ontologyObjectDetailTabForRoute,
  ontologyObjectTypeRoutePath,
  ontologyResourceCategoryRoutePath,
  ontologyResourceRouteProblem,
  ontologyRouteHasResourceTarget,
  ontologyRoutePathWithoutResourceSelection,
  ontologySourceMappingRoutePath,
  selectionForOntologyRoute,
  type OntologyRouteDependency
} from "../AppModel";

import type { OntologyWorkingCatalogState } from "../../shared/use-ontology-working-catalog";

type OntologyWorkspaceRouteOptions = {
  workingOntologyCatalog?: OntologyWorkingCatalogState;
  section: SectionId;
  projectContext: FileExplorerRecord | null;
  ontologyBranchId: string;
  runtimeScopeLoaded: boolean;
  loadFailed: boolean;
  data: FoundryData;
  effectiveData: FoundryData;
  contextualObjectTypeId: string | null;
  selectedObjectTypeId?: string;
  selectedFunctionId?: string;
  ontologyRouteDependencySettled: (dependency: OntologyRouteDependency) => boolean;
  ontologyView: OntologyManagerView;
  selection: Selection;
  objectDetailTab: ObjectDetailTab;
  actionDetailTab: ActionDetailTab;
  functionDetailTab: FunctionDetailTab;
  linkDetailTab: LinkDetailTab;
  setOntologyView: (view: OntologyManagerView) => void;
  setSelection: (selection: Selection) => void;
  setObjectDetailTab: (tab: ObjectDetailTab) => void;
  setActionDetailTab: (tab: ActionDetailTab) => void;
  setFunctionDetailTab: (tab: FunctionDetailTab) => void;
  setLinkDetailTab: (tab: LinkDetailTab) => void;
};

export function useOntologyWorkspaceRoute({
  section, projectContext, ontologyBranchId, runtimeScopeLoaded, loadFailed, data, effectiveData,
  workingOntologyCatalog,
  contextualObjectTypeId, selectedObjectTypeId, selectedFunctionId, ontologyRouteDependencySettled,
  ontologyView, selection, objectDetailTab, actionDetailTab, functionDetailTab, linkDetailTab,
  setOntologyView, setSelection, setObjectDetailTab, setActionDetailTab, setFunctionDetailTab, setLinkDetailTab
}: OntologyWorkspaceRouteOptions) {
  const ontologyRouteHref = section === "ontology" && typeof window !== "undefined" ? window.location.href : null;
  const ontologyRoute = ontologyRouteHref ? parseOntologyCanonicalRoute(ontologyRouteHref) : null;
  const ontologyRouteMatchesProject = !ontologyRoute?.projectId || Boolean(
    projectContext && projectReferenceMatchesFileRecord(projectContext, ontologyRoute.projectId)
  );
  const workingStatus = workingOntologyCatalog?.status;
  const workingScopeUnavailable = workingStatus === "loading" || workingStatus === "loadFailed";
  const ontologyRouteScopeLoaded = runtimeScopeLoaded && ontologyRouteMatchesProject && !workingScopeUnavailable;
  const routeMappings = effectiveData.ontologyCatalog?.sourceMappings;
  const selectedBinding = projectBindingFromUnknown(selection?.payload);
  const routeBinding = ontologyRoute?.binding;
  const sameObjectBinding = !routeBinding || (selectedBinding?.resourceId === routeBinding.resourceId
    && (!routeBinding.resourceType || selectedBinding?.resourceType === routeBinding.resourceType));
  const ontologyRouteSelection = useMemo(() => {
    if (!ontologyRouteHref || !ontologyRouteScopeLoaded) return null;
    return selectionForOntologyRoute(
      effectiveData.ontology?.objectTypes ?? [],
      effectiveData.actions?.actionTypes ?? [],
      effectiveData.ontology?.links ?? [],
      ontologyRouteHref,
      effectiveData.logic?.functions ?? [],
      effectiveData.ontology,
      routeMappings ?? []
    );
  }, [
    effectiveData.actions?.actionTypes,
    effectiveData.logic?.functions,
    effectiveData.ontology,
    routeMappings,
    ontologyRouteHref,
    ontologyRouteScopeLoaded
  ]);
  const sameResolvedBinding = ontologyScopedResourceKey(selectedBinding ?? {}) === ontologyScopedResourceKey(
    projectBindingFromUnknown(ontologyRouteSelection?.payload) ?? {}
  );
  const ambiguousResource = Boolean(ontologyRouteScopeLoaded && !ontologyRouteSelection && ontologyRoute
    && effectiveData.ontology && isAmbiguousOntologyResourceRoute(ontologyRoute, effectiveData.ontology));
  const ontologyResourceProblem = ontologyResourceRouteProblem({
    route: ontologyRoute,
    ambiguousResource,
    resourceResolved: Boolean(
      ontologyRouteSelection
      || (!ambiguousResource && ontologyRoute?.resourceType === "objectType" && selectedObjectTypeId === ontologyRoute.resourceId && sameObjectBinding)
      || (ontologyRoute?.resourceType === "function" && selectedFunctionId === ontologyRoute.resourceId)
    ),
    scope: ontologyRouteScopeLoaded ? "ready" : ontologyRouteMatchesProject && (loadFailed || workingStatus === "loadFailed")
      ? "loadFailed" : "loading",
    data,
    dependencySettled: ontologyRouteDependencySettled
  });
  useEffect(() => {
    const routeSelection = ontologyRouteSelection;
    if (!ontologyRouteHref || !routeSelection) return;
    if (ontologyCreateSelectionMatchesRoute(selection, routeSelection)) return;
    if (
      contextualObjectTypeId
      && routeSelection.type === "objectType"
      && routeSelection.id === contextualObjectTypeId
    ) return;
    const bindingMatters = routeSelection.type === "link" || routeSelection.type === "objectType" || routeSelection.type === "ontologyProperty";
    const sameBinding = !bindingMatters || sameResolvedBinding;
    if (selection?.type === routeSelection.type && selection.id === routeSelection.id && sameBinding) return;
    setOntologyView("resources");
    setObjectDetailTab(routeSelection.type === "objectType"
      ? ontologyObjectDetailTabForRoute(ontologyRouteHref)
      : "overview");
    setActionDetailTab(routeSelection.type === "actionType"
      ? ontologyActionDetailTabForRoute(ontologyRouteHref)
      : "overview");
    setFunctionDetailTab(routeSelection.type === "function"
      ? ontologyFunctionDetailTabForRoute(ontologyRouteHref)
      : "overview");
    setLinkDetailTab(routeSelection.type === "link"
      ? ontologyLinkDetailTabForRoute(ontologyRouteHref)
      : "overview");
    setSelection(routeSelection);
  }, [
    contextualObjectTypeId,
    ontologyRouteHref,
    ontologyRouteSelection,
    ontologyView,
    sameResolvedBinding,
    selection?.id,
    selection?.type
  ]);
  useEffect(() => {
    if (section !== "ontology" || typeof window === "undefined") return;
    if (ontologyView === "resources" && ontologyRouteHasResourceTarget(window.location.href)) return;
    replaceBrowserRoutePath(ontologyManagerViewRoutePath(
      window.location.href,
      ontologyView,
      projectContext?.id
    ));
  }, [ontologyView, projectContext?.id, section]);
  useEffect(() => {
    if (section !== "ontology" || selection?.type !== "objectType" || typeof window === "undefined") return;
    if (ontologyRoute?.resourceType === "objectType" && (ontologyResourceProblem || (ontologyRouteSelection && !sameResolvedBinding))) return;
    replaceBrowserRoutePath(ontologyObjectTypeRoutePath(
      window.location.href,
      selection.id,
      projectContext?.id,
      objectDetailTab,
      selectedBinding
    ));
  }, [objectDetailTab, ontologyResourceProblem?.status, ontologyRoute?.resourceType, ontologyRouteSelection, projectContext?.id,
    sameResolvedBinding, section, selection?.id, selection?.type, selectedBinding?.resourceId, selectedBinding?.resourceType]);
  useEffect(() => {
    if (section !== "ontology" || selection?.type !== "actionType" || typeof window === "undefined") return;
    replaceBrowserRoutePath(ontologyActionTypeRoutePath(
      window.location.href,
      selection.id,
      projectContext?.id,
      actionDetailTab
    ));
  }, [actionDetailTab, projectContext?.id, section, selection?.id, selection?.type]);
  useEffect(() => {
    if (section !== "ontology" || selection?.type !== "function" || typeof window === "undefined") return;
    replaceBrowserRoutePath(ontologyFunctionRoutePath(
      window.location.href,
      selection.id,
      projectContext?.id,
      functionDetailTab
    ));
  }, [functionDetailTab, projectContext?.id, section, selection?.id, selection?.type]);
  useEffect(() => {
    if (section !== "ontology" || selection?.type !== "link" || typeof window === "undefined") return;
    if (ontologyRoute?.resourceType === "linkType" && (ontologyResourceProblem || !sameResolvedBinding)) return;
    const currentHref = window.location.href;
    replaceBrowserRoutePath(ontologyLinkTypeRoutePath(
      currentHref,
      selection.id,
      ontologyLinkReturnTargetForRoute(currentHref),
      projectContext?.id,
      linkDetailTab,
      selectedBinding
    ));
  }, [linkDetailTab, ontologyResourceProblem?.status, ontologyRoute?.resourceType, projectContext?.id, sameResolvedBinding, section,
    selection?.id, selection?.type, selectedBinding?.resourceId, selectedBinding?.resourceType]);
  useEffect(() => {
    if (section !== "ontology" || selection?.type !== "sourceMapping" || typeof window === "undefined") return;
    replaceBrowserRoutePath(ontologySourceMappingRoutePath(
      window.location.href,
      selection.id,
      projectContext?.id
    ));
  }, [projectContext?.id, section, selection?.id, selection?.type]);
  useEffect(() => {
    if (section !== "ontology" || selection?.type !== "ontologyResourceCategory" || typeof window === "undefined") return;
    replaceBrowserRoutePath(ontologyResourceCategoryRoutePath(
      window.location.href,
      selection.id as OntologyResourceCategory,
      projectContext?.id
    ));
  }, [projectContext?.id, section, selection?.id, selection?.type]);
  useEffect(() => {
    if (
      section !== "ontology"
      || !selection
      || ![
        "ontologyProperty",
        "ontologySharedProperty",
        "ontologyGroup",
        "ontologyInterface",
        "ontologyValueType",
        "ontologyCodeRepository"
      ].includes(selection.type)
      || typeof window === "undefined"
    ) return;
    if (ontologyRoute?.resourceType === "ontologyProperty" && (ontologyResourceProblem || !sameResolvedBinding)) return;
    replaceBrowserRoutePath(ontologyAuxiliaryResourceRoutePath(
      window.location.href,
      selection.type,
      selection.id,
      projectContext?.id,
      selectedBinding
    ));
  }, [ontologyResourceProblem?.status, ontologyRoute?.resourceType, projectContext?.id, sameResolvedBinding, section,
    selection?.id, selection?.type, selectedBinding?.resourceId, selectedBinding?.resourceType]);

  useEffect(() => {
    if (section !== "ontology" || !projectContext || typeof window === "undefined") return;
    const href = window.location.href;
    const routeProjectId = parseOntologyCanonicalRoute(href)?.projectId;
    if (routeProjectId !== projectContext.id) return;
    replaceBrowserRoutePath(ontologyRoutePathWithBranch(href, ontologyBranchId));
  }, [ontologyBranchId, ontologyView, projectContext?.id, section, selection?.id, selection?.type]);

  return ontologyResourceProblem;
}

export function replaceBrowserRoutePath(nextPath: string) {
  if (typeof window === "undefined") return;
  const currentPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextPath === currentPath) return;
  window.history.replaceState(window.history.state, "", nextPath);
}

export function clearOntologyResourceRouteSelection() {
  if (typeof window === "undefined") return;
  replaceBrowserRoutePath(ontologyRoutePathWithoutResourceSelection(window.location.href));
}
