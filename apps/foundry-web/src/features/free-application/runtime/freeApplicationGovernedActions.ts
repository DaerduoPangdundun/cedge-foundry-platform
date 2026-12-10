import type {PlatformApplicationLaunchResponse} from "#shared/applications";
import {readFreeApplicationGovernedActionBindings, type FreeApplicationGovernedActionBinding} from "#shared/applications";
const record = (value: unknown): value is Record<string, any> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const identifier = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,239}$/u.test(value);
const hash = (value: unknown): value is string => typeof value === "string" && /^sha256:[a-f0-9]{64}$/u.test(value);
const uuid = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(value);
export interface FreeApplicationGovernedActionContext {
  actionTypeId: string; actionTypeVersion: string; stage: string; canSubmit: boolean; evidenceCheckAvailable: boolean;
  title?: string; definitionSource?: string; draftId?: string; reviewPhase?: string; evidenceFunctionKey?: string;
  evidenceMaxAgeSeconds?: number;
}

function parameters(value: unknown): Record<string, unknown> {
  if (!record(value)) throw new Error("Invalid Action parameters.");
  let nodes=0; const seen=new Set<object>();
  function visit(item: unknown, depth: number): void {
    if (++nodes>2048 || depth>8) throw new Error("Action parameters exceed their limits.");
    if (item===null || typeof item==="boolean" || typeof item==="string" || typeof item==="number" && Number.isFinite(item)) return;
    if (!item || typeof item!=="object" || seen.has(item) || !Array.isArray(item) && Object.getPrototypeOf(item)!==Object.prototype && Object.getPrototypeOf(item)!==null) throw new Error("Action parameters must be finite plain JSON.");
    seen.add(item);
    for (const [key,next] of Object.entries(item)) { if (["__proto__","prototype","constructor"].includes(key)) throw new Error("Invalid Action parameter key."); visit(next,depth+1); }
    seen.delete(item);
  }
  visit(value,0);
  if (new TextEncoder().encode(JSON.stringify(value)).byteLength>16384) throw new Error("Action parameters exceed their limits.");
  return value;
}
function reference(value: unknown) {
  if (!record(value) || Object.keys(value).length!==3 || !uuid(value.runId) || !hash(value.inputVersion) || !hash(value.resultVersion)) throw new Error("Invalid retained calculation reference.");
  return {runId:value.runId,inputVersion:value.inputVersion,resultVersion:value.resultVersion};
}

/** Native session APIs retain authorization. The isolated frame chooses only a published alias and business inputs. */
export function createFreeApplicationGovernedActionBridge(launch: PlatformApplicationLaunchResponse, deps: {
  get(path: string): Promise<unknown>;
  post(path: string, body: unknown): Promise<unknown>;
  assertCurrent(): Promise<void>;
  assertActive(): void;
}) {
  const queryFor=(binding: FreeApplicationGovernedActionBinding)=>new URLSearchParams({projectId:launch.binding.projectId,resourceId:binding.resourceId,resourceType:"action-type"});
  function bindingFor(key: unknown) {
    const binding=readFreeApplicationGovernedActionBindings(launch.bridge).find(item=>item.key===key);
    if (!binding) throw new Error("Action is outside this application's published bindings.");
    return binding;
  }
  function evidenceFunction(binding: FreeApplicationGovernedActionBinding) {
    return (launch.bridge.publicConfiguration?.readonlyFunctions as Record<string,any>[]).find(fn=>fn.key===binding.evidenceFunctionKey)!;
  }
  async function load(binding: FreeApplicationGovernedActionBinding): Promise<{binding: FreeApplicationGovernedActionBinding; action: Record<string,any>|null; context: FreeApplicationGovernedActionContext}> {
    await deps.assertCurrent(); deps.assertActive();
    const query=queryFor(binding), registry=await deps.get(`/api/action-types?${query}`);
    if (!record(registry) || !Array.isArray(registry.actionTypes)) throw new Error("Action registry is unavailable.");
    const matches=registry.actionTypes.filter(action=>record(action)&&action.id===binding.actionTypeId);
    if (matches.length>1) throw new Error("Ambiguous published Action contract.");
    let action=matches[0], source="published-action", draftId: string|undefined, reviewPhase: string|undefined;
    if (!action && binding.reviewDraftId) {
      const response=await deps.get(`/api/foundry-config/drafts/${encodeURIComponent(binding.reviewDraftId)}?${query}`);
      if (!record(response) || !record(response.draft)) throw new Error("Action review draft is unavailable.");
      const draft=response.draft;
      if (draft.draftId!==binding.reviewDraftId || draft.kind!=="action_type" || draft.projectId!==launch.binding.projectId || draft.resourceId!==binding.resourceId || draft.resourceType!=="action-type" || !record(draft.payload) || draft.payload.id!==binding.actionTypeId) throw new Error("Action review draft is outside its published binding.");
      action=draft.payload; source="saved-draft"; draftId=draft.draftId; reviewPhase=draft.status;
    }
    deps.assertActive();
    if (!record(action)) return {binding,action:null,context:{actionTypeId:binding.actionTypeId,actionTypeVersion:binding.version,stage:"contract_unavailable",canSubmit:false,evidenceCheckAvailable:false}};
    const boundProject=action.projectBinding?.projectId??action.projectId, boundResource=action.projectBinding?.resourceId??action.resourceId;
    if (boundProject!==launch.binding.projectId || boundResource!==binding.resourceId) throw new Error("Action is outside the application's project and resource.");
    const fn=evidenceFunction(binding), policy=action.logicEvidence;
    const compatible=action.version===binding.version && record(policy) && policy.functionId===fn.functionId && policy.resourceId===fn.resourceId && policy.functionVersion===fn.version
      && action.executionMode==="proposal_only" && action.approvalRequired===true;
    const published=source==="published-action";
    const validDraft=["draft","validated","in_review"].includes(reviewPhase??"");
    const approvalConfigured=Array.isArray(action.authorization?.approvalGroups)&&action.authorization.approvalGroups.length>0;
    const stage=!compatible?"contract_changed":!published?validDraft?"awaiting_contract_review":"contract_unavailable":!approvalConfigured?"approval_configuration_required":"ready";
    return {binding,action,context:{actionTypeId:binding.actionTypeId,actionTypeVersion:action.version,title:action.title,stage,canSubmit:stage==="ready",evidenceCheckAvailable:compatible&&(published||validDraft),definitionSource:source,...(draftId?{draftId,reviewPhase}:{}),evidenceFunctionKey:binding.evidenceFunctionKey,evidenceMaxAgeSeconds:policy?.maxAgeSeconds}};
  }
  function proposal(value: unknown, binding: FreeApplicationGovernedActionBinding, expectedVersion=binding.version) {
    if (!record(value) || !record(value.proposal) || !identifier(value.proposal.proposalId) || value.proposal.projectId!==launch.binding.projectId || value.proposal.resourceId!==binding.resourceId || value.proposal.resourceType!=="action-type" || value.proposal.actionTypeId!==binding.actionTypeId || value.proposal.actionTypeVersion!==expectedVersion || value.proposal.mode!=="write_proposed" || typeof value.proposal.status!=="string") throw new Error("Proposal differs from its published Action binding.");
    return value;
  }
  return async function execute(operation: string, value: unknown) {
    deps.assertActive();
    const fields=operation==="loadGovernedAction"?["key"]:operation==="loadGovernedActionProposal"?["key","proposalId","expectedActionTypeVersion"]:operation==="findGovernedActionProposal"?["key","idempotencyKey","expectedActionTypeVersion"]:operation==="checkGovernedActionEvidence"?["key","parameters","logicEvidence"]:operation==="createGovernedActionProposal"?["key","parameters","logicEvidence","idempotencyKey"]:[];
    if (!fields.length || !record(value) || Object.keys(value).some(key=>!fields.includes(key))) throw new Error("Invalid governed Action request.");
    const binding=bindingFor(value.key);
    if (operation==="loadGovernedAction") return (await load(binding)).context;
    if (operation==="loadGovernedActionProposal" || operation==="findGovernedActionProposal") {
      const expectedVersion=value.expectedActionTypeVersion??binding.version;
      if (typeof expectedVersion!=="string" || !expectedVersion.trim() || expectedVersion.length>120) throw new Error("Invalid historical Action version.");
      const lookup=operation==="findGovernedActionProposal";
      if (lookup ? typeof value.idempotencyKey!=="string" || !/^[A-Za-z0-9_-]{16,160}$/u.test(value.idempotencyKey) : !identifier(value.proposalId)) throw new Error("Invalid proposal reference.");
      await deps.assertCurrent(); deps.assertActive();
      const query=queryFor(binding);if(lookup)query.set("actionTypeId",binding.actionTypeId);
      const raw=await deps.get(`/api/proposals/${lookup?"requests/"+encodeURIComponent(value.idempotencyKey):encodeURIComponent(value.proposalId)}?${query}`);
      if (lookup && (!record(raw) || raw.kind!=="write_proposal_request_lookup" || typeof raw.found!=="boolean" || raw.found===false && raw.proposal!==null)) throw new Error("Invalid proposal request lookup response.");
      if (lookup && record(raw) && raw.found===false) { await deps.assertCurrent();deps.assertActive();return raw; }
      const result=proposal(raw,binding,expectedVersion);
      if (!lookup && result.proposal.proposalId!==value.proposalId) throw new Error("Proposal reference changed.");
      await deps.assertCurrent(); deps.assertActive(); return result;
    }
    const params=parameters(value.parameters), proof=reference(value.logicEvidence);
    if (operation==="createGovernedActionProposal" && (typeof value.idempotencyKey!=="string" || !/^[A-Za-z0-9_-]{16,160}$/u.test(value.idempotencyKey))) throw new Error("Invalid proposal idempotency key.");
    const loaded=await load(binding), query=queryFor(binding), fn=evidenceFunction(binding);
    if (operation==="checkGovernedActionEvidence") {
      if (!loaded.context.evidenceCheckAvailable) throw new Error("Action evidence cannot be checked against this contract.");
      if (loaded.context.draftId) query.set("draftId",loaded.context.draftId);
      await deps.assertCurrent(); deps.assertActive();
      const result=await deps.post(`/api/action-types/${encodeURIComponent(binding.actionTypeId)}/logic-evidence-check?${query}`,{definitionVersion:binding.version,parameters:params,logicEvidence:proof});
      if (!record(result) || result.verified!==true || result.approvalPerformed!==false || result.canExecute!==false || result.actionTypeId!==binding.actionTypeId || result.actionTypeVersion!==binding.version || result.definitionSource!==loaded.context.definitionSource || !record(result.receipt)
        || result.receipt.runId!==proof.runId || result.receipt.inputVersion!==proof.inputVersion || result.receipt.resultVersion!==proof.resultVersion || result.receipt.historyVisibility!=="project" || result.receipt.projectId!==launch.binding.projectId || result.receipt.functionId!==fn.functionId || result.receipt.functionVersion!==fn.version || result.receipt.resourceId!==fn.resourceId) throw new Error("Platform evidence verification did not match the shared calculation.");
      await deps.assertCurrent(); deps.assertActive(); return result;
    }
    if (!loaded.context.canSubmit || !loaded.action) throw new Error("The Action contract requires independent review before proposal submission.");
    await deps.assertCurrent(); deps.assertActive();
    const result=proposal(await deps.post(`/api/actions/proposals?${query}`,{projectId:launch.binding.projectId,resourceId:binding.resourceId,resourceType:"action-type",actionTypeId:binding.actionTypeId,expectedActionTypeVersion:binding.version,question:loaded.action.title,target:loaded.action.ontology?.primaryObjectType,parameters:params,logicEvidence:proof,idempotencyKey:value.idempotencyKey,persist:true,...(typeof params.rationale==="string"?{rationale:params.rationale}:{})}),binding);
    // A confirmed native mutation must remain observable even if a newer app is published while it completes.
    deps.assertActive(); return result;
  };
}
