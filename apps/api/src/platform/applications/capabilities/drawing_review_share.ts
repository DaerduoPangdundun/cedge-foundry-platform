import {z} from "zod";
import type {ToolResultRecord} from "#shared";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE,cadReviewMeasurements,parseCadReviewDocument} from "#shared/applications";
import type {ApplicationResultShareLease,ApplicationResultShareScope} from "../../../core/persistence/platform_application_result_share_persistence.js";
import {persistenceNamespace} from "../../../core/persistence/platform_persistence_helpers.js";
import type {FreeApplicationHistoryScope} from "../../../core/persistence/platform_free_application_history_persistence.js";
import {freeApplicationTaskResourceId} from "../../../core/persistence/platform_free_application_history_identity.js";
import type {FreeApplicationContext} from "../runtime/free_application_context.js";
import {HttpRouteError} from "../../../http/route_helpers.js";
import type {PlatformProjectAccessOptions} from "../../projects/platform_project_contract.js";
import {assertProjectLifecycleOperation} from "../../projects/lifecycle/platform_project_lifecycle.js";
import {projectManageAccessElevation} from "../../projects/access/platform_project_access_elevation.js";
import {freeApplicationPublication,resolveFreeApplicationBridge} from "../publication/free_application_publication.js";
import {canonicalApplicationJson} from "../runtime/free_application_json.js";
import type {ApplicationResultShareCapability} from "../sharing/application_result_share_capability.js";
import {assertFreeApplicationPrimaryResult,assertFreeApplicationReviewSources,assertFreeApplicationTaskQuery,assertFreeApplicationTaskReferences,freeApplicationTaskDescriptorSchema,validateFreeApplicationHistoryResult} from "./cad_review_history.js";
import {drawingReviewShareImageMetadata,drawingReviewShareImageReference,validateDrawingReviewShareImageBytes} from "./drawing_review_share_image.js";

const referenceSchema=z.object({taskId:z.string().min(1).max(200),expectedTaskUpdatedAt:z.string().datetime(),markIds:z.array(z.string().min(1).max(80)).min(1).max(200),includeBackground:z.boolean().optional()}).strict();
const unavailable=()=>new HttpRouteError("The selected review or its current source access is unavailable.",409);
const obj=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};

/** Public projection of explicitly selected review marks. Original drawings, raw results and Agent configuration never leave this adapter. */
export function createDrawingReviewShareCapability(context:FreeApplicationContext):ApplicationResultShareCapability {
  const namespace=persistenceNamespace(context.persistenceNamespace);
  async function load(scope:ApplicationResultShareScope,input:Record<string,unknown>){
    const reference=referenceSchema.parse(input);if(new Set(reference.markIds).size!==reference.markIds.length)throw unavailable();
    if(!context.projects?.getResource||!context.auth?.resolveObjectSecurityPrincipal||!context.tools||!context.persistence?.freeApplicationHistory)throw unavailable();
    // Always reconstruct authority for the original owner. An anonymous visitor's login cookie is never consulted.
    const principal=await context.auth.resolveObjectSecurityPrincipal(scope.actor,{organizationId:scope.organizationId,spaceId:scope.spaceId});
    if(!principal||principal.id!==scope.actor)throw unavailable();
    const permissions=principal.permissions??[];
    const access:PlatformProjectAccessOptions={...scope,actorGroups:principal.groups,actorPermissions:permissions,actorMarkingIds:principal.markingIds,
      ...(permissions.includes("project.manage")?projectManageAccessElevation(scope.actor):{})};
    const project=(await context.projects.getProject(scope.projectId,access)).project;if(!project)throw unavailable();assertProjectLifecycleOperation(project,"read");
    const app=(await context.projects.getResource(scope.projectId,scope.applicationResourceId,access)).resource,publication=app&&freeApplicationPublication(app);
    if(!app||app.status!=="active"||app.resourceType!==PLATFORM_FREE_APPLICATION_RESOURCE_TYPE||!publication)throw unavailable();
    const bridge=await resolveFreeApplicationBridge({projects:context.projects,agents:context.agents,projectId:scope.projectId,access,bridge:publication.bridge});
    if(!bridge.agent||!bridge.tools.some(name=>["agent.cad","agent.inspect_drawing_document"].includes(name)))throw unavailable();
    const historyScope:FreeApplicationHistoryScope={...scope,agentId:bridge.agent.agentId,agentResourceId:bridge.agent.resourceId};
    const task=await context.persistence.freeApplicationHistory.getTask(namespace,historyScope,reference.taskId);
    if(!task||task.updatedAt!==reference.expectedTaskUpdatedAt||task.agentId!==bridge.agent.agentId||task.agentResourceId!==bridge.agent.resourceId)throw unavailable();
    freeApplicationTaskDescriptorSchema.parse(task.descriptor);assertFreeApplicationTaskReferences(task);
    const configured=bridge.publicConfiguration?.drawings,projectDrawingIds=Array.isArray(configured)?configured.flatMap(d=>typeof obj(d).id==="string"?[obj(d).id as string]:[]):[];
    const records=new Map<string,ToolResultRecord>();
    for(const ref of task.resultRefs){
      const record=await context.tools.getResult(ref.resultId,{...historyScope,resourceId:historyScope.agentResourceId,resourceType:"runtime-agent"});
      const drawing=validateFreeApplicationHistoryResult(record,historyScope,bridge.resourceIds,projectDrawingIds,ref.sha256,bridge.tools);
      if(["id","sourceScope","sourceResourceId","fileId","sourceSha256"].some(key=>drawing[key as keyof typeof drawing]!==task.drawing[key as keyof typeof task.drawing]))throw unavailable();
      records.set(ref.resultId,record!);
    }
    const primary=records.get(task.primaryResultId);if(!primary)throw unavailable();assertFreeApplicationPrimaryResult(primary);assertFreeApplicationTaskQuery(primary,task.descriptor);assertFreeApplicationReviewSources(task,records);
    const drawing=task.drawing;
    // First release requires a current project file. A configured drawing ID alone cannot prove a live source SHA.
    if(drawing.sourceScope!=="project_file"||!drawing.sourceResourceId||!drawing.fileId)throw unavailable();
    const sourceResource=(await context.projects.getResource(scope.projectId,drawing.sourceResourceId,access)).resource;
    if(!sourceResource||sourceResource.status!=="active"||sourceResource.projectId!==scope.projectId||sourceResource.resourceId!==drawing.sourceResourceId)throw unavailable();
    let cursor:string|undefined,found=false;const cursors=new Set<string>();
    for(let page=0;page<20;page++){
      const directory=await context.projects.listResourceFiles(scope.projectId,drawing.sourceResourceId,{...access,limit:200,cursor});
      const file=directory.items.find(item=>item.fileId===drawing.fileId);
      if(file){if(file.projectId!==scope.projectId||file.resourceId!==drawing.sourceResourceId||file.sha256!==drawing.sourceSha256
        ||primary.tool.name==="agent.inspect_drawing_document"&&file.sizeBytes!==obj(obj(primary.result).source).sizeBytes)throw unavailable();found=true;break;}
      const next=directory.page.nextCursor??undefined;if(!next)break;if(cursors.has(next)||page===19)throw unavailable();cursors.add(next);cursor=next;
    }if(!found)throw unavailable();
    const document=parseCadReviewDocument(task.descriptor.reviewDrawing,drawing.sourceSha256);
    const selected=new Set(reference.markIds),categories=new Map(document.current.categories.map(category=>[category.id,category]));
    if(reference.markIds.some(id=>{const mark=document.current.marks.find(mark=>mark.id===id);return !mark||categories.get(mark.categoryId)?.hidden;}))throw unavailable();
    const marks=document.current.marks.filter(mark=>selected.has(mark.id)),categoryIds=new Set(marks.map(mark=>mark.categoryId));
    const rows=cadReviewMeasurements(document).filter(row=>selected.has(row.markId)).map(row=>({markId:row.markId,kind:row.kind,categoryName:row.categoryName,color:row.color,text:row.text,tags:row.tags,
      quantity:row.quantity,unit:row.unit,basis:row.basis,quantityBasis:row.quantityBasis,quantityEligible:row.quantityEligible,
      ...(row.source?{nativeQuantity:row.source.nativeQuantity,nativeUnit:row.source.nativeUnit}:{})}));
    // Keep only the selected geometry and its scale. Strip versions and private sealed result/handle locators.
    const publicDocument=parseCadReviewDocument({...document,versions:[],current:{...document.current,categories:document.current.categories.filter(category=>categoryIds.has(category.id)).map(({hidden:_hidden,...category})=>category),
      marks:marks.map(({source:_source,...mark})=>mark)}});
    const image=reference.includeBackground?drawingReviewShareImageReference(primary,document):undefined;
    const authority={applicationVersion:publication.version,applicationArtifactSha256:publication.artifact.sha256,agentId:bridge.agent.agentId,agentResourceId:bridge.agent.resourceId,agentVersion:bridge.agent.version,
      sourceSha256:drawing.sourceSha256,sourceFileId:drawing.fileId,...(document.coordinateFrame?{pageFingerprint:document.coordinateFrame.pageFingerprint}:{}),
      ...(image?{background:drawingReviewShareImageMetadata(image)}:{})};
    // No changes to task/history versions while resolving or opening a share.
    const fresh=await context.persistence.freeApplicationHistory.getTask(namespace,historyScope,task.taskId);if(fresh?.updatedAt!==task.updatedAt)throw unavailable();
    return {reference,authority,referenceResourceId:freeApplicationTaskResourceId(historyScope,task.taskId),sourceResourceId:drawing.sourceResourceId,image,historyScope,
      view:{kind:"drawing-review",payload:{schemaVersion:1,backgroundIncluded:Boolean(image),...(image?{background:drawingReviewShareImageMetadata(image)}:{}),document:publicDocument,measurements:rows}}};
  }
  function assertAuthority(lease:ApplicationResultShareLease,loaded:Awaited<ReturnType<typeof load>>){
    if(canonicalApplicationJson(loaded.authority)!==canonicalApplicationJson(lease.authority)||loaded.referenceResourceId!==lease.referenceResourceId||loaded.sourceResourceId!==lease.sourceResourceId)throw unavailable();
  }
  return {id:"drawing-review",
    async prepare(scope,reference){const loaded=await load(scope,reference);return {reference:loaded.reference,authority:loaded.authority,referenceResourceId:loaded.referenceResourceId,sourceResourceId:loaded.sourceResourceId};},
    async open(lease:ApplicationResultShareLease){const loaded=await load(lease.scope,lease.reference);
      assertAuthority(lease,loaded);return loaded.view;},
    async readImage(lease:ApplicationResultShareLease){
      const loaded=await load(lease.scope,lease.reference);assertAuthority(lease,loaded);
      if(!loaded.image||!context.tools?.getResultArtifact)throw unavailable();
      const image=validateDrawingReviewShareImageBytes(loaded.image,await context.tools.getResultArtifact(loaded.image.resultId,loaded.image.artifactIndex,
        {...loaded.historyScope,resourceId:loaded.historyScope.agentResourceId,resourceType:"runtime-agent"}));
      const fresh=await load(lease.scope,lease.reference);assertAuthority(lease,fresh);
      if(!fresh.image||canonicalApplicationJson(fresh.image)!==canonicalApplicationJson(loaded.image))throw unavailable();
      return image;
    }
  };
}
