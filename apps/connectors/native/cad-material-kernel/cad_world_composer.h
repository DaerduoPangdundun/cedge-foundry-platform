#pragma once

#include "cad_trace_math.h"

extern "C" {
unsigned cad_world_abi();
bool cad_world_begin(unsigned width, unsigned height, unsigned planes);
bool cad_world_constant(unsigned plane, float red, float green, float blue);
unsigned short* cad_world_source(unsigned width, unsigned height);
cad_trace::Vec* cad_world_rotation();
float* cad_world_gains();
bool cad_world_accumulate();
const cad_trace::Vec* cad_world_panorama(unsigned plane);
}
