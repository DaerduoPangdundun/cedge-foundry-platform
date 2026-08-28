import type { BusinessCapabilityValidationIssue } from "#shared/business-capability";
import type { I18nApi, MessageKey } from "../../i18n";
import { localizedRuntimeText } from "../../shared/runtime-ui";
import type { RuntimeBusinessCapability } from "../../shared/types";

export type CapabilityAlignmentRow = {
  capability: RuntimeBusinessCapability;
  title: string;
  summary: string;
  issueCount: number;
  errorCount: number;
  coverage: Array<{ key: MessageKey; count: number }>;
};

export type CapabilityRegistryRow = {
  id: string;
  capability: RuntimeBusinessCapability;
  capabilityTitle: string;
  kindKey: MessageKey;
  value: string;
  issueCount: number;
  errorCount: number;
};

export function buildCapabilityAlignmentRows(
  capabilities: RuntimeBusinessCapability[],
  issues: BusinessCapabilityValidationIssue[],
  i18n: I18nApi
): CapabilityAlignmentRow[] {
  const issueCountByCapability = new Map<string, { errors: number; total: number }>();
  for (const issue of issues) {
    const current = issueCountByCapability.get(issue.capabilityId) ?? { errors: 0, total: 0 };
    current.total += 1;
    if (issue.severity === "error") current.errors += 1;
    issueCountByCapability.set(issue.capabilityId, current);
  }

  return capabilities.slice(0, 6).map((capability) => {
    const issueCounts = issueCountByCapability.get(capability.id) ?? { errors: 0, total: 0 };
    return {
      capability,
      title: localizedRuntimeText(capability.title, i18n.locale) ?? capability.id,
      summary: localizedRuntimeText(capability.summary, i18n.locale) ?? capability.domain,
      issueCount: issueCounts.total,
      errorCount: issueCounts.errors,
      coverage: [
        { key: "businessCapabilities.objects", count: capability.objectTypes.length },
        { key: "businessCapabilities.actions", count: capability.actionTypes.length },
        { key: "businessCapabilities.sources", count: capability.dataSources.length },
        { key: "businessCapabilities.frontend", count: capability.frontendSections.length }
      ]
    };
  });
}

export function buildCapabilityRegistryRows(
  capabilities: RuntimeBusinessCapability[],
  issues: BusinessCapabilityValidationIssue[],
  i18n: I18nApi
): CapabilityRegistryRow[] {
  const issueCountByReference = new Map<string, { errors: number; total: number }>();
  for (const issue of issues) {
    const key = `${issue.capabilityId}:${issue.field}:${issue.value}`;
    const current = issueCountByReference.get(key) ?? { errors: 0, total: 0 };
    current.total += 1;
    if (issue.severity === "error") current.errors += 1;
    issueCountByReference.set(key, current);
  }

  const rows: CapabilityRegistryRow[] = [];
  for (const capability of capabilities) {
    const capabilityTitle = localizedRuntimeText(capability.title, i18n.locale) ?? capability.id;
    addCapabilityReferences(rows, capability, capabilityTitle, "objectTypes", "businessCapabilities.objects", capability.objectTypes, issueCountByReference);
    addCapabilityReferences(rows, capability, capabilityTitle, "links", "businessCapabilities.links", capability.links, issueCountByReference);
    addCapabilityReferences(rows, capability, capabilityTitle, "actionTypes", "businessCapabilities.actions", capability.actionTypes, issueCountByReference);
    addCapabilityReferences(rows, capability, capabilityTitle, "dataSources", "businessCapabilities.sources", capability.dataSources, issueCountByReference);
    addCapabilityReferences(rows, capability, capabilityTitle, "scenarios", "businessCapabilities.scenarios", capability.scenarios, issueCountByReference);
    addCapabilityReferences(rows, capability, capabilityTitle, "marketplaceProducts", "businessCapabilities.marketplace", capability.marketplaceProducts, issueCountByReference);
    addCapabilityReferences(rows, capability, capabilityTitle, "frontendSections", "businessCapabilities.frontend", capability.frontendSections, issueCountByReference);
    addCapabilityReferences(rows, capability, capabilityTitle, "toolboxes", "table.toolboxes", capability.toolboxes, issueCountByReference);
    addCapabilityReferences(rows, capability, capabilityTitle, "tools", "businessCapabilities.tools", capability.tools, issueCountByReference);
  }

  return rows.sort((left, right) => {
    if (left.issueCount !== right.issueCount) return right.issueCount - left.issueCount;
    return left.capabilityTitle.localeCompare(right.capabilityTitle, i18n.locale) || left.value.localeCompare(right.value, i18n.locale);
  });
}

function addCapabilityReferences(
  rows: CapabilityRegistryRow[],
  capability: RuntimeBusinessCapability,
  capabilityTitle: string,
  field: string,
  kindKey: MessageKey,
  values: string[],
  issueCountByReference: Map<string, { errors: number; total: number }>
) {
  for (const value of values) {
    const issueCounts = issueCountByReference.get(`${capability.id}:${field}:${value}`) ?? { errors: 0, total: 0 };
    rows.push({
      id: `${capability.id}:${field}:${value}`,
      capability,
      capabilityTitle,
      kindKey,
      value,
      issueCount: issueCounts.total,
      errorCount: issueCounts.errors
    });
  }
}
