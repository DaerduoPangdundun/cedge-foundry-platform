export const cadSkyScatteringModels = ['multiple', 'single'] as const;
export type CadSkyScattering = typeof cadSkyScatteringModels[number];

export type CadSkyAtmosphere = Readonly<{
  elevation: number; altitude: number; air: number; aerosols: number; ozone: number; groundAlbedo: number;
  scattering: CadSkyScattering;
}>;

export type CadSkySettings = CadSkyAtmosphere & Readonly<{sunDisk: boolean; sunDiameter: number; sunIntensity: number}>;
export type CadSkyParameters = readonly [
  elevation:number,altitude:number,air:number,aerosols:number,ozone:number,groundAlbedo:number,scattering:0|1,
];

export const cadSkyLimits = {
  elevation: [-18, 90], altitude: [0, 30000], air: [0, 4], aerosols: [0, 8], ozone: [0, 4],
  groundAlbedo: [0, 1], sunDiameter: [.15, 10], sunIntensity: [0, 10],
} as const;

export const cadDefaultSky: CadSkySettings = Object.freeze({
  elevation: 32, altitude: 0, air: 1, aerosols: 1, ozone: 1, groundAlbedo: .25,
  scattering: 'multiple',
  sunDisk: true, sunDiameter: .545, sunIntensity: 1,
});

export function cadReadSky(value: unknown): CadSkySettings | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const sky = value as Record<string, unknown>;
  const scattering = sky.scattering === undefined ? 'single' : sky.scattering;
  if (scattering !== 'single' && scattering !== 'multiple') return;
  const fields = Object.entries(cadSkyLimits) as [keyof typeof cadSkyLimits, readonly [number,number]][];
  if (typeof sky.sunDisk !== 'boolean' || !fields.every(([key, [min,max]]) => {
    const number = sky[key];
    return typeof number === 'number' && number >= min && number <= max;
  })) return;
  return {...Object.fromEntries(fields.map(([key]) => [key, sky[key]])), sunDisk:sky.sunDisk, scattering} as CadSkySettings;
}

export function cadSkyParameters(sky: CadSkyAtmosphere): CadSkyParameters {
  return [sky.elevation,sky.altitude,sky.air,sky.aerosols,sky.ozone,sky.groundAlbedo,sky.scattering === 'multiple' ? 1 : 0];
}
