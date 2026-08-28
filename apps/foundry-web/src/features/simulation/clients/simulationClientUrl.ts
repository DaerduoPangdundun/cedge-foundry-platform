import { withProjectIdQuery } from "../../../shared/project-query";

export type ScopedSimulationUrl = (path: string) => string;

export function createProjectScopedSimulationUrl(projectId: string | null | undefined): ScopedSimulationUrl {
  return (path) => withProjectIdQuery(path, projectId);
}

export function setOptionalNumber(params: URLSearchParams, name: string, value: number | undefined): void {
  if (value !== undefined) params.set(name, String(value));
}

export function setOptionalText(params: URLSearchParams, name: string, value: string | undefined): void {
  const text = value?.trim();
  if (text) params.set(name, text);
}
