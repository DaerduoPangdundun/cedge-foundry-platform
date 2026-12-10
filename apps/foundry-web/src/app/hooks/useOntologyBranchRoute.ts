import { useCallback, useMemo, useRef, useState } from "react";
import { ontologyBranchScopeForRoute } from "../../shared/ontology-route";

export function useOntologyBranchRoute(projectId?: string) {
  const projectScope = useMemo(() => ({ projectId }), [projectId]);
  const activeProjectScope = useRef(projectScope);
  activeProjectScope.current = projectScope;
  const [target, setTarget] = useState(() => typeof window === "undefined" ? null : ontologyBranchScopeForRoute(window.location.href));

  const restoreOntologyBranchRoute = useCallback((href: string | null) => {
    setTarget(href ? ontologyBranchScopeForRoute(href) : null);
  }, []);

  const setOntologyBranchId = useCallback((branchId: string) => {
    if (activeProjectScope.current !== projectScope || !projectScope.projectId) return;
    const normalized = branchId.trim();
    setTarget(normalized && normalized.toLowerCase() !== "main"
      ? { projectId: projectScope.projectId, branchId: normalized }
      : null);
  }, [projectScope]);

  return {
    ontologyBranchId: target && target.projectId === projectId ? target.branchId : "main",
    restoreOntologyBranchRoute,
    setOntologyBranchId
  };
}
