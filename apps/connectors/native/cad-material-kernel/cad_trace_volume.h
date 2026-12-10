#pragma once

#include "cad_trace_geometry.h"
#include "cad_trace_material.h"
#include "cad_volume_shader.h"

namespace cad_trace {
constexpr unsigned max_active_volumes = 32;
struct VolumeMaterial {
    VolumeLobe homogeneous[CadShaderClosureLimit];
    float step;
    bool scattering, emission;
};
struct VolumeInstance { unsigned object, material; LightMask receivers; };
struct VolumeStack { VolumeInstance active[max_active_volumes+1]; unsigned count; };
struct VolumeData {
    const Geometry* geometry;
    const MaterialsData* materials;
    VolumeMaterial* profiles;
    Vec origin;
    Bounds bounds;
    bool active;
    unsigned world_material = absent;
};
struct VolumeSegment {
    Vec emission, weight;
    float distance, anisotropy;
    LightMask receivers;
    bool collided;
};

void build_volumes(VolumeData& data, unsigned material_count);
void cross_volume(const VolumeData& data, VolumeStack& stack, unsigned face, bool entering);
VolumeStack initial_volumes(const VolumeData& data, Vec position, LightMask blocker_bit = 0);
VolumeSegment travel_volume(const VolumeData& data, const VolumeStack& stack, Ray beam, float distance, Vec absorption, Random* random,
    const CadShaderPath& path);
}
