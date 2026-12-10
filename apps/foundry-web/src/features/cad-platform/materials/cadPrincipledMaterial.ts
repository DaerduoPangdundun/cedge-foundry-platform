export type CadPrincipledMaterial = Readonly<{
  emissionColor: string;
  emissionStrength: number;
  transmission: number;
  ior: number;
  thickness: number;
  attenuationColor: string;
  attenuationDistance: number;
  coat: number;
  coatRoughness: number;
  sheen: number;
  sheenColor: string;
  sheenRoughness: number;
  specularIntensity: number;
  anisotropy?: number;
  anisotropyRotation?: number;
  filmThickness?: number;
  filmIor?: number;
  subsurfaceWeight?: number;
  subsurfaceScale?: number;
  subsurfaceRadius?: readonly [number,number,number];
}>;

export const cadThinFilmLimits = {filmThickness:[0,100000],filmIor:[1,4]} as const;
export const cadSubsurfaceRadius = [1,.35,.2] as const;
export const cadSubsurfaceRadiusLimits = [.01,10] as const;

export const cadPrincipledLimits = {
  emissionStrength: [0, 50], transmission: [0, 1], ior: [1, 2.333], thickness: [0, 1000],
  attenuationDistance: [.001, 10000], coat: [0, 1], coatRoughness: [0, 1],
  sheen: [0, 1], sheenRoughness: [0, 1], specularIntensity: [0, 1],
  anisotropy: [-1, 1], anisotropyRotation: [0, 1],
  subsurfaceWeight:[0,1],subsurfaceScale:[.00001,100],
  ...cadThinFilmLimits,
} as const;

export const cadDefaultPrincipledMaterial: CadPrincipledMaterial = Object.freeze({
  emissionColor: '#ffffff', emissionStrength: 0, transmission: 0, ior: 1.5, thickness: .05,
  attenuationColor: '#ffffff', attenuationDistance: 1, coat: 0, coatRoughness: .1,
  sheen: 0, sheenColor: '#ffffff', sheenRoughness: .35, specularIntensity: 1,
});

export function cadReadPrincipledMaterial(value: unknown): CadPrincipledMaterial | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const parsed: Record<string, unknown> = {};
  for (const field of ['emissionColor', 'attenuationColor', 'sheenColor'] as const) {
    const color = raw[field];
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/iu.test(color)) return null;
    parsed[field] = color.toLowerCase();
  }
  for (const [field, [min, max]] of Object.entries(cadPrincipledLimits)) {
    const number = raw[field];
    if (number === undefined && (['anisotropy','anisotropyRotation','subsurfaceWeight','subsurfaceScale'].includes(field)
      || Object.hasOwn(cadThinFilmLimits,field))) continue;
    if (typeof number !== 'number' || !(number >= min && number <= max)) return null;
    parsed[field] = number;
  }
  const radius=raw.subsurfaceRadius;
  if(radius!==undefined){
    if(!Array.isArray(radius)||radius.length!==3||!radius.every(value=>typeof value==='number'
      &&value>=cadSubsurfaceRadiusLimits[0]&&value<=cadSubsurfaceRadiusLimits[1]))return null;
    parsed.subsurfaceRadius=[...radius];
  }
  return parsed as CadPrincipledMaterial;
}
