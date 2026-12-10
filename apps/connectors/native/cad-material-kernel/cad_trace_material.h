#pragma once

#include "cad_path_tracer.h"
#include "cad_thin_film.h"

namespace cad_trace {
struct MaterialsData {
    const Material* materials;
    const CadShaderProgramView* programs;
    const Texture* textures;
    const unsigned char* pixels;
    const float* linear;
};

struct Surface {
    Vec base, normal, emission, attenuation, sheen_color;
    float roughness, metallic, opacity, transmission, ior, thickness, attenuation_distance;
    float coat, coat_roughness, sheen, sheen_roughness, specular;
    CadShaderClosureKind kind;
    Vec tangent{};
    float anisotropy = 0.f, anisotropy_rotation = 0.f;
    ThinFilm film{};
    Vec subsurface_distance{};
    float subsurface_weight = 0.f;
};
struct SurfaceLobe { Surface surface; float weight; };
struct SurfaceStack {
    SurfaceLobe lobes[CadShaderClosureLimit];
    unsigned count;
    Vec emission, straight, guide_normal, guide_albedo;
    float scattering_weight;
};
struct Bsdf {
    Vec value;
    float pdf;
    Vec diffuse{}, glossy{};
    float diffuse_pdf = 0.f, glossy_pdf = 0.f;
};
struct Scatter { Vec direction, weight; float pdf; bool transmitted, delta; bool diffuse = false; };

SurfaceStack evaluate_surfaces(const MaterialsData& data, unsigned id, Vec position, Vec normal, Vec geometric, Vec view, bool front,
    const CadShaderPath& path);
Bsdf evaluate_bsdf(const Surface& surface, Vec view, Vec light, float eta);
Scatter scatter_bsdf(const Surface& surface, Vec view, float eta, Random& random);
Vec only_emission(const MaterialsData& data, unsigned id, Vec position, Vec geometric, Vec view, const CadShaderPath& path);
float emission_potential(const Material& material, const CadShaderProgramView& program);
void volume_shader_registers(const MaterialsData& data, unsigned id, Vec position, Vec direction, CadShaderRegisters& registers,
    CadShaderPath path);
void build_linear_table(float* linear);
}
