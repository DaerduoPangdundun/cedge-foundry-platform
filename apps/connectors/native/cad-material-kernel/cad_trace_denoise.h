#pragma once

#include "cad_trace_math.h"

namespace cad_trace {
struct FilmGuide { Vec normal, albedo; float depth; unsigned material; };
const Vec* filter_film(const Vec* film, const FilmGuide* guide, Vec* work, Vec* scratch, unsigned width, unsigned height, float samples, bool averaged,
    const Vec* shared_reference = nullptr);
}
