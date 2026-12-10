#pragma once

#include "cad_shader_graph.h"
#include "cad_trace_math.h"

#ifdef __wasm__
extern "C" double cad_volume_exp(double) __attribute__((import_module("math"), import_name("exp")));
extern "C" double cad_volume_log(double) __attribute__((import_module("math"), import_name("log")));
#endif

namespace cad_trace {
struct VolumeLobe { Vec scattering, absorption, emission; float anisotropy; };

inline VolumeLobe volume_lobe(const CadVolumeClosure& closure, const CadShaderRegisters& registers) {
    const auto scalar = [&](CadVolumeOutput socket, float fallback) {
        const unsigned index = closure.outputs[socket];
        return index == CadShaderAbsent ? fallback : registers.values[index].x;
    };
    const auto color = [&](CadVolumeOutput socket) {
        const unsigned index = closure.outputs[socket];
        if (index == CadShaderAbsent) return white;
        const auto value = registers.values[index];
        return clamp({value.x,value.y,value.z},0.f,1.f);
    };
    const float weight = max(0.f, registers.values[closure.weight].x);
    const float density = weight * clamp(scalar(VolumeDensity,0.f),0.f,1000.f);
    const float g = clamp(scalar(VolumeAnisotropy,0.f),-.99f,.99f);
    const Vec emission = color(VolumeEmissionColor) * (weight * clamp(scalar(VolumeEmissionStrength,0.f),0.f,50.f));
    switch (closure.kind) {
        case CadVolumeKind::Scatter: return {color(VolumeColor)*density,zero,zero,g};
        case CadVolumeKind::Absorption: return {zero,(white-color(VolumeColor))*density,zero,0.f};
        case CadVolumeKind::Principled: return {color(VolumeColor)*density,(white-color(VolumeAbsorptionColor))*density,emission,g};
        case CadVolumeKind::Emission: return {zero,zero,emission,0.f};
    }
    return {};
}

inline float volume_log(float value) {
#ifdef __wasm__
    return static_cast<float>(cad_volume_log(value));
#else
    return std::log(value);
#endif
}

inline float volume_transmittance(float optical_depth) {
    if (optical_depth <= 0.f) return 1.f;
    if (optical_depth >= 80.f) return 0.f;
#ifdef __wasm__
    return static_cast<float>(cad_volume_exp(-optical_depth));
#else
    return std::exp(-optical_depth);
#endif
}

inline Vec volume_transmittance(Vec optical_depth) {
    return {volume_transmittance(optical_depth.x),volume_transmittance(optical_depth.y),volume_transmittance(optical_depth.z)};
}

inline float emission_integral(float extinction, float distance) {
    const float depth = extinction * distance;
    return depth < .001f ? distance * (1.f - .5f * depth + depth * depth / 6.f)
        : (1.f - volume_transmittance(depth)) / extinction;
}

inline Vec emission_integral(Vec extinction, float distance) {
    return {emission_integral(extinction.x,distance),emission_integral(extinction.y,distance),emission_integral(extinction.z,distance)};
}

inline float phase_henyey_greenstein(float cosine_angle, float g) {
    const float denominator = 1.f + g*g - 2.f*g*clamp(cosine_angle,-1.f,1.f);
    return (1.f-g*g) / (4.f*pi*denominator*sqrt(denominator));
}

inline Vec sample_volume_phase(Vec forward, float g, Random& random) {
    const float u = random.next(), phi = (2.f * random.next() - 1.f) * pi;
    const float ratio = (1.f-g*g)/(1.f-g+2.f*g*u);
    const float cosine_angle = clamp(abs(g)<.0001f ? 2.f*u-1.f : (1.f+g*g-ratio*ratio)/(2.f*g),-1.f,1.f);
    const float sine_angle = sqrt(max(0.f,1.f-cosine_angle*cosine_angle));
    return unit(local_direction(forward,{sine_angle*cosine(phi),sine_angle*sine(phi),cosine_angle}));
}
}
