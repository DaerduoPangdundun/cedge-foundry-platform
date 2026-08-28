import type { I18nApi } from "../i18n";
import { localizedText } from "./localized-text";
import { hasRuntimeService, isSectionAvailable } from "./runtime-capabilities";
import { localRuntimeSectionFallbackIds, productRailSectionIds, sectionDefs, sectionFromRuntime } from "./section-registry";
import type {
  PlatformRuntimeResponse,
  ProductRailNavItem,
  RuntimeLocalizedText,
  RuntimeNavigationAsset,
  SectionId,
  SectionNavigationItem
} from "./types";

export { sectionFromRuntime } from "./section-registry";

const sectionDefById = new Map(sectionDefs.map((item) => [item.id, item]));

export function localizedRuntimeText(value: RuntimeLocalizedText | undefined, locale: string): string | null {
  return localizedText(value, locale);
}

function localizedRuntimeTextForCurrentLocale(value: RuntimeLocalizedText | undefined, locale: string): string | null {
  if (!value) return null;
  if (typeof value === "string") return locale.toLowerCase().startsWith("en") ? value.trim() || null : null;

  const exact = value.translations?.[locale]?.trim();
  if (exact) return exact;

  const language = locale.split("-")[0];
  const languageMatch = Object.entries(value.translations ?? {}).find(([key, text]) =>
    key.split("-")[0] === language && text.trim()
  );
  if (languageMatch) return languageMatch[1];

  return locale.toLowerCase().startsWith("en") ? value.default?.trim() || null : null;
}

export function runtimeWorkspaceName(runtime: PlatformRuntimeResponse | null, i18n: I18nApi): string {
  return localizedRuntimeText(runtime?.shell.workspaceName, i18n.locale)
    ?? localizedRuntimeText(runtime?.title, i18n.locale)
    ?? i18n.t("app.title");
}

export function runtimeSearchPlaceholder(runtime: PlatformRuntimeResponse | null, i18n: I18nApi): string {
  return localizedRuntimeTextForCurrentLocale(runtime?.shell.searchPlaceholder, i18n.locale)
    ?? i18n.t("home.searchPlaceholder");
}

export function runtimeAssistName(runtime: PlatformRuntimeResponse | null, i18n: I18nApi): string {
  return localizedRuntimeText(runtime?.shell.assistName, i18n.locale) ?? i18n.t("assist.title");
}

export function runtimeAssetPackName(runtime: PlatformRuntimeResponse | null, i18n: I18nApi): string {
  return localizedRuntimeText(runtime?.assetPacks?.[0]?.name, i18n.locale) ?? runtimeWorkspaceName(runtime, i18n);
}

export function runtimeSourceSystemName(runtime: PlatformRuntimeResponse | null, i18n: I18nApi): string | null {
  return localizedRuntimeText(runtime?.sourceSystem?.name, i18n.locale);
}

export function runtimeSourceSystemDescription(runtime: PlatformRuntimeResponse | null, i18n: I18nApi): string | null {
  return localizedRuntimeText(runtime?.sourceSystem?.description, i18n.locale);
}

export function runtimePresetDescription(runtime: PlatformRuntimeResponse | null, i18n: I18nApi): string {
  return localizedRuntimeText(runtime?.preset.description, i18n.locale) ?? i18n.t("workspace.defaultGoal");
}

export function runtimeProjectId(runtime: PlatformRuntimeResponse | null): string {
  return `project-${runtime?.id ?? "runtime"}-workspace`;
}

export function toneFromRuntime<T extends string>(value: string | undefined, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? value as T : fallback;
}

export function buildRuntimeSections(runtime: PlatformRuntimeResponse | null, i18n: I18nApi): SectionNavigationItem[] {
  const fallbackItems = sectionDefs
    .filter((item) => isSectionAvailable(runtime, item.id))
    .map((item, index) => ({
      id: item.id,
      label: i18n.t(item.labelKey),
      description: i18n.t(item.descriptionKey),
      icon: item.icon,
      category: item.category,
      order: (index + 1) * 100
    }));
  const fallbackById = new Map<SectionId, SectionNavigationItem>(fallbackItems.map((item) => [item.id, item]));
  const runtimeSections = (runtime?.sections ?? [])
    .slice()
    .sort(compareRuntimeOrder)
    .map((asset) => sectionAssetToItem(asset, i18n))
    .filter((item): item is SectionNavigationItem => Boolean(item));

  if (!runtimeSections.length) return fallbackItems;

  const runtimeSectionIds = new Set(runtimeSections.map((item) => item.id));
  const localFallbackIds = new Set<SectionId>(localRuntimeSectionFallbackIds);
  const locallyAddedPlatformSections = fallbackItems.filter((item) => {
    if (runtimeSectionIds.has(item.id)) return false;
    return localFallbackIds.has(item.id);
  });

  return [
    ...runtimeSections.map((item) => {
      const fallback = fallbackById.get(item.id);
      return {
        ...fallback,
        ...item,
        label: fallback?.label ?? item.label,
        description: fallback?.description ?? item.description
      };
    }),
    ...locallyAddedPlatformSections
  ];
}

export function buildProductRailItems(
  runtime: PlatformRuntimeResponse | null,
  sections: SectionNavigationItem[],
  i18n: I18nApi
): ProductRailNavItem[] {
  const byId = new Map<SectionId, SectionNavigationItem>(sections.map((section) => [section.id, section]));
  const itemForSection = (id: SectionId, options: Partial<ProductRailNavItem> = {}): ProductRailNavItem | null => {
    const section = byId.get(id);
    if (!section) return null;
    return {
      id: `section-${id}`,
      icon: section.icon,
      label: section.label,
      description: section.description,
      targetSection: id,
      ...options
    };
  };

  const topItems: ProductRailNavItem[] = [
    itemForSection("overview", { icon: "home", label: i18n.t("primary.home") }),
    { id: "global-search", icon: "search", label: i18n.t("primary.search") },
    { id: "notifications", icon: "notifications", label: i18n.t("primary.notifications") },
    { id: "recent", icon: "history", label: i18n.t("primary.recent") },
    itemForSection("files", {
      label: i18n.t("files.projects"),
      groupLabel: i18n.t("primary.groupFiles")
    })
  ].filter((item): item is ProductRailNavItem => Boolean(item));

  const applicationItems = productRailSectionIds
    .map((id, index) => itemForSection(id, {
      groupLabel: index === 0 ? i18n.t("primary.groupApplications") : undefined,
      ...(id === "ontology" ? { label: i18n.t("ontology.title") } : {})
    }))
    .filter((item): item is ProductRailNavItem => Boolean(item));

  const bottomItems: ProductRailNavItem[] = [];
  if (hasRuntimeService(runtime, "assistant")) {
    bottomItems.push({
      id: "assist",
      icon: "chat",
      label: runtimeAssistName(runtime, i18n),
      action: "assist",
      groupLabel: i18n.t("primary.groupAssist"),
      placement: "bottom"
    });
  }
  bottomItems.push(
    { id: "support", icon: "help", label: i18n.t("primary.support"), placement: "bottom" },
    { id: "account", icon: "user", label: i18n.t("primary.account"), action: "account", placement: "bottom" }
  );

  return [...topItems, ...applicationItems, ...bottomItems];
}

function sectionAssetToItem(asset: RuntimeNavigationAsset, i18n: I18nApi): SectionNavigationItem | null {
  const section = sectionFromRuntime(asset.section);
  if (!section) return null;
  const localSectionDef = sectionDefById.get(section);
  const label = localSectionDef ? i18n.t(localSectionDef.labelKey) : localizedRuntimeText(asset.label, i18n.locale);
  if (!section || !label) return null;
  return {
    id: section,
    label,
    description: localSectionDef ? i18n.t(localSectionDef.descriptionKey) : localizedRuntimeText(asset.description, i18n.locale) ?? "",
    icon: asset.icon,
    category: asset.category,
    order: asset.order
  };
}

function compareRuntimeOrder(left: RuntimeNavigationAsset, right: RuntimeNavigationAsset): number {
  return (left.order ?? 0) - (right.order ?? 0) || left.id.localeCompare(right.id);
}
