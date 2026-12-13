import { useMemo } from "react";
import type { I18nApi, Locale } from "../../i18n";
import {
  mergeActionTypesWithDrafts,
  mergeObjectTypesWithDrafts
} from "../../shared/foundry-draft-collection";
import {
  countFoundryReviewEdits,
  pendingReviewDrafts
} from "../../shared/ontology-review-model";
import type {
  ActionType,
  ConfigStatus,
  FoundryData,
  LocalObjectType,
  SectionId,
  SectionNavigationItem
} from "../../shared/types";
import { collectToolIds } from "../../shared/utils";
import { draftMatchesProject } from "../OntologyWorkspaceModel";
import { sectionDefinition } from "../../shared/section-registry";
import {
  availableSectionIds,
  filterRuntimeForCapabilities
} from "../../shared/runtime-capabilities";
import {
  buildProductRailItems,
  buildRuntimeSections,
  runtimeAssistName,
  runtimeSearchPlaceholder,
  runtimeWorkspaceName
} from "../../shared/runtime-ui";
import {
  foundryRuntimeDataDependencyLoaded,
  foundryRuntimeDataDependenciesForSection
} from "./useFoundryRuntimeData";

export function useWorkspaceRuntimeView(options: {
  data: FoundryData;
  draftActionTypes: ActionType[];
  error: string | null;
  i18n: I18nApi;
  localDraftObjects: LocalObjectType[];
  locale: Locale;
  projectContextId?: string;
  refreshing: boolean;
  savedAt: string | null;
  section: SectionId;
  applicationTitle?: string;
}) {
  const runtimeView = useMemo(() => filterRuntimeForCapabilities(options.data.runtime), [options.data.runtime]);
  const availableSections = useMemo(() => availableSectionIds(runtimeView), [runtimeView]);
  const viewData = useMemo<FoundryData>(
    () => ({ ...options.data, runtime: runtimeView }),
    [options.data, runtimeView]
  );
  const sections = useMemo(() => buildRuntimeSections(runtimeView, options.i18n), [runtimeView, options.i18n]);
  const productRailItems = useMemo(
    () => buildProductRailItems(runtimeView, sections, options.i18n).map(item =>
      item.targetSection === "workshop" && options.applicationTitle ? { ...item, label: options.applicationTitle } : item),
    [runtimeView, sections, options.i18n, options.applicationTitle]
  );
  const workspaceName = useMemo(() => runtimeWorkspaceName(runtimeView, options.i18n), [runtimeView, options.i18n]);
  const assistName = useMemo(() => runtimeAssistName(runtimeView, options.i18n), [runtimeView, options.i18n]);
  const searchPlaceholder = useMemo(() => runtimeSearchPlaceholder(runtimeView, options.i18n), [runtimeView, options.i18n]);
  const visibleLocalDraftObjects = useMemo(
    () => options.localDraftObjects.filter((draft) => draftMatchesProject(draft, options.projectContextId)),
    [options.localDraftObjects, options.projectContextId]
  );
  const effectiveData = useMemo<FoundryData>(() => {
    let next = viewData;
    if (viewData.ontology && visibleLocalDraftObjects.length) {
      next = {
        ...next,
        ontology: {
          ...viewData.ontology,
          objectTypes: mergeObjectTypesWithDrafts(viewData.ontology.objectTypes ?? [], visibleLocalDraftObjects)
        }
      };
    }
    if (viewData.ontologyCatalog && visibleLocalDraftObjects.length) {
      const draftObjectTypes = mergeObjectTypesWithDrafts(
        viewData.ontologyCatalog.draftObjectTypes,
        visibleLocalDraftObjects
      );
      next = {
        ...next,
        ontologyCatalog: {
          ...viewData.ontologyCatalog,
          draftObjectTypes,
          summary: {
            ...viewData.ontologyCatalog.summary,
            draftObjectTypes: draftObjectTypes.length
          }
        }
      };
    }
    if (viewData.actions && (options.draftActionTypes.length || viewData.actions.publishedOverlayBindings?.length)) {
      const actionTypes = mergeActionTypesWithDrafts(
        viewData.actions.actionTypes ?? [], options.draftActionTypes, viewData.actions.publishedOverlayBindings
      );
      next = {
        ...next,
        actions: {
          ...viewData.actions,
          actionTypes,
          summary: {
            ...viewData.actions.summary,
            actionTypes: actionTypes.length
          }
        }
      };
    }
    return next;
  }, [viewData, visibleLocalDraftObjects, options.draftActionTypes]);
  const activeSection = useMemo(
    () => { const item = sectionNavigationItemFromDefinition(options.section, options.i18n);
      return options.section === "workshop" && options.applicationTitle ? { ...item, label: options.applicationTitle } : item; },
    [options.i18n, options.section, options.applicationTitle]
  );
  const configuredTools = useMemo(() => collectToolIds(effectiveData.toolboxes?.toolboxes), [effectiveData.toolboxes?.toolboxes]);
  const savedLabel = useMemo(
    () => options.savedAt
      ? new Date(options.savedAt).toLocaleString(options.locale, { dateStyle: "short", timeStyle: "short" })
      : null,
    [options.locale, options.savedAt]
  );
  const reviewDrafts = useMemo(() => pendingReviewDrafts(options.data.foundryConfig?.drafts), [options.data.foundryConfig?.drafts]);
  const reviewEditCount = useMemo(() => countFoundryReviewEdits(reviewDrafts), [reviewDrafts]);
  const status = useMemo<ConfigStatus>(() => workspaceRuntimeStatus({
    data: options.data,
    error: options.error,
    projectContextId: options.projectContextId,
    refreshing: options.refreshing,
    section: options.section
  }), [options.data, options.error, options.projectContextId, options.refreshing, options.section]);

  return {
    activeSection,
    assistName,
    availableSections,
    configuredTools,
    effectiveData,
    productRailItems,
    reviewDrafts,
    reviewEditCount,
    runtimeView,
    savedLabel,
    searchPlaceholder,
    sections,
    status,
    workspaceName
  };
}

export function workspaceRuntimeStatus(options: {
  data: FoundryData;
  error: string | null;
  projectContextId?: string;
  refreshing: boolean;
  section: SectionId;
}): ConfigStatus {
  if (options.refreshing && !options.data.health && !options.error) return "loading";
  const expected = foundryRuntimeDataDependenciesForSection(options.section).map((dependency) =>
    foundryRuntimeDataDependencyLoaded(options.data, dependency, Boolean(options.projectContextId))
  );
  if (!options.error && expected.every(Boolean)) return "ready";
  if (options.data.runtime || options.data.health) return "partial";
  return "blocked";
}

export function shouldShowWorkspaceRegistryLoading(options: {
  fullPage: boolean;
  healthLoaded: boolean;
  refreshing: boolean;
  runtimeLoaded: boolean;
  section: SectionId;
}): boolean {
  if (options.fullPage) return false;
  if (options.section === "dataConnection") return false;
  return options.refreshing && !options.runtimeLoaded && !options.healthLoaded;
}

export function sectionNavigationItemFromDefinition(section: SectionId, i18n: I18nApi): SectionNavigationItem {
  const definition = sectionDefinition(section);
  return {
    id: definition.id,
    label: i18n.t(definition.labelKey),
    description: i18n.t(definition.descriptionKey),
    icon: definition.icon,
    category: definition.category
  };
}
