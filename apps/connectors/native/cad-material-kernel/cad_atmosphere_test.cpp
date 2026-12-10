#include "cad_atmosphere.h"
#include "cad_trace_math.h"

#include <cstdio>
#include <cstdlib>

using namespace cad_trace;
namespace {
constexpr unsigned width=120,height=60;

void require(bool condition,const char* failure) {
    if(condition)return;
    std::fprintf(stderr,"%s\n",failure);
    std::exit(1);
}

Vec texel(const float* rgba,float u,float v) {
    const unsigned x=static_cast<unsigned>(width*u), y=static_cast<unsigned>(height*v);
    const float* color=rgba+(y*width+x)*4;
    return {color[0],color[1],color[2]};
}

Vec sun() {
    const auto* rgb=cad_atmosphere_solar_irradiance();
    return {rgb[0],rgb[1],rgb[2]};
}

const float* render(float elevation, float altitude, float air, float aerosols, float ozone, float albedo,
    CadAtmosphereScattering scattering = CAD_ATMOSPHERE_SINGLE_SCATTERING) {
    const auto* sky = cad_atmosphere_panorama(width, height, elevation, altitude, air, aerosols, ozone, albedo, scattering);
    require(sky, "the atmosphere could not be generated");
    return sky;
}

void check_panorama(const float* sky) {
    for (unsigned row = 0; row < height; ++row) for (unsigned x = 0; x < width; ++x) {
        const float* upper = sky + (row * width + x) * 4;
        const float* lower = sky + ((height - 1 - row) * width + x) * 4;
        for (unsigned channel = 0; channel < 3; ++channel)
            require(finite(upper[channel], 64.f) && upper[channel] >= 0.f && upper[channel] == lower[channel],
                "invalid or asymmetric sky radiance");
    }
}

void check_multiple_scattering() {
    constexpr auto multiple = CAD_ATMOSPHERE_MULTIPLE_SCATTERING;
    const Vec single_day = texel(render(40, 0, 1, 1, 1, .25f), .75f, .5f);
    const Vec direct = sun();
    const Vec multiple_day = texel(render(40, 0, 1, 1, 1, .25f, multiple), .75f, .5f);
    require(luminance(multiple_day) > 1.1f * luminance(single_day), "multiple scattering did not add diffuse daylight");
    require(maximum(sun() - direct) == 0.f && maximum(direct - sun()) == 0.f, "multiple scattering changed direct solar irradiance");

    const Vec single_twilight = texel(render(-6, 0, 1, 1, 1, 0), .75f, .5f);
    const Vec multiple_twilight = texel(render(-6, 0, 1, 1, 1, 0, multiple), .75f, .5f);
    require(luminance(multiple_twilight) > 1.15f * luminance(single_twilight) && luminance(multiple_twilight) > .00001f,
        "multiple scattering did not light the sky from beyond the terminator");
    require(maximum(sun()) == 0.f, "multiple scattering restored the occulted direct sun");

    const Vec dark_ground = texel(render(40, 0, 1, 1, 1, 0, multiple), .75f, .5f);
    const Vec bright_ground = texel(render(40, 0, 1, 1, 1, .8f, multiple), .75f, .5f);
    require(luminance(bright_ground) > luminance(dark_ground) * 1.1f, "ground reflection did not return light into the atmosphere");
    check_panorama(render(7, 28000, 4, 8, 4, 1, multiple));

    const auto* vacuum = render(40, 0, 0, 0, 0, 0, multiple);
    require(maximum(texel(vacuum, .75f, .5f)) == 0.f && sun().x == 4.f && sun().z == 4.f,
        "multiple scattering generated radiance in a vacuum");
    const auto* absorbing = render(40, 0, 0, 0, 2, .8f, multiple);
    require(maximum(texel(absorbing, .75f, .5f)) == 0.f, "ozone in a scattering-free atmosphere emitted light");
    require(luminance(texel(render(40, 0, 1, 1, 1, .25f), .75f, .5f)) == luminance(single_day),
        "switching models changed the same single scattering scene");
    std::printf("Zenith luminance with single / multiple scattering, daytime %.5f / %.5f, twilight %.5f / %.5f\n",
        luminance(single_day), luminance(multiple_day), luminance(single_twilight), luminance(multiple_twilight));
}
}

int main() {
    require(cad_atmosphere_abi()==2,"unsupported atmosphere ABI");
    constexpr auto single = CAD_ATMOSPHERE_SINGLE_SCATTERING;
    require(!cad_atmosphere_panorama(513,height,25,0,1,1,1,.2f,single),"accepted an oversized sky buffer");
    require(!cad_atmosphere_panorama(width,height,25,0,1,-1,1,.2f,single),"accepted a negative aerosol density");
    require(!cad_atmosphere_panorama(width,height,25,0,1,1,1,.2f,2),"accepted an unknown scattering model");
    const auto* daytime=render(40,0,1,1,1,.25f);
    const Vec zenith=texel(daytime,.75f,.5f), ground=texel(daytime,.25f,.5f), daylight=sun();
    require(zenith.z>zenith.x*1.6f&&zenith.x>.01f,"the daytime atmosphere did not scatter blue light");
    require(daylight.x>daylight.z&&daylight.z>1.f,"daylight was missing or unfiltered");
    require(ground.x>.06f,"the ground did not reflect atmospheric illumination");
    check_panorama(daytime);
    render(3,0,1,1,1,.25f);
    const Vec sunset=sun();
    require(sunset.x>sunset.z*3.f&&sunset.x<daylight.x,"the low sun did not attenuate and warm");
    render(3,4500,1,1,1,.25f);
    require(sun().z>sunset.z*2.f,"altitude did not reduce atmospheric extinction");
    render(3,0,1,4,1,.25f);
    require(sun().x<sunset.x,"aerosols did not attenuate the low sun");
    render(-12,0,1,1,1,.25f);
    require(maximum(sun())==0.f,"the planet did not occult the sun below the horizon");
    const auto* vacuum=render(40,0,0,0,0,0);
    require(vacuum&&maximum(texel(vacuum,.75f,.5f))==0.f&&sun().x==4.f&&sun().z==4.f,"vacuum scattered or absorbed light");
    std::printf("Sky zenith linear %.4f %.4f %.4f, midday sun %.4f %.4f %.4f, low sun %.4f %.4f %.4f\n",
        zenith.x,zenith.y,zenith.z,daylight.x,daylight.y,daylight.z,sunset.x,sunset.y,sunset.z);
    check_multiple_scattering();
}
