import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type {
  SqlStudioWorksheet,
  SqlStudioWorkspaceResponse as SqlStudioWorkspace
} from "#shared/sql-studio";
import { stageSqlStudioWorksheetDraft } from "../services/sqlStudioService";

export type SqlStudioDraftStageStatus = "idle" | "staging" | "staged" | "error";

export function useSqlStudioDraftStaging({
  enabled,
  path,
  sql,
  worksheet,
  worksheetDirty,
  setWorkspace,
  onError
}: {
  enabled: boolean;
  path: string;
  sql: string;
  worksheet: SqlStudioWorksheet | null;
  worksheetDirty: boolean;
  setWorkspace: Dispatch<SetStateAction<SqlStudioWorkspace | null>>;
  onError: (message: string) => void;
}): SqlStudioDraftStageStatus {
  const [status, setStatus] = useState<SqlStudioDraftStageStatus>("idle");
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    if (!enabled || !worksheet || (!worksheetDirty && !worksheet.staged)) {
      setStatus("idle");
      return undefined;
    }
    if (
      worksheetDirty
      && worksheet.staged?.sql === sql
      && worksheet.staged.baseVersion === worksheet.version
    ) {
      setStatus("staged");
      return undefined;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setStatus("staging");
      void stageSqlStudioWorksheetDraft(path, {
        worksheetId: worksheet.id,
        sql,
        baseVersion: worksheet.version
      }, controller.signal)
        .then((response) => {
          if (controller.signal.aborted) return;
          setWorkspace((current) => (
            current?.project.id === response.workspace.project.id
              ? response.workspace
              : current
          ));
          setStatus(response.worksheet.staged ? "staged" : "idle");
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setStatus("error");
          onErrorRef.current(error instanceof Error ? error.message : "Worksheet draft staging failed");
        });
    }, 800);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    enabled,
    path,
    setWorkspace,
    sql,
    worksheet?.id,
    worksheet?.staged?.sql,
    worksheet?.version,
    worksheetDirty
  ]);

  return status;
}
