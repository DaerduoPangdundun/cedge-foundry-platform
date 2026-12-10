import { useCallback, useEffect, useState } from "react";
import { loadContourDatasetSource, type ContourDatasetSource } from "../services/contourDatasetSource";

type LoadedSource = Awaited<ReturnType<typeof loadContourDatasetSource>>;
export function useContourDatasetSource(source: ContourDatasetSource | null, refreshToken = 0) {
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  const identity = source ? JSON.stringify([source.projectId, source.resourceId, refreshToken, revision]) : null;
  const [state, setState] = useState<{identity:string|null; data:LoadedSource|null; error:string|null; loading:boolean}>(
    {identity:null, data:null, error:null, loading:false});
  const projectId = source?.projectId;
  const resourceId = source?.resourceId;
  useEffect(() => {
    if (!projectId || !resourceId || !identity) {
      setState({identity:null,data:null,error:null,loading:false}); return;
    }
    const controller = new AbortController();
    setState({identity,data:null,error:null,loading:true});
    void loadContourDatasetSource({projectId,resourceId},controller.signal).then(data => {
      if (!controller.signal.aborted) setState({identity,data,error:null,loading:false});
    }).catch(error => {
      if (!controller.signal.aborted) setState({identity,data:null,error:error instanceof Error ? error.message : String(error),loading:false});
    });
    return () => controller.abort();
  }, [projectId,resourceId,identity]);
  // Prevent an old source from flashing during render before the new effect runs.
  return state.identity === identity ? {...state,refresh}
    : {identity,data:null,error:null,loading:Boolean(identity),refresh};
}
