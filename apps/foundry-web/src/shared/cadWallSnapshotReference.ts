export type CadWallSnapshotReference={projectId:string;resourceId:string;jobId:string};

const jobIdPattern=/^[a-f0-9]{64}$/u;
const isId=(value:string|null):value is string=>!!value&&value.length<=512&&!/[\u0000-\u001f\u007f]/u.test(value);

export function formatCadWallSnapshotReference({projectId,resourceId,jobId}:CadWallSnapshotReference):string {
  return new URLSearchParams({projectId,sourceResourceId:resourceId,jobId}).toString();
}

export function parseCadWallSnapshotReference(value:string,projectId:string):CadWallSnapshotReference|undefined {
  if(value.length>10_000)return;
  const query=new URLSearchParams(value.trim());
  const keys=[...query.keys()];
  if(keys.length!==3||new Set(keys).size!==3||query.get('projectId')!==projectId||!isId(projectId))return;
  const resourceId=query.get('sourceResourceId'),jobId=query.get('jobId');
  if(!isId(resourceId)||!jobId||!jobIdPattern.test(jobId))return;
  return {projectId,resourceId,jobId};
}
