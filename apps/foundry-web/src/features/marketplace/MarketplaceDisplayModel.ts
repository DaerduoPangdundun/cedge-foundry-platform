import type { I18nApi } from "../../i18n/core";
import type {
  MarketplaceProduct,
  MarketplaceProductInput,
  MarketplaceResourceKind,
  MarketplaceStore,
} from "../../shared/types";

export type MarketplaceProductVisualVariant = "school" | "maritime" | "platform" | "default";

export interface MarketplaceProductDisplay {
  builder: string;
  category: string;
  description: string;
  name: string;
  summary: string;
}

export interface MarketplaceProductInputDisplay {
  description: string;
  label: string;
  type: string;
}

export function marketplaceProductVisualVariant(
  product: MarketplaceProduct,
): MarketplaceProductVisualVariant {
  const identity = `${product.productId} ${product.name} ${product.category}`.toLocaleLowerCase();
  if (identity.includes("school") || identity.includes("education")) return "school";
  if (identity.includes("maritime") || identity.includes("port") || identity.includes("shipping")) return "maritime";
  if (identity.includes("platform") || identity.includes("foundation")) return "platform";
  return "default";
}

export function marketplaceProductDisplay(
  product: MarketplaceProduct,
  i18n: I18nApi,
): MarketplaceProductDisplay {
  const variant = marketplaceProductVisualVariant(product);
  if (variant === "school") {
    const summary = i18n.t("marketing.aipNow.solution.school.summary");
    return {
      builder: product.builder,
      category: i18n.t("marketing.aipNow.category.school"),
      description: summary,
      name: i18n.t("marketing.aipNow.solution.school.title"),
      summary,
    };
  }
  if (variant === "maritime") {
    const summary = i18n.t("marketing.aipNow.solution.maritime.summary");
    return {
      builder: product.builder,
      category: i18n.t("marketing.aipNow.category.maritime"),
      description: summary,
      name: i18n.t("marketing.aipNow.solution.maritime.title"),
      summary,
    };
  }
  if (variant === "platform") {
    const summary = i18n.t("marketplace.builtin.platform.summary");
    return {
      builder: i18n.t("marketplace.builtin.platform.builder"),
      category: i18n.t("marketplace.builtin.platform.category"),
      description: summary,
      name: i18n.t("marketplace.builtin.platform.name"),
      summary,
    };
  }
  return {
    builder: product.builder,
    category: product.category,
    description: product.description,
    name: product.name,
    summary: product.summary,
  };
}

export function marketplaceCategoryLabel(category: string, i18n: I18nApi): string {
  if (category === "all") return i18n.t("marketplace.categoryAll");
  const normalized = category.toLocaleLowerCase();
  if (normalized.includes("school") || normalized.includes("education")) return i18n.t("marketing.aipNow.category.school");
  if (normalized.includes("maritime") || normalized.includes("logistics")) return i18n.t("marketing.aipNow.category.maritime");
  if (normalized.includes("platform") || normalized.includes("foundation")) return i18n.t("marketplace.builtin.platform.category");
  return category;
}

export function marketplaceStoreDisplay(store: MarketplaceStore, i18n: I18nApi) {
  const isBuiltinStore = store.name === "Foundry Platform Store"
    || store.storeId === "foundry-platform-store"
    || store.storeId === "local";
  return isBuiltinStore
    ? {
        name: i18n.t("marketplace.builtin.store.name"),
        description: i18n.t("marketplace.builtin.store.description"),
      }
    : { name: store.name, description: store.description };
}

export function marketplaceProductInputDisplay(
  product: MarketplaceProduct,
  input: MarketplaceProductInput,
  i18n: I18nApi,
): MarketplaceProductInputDisplay {
  const variant = marketplaceProductVisualVariant(product);
  const labelKey = input.id === "targetProject"
    ? "marketplace.targetProject"
    : input.id === "data-source:local-platform"
      ? "marketplace.builtin.input.platformDatasource"
      : variant === "school" && input.type === "data_source"
        ? "marketplace.builtin.input.schoolDatasource"
        : variant === "maritime" && input.type === "data_source"
          ? "marketplace.builtin.input.maritimeDatasource"
          : null;
  const descriptionKey = input.id === "data-source:local-platform"
    ? "marketplace.builtin.input.platformDatasourceDescription"
    : variant === "school" && input.type === "data_source"
      ? "marketplace.builtin.input.schoolDatasourceDescription"
      : variant === "maritime" && input.type === "data_source"
        ? "marketplace.builtin.input.maritimeDatasourceDescription"
        : null;

  return {
    description: descriptionKey ? i18n.t(descriptionKey) : input.description || input.id,
    label: labelKey ? i18n.t(labelKey) : input.label,
    type: i18n.t(`marketplace.inputType.${input.type}`),
  };
}

export function marketplaceReleaseChannelLabel(
  releaseChannel: string,
  i18n: I18nApi,
): string {
  if (releaseChannel === "preview") return i18n.t("marketplace.releaseChannelPreview");
  if (releaseChannel === "pre-stable") return i18n.t("marketplace.builder.channel.preStable");
  if (releaseChannel === "stable") return i18n.t("marketplace.builder.channel.stable");
  if (releaseChannel === "release") return i18n.t("marketplace.builder.channel.release");
  return releaseChannel;
}

export function marketplaceResourceKindLabel(
  kind: MarketplaceResourceKind,
  i18n: I18nApi,
): string {
  const keyByKind = {
    action_type: "marketplace.contentActions",
    code_template: "marketplace.contentCode",
    data_source: "marketplace.contentSources",
    document: "marketplace.contentDocuments",
    media: "marketplace.contentMedia",
    ontology_object_type: "marketplace.contentOntology",
    scenario: "marketplace.contentScenarios",
    toolbox: "marketplace.contentToolboxes",
  } as const;
  const key = keyByKind[kind as keyof typeof keyByKind];
  return key ? i18n.t(key) : kind.replaceAll("_", " ");
}
