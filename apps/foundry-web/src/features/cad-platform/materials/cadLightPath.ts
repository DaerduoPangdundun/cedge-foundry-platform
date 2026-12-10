// The socket order is shared with CadLightPathSocket in the native shader evaluator.
export const cadLightPathLabels={
  isCamera:['是相机射线','Is Camera Ray'],isShadow:['是阴影射线','Is Shadow Ray'],
  isDiffuse:['是漫反射射线','Is Diffuse Ray'],isGlossy:['是光泽射线','Is Glossy Ray'],
  isSingular:['是奇异射线','Is Singular Ray'],isReflection:['是反射射线','Is Reflection Ray'],
  isTransmission:['是透射射线','Is Transmission Ray'],isVolumeScatter:['是体积散射射线','Is Volume Scatter Ray'],
  rayLength:['射线长度','Ray Length'],rayDepth:['射线深度','Ray Depth'],diffuseDepth:['漫反射深度','Diffuse Depth'],
  glossyDepth:['光泽深度','Glossy Depth'],transparentDepth:['透明深度','Transparent Depth'],
  transmissionDepth:['透射深度','Transmission Depth'],
} as const;

export type CadLightPathSocket=keyof typeof cadLightPathLabels;
const names=Object.keys(cadLightPathLabels) as CadLightPathSocket[];
export const cadLightPathIndex=Object.fromEntries(names.map((socket,index)=>[socket,index])) as Record<CadLightPathSocket,number>;
export const cadLightPathSockets=Object.fromEntries(names.map(socket=>[socket,'value' as const]));

export function cadLightPathSocketName(socket:string,zh:boolean) {
  return Object.hasOwn(cadLightPathLabels,socket)?cadLightPathLabels[socket as CadLightPathSocket][zh?0:1]:undefined;
}
