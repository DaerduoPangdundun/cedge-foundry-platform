import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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

type ScheduleScope = { url: ScopedPipelineUrl };

interface ScheduleView {
  schedules: PipelineBuildScheduleRecord[];
  loading: boolean;
  mutating: boolean;
}

const emptyView: ScheduleView = { schedules: [], loading: false, mutating: false };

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
  const scope = useMemo<ScheduleScope | null>(() => activeProjectId && activeResourceId
    ? { url: scopedPipelineUrl }
    : null, [activeProjectId, activeResourceId, scopedPipelineUrl]);
  const [state, setState] = useState<{ scope: ScheduleScope; view: ScheduleView } | null>(null);
  const activeScope = useRef<ScheduleScope | null>(null);
  const latestLoad = useRef<symbol | null>(null);
  const activeMutation = useRef<symbol | null>(null);

  useLayoutEffect(() => {
    activeScope.current = scope;
    return () => {
      activeScope.current = null;
      latestLoad.current = null;
      activeMutation.current = null;
    };
  }, [scope]);

  const updateView = useCallback((scope: ScheduleScope, change: Partial<ScheduleView>) => {
    setState((current) => ({
      scope,
      view: { ...(current?.scope === scope ? current.view : emptyView), ...change }
    }));
  }, []);

  const refreshSchedules = useCallback(async () => {
    if (!scope || activeScope.current !== scope) return false;
    const load = Symbol();
    latestLoad.current = load;
    updateView(scope, { loading: true });
    try {
      const response = await loadPipelineBuildSchedulesState(scope.url);
      if (latestLoad.current !== load) return false;
      updateView(scope, { schedules: response.schedules, loading: false });
      return true;
    } catch (error) {
      if (latestLoad.current !== load) return false;
      updateView(scope, { schedules: [], loading: false });
      setNotice(error instanceof Error ? error.message : i18n.t("pipeline.schedule.loadFailed"));
      return false;
    }
  }, [i18n, scope, setNotice, updateView]);

  useEffect(() => {
    void refreshSchedules();
  }, [refreshSchedules]);

  const mutateSchedule = useCallback(async (request: PipelineBuildScheduleMutationRequest) => {
    if (activeScope.current !== scope || activeMutation.current) return false;
    if (!scope) {
      setNotice(i18n.t("pipeline.versionControl.workspaceRequired"));
      return false;
    }
    const mutation = Symbol();
    activeMutation.current = mutation;
    updateView(scope, { mutating: true });
    try {
      const response = await mutatePipelineBuildScheduleState(scope.url, request);
      if (activeMutation.current !== mutation) return false;
      // The saved list supersedes reads that could have observed the previous version.
      latestLoad.current = null;
      updateView(scope, { schedules: response.schedules, loading: false });
      setNotice(i18n.t("pipeline.schedule.saved"));
      return true;
    } catch (error) {
      if (activeMutation.current === mutation) {
        setNotice(error instanceof Error ? error.message : i18n.t("pipeline.schedule.saveFailed"));
      }
      return false;
    } finally {
      if (activeMutation.current === mutation) {
        activeMutation.current = null;
        updateView(scope, { mutating: false });
      }
    }
  }, [i18n, scope, setNotice, updateView]);

  return {
    ...(state?.scope === scope ? state.view : emptyView),
    mutateSchedule,
    refreshSchedules
  };
}
