#pragma once

#include "cad_shader_graph.h"

struct CadVoronoiSample {
    float distance;
    CadShaderValue color;
    CadShaderValue position;
};

CadVoronoiSample cad_shader_voronoi(CadShaderValue coordinate, CadShaderValue domain, CadShaderValue fractal,
    CadShaderValue shape, unsigned dimensions, unsigned feature, unsigned flags);
