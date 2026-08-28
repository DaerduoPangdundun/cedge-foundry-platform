import { useEffect, useState } from "react";
import {
  loadWorkshopMapScenarioRuntime,
  type WorkshopMapScenarioRuntime
} from "../model/workshopMapScenario";

type WorkshopMapScenarioState =
  | { status: "disabled" }
  | { status: "loading" }
  | { status: "error"; error: string }
  | ({ status: "ready" } & WorkshopMapScenarioRuntime);

export function useWorkshopMapScenario({
  projectId,
  regenerate,
  scenarioId
}: {
  projectId?: string;
  regenerate: boolean;
  scenarioId?: string;
}): WorkshopMapScenarioState {
  const [state, setState] = useState<WorkshopMapScenarioState>({ status: "disabled" });

  useEffect(() => {
    if (!projectId || !scenarioId) {
      setState({ status: "disabled" });
      return undefined;
    }
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const load = async () => {
      try {
        const runtime = await loadWorkshopMapScenarioRuntime(
          projectId,
          scenarioId,
          controller.signal
        );
        if (!disposed) setState({ status: "ready", ...runtime });
      } catch (error) {
        if (!disposed && !controller.signal.aborted) {
          setState({
            status: "error",
            error: error instanceof Error ? error.message : "Scenario unavailable"
          });
        }
      } finally {
        if (!disposed && regenerate) timer = setTimeout(load, 5_000);
      }
    };
    setState({ status: "loading" });
    void load();
    return () => {
      disposed = true;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [projectId, regenerate, scenarioId]);

  return state;
}
