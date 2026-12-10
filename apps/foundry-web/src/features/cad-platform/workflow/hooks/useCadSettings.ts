import {useCadNativeSdk} from "../../native/CadNativeProvider";
import {readGeoReceipts,GEO_STATE_KEY} from "../domain/georeference";
import {readOcrReceipts,OCR_STATE_KEY,OCR_TOOL} from "../domain/ocr";
import { readPriceReceipts } from "../domain/pricing";
import { readTaskTemplates, taskTemplatesValue } from "../domain/tasks";
import { record } from "../domain/value";
import { type CadTaskTemplate } from "../domain/types";

import type { useCadWorkspaceState } from './useCadWorkspaceState';

type Input = Pick<ReturnType<typeof useCadWorkspaceState>, "setOcrReceipts" | "setGeoReceipts" | "bindings" | "stateValues" | "setTemplates" | "setPriceReceipts" | "stateRevisions" | "setSettingsFailed" | "stateWrites" | "templateName" | "draft" | "perform" | "templateEditingId" | "setTemplateEditingId" | "setTemplateName">;

export function useCadSettings(input: Input) {
  const {loadApplicationState,saveApplicationState}=useCadNativeSdk();

  const { setOcrReceipts,setGeoReceipts,bindings,stateValues, setTemplates, setPriceReceipts, stateRevisions, setSettingsFailed, stateWrites, templateName, draft, perform, templateEditingId, setTemplateEditingId, setTemplateName } = input;
  function applyState(key:string,value:unknown){if(key==="cad-price-receipts"&&!bindings.current.tools.includes("agent.calculate_price")){stateValues.current.delete(key);stateRevisions.current.delete(key);setPriceReceipts([]);return;}stateValues.current.set(key,value);if(key==="cad-task-templates")setTemplates(readTaskTemplates(value));if(key==="cad-price-receipts")setPriceReceipts(readPriceReceipts(value));if(key===GEO_STATE_KEY)setGeoReceipts(readGeoReceipts(value));if(key===OCR_STATE_KEY)setOcrReceipts(readOcrReceipts(value));}

  async function loadSettings(){try{if(!bindings.current.tools.includes("agent.calculate_price"))applyState("cad-price-receipts",null);for(const key of ["cad-task-templates",...(bindings.current.tools.includes("agent.calculate_price")?["cad-price-receipts"]:[]),...(bindings.current.tools.includes("agent.georeference_drawing")?[GEO_STATE_KEY]:[]),...(bindings.current.tools.includes(OCR_TOOL)?[OCR_STATE_KEY]:[])]){const entry=record(await loadApplicationState({key}));stateRevisions.current.set(key,Number(entry.revision));applyState(key,entry.value);}setSettingsFailed(false);}catch{setSettingsFailed(true);}}

  async function saveSettings(key:string,update:(value:unknown)=>unknown){const prior=stateWrites.current.get(key)??Promise.resolve(),work=prior.catch(()=>{}).then(async()=>{
    if(key==="cad-price-receipts"&&!bindings.current.tools.includes("agent.calculate_price"))return;
    if(!stateRevisions.current.has(key))throw new Error("Application settings have not been loaded.");
    try{const entry=record(await saveApplicationState({key,expectedRevision:stateRevisions.current.get(key)!,value:update(stateValues.current.get(key))}));stateRevisions.current.set(key,Number(entry.revision));applyState(key,entry.value);setSettingsFailed(false);}
    catch(error){setSettingsFailed(true);throw error;}
  });stateWrites.current.set(key,work);try{await work;}finally{if(stateWrites.current.get(key)===work)stateWrites.current.delete(key);}}

  async function saveTemplate(){const name=templateName.trim()||draft.outputName.trim();if(!name||name.length>120)return;
    await perform(async()=>{await saveSettings("cad-task-templates",value=>{const previous=readTaskTemplates(value),id=templateEditingId??crypto.randomUUID(),existing=previous.find(item=>item.id===id);if(!existing&&previous.length>=24)throw new Error("Task template limit reached.");const item={id,name,favorite:existing?.favorite??false,updatedAt:new Date().toISOString(),draft:{...draft}};
      return taskTemplatesValue([item,...previous.filter(old=>old.id!==id)]);});setTemplateEditingId(null);setTemplateName("");});
  }

  async function changeTemplate(item:CadTaskTemplate,change:"favorite"|"remove"|"rename"){
    if(change==="rename"){setTemplateEditingId(item.id);setTemplateName(item.name);return;}
    await perform(()=>saveSettings("cad-task-templates",value=>taskTemplatesValue(readTaskTemplates(value).flatMap(old=>old.id!==item.id?[old]:change==="remove"?[]:[{...old,favorite:!old.favorite,updatedAt:new Date().toISOString()}]))));
  }

  async function renameTemplate(item:CadTaskTemplate){const name=templateName.trim();if(!name||name.length>120)return;await perform(async()=>{await saveSettings("cad-task-templates",value=>taskTemplatesValue(readTaskTemplates(value).map(old=>old.id===item.id?{...old,name,updatedAt:new Date().toISOString()}:old)));setTemplateEditingId(null);setTemplateName("");});}
  return { applyState, loadSettings, saveSettings, saveTemplate, changeTemplate, renameTemplate };
}
