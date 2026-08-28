import type { PlatformProjectDefinition } from "#shared/projects";

export const INTERNAL_PLATFORM_PROJECT_ID = "platform-system";

export const INTERNAL_PLATFORM_PROJECT_DEFINITION: PlatformProjectDefinition = {
  projectId: INTERNAL_PLATFORM_PROJECT_ID,
  projectName: "Platform Infrastructure",
  portfolio: "Platform",
  description: "Internal platform infrastructure namespace for runtime configuration and system validation.",
  kind: "system",
  defaultSection: "overview",
  tags: ["platform", "infrastructure", "internal"]
};

export function isInternalPlatformProjectId(projectId: string): boolean {
  return projectId === INTERNAL_PLATFORM_PROJECT_ID;
}
