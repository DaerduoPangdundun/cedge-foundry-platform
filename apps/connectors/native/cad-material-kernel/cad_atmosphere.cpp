#include "cad_atmosphere.h"
#include "cad_volume_shader.h"

namespace {
using namespace cad_trace;

// Distances are kilometres. Reference coefficients model Earth's atmosphere in three bands.
constexpr float ground_radius = 6360.f;
constexpr float atmosphere_depth = 100.f;
constexpr float atmosphere_radius = ground_radius + atmosphere_depth;
constexpr Vec rayleigh_coefficient{.005802f,.013558f,.033100f};
constexpr Vec ozone_coefficient{.000650f,.001881f,.000085f};
constexpr float aerosol_scattering = .003996f;
constexpr float aerosol_extinction = .004440f;
constexpr float solar_irradiance = 4.f;
constexpr unsigned max_width = 512, max_height = 256;
constexpr unsigned angle_count = 112, height_count = 64;
constexpr unsigned diffuse_angles = 65, diffuse_heights = 32;
constexpr unsigned ray_steps = 28;
float panorama[max_width * max_height * 4];
float sun_irradiance[3];
Vec transmittance[angle_count * height_count];
Vec diffuse_scattering[diffuse_angles * diffuse_heights];
Vec diffuse_ground_irradiance[diffuse_angles];

struct Atmosphere {
    Vec rayleigh, ozone;
    float aerosols, ground_albedo;
};

struct RayBoundary {
    float distance;
    bool ground;
};

Vec density(float height) {
    height = max(0.f, height);
    return {volume_transmittance(height / 8.f), volume_transmittance(height / 1.2f),
        max(0.f, 1.f - cad_trace::abs(height - 25.f) / 15.f)};
}

Vec extinction(const Atmosphere& atmosphere, Vec densities) {
    return atmosphere.rayleigh * densities.x + white * (aerosol_extinction * atmosphere.aerosols * densities.y)
        + atmosphere.ozone * densities.z;
}

float horizon(float radius) {
    return -cad_trace::sqrt(max(0.f, 1.f - square(ground_radius / radius)));
}

float exit_distance(float radius, float cos_zenith) {
    const float along = radius * cos_zenith;
    const float gap = (atmosphere_radius - radius) * (atmosphere_radius + radius);
    // The quotient avoids cancellation for short rays at the top of the atmosphere.
    const float root = cad_trace::sqrt(max(0.f, along * along + gap));
    return along > 0.f ? gap / max(1e-5f, along + root) : root - along;
}

RayBoundary ray_boundary(float radius, float cos_view) {
    if (cos_view >= horizon(radius)) return {exit_distance(radius, cos_view), false};
    const float along = radius * cos_view;
    const float gap = (radius - ground_radius) * (radius + ground_radius);
    return {gap / max(1e-5f, -along + cad_trace::sqrt(max(0.f, along * along - gap))), true};
}

float radial_height(float radius, float cos_zenith, float distance) {
    return cad_trace::sqrt(max(0.f, square(radius) + distance * (2.f * radius * cos_zenith + distance))) - ground_radius;
}

Vec sunlight_transmission(const Atmosphere& atmosphere, float radius, float cos_zenith) {
    if (cos_zenith < horizon(radius)) return zero;
    const float distance = exit_distance(radius, cos_zenith);
    const float step = distance / 48.f;
    Vec optical_depth = zero;
    for (unsigned i = 0; i < 48; ++i) optical_depth += density(radial_height(radius, cos_zenith, (i + .5f) * step)) * step;
    return volume_transmittance(extinction(atmosphere, optical_depth));
}

void build_transmittance(const Atmosphere& atmosphere) {
    for (unsigned row = 0; row < height_count; ++row) {
        const float radius = ground_radius + square(row / float(height_count - 1)) * atmosphere_depth;
        const float tangent = horizon(radius);
        for (unsigned col = 0; col < angle_count; ++col) {
            const float zenith = mix(tangent, 1.f, square(col / float(angle_count - 1)));
            transmittance[row * angle_count + col] = sunlight_transmission(atmosphere, radius, zenith);
        }
    }
}

Vec lookup(const Vec* table, unsigned columns, unsigned rows, float x, float y) {
    const unsigned col = static_cast<unsigned>(x), row = static_cast<unsigned>(y);
    const unsigned right = col + (col + 1 < columns), below = row + (row + 1 < rows);
    return mix(mix(table[row * columns + col], table[row * columns + right], x - col),
        mix(table[below * columns + col], table[below * columns + right], x - col), y - row);
}

Vec sun_at(float radius, float cos_zenith) {
    const float tangent = horizon(radius);
    if (cos_zenith < tangent) return zero;
    const float x = cad_trace::sqrt(saturate((cos_zenith - tangent) / (1.f - tangent))) * (angle_count - 1);
    const float y = cad_trace::sqrt(saturate((radius - ground_radius) / atmosphere_depth)) * (height_count - 1);
    return lookup(transmittance, angle_count, height_count, x, y);
}

Vec scattering_coefficient(const Atmosphere& atmosphere, Vec local) {
    return atmosphere.rayleigh * local.x + white * (atmosphere.aerosols * aerosol_scattering * local.y);
}

float diffuse_sun_coordinate(float cos_sun) {
    // Concentrate the angular samples around twilight, where the planet starts occulting the sun.
    const float u = cad_trace::sqrt(min(1.f, cad_trace::abs(cos_sun)));
    return (.5f + (cos_sun < 0.f ? -.5f : .5f) * u) * (diffuse_angles - 1);
}

void accumulate_diffuse_ray(const Atmosphere& atmosphere, float radius, float cos_view, float weight,
    const Vec* suns, Vec* incoming, Vec& feedback) {
    constexpr float isotropic_phase = 1.f / (4.f * pi);
    constexpr unsigned azimuth_count = 4;
    constexpr unsigned steps = 24;
    const RayBoundary boundary = ray_boundary(radius, cos_view);
    const float side = cad_trace::sqrt(max(0.f, 1.f - square(cos_view)));
    float horizontal[azimuth_count];
    for (unsigned azimuth = 0; azimuth < azimuth_count; ++azimuth)
        horizontal[azimuth] = side * cosine(pi * (azimuth + .5f) / azimuth_count);
    const float azimuth_weight = weight / azimuth_count;
    Vec optical = zero;
    float start = 0.f;
    for (unsigned i = 0; i < steps; ++i) {
        const float end = boundary.distance * square((i + 1) / float(steps));
        const float middle = .5f * (start + end), step = end - start;
        const float height = max(0.f, radial_height(radius, cos_view, middle));
        const float sample_radius = ground_radius + height;
        const Vec local = density(height), local_extinction = extinction(atmosphere, local);
        const Vec transfer = volume_transmittance(optical) * emission_integral(local_extinction, step)
            * scattering_coefficient(atmosphere, local);
        feedback += transfer * weight;
        const Vec source = transfer * (isotropic_phase * azimuth_weight);
        const float vertical = (radius + middle * cos_view) / sample_radius;
        for (float x : horizontal) {
            const float lateral = middle * x / sample_radius;
            for (unsigned col = 0; col < diffuse_angles; ++col)
                incoming[col] += source * sun_at(sample_radius, vertical * suns[col].z + lateral * suns[col].x);
        }
        optical += local_extinction * step;
        start = end;
    }
    if (boundary.ground && atmosphere.ground_albedo > 0.f) {
        const Vec reflected = volume_transmittance(optical) * (atmosphere.ground_albedo * azimuth_weight / pi);
        const float vertical = (radius + boundary.distance * cos_view) / ground_radius;
        for (float x : horizontal) {
            const float lateral = boundary.distance * x / ground_radius;
            for (unsigned col = 0; col < diffuse_angles; ++col) {
                const float cos_sun = vertical * suns[col].z + lateral * suns[col].x;
                if (cos_sun > 0.f) incoming[col] += reflected * sun_at(ground_radius, cos_sun) * cos_sun;
            }
        }
    }
}

void build_diffuse_scattering(const Atmosphere& atmosphere, const Vec* suns) {
    // Hillaire (2020), section 5.5. The mean incoming light seeds the second scattering order.
    // The local scattering transfer sums the remaining orders as a geometric series.
    constexpr unsigned rings = 8;
    constexpr float hemisphere_bounds[] = {-1.f, 1.f};
    for (unsigned row = 0; row < diffuse_heights; ++row) {
        Vec* incoming = diffuse_scattering + row * diffuse_angles;
        for (unsigned col = 0; col < diffuse_angles; ++col) incoming[col] = zero;
        const float radius = ground_radius + square(row / float(diffuse_heights - 1)) * atmosphere_depth;
        const float tangent = horizon(radius);
        Vec feedback = zero;
        for (float limit : hemisphere_bounds) {
            for (unsigned ring = 0; ring < rings; ++ring) {
                const float lo = square(ring / float(rings)), hi = square((ring + 1) / float(rings));
                const float cos_view = mix(tangent, limit, .5f * (lo + hi));
                const float weight = .5f * cad_trace::abs(limit - tangent) * (hi - lo);
                accumulate_diffuse_ray(atmosphere, radius, cos_view, weight, suns, incoming, feedback);
            }
        }
        const Vec remaining = max(white - feedback, {.0001f, .0001f, .0001f});
        const Vec gain{1.f / remaining.x, 1.f / remaining.y, 1.f / remaining.z};
        for (unsigned col = 0; col < diffuse_angles; ++col) incoming[col] = incoming[col] * gain;
    }
}

template<bool multiple>
Vec scatter(const Atmosphere& atmosphere, float radius, Vec view, Vec sun, Vec legacy_ground) {
    const float cos_view = clamp(view.z, -1.f, 1.f), mu = clamp(dot(view, sun), -1.f, 1.f);
    const RayBoundary boundary = ray_boundary(radius, cos_view);
    const float rayleigh_phase = 3.f * (1.f + square(mu)) / (16.f * pi);
    constexpr float anisotropy = .8f;
    const float forward = 1.f + square(anisotropy) - 2.f * anisotropy * mu;
    const float mie_phase = 3.f * (1.f - square(anisotropy)) * (1.f + square(mu)) /
        (8.f * pi * (2.f + square(anisotropy)) * forward * cad_trace::sqrt(forward));
    const Vec rayleigh = atmosphere.rayleigh * rayleigh_phase;
    const Vec mie = white * (atmosphere.aerosols * aerosol_scattering * mie_phase);
    Vec optical = zero, radiance = zero;
    float start = 0.f;
    for (unsigned i = 0; i < ray_steps; ++i) {
        const float end = boundary.distance * square((i + 1) / float(ray_steps));
        const float middle = .5f * (start + end);
        const float height = radial_height(radius, cos_view,middle);
        const Vec local = density(height);
        const float step = end - start;
        const Vec local_extinction = extinction(atmosphere, local);
        const Vec depth = local_extinction * step;
        const float sample_radius = ground_radius + max(0.f,height);
        const float cos_sun = (radius * sun.z + middle * mu) / sample_radius;
        const Vec direct = (rayleigh * local.x + mie * local.y) * sun_at(sample_radius,cos_sun);
        if constexpr (multiple) {
            const float x = diffuse_sun_coordinate(cos_sun);
            const float y = cad_trace::sqrt(saturate(height / atmosphere_depth)) * (diffuse_heights - 1);
            const Vec ambient = lookup(diffuse_scattering, diffuse_angles, diffuse_heights, x, y);
            radiance += (direct + ambient * scattering_coefficient(atmosphere, local))
                * volume_transmittance(optical) * emission_integral(local_extinction, step);
        } else {
            radiance += direct * volume_transmittance(optical + depth * .5f) * step;
        }
        optical += depth;
        start = end;
    }
    if (boundary.ground && atmosphere.ground_albedo > 0.f) {
        const float cos_sun = (radius * sun.z + boundary.distance * mu) / ground_radius;
        const Vec irradiance = multiple
            ? lookup(diffuse_ground_irradiance, diffuse_angles, 1, diffuse_sun_coordinate(cos_sun), 0.f) : legacy_ground;
        const Vec ground = (irradiance + sun_at(ground_radius,cos_sun) * max(0.f,cos_sun))
            * (atmosphere.ground_albedo / pi);
        radiance += ground * volume_transmittance(optical);
    }
    return radiance;
}

template<bool multiple>
Vec irradiance_at_ground(const Atmosphere& atmosphere, Vec sun) {
    Vec irradiance = zero;
    for (unsigned row = 0; row < 8; ++row) {
        const float z = (row + .5f) / 8.f, side = cad_trace::sqrt(1.f - z * z);
        for (unsigned col = 0; col < 20; ++col) {
            const float angle = 2.f * pi * ((col + .5f) / 20.f - .5f);
            const Vec view{cosine(angle)*side,sine(angle)*side,z};
            irradiance += scatter<multiple>(atmosphere, ground_radius + .001f, view, sun, zero) * z;
        }
    }
    return irradiance * (2.f * pi / (8.f * 20.f));
}

void prepare_multiple_scattering(const Atmosphere& atmosphere) {
    Vec suns[diffuse_angles];
    for (unsigned col = 0; col < diffuse_angles; ++col) {
        const float u = 2.f * col / (diffuse_angles - 1) - 1.f;
        const float z = u * cad_trace::abs(u);
        suns[col] = {cad_trace::sqrt(max(0.f, 1.f - square(z))), 0.f, z};
    }
    build_diffuse_scattering(atmosphere, suns);
    if (atmosphere.ground_albedo > 0.f)
        for (unsigned col = 0; col < diffuse_angles; ++col)
            diffuse_ground_irradiance[col] = irradiance_at_ground<true>(atmosphere, suns[col]);
}

template<bool multiple>
void render_panorama(unsigned width, unsigned height, const Atmosphere& atmosphere, float radius, Vec sun) {
    const Vec ground = !multiple && atmosphere.ground_albedo > 0.f ? irradiance_at_ground<false>(atmosphere, sun) : zero;
    for (unsigned row = 0; row < (height + 1) / 2; ++row) {
        const float polar = pi * (row + .5f) / height;
        const float y = cosine(polar), side = sine(polar);
        for (unsigned col = 0; col < width; ++col) {
            const float angle = 2.f * pi * ((col + .5f) / width - .5f);
            const Vec view{cosine(angle)*side,y,sine(angle)*side};
            const Vec rgb = scatter<multiple>(atmosphere, radius, view, sun, ground) * solar_irradiance;
            // Symmetric around the plane containing the solar direction and the CAD Z axis.
            for (unsigned mirror = 0; mirror < 2; ++mirror) {
                const unsigned at = ((mirror ? height - 1 - row : row) * width + col) * 4;
                panorama[at] = rgb.x;panorama[at + 1] = rgb.y;panorama[at + 2] = rgb.z;panorama[at + 3] = 1.f;
            }
        }
    }
}
}

unsigned cad_atmosphere_abi() { return 2; }

const float* cad_atmosphere_panorama(unsigned width, unsigned height, float elevation_degrees,
    float altitude_metres, float air, float aerosols, float ozone, float ground_albedo, unsigned scattering) {
    if (width < 2 || width > max_width || height < 2 || height > max_height
        || scattering > CAD_ATMOSPHERE_MULTIPLE_SCATTERING
        || !(elevation_degrees >= -18.f && elevation_degrees <= 90.f && altitude_metres >= 0.f && altitude_metres <= 30000.f
        && air >= 0.f && air <= 4.f && aerosols >= 0.f && aerosols <= 8.f && ozone >= 0.f && ozone <= 4.f
        && ground_albedo >= 0.f && ground_albedo <= 1.f)) return nullptr;
    const Atmosphere atmosphere{rayleigh_coefficient * air, ozone_coefficient * ozone, aerosols, ground_albedo};
    const float elevation = elevation_degrees * pi / 180.f;
    const float radius = ground_radius + max(.001f, altitude_metres * .001f);
    const Vec sun{cosine(elevation), 0.f, sine(elevation)};
    build_transmittance(atmosphere);
    const Vec direct = sunlight_transmission(atmosphere, radius, sun.z) * solar_irradiance;
    sun_irradiance[0] = direct.x; sun_irradiance[1] = direct.y; sun_irradiance[2] = direct.z;
    if (scattering == CAD_ATMOSPHERE_MULTIPLE_SCATTERING) {
        prepare_multiple_scattering(atmosphere);
        render_panorama<true>(width, height, atmosphere, radius, sun);
    } else {
        render_panorama<false>(width, height, atmosphere, radius, sun);
    }
    return panorama;
}

const float* cad_atmosphere_solar_irradiance() { return sun_irradiance; }
