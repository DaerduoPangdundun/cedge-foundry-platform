import type { OntologyCatalogResponse, OntologyObjectTypeDefinition, OntologyWorkingCatalogContext } from "#shared/ontology";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../i18n/context";
import { apiGet } from "./api";
import { localizedText } from "./localized-text";
import { withProjectIdQuery } from "./project-query";

type WorkingScope = {
  projectId: string;
  branchId: string;
  revision: string;
  attempt: number;
};
type WorkingCatalog = OntologyCatalogResponse & { workingContext: OntologyWorkingCatalogContext };
type WorkingSnapshot = { scope: WorkingScope; catalog?: WorkingCatalog; error?: string };

export function useOntologyWorkingCatalog(
  projectId: string | undefined,
  branchId: string,
  revision: string,
  enabled: boolean
) {
  const { locale } = useI18n();
  const [attempt, setAttempt] = useState(0);
  const scope = useMemo<WorkingScope | null>(
    () => enabled && projectId && branchId !== "main" ? { projectId, branchId, revision, attempt } : null,
    [enabled, projectId, branchId, revision, attempt]
  );
  const [snapshot, setSnapshot] = useState<WorkingSnapshot>();
  const current = snapshot?.scope === scope ? snapshot : undefined;

  useEffect(() => {
    if (!scope) return;
    const controller = new AbortController();
    const { signal } = controller;
    const path = withProjectIdQuery("/api/ontology/catalog?includeWorkingContext=true", scope.projectId, scope.branchId);
    void apiGet<OntologyCatalogResponse>(path, { signal }).then(response => {
      if (signal.aborted) return;
      const context = response.workingContext;
      if (!context?.registry || context.projectId !== scope.projectId
        || (context.branchId !== scope.branchId && context.branchReference !== scope.branchId)
        || context.registry.version !== response.baseVersion) {
        throw new Error("The Ontology catalog did not match the selected project and branch.");
      }
      setSnapshot({ scope, catalog: { ...response, workingContext: context } });
    }).catch(error => {
      if (!signal.aborted) setSnapshot({ scope, error: error instanceof Error ? error.message : String(error) });
    });
    return () => controller.abort();
  }, [scope]);

  const status: "published" | "loading" | "ready" | "loadFailed" =
    !scope ? "published" : current?.catalog ? "ready" : current?.error ? "loadFailed" : "loading";
  const catalog = useMemo(() => {
    if (!current?.catalog) return undefined;
    const { workingContext, ...response } = current.catalog;
    const displayObjectType = (objectType: OntologyObjectTypeDefinition) => ({
      ...objectType, pluralName: localizedText(objectType.pluralName, locale) ?? undefined
    });
    return {
      ...response,
      canonicalObjectTypes: response.canonicalObjectTypes.map(displayObjectType),
      draftObjectTypes: response.draftObjectTypes.map(displayObjectType),
      workingContext: {
        ...workingContext,
        registry: { ...workingContext.registry, objectTypes: workingContext.registry.objectTypes.map(displayObjectType) }
      }
    };
  }, [current?.catalog, locale]);
  return {
    status,
    catalog,
    error: current?.error,
    refresh: () => setAttempt(previous => previous + 1)
  };
}

export type OntologyWorkingCatalogState = ReturnType<typeof useOntologyWorkingCatalog>;
