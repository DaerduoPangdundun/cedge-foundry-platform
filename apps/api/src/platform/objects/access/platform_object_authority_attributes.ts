import type {PlatformObjectSetAccessRequest} from "#shared/objects";

/** Fingerprint-only canonicalization of redundant verified identity facts.
 * It never changes the effective principal used by row/field authorization.
 * Custom attributes remain part of the original authority floor. */
export function nativeObjectAuthorityAttributes(access:PlatformObjectSetAccessRequest|undefined):Record<string,unknown>{
 const attributes={...(access?.principal?.attributes??{})};
 const identity={userId:access?.principal?.id,organizationId:access?.organizationId,spaceId:access?.spaceId};
 for(const key of ["userId","organizationId","spaceId"] as const){
  if(!Object.hasOwn(attributes,key))continue;
  const actual=identity[key];
  if(typeof actual!=="string"||!actual||attributes[key]!==actual)
   throw Object.assign(new Error("Native Object authority contains an inconsistent verified identity attribute"),{status:403});
  delete attributes[key];
 }
 return attributes;
}
