import type { LinkType } from "./types";

type OntologyLinkStatusSource = Pick<LinkType, "developmentStatus" | "implemented" | "status">;

export function ontologyLinkDisplayStatus(link: OntologyLinkStatusSource): string {
  if (link.implemented) return "ready";
  return nonEmptyStatus(link.status) ?? nonEmptyStatus(link.developmentStatus) ?? "planned";
}

function nonEmptyStatus(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
