/** Legacy protocol-v2 workers only support LINE wall sources. Never infer new features from protocol alone. */
export function declaredSourceKinds(value:unknown):Array<'wall'|'profile_extrusion'|'circle_extrusion'>{
  if(value===undefined)return ['wall'];
  if(!Array.isArray(value))return [];
  return (['wall','profile_extrusion','circle_extrusion'] as const).filter(kind=>value.includes(kind));
}
