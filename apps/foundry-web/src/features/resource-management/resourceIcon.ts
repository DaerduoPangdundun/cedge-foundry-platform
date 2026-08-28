import { IconNames, type IconName } from "@blueprintjs/icons";
import type { PlatformProjectResourceRecord } from "../../shared/types";

const blueprintIconNames = new Set<IconName>(Object.values(IconNames));

export function safeBlueprintIconName(value: string | null | undefined, fallback: IconName = "document"): IconName {
  return value && blueprintIconNames.has(value as IconName) ? (value as IconName) : fallback;
}

export function projectResourceIcon(resource: PlatformProjectResourceRecord): IconName {
  if (resource.icon) return safeBlueprintIconName(resource.icon);
  if (resource.kind === "folder") return "folder-open";
  if (resource.kind === "repository") return "git-repo";
  if (resource.kind === "workspace") return "application";
  if (resource.kind === "link") return "link";
  return "document";
}
