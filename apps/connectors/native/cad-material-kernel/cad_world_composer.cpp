#include "cad_world_composer.h"
#include "cad_panorama.h"
#include "cad_world_rays.h"

#ifdef __wasm__
extern "C" unsigned char __heap_base;
#else
#include <cstdlib>
#endif

namespace {
using namespace cad_trace;
constexpr unsigned max_width = 1024, max_height = 512;
Vec rotation[3];
float gains[world_ray_count];
unsigned output_width, output_height, output_planes, source_width, source_height;
Vec* panoramas;
unsigned short* source;

bool gain(float value) { return value >= 0.f && value <= 1e28f; }
bool valid_color(Vec color) { return gain(color.x) && gain(color.y) && gain(color.z); }

using Size = decltype(sizeof(0));
unsigned char* reserve(Size bytes) {
#ifdef __wasm__
    constexpr unsigned page = 65536;
    const auto base = reinterpret_cast<__SIZE_TYPE__>(&__heap_base);
    const auto needed = (base + bytes + page - 1) / page;
    const auto current = __builtin_wasm_memory_size(0);
    if (needed > current && __builtin_wasm_memory_grow(0,needed - current) == static_cast<__SIZE_TYPE__>(-1)) return nullptr;
    return &__heap_base;
#else
    static Size capacity;
    static unsigned char* memory;
    if (bytes <= capacity) return memory;
    auto* resized = static_cast<unsigned char*>(std::realloc(memory,bytes));
    if (!resized) return nullptr;
    memory = resized;
    capacity = bytes;
    return memory;
#endif
}

unsigned output_pixels() { return output_width * output_height; }
}

unsigned cad_world_abi() { return 3; }

bool cad_world_begin(unsigned width, unsigned height, unsigned planes) {
    output_width = output_height = output_planes = 0;
    source = nullptr;
    if (width < 2 || width > max_width || height < 2 || height > max_height || planes < 1 || planes > world_ray_count) return false;
    auto* memory = reserve(sizeof(Vec) * width * height * planes);
    if (!memory) return false;
    panoramas = reinterpret_cast<Vec*>(memory);
    output_width = width;
    output_height = height;
    output_planes = planes;
    for (unsigned i = 0; i < width * height * planes; ++i) panoramas[i] = zero;
    return true;
}

bool cad_world_constant(unsigned plane, float red, float green, float blue) {
    const Vec color{red,green,blue};
    if (plane >= output_planes || !valid_color(color)) return false;
    const unsigned count = output_pixels();
    auto* pixels = panoramas + plane * count;
    for (unsigned i = 0; i < count; ++i) pixels[i] = color;
    return true;
}

unsigned short* cad_world_source(unsigned width, unsigned height) {
    source = nullptr;
    if (!output_width || width < 2 || width > 4096 || height < 2 || height > 2048) return nullptr;
    const Size output_bytes = sizeof(Vec) * output_pixels() * output_planes;
    auto* memory = reserve(output_bytes + sizeof(unsigned short) * width * height * 4);
    if (!memory) return nullptr;
    panoramas = reinterpret_cast<Vec*>(memory);
    source = reinterpret_cast<unsigned short*>(memory + output_bytes);
    source_width = width; source_height = height;
    return source;
}

Vec* cad_world_rotation() { return rotation; }
float* cad_world_gains() { return gains; }

bool cad_world_accumulate() {
    if (!source) return false;
    Vec* active[world_ray_count];
    float weights[world_ray_count];
    unsigned count = 0;
    for (unsigned plane = 0; plane < output_planes; ++plane) {
        if (!gain(gains[plane])) return false;
        if (gains[plane] == 0.f) continue;
        active[count] = panoramas + plane * output_pixels();
        weights[count++] = gains[plane];
    }
    for (unsigned axis = 0; axis < 3; ++axis) {
        if (!finite(rotation[axis],1.01f) || cad_trace::abs(dot(rotation[axis],rotation[axis]) - 1.f) > .01f
            || cad_trace::abs(dot(rotation[axis],rotation[(axis + 1) % 3])) > .01f) return false;
    }
    const bool exact = output_width == source_width && output_height == source_height
        && rotation[0].x == 1.f && rotation[1].y == 1.f && rotation[2].z == 1.f
        && dot(rotation[0],rotation[0]) == 1.f && dot(rotation[1],rotation[1]) == 1.f && dot(rotation[2],rotation[2]) == 1.f;
    for (unsigned row = 0; row < output_height; ++row) {
        const float polar = pi * (row + .5f) / output_height;
        const float vertical = cosine(polar), horizontal = sine(polar);
        for (unsigned col = 0; col < output_width; ++col) {
            Vec color;
            if (exact) color = panorama_texel(source,source_width,col,row);
            else {
                const float angle = 2.f * pi * ((col + .5f) / output_width - .5f);
                const Vec direction{cosine(angle)*horizontal,vertical,sine(angle)*horizontal};
                const Vec rotated = rotation[0]*direction.x + rotation[1]*direction.y + rotation[2]*direction.z;
                color = sample_panorama(source,source_width,source_height,panorama_uv(rotated));
            }
            const unsigned index = row * output_width + col;
            for (unsigned plane = 0; plane < count; ++plane) active[plane][index] += color * weights[plane];
        }
    }
    return true;
}

const Vec* cad_world_panorama(unsigned plane) {
    return plane < output_planes ? panoramas + plane * output_pixels() : nullptr;
}
