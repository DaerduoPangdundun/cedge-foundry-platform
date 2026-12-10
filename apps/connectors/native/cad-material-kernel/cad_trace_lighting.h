#pragma once

#include "cad_trace_geometry.h"
#include "cad_trace_material.h"

namespace cad_trace {
struct MeshLightNode { double power; unsigned parent; };
struct VisibleEmitters {
    unsigned finite[max_lights], distant[max_lights];
    unsigned finite_count, distant_count;
    bool built;
};
struct Lighting {
    const Frame* frame;
    const Light* lights;
    unsigned count;
    const unsigned short* environment;
    unsigned world_width, world_height;
    double* world_power;
    double* powers;
    const float* ies_photometry;
    LightMask blocker_bits = 0;
    bool split_paths = false;
    float proposal_coverage = 0.f;
    const Geometry* geometry = nullptr;
    MeshLightNode* mesh_tree = nullptr;
    unsigned* mesh_leaf = nullptr;
    VisibleEmitters visible{};
};

// The origin and receiver mask identify one distribution for both direct sampling
// and the BSDF ray that continues from that same point.
class EmitterProposal {
    const Lighting* owner = nullptr;
    unsigned sky = 0;
    Vec position{};
    LightMask receivers = 0;
    double analytic[max_lights];
    double mesh = 0., world = 0., total = 0.;

    double ordinary_analytic_power() const;
    double analytic_power() const;
    bool has_mesh_tree() const;

public:
    void prepare(const Lighting& lighting,unsigned faces,Vec point,LightMask excluded);
    double power() const { return total; }
    unsigned environment_index() const { return sky; }
    unsigned sample(double target) const;
    float probability(unsigned index) const;
};

struct LightSample {
    Vec direction, radiance;
    float distance, pdf;
    bool delta, casts_shadows;
    unsigned analytic = absent;
    bool environment = false;
};
struct EmitterHit { unsigned light; float distance; };

inline void add_light_group(Vec* passes, unsigned group, Vec value) {
    if(passes&&group)passes[group-1]+=value;
}

inline float area_light_measure(const Light& lamp) {
    return lamp.width * lamp.height * ((lamp.flags & RoundEmitter) ? pi * .25f : 1.f);
}

inline Vec light_radiance(const Light& lamp) {
    const float scale = (lamp.flags & NormalizeAreaPower) ? pi * area_light_measure(lamp) : 1.f;
    return lamp.color * (lamp.intensity / scale);
}

void build_lighting(Lighting& lighting, const Geometry& geometry, const MaterialsData& data);
LightSample sample_light(const Lighting& lighting, const Geometry& geometry, const MaterialsData& data, Vec position,
    LightMask receivers, Random& random, const CadShaderPath& path = {},EmitterProposal* cache = nullptr);
Vec sky_radiance(const Lighting& lighting, Vec direction, WorldRay ray);
Vec sampled_radiance(const Lighting& lighting, const LightSample& source, WorldRay ray);
float sky_pdf(const Lighting& lighting, unsigned faces, Vec from, Vec direction, LightMask receivers,EmitterProposal* cache = nullptr);
float emitter_pdf(const Lighting& lighting, unsigned faces, unsigned emitter, Vec from, float area, float distance, float normal_cosine,
    LightMask receivers,EmitterProposal* cache = nullptr);
float area_light_distance(const Light& light, const Ray& beam);
float local_light_distance(const Light& light, const Ray& beam);
Vec local_light_emission(const Lighting& lighting, const Light& light, Vec from, Vec direction);
float local_light_pdf(const Lighting& lighting, unsigned faces, unsigned emitter, Vec from, Vec direction, float distance, LightMask denied,
    EmitterProposal* cache = nullptr);
Vec sun_disk_emission(const Light& light, Vec direction);
Vec distant_light_emission(const Lighting& lighting, unsigned faces, Vec direction, float competing_pdf, bool delta, LightMask denied,
    WorldRay ray = WorldRay::Diffuse, Vec from = {}, Vec* passes = nullptr, Vec throughput = white,EmitterProposal* cache = nullptr);
EmitterHit intersect_emitters(const Lighting& lighting, const Ray& beam, float limit, bool delta, LightMask denied);
}
