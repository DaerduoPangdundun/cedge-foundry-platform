import { ontologyScopedResourceKey, type OntologyObjectTypeReference, type OntologyObjectUsageResponse } from "#shared/ontology";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { apiGet } from "../../../shared/api";
import { withProjectIdQuery } from "../../../shared/project-query";

export function useObjectUsageTelemetry({
  objectType,
  projectId,
  branchId
}: {
  objectType: OntologyObjectTypeReference;
  projectId: string | null;
  branchId: string;
}) {
  const unavailable = useI18n().t("ontology.objectUsage.unavailable");
  const { id, resourceId, resourceType } = objectType;
  const parameters = new URLSearchParams({ objectTypeProjectId: objectType.projectId ?? "" });
  if (resourceId) parameters.set("resourceId", resourceId);
  if (resourceType) parameters.set("resourceType", resourceType);
  const path = projectId ? withProjectIdQuery(`/api/ontology/object-types/${encodeURIComponent(id)}/usage?${parameters}`,
    projectId, branchId === "main" ? undefined : branchId) : null;
  const scope = ontologyScopedResourceKey(objectType);
  const [result, setResult] = useState<{ path: string; telemetry?: OntologyObjectUsageResponse; error?: string }>();
  const current = path === result?.path ? result : undefined;

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const { signal } = controller;
    void apiGet<OntologyObjectUsageResponse>(path, { signal }).then(telemetry => {
      if (signal.aborted) return;
      if (telemetry.objectTypeReference && ontologyScopedResourceKey(telemetry.objectTypeReference) !== scope) {
        setResult({ path, error: unavailable });
      } else setResult({ path, telemetry });
    }, (cause: unknown) => {
      if (!signal.aborted) setResult({ path, error: cause instanceof Error ? cause.message : unavailable });
    });
    return () => controller.abort();
  }, [path, scope, unavailable]);

  return { telemetry: current?.telemetry ?? null, error: current?.error ?? null, loading: Boolean(path && !current) };
}
