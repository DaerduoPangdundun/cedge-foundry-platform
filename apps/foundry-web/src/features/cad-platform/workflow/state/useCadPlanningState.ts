import { useRef, useState } from "react";
import { type CadTaskDraft, type CadTaskPlan } from "../domain/types";
import { initialDraft } from "../domain/workspace";

/** Owns planning state; effectful workflow services consume its explicit fields. */
export function useCadPlanningState() {
  const [planningModels,setPlanningModels]=useState<string[]>([]);
  const [planningModel,setPlanningModel]=useState("");
  const [taskPlan,setTaskPlan]=useState<CadTaskPlan|null>(null);
  const [plannedIds,setPlannedIds]=useState<string[]>([]);
  const [planningFailed,setPlanningFailed]=useState(false);
  const planInputs=useRef("");
  const [templateName,setTemplateName]=useState("");
  const [templateEditingId,setTemplateEditingId]=useState<string|null>(null);
  const [taskOpen, setTaskOpen] = useState(false);
  const [draft, setDraft] = useState<CadTaskDraft>(initialDraft);
  const [taskStep, setTaskStep] = useState(0);
  const [priceSourceNeeded, setPriceSourceNeeded] = useState(false);
  return { planningModels, setPlanningModels, planningModel, setPlanningModel, taskPlan, setTaskPlan, plannedIds, setPlannedIds, planningFailed, setPlanningFailed, planInputs, templateName, setTemplateName, templateEditingId, setTemplateEditingId, taskOpen, setTaskOpen, draft, setDraft, taskStep, setTaskStep, priceSourceNeeded, setPriceSourceNeeded };
}
