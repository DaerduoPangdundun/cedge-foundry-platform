import { useRef, useState } from "react";
import { type CadHistoryPage, type CadHistorySummary } from "../domain/types";
import { type AnalysisJob, type AnalysisRun } from "../domain/workspace";

/** Owns history state; effectful workflow services consume its explicit fields. */
export function useCadHistoryState() {
  const saveFailures=useRef(new Set<string>());
  const savedReviews=useRef(new Map<string,string>());
  const [runs, setRuns] = useState<AnalysisRun[]>([]);
  const [currentRunId, setCurrentRunId] = useState("");
  const [history, setHistory] = useState<CadHistorySummary[]>([]);
  const [historyPage, setHistoryPage] = useState<CadHistoryPage["page"]>({cursor: null, legacyCursor: null});
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [historySaveFailed, setHistorySaveFailed] = useState(false);
  const [jobs,setJobs]=useState<AnalysisJob[]>([]);
  const [jobsFailed,setJobsFailed]=useState(false);
  const jobFetching=useRef(false);
  const historyVersions = useRef(new Map<string, string>());
  const pendingSaves = useRef(new Map<string, Promise<void>>());
  const desiredSaves = useRef(new Map<string, AnalysisRun>());
  const run = runs.find(item => item.id === currentRunId);
  const activeRun = useRef(run);
  activeRun.current = run;
  return { saveFailures, savedReviews, runs, setRuns, currentRunId, setCurrentRunId, history, setHistory, historyPage, setHistoryPage, historyLoading, setHistoryLoading, historyFailed, setHistoryFailed, historySaveFailed, setHistorySaveFailed, jobs, setJobs, jobsFailed, setJobsFailed, jobFetching, historyVersions, pendingSaves, desiredSaves, run, activeRun };
}
