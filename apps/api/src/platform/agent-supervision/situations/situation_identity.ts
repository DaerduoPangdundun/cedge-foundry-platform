import { createHash } from "node:crypto";
import {agentPublicationDigest} from "../../agents/platform_agent_contract.js";

export const situationHash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const situationCaseId=(monitorId:string,subject:{objectTypeId:string;objectId:string})=>situationHash([monitorId,subject.objectTypeId,subject.objectId]);
export const situationInvestigationGoalId=(monitorId:string,caseId:string,investigationId:string)=>situationHash(["case-goal",monitorId,caseId,investigationId]);
export const situationMandateId=(caseId:string,requestId:string)=>situationHash(["explicit-case-mandate",caseId,requestId]);
export const situationAssessmentGoalId=(monitorId:string,caseId:string,assessmentId:string)=>situationHash(["case-assessment-goal",monitorId,caseId,assessmentId]);
export const situationPolicyMandateId=(caseId:string,assessmentId:string,version:number,ruleId:string)=>situationHash(["policy-case-mandate",caseId,assessmentId,version,ruleId]);
export const situationVerificationId=(caseId:string,responseId:string,cycle:number)=>situationHash(["case-verification",caseId,responseId,cycle]);
export const situationVerificationGoalId=(monitorId:string,caseId:string,verificationId:string)=>situationHash(["case-verification-goal",monitorId,caseId,verificationId]);
export const situationVerificationMandateId=(responseId:string,verificationId:string)=>situationHash(["response-verification-mandate",responseId,verificationId]);
export const situationInvestigationRequestDigest=(question:string,basis?:{policyVersion:number;ruleId:string;assessmentId:string},response?:unknown,impact?:unknown)=>{
  const legacy=situationHash(basis?[question,basis.policyVersion,basis.ruleId,basis.assessmentId]:question),base=response?situationHash([legacy,agentPublicationDigest(response)]):legacy;
  return impact?situationHash([base,agentPublicationDigest(impact)]):base;
};
