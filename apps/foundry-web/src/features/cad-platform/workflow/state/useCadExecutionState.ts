import { useRef, useState } from "react";
import { type TaskProgress } from "../domain/workspace";
import { cadApplicationFailure, type CadApplicationError } from "../domain/errors";

/** Owns execution state; effectful workflow services consume its explicit fields. */
export function useCadExecutionState() {
  const bindings=useRef<{resourceIds:string[];tools:string[]}>({resourceIds:[],tools:[]});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CadApplicationError>("");
  const [taskProgress, setTaskProgress] = useState<TaskProgress | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const toolsDialogRef = useRef<HTMLDialogElement>(null);
  const resultsDialogRef = useRef<HTMLDialogElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const generation = useRef(0);
  const previewEpoch = useRef(0);
  async function perform(action: () => Promise<void>) {
    setBusy(true); setError("");
    try {await action();} catch (error) {setError(cadApplicationFailure(error));} finally {setBusy(false); setTaskProgress(null);}
  }
  return { bindings, busy, setBusy, error, setError, taskProgress, setTaskProgress, uploadRef, dialogRef, toolsDialogRef, resultsDialogRef, viewerRef, generation, previewEpoch, perform };
}
