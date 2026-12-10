/** OCCT's accepted mesh contract emits component id + "_0" (occt_model.cpp).
 * Resolve only against declared components; arbitrary mesh names remain intact.
 */
export function cadComponentMeshId(meshId:string,componentIds:readonly string[]|ReadonlySet<string>=[]):string{
 const declared=(id:string)=>'has' in componentIds?componentIds.has(id):componentIds.includes(id);
 const nativeId=meshId.endsWith("_0")?meshId.slice(0,-2):"";
 return nativeId&&declared(nativeId)?nativeId:meshId;
}
