// Order shared with CadWorldRay in the native tracer.
export const cadWorldRays=['diffuse','camera','glossy','transmission','singular','singularTransmission','volume','diffuseTransmission'] as const;
export type CadWorldRay=typeof cadWorldRays[number];
export const cadWorldRayIndex=Object.fromEntries(cadWorldRays.map((ray,index)=>[ray,index])) as Record<CadWorldRay,number>;

const reflection=['diffuse','glossy','singular'] as const;
const glossyTransmission=['transmission','singularTransmission'] as const;
const transmission=[...glossyTransmission,'diffuseTransmission'] as const;
const singular=['singular','singularTransmission'] as const;
const rayTypes={
  isCamera:['camera'],isDiffuse:['diffuse','diffuseTransmission'],isGlossy:['glossy',...glossyTransmission,'singular'],
  isSingular:singular,isReflection:reflection,isTransmission:transmission,isVolumeScatter:['volume'],
} satisfies Record<string,readonly CadWorldRay[]>;
export const cadWorldRaySockets=Object.fromEntries(Object.keys(rayTypes).map(socket=>[socket,'value' as const]));

export function cadWorldRaySocket(socket:string,ray:CadWorldRay) {
  if(!Object.hasOwn(rayTypes,socket))return 0;
  const matches:readonly CadWorldRay[]=rayTypes[socket as keyof typeof rayTypes];
  return Number(matches.includes(ray));
}

