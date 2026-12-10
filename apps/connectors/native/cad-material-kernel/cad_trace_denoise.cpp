#include "cad_trace_denoise.h"
#include "cad_path_tracer.h"

namespace cad_trace {
namespace {
constexpr float kernel[5]{1.f, 4.f, 6.f, 4.f, 1.f};

float falloff(float distance) { return 1.f / square(1.f + square(distance)); }

void filter_pass(const Vec* source, const Vec* reference_film, const FilmGuide* guide, Vec* result, int width, int height,
    int stride, float sample_scale, float noise) {
    for (int y = 0; y < height; ++y) {
        for (int x = 0; x < width; ++x) {
            const int index = y * width + x;
            const FilmGuide& center = guide[index];
            if (center.material == absent) {
                result[index] = source[index];
                continue;
            }
            const float reference = luminance(reference_film[index]) * sample_scale;
            const float edge_range = .025f + noise * (reference + .1f);
            const float depth_range = .002f + (center.depth * .008f) * stride;
            Vec total = zero;
            float weight_sum = 0.f;
            for (int offset_y = -2; offset_y <= 2; ++offset_y) {
                const int row = y + offset_y * stride;
                if (row < 0 || row >= height) continue;
                for (int offset_x = -2; offset_x <= 2; ++offset_x) {
                    const int column = x + offset_x * stride;
                    if (column < 0 || column >= width) continue;
                    const int sample = row * width + column;
                    const FilmGuide& neighbor = guide[sample];
                    if (neighbor.material != center.material) continue;
                    const float alignment = max(0.f, dot(neighbor.normal, center.normal));
                    if (alignment < .65f) continue;
                    const Vec color_delta = neighbor.albedo - center.albedo;
                    const float albedo_weight = 1.f / square(1.f + dot(color_delta, color_delta) * 22.f);
                    const float depth_weight = falloff((neighbor.depth - center.depth) / depth_range);
                    const float color_weight = falloff((luminance(reference_film[sample]) * sample_scale - reference) / edge_range);
                    const float weight = kernel[offset_x + 2] * kernel[offset_y + 2] * square(square(square(alignment)))
                        * albedo_weight * depth_weight * color_weight;
                    total += source[sample] * weight;
                    weight_sum += weight;
                }
            }
            result[index] = weight_sum > 0.f ? total / weight_sum : source[index];
        }
    }
}
}

const Vec* filter_film(const Vec* film, const FilmGuide* guide, Vec* work, Vec* scratch, unsigned width, unsigned height, float samples,
    bool averaged, const Vec* shared_reference) {
    const float scale = averaged ? 1.f : 1.f / samples;
    const float noise = 2.4f / sqrt(samples);
    filter_pass(film, shared_reference?shared_reference:film, guide, work, width, height, 1, scale, noise);
    filter_pass(work, shared_reference?shared_reference:work, guide, scratch, width, height, 2, scale, noise * .72f);
    filter_pass(scratch, shared_reference?shared_reference:scratch, guide, work, width, height, 4, scale, noise * .52f);
    return work;
}
}
