import { useRef, useState } from "react";
import { type CadPriceReceipt, type CadTaskTemplate } from "../domain/types";

/** Owns settings state; effectful workflow services consume its explicit fields. */
export function useCadSettingsState() {
  const [templates,setTemplates]=useState<CadTaskTemplate[]>([]);
  const [priceReceipts,setPriceReceipts]=useState<CadPriceReceipt[]>([]);
  const [settingsFailed,setSettingsFailed]=useState(false);
  const stateRevisions=useRef(new Map<string,number>());
  const stateValues=useRef(new Map<string,unknown>());
  const stateWrites=useRef(new Map<string,Promise<unknown>>());
  return { templates, setTemplates, priceReceipts, setPriceReceipts, settingsFailed, setSettingsFailed, stateRevisions, stateValues, stateWrites };
}
