#pragma once

enum CadAtmosphereScattering : unsigned {
    CAD_ATMOSPHERE_SINGLE_SCATTERING = 0,
    CAD_ATMOSPHERE_MULTIPLE_SCATTERING = 1,
};

extern "C" {
unsigned cad_atmosphere_abi();
const float* cad_atmosphere_panorama(unsigned width, unsigned height, float elevation_degrees,
    float altitude_metres, float air, float aerosols, float ozone, float ground_albedo, unsigned scattering);
const float* cad_atmosphere_solar_irradiance();
}
