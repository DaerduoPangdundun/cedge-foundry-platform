/** JSON object key order is immaterial after PostgreSQL JSONB round trips; array order is preserved. */
export function canonicalApplicationJson(value:unknown):string{
  if(Array.isArray(value))return `[${value.map(canonicalApplicationJson).join(",")}]`;
  if(value&&typeof value==="object")return `{${Object.entries(value).filter(([,value])=>value!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,value])=>`${JSON.stringify(key)}:${canonicalApplicationJson(value)}`).join(",")}}`;
  return JSON.stringify(value)??"null";
}
