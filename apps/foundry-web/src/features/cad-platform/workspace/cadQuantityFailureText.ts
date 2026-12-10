function record(value:unknown):Record<string,unknown>|undefined {
  return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
}
const messages:Record<string,string>={
  cad_view_area_page_budget:'当前图框和边界过于密集，请缩小图层范围后重试。',
  cad_unavailable:'暂时无法读取完整来源依据，请检查解析服务和文件访问权限后重试。',
  cad_changed:'图纸、单位或解析版本已改变，请重新读取量测后再导出。',
  cad_quantity_evidence_unavailable:'部分量测的完整依据不可用，请重新读取并检查原图解析情况。',
  cad_quantity_evidence_budget:'所选依据超过导出大小限制，请缩小量测范围后重试。',
  cad_invalid_result:'来源依据未通过完整性校验，本次未生成导出文件。',
  cad_invalid_request:'当前量测请求无法处理，请重新读取量测后再试。',
  cad_source_unavailable:'图纸或其来源权限当前不可用，请重新检查文件与项目权限。',
  cad_quantity_source_changed:'所选来源对象或快照已改变，请重新读取量测后再计算。',
  cad_quantity_rule_catalog_changed:'算量规则版本已改变，请重新读取规则和量测后再计算。',
  cad_quantity_invalid_input:'计算参数无效，请检查墙高、厚度、扣减值及其单位。'
};
function publicFailure(failure:unknown){
  const details=record(record(failure)?.details),structured=record(details?.structuredContent);
  const operation=record(structured?.result);
  return record(operation?.error)??record(structured?.failure)??record(structured?.error);
}
/** The unavailable provider is infrastructure, not a successful drawing parse. */
export function cadProviderUnavailableText(failure:unknown,locale='zh-CN'):string|undefined{
  if(publicFailure(failure)?.code!=='cad_provider_unavailable')return;
  return locale.startsWith('zh')?'CAD \u89e3\u6790\u670d\u52a1\u6682\u4e0d\u53ef\u7528\uff0c\u672c\u6b21\u8bf7\u6c42\u672a\u80fd\u751f\u6210\u539f\u56fe\u9884\u89c8\u6216\u91cf\u6d4b\u7ed3\u679c\u3002\u8bf7\u7a0d\u540e\u91cd\u8bd5\uff1b\u5982\u6301\u7eed\u5931\u8d25\uff0c\u8bf7\u8054\u7cfb\u7ba1\u7406\u5458\u68c0\u67e5 CAD \u89e3\u6790\u670d\u52a1\u3002\uff08cad_provider_unavailable\uff09'
    :'The CAD parsing service is unavailable. This request did not produce a drawing preview or measurements. Retry later; if it persists, ask an administrator to check the CAD parsing service. (cad_provider_unavailable)';
}
/** Display public failure information without exposing serialized operation envelopes. */
export function cadQuantityFailureText(failure:unknown,locale='zh-CN'):string {
  const provider=cadProviderUnavailableText(failure,locale);if(provider)return provider;
  const error=publicFailure(failure);
  const code=typeof error?.code==='string'&&/^cad_[a-z_]{1,64}$/.test(error.code)?error.code:undefined;
  if(code)return `${code==='cad_source_unavailable'&&error?.status===409?messages.cad_changed:messages[code]??'量测操作失败，请检查来源和解析服务后重试。'}（${code}）`;
  const text=failure instanceof Error?failure.message:typeof failure==='string'?failure:'';
  const trimmed=text.trim();
  if(!trimmed||/^[{[]/.test(trimmed))return '量测操作失败，请检查来源和解析服务后重试。';
  return trimmed.length>320?trimmed.slice(0,320)+'…':trimmed;
}
