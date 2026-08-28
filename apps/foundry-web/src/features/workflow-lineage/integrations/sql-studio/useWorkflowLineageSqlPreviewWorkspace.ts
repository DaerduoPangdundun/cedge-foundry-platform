import { useEffect, useState } from "react";
import type { SqlStudioWorkspaceResponse } from "#shared/sql-studio";
import { withProjectIdQuery } from "../../../../shared/project-query";
import { loadSqlStudioWorkspace } from "../../../sql-studio/services/sqlStudioService";

export function useWorkflowLineageSqlPreviewWorkspace({
  currentProjectId,
  enabled,
  sourceKey
}: {
  currentProjectId: string | null;
  enabled: boolean;
  sourceKey: string;
}): SqlStudioWorkspaceResponse | null {
  const [workspace, setWorkspace] = useState<SqlStudioWorkspaceResponse | null>(null);

  useEffect(() => {
    if (!enabled) {
      setWorkspace(null);
      return;
    }
    let cancelled = false;
    setWorkspace(null);
    loadSqlStudioWorkspace(withProjectIdQuery("/api/sql-studio", currentProjectId))
      .then((response) => {
        if (!cancelled) setWorkspace(response);
      })
      .catch(() => {
        if (!cancelled) setWorkspace(null);
      });
    return () => {
      cancelled = true;
    };
  }, [currentProjectId, enabled, sourceKey]);

  return workspace;
}
