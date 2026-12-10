import {z} from "zod";
import {BuildingModelError} from "./contract.js";
export class CadMcpInputError extends BuildingModelError {
 readonly issues:Array<{path:string;message:string}>;
 constructor(error:z.ZodError){
  super("cad_mcp_input_invalid","Tool input does not match its declared schema.");
  const flatten=(issues:z.ZodError["issues"]):z.ZodError["issues"]=>issues.flatMap(issue=>issue.code==="invalid_union"?issue.errors.flatMap(branch=>flatten(branch)):issue);
  const unique=new Map<string,{path:string;message:string}>();
  for(const issue of flatten(error.issues)){
   const path=issue.path.map(String).join(".")||"$",message=issue.code==="unrecognized_keys"?"Unknown fields are not allowed.":issue.code==="too_small"?"Value is below the declared minimum or required length.":issue.code==="too_big"?"Value exceeds the declared maximum or length.":issue.code==="invalid_type"?"Value has the wrong type or is required.":"Value does not match the declared schema.";
   if(!unique.has(path))unique.set(path,{path,message});if(unique.size>=12)break;
  }
  this.issues=[...unique.values()];
 }
}
const recovery:Record<string,{message:string;action:string;tool?:string}>={
 cad_model_parameters_changed:{message:"Parent parameters SHA does not match. Inspect the live parent and use its returned parametersSha256.",action:"inspect_parent_and_retry",tool:"cad_model_inspect"},
 cad_model_capacity:{message:"Retained model capacity is busy. Release unused tokens, or retry a revision with replaceOriginal:true.",action:"release_unused_or_explicitly_replace_parent",tool:"cad_model_release"},
 cad_model_expired:{message:"Model token is expired or belongs to another caller. Use the original caller session and a live token, or create a new model.",action:"reuse_original_caller_or_recreate",tool:"cad_model_preview"},
 cad_model_revision_busy:{message:"The parent has an in-flight revision. Wait for completion, then retry the exact same revision.",action:"wait_then_retry_exact_request",tool:"cad_model_revise"},
 cad_model_revision_replay_expired:{message:"This exact revision completed, but its child was released or replaced. Use a live child token or create a new model.",action:"use_live_child_or_recreate",tool:"cad_model_preview"},
 cad_model_revision_changed:{message:"The revision parent is no longer available. Inspect a live model before creating another revision.",action:"inspect_live_model",tool:"cad_model_inspect"},
 cad_model_invalid:{message:"Native CAD rejected these parameters. Correct the dimensions or geometry and retry; the revision parent is preserved.",action:"inspect_parent_and_correct_parameters",tool:"cad_model_inspect"},
 cad_mcp_input_invalid:{message:"Tool input does not match its declared schema. Correct the reported fields using the tool catalog.",action:"correct_input_from_catalog"}
};
/** Native stderr and arbitrary exception messages are never client-visible. */
export function cadMcpError(error:unknown,cancelled=false){
 const known=error instanceof BuildingModelError,code=cancelled?"cad_mcp_cancelled":known&&/^[a-z][a-z0-9_]{0,100}$/u.test(error.code)?error.code:"cad_mcp_failed";
 const status=cancelled?409:known&&error.status>=400&&error.status<=599?error.status:500,help=recovery[code];
 const message=cancelled?"CAD operation cancelled.":help?.message??`CAD operation failed (${code}).`;
 return {message,structuredContent:{ok:false,error:{code,status,message,retryable:[429,503,504].includes(status)||code==="cad_model_revision_busy",
  ...(error instanceof CadMcpInputError?{issues:error.issues}:{}),...(help?{recovery:{action:help.action,...(help.tool?{tool:help.tool}:{})}}:{})}}};
}
