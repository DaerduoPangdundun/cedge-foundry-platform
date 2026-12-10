import {isDeepStrictEqual} from "node:util";
import type {CodeCommitRequest, CodeRepository} from "../core/domain.js";
import {CodeServiceError} from "../core/domain.js";
import type {CodeBuildSourceSnapshot} from "../core/foundry_code.js";
import type {PostgresCodeFileRecord} from "../repositories/code_persistence.js";
import {codeBuildSourceFiles, codeSourceDigest} from "../build/code_source_digest.js";
import type {CodeCommit,CodeChangeSummary} from "../core/domain.js";
import {requireCodeActor} from "../core/domain.js";
import {normalizeRepoPath} from "./postgres_code_model.js";
import {runWithCodeBranch} from "../repositories/code_branch_context.js";

export interface PreparedCodeCommit extends CodeBuildSourceSnapshot { repoId: string }
interface Preparation {
  owner: object; request: CodeCommitRequest; repo: CodeRepository; storageRepoId: string;
  records: PostgresCodeFileRecord[]; snapshot: PreparedCodeCommit;
  workingDigest: string;
}
const preparations = new WeakMap<object, Preparation>();

export function prepareNativeCodeCommit(owner: object, request: CodeCommitRequest, repo: CodeRepository,
  storageRepoId: string, branch: string, records: PostgresCodeFileRecord[], workingRecords: PostgresCodeFileRecord[] = records): PreparedCodeCommit {
  const files = records.map(file => ({repoId: repo.repoId, path: file.path, content: file.content,
    language: file.language, size: file.size, modifiedAt: file.modifiedAt}));
  const snapshot: PreparedCodeCommit = {repoId: repo.repoId, branch,
    sourceDigest: codeSourceDigest(codeBuildSourceFiles(files)), files};
  preparations.set(snapshot, {owner, request: structuredClone(request), repo, storageRepoId,
    records: structuredClone(records), snapshot: structuredClone(snapshot), workingDigest: codeSourceDigest(workingRecords)});
  return snapshot;
}

export function requireNativeCodeCommit(snapshot: PreparedCodeCommit, owner: object, request: CodeCommitRequest) {
  const actual = preparations.get(snapshot);
  if (!actual || actual.owner !== owner || !isDeepStrictEqual(actual.request, request)
    || !isDeepStrictEqual(snapshot, actual.snapshot))
    throw new CodeServiceError("The checked native commit preparation is unavailable or changed", {status: 409});
  return actual;
}

export function preparedCodeCommitSource(snapshot: CodeBuildSourceSnapshot, owner: object) {
  const actual = preparations.get(snapshot);
  if (!actual) return undefined;
  if (actual.owner !== owner || !isDeepStrictEqual(snapshot, actual.snapshot))
    throw new CodeServiceError("Checked Code commit source was modified", {status: 409});
  return actual;
}

/** Real native read ports supplied by one repository owner. No transport can
 * construct a preparation without that owner's private WeakMap identity. */
export interface NativeCodeSourceCapture {
 owner:object;
 repository(id:string):Promise<CodeRepository>;
 branch(repo:CodeRepository):string;
 storage(repo:CodeRepository):Promise<string>;
 files(storage:string):Promise<PostgresCodeFileRecord[]>;
 commits(storage:string,limit:number):Promise<CodeCommit[]>;
 changes(id:string):Promise<CodeChangeSummary>;
 assertRevision(repo:CodeRepository):Promise<void>;
 committed(id:string,branch:string,hash:string):Promise<CodeBuildSourceSnapshot>;
}
export async function captureNativeCodeCommit(ports:NativeCodeSourceCapture,repoId:string,request:CodeCommitRequest){
 requireCodeActor(request.actor,"code commit");const repo=await ports.repository(repoId),branch=ports.branch(repo);
 if(repo.settings?.protectedBranches?.some(rule=>rule.branch===branch))throw new CodeServiceError(`protected branch ${branch} can only be modified through a pull request`,{status:409});
 const storage=await ports.storage(repo),changes=await ports.changes(repoId);if(!changes.files.length)throw new CodeServiceError("there are no working tree changes to commit",{status:409});
 const requested=request.files===undefined?undefined:[...new Set(request.files.map(normalizeRepoPath))];
 if(requested?.some(path=>!path))throw new CodeServiceError("commit file paths must not be empty",{status:400});
 if(requested&&!requested.length)throw new CodeServiceError("select at least one changed file to commit",{status:400});
 const changed=new Set(changes.files.map(file=>file.path)),unchanged=requested?.find(path=>!changed.has(path));if(unchanged)throw new CodeServiceError(`selected file has no working tree change: ${unchanged}`,{status:409});
 const commits=await ports.commits(storage,1),latest=commits.sort((a,b)=>b.committedAt.localeCompare(a.committedAt))[0];
 if(requested&&requested.length<changes.files.length&&!latest?.snapshotRepoId)throw new CodeServiceError("partial commits require an immutable baseline commit",{status:409});
 const working=(await ports.files(storage)).filter(file=>!file.deleted);let records=working;
 if(requested&&requested.length<changes.files.length&&latest?.snapshotRepoId){
  const baseline=(await ports.files(latest.snapshotRepoId)).filter(file=>!file.deleted),selected=new Map(baseline.map(file=>[file.path,file])),current=new Map(working.map(file=>[file.path,file]));
  for(const path of requested){const file=current.get(path);if(file)selected.set(path,file);else selected.delete(path);}records=[...selected.values()];
 }
 await ports.assertRevision(repo);return prepareNativeCodeCommit(ports.owner,request,repo,storage,branch,records,working);
}
export async function captureNativeWorkingCode(ports:NativeCodeSourceCapture,repoId:string):Promise<CodeBuildSourceSnapshot>{
 const repo=await ports.repository(repoId),branch=ports.branch(repo),storage=await ports.storage(repo),records=(await ports.files(storage)).filter(file=>!file.deleted);
 await ports.assertRevision(repo);const files=records.map(file=>({repoId,path:file.path,content:file.content,language:file.language,size:file.size,modifiedAt:file.modifiedAt}));
 return{branch,sourceDigest:codeSourceDigest(codeBuildSourceFiles(files)),files};
}
export async function validateNativeCodeCapture(ports:NativeCodeSourceCapture,repoId:string,snapshot:CodeBuildSourceSnapshot):Promise<void>{
 const prepared=preparedCodeCommitSource(snapshot,ports.owner);
 if(prepared){
  if(prepared.repo.repoId!==repoId||snapshot.branch!==ports.branch(prepared.repo))throw new CodeServiceError("Checked Code source belongs to another repository or branch",{status:409});
  await ports.assertRevision(prepared.repo);const current=(await ports.files(prepared.storageRepoId)).filter(file=>!file.deleted);
  if(codeSourceDigest(current)!==prepared.workingDigest)throw new CodeServiceError("Checked Code working files changed",{status:409});await ports.assertRevision(prepared.repo);return;
 }
 const actual=snapshot.commitHash?await ports.committed(repoId,snapshot.branch,snapshot.commitHash):await runWithCodeBranch(snapshot.branch,()=>captureNativeWorkingCode(ports,repoId));
 if(actual.branch!==snapshot.branch||actual.sourceDigest!==snapshot.sourceDigest||codeSourceDigest(codeBuildSourceFiles(snapshot.files))!==actual.sourceDigest)throw new CodeServiceError("Selected Code source changed during its build",{status:409});
}
