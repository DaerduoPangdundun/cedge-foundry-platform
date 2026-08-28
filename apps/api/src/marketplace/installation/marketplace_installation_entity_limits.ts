import type {
  MarketplaceInstallationPreflightIssue,
  MarketplaceOntologyEntityBudget,
  MarketplaceOntologyEntityCounts,
  MarketplaceOntologyEntityKind,
  MarketplaceProduct,
} from "#shared/marketplace";
import { MarketplaceError } from "../core/marketplace_error.js";

/**
 * Official Marketplace installation-job limits for Ontology entities.
 *
 * Counts are distinct across the complete dependency-ordered job. Shared
 * Property Types and Interfaces are currently embedded references in our
 * portable Object/Action packages, so their canonical IDs are counted from
 * those package contracts instead of from UI projections.
 */
export const MARKETPLACE_INSTALLATION_ONTOLOGY_ENTITY_LIMITS: MarketplaceOntologyEntityCounts = {
  object_type: 500,
  shared_property_type: 500,
  link_type: 500,
  action_type: 750,
  interface: 200,
};

const ENTITY_LABELS: Record<MarketplaceOntologyEntityKind, string> = {
  object_type: "Object Types",
  shared_property_type: "Shared Property Types",
  link_type: "Link Types",
  action_type: "Actions",
  interface: "Interfaces",
};

export interface MarketplaceInstallationOntologyEntityAssessment {
  budget: MarketplaceOntologyEntityBudget;
  issues: MarketplaceInstallationPreflightIssue[];
}

export function marketplaceInstallationOntologyEntityAssessment(
  products: readonly MarketplaceProduct[],
): MarketplaceInstallationOntologyEntityAssessment {
  const identities: Record<MarketplaceOntologyEntityKind, Set<string>> = {
    object_type: new Set(),
    shared_property_type: new Set(),
    link_type: new Set(),
    action_type: new Set(),
    interface: new Set(),
  };

  for (const product of products) {
    for (const packaged of product.content.ontologyObjects) {
      addIdentity(identities.object_type, packaged.definition.id);
      for (const property of packaged.definition.properties) {
        addIdentity(identities.shared_property_type, property.sharedPropertyId);
      }
      for (const interfaceId of packaged.definition.interfaces ?? []) {
        addIdentity(identities.interface, interfaceId);
      }
    }
    for (const packaged of product.content.ontologyLinks ?? []) {
      addIdentity(identities.link_type, packaged.definition.id);
    }
    for (const packaged of product.content.actionTypes) {
      addIdentity(identities.action_type, packaged.definition.id);
      for (const interfaceId of packaged.dependencies.interfaceIds) {
        addIdentity(identities.interface, interfaceId);
      }
    }
  }

  const counts = Object.fromEntries(
    Object.entries(identities).map(([kind, ids]) => [kind, ids.size]),
  ) as MarketplaceOntologyEntityCounts;
  const issues = (Object.keys(MARKETPLACE_INSTALLATION_ONTOLOGY_ENTITY_LIMITS) as MarketplaceOntologyEntityKind[])
    .flatMap((entityKind) => {
      const count = counts[entityKind];
      const limit = MARKETPLACE_INSTALLATION_ONTOLOGY_ENTITY_LIMITS[entityKind];
      return count > limit ? [{
        code: "ontology_entity_limit_exceeded" as const,
        entityKind,
        count,
        limit,
        message: `Marketplace installation job contains ${count} ${ENTITY_LABELS[entityKind]}; the supported limit is ${limit}.`,
      }] : [];
    });

  return {
    budget: {
      counts,
      limits: { ...MARKETPLACE_INSTALLATION_ONTOLOGY_ENTITY_LIMITS },
    },
    issues,
  };
}

export function assertMarketplaceInstallationOntologyEntityLimits(
  products: readonly MarketplaceProduct[],
): MarketplaceOntologyEntityBudget {
  const assessment = marketplaceInstallationOntologyEntityAssessment(products);
  if (assessment.issues.length) {
    throw new MarketplaceError(
      assessment.issues.map((issue) => issue.message).join(" "),
      422,
    );
  }
  return assessment.budget;
}

function addIdentity(target: Set<string>, value: string | undefined): void {
  const normalized = value?.trim();
  if (normalized) target.add(normalized);
}
