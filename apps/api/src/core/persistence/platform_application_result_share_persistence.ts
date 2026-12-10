import type {ResolvedPlatformTenantScope} from "../../platform/tenancy/platform_tenant_scope.js";

export const APPLICATION_RESULT_SHARE_LIMITS = {
  ownerLeases:20, referenceBytes:20_000, authorityBytes:2_048, leaseBytes:24_576,
  ttlMs:30*24*60*60*1_000, publicViewBytes:128*1_024
} as const;

export interface ApplicationResultShareScope extends ResolvedPlatformTenantScope {
  projectId:string; applicationResourceId:string; actor:string;
}

/** A lease pins existing resource metadata; it contains no source files or tool payload snapshots. */
export interface ApplicationResultShareLease {
  schemaVersion:1; shareId:string; scope:ApplicationResultShareScope;
  capability:string; reference:Record<string,unknown>; authority:Record<string,unknown>;
  referenceResourceId:string; sourceResourceId?:string;
  title:string; createdAt:string; expiresAt:string;
  tokenSha256:string; passwordHash?:string; revokedAt?:string;
}

export interface PlatformApplicationResultSharePersistence {
  createLease(namespace:string,lease:ApplicationResultShareLease):Promise<void>;
  getLease(namespace:string,tenant:ResolvedPlatformTenantScope,shareId:string):Promise<ApplicationResultShareLease|null>;
  listLeases(namespace:string,scope:ApplicationResultShareScope):Promise<ApplicationResultShareLease[]>;
  revokeLease(namespace:string,scope:ApplicationResultShareScope,shareId:string,at:string):Promise<boolean>;
}

export class ApplicationResultShareLimitError extends Error {
  readonly status=409;
  constructor(){super("This owner already has the maximum number of active result shares.");}
}

const identifier=(value:unknown,max=200):value is string=>typeof value==="string"&&value.trim()===value&&value.length>0&&value.length<=max;
const stamp=(value:unknown):value is string=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value)&&Number.isFinite(Date.parse(value));
export function assertApplicationResultShareScope(namespace:string,scope:ApplicationResultShareScope):void {
  if(!identifier(namespace)||[scope.organizationId,scope.spaceId,scope.projectId,scope.applicationResourceId,scope.actor].some(value=>!identifier(value)))throw new Error("invalid result share scope");
}
export function assertApplicationResultShareLease(namespace:string,lease:ApplicationResultShareLease):void {
  assertApplicationResultShareScope(namespace,lease.scope);
  const object=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==="object"&&!Array.isArray(value);
  if(lease.schemaVersion!==1||!/^([a-f0-9]{8}-){1}[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(lease.shareId)
    ||!identifier(lease.capability,80)||! /^[a-z][a-z0-9-]{0,79}$/u.test(lease.capability)||!identifier(lease.referenceResourceId,700)||lease.sourceResourceId!==undefined&&!identifier(lease.sourceResourceId)
    ||!identifier(lease.title,120)||!stamp(lease.createdAt)||!stamp(lease.expiresAt)||Date.parse(lease.expiresAt)-Date.parse(lease.createdAt)<60_000
    ||Date.parse(lease.expiresAt)-Date.parse(lease.createdAt)>APPLICATION_RESULT_SHARE_LIMITS.ttlMs
    ||!object(lease.reference)||Object.keys(lease.reference).length>16||Buffer.byteLength(JSON.stringify(lease.reference))>APPLICATION_RESULT_SHARE_LIMITS.referenceBytes
    ||!object(lease.authority)||Object.keys(lease.authority).length>16||Buffer.byteLength(JSON.stringify(lease.authority))>APPLICATION_RESULT_SHARE_LIMITS.authorityBytes
    ||! /^[a-f0-9]{64}$/u.test(lease.tokenSha256)||lease.passwordHash!==undefined&&(!/^scrypt_sha256_v1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{86}$/u.test(lease.passwordHash))
    ||lease.revokedAt!==undefined&&(!stamp(lease.revokedAt)||Date.parse(lease.revokedAt)<Date.parse(lease.createdAt))||Buffer.byteLength(JSON.stringify(lease))>APPLICATION_RESULT_SHARE_LIMITS.leaseBytes
    ||Object.keys(lease).some(key=>!["schemaVersion","shareId","scope","capability","reference","authority","referenceResourceId","sourceResourceId","title","createdAt","expiresAt","tokenSha256","passwordHash","revokedAt"].includes(key)))throw new Error("invalid or oversized result share lease");
}

/** Test-only implementation, with the same owner quota and tenant isolation as the durable domain. */
export function createMemoryApplicationResultSharePersistence():PlatformApplicationResultSharePersistence {
  const leases=new Map<string,ApplicationResultShareLease>();
  const key=(namespace:string,scope:ResolvedPlatformTenantScope,id:string)=>JSON.stringify([scope.organizationId,scope.spaceId,namespace,id]);
  const same=(a:ApplicationResultShareScope,b:ApplicationResultShareScope)=>["organizationId","spaceId","projectId","applicationResourceId","actor"].every(field=>a[field as keyof typeof a]===b[field as keyof typeof b]);
  return {
    async createLease(namespace,lease){assertApplicationResultShareLease(namespace,lease);
      const scoped=[...leases.entries()].filter(([storedKey,value])=>storedKey===key(namespace,value.scope,value.shareId)&&same(value.scope,lease.scope));
      for(const [storedKey,value] of scoped)if(value.revokedAt||Date.parse(value.expiresAt)<=Date.parse(lease.createdAt))leases.delete(storedKey);
      if(scoped.filter(([,value])=>!value.revokedAt&&Date.parse(value.expiresAt)>Date.parse(lease.createdAt)).length>=APPLICATION_RESULT_SHARE_LIMITS.ownerLeases)throw new ApplicationResultShareLimitError();
      const leaseKey=key(namespace,lease.scope,lease.shareId);if(leases.has(leaseKey))throw new Error("result share identity already exists");leases.set(leaseKey,structuredClone(lease));
    },
    async getLease(namespace,tenant,shareId){return structuredClone(leases.get(key(namespace,tenant,shareId))??null);},
    async listLeases(namespace,scope){assertApplicationResultShareScope(namespace,scope);return [...leases.entries()].filter(([storedKey,value])=>storedKey===key(namespace,scope,value.shareId)&&same(value.scope,scope)).map(([,lease])=>structuredClone(lease)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,APPLICATION_RESULT_SHARE_LIMITS.ownerLeases);},
    async revokeLease(namespace,scope,shareId,at){assertApplicationResultShareScope(namespace,scope);if(!stamp(at))throw new Error("invalid result share revocation time");const lease=leases.get(key(namespace,scope,shareId));if(!lease||!same(lease.scope,scope))return false;lease.revokedAt??=at;return true;}
  };
}
