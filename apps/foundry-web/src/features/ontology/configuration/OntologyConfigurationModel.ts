import type { FoundryConfigDraftRecord } from "../../../shared/types";
import type { I18nApi } from "../../../i18n";

export function configurationModeLabel(mode: string | undefined, i18n: I18nApi): string {
  const normalized = mode?.trim().toLowerCase();
  if (normalized === "configured_overlay") {
    return i18n.t("ontology.configuration.mode.configuredOverlay");
  }
  return mode?.trim() || i18n.status("unknown");
}

export function configurationWarningLabel(warning: string, i18n: I18nApi): string {
  if (i18n.locale === "en-US") return warning;
  const linkTypeId = linkTypeIdForConfigurationWarning(warning);
  if (!linkTypeId) return warning;
  return i18n.t("ontology.configuration.warning.pluralDisplayName", { link: linkTypeId });
}

export function linkTypeIdForConfigurationWarning(warning: string): string | null {
  const match = /^Link\s+(.+?)\s+(?:from|to)\s+side\b/.exec(warning);
  return match?.[1]?.trim() || null;
}

export function pendingLinkDraftForConfigurationWarning(
  warning: string,
  drafts: readonly FoundryConfigDraftRecord[],
  projectId?: string | null
): FoundryConfigDraftRecord | null {
  const linkTypeId = linkTypeIdForConfigurationWarning(warning);
  if (!linkTypeId) return null;
  return drafts
    .filter((draft) =>
      draft.status !== "published"
      && draft.status !== "rejected"
      && (!projectId || draftProjectId(draft) === projectId)
      && ontologyLinkIds(draft).includes(linkTypeId)
    )
    .sort((left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) || right.draftId.localeCompare(left.draftId)
    )[0] ?? null;
}

function ontologyLinkIds(draft: FoundryConfigDraftRecord): string[] {
  if (draft.kind !== "ontology") return [];
  const payload = draft.payload ?? {};
  const links = Array.isArray(payload.links) ? payload.links : [];
  return links.flatMap((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const id = (value as Record<string, unknown>).id;
    return typeof id === "string" && id.trim() ? [id.trim()] : [];
  });
}

function draftProjectId(draft: FoundryConfigDraftRecord): string | undefined {
  if (draft.projectId?.trim()) return draft.projectId.trim();
  const payload = draft.payload ?? {};
  const directProjectId = stringValue(payload.projectId);
  if (directProjectId) return directProjectId;
  const links = Array.isArray(payload.links) ? payload.links : [];
  for (const value of links) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const link = value as Record<string, unknown>;
    const projectId = stringValue(link.projectId) || stringValue(recordValue(link.projectBinding)?.projectId);
    if (projectId) return projectId;
  }
  return undefined;
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
