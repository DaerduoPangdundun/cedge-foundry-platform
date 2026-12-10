#pragma once

#include "cad_shader_graph.h"
#include "cad_trace_math.h"
#ifndef __wasm__
#include <cstring>
#endif

enum CadTextureFormat : unsigned { CadTextureRgba8, CadTextureRgba32f };
constexpr unsigned CadTextureMaxDimension = 2048;
constexpr unsigned CadTextureMaxBytes = 272u * 1024u * 1024u;

struct CadTextureLayout {
    unsigned offset, width, height;
    CadTextureFormat format = CadTextureRgba8;
};

constexpr unsigned cad_texture_stride(CadTextureFormat format) {
    return format == CadTextureRgba32f ? 16u : 4u;
}

inline bool cad_texture_valid(const CadTextureLayout& texture, unsigned buffer_size) {
    return texture.width && texture.height && texture.width <= CadTextureMaxDimension && texture.height <= CadTextureMaxDimension
        && texture.format <= CadTextureRgba32f && texture.offset % 4u == 0 && texture.offset <= buffer_size
        && texture.width * texture.height * cad_texture_stride(texture.format) <= buffer_size - texture.offset;
}

inline CadShaderValue cad_texture_texel(const unsigned char* buffer, const CadTextureLayout& texture, unsigned x, unsigned y,
    bool color, const float* linear) {
    const auto* pixel = buffer + texture.offset + (y * texture.width + x) * cad_texture_stride(texture.format);
    if (texture.format == CadTextureRgba32f) {
        CadShaderValue value;
#ifdef __wasm__
        __builtin_memcpy(&value, pixel, sizeof(value));
#else
        std::memcpy(&value, pixel, sizeof(value));
#endif
        return {cad_trace::clamp(value.x, -1e6f, 1e6f), cad_trace::clamp(value.y, -1e6f, 1e6f),
            cad_trace::clamp(value.z, -1e6f, 1e6f), cad_trace::saturate(value.w)};
    }
    return color ? CadShaderValue{linear[pixel[0]], linear[pixel[1]], linear[pixel[2]], pixel[3] / 255.f}
        : CadShaderValue{pixel[0] / 255.f, pixel[1] / 255.f, pixel[2] / 255.f, pixel[3] / 255.f};
}
