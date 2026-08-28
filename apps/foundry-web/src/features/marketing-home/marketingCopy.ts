import type { I18nApi, MessageKey } from "../../i18n/core";
import { marketingProductHref, marketingProductProfiles } from "./marketingProducts";
import type { MarketingHomeCopy, MarketingProductId } from "./types";

type KeyTriple = readonly [MessageKey, MessageKey, MessageKey];
type KeyQuad = readonly [MessageKey, MessageKey, MessageKey, MessageKey];
type MarketingDiscoveryKey = {
  artwork?: string;
  body: MessageKey;
  cta: MessageKey;
  id: MarketingProductId;
  kicker: MessageKey;
  title: MessageKey;
  visual: string;
};

const homeModelKeys = [
  ["marketing.home.model.0.number", "marketing.home.model.0.title", "marketing.home.model.0.body"],
  ["marketing.home.model.1.number", "marketing.home.model.1.title", "marketing.home.model.1.body"],
  ["marketing.home.model.2.number", "marketing.home.model.2.title", "marketing.home.model.2.body"],
  ["marketing.home.model.3.number", "marketing.home.model.3.title", "marketing.home.model.3.body"]
] as const satisfies readonly KeyTriple[];

const aipNowCategoryKeys = [
  ["all", "marketing.aipNow.category.all"],
  ["school", "marketing.aipNow.category.school"],
  ["maritime", "marketing.aipNow.category.maritime"]
] as const satisfies readonly (readonly [string, MessageKey])[];

const aipNowFunctionKeys = [
  ["all", "marketing.aipNow.function.all"],
  ["customer-service", "marketing.aipNow.function.customerService"],
  ["developer-framework", "marketing.aipNow.function.developerFramework"],
  ["finance", "marketing.aipNow.function.finance"],
  ["human-resources", "marketing.aipNow.function.humanResources"],
  ["operations", "marketing.aipNow.function.operations"],
  ["procurement", "marketing.aipNow.function.procurement"],
  ["product-rd", "marketing.aipNow.function.productRd"],
  ["quality", "marketing.aipNow.function.quality"],
  ["risk", "marketing.aipNow.function.risk"],
  ["sales-marketing", "marketing.aipNow.function.salesMarketing"],
  ["supply-chain", "marketing.aipNow.function.supplyChain"]
] as const satisfies readonly (readonly [string, MessageKey])[];

const aipNowSolutionKeys = [
  {
    capabilities: ["policy", "student-support", "governance"],
    categoryId: "school",
    detailHref: "/aip-now/school",
    functionId: "operations",
    key: "school",
    installHref: "/foundry/?projectId=project-item-5d38fcb6&section=marketplace&marketplaceProductId=aip-now-hk-school-operations&marketplaceAction=install",
    projectHref: "/foundry/?projectId=project-item-5d38fcb6&section=overview"
  },
  {
    capabilities: ["port-calls", "maritime-ontology", "readiness"],
    categoryId: "maritime",
    detailHref: "/aip-now/maritime",
    functionId: "operations",
    key: "maritime",
    installHref: "/foundry/?projectId=project-singapore-maritime-operations-english-86949451&section=marketplace&marketplaceProductId=sg-maritime-readiness-official&marketplaceAction=install",
    projectHref: "/foundry/?projectId=project-singapore-maritime-operations-english-86949451&section=overview"
  }
] as const;

const aipNowLifecycleKeys = [
  ["marketing.home.aipNow.lifecycle.0.number", "marketing.home.aipNow.lifecycle.0.title", "marketing.home.aipNow.lifecycle.0.body"],
  ["marketing.home.aipNow.lifecycle.1.number", "marketing.home.aipNow.lifecycle.1.title", "marketing.home.aipNow.lifecycle.1.body"],
  ["marketing.home.aipNow.lifecycle.2.number", "marketing.home.aipNow.lifecycle.2.title", "marketing.home.aipNow.lifecycle.2.body"],
  ["marketing.home.aipNow.lifecycle.3.number", "marketing.home.aipNow.lifecycle.3.title", "marketing.home.aipNow.lifecycle.3.body"]
] as const satisfies readonly KeyTriple[];

const journeyKeys = [
  ["marketing.home.journey.0.label", "marketing.home.journey.0.title", "marketing.home.journey.0.body", "marketing.home.journey.0.metric"],
  ["marketing.home.journey.1.label", "marketing.home.journey.1.title", "marketing.home.journey.1.body", "marketing.home.journey.1.metric"],
  ["marketing.home.journey.2.label", "marketing.home.journey.2.title", "marketing.home.journey.2.body", "marketing.home.journey.2.metric"],
  ["marketing.home.journey.3.label", "marketing.home.journey.3.title", "marketing.home.journey.3.body", "marketing.home.journey.3.metric"]
] as const satisfies readonly KeyQuad[];

const discoveryKeys = [
  {
    artwork: "data-foundation.svg",
    body: "marketing.home.discover.data.body",
    cta: "marketing.home.discover.data.cta",
    id: "data",
    kicker: "marketing.home.discover.data.kicker",
    title: "marketing.home.discover.data.title",
    visual: "data"
  },
  {
    artwork: "ontology-model-flat.svg",
    body: "marketing.home.discover.ontology.body",
    cta: "marketing.home.discover.ontology.cta",
    id: "ontology",
    kicker: "marketing.home.discover.ontology.kicker",
    title: "marketing.home.discover.ontology.title",
    visual: "ontology"
  },
  {
    body: "marketing.home.discover.governance.body",
    cta: "marketing.home.discover.governance.cta",
    id: "governance",
    kicker: "marketing.home.discover.governance.kicker",
    title: "marketing.home.discover.governance.title",
    visual: "governance"
  },
  {
    body: "marketing.home.discover.analysis.body",
    cta: "marketing.home.discover.analysis.cta",
    id: "analysis",
    kicker: "marketing.home.discover.analysis.kicker",
    title: "marketing.home.discover.analysis.title",
    visual: "analysis"
  },
  {
    body: "marketing.home.discover.agents.body",
    cta: "marketing.home.discover.agents.cta",
    id: "agents",
    kicker: "marketing.home.discover.agents.kicker",
    title: "marketing.home.discover.agents.title",
    visual: "agents"
  },
  {
    body: "marketing.home.discover.commerce.body",
    cta: "marketing.home.discover.commerce.cta",
    id: "commerce",
    kicker: "marketing.home.discover.commerce.kicker",
    title: "marketing.home.discover.commerce.title",
    visual: "commerce"
  }
] as const satisfies ReadonlyArray<MarketingDiscoveryKey>;

const moduleKeys = [
  {
    body: "marketing.home.module.ontology.body",
    kicker: "marketing.home.module.ontology.kicker",
    tags: [
      "marketing.home.module.ontology.tag.0",
      "marketing.home.module.ontology.tag.1",
      "marketing.home.module.ontology.tag.2"
    ],
    title: "marketing.home.module.ontology.title"
  },
  {
    body: "marketing.home.module.contour.body",
    kicker: "marketing.home.module.contour.kicker",
    tags: [
      "marketing.home.module.contour.tag.0",
      "marketing.home.module.contour.tag.1",
      "marketing.home.module.contour.tag.2"
    ],
    title: "marketing.home.module.contour.title"
  },
  {
    body: "marketing.home.module.logic.body",
    kicker: "marketing.home.module.logic.kicker",
    tags: [
      "marketing.home.module.logic.tag.0",
      "marketing.home.module.logic.tag.1",
      "marketing.home.module.logic.tag.2"
    ],
    title: "marketing.home.module.logic.title"
  },
  {
    body: "marketing.home.module.agentStudio.body",
    kicker: "marketing.home.module.agentStudio.kicker",
    tags: [
      "marketing.home.module.agentStudio.tag.0",
      "marketing.home.module.agentStudio.tag.1",
      "marketing.home.module.agentStudio.tag.2"
    ],
    title: "marketing.home.module.agentStudio.title"
  }
] as const satisfies ReadonlyArray<{
  body: MessageKey;
  kicker: MessageKey;
  tags: readonly MessageKey[];
  title: MessageKey;
}>;

const proofKeys = [
  ["marketing.home.proof.0.label", "marketing.home.proof.0.title", "marketing.home.proof.0.body", "marketing.home.proof.0.evidence"],
  ["marketing.home.proof.1.label", "marketing.home.proof.1.title", "marketing.home.proof.1.body", "marketing.home.proof.1.evidence"],
  ["marketing.home.proof.2.label", "marketing.home.proof.2.title", "marketing.home.proof.2.body", "marketing.home.proof.2.evidence"],
  ["marketing.home.proof.3.label", "marketing.home.proof.3.title", "marketing.home.proof.3.body", "marketing.home.proof.3.evidence"]
] as const satisfies readonly KeyQuad[];

const layerKeys = [
  ["marketing.home.layer.0.label", "marketing.home.layer.0.title", "marketing.home.layer.0.body"],
  ["marketing.home.layer.1.label", "marketing.home.layer.1.title", "marketing.home.layer.1.body"],
  ["marketing.home.layer.2.label", "marketing.home.layer.2.title", "marketing.home.layer.2.body"],
  ["marketing.home.layer.3.label", "marketing.home.layer.3.title", "marketing.home.layer.3.body"]
] as const satisfies readonly KeyTriple[];

const productArchitectureKeys = [
  ["marketing.product.architecture.0.title", "marketing.product.architecture.0.body"],
  ["marketing.product.architecture.1.title", "marketing.product.architecture.1.body"],
  ["marketing.product.architecture.2.title", "marketing.product.architecture.2.body"],
  ["marketing.product.architecture.3.title", "marketing.product.architecture.3.body"]
] as const satisfies readonly (readonly [MessageKey, MessageKey])[];

function productMessageKey(id: MarketingProductId, suffix: string): MessageKey {
  return `marketing.product.${id}.${suffix}` as MessageKey;
}

function discoveryArtwork(card: MarketingDiscoveryKey): string | undefined {
  return "artwork" in card ? card.artwork : undefined;
}

const pricingTierKeys = [
  {
    cadence: "marketing.pricing.tier.starter.cadence",
    cta: "marketing.pricing.tier.starter.cta",
    description: "marketing.pricing.tier.starter.description",
    features: [
      "marketing.pricing.tier.starter.feature.0",
      "marketing.pricing.tier.starter.feature.1",
      "marketing.pricing.tier.starter.feature.2",
      "marketing.pricing.tier.starter.feature.3",
      "marketing.pricing.tier.starter.feature.4"
    ],
    name: "marketing.pricing.tier.starter.name",
    price: "marketing.pricing.tier.starter.price"
  },
  {
    cadence: "marketing.pricing.tier.team.cadence",
    cta: "marketing.pricing.tier.team.cta",
    description: "marketing.pricing.tier.team.description",
    features: [
      "marketing.pricing.tier.team.feature.0",
      "marketing.pricing.tier.team.feature.1",
      "marketing.pricing.tier.team.feature.2",
      "marketing.pricing.tier.team.feature.3",
      "marketing.pricing.tier.team.feature.4"
    ],
    name: "marketing.pricing.tier.team.name",
    price: "marketing.pricing.tier.team.price"
  },
  {
    cadence: "marketing.pricing.tier.enterprise.cadence",
    cta: "marketing.pricing.tier.enterprise.cta",
    description: "marketing.pricing.tier.enterprise.description",
    features: [
      "marketing.pricing.tier.enterprise.feature.0",
      "marketing.pricing.tier.enterprise.feature.1",
      "marketing.pricing.tier.enterprise.feature.2",
      "marketing.pricing.tier.enterprise.feature.3",
      "marketing.pricing.tier.enterprise.feature.4"
    ],
    name: "marketing.pricing.tier.enterprise.name",
    price: "marketing.pricing.tier.enterprise.price"
  }
] as const satisfies ReadonlyArray<{
  cadence: MessageKey;
  cta: MessageKey;
  description: MessageKey;
  features: readonly MessageKey[];
  name: MessageKey;
  price: MessageKey;
}>;

const pricingRowKeys = [
  ["marketing.pricing.row.identity.label", "marketing.pricing.row.identity.starter", "marketing.pricing.row.identity.team", "marketing.pricing.row.identity.enterprise"],
  ["marketing.pricing.row.workspace.label", "marketing.pricing.row.workspace.starter", "marketing.pricing.row.workspace.team", "marketing.pricing.row.workspace.enterprise"],
  ["marketing.pricing.row.storage.label", "marketing.pricing.row.storage.starter", "marketing.pricing.row.storage.team", "marketing.pricing.row.storage.enterprise"],
  ["marketing.pricing.row.tokens.label", "marketing.pricing.row.tokens.starter", "marketing.pricing.row.tokens.team", "marketing.pricing.row.tokens.enterprise"],
  ["marketing.pricing.row.embedding.label", "marketing.pricing.row.embedding.starter", "marketing.pricing.row.embedding.team", "marketing.pricing.row.embedding.enterprise"],
  ["marketing.pricing.row.collaboration.label", "marketing.pricing.row.collaboration.starter", "marketing.pricing.row.collaboration.team", "marketing.pricing.row.collaboration.enterprise"],
  ["marketing.pricing.row.ontology.label", "marketing.pricing.row.ontology.starter", "marketing.pricing.row.ontology.team", "marketing.pricing.row.ontology.enterprise"],
  ["marketing.pricing.row.logic.label", "marketing.pricing.row.logic.starter", "marketing.pricing.row.logic.team", "marketing.pricing.row.logic.enterprise"],
  ["marketing.pricing.row.connectors.label", "marketing.pricing.row.connectors.starter", "marketing.pricing.row.connectors.team", "marketing.pricing.row.connectors.enterprise"],
  ["marketing.pricing.row.audit.label", "marketing.pricing.row.audit.starter", "marketing.pricing.row.audit.team", "marketing.pricing.row.audit.enterprise"],
  ["marketing.pricing.row.deployment.label", "marketing.pricing.row.deployment.starter", "marketing.pricing.row.deployment.team", "marketing.pricing.row.deployment.enterprise"],
  ["marketing.pricing.row.usage.label", "marketing.pricing.row.usage.starter", "marketing.pricing.row.usage.team", "marketing.pricing.row.usage.enterprise"],
  ["marketing.pricing.row.support.label", "marketing.pricing.row.support.starter", "marketing.pricing.row.support.team", "marketing.pricing.row.support.enterprise"]
] as const satisfies readonly KeyQuad[];

const pricingAddOnKeys = [
  "marketing.pricing.addOn.0",
  "marketing.pricing.addOn.1",
  "marketing.pricing.addOn.2",
  "marketing.pricing.addOn.3",
  "marketing.pricing.addOn.4",
  "marketing.pricing.addOn.5"
] as const satisfies readonly MessageKey[];

export type MarketingPricingCopy = {
  activePlan: string;
  addOns: string[];
  addOnsKicker: string;
  addOnsSummary: string;
  addOnsTitle: string;
  canceledPlan: string;
  checkoutBusy: string;
  checkoutCancel: string;
  checkoutError: string;
  checkoutSuccess: string;
  checking: string;
  compareTitle: string;
  contactSales: string;
  eyebrow: string;
  loadError: string;
  note: string;
  noteHeadline: string;
  noteTitle: string;
  primary: string;
  providerNotConfigured: string;
  rows: string[][];
  signIn: string;
  subscribe: string;
  summary: string;
  tiers: Array<{
    cadence: string;
    cta: string;
    description: string;
    features: string[];
    name: string;
    price: string;
  }>;
  title: string;
};

export function createMarketingHomeCopy(i18n: I18nApi): MarketingHomeCopy {
  const t: I18nApi["t"] = (key, params) => i18n.t(key, params);

  return {
    aipNowCatalogLabel: t("marketing.home.aipNow.catalog.label"),
    aipNowCatalogValue: t("marketing.home.aipNow.catalog.value"),
    aipNowCategories: aipNowCategoryKeys.map(([id, key]) => ({ id, label: t(key) })),
    aipNowCta: t("marketing.home.aipNow.cta"),
    aipNowEyebrow: t("marketing.home.aipNow.eyebrow"),
    aipNowHeroTitle: t("marketing.aipNow.heroTitle"),
    aipNowHeroLineOne: t("marketing.aipNow.heroLineOne"),
    aipNowHeroLineTwo: t("marketing.aipNow.heroLineTwo"),
    aipNowExplore: t("marketing.aipNow.explore"),
    aipNowFeaturedLabel: t("marketing.aipNow.featured"),
    aipNowFilterLabel: t("marketing.home.aipNow.filterLabel"),
    aipNowFunctionsLabel: t("marketing.aipNow.functions"),
    aipNowAllFunctions: t("marketing.aipNow.function.all"),
    aipNowFunctions: aipNowFunctionKeys.map(([id, key]) => ({ id, label: t(key) })),
    aipNowGovernanceLabel: t("marketing.home.aipNow.governance.label"),
    aipNowGovernanceValue: t("marketing.home.aipNow.governance.value"),
    aipNowLifecycle: aipNowLifecycleKeys.map((keys) => keys.map((key) => t(key)) as [string, string, string]),
    aipNowMappingLabel: t("marketing.home.aipNow.mapping.label"),
    aipNowMappingValue: t("marketing.home.aipNow.mapping.value"),
    aipNowSecondaryCta: t("marketing.home.aipNow.secondaryCta"),
    aipNowSearchPlaceholder: t("marketing.aipNow.searchPlaceholder"),
    aipNowNoResults: t("marketing.aipNow.noResults"),
    aipNowBackToFeatured: t("marketing.aipNow.detail.back"),
    aipNowHowItWorks: t("marketing.aipNow.detail.howItWorks"),
    aipNowInstall: t("marketing.aipNow.detail.install"),
    aipNowInstallLead: t("marketing.aipNow.detail.installLead"),
    aipNowInstallInputs: t("marketing.aipNow.detail.installInputs"),
    aipNowOpenProject: t("marketing.aipNow.detail.openProject"),
    aipNowOverview: t("marketing.aipNow.detail.overview"),
    aipNowPackageContents: t("marketing.aipNow.detail.packageContents"),
    aipNowSolutions: aipNowSolutionKeys.map((solution) => ({
      capabilities: solution.capabilities.map((capability) =>
        t(`marketing.aipNow.solution.${solution.key}.capability.${capability}` as MessageKey)
      ),
      categoryId: solution.categoryId,
      detailHref: solution.detailHref,
      functionId: solution.functionId,
      installHref: solution.installHref,
      installInputs: [0, 1, 2].map((index) =>
        t(`marketing.aipNow.solution.${solution.key}.installInput.${index}` as MessageKey)
      ),
      learningSteps: [0, 1, 2, 3].map((index) =>
        t(`marketing.aipNow.solution.${solution.key}.step.${index}` as MessageKey)
      ),
      packageContents: [0, 1, 2, 3].map((index) =>
        t(`marketing.aipNow.solution.${solution.key}.package.${index}` as MessageKey)
      ),
      projectHref: solution.projectHref,
      scenarioId: solution.key,
      eyebrow: t(`marketing.aipNow.solution.${solution.key}.eyebrow` as MessageKey),
      overview: t(`marketing.aipNow.solution.${solution.key}.overview` as MessageKey),
      summary: t(`marketing.aipNow.solution.${solution.key}.summary` as MessageKey),
      title: t(`marketing.aipNow.solution.${solution.key}.title` as MessageKey)
    })),
    aipNowSummary: t("marketing.home.aipNow.summary"),
    aipNowTitle: t("marketing.home.aipNow.title"),
    architectureEyebrow: t("marketing.home.architectureEyebrow"),
    architectureSummary: t("marketing.home.architectureSummary"),
    architectureTitle: t("marketing.home.architectureTitle"),
    connectorsEyebrow: t("marketing.home.connectorsEyebrow"),
    connectorsSummary: t("marketing.home.connectorsSummary"),
    connectorsTitle: t("marketing.home.connectorsTitle"),
    discoverEyebrow: t("marketing.home.discoverEyebrow"),
    discoverSummary: t("marketing.home.discoverSummary"),
    discoverTitle: t("marketing.home.discoverTitle"),
    discoveryCards: discoveryKeys.map((card) => ({
      artwork: discoveryArtwork(card),
      body: t(card.body),
      cta: t(card.cta),
      href: marketingProductHref(card.id),
      id: card.id,
      kicker: t(card.kicker),
      title: t(card.title),
      visual: card.visual
    })),
    eyebrow: t("marketing.home.eyebrow"),
    footer: t("marketing.home.footer"),
    heroSummary: t("marketing.home.heroSummary"),
    heroTitle: t("marketing.home.heroTitle"),
    journey: journeyKeys.map((keys) => keys.map((key) => t(key))),
    layers: layerKeys.map((keys) => keys.map((key) => t(key))),
    mapEyebrow: t("marketing.home.mapEyebrow"),
    mapSummary: t("marketing.home.mapSummary"),
    mapTitle: t("marketing.home.mapTitle"),
    model: homeModelKeys.map((keys) => keys.map((key) => t(key))),
    modelLabel: t("marketing.home.modelLabel"),
    modules: moduleKeys.map((module) => [
      t(module.kicker),
      t(module.title),
      t(module.body),
      module.tags.map((key) => t(key))
    ]),
    modulesEyebrow: t("marketing.home.modulesEyebrow"),
    modulesSummary: t("marketing.home.modulesSummary"),
    modulesTitle: t("marketing.home.modulesTitle"),
    primaryCta: t("marketing.home.primaryCta"),
    proof: proofKeys.map((keys) => keys.map((key) => t(key))),
    proofEyebrow: t("marketing.home.proofEyebrow"),
    proofSummary: t("marketing.home.proofSummary"),
    proofTitle: t("marketing.home.proofTitle"),
    productArchitecture: productArchitectureKeys.map((keys) => keys.map((key) => t(key))),
    productDetails: discoveryKeys.map((card) => {
      const profile = marketingProductProfiles[card.id];
      const title = t(card.title);
      const body = t(card.body);
      const serviceName = t(productMessageKey(card.id, "serviceName"));
      const signals = Array.from({ length: profile.signalCount }, (_, index) =>
        t(productMessageKey(card.id, `signal.${index}`))
      );
      return {
        architectureLead: t("marketing.product.architectureLead", { product: title }),
        artwork: discoveryArtwork(card),
        body,
        briefTitle: t("marketing.product.briefTitle"),
        capabilityLead: t("marketing.product.capabilityLead", { product: title, service: serviceName }),
        cta: t(card.cta),
        href: marketingProductHref(card.id),
        id: card.id,
        internalBrief: t("marketing.product.internalBrief", { product: title, service: serviceName }),
        kicker: t(card.kicker),
        metric: t(productMessageKey(card.id, "metric")),
        navArchitecture: t("marketing.product.nav.architecture"),
        navCapabilities: t("marketing.product.nav.capabilities"),
        navOverview: t("marketing.product.nav.overview"),
        navUseCases: t("marketing.product.nav.useCases"),
        overview: t("marketing.product.overview", { product: title, service: serviceName, summary: body }),
        primaryAction: t("marketing.product.primaryAction"),
        proof: t("marketing.product.proof", { product: title }),
        secondaryAction: t("marketing.product.secondaryAction"),
        serviceName,
        signalLabel: t("marketing.product.signalLabel"),
        signals,
        stage: profile.stage,
        title,
        useCaseLead: t("marketing.product.useCaseLead", { product: title }),
        visual: card.visual,
        workspaceLabel: t("marketing.product.workspaceLabel"),
        workspaceRoute: profile.workspaceRoute
      };
    }),
    secondaryCta: t("marketing.home.secondaryCta"),
    signIn: t("marketing.home.signIn")
  };
}

export function createMarketingPricingCopy(i18n: I18nApi): MarketingPricingCopy {
  const t = (key: MessageKey) => i18n.t(key);

  return {
    activePlan: t("marketing.pricing.activePlan"),
    addOns: pricingAddOnKeys.map(t),
    addOnsKicker: t("marketing.pricing.addOnsKicker"),
    addOnsSummary: t("marketing.pricing.addOnsSummary"),
    addOnsTitle: t("marketing.pricing.addOnsTitle"),
    canceledPlan: t("marketing.pricing.canceledPlan"),
    checkoutBusy: t("marketing.pricing.checkoutBusy"),
    checkoutCancel: t("marketing.pricing.checkoutCancel"),
    checkoutError: t("marketing.pricing.checkoutError"),
    checkoutSuccess: t("marketing.pricing.checkoutSuccess"),
    checking: t("marketing.pricing.checking"),
    compareTitle: t("marketing.pricing.compareTitle"),
    contactSales: t("marketing.pricing.contactSales"),
    eyebrow: t("marketing.pricing.eyebrow"),
    loadError: t("marketing.pricing.loadError"),
    note: t("marketing.pricing.note"),
    noteHeadline: t("marketing.pricing.noteHeadline"),
    noteTitle: t("marketing.pricing.noteTitle"),
    primary: t("marketing.pricing.primary"),
    providerNotConfigured: t("marketing.pricing.providerNotConfigured"),
    rows: pricingRowKeys.map((keys) => keys.map(t)),
    signIn: t("marketing.pricing.signIn"),
    subscribe: t("marketing.pricing.subscribe"),
    summary: t("marketing.pricing.summary"),
    tiers: pricingTierKeys.map((tier) => ({
      cadence: t(tier.cadence),
      cta: t(tier.cta),
      description: t(tier.description),
      features: tier.features.map(t),
      name: t(tier.name),
      price: t(tier.price)
    })),
    title: t("marketing.pricing.title")
  };
}
