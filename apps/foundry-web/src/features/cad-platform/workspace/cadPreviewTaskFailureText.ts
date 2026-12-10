/** Display-only formatting of a named scene-task error with bounded public
 * header fields. Error.name is not provenance or authority. Never serializes
 * source, credential, request or native exception envelopes. */
export function cadPreviewTaskFailureText(cause:unknown,locale='en-US'):string|null {
  if(!(cause instanceof Error)||cause.name!=='CadPreviewTaskError')return null;
  const job=(cause as Error&{job?:unknown}).job;
  if(!job||typeof job!=='object'||Array.isArray(job))return null;
  const task=job as Record<string,unknown>,failure=task.failure;
  if(!failure||typeof failure!=='object'||Array.isArray(failure)||task.action!=='scene')return null;
  const {code}=failure as Record<string,unknown>;
  if(code==='cad_scene_incomplete'&&task.status==='failed'&&task.engineStopConfirmed===true){
    return locale.startsWith('zh')
      ?'原图解析已结束，部分图元的来源覆盖仍待核对。可查看已读到的图元。'
      :'Drawing processing has finished with incomplete source coverage. You can view the available geometry.';
  }
  if(code!=='cad_engine_outcome_unknown'||task.engineStopConfirmed!==false||typeof task.status!=='string'||!['interrupted','failed'].includes(task.status))return null;
  // Canonical native task IDs are SHA-256; keep diagnostic references bounded
  // and reject malformed receipt headers instead of printing arbitrary strings.
  if(typeof task.jobId!=='string'||!/^[a-f0-9]{64}$/u.test(task.jobId)||!Number.isSafeInteger(task.attempt)||Number(task.attempt)<1||!Number.isSafeInteger(task.revision)||Number(task.revision)<1)return null;
  if(locale.startsWith('zh'))return `\u56fe\u7eb8\u89e3\u6790\u7ed3\u679c\u5c1a\u672a\u786e\u8ba4\uff0c\u6682\u65f6\u65e0\u6cd5\u63d0\u4f9b\u5b8c\u6574\u9884\u89c8\u3002\u5f15\u64ce\u662f\u5426\u505c\u6b62\u5c1a\u672a\u786e\u8ba4\uff0c\u8bf7\u4fdd\u7559\u4efb\u52a1\u7f16\u53f7\uff0c\u7531\u7ba1\u7406\u5458\u68c0\u67e5\u540e\u518d\u64cd\u4f5c\u3002\u4efb\u52a1\u7f16\u53f7\uff1a${task.jobId}\uff1b\u6b21\u6570\uff1a${task.attempt}\uff1b\u4fee\u8ba2\uff1a${task.revision}\u3002(cad_engine_outcome_unknown)`;
  return `The drawing task outcome is unknown, so a complete preview is unavailable. Whether the engine has stopped is not confirmed. Keep the task reference and ask an administrator to check before taking further action. Task: ${task.jobId}; attempt: ${task.attempt}; revision: ${task.revision}. (cad_engine_outcome_unknown)`;
}
