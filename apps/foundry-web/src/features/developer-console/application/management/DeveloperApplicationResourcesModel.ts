import type { DeveloperApplicationResourceSelection } from "#shared/developer-applications";
import type { useI18n } from "../../../../i18n/context";
import { localizedText } from "../../../../shared/localized-text";
import type { DeveloperApplicationResourceCatalog } from "../../developerConsoleClient";

export type ResourceCategoryId = "objectTypeIds" | "interfaceTypeIds" | "linkTypeIds" | "actionTypeIds" | "logicFunctionIds";

export type ResourceCatalogItem = {
  description: string;
  id: string;
  label: string;
  metadata: string;
};

export type ResourceCategory = {
  id: ResourceCategoryId;
  icon: "cube" | "layout-auto" | "git-merge" | "endorsed" | "function" | "cog";
  items: ResourceCatalogItem[];
  label: string;
};

export function resourceCategories(
  catalog: DeveloperApplicationResourceCatalog,
  locale: string,
  translate: ReturnType<typeof useI18n>["t"]
): ResourceCategory[] {
  return [
    {
      id: "objectTypeIds",
      icon: "cube",
      label: translate("developerConsole.resource.objectTypes"),
      items: catalog.ontology.objectTypes.map((objectType) => ({
        id: objectType.id,
        label: localizedText(objectType.label, locale) ?? objectType.id,
        description: localizedText(objectType.description, locale) ?? "",
        metadata: translate("developerConsole.resource.propertyCount", { count: objectType.properties.length })
      }))
    },
    {
      id: "interfaceTypeIds",
      icon: "layout-auto",
      label: translate("developerConsole.resource.interfaceTypes"),
      items: (catalog.ontology.interfaces ?? []).map((interfaceType) => ({
        id: interfaceType.id,
        label: localizedText(interfaceType.label, locale) ?? interfaceType.id,
        description: localizedText(interfaceType.description, locale) ?? "",
        metadata: translate("developerConsole.resource.implementationCount", { count: interfaceType.implementedBy.length })
      }))
    },
    {
      id: "linkTypeIds",
      icon: "git-merge",
      label: translate("developerConsole.resource.linkTypes"),
      items: catalog.ontology.links.map((link) => ({
        id: link.id,
        label: localizedText(link.label, locale) ?? link.id,
        description: localizedText(link.description, locale) ?? "",
        metadata: `${link.from} → ${link.to}`
      }))
    },
    {
      id: "actionTypeIds",
      icon: "endorsed",
      label: translate("developerConsole.resource.actionTypes"),
      items: catalog.actions.actionTypes.map((action) => ({
        id: action.id,
        label: action.title || action.id,
        description: action.description,
        metadata: `${action.operation} · ${action.version}`
      }))
    },
    {
      id: "logicFunctionIds",
      icon: "function",
      label: translate("developerConsole.resource.functions"),
      items: catalog.logic.functions.map((definition) => ({
        id: definition.id,
        label: localizedText(definition.title, locale) ?? definition.id,
        description: localizedText(definition.description, locale) ?? "",
        metadata: `${definition.status} · ${definition.version}`
      }))
    }
  ];
}

export function resourceCatalogGroup(resourceId: string): string {
  return resourceId.split(/[.:/]/, 1)[0] || resourceId;
}

export function resourcePickerMatchesQuery(item: ResourceCatalogItem, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase();
  return !needle || `${item.label} ${item.id} ${item.description} ${item.metadata}`.toLocaleLowerCase().includes(needle);
}

export function osdkObjectDependencyCounts(resourceId: string): { actions: number; functions: number; interfaces: number; links: number } {
  if (resourceId === "OsdkSupplier") return { actions: 0, functions: 0, interfaces: 0, links: 2 };
  if (resourceId === "OsdkDeliveryLog" || resourceId === "OsdkIngredient") return { actions: 0, functions: 0, interfaces: 0, links: 1 };
  return { actions: 0, functions: 0, interfaces: 0, links: 0 };
}

export function resourceSelectionChangeCount(baseline: DeveloperApplicationResourceSelection, current: DeveloperApplicationResourceSelection): number {
  const keys: ResourceCategoryId[] = ["objectTypeIds", "interfaceTypeIds", "linkTypeIds", "actionTypeIds", "logicFunctionIds"];
  const changedIds = keys.reduce((count, key) => {
    const previous = new Set(baseline[key]);
    const next = new Set(current[key]);
    return count + [...previous].filter((id) => !next.has(id)).length + [...next].filter((id) => !previous.has(id)).length;
  }, 0);
  return changedIds;
}

export function cloneSelection(selection: DeveloperApplicationResourceSelection): DeveloperApplicationResourceSelection {
  return {
    scope: "project",
    objectTypeIds: [...selection.objectTypeIds],
    interfaceTypeIds: [...selection.interfaceTypeIds],
    linkTypeIds: [...selection.linkTypeIds],
    actionTypeIds: [...selection.actionTypeIds],
    logicFunctionIds: [...selection.logicFunctionIds],
    platformOperations: [...selection.platformOperations]
  };
}

export function resourceSelectionsEqual(left: DeveloperApplicationResourceSelection, right: DeveloperApplicationResourceSelection): boolean {
  const keys: Array<Exclude<keyof DeveloperApplicationResourceSelection, "scope">> = ["objectTypeIds", "interfaceTypeIds", "linkTypeIds", "actionTypeIds", "logicFunctionIds", "platformOperations"];
  return keys.every((key) => left[key].length === right[key].length && [...left[key]].sort().every((value, index) => value === [...right[key]].sort()[index]));
}

export function resourceSelectionCount(selection: DeveloperApplicationResourceSelection): number {
  return selection.objectTypeIds.length + selection.interfaceTypeIds.length + selection.linkTypeIds.length + selection.actionTypeIds.length + selection.logicFunctionIds.length;
}

export function selectedResourceIds(selection: DeveloperApplicationResourceSelection, key: ResourceCategoryId): string[] {
  return [...selection[key]];
}

export function selectionWithResourceIds(selection: DeveloperApplicationResourceSelection, key: ResourceCategoryId, ids: string[]): DeveloperApplicationResourceSelection {
  return { ...selection, [key]: ids } as DeveloperApplicationResourceSelection;
}
