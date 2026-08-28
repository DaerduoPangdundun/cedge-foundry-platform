import { useCallback, useEffect, useState } from "react";
import type {
  PipelineBuildScheduleMutationRequest,
  PipelineBuildScheduleRecord
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  loadPipelineBuildSchedulesState,
  mutatePipelineBuildScheduleState
} from "../clients/pipelineWorkspaceClient";
import type { ScopedPipelineUrl } from "../clients/pipelineApiClient";

export function usePipelineSchedulesController({
  activeProjectId,
  activeResourceId,
  i18n,
  scopedPipelineUrl,
  setNotice
}: {
  activeProjectId: string | null | undefined;
  activeResourceId: string | null | undefined;
  i18n: I18nApi;
  scopedPipelineUrl: ScopedPipelineUrl;
  setNotice: (notice: string | null) => void;
}) {
  const [schedules, setSchedules] = useState<PipelineBuildScheduleRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [mutating, setMutating] = useState(false);

  const refreshSchedules = useCallback(async () => {
    if (!activeProjectId || !activeResourceId) {
      setSchedules([]);
      return false;
    }
    setLoading(true);
    try {
      const response = await loadPipelineBuildSchedulesState(scopedPipelineUrl);
      setSchedules(response.schedules);
      return true;
    } catch (error) {
      setSchedules([]);
      setNotice(error instanceof Error ? error.message : i18n.t("pipeline.schedule.loadFailed"));
      return false;
    } finally {
      setLoading(false);
    }
  }, [activeProjectId, activeResourceId, i18n, scopedPipelineUrl, setNotice]);

  useEffect(() => {
    void refreshSchedules();
  }, [refreshSchedules]);

  const mutateSchedule = useCallback(async (request: PipelineBuildScheduleMutationRequest) => {
    if (!activeProjectId || !activeResourceId) {
      setNotice(i18n.t("pipeline.versionControl.workspaceRequired"));
      return false;
    }
    setMutating(true);
    try {
      const response = await mutatePipelineBuildScheduleState(scopedPipelineUrl, request);
      setSchedules(response.schedules);
      setNotice(i18n.t("pipeline.schedule.saved"));
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("pipeline.schedule.saveFailed"));
      return false;
    } finally {
      setMutating(false);
    }
  }, [activeProjectId, activeResourceId, i18n, scopedPipelineUrl, setNotice]);

  return {
    loading,
    mutating,
    mutateSchedule,
    refreshSchedules,
    schedules
  };
}
