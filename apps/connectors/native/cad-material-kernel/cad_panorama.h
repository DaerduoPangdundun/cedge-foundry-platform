#pragma once

#include "cad_trace_math.h"

namespace cad_trace {
inline float panorama_half(unsigned short bits) {
    if (bits & 0x8000u) return 0.f;
    const unsigned mantissa = bits & 1023u;
    const unsigned exponent = (bits >> 10) & 31u;
    if (!exponent) return mantissa / 16777216.f;
    if (exponent == 31) return 65504.f;
    const float value = 1.f + mantissa / 1024.f;
    return exponent >= 15 ? value * (1u << (exponent - 15)) : value / (1u << (15 - exponent));
}

inline Vec panorama_texel(const unsigned short* pixels, unsigned width, unsigned x, unsigned y) {
    const auto* pixel = pixels + (y * width + x) * 4;
    return {panorama_half(pixel[0]), panorama_half(pixel[1]), panorama_half(pixel[2])};
}

inline Vec panorama_uv(Vec direction) {
    return {fraction(.5f + atan2(direction.z, direction.x) / (2.f * pi)), saturate(.5f - asin(direction.y) / pi), 0.f};
}

inline Vec sample_panorama(const unsigned short* pixels, unsigned width, unsigned height, Vec uv) {
    const float x = uv.x * width + width - .5f;
    const float y = clamp(uv.y * height - .5f, 0.f, height - 1.f);
    const unsigned column = static_cast<unsigned>(x), row = static_cast<unsigned>(y);
    const unsigned lx = column % width, rx = (column + 1) % width;
    const unsigned bottom = row + 1 < height ? row + 1 : row;
    return mix(mix(panorama_texel(pixels,width,lx,row), panorama_texel(pixels,width,rx,row), x - column),
        mix(panorama_texel(pixels,width,lx,bottom), panorama_texel(pixels,width,rx,bottom), x - column), y - row);
}
}
