export const foundryPlatformMaintenanceDatabaseUrlKeys = [
  "FOUNDRY_MIGRATION_DATABASE_URL",
  "FOUNDRY_DATABASE_URL",
  "DATABASE_URL"
];

export const foundryPlatformMaintenanceDatabaseUrlRequirement =
  "FOUNDRY_MIGRATION_DATABASE_URL, FOUNDRY_DATABASE_URL, or DATABASE_URL is required.";

export function resolveMaterializationNamespace(namespace, env = process.env) {
  return namespace?.trim() || env.PLATFORM_FOUNDRY_RUNTIME_ID?.trim() || "foundry-platform";
}

export function resolveFoundryPlatformMaintenanceDatabaseUrl(env = process.env) {
  for (const key of foundryPlatformMaintenanceDatabaseUrlKeys) {
    const value = env?.[key];
    if (typeof value === "string" && value.trim()) {
      return {
        connectionString: value.trim(),
        source: key
      };
    }
  }
  return null;
}
