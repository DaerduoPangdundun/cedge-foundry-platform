import type { WorkflowDefinition, WorkflowDefinitionProblem, WorkflowValueRef } from "./workflow_orchestration.js";

const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const text = (value: unknown, max = 512): value is string => typeof value === "string" && value.trim() === value && value.length > 0 && value.length <= max;
const identifier = (value: unknown): value is string => text(value, 128) && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(value);
const scalar = (value: unknown): boolean => value === null || typeof value === "boolean" || typeof value === "string" || (typeof value === "number" && Number.isFinite(value));
const unsafePath = new Set(["__proto__", "prototype", "constructor"]);

/** Structural validation only. Registry access, version resolution and approval authorization remain service responsibilities. */
export function validateWorkflowDefinition(value: unknown): { definition?: WorkflowDefinition; problems: WorkflowDefinitionProblem[] } {
  const problems: WorkflowDefinitionProblem[] = [];
  const issue = (code: string, path: string) => problems.push({ code, path });
  const fields = (item: Record<string, unknown>, allowed: string[], path: string) => {
    for (const key of Object.keys(item)) if (!allowed.includes(key)) issue("unsupported_field", `${path}.${key}`);
  };
  if (!record(value)) return { problems: [{ code: "definition_required", path: "$" }] };
  fields(value, ["schemaVersion", "id", "projectId", "title", "entryNodeId", "nodes", "edges"], "$");
  if (value.schemaVersion !== 1) issue("unsupported_schema", "schemaVersion");
  if (!identifier(value.id)) issue("invalid_id", "id");
  if (!text(value.projectId)) issue("project_required", "projectId");
  if (!text(value.title, 200)) issue("title_required", "title");
  if (!identifier(value.entryNodeId)) issue("invalid_entry", "entryNodeId");
  if (!Array.isArray(value.nodes) || value.nodes.length < 1 || value.nodes.length > 200) issue("invalid_node_count", "nodes");
  if (!Array.isArray(value.edges) || value.edges.length > 400) issue("invalid_edge_count", "edges");
  if (problems.length) return { problems };

  const nodes = value.nodes as unknown[];
  const edges = value.edges as unknown[];
  const nodeMap = new Map<string, Record<string, unknown>>();
  const refs: Array<{ ref: WorkflowValueRef; nodeId: string; path: string }> = [];
  function binding(ref: unknown, nodeId: string, path: string) {
    if (!record(ref)) { issue("invalid_binding", path); return; }
    fields(ref, ref.source === "literal" ? ["source", "value"] : ref.source === "step" ? ["source", "nodeId", "path"] : ["source", "path"], path);
    if (ref.source === "literal") {
      if (!scalar(ref.value)) issue("invalid_literal", `${path}.value`);
    } else if (ref.source === "input" || ref.source === "step") {
      if (!Array.isArray(ref.path) || ref.path.length > 32 || [...ref.path].some(part => !text(part, 128) || unsafePath.has(part))) issue("invalid_binding_path", `${path}.path`);
      if (ref.source === "step" && !identifier(ref.nodeId)) issue("invalid_binding_step", `${path}.nodeId`);
    } else issue("invalid_binding_source", `${path}.source`);
    refs.push({ ref: ref as WorkflowValueRef, nodeId, path });
  }
  Array.from(nodes).forEach((node, index) => {
    const path = `nodes[${index}]`;
    if (!record(node) || !identifier(node.id)) { issue("invalid_node", path); return; }
    if (nodeMap.has(node.id)) issue("duplicate_node", `${path}.id`);
    nodeMap.set(node.id, node);
    fields(node, ["id", "label", "kind", ...(node.kind === "operation" ? ["operation","target","requestPins","inputs","output","retry"] : node.kind === "agent" || node.kind === "logic" ? ["resourceId", "version", "inputs", "retry"] : node.kind === "condition" ? ["left", "operator", "right"] : node.kind === "approval" ? ["reviewerRoleIds", "allowRequesterReview", "instructions"] : ["outcome"])], path);
    if (!text(node.label, 200)) issue("label_required", `${path}.label`);
    if (node.kind === "operation" || node.kind === "agent" || node.kind === "logic") {
      if(node.kind==="operation")operationNode(node,path,issue,fields);
      if (node.kind!=="operation"&&!text(node.resourceId)) issue("resource_required", `${path}.resourceId`);
      if (node.kind!=="operation"&&(!text(node.version, 128) || !/^[a-zA-Z0-9][a-zA-Z0-9._:+-]*$/.test(node.version) || ["latest", "draft", "current", "stable", "main"].includes(node.version.toLowerCase()))) issue("pinned_version_required", `${path}.version`);
      if (!record(node.inputs) || Object.keys(node.inputs).length > 100) issue("invalid_inputs", `${path}.inputs`);
      else for (const [name, ref] of Object.entries(node.inputs)) {
        if (!identifier(name) || unsafePath.has(name)) issue("invalid_input_name", `${path}.inputs`);
        binding(ref, node.id, `${path}.inputs.${name}`);
        if (node.kind === "agent" && record(ref) && ref.source === "literal" && typeof ref.value !== "string") issue("agent_text_input_required", `${path}.inputs.${name}.value`);
      }
      if (node.retry !== undefined && (!record(node.retry) || !Number.isInteger(node.retry.maxAttempts) || Number(node.retry.maxAttempts) < 1 || Number(node.retry.maxAttempts) > 5 || !Number.isInteger(node.retry.backoffMs) || Number(node.retry.backoffMs) < 0 || Number(node.retry.backoffMs) > 300_000)) issue("invalid_retry", `${path}.retry`);
      if (record(node.retry)) fields(node.retry, ["maxAttempts", "backoffMs"], `${path}.retry`);
    } else if (node.kind === "condition") {
      binding(node.left, node.id, `${path}.left`);
      if (!["eq", "neq", "gt", "gte", "lt", "lte"].includes(String(node.operator))) issue("invalid_operator", `${path}.operator`);
      if (!scalar(node.right)) issue("invalid_literal", `${path}.right`);
      if (["gt", "gte", "lt", "lte"].includes(String(node.operator))) {
        if (typeof node.right !== "number" || !Number.isFinite(node.right)) issue("numeric_comparison_required", `${path}.right`);
        if (record(node.left) && node.left.source === "literal" && (typeof node.left.value !== "number" || !Number.isFinite(node.left.value))) issue("numeric_comparison_required", `${path}.left.value`);
      }
    } else if (node.kind === "approval") {
      if (Object.hasOwn(node, "instructions") && (typeof node.instructions !== "string" || node.instructions.length > 2000)) issue("invalid_approval_instructions", `${path}.instructions`);
      if (!Array.isArray(node.reviewerRoleIds) || !node.reviewerRoleIds.length || node.reviewerRoleIds.length > 50 || [...node.reviewerRoleIds].some(role => !text(role)) || new Set(node.reviewerRoleIds).size !== node.reviewerRoleIds.length) issue("reviewers_required", `${path}.reviewerRoleIds`);
      if (typeof node.allowRequesterReview !== "boolean") issue("requester_review_forbidden", `${path}.allowRequesterReview`);
      if (node.allowRequesterReview === true && (!Array.isArray(node.reviewerRoleIds) || !node.reviewerRoleIds.includes("platform-admin"))) issue("requester_review_admin_required", `${path}.reviewerRoleIds`);
    } else if (node.kind === "end") {
      if (node.outcome !== "completed" && node.outcome !== "rejected") issue("invalid_end_outcome", `${path}.outcome`);
    } else issue("unsupported_node_kind", `${path}.kind`);
  });
  if (!nodeMap.has(String(value.entryNodeId))) issue("entry_missing", "entryNodeId");
  const outgoing = new Map([...nodeMap.keys()].map(id => [id, new Map<string, string>()]));
  const parents = new Map([...nodeMap.keys()].map(id => [id, new Set<string>()]));
  Array.from(edges).forEach((edge, index) => {
    const path = `edges[${index}]`;
    if (!record(edge) || !identifier(edge.from) || !identifier(edge.to) || !nodeMap.has(edge.from) || !nodeMap.has(edge.to)) { issue("edge_endpoint_missing", path); return; }
    fields(edge, ["from", "to", "outcome"], path);
    const from = edge.from, to = edge.to, outcome = edge.outcome;
    if (typeof outcome !== "string") { issue("invalid_edge_outcome", `${path}.outcome`); return; }
    const kind = nodeMap.get(from)!.kind;
    const allowed = kind === "condition" ? ["true", "false"] : kind === "approval" ? ["approved", "rejected"] : kind === "end" ? [] : ["success", "failure"];
    if (!allowed.includes(outcome)) issue("invalid_edge_outcome", `${path}.outcome`);
    if (outgoing.get(from)!.has(outcome)) issue("duplicate_outcome", path);
    outgoing.get(from)!.set(outcome, to);
    parents.get(to)!.add(from);
  });
  for (const [id, node] of nodeMap) {
    const required = node.kind === "condition" ? ["true", "false"] : node.kind === "approval" ? ["approved", "rejected"] : node.kind === "end" ? [] : ["success"];
    for (const outcome of required) if (!outgoing.get(id)!.has(outcome)) issue("missing_outcome", `nodes.${id}.${outcome}`);
  }
  if (problems.length) return { problems };

  const entry = String(value.entryNodeId);
  const reached = new Set<string>(), pending = [entry];
  while (pending.length) {
    const id = pending.pop()!;
    if (reached.has(id)) continue;
    reached.add(id);
    pending.push(...outgoing.get(id)!.values());
  }
  for (const id of nodeMap.keys()) if (!reached.has(id)) issue("unreachable_node", `nodes.${id}`);
  const remaining = new Map([...parents].map(([id, ids]) => [id, ids.size]));
  const queue = [...remaining].filter(([, count]) => count === 0).map(([id]) => id);
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const child of new Set(outgoing.get(id)!.values())) {
      remaining.set(child, remaining.get(child)! - 1);
      if (remaining.get(child) === 0) queue.push(child);
    }
  }
  if (order.length !== nodeMap.size) issue("cycle_not_supported", "edges");
  if (problems.length) return { problems };
  const dominators = new Map<string, Set<string>>();
  for (const id of order) {
    const preceding = [...parents.get(id)!].map(parent => dominators.get(parent)!);
    const common = preceding.length ? new Set([...preceding[0]].filter(candidate => preceding.every(set => set.has(candidate)))) : new Set<string>();
    common.add(id);
    dominators.set(id, common);
  }
  for (const { ref, nodeId, path } of refs) if (ref.source === "step") {
    if (ref.nodeId === nodeId || !dominators.get(nodeId)!.has(ref.nodeId)) issue("step_output_not_guaranteed", path);
    else if (!["agent", "logic", "operation"].includes(String(nodeMap.get(ref.nodeId)?.kind))) issue("step_has_no_output", path);
  }
  return problems.length ? { problems } : { definition: structuredClone(value) as unknown as WorkflowDefinition, problems };
}

function operationNode(node:Record<string,unknown>,path:string,issue:(code:string,path:string)=>void,fields:(value:Record<string,unknown>,keys:string[],path:string)=>void){
 const op=node.operation,target=node.target,pins=node.requestPins,output=node.output;
 const action=record(node.inputs)&&record(node.inputs.action)&&node.inputs.action.source==="literal"?node.inputs.action.value:undefined;
 if(record(output)&&(action==="index"&&output.kind!=="native_index"||["page","region"].includes(String(action))&&output.kind!=="png_window"))issue("operation_projection_action_mismatch",path+".output.kind");
 if(!record(op))issue("operation_required",path+".operation");else{
  fields(op,["operationId","apiName","version","owner","contractDigest"],path+".operation");
  if(!text(op.operationId)||!text(op.apiName)||!text(op.version,128)||typeof op.contractDigest!=="string"||!/^[a-f0-9]{64}$/u.test(op.contractDigest))issue("pinned_operation_required",path+".operation");
  if(!record(op.owner))issue("operation_owner_required",path+".operation.owner");else{fields(op.owner,["kind","id","version"],path+".operation.owner");if(op.owner.kind!=="platform"||!text(op.owner.id)||!text(op.owner.version,128))issue("invalid_operation_owner",path+".operation.owner");}
 }
 if(!record(target))issue("operation_target_required",path+".target");else{fields(target,["kind","resourceId","resourceType"],path+".target");if(target.kind!=="project_resource"||target.resourceType!=="upload-files"||!text(target.resourceId))issue("invalid_operation_target",path+".target");}
 if(!record(pins)||Object.keys(pins).length>32||Object.entries(pins).some(([key,value])=>!identifier(key)||unsafePath.has(key)||!scalar(value)||typeof value==="string"&&value.length>2048))issue("invalid_request_pins",path+".requestPins");
 if(!record(output))issue("operation_output_required",path+".output");else{
  const png=output.kind==="png_window";fields(output,png?["kind","offset","limit"]:["kind","startOrdinal","limit","kinds","text"],path+".output");
  if(!png&&output.kind!=="native_index")issue("invalid_operation_output",path+".output.kind");
  for(const key of png?["offset"]:["startOrdinal"])if(output[key]!==undefined&&(!Number.isSafeInteger(output[key])||(Number(output[key])<0||Number(output[key])>(png?6*1024*1024:1000000))))issue("invalid_output_window",path+".output."+key);
  if(output.limit!==undefined&&(!Number.isSafeInteger(output.limit)||Number(output.limit)<1||Number(output.limit)>(png?131072:100)))issue("invalid_output_limit",path+".output.limit");
  if(!png&&output.kinds!==undefined&&(!Array.isArray(output.kinds)||output.kinds.length>5||output.kinds.some(kind=>!["vector","text","image","clip","context"].includes(String(kind)))))issue("invalid_output_kinds",path+".output.kinds");
  if(!png&&output.text!==undefined&&!text(output.text,128))issue("invalid_output_filter",path+".output.text");
 }
}
