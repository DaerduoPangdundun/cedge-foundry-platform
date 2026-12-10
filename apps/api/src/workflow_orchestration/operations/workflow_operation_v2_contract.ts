import {WORKFLOW_OPERATIONS,workflowOperationInput,workflowOperationOutput,type WorkflowOperationAction} from "./workflow_operation_contract.js";
export const WORKFLOW_V2_OPERATIONS=Object.fromEntries(Object.entries(WORKFLOW_OPERATIONS).map(([key,value])=>[key,value.replace(/\.v1$/u,".v2")])) as Record<WorkflowOperationAction,string>;
export function workflowV2Input(action:WorkflowOperationAction):Record<string,unknown>{const value=structuredClone(workflowOperationInput(action));delete (value.properties as Record<string,unknown>).expectedPublicationSetSha256;return value;}
/** New versioned schemas; never mutate the old v1 objects or their stable contract digests. */
export function workflowV2Output(action:WorkflowOperationAction):Record<string,unknown>{const value=structuredClone(workflowOperationOutput(action)) as unknown as Record<string,unknown>;
 function visit(item:unknown){if(!item||typeof item!=="object")return;if(Array.isArray(item)){for(const child of item)visit(child);return;}const object=item as Record<string,unknown>;
  if(Array.isArray(object.enum)&&object.enum.includes("agent")&&object.enum.includes("logic")&&object.enum.includes("condition")&&!object.enum.includes("operation"))object.enum.push("operation");
  if(object.maxItems===5&&object.uniqueItems===true&&(object.items as {enum?:unknown[]})?.enum?.includes("operation"))object.maxItems=6;
  if(Array.isArray(object.enum)&&object.enum.includes("ready")&&object.enum.includes("invoking")&&!object.enum.includes("waiting_native"))object.enum.push("waiting_native");
  for(const child of Object.values(object))visit(child);
  if(object.maxItems===5&&object.uniqueItems===true&&(object.items as {enum?:unknown[]})?.enum?.includes("operation"))object.maxItems=6;
 }visit(value);return value;}
