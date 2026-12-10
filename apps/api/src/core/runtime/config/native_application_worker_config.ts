import type {ResolvedPlatformTenantScope} from "../../../platform/tenancy/platform_tenant_scope.js";

const prefix="PLATFORM_NATIVE_APPLICATION_WORKER_";
function positive(suffix:string,fallback:number,min:number,max:number) {
  const value=process.env[prefix+suffix]?.trim();
  if(!value)return fallback;
  const number=Number(value);
  if(!/^[1-9][0-9]*$/u.test(value)||!Number.isSafeInteger(number)||number<min||number>max)throw Error(`${prefix+suffix} is outside its supported range`);
  return number;
}
export function nativeApplicationWorkerConfig() {
  const enabled=process.env[prefix+"ENABLED"]?.trim().toLowerCase();
  if(enabled&&!["true","false","1","0"].includes(enabled))throw Error(`${prefix}ENABLED must be true or false`);
  return {enabled:enabled!=="false"&&enabled!=="0",intervalMs:positive("INTERVAL_MS",1000,100,60_000),maxJobsPerTick:positive("MAX_JOBS_PER_TICK",1,1,10)};
}
/** Separate from Pipeline scopes: native applications use only their own trusted host allowlist. */
export function nativeApplicationWorkerTenants(fallback:ResolvedPlatformTenantScope):ResolvedPlatformTenantScope[] {
  const raw=process.env[prefix+"TENANTS_JSON"];
  let value:unknown;
  try{value=raw===undefined?[fallback]:JSON.parse(raw);}catch{throw Error("Invalid native application worker tenant configuration");}
  if(!Array.isArray(value)||!value.length||value.length>100||value.some(item=>!item||typeof item!=="object"||Array.isArray(item)
    ||Object.keys(item).length!==2||!["organizationId","spaceId"].every(key=>typeof item[key]==="string"&&item[key].trim()===item[key]&&item[key].length>0&&item[key].length<=200)))
    throw Error("Native application workers require an explicit bounded tenant allowlist");
  return [...new Map((value as ResolvedPlatformTenantScope[]).map(tenant=>[JSON.stringify([tenant.organizationId,tenant.spaceId]),{organizationId:tenant.organizationId,spaceId:tenant.spaceId}])).values()];
}
