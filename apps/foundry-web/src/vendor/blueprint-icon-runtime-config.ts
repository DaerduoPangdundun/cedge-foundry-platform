export const foundryInitialShellBlueprintIconNames = [
  "applications",
  "arrow-right",
  "caret-down",
  "changes",
  "chat",
  "cog",
  "cube",
  "database",
  "document",
  "folder-close",
  "globe",
  "help",
  "layers",
  "page-layout",
  "search"
] as const;

export type FoundryInitialShellBlueprintIconName = typeof foundryInitialShellBlueprintIconNames[number];
