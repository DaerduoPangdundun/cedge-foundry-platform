/** Completeness applies to rows, not to negated scans or all columns of a sample. */
export function requiresCompleteCadDelivery(input:string):boolean {
  const englishRows=String.raw`(?:matching\s+)?(?:(?:source|original|raw)\s+)?(?:(?:BOM|candidate|terminal(?:[- ]property)?|parts?(?:\s+list)?)\s+)?(?:results|rows|items|handles|candidates|records)`;
  const deniedChinese=/(?:不要|无需|無需|不用|不必|不需要|别|別|勿|不(?=读取|讀取|返回|列出|展示|输出|輸出|提取|遍历|遍歷))\s*(?:(?:继续|繼續|再|额外|額外)\s*)?(?:(?:读取|讀取|读|讀|看|给|給|取|列出|展示|输出|輸出|返回|获取|獲取|提取|解析|遍历|遍歷|枚举|枚舉)\s*)?(?:我\s*)?(?:全部|所有|全量|完整(?:结果|結果|清单|清單))/gu;
  const scoped=input.replace(deniedChinese,(match,offset:number)=>
    /(?:不要|不应|不應|不能)\s*$/u.test(input.slice(0,offset))?match:"")
    .replace(new RegExp(String.raw`\b(?:do\s+not|don't|no\s+need\s+to|need\s+not)\s+(?:read|return|list|show|fetch|retrieve|enumerate|output)\s+(?:all|complete)\s+${englishRows}\b`,"giu"),"")
    .replace(new RegExp(String.raw`\bnot\s+(?:all|complete)\s+${englishRows}\b`,"giu"),"")
    .replace(/(?:全部|所有|完整|全量)\s*(?:字段|欄位|属性|屬性)|\b(?:all|complete)\s+(?:fields|columns|attributes)\b/giu,"");
  return new RegExp(String.raw`\b(?:all|complete)\s+${englishRows}\b`,"iu").test(scoped)
    ||/(?:全部|所有|全量|完整(?:结果|結果|清单|清單)|不要(?:只)?(?:看|给|給|取)?前\s*\d+)/u.test(scoped);
}
