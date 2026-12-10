import type { WorkshopPublishedAppRecord } from "#shared/workshop";
import { createHash } from "node:crypto";
export function workshopPublicationSha256(value: unknown): string {
  const canonical = (item: unknown): string => Array.isArray(item) ? `[${item.map(canonical).join(",")}]`
    : item && typeof item === "object" ? `{${Object.entries(item).filter(([, value]) => value !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => `${JSON.stringify(key)}:${canonical(value)}`).join(",")}}`
      : JSON.stringify(item) ?? "null";
  return createHash("sha256").update(canonical(value)).digest("hex");
}


/** Stable authority state across legacy normalization and current persisted publications. */
export function workshopPublishedStateSha256(record: WorkshopPublishedAppRecord): string {
  const sharePolicy = record.sharePolicy ?? { mode: "project_members", inheritedProjectAccess: true, members: [], updatedAt: record.publishedAt, updatedBy: record.publishedBy };
  const history = record.versionHistory?.length ? record.versionHistory : [record];
  return workshopPublicationSha256({ version: record.version, payload: record.payload, sharePolicy,
    history: history.map(version => ({ version: version.version, payload: version.payload })).sort((a, b) => a.version - b.version) });
}
