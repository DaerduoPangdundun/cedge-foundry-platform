/** Stable display occurrence identity; not the native source-preview entity ID. */
export function cadSourceDisplayId(sourceSha256:string,primitiveKey:string):string{
 return `source:${sourceSha256}:${primitiveKey}`;
}
